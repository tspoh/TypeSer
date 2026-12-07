-- Closed scalar/reference objects and bounded Memory Object table rows.
-- Application protocol adapters belong to configuration.
CREATE OR REPLACE FUNCTION a_api_map_json(in_data jsonb, in_contract jsonb, in_to_ids boolean)
RETURNS jsonb LANGUAGE plpgsql AS $api_map$
DECLARE
    field record;
    value jsonb;
    input_key text;
    output_key text;
    out_data jsonb := '{}';
    pending jsonb;
    node jsonb;
    node_data jsonb;
    node_contract jsonb;
    node_path text[];
    node_depth integer;
    mapped_object jsonb;
    mapped_array jsonb;
    row_value jsonb;
    row_index integer;
    row_contract jsonb;
BEGIN
    IF jsonb_typeof(in_data) IS DISTINCT FROM 'object' OR octet_length(in_data::text) > 16384 THEN
        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API payload must be a bounded object';
    END IF;
    pending := jsonb_build_array(jsonb_build_object('data',in_data,'contract',in_contract,'path','[]'::jsonb,'depth',0));
    WHILE jsonb_array_length(pending) > 0 LOOP
            node := pending -> (jsonb_array_length(pending)-1);
            pending := pending - (jsonb_array_length(pending)-1);
            node_data := node -> 'data'; node_contract := node -> 'contract'; node_depth := (node ->> 'depth')::integer;
            node_path := ARRAY(SELECT jsonb_array_elements_text(node -> 'path'));
            IF node_depth > 2 OR jsonb_typeof(node_data) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API table rows must be bounded objects';
            END IF;
            IF (SELECT count(*) FROM jsonb_object_keys(node_data)) <>
               (SELECT count(*) FROM jsonb_object_keys(node_contract -> 'fields')) THEN
                RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API payload contains missing or unknown fields';
            END IF;
            mapped_object := '{}';
            FOR field IN SELECT entry.key, entry.value AS spec FROM jsonb_each(node_contract -> 'schema' -> 'properties') entry LOOP
                input_key := CASE WHEN in_to_ids THEN field.key ELSE node_contract -> 'fields' ->> field.key END;
                output_key := CASE WHEN in_to_ids THEN node_contract -> 'fields' ->> field.key ELSE field.key END;
                value := node_data -> input_key;
                IF value IS NULL OR value = 'null'::jsonb THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API fields are required and non-null'; END IF;
                IF field.spec ->> 'type' = 'string' THEN
                    IF jsonb_typeof(value) <> 'string' THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid API string'; END IF;
                    IF field.spec ? 'maxLength' AND length(value #>> '{}') > (field.spec ->> 'maxLength')::integer THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API string is too long';
                    END IF;
                    IF field.spec ? 'pattern' AND (value #>> '{}') !~ (field.spec ->> 'pattern') THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid API string format';
                    END IF;
                ELSIF field.spec ->> 'type' = 'boolean' THEN
                    IF jsonb_typeof(value) <> 'boolean' THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid API boolean'; END IF;
                ELSIF field.spec ->> 'type' IN ('integer', 'number') THEN
                    IF jsonb_typeof(value) <> 'number' THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid API number'; END IF;
                    IF field.spec ->> 'type' = 'integer' AND (value::text)::numeric <> trunc((value::text)::numeric) THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid API integer';
                    END IF;
                    IF field.spec ? 'minimum' AND (value::text)::numeric < (field.spec ->> 'minimum')::numeric
                       OR field.spec ? 'maximum' AND (value::text)::numeric > (field.spec ->> 'maximum')::numeric THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API number exceeds its qualifier';
                    END IF;
                ELSIF field.spec ->> 'type' = 'array' THEN
                    row_contract := node_contract -> 'collections' -> field.key;
                    IF field.spec ->> 'maxItems' IS DISTINCT FROM '10' OR node_depth >= 2
                        OR jsonb_typeof(row_contract) IS DISTINCT FROM 'object' THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Unsupported API table contract';
                    END IF;
                    IF jsonb_typeof(value) IS DISTINCT FROM 'array' THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API table requires an array';
                    END IF;
                    IF jsonb_array_length(value) > 10 THEN
                        RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='API table exceeds its row bound';
                    END IF;
                    mapped_array := '[]';
                    FOR row_value,row_index IN SELECT entry.value,(entry.ordinality-1)::integer
                        FROM jsonb_array_elements(value) WITH ORDINALITY entry LOOP
                        mapped_array := mapped_array || '[{}]'::jsonb;
                        pending := pending || jsonb_build_array(jsonb_build_object('data',row_value,'contract',row_contract,
                            'path',to_jsonb(node_path || output_key || row_index::text),'depth',node_depth+1));
                    END LOOP;
                    value := mapped_array;
                ELSE RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Unsupported API field';
                END IF;
                mapped_object := mapped_object || jsonb_build_object(output_key, value);
            END LOOP;
            IF cardinality(node_path)=0 THEN out_data := mapped_object;
            ELSE out_data := jsonb_set(out_data,node_path,mapped_object,true); END IF;
    END LOOP;
    RETURN out_data;
END; $api_map$;

REVOKE ALL ON FUNCTION a_api_map_json(jsonb,jsonb,boolean) FROM PUBLIC,r1_runtime;
