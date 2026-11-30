CREATE FUNCTION pg_temp.hch_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;

CREATE FUNCTION pg_temp.hch_save(data jsonb, expected text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE actor a_ctx := pg_temp.hch_actor(); result a_result; saved jsonb;
BEGIN
    result.failed := false;
    CALL a_call_json_save_obj(actor,result,'1396c',data,saved);
    IF expected IS NULL AND (result.failed OR saved IS NULL) OR expected IS NOT NULL AND
       (NOT result.failed OR coalesce(array_to_string(result.msg,' '),'') NOT ILIKE '%' || expected || '%') THEN
        RAISE EXCEPTION 'Expected %, received % while saving %',coalesce(expected,'success'),result.msg,data;
    END IF;
    RETURN saved;
END $$;
