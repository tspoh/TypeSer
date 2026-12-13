-- Rollback-only PostgreSQL regression for a freshly published task template in an isolated database.
-- Run with psql -X -v ON_ERROR_STOP=1 against the disposable attachment_verification database.
BEGIN;
DO $$ BEGIN
    IF current_database() <> 'attachment_verification' THEN RAISE EXCEPTION 'Use the isolated attachment_verification database'; END IF;
END $$;
SET LOCAL search_path = demo_typeser, pg_temp;
CREATE TEMP TABLE sample_ids (creator uuid, editor uuid, attachment uuid, document uuid, type_id text);
INSERT INTO sample_ids
SELECT a.id, a_uuid_v7('0001'), a_uuid_v7(right(t.id, 4)), p.ref$, t.id
FROM a_auth_user a, a_type_map t, demo_warehouse_audit p
WHERE a.email = '1@localhost' AND t.type_name = 'demo_attachment' AND p.code$ = 'AU-NTH000001';
INSERT INTO a_auth_user (id, email, auth_vendor, auth_subject, name_from_vendor, version, corp)
SELECT editor, 'editor@localhost', 'debug', 'audit-editor', 'Attachment editor', 0, true FROM sample_ids;
INSERT INTO app_user (ref$, description$, version$) SELECT editor, 'Attachment editor', 0 FROM sample_ids;
INSERT INTO demo_stock_access(ref$,version$,description$,account$,catalogs$,documents$,group$,members$,all_warehouses$,warehouses$)
SELECT a_uuid_v7(right(t.id,4)),0,'Audit fixture grant',i.editor,false,true,false,'{}',true,'{}'
FROM sample_ids i, a_type_map t WHERE t.type_name='demo_stock_access' AND t.t_typ='t';
CREATE TEMP TABLE candidate AS SELECT * FROM demo_attachment WITH NO DATA;
CREATE TEMP TABLE a_blob_upload(field_id integer PRIMARY KEY, mime uuid, clear boolean, data bytea, candidate_rel regclass);

CREATE PROCEDURE pg_temp.save_attachment(actor uuid, inserting boolean, bytes bytea) LANGUAGE plpgsql AS $$
DECLARE
    ids sample_ids%ROWTYPE;
    ctx a_ctx;
    result a_result;
    version bigint;
BEGIN
    SELECT * INTO STRICT ids FROM sample_ids;
    ctx.current_user_ref := actor;
    ctx.real_user_ref := actor;
    ctx.email := (SELECT email FROM a_auth_user WHERE id = actor);
    ctx.request_mode := 'corp';
    ctx.is_debug := false;
    result.failed := false;
    PERFORM set_config('r1.current_user_ref', actor::text, true);
    PERFORM set_config('r1.real_user_ref', actor::text, true);
    TRUNCATE candidate;
    IF inserting THEN
        INSERT INTO candidate(ref$, version$, owner$, file$, description$, file_name$, created_by$, created_at$, updated_by$, updated_at$)
        VALUES (ids.attachment, 0, ids.document, 0, 'test', 'audit-test.bin', ids.editor, '2000-01-01', ids.editor, '2000-01-01');
    ELSE
        INSERT INTO candidate SELECT * FROM demo_attachment WHERE ref$ = ids.attachment;
        UPDATE candidate SET created_by$ = ids.editor, updated_by$ = ids.creator, created_at$ = '2000-01-01', updated_at$ = '2000-01-01';
    END IF;
    SELECT version$ INTO STRICT version FROM candidate;
    IF bytes IS NOT NULL THEN
        INSERT INTO a_blob_upload VALUES (1, NULL, false, bytes, 'pg_temp.candidate'::regclass);
    END IF;
    CALL a_call_save_obj_rel(ctx, result, ids.type_id, inserting, ids.attachment, version, 'pg_temp.candidate'::regclass);
    IF result.failed THEN RAISE EXCEPTION 'Controlled attachment write failed: %', result.msg; END IF;
END $$;

DO $$ DECLARE actor uuid; BEGIN
    SELECT creator INTO STRICT actor FROM sample_ids;
    CALL pg_temp.save_attachment(actor, true, 'first'::bytea);
END $$;
CREATE TEMP TABLE initial AS SELECT t.* FROM demo_attachment t JOIN sample_ids i ON t.ref$ = i.attachment;
DO $$ DECLARE a initial%ROWTYPE; BEGIN
    SELECT * INTO STRICT a FROM initial;
    IF a.created_by$ IS DISTINCT FROM (SELECT creator FROM sample_ids) OR a.updated_by$ IS DISTINCT FROM a.created_by$
       OR a.created_at$ IS DISTINCT FROM a.updated_at$ OR a.created_at$ < timestamp '2001-01-01' OR a.file$ <> 1 THEN
        RAISE EXCEPTION 'Creation did not set both audit pairs from the same actor and time';
    END IF;
END $$;
DO $$ DECLARE actor uuid; BEGIN
    SELECT editor INTO STRICT actor FROM sample_ids;
    CALL pg_temp.save_attachment(actor, false, 'second'::bytea);
