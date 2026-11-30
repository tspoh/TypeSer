-- Journal reads use the ordinary Dynamic View executor. The configuration owns the RLS predicate.
-- Raw audit UUIDs outlive metadata and objects. Resolve only a currently visible target.
-- Invoker security is essential: the list executor calls this as r1_runtime.
-- Target names are compiled from private metadata before entering the runtime role.
CREATE FUNCTION a_event_log_object_ref(in_ref uuid, in_targets jsonb) RETURNS uuid AS
$$
DECLARE
    target jsonb;
    visible boolean;
BEGIN
    IF in_ref IS NULL OR replace(in_ref::text, '-', '') ~ '^0{28}' THEN RETURN NULL; END IF;
    target := in_targets -> ('1' || right(in_ref::text, 4));
    IF target IS NULL THEN RETURN NULL; END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I = $1)',
        target ->> 0, target ->> 1, target ->> 2) INTO visible USING in_ref;
    RETURN CASE WHEN visible THEN in_ref ELSE NULL END;
END;
$$ LANGUAGE plpgsql STABLE SECURITY INVOKER;
REVOKE ALL ON FUNCTION a_event_log_object_ref(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION a_event_log_object_ref(uuid, jsonb) TO r1_runtime;

CREATE FUNCTION a_event_log_publish_read_model() RETURNS void AS
$$
DECLARE
    text_id text;
    version_id text;
BEGIN
    SELECT id INTO STRICT text_id FROM a_type_map WHERE type_name = 'sys_string';
    SELECT id INTO STRICT version_id FROM a_type_map WHERE type_name = 'sys_integer';
    INSERT INTO a_type_map(t_typ,typ,id,type_name,pg_object_kind,type_oid,class_oid,sites,reference_type_ids)
    VALUES
        ('t','md_catalog','1f830','a_event_log','table',NULL,'a_event_log'::regclass,
            ARRAY(SELECT DISTINCT unnest(sites) FROM a_type_map WHERE t_typ = 't'),'{}'),
        ('f','md_catalog','f830','a_event_log_ref','domain','a_event_log_ref'::regtype,NULL,
            '{}',ARRAY['1f830']);

    -- Identity/version/presentation are source-backed. Audit DTO columns are explicitly typed query projections.
    INSERT INTO a_type_field_map(owner_t_typ,owner_typ,owner_id,owner_name,field_typ,field_id,field_name,
        field_type_id,field_type_t_typ,field_type_typ,field_type_name,pg_object_kind,class_oid,attnum,
        included_in_representation,included_in_search_representation)
    SELECT 't','md_catalog','1f830','a_event_log','s',mapping.field_id,attribute.attname,
        mapping.type_id,types.t_typ,types.typ,types.type_name,'table','a_event_log'::regclass,attribute.attnum,
        mapping.field_id = '-2',mapping.field_id = '-2'
    FROM (VALUES ('ref$','-1','f830'),('version$','-16',version_id),('event','-2',text_id)) mapping(name,field_id,type_id)
    JOIN pg_attribute attribute ON attribute.attrelid = 'a_event_log'::regclass AND attribute.attname = mapping.name
    JOIN a_type_map types ON types.id = mapping.type_id;

    EXECUTE format('CREATE OR REPLACE FUNCTION %1$I.presentation(%1$I.a_event_log) RETURNS %1$I.sys_string '
        'LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, %1$I, pg_temp '
        'BEGIN ATOMIC SELECT ($1).event::%1$I.sys_string; END', current_schema());
    UPDATE a_type_map SET presentation_function_oid = to_regprocedure(format('%I.presentation(%I.a_event_log)',
        current_schema(),current_schema())) WHERE id = '1f830';
    EXECUTE format('REVOKE ALL ON FUNCTION %I.presentation(a_event_log) FROM PUBLIC',current_schema());
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.presentation(a_event_log) TO r1_runtime',current_schema());
    GRANT SELECT ON a_event_log TO r1_runtime;
    -- With no configuration policy, RLS denies every runtime row.
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_event_log_publish_read_model() FROM PUBLIC, r1_runtime;
