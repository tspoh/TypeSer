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
BEGIN
    -- Aggregate the visible relations once for every card. Materialized totals keep work independent
    -- of the number of document lines. The last slice includes minima for items with zero stock.
    output_value.warehouses$ := a_execute_rls_register_array_query($cards$
        WITH positions AS (
            SELECT warehouse$,sku$,coalesce(b.quantity$,0) AS qty,m.minimum$
            FROM (SELECT warehouse$,sku$,quantity$ FROM demo_sku_stock$balance WHERE period$=timestamp '3999-11-01') b
            FULL JOIN demo_sku_minimum$slice_last m USING(warehouse$,sku$)
        ), counts AS (
            SELECT warehouse$,count(*) AS items,count(*) FILTER (WHERE qty<minimum$) AS shortages FROM positions GROUP BY warehouse$
        ), journals AS (
            SELECT warehouse$,count(*) AS docs FROM (
                SELECT warehouse$ FROM demo_stock_document UNION ALL SELECT destination$ FROM demo_stock_document
            ) ends GROUP BY warehouse$
        )
        SELECT coalesce(array_agg(ROW(w.ref$,w.description$,w.public$,coalesce(c.items,0),coalesce(c.shortages,0),coalesce(j.docs,0))::demo_warehouse_summary
            ORDER BY w.public$ DESC,w.description$),'{}')
        FROM demo_warehouse w LEFT JOIN counts c ON c.warehouse$=w.ref$ LEFT JOIN journals j ON j.warehouse$=w.ref$
        WHERE NOT w.is_group$ AND NOT w.is_deleted$
    $cards$,current_schema(),ARRAY[]::text[])::demo_warehouse_summary[];
    IF NOT EXISTS (SELECT FROM unnest(output_value.warehouses$) w WHERE w.warehouse$=selected) THEN
        IF selected IS NOT NULL AND selected::text NOT LIKE '00000000-0000-0000-0000-00000000____' THEN
            CALL a_log_error(result.msg,result.failed,'Select a visible warehouse.'); RETURN;
        END IF;
        selected := (output_value.warehouses$[1]).warehouse$;
    END IF;
    output_value.positions$ := a_execute_rls_register_array_query($positions$
        WITH quantities AS (
            SELECT sku$,quantity$ FROM demo_sku_stock$balance WHERE warehouse$=$1::uuid AND period$=timestamp '3999-11-01'
        ), limits AS (SELECT sku$,minimum$ FROM demo_sku_minimum$slice_last WHERE warehouse$=$1::uuid)
        SELECT coalesce(array_agg(ROW(s.ref$,s.description$,u.description$,coalesce(q.quantity$,0),coalesce(l.minimum$,0),l.minimum$ IS NOT NULL)::demo_warehouse_position
            ORDER BY (coalesce(q.quantity$,0)<l.minimum$) DESC NULLS LAST,s.description$,s.ref$),'{}')
        FROM quantities q FULL JOIN limits l USING(sku$)
        JOIN demo_sku s ON s.ref$=coalesce(q.sku$,l.sku$) JOIN demo_uom u ON u.ref$=s.uom$
    $positions$,current_schema(),ARRAY[selected::text])::demo_warehouse_position[];
    output_value.documents$ := a_execute_rls_register_array_query($journal$
        SELECT coalesce(array_agg(ROW(d.ref$,d.code$,k.description$,d.date$,w.description$,coalesce(dest.description$,''),d.posted$,'',0)::demo_warehouse_entry
            ORDER BY d.date$ DESC,d.ref$),'{}') FROM
        (SELECT * FROM demo_stock_document WHERE warehouse$=$1::uuid OR destination$=$1::uuid ORDER BY date$ DESC,ref$ LIMIT 100) d
        JOIN demo_stock_kind k ON k.ref$=d.kind$ JOIN demo_warehouse w ON w.ref$=d.warehouse$
        LEFT JOIN demo_warehouse dest ON dest.ref$=d.destination$
    $journal$,current_schema(),ARRAY[selected::text])::demo_warehouse_entry[];
    output_value.movements$ := a_execute_rls_register_array_query($ledger$
        SELECT coalesce(array_agg(ROW(m.recorder$,m.code$,m.kind,m.period$,m.warehouse,'',true,m.sku,m.qty)::demo_warehouse_entry
            ORDER BY m.period$ DESC,m.recorder$,m.rn$),'{}') FROM (
            SELECT r.recorder$, r.rn$,r.period$,d.code$,k.description$ AS kind,w.description$ AS warehouse,s.description$ AS sku,
                CASE WHEN r.is_debit$ THEN r.quantity$ ELSE -r.quantity$ END AS qty
            FROM demo_sku_stock r JOIN demo_stock_document d ON d.ref$=r.recorder$
            JOIN demo_stock_kind k ON k.ref$=d.kind$ JOIN demo_warehouse w ON w.ref$=r.warehouse$ JOIN demo_sku s ON s.ref$=r.sku$
            WHERE r.warehouse$=$1::uuid AND r.active$ ORDER BY r.period$ DESC,r.recorder$,r.rn$ LIMIT 100
        ) m
    $ledger$,current_schema(),ARRAY[selected::text])::demo_warehouse_entry[];
END;
$portal$ LANGUAGE plpgsql;
