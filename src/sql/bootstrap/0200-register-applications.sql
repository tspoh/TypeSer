-- Input format 1 is supplied by ApplicationRegistryInstaller from validated typeser-demo-apps.json.
-- Register the applications and entry points declared by the selected deployment.
-- This is infrastructure registration in the host's existing transaction, not schema/runtime bootstrap.
DO $registration$
DECLARE
    input jsonb;
    mismatch text;
    field text;
    item jsonb;
BEGIN
    SELECT payload INTO STRICT input FROM pg_temp.r1_registration_input;
    IF jsonb_typeof(input) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Invalid registration input';
    END IF;
    IF input->'format' IS DISTINCT FROM '1'::jsonb
        OR (SELECT count(*) FROM jsonb_object_keys(input)) <> 8
        OR NOT (input ?& ARRAY['format','database','expectedSchemas','expectedEntries',
            'requiredSchemaIds','requiredEntryIds','permittedInsertSchemaIds','permittedInsertEntryIds'])
        OR jsonb_typeof(input->'database') IS DISTINCT FROM 'string'
        OR btrim(input->>'database') = '' THEN
        RAISE EXCEPTION 'Unsupported registration input format or fields';
    END IF;
    FOREACH field IN ARRAY ARRAY['expectedSchemas','expectedEntries','requiredSchemaIds',
        'requiredEntryIds','permittedInsertSchemaIds','permittedInsertEntryIds'] LOOP
        IF jsonb_typeof(input->field) IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Registration input field % must be an array', field;
        END IF;
    END LOOP;
    FOR item IN SELECT value FROM jsonb_array_elements(input->'expectedSchemas') LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid expected schema row';
        END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(item)) <> 3
            OR NOT (item ?& ARRAY['id','localNumber','authOrigin'])
            OR jsonb_typeof(item->'id') IS DISTINCT FROM 'string' OR btrim(item->>'id') = ''
            OR jsonb_typeof(item->'localNumber') IS DISTINCT FROM 'number'
            OR (item->>'localNumber') !~ '^[1-9][0-9]?$'
            OR jsonb_typeof(item->'authOrigin') NOT IN ('string','null') THEN
            RAISE EXCEPTION 'Invalid expected schema fields';
        END IF;
    END LOOP;
    FOR item IN SELECT value FROM jsonb_array_elements(input->'expectedEntries') LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid expected entry row';
        END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(item)) <> 5
            OR NOT (item ?& ARRAY['id','siteId','schema','requestMode','origin'])
            OR jsonb_typeof(item->'id') IS DISTINCT FROM 'number' OR (item->>'id') !~ '^[0-9]+$'
            OR jsonb_typeof(item->'siteId') IS DISTINCT FROM 'number' OR (item->>'siteId') !~ '^[0-9]+$'
            OR jsonb_typeof(item->'schema') NOT IN ('string','null')
            OR jsonb_typeof(item->'requestMode') NOT IN ('string','null')
            OR jsonb_typeof(item->'origin') NOT IN ('string','null') THEN
            RAISE EXCEPTION 'Invalid expected entry fields';
        END IF;
    END LOOP;
    IF EXISTS (SELECT FROM jsonb_to_recordset(input->'expectedSchemas') AS e(id text) GROUP BY id HAVING count(*) > 1)
        OR EXISTS (SELECT FROM jsonb_to_recordset(input->'expectedSchemas') AS e("localNumber" integer) GROUP BY "localNumber" HAVING count(*) > 1)
        OR EXISTS (SELECT FROM jsonb_to_recordset(input->'expectedEntries') AS e(id integer) GROUP BY id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Duplicate expected registration identity';
    END IF;
    IF NOT EXISTS (SELECT FROM jsonb_to_recordset(input->'expectedEntries') AS e(id integer,"siteId" integer,schema text,"requestMode" text)
            WHERE id=0 AND "siteId"=1 AND schema IS NULL AND "requestMode" IS NULL)
        OR NOT (input->'requiredEntryIds' @> '[0]'::jsonb) THEN
        RAISE EXCEPTION 'Expected and required ROOT 0 registration is mandatory';
    END IF;
    IF EXISTS (SELECT FROM jsonb_to_recordset(input->'expectedEntries') AS e(id integer,schema text,"requestMode" text)
        WHERE id<>0 AND ("requestMode" IS NULL OR NOT EXISTS
            (SELECT FROM jsonb_to_recordset(input->'expectedSchemas') AS s(id text) WHERE s.id=e.schema))) THEN
        RAISE EXCEPTION 'Expected entry schema is absent from expected schemas';
    END IF;
    FOREACH field IN ARRAY ARRAY['requiredSchemaIds','permittedInsertSchemaIds'] LOOP
        IF EXISTS (SELECT FROM jsonb_array_elements(input->field) AS v(value)
            WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR NOT EXISTS
                (SELECT FROM jsonb_to_recordset(input->'expectedSchemas') AS e(id text) WHERE to_jsonb(e.id)=value))
            OR EXISTS (SELECT FROM jsonb_array_elements(input->field) AS v(value) GROUP BY value HAVING count(*) > 1) THEN
            RAISE EXCEPTION 'Invalid schema subset %', field;
        END IF;
    END LOOP;
    FOREACH field IN ARRAY ARRAY['requiredEntryIds','permittedInsertEntryIds'] LOOP
        IF EXISTS (SELECT FROM jsonb_array_elements(input->field) AS v(value)
            WHERE jsonb_typeof(value) IS DISTINCT FROM 'number' OR (value #>> '{}') !~ '^[0-9]+$' OR NOT EXISTS
                (SELECT FROM jsonb_to_recordset(input->'expectedEntries') AS e(id integer) WHERE to_jsonb(e.id)=value))
            OR EXISTS (SELECT FROM jsonb_array_elements(input->field) AS v(value) GROUP BY value HAVING count(*) > 1) THEN
            RAISE EXCEPTION 'Invalid entry subset %', field;
        END IF;
    END LOOP;
    IF NOT ((input->'requiredSchemaIds') @> (input->'permittedInsertSchemaIds'))
        OR NOT ((input->'requiredEntryIds') @> (input->'permittedInsertEntryIds')) THEN
        RAISE EXCEPTION 'Permitted insertion must be required by this registration input';
    END IF;
    IF EXISTS (SELECT FROM jsonb_to_recordset(input->'expectedEntries') AS e(id integer,schema text)
        WHERE schema IS NOT NULL AND input->'requiredEntryIds' @> jsonb_build_array(e.id)
            AND NOT (input->'requiredSchemaIds' ? e.schema)) THEN
        RAISE EXCEPTION 'Required entry schema is not required';
    END IF;
    IF current_database() IS DISTINCT FROM input->>'database' THEN
        RAISE EXCEPTION 'Registry database mismatch: expected %, connected to %', input->>'database', current_database();
    END IF;
    LOCK TABLE app.entity_schema, app.entity_root_entry_point IN SHARE ROW EXCLUSIVE MODE;

    -- Full expected rows govern existing-state validation, including unselected registrations.
    SELECT s.id INTO mismatch FROM app.entity_schema s
    LEFT JOIN jsonb_to_recordset(input->'expectedSchemas') AS expected(id text, "localNumber" integer, "authOrigin" text) ON expected.id=s.id
    WHERE expected.id IS NULL OR s.local_number IS DISTINCT FROM expected."localNumber"
        OR s.auth_origin IS DISTINCT FROM expected."authOrigin"
    ORDER BY s.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Schema registration % differs from typeser-demo-apps.json; explicit reconciliation is required', mismatch;
    END IF;

    SELECT e.id::text INTO mismatch FROM app.entity_root_entry_point e
    LEFT JOIN jsonb_to_recordset(input->'expectedEntries') AS expected(id integer, "siteId" integer, schema text, "requestMode" text, origin text) ON expected.id=e.id
    WHERE NOT e.deleted AND (expected.id IS NULL OR e.site_id IS DISTINCT FROM expected."siteId"
        OR e.schema IS DISTINCT FROM expected.schema OR e.request_mode IS DISTINCT FROM expected."requestMode"
        OR e.origin IS DISTINCT FROM expected.origin)
    ORDER BY e.id LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'Entry-point registration % differs from typeser-demo-apps.json; explicit reconciliation is required', mismatch;
    END IF;
    IF EXISTS (SELECT FROM app.entity_root_entry_point e
        JOIN jsonb_to_recordset(input->'expectedEntries') AS expected(id integer) ON e.id=expected.id WHERE e.deleted) THEN
        RAISE EXCEPTION 'A declared entry point is deleted; explicit reconciliation is required';
    END IF;

    -- Fail all non-permitted missing requirements before either insertion statement.
    IF EXISTS (SELECT FROM jsonb_array_elements_text(input->'requiredSchemaIds') AS required(id)
        WHERE NOT (input->'permittedInsertSchemaIds' ? required.id)
            AND NOT EXISTS (SELECT FROM app.entity_schema s WHERE s.id=required.id))
      OR EXISTS (SELECT FROM jsonb_array_elements_text(input->'requiredEntryIds') AS required(id)
        WHERE NOT (input->'permittedInsertEntryIds' @> jsonb_build_array(required.id::integer))
            AND NOT EXISTS (SELECT FROM app.entity_root_entry_point e WHERE e.id=required.id::integer AND NOT e.deleted)) THEN
        RAISE EXCEPTION 'Required registrations are not provisioned; explicit bootstrap is required';
    END IF;

    IF jsonb_array_length(input->'permittedInsertSchemaIds') > 0 THEN
        INSERT INTO app.entity_schema(id,local_number,auth_origin)
        SELECT id,"localNumber","authOrigin" FROM jsonb_to_recordset(input->'expectedSchemas')
            AS expected(id text, "localNumber" integer, "authOrigin" text)
        WHERE input->'permittedInsertSchemaIds' ? expected.id
            AND NOT EXISTS (SELECT FROM app.entity_schema s WHERE s.id=expected.id);
    END IF;
    IF jsonb_array_length(input->'permittedInsertEntryIds') > 0 THEN
        INSERT INTO app.entity_root_entry_point(id,site_id,schema,request_mode,origin)
        SELECT id,"siteId",schema,"requestMode",origin FROM jsonb_to_recordset(input->'expectedEntries')
            AS expected(id integer, "siteId" smallint, schema text, "requestMode" text, origin text)
        WHERE input->'permittedInsertEntryIds' @> jsonb_build_array(expected.id)
            AND NOT EXISTS (SELECT FROM app.entity_root_entry_point e WHERE e.id=expected.id);
    END IF;
    IF EXISTS (SELECT FROM jsonb_array_elements_text(input->'requiredSchemaIds') AS required(id)
            WHERE NOT EXISTS (SELECT FROM app.entity_schema s WHERE s.id=required.id))
      OR EXISTS (SELECT FROM jsonb_array_elements_text(input->'requiredEntryIds') AS required(id)
            WHERE NOT EXISTS (SELECT FROM app.entity_root_entry_point e WHERE e.id=required.id::integer AND NOT e.deleted)) THEN
        RAISE EXCEPTION 'Required registrations remain missing';
    END IF;
END;
$registration$;
