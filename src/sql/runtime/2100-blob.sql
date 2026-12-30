-- M10: Blob bytes live outside object rows. Java establishes the authenticated
-- current user before reads; owner visibility is checked through the RLS executor.
-- BeforeWrite requests a clear by attribute name. Bytes and the generation
-- counter stay under the control of the physical writer. A nested object has
-- its own context, even when both types assign the same attribute number.
CREATE OR REPLACE PROCEDURE a_clear_blob(INOUT w a_before_write_ctx, IN attribute_name text)
LANGUAGE plpgsql AS $clear$
DECLARE id integer;
BEGIN
    SELECT f.field_id::integer INTO id FROM a_type_field_map f
     WHERE f.owner_id=w.type_id AND f.field_name=attribute_name AND f.field_typ='a' AND f.field_type_typ='md_blob';
    IF NOT FOUND THEN RAISE EXCEPTION 'Not a blob attribute of this object: %',attribute_name; END IF;
    IF NOT id=ANY(coalesce(w.clear_blobs,'{}')) THEN w.clear_blobs:=array_append(w.clear_blobs,id); END IF;
END $clear$;
REVOKE ALL ON PROCEDURE a_clear_blob(a_before_write_ctx,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_request_blob_deletions(
    IN type_key text, IN object_ref uuid, IN old_fields jsonb, IN uploads integer[],
    IN prior integer[], IN requested integer[], IN candidate jsonb, INOUT deletions integer[], INOUT changes jsonb
) LANGUAGE plpgsql AS $plan$
DECLARE id integer; attr text; old_generation integer; has_upload boolean;
BEGIN
    IF requested IS NULL OR coalesce(prior,'{}') <@ requested IS NOT TRUE THEN
        RAISE EXCEPTION 'BeforeWrite cannot cancel a prior blob clear';
    END IF;
    FOR id IN SELECT DISTINCT u.id FROM unnest(requested) u(id)
        WHERE u.id IS NULL OR NOT u.id=ANY(coalesce(prior,'{}'))
    LOOP
        SELECT f.field_name INTO attr FROM a_type_field_map f
         WHERE f.owner_id=type_key AND f.field_id=id::text AND f.field_typ='a' AND f.field_type_typ='md_blob';
        IF NOT FOUND THEN RAISE EXCEPTION 'Unknown blob field to clear: %',id; END IF;
        has_upload:=id=ANY(coalesce(uploads,'{}'));
        old_generation:=coalesce((old_fields->>attr)::integer,0);
        IF (candidate->>attr)::integer IS DISTINCT FROM old_generation+has_upload::integer THEN
            RAISE EXCEPTION 'Blob versions are managed by the controlled blob write API. field=%',id;
        END IF;
        -- A multipart upload has already reserved exactly one new generation.
        -- Without an upload, clearing an empty field is a no-op.
        IF NOT has_upload THEN
            IF NOT EXISTS(SELECT FROM a_blob b WHERE b.owner=object_ref AND b.field_id=id) THEN CONTINUE; END IF;
            changes:=changes||jsonb_build_object(attr,old_generation+1);
        END IF;
        deletions:=array_append(deletions,id);
    END LOOP;
END $plan$;
REVOKE ALL ON PROCEDURE a_request_blob_deletions(text,uuid,jsonb,integer[],integer[],integer[],jsonb,integer[],jsonb)
    FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_store_blob_deletions(IN object_ref uuid, IN deletions integer[], IN uploads integer[])
LANGUAGE plpgsql AS $store$
BEGIN
    DELETE FROM a_blob b WHERE b.owner=object_ref AND b.field_id=ANY(deletions);
    IF deletions && uploads THEN
        DELETE FROM pg_temp.a_blob_upload u
            WHERE u.candidate_rel='pg_temp.a_blob_upload'::regclass AND u.field_id=ANY(uploads) AND u.field_id=ANY(deletions);
    END IF;
END $store$;
REVOKE ALL ON PROCEDURE a_store_blob_deletions(uuid,integer[],integer[]) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_blob_candidate(
    in_table_id text, in_old jsonb, in_validate boolean,
    in_row jsonb, in_uploads integer[], INOUT changes jsonb
) AS $$
DECLARE
    f record;
    old_version integer;
    changed boolean;
    is_folder boolean;
BEGIN
    FOR f IN SELECT fm.field_id, fm.field_name, fm.use_for FROM a_type_field_map fm
        JOIN a_type_map tm ON tm.id = fm.field_type_id
        WHERE fm.owner_id = in_table_id AND tm.typ = 'md_blob'
    LOOP
        old_version := coalesce((in_old->>f.field_name)::integer, 0);
        changed:=f.field_id::integer=ANY(in_uploads);
        IF f.use_for IN ('for_folder','for_item') THEN
            is_folder:=(in_row->>'is_group$')::boolean;
            IF is_folder = (f.use_for = 'for_item') THEN
                -- The common hierarchy validator reports both illegal values and pending uploads.
                CONTINUE;
            END IF;
        END IF;
        IF changed THEN old_version := old_version + 1; END IF;
        IF (in_row->>f.field_name)::integer IS DISTINCT FROM old_version THEN
            IF in_validate THEN
                RAISE EXCEPTION 'Blob versions are managed by the controlled blob write API. field=%', f.field_id;
            END IF;
            changes:=changes||jsonb_build_object(f.field_name,old_version);
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_blob_store(in_table_id text, in_owner uuid,
    in_stored jsonb, in_uploads integer[]) AS $$
DECLARE
    upload record;
    field record;
    generation integer;
    mime_ref uuid;
    policy record;
BEGIN
    IF in_uploads IS NULL THEN RETURN; END IF;
    IF to_regclass('pg_temp.a_blob_upload') IS NULL THEN RETURN; END IF;
    FOR upload IN SELECT field_id, mime, clear, octet_length(data) AS size
        FROM pg_temp.a_blob_upload WHERE candidate_rel='pg_temp.a_blob_upload'::regclass AND field_id=ANY(in_uploads)
    LOOP
        SELECT fm.field_name, fm.field_type_id INTO STRICT field
        FROM a_type_field_map fm JOIN a_type_map tm ON tm.id = fm.field_type_id
        WHERE fm.owner_id = in_table_id AND fm.field_id = upload.field_id::text
          AND fm.field_typ = 'a' AND tm.typ = 'md_blob';
        SELECT * INTO STRICT policy FROM a_blob_type_policy(field.field_type_id);
        generation:=(in_stored->>field.field_name)::integer;
        IF upload.clear THEN
            DELETE FROM a_blob WHERE owner = in_owner AND field_id = upload.field_id;
        ELSE
            IF upload.size IS NULL OR upload.size > policy.max_length THEN
                RAISE EXCEPTION 'Blob exceeds max_length. field=%', upload.field_id;
            END IF;
            mime_ref := coalesce(upload.mime, policy.default_mime);
            IF NOT EXISTS(SELECT 1 FROM sys_mime_type WHERE "ref$" = mime_ref) THEN
                RAISE EXCEPTION 'Unknown MIME reference';
            END IF;
            INSERT INTO a_blob(owner, field_id, version, mime, data)
            SELECT in_owner, u.field_id, generation, mime_ref, u.data
            FROM pg_temp.a_blob_upload u WHERE u.field_id = upload.field_id
              AND u.candidate_rel='pg_temp.a_blob_upload'::regclass
            ON CONFLICT(owner, field_id) DO UPDATE
                SET version = excluded.version, mime = excluded.mime, data = excluded.data;
        END IF;
    END LOOP;
    DELETE FROM pg_temp.a_blob_upload WHERE candidate_rel='pg_temp.a_blob_upload'::regclass AND field_id=ANY(in_uploads);
END;
$$ LANGUAGE plpgsql;

DROP FUNCTION IF EXISTS a_blob_read(uuid, integer, integer, integer, integer);
DROP FUNCTION IF EXISTS a_blob_read(uuid, integer, integer, smallint, integer, integer);
CREATE FUNCTION a_blob_read(in_owner uuid, in_field integer, in_version integer,
    in_site_id smallint, in_offset integer, in_length integer)
RETURNS TABLE(content_type text, size integer, data bytea) AS $$
DECLARE
    owner_table text;
    owner_field text;
    visible_rows integer;
    runtime_site a_site_ref;
BEGIN
    IF in_field <= 0 OR in_version <= 0 OR in_offset < 0 OR in_length < 0 OR in_length > 262144 THEN RETURN; END IF;
    runtime_site := a_runtime_site_ref(in_site_id);
    IF runtime_site IS NULL THEN RETURN; END IF;
    SELECT ot.type_name, fm.field_name INTO owner_table, owner_field
    FROM a_type_map ot JOIN a_type_field_map fm ON fm.owner_id = ot.id
    JOIN a_type_map bt ON bt.id = fm.field_type_id
    WHERE ot.id = '1' || right(in_owner::text, 4) AND ot.t_typ = 't'
      AND ot.typ IN ('md_catalog', 'md_document', 'md_enum', 'md_characteristic_type_plan', 'md_chart_of_accounts', 'md_exchange_plan', 'md_site')
      AND runtime_site = ANY(ot.sites)
      AND fm.field_id = in_field::text AND fm.field_typ = 'a' AND bt.typ = 'md_blob';
    IF owner_table IS NULL THEN RETURN; END IF;
    SELECT q.row_count INTO visible_rows
      FROM a_execute_rls_list_query(format(
          'SELECT count(*)::integer, jsonb_agg(1) FROM %I o WHERE o."ref$" = $1 AND o.%I = %s',
          owner_table, owner_field, in_version), in_owner, current_schema()) q;
    IF visible_rows IS DISTINCT FROM 1 THEN RETURN; END IF;

    RETURN QUERY
    SELECT m."content_type$"::text, octet_length(b.data),
           substring(b.data FROM in_offset + 1 FOR in_length)
      FROM a_blob b
      JOIN sys_mime_type m ON m."ref$" = b.mime
     WHERE b.owner = in_owner AND b.field_id = in_field AND b.version = in_version;
END;
$$ LANGUAGE plpgsql;
