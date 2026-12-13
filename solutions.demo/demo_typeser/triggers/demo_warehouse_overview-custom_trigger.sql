--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_warehouse_overview CASCADE;
CREATE PROCEDURE event_demo_warehouse_overview(
    IN ctx a_ctx,
    IN input_value demo_stock_balance_input,
    INOUT result a_result,
    OUT output_value demo_warehouse_overview
) AS
--MD>>
$portal$
DECLARE
    selected uuid := input_value.warehouse$;
    stock_sql text;
    minimum_sql text;
    stock_args jsonb;
    minimum_args jsonb;
BEGIN
    -- Compose both virtual tables before entering the runtime role. The planner
    -- selects current totals, a calculated period plus movements, or the raw slice.
    SELECT p.out_sql, p.out_bindings INTO STRICT stock_sql, stock_args
    FROM a_register_balance_relational_plan(
        (SELECT id FROM a_type_map WHERE class_oid = 'demo_sku_stock$balance'::regclass AND t_typ = 't'),
        NULL::timestamp, NULL::uuid, true, '{}'::jsonb, 'stock') p;
    SELECT p.out_sql, p.out_bindings INTO STRICT minimum_sql, minimum_args
    FROM a_register_slice_relational_plan(
        (SELECT id FROM a_type_map WHERE class_oid = 'demo_sku_minimum'::regclass AND t_typ = 't'),
        'last', NULL::timestamp, NULL::uuid, NULL::bigint, true, '{}'::jsonb, 'minimums') p;
    output_value.warehouses$ := a_execute_rls_register_array_query(format($cards$
        WITH positions AS (
            SELECT warehouse$,sku$,coalesce(b.quantity$,0) AS qty,m.minimum$
            FROM (SELECT (record_value).* FROM (%1$s) stock) b
            FULL JOIN (SELECT (record_value).* FROM (%2$s) minimums) m USING(warehouse$,sku$)
        ), counts AS (
            SELECT warehouse$,count(*) AS items,count(*) FILTER (WHERE qty<minimum$) AS shortages FROM positions GROUP BY warehouse$
        ), journals AS (
            SELECT warehouse$,count(*) AS docs FROM (
                SELECT warehouse$ FROM demo_purchase_receipt
                UNION ALL SELECT warehouse$ FROM demo_sales_invoice
                UNION ALL SELECT warehouse$ FROM demo_stock_transfer
                UNION ALL SELECT destination$ FROM demo_stock_transfer
                UNION ALL SELECT warehouse$ FROM demo_stock_write_off
                UNION ALL SELECT warehouse$ FROM demo_warehouse_audit
                UNION ALL SELECT warehouse$ FROM demo_minimum_stock
            ) ends GROUP BY warehouse$
        )
        SELECT coalesce(array_agg(ROW(w.ref$,w.description$,w.public$,coalesce(c.items,0),coalesce(c.shortages,0),coalesce(j.docs,0))::demo_warehouse_summary
            ORDER BY w.public$ DESC,w.description$),'{}')
        FROM demo_warehouse w LEFT JOIN counts c ON c.warehouse$=w.ref$ LEFT JOIN journals j ON j.warehouse$=w.ref$
        WHERE NOT w.is_group$ AND NOT w.is_deleted$
    $cards$,stock_sql,minimum_sql),current_schema(),stock_args || minimum_args)::demo_warehouse_summary[];
    IF NOT EXISTS (SELECT FROM unnest(output_value.warehouses$) w WHERE w.warehouse$=selected) THEN
        IF selected IS NOT NULL AND selected::text NOT LIKE '00000000-0000-0000-0000-00000000____' THEN
            CALL a_log_error(result.msg,result.failed,'Select a visible warehouse.'); RETURN;
        END IF;
        selected := (output_value.warehouses$[1]).warehouse$;
    END IF;
    output_value.positions$ := a_execute_rls_register_array_query(format($positions$
        WITH quantities AS (
            SELECT (record_value).sku$, (record_value).quantity$ FROM (%1$s) stock
            WHERE (record_value).warehouse$=($2->>'warehouse')::uuid
        ), limits AS (
            SELECT (record_value).sku$, (record_value).minimum$ FROM (%2$s) minimums
            WHERE (record_value).warehouse$=($2->>'warehouse')::uuid
        )
        SELECT coalesce(array_agg(ROW(s.ref$,s.description$,u.description$,coalesce(q.quantity$,0),coalesce(l.minimum$,0),l.minimum$ IS NOT NULL)::demo_warehouse_position
            ORDER BY (coalesce(q.quantity$,0)<l.minimum$) DESC NULLS LAST,s.description$,s.ref$),'{}')
        FROM quantities q FULL JOIN limits l USING(sku$)
        JOIN demo_sku s ON s.ref$=coalesce(q.sku$,l.sku$) JOIN demo_uom u ON u.ref$=s.uom$
    $positions$,stock_sql,minimum_sql),current_schema(),
        stock_args || minimum_args || jsonb_build_object('warehouse',selected))::demo_warehouse_position[];
    output_value.documents$ := a_execute_rls_register_array_query($journal$
        WITH all_docs AS (
            SELECT ref$::uuid AS ref$, code$, 'Purchase receipt'::text AS kind, date$, warehouse$::uuid AS warehouse$, NULL::uuid AS destination$, posted$
            FROM demo_purchase_receipt WHERE warehouse$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, code$, 'Sales invoice'::text, date$, warehouse$::uuid, NULL::uuid, posted$
            FROM demo_sales_invoice WHERE warehouse$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, code$, 'Stock transfer'::text, date$, warehouse$::uuid, destination$::uuid, posted$
            FROM demo_stock_transfer WHERE warehouse$ = $1::uuid OR destination$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, code$, 'Stock write-off'::text, date$, warehouse$::uuid, NULL::uuid, posted$
            FROM demo_stock_write_off WHERE warehouse$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, code$, 'Warehouse audit'::text, date$, warehouse$::uuid, NULL::uuid, posted$
            FROM demo_warehouse_audit WHERE warehouse$ = $1::uuid
            UNION ALL
            SELECT ref$::uuid, code$, 'Minimum stock level'::text, date$, warehouse$::uuid, NULL::uuid, posted$
            FROM demo_minimum_stock WHERE warehouse$ = $1::uuid
        )
        SELECT coalesce(array_agg(ROW(d.ref$,d.code$,d.kind,d.date$,w.description$,coalesce(dest.description$,''),d.posted$,'',0)::demo_warehouse_entry
            ORDER BY d.date$ DESC,d.ref$),'{}')
        FROM (SELECT * FROM all_docs ORDER BY date$ DESC, ref$ LIMIT 100) d
        JOIN demo_warehouse w ON w.ref$ = d.warehouse$
        LEFT JOIN demo_warehouse dest ON dest.ref$ = d.destination$
    $journal$,current_schema(),ARRAY[selected::text])::demo_warehouse_entry[];
    output_value.movements$ := a_execute_rls_register_array_query($ledger$
        WITH ordered_mov AS MATERIALIZED (
            SELECT r.recorder$::uuid AS recorder$, r.rn$, r.period$, r.warehouse$, r.sku$,
                CASE WHEN r.is_debit$ THEN r.quantity$ ELSE -r.quantity$ END AS qty
            FROM demo_sku_stock r
            WHERE r.warehouse$ = $1::uuid AND r.active$
            ORDER BY r.period$ DESC, r.recorder$::uuid, r.rn$
        )
        SELECT coalesce(array_agg(ROW(m.recorder$,m.code$,m.kind,m.period$,m.warehouse,'',true,m.sku,m.qty)::demo_warehouse_entry
            ORDER BY m.period$ DESC,m.recorder$,m.rn$),'{}') FROM (
            SELECT r.recorder$, r.rn$, r.period$, d.code$, d.kind, w.description$ AS warehouse, s.description$ AS sku, r.qty
            FROM ordered_mov r
            JOIN LATERAL (
                SELECT code$, 'Purchase receipt'::text AS kind FROM demo_purchase_receipt WHERE ref$ = r.recorder$
                UNION ALL SELECT code$, 'Sales invoice'::text FROM demo_sales_invoice WHERE ref$ = r.recorder$
                UNION ALL SELECT code$, 'Stock transfer'::text FROM demo_stock_transfer WHERE ref$ = r.recorder$
                UNION ALL SELECT code$, 'Stock write-off'::text FROM demo_stock_write_off WHERE ref$ = r.recorder$
                UNION ALL SELECT code$, 'Warehouse audit'::text FROM demo_warehouse_audit WHERE ref$ = r.recorder$
            ) d ON true
            JOIN demo_warehouse w ON w.ref$ = r.warehouse$
            JOIN demo_sku s ON s.ref$ = r.sku$
            LIMIT 100
        ) m
    $ledger$,current_schema(),ARRAY[selected::text])::demo_warehouse_entry[];
END;
$portal$ LANGUAGE plpgsql;
