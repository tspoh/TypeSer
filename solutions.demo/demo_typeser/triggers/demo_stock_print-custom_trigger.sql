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
        WITH doc_lines AS (
            SELECT i, s.ref$ AS sku_ref, s.code$ AS sku_code, s.description$ AS sku_name,
                u.ref$ AS uom_ref, u.description$ AS unit_name,
                (d.lines$[i]).quantity$ AS quantity, (d.lines$[i]).plan$ AS plan, (d.lines$[i]).actual$ AS actual
            FROM generate_subscripts(d.lines$,1) i
            JOIN demo_sku s ON s.ref$=(d.lines$[i]).sku$
            JOIN demo_uom u ON u.ref$=s.uom$
        ),
        doc_uoms AS (
            -- Distinct catalog units can share a printed name or contain "(unit N)".
            -- Assign collision-free labels once per catalog unit on this document.
            SELECT uom_ref, unit_name,
                row_number() OVER (PARTITION BY unit_name ORDER BY uom_ref) AS unit_number,
                count(*) OVER () AS doc_uom_count,
                array_agg(unit_name) OVER () AS all_names
            FROM (SELECT DISTINCT uom_ref, unit_name FROM doc_lines) u
        ),
        unit_labels AS (
            SELECT du.uom_ref,
                CASE WHEN du.unit_number = 1 THEN du.unit_name
                     ELSE (
                         SELECT format('%s (unit %s)', du.unit_name, g)
                         FROM generate_series(2, du.doc_uom_count + 2) AS g
                         WHERE format('%s (unit %s)', du.unit_name, g) <> ALL(du.all_names)
                         ORDER BY g
                         OFFSET du.unit_number - 2 LIMIT 1
                     )
                END AS printed_unit
            FROM doc_uoms du
        )
        SELECT coalesce(array_agg(ROW(line.sku_ref,line.sku_code,line.sku_name,
            ul.printed_unit,line.quantity,line.plan,line.actual)::demo_print_line ORDER BY line.i),ARRAY[]::demo_print_line[]) AS rows
        FROM doc_lines line
        JOIN unit_labels ul ON ul.uom_ref = line.uom_ref
    ) items
    WHERE cardinality(items.rows)=coalesce(cardinality(d.lines$),0)
      AND (k.predefined_name$ <> 'transfer$' OR dest.ref$ IS NOT NULL)
    $visible$, current_schema(), ARRAY[input_value.documents$::text])::demo_print_document[];
    IF cardinality(output_value.documents$) <> cardinality(input_value.documents$) THEN
        CALL a_log_error(result.msg,result.failed,'One or more selected documents are unavailable.');
    END IF;
END;
$body$ LANGUAGE plpgsql;
