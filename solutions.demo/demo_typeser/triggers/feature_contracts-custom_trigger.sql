--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_feature_contracts CASCADE;
CREATE PROCEDURE event_feature_contracts(
    IN ctx a_ctx,
    IN input_value demo_link_input,
    INOUT result a_result,
    OUT output_value demo_link_result
) AS
--MD>>
$body$
DECLARE
    plan json;
    indexes text;
    settings demo_practice_settings;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF input_value.key$ = 'sku-storage' THEN
        SELECT string_agg(indexrelid::regclass::text, ', ' ORDER BY indexrelid::regclass::text)
            INTO indexes FROM pg_index WHERE indrelid = 'demo_sku'::regclass AND indisvalid AND indisready;
        SELECT * INTO STRICT settings FROM demo_practice_settings;
        EXECUTE 'EXPLAIN (FORMAT JSON, COSTS OFF) SELECT code$ FROM demo_sku WHERE ref$ = $1'
            INTO plan USING predefined_value_$('demo_sku.oats$')::"demo_sku$_ref";
        output_value.message$ := format(E'SKU reference   %s\nItem kind   %s\nUnit of measure   %s\n\nSKU indexes\n%s\n\nLookup plan for Rolled oats\n%s\n\nPractice settings\nWork day   %s h\nPlanning horizon   %s days',
            pg_typeof((NULL::demo_sku).ref$), pg_typeof((NULL::demo_sku).kind$), pg_typeof((NULL::demo_sku).uom$),
            indexes, jsonb_pretty((plan->0->'Plan')::jsonb), settings.work_hours$, settings.horizon_days$);
        RETURN;
    END IF;
    IF input_value.key$='settings' THEN
        SELECT format('Work day: %s hours. Planning horizon: %s days.', work_hours$, horizon_days$)
            INTO STRICT output_value.message$ FROM demo_practice_settings;
        RETURN;
    END IF;
    IF input_value.key$ = 'practice-summary-index' THEN
        SELECT string_agg(format('[%s] %s', am.amname, pg_get_indexdef(idx.oid)),
                          E'\n' ORDER BY am.amname, idx.relname)
        INTO output_value.message$
        FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_class tab ON tab.oid = i.indrelid
        JOIN pg_catalog.pg_namespace ns ON ns.oid = tab.relnamespace
        JOIN pg_catalog.pg_class idx ON idx.oid = i.indexrelid
        JOIN pg_catalog.pg_am am ON am.oid = idx.relam
        JOIN pg_catalog.pg_attribute attr ON attr.attrelid = tab.oid AND attr.attname = 'description$'
        WHERE ns.nspname = current_schema() AND tab.relname = 'demo_feature_ticket' AND i.indisvalid AND i.indisready
          AND EXISTS (SELECT FROM pg_catalog.pg_depend dep
                      WHERE dep.classid = 'pg_catalog.pg_class'::regclass AND dep.objid = idx.oid
                        AND dep.refclassid = dep.classid AND dep.refobjid = tab.oid AND dep.refobjsubid = attr.attnum);
        IF output_value.message$ IS NULL THEN
            CALL a_log_error(result.msg, result.failed, 'No valid index references the Practice ticket summary.');
        END IF;
        SELECT format('Reference domain: %s', format_type(atttypid,atttypmod)) || E'\n' || output_value.message$
            INTO output_value.message$ FROM pg_attribute WHERE attrelid='demo_feature_ticket'::regclass AND attname='ref$';
        RETURN;
    END IF;
    SELECT string_agg((tool->>'name') || ' — ' || (tool->>'description'), E'\n' ORDER BY n)
        INTO STRICT output_value.message$
    FROM jsonb_array_elements(a_api_definition(a_runtime_site_ref(3::smallint))->'operations') WITH ORDINALITY t(tool,n);
    IF output_value.message$ IS NULL THEN CALL a_log_error(result.msg, result.failed, 'No published tool definitions on the integration site.'); END IF;
END;
$body$ LANGUAGE plpgsql;
