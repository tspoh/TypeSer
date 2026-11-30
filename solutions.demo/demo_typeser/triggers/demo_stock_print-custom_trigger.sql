--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_stock_print CASCADE;
CREATE PROCEDURE event_demo_stock_print(
    IN ctx a_ctx,
    IN input_value demo_print_request,
    INOUT result a_result,
    OUT output_value demo_print_batch
) AS
--MD>>
$body$
BEGIN
    -- Resolve headers, references and all lines in the same statement snapshot under the admitted RLS role.
    output_value.documents$ := a_execute_rls_register_array_query($visible$
    SELECT coalesce(array_agg(ROW(d.ref$, k.predefined_name$, d.code$, d.date$, d.posted$, w.description$,
        coalesce(dest.description$, ''), items.rows)::demo_print_document ORDER BY picked.position), ARRAY[]::demo_print_document[])
    FROM unnest($1::uuid[]) WITH ORDINALITY picked(ref,position)
    JOIN demo_stock_document d ON d.ref$=picked.ref
    JOIN demo_stock_kind k ON k.ref$=d.kind$
    JOIN demo_warehouse w ON w.ref$=d.warehouse$
    LEFT JOIN demo_warehouse dest ON dest.ref$=d.destination$
    CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(ROW(s.ref$,s.code$,s.description$,u.description$,(d.lines$[i]).quantity$,
            (d.lines$[i]).plan$,(d.lines$[i]).actual$)::demo_print_line ORDER BY i),ARRAY[]::demo_print_line[]) AS rows
        FROM generate_subscripts(d.lines$,1) i
        JOIN demo_sku s ON s.ref$=(d.lines$[i]).sku$
        JOIN demo_uom u ON u.ref$=s.uom$
    ) items
    WHERE cardinality(items.rows)=coalesce(cardinality(d.lines$),0)
      AND (k.predefined_name$ <> 'transfer$' OR dest.ref$ IS NOT NULL)
    $visible$, current_schema(), ARRAY[input_value.documents$::text])::demo_print_document[];
    IF cardinality(output_value.documents$) <> cardinality(input_value.documents$) THEN
        CALL a_log_error(result.msg,result.failed,'One or more selected documents are unavailable.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
