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

-- SQL-standard BEGIN ATOMIC bodies are stored as parsed trees. Keep the
-- original generated DDL and require the very same pg_proc row, including
-- its version after grants. Two changes in one transaction can share xmin.
-- A moved tuple safely causes a cache miss, never a lookup by location.
CREATE FUNCTION a_publish_presentation(in_type oid, in_name text, in_definition text)
RETURNS oid LANGUAGE plpgsql AS $publish$
DECLARE
    published oid;
BEGIN
    SELECT p.oid INTO published
      FROM a_presentation_cache cache
      JOIN pg_proc p ON p.oid=cache.function_oid AND p.xmin=cache.function_version AND p.ctid=cache.function_tuple
     WHERE cache.argument_type=in_type AND cache.definition_sql=in_definition
       AND p.pronamespace=current_schema()::regnamespace AND p.proname='presentation'
       AND p.pronargs=1 AND p.proargtypes[0]=in_type
       AND p.prorettype='sys_string'::regtype AND p.proowner=current_user::regrole;
    IF FOUND THEN RETURN published; END IF;

    EXECUTE in_definition;
    published := to_regprocedure(format('%1$I.presentation(%1$I.%2$I)',current_schema(),in_name));
    EXECUTE format('REVOKE ALL ON FUNCTION %1$I.presentation(%1$I.%2$I) FROM PUBLIC',current_schema(),in_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %1$I.presentation(%1$I.%2$I) TO r1_runtime',current_schema(),in_name);
    INSERT INTO a_presentation_cache(argument_type,function_oid,function_version,function_tuple,definition_sql)
        SELECT in_type,p.oid,p.xmin,p.ctid,in_definition FROM pg_proc p
         WHERE p.oid=published AND p.proargtypes[0]=in_type
        ON CONFLICT (argument_type) DO UPDATE SET function_oid=excluded.function_oid,
            function_version=excluded.function_version,function_tuple=excluded.function_tuple,
            definition_sql=excluded.definition_sql;
    IF NOT FOUND THEN RAISE EXCEPTION 'Presentation publication failed for %',in_name; END IF;
    RETURN published;
END $publish$;
REVOKE ALL ON FUNCTION a_publish_presentation(oid,text,text) FROM PUBLIC, r1_runtime;

CREATE FUNCTION a_event_log_publish_read_model() RETURNS void AS
$$
DECLARE
    text_id text;
    version_id text;
BEGIN
    SELECT id INTO STRICT text_id FROM pg_temp.conf_next_types WHERE type_name = 'sys_string';
    SELECT id INTO STRICT version_id FROM pg_temp.conf_next_types WHERE type_name = 'sys_integer';
    INSERT INTO pg_temp.conf_next_types(t_typ,typ,id,type_name,pg_object_kind,type_oid,class_oid,sites,reference_type_ids)
    VALUES
        ('t','md_catalog','1f830','a_event_log','table',NULL,'a_event_log'::regclass,
            ARRAY(SELECT DISTINCT unnest(sites) FROM pg_temp.conf_next_types WHERE t_typ = 't' ORDER BY 1),'{}'),
        ('f','md_catalog','f830','a_event_log_ref','domain','a_event_log_ref'::regtype,NULL,
            '{}',ARRAY['1f830']);

    -- Identity/version/presentation are source-backed. Audit DTO columns are explicitly typed query projections.
    INSERT INTO pg_temp.conf_next_fields(owner_t_typ,owner_typ,owner_id,owner_name,field_typ,field_id,field_name,
        field_type_id,field_type_t_typ,field_type_typ,field_type_name,pg_object_kind,class_oid,attnum,
        included_in_representation,included_in_search_representation)
    SELECT 't','md_catalog','1f830','a_event_log','s',mapping.field_id,attribute.attname,
        mapping.type_id,types.t_typ,types.typ,types.type_name,'table','a_event_log'::regclass,attribute.attnum,
        mapping.field_id = '-2',mapping.field_id = '-2'
    FROM (VALUES ('ref$','-1','f830'),('version$','-16',version_id),('event','-2',text_id)) mapping(name,field_id,type_id)
    JOIN pg_attribute attribute ON attribute.attrelid = 'a_event_log'::regclass AND attribute.attname = mapping.name
    JOIN pg_temp.conf_next_types types ON types.id = mapping.type_id;

    UPDATE pg_temp.conf_next_types SET presentation_function_oid = a_publish_presentation('a_event_log'::regtype,'a_event_log',
        format('CREATE OR REPLACE FUNCTION %1$I.presentation(%1$I.a_event_log) RETURNS %1$I.sys_string '
        'LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, %1$I, pg_temp '
        'BEGIN ATOMIC SELECT ($1).event::%1$I.sys_string; END', current_schema())) WHERE id = '1f830';
    GRANT SELECT ON a_event_log TO r1_runtime;
    -- With no configuration policy, RLS denies every runtime row.
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_event_log_publish_read_model() FROM PUBLIC, r1_runtime;