END $$;
CREATE TEMP TABLE replaced AS SELECT t.* FROM demo_attachment t JOIN sample_ids i ON t.ref$ = i.attachment;
DO $$ DECLARE a replaced%ROWTYPE; first initial%ROWTYPE; BEGIN
    SELECT * INTO STRICT a FROM replaced;
    SELECT * INTO STRICT first FROM initial;
    IF (a.created_by$, a.created_at$) IS DISTINCT FROM (first.created_by$, first.created_at$)
       OR a.updated_by$ IS DISTINCT FROM (SELECT editor FROM sample_ids) OR a.updated_at$ <= first.updated_at$
       OR a.file$ <> 2 OR (SELECT data FROM a_blob WHERE owner = a.ref$ AND field_id = 1) IS DISTINCT FROM 'second'::bytea THEN
        RAISE EXCEPTION 'A byte-only edit must preserve the creator and record the actual editor';
    END IF;
END $$;
DO $$ DECLARE actor uuid; BEGIN
    SELECT creator INTO STRICT actor FROM sample_ids;
    CALL pg_temp.save_attachment(actor, false, NULL);
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM demo_attachment a JOIN replaced r ON r.ref$ = a.ref$
        WHERE (a.created_by$, a.created_at$, a.updated_by$, a.updated_at$, a.file$)
        IS NOT DISTINCT FROM (r.created_by$, r.created_at$, r.updated_by$, r.updated_at$, r.file$)) THEN
        RAISE EXCEPTION 'An unchanged save or client-supplied audit values changed the audit trail';
    END IF;
END $$;
-- The site and the visibility of the owning warehouse govern access to the same bytes.
DO $$
DECLARE
    entry replaced%ROWTYPE;
    outsider uuid := a_uuid_v7('0001');
BEGIN
    SELECT * INTO STRICT entry FROM replaced;
    IF (SELECT data FROM a_blob_read(entry.ref$, 1, entry.file$, 2::smallint, 0, 6)) IS DISTINCT FROM 'second'::bytea THEN
        RAISE EXCEPTION 'The member could not read the replaced file on the task site';
    END IF;
    IF EXISTS (SELECT FROM a_blob_read(entry.ref$, 1, entry.file$, 3::smallint, 0, 6)) THEN
        RAISE EXCEPTION 'The integration site exposed an attachment belonging to the task site';
    END IF;
    PERFORM set_config('r1.current_user_ref', outsider::text, true);
    PERFORM set_config('r1.real_user_ref', outsider::text, true);
    IF (SELECT data FROM a_blob_read(entry.ref$, 1, entry.file$, 2::smallint, 0, 6)) IS DISTINCT FROM 'second'::bytea THEN
        RAISE EXCEPTION 'A visitor could not download the public warehouse attachment';
    END IF;
    UPDATE demo_warehouse SET public$ = false WHERE ref$ = (SELECT warehouse$ FROM demo_warehouse_audit WHERE ref$=entry.owner$::uuid);
    IF EXISTS (SELECT FROM a_blob_read(entry.ref$, 1, entry.file$, 2::smallint, 0, 6)) THEN
        RAISE EXCEPTION 'A nonmember downloaded the attachment without access to the warehouse';
    END IF;
END $$;
-- Exercise the same record methods used by the forms, including a change of owner.
DO $locks$
DECLARE
    ctx a_ctx; result a_result; removed boolean;
    closed_file demo_attachment; open_file demo_attachment; snapshot demo_attachment;
    stock_doc demo_warehouse_audit; item uuid; reason text;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost';
    ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint); ctx.request_mode:='corp';
    CALL a_set_user_context(ctx);
    SELECT a.* INTO STRICT closed_file FROM demo_attachment a JOIN demo_stock_pack_object b ON b.object_ref=a.ref$ WHERE b.source_key='attachment/receipt';
    SELECT a.* INTO STRICT open_file FROM demo_attachment a JOIN demo_stock_pack_object b ON b.object_ref=a.ref$ WHERE b.source_key='attachment/audit';
    SELECT ref$ INTO STRICT item FROM demo_sku WHERE predefined_name$='oats$';
    ASSERT demo_attachment_owner_write_error(ctx.current_user_ref,item) IS NULL;
    reason:=demo_attachment_owner_write_error(ctx.current_user_ref,closed_file.owner$);
    ASSERT reason LIKE '%closed%';
    ASSERT on_resolve_object_capabilities(ctx,'demo_attachment',closed_file.ref$)->>'reason' = reason;
    snapshot:=closed_file; snapshot.owner$:=item; result.failed:=false;
    CALL a_call_save_obj(ctx,result,snapshot);
    ASSERT result.failed,'Reassigning an attachment from a closed owner must fail';
    snapshot:=open_file; snapshot.owner$:=closed_file.owner$; result.failed:=false;
    CALL a_call_save_obj(ctx,result,snapshot);
    ASSERT result.failed,'Reassigning an attachment to a closed owner must fail';
    result.failed:=false; CALL a_call_delete_obj(ctx,result,closed_file,removed);
    ASSERT result.failed AND EXISTS (SELECT FROM a_blob WHERE owner=closed_file.ref$);
    SELECT * INTO STRICT stock_doc FROM demo_warehouse_audit WHERE ref$=open_file.owner$;
    result.failed:=false; CALL a_call_delete_obj(ctx,result,stock_doc,removed);
    ASSERT result.failed AND result.msg::text ILIKE '%attachments%','Document deletion reports its attachments';
    result.failed:=false; CALL a_call_delete_obj(ctx,result,open_file,removed);
    ASSERT NOT result.failed AND removed AND NOT EXISTS(SELECT FROM a_blob WHERE owner=open_file.ref$),'Deletion removes the file and bytes';
END $locks$;
ROLLBACK;
