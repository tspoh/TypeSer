--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_stock_pack_status CASCADE;
CREATE PROCEDURE event_demo_stock_pack_status(
    IN ctx a_ctx,
    IN input_value demo_stock_pack_input,
    INOUT result a_result,
    OUT output_value demo_stock_pack_result
) AS
--MD>>
$body$
BEGIN
    SELECT coalesce(p.small_kinds, 0), coalesce(p.large_kinds, 0), coalesce(p.documents, 0), coalesce(p.minimum_documents, 0),
           (SELECT coalesce(bool_or(g.catalogs$) AND bool_or(g.documents$), false)
            FROM demo_stock_access g WHERE g.all_warehouses$
              AND ((NOT g.group$ AND g.account$ = ctx.current_user_ref) OR (g.group$ AND ctx.current_user_ref = ANY(g.members$))))
           AND a_runtime_write_refusal(ctx) IS NULL
    INTO output_value.small_kinds$, output_value.large_kinds$, output_value.documents$, output_value.minimum_documents$, output_value.can_load$
    FROM (VALUES (true)) s(id) LEFT JOIN demo_stock_pack_progress p ON p.singleton = s.id;
END;
$body$ LANGUAGE plpgsql;
