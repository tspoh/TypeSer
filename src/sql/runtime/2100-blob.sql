-- M10: Blob bytes live outside object rows. Java establishes the authenticated
-- current user before reads; owner visibility is checked through the RLS executor.
CREATE OR REPLACE PROCEDURE a_blob_candidate(
    in_table_id text, in_owner uuid, in_old regclass, in_data regclass, in_validate boolean
) AS $$
DECLARE
    f record;
    old_version integer;
    candidate_version integer;
    changed boolean;
    is_folder boolean;
BEGIN
    FOR f IN SELECT fm.field_id, fm.field_name, fm.use_for FROM a_type_field_map fm
        JOIN a_type_map tm ON tm.id = fm.field_type_id
        WHERE fm.owner_id = in_table_id AND tm.typ = 'md_blob'
    LOOP
        EXECUTE format('SELECT %I::integer FROM %s', f.field_name, in_old) INTO old_version;
        old_version := coalesce(old_version, 0);
        changed := false;
        IF to_regclass('pg_temp.a_blob_upload') IS NOT NULL THEN
            SELECT EXISTS(SELECT 1 FROM pg_temp.a_blob_upload u
                WHERE u.candidate_rel = in_data AND u.field_id::text = f.field_id) INTO changed;
        END IF;
        IF f.use_for IN ('for_folder','for_item') THEN
            EXECUTE format('SELECT "is_group$" FROM %s', in_data) INTO STRICT is_folder;
            IF is_folder = (f.use_for = 'for_item') THEN
                -- The common hierarchy validator reports both illegal values and pending uploads.
                CONTINUE;
            END IF;
        END IF;
        IF changed THEN old_version := old_version + 1; END IF;
        IF in_validate THEN
            EXECUTE format('SELECT %I::integer FROM %s', f.field_name, in_data) INTO candidate_version;
            IF candidate_version IS DISTINCT FROM old_version THEN
                RAISE EXCEPTION 'Blob versions are managed by the controlled blob write API. field=%', f.field_id;
            END IF;
        ELSE
            EXECUTE format('UPDATE %s SET %I = $1', in_data, f.field_name) USING old_version;
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE PROCEDURE a_blob_store(in_table_id text, in_owner uuid, in_data regclass) AS $$
DECLARE
    upload record;
    field record;
    generation integer;
    mime_ref uuid;
    policy record;
BEGIN
    IF to_regclass('pg_temp.a_blob_upload') IS NULL THEN RETURN; END IF;
    FOR upload IN SELECT field_id, mime, clear, octet_length(data) AS size
        FROM pg_temp.a_blob_upload WHERE candidate_rel = in_data
    LOOP
        SELECT fm.field_name, fm.field_type_id INTO STRICT field
        FROM a_type_field_map fm JOIN a_type_map tm ON tm.id = fm.field_type_id
        WHERE fm.owner_id = in_table_id AND fm.field_id = upload.field_id::text
          AND fm.field_typ = 'a' AND tm.typ = 'md_blob';
        SELECT * INTO STRICT policy FROM a_blob_type_policy(field.field_type_id);
        EXECUTE format('SELECT %I::integer FROM %s', field.field_name, in_data) INTO STRICT generation;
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
            FROM pg_temp.a_blob_upload u WHERE u.candidate_rel = in_data AND u.field_id = upload.field_id
            ON CONFLICT(owner, field_id) DO UPDATE
                SET version = excluded.version, mime = excluded.mime, data = excluded.data;
        END IF;
    END LOOP;
    DELETE FROM pg_temp.a_blob_upload WHERE candidate_rel = in_data;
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
      AND ot.typ IN ('md_catalog', 'md_document', 'md_enum', 'md_characteristic_type_plan', 'md_exchange_plan', 'md_site')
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
