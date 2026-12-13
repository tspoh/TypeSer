--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_stock_catalog_write CASCADE;
CREATE PROCEDURE event_demo_stock_catalog_write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    title text;
    target text;
    item demo_sku;
    warehouse demo_warehouse;
    previous_warehouse demo_warehouse;
    cp demo_counterparty;
    previous_cp demo_counterparty;
    unrestricted boolean;
    writable uuid[];
    root_parent boolean;
    assignment demo_sku_kind_property;
    parent_ref uuid;
    folder boolean;
    old_folder boolean;
    valid_parent boolean;
BEGIN
    IF NOT demo_stock_can_edit(ctx.current_user_ref, false) THEN
        CALL a_log_error(result.msg, result.failed, 'Warehouse catalog permission is required.'); RETURN;
    END IF;
    EXECUTE format('SELECT description$ FROM %s', write_ctx.candidate_data_rel) INTO STRICT title;
    IF nullif(btrim(title), '') IS NULL THEN
        CALL a_log_error(result.msg, result.failed, 'Enter a name.'); RETURN;
    END IF;
    SELECT type_name INTO STRICT target FROM a_type_map WHERE id = write_ctx.type_id;
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':stock-catalogs', 0));
    IF target IN ('demo_sku', 'demo_warehouse') THEN
        EXECUTE format('SELECT parent$, is_group$ FROM %s', write_ctx.candidate_data_rel) INTO STRICT parent_ref, folder;
        IF write_ctx.operation = 'update' THEN
            EXECUTE format('SELECT is_group$ FROM %s', write_ctx.old_data_rel) INTO STRICT old_folder;
            IF old_folder IS DISTINCT FROM folder THEN
                CALL a_log_error(result.msg, result.failed, 'An existing folder or item must keep its original role.'); RETURN;
            END IF;
        END IF;
        IF parent_ref IS NOT NULL AND left(replace(parent_ref::text, '-', ''), 28) <> repeat('0', 28) THEN
            EXECUTE format('WITH RECURSIVE parents AS (
                SELECT ref$, parent$, is_group$ FROM %1$I WHERE ref$ = $1
                UNION ALL SELECT p.ref$, p.parent$, p.is_group$ FROM %1$I p JOIN parents a ON p.ref$ = a.parent$
            ) CYCLE ref$ SET cyclic USING ancestry
            SELECT coalesce(bool_and(is_group$ AND NOT cyclic AND ref$ <> $2), false) FROM parents', target)
            INTO valid_parent USING parent_ref, write_ctx.ref;
            IF NOT valid_parent THEN
                CALL a_log_error(result.msg, result.failed, 'Select a folder outside this item and its descendants.'); RETURN;
            END IF;
        END IF;
    END IF;
    IF target = 'demo_sku' THEN
        item := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_sku);
        IF NOT item.is_group$ AND (NOT EXISTS (SELECT FROM demo_uom WHERE ref$ = item.uom$)
            OR NOT EXISTS (SELECT FROM demo_sku_kind WHERE ref$ = item.kind$)) THEN
            CALL a_log_error(result.msg, result.failed, 'Choose an item kind and a unit of measure.'); RETURN;
        END IF;
        IF NOT item.is_group$ AND (coalesce(item.purchase_price$, 0) < 0 OR coalesce(item.sales_price$, 0) < 0) THEN
            CALL a_log_error(result.msg, result.failed, 'Default purchase and sales prices cannot be negative.'); RETURN;
        END IF;
        IF NOT item.is_group$ AND (item.purchase_price$ IS NULL OR item.sales_price$ IS NULL) THEN
            EXECUTE format('UPDATE %s SET purchase_price$ = $1, sales_price$ = $2', write_ctx.candidate_data_rel)
                USING coalesce(item.purchase_price$, 0), coalesce(item.sales_price$, 0);
        END IF;
    ELSIF target = 'demo_warehouse' THEN
        warehouse := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_warehouse);
        SELECT demo_can_manage_stock_access(ctx) OR EXISTS (
            SELECT FROM demo_stock_access g WHERE g.catalogs$ AND g.all_warehouses$
                AND ((NOT g.group$ AND g.account$ = ctx.current_user_ref) OR (g.group$ AND ctx.current_user_ref = ANY(g.members$)))
        ) INTO unrestricted;
        IF NOT unrestricted THEN
            writable := demo_granted_warehouse_nodes(ctx.current_user_ref, false);
            IF write_ctx.operation = 'update' THEN
                previous_warehouse := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_warehouse);
                IF NOT (previous_warehouse.ref$ = ANY(writable))
                    OR previous_warehouse.public$ IS DISTINCT FROM warehouse.public$ THEN
                    CALL a_log_error(result.msg, result.failed, 'This warehouse or its public visibility cannot be changed.'); RETURN;
                END IF;
            ELSIF warehouse.public$ THEN
                CALL a_log_error(result.msg, result.failed, 'Publishing a warehouse requires access to all warehouses.'); RETURN;
            END IF;
            IF write_ctx.operation = 'update' AND warehouse.is_group$ AND EXISTS (
                    WITH RECURSIVE subtree(ref) AS (
                        SELECT warehouse.ref$ UNION
                        SELECT w.ref$ FROM demo_warehouse w JOIN subtree s ON w.parent$ = s.ref
                    ) SELECT FROM subtree WHERE NOT (ref::uuid = ANY(writable))
                ) THEN
                CALL a_log_error(result.msg, result.failed, 'Editing this folder requires write access to its entire branch.'); RETURN;
            END IF;
            root_parent := parent_ref IS NULL OR left(replace(parent_ref::text, '-', ''), 28) = repeat('0', 28);
            IF (write_ctx.operation <> 'update' OR previous_warehouse.parent$ IS DISTINCT FROM warehouse.parent$)
                AND (root_parent OR NOT (parent_ref = ANY(writable))) THEN
                CALL a_log_error(result.msg, result.failed, 'Choose a folder with warehouse catalog write access.'); RETURN;
            END IF;
        END IF;
        IF NOT warehouse.is_group$ AND (coalesce(warehouse.code$, '') !~ '^[A-Za-z0-9]{1,12}$' OR EXISTS (
            SELECT FROM demo_warehouse WHERE ref$ <> write_ctx.ref AND code$ = warehouse.code$ AND NOT is_group$
        )) THEN
            CALL a_log_error(result.msg, result.failed, 'Enter a unique warehouse prefix of 1 to 12 letters or digits.'); RETURN;
        END IF;
    ELSIF target = 'demo_counterparty' THEN
        cp := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_counterparty);
        IF NOT cp.is_supplier$ AND NOT cp.is_customer$ THEN
            CALL a_log_error(result.msg, result.failed, 'Mark the counterparty as a supplier, a customer, or both.'); RETURN;
        END IF;
        SELECT demo_can_manage_stock_access(ctx) OR EXISTS (
            SELECT FROM demo_stock_access g WHERE g.catalogs$ AND g.all_warehouses$
                AND ((NOT g.group$ AND g.account$ = ctx.current_user_ref) OR (g.group$ AND ctx.current_user_ref = ANY(g.members$)))
        ) INTO unrestricted;
        IF NOT unrestricted THEN
            writable := demo_granted_warehouse_nodes(ctx.current_user_ref, false);
            IF write_ctx.operation = 'update' THEN
                previous_cp := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_counterparty);
                IF previous_cp.public$ OR cp.public$
                   OR (previous_cp.scope_warehouse$ = ANY(writable)) IS NOT TRUE THEN
                    CALL a_log_error(result.msg, result.failed, 'This counterparty or its public visibility cannot be changed.'); RETURN;
                END IF;
            ELSIF cp.public$ THEN
                CALL a_log_error(result.msg, result.failed, 'Creating a public counterparty requires access to all warehouses.'); RETURN;
            END IF;
            IF (cp.scope_warehouse$ = ANY(writable)) IS NOT TRUE THEN
                CALL a_log_error(result.msg, result.failed, 'Choose a warehouse within your catalog write scope.'); RETURN;
            END IF;
        END IF;
        IF cp.scope_warehouse$ IS NULL THEN
            SELECT (repeat('0', 28) || right(id, 4))::uuid INTO STRICT cp.scope_warehouse$ FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't';
            EXECUTE format('UPDATE %s SET scope_warehouse$ = $1', write_ctx.candidate_data_rel) USING cp.scope_warehouse$;
        END IF;
        IF btrim(coalesce(cp.code$, '')) = '' THEN
            cp.code$ := a_next_object_code(write_ctx.type_id, write_ctx.candidate_data_rel,
                CASE WHEN cp.is_supplier$ AND NOT cp.is_customer$ THEN 'SUP-' WHEN cp.is_customer$ AND NOT cp.is_supplier$ THEN 'CUS-' ELSE 'CP-' END, 3);
            EXECUTE format('UPDATE %s SET code$ = $1', write_ctx.candidate_data_rel) USING cp.code$;
        END IF;
    ELSIF target = 'demo_expense_category' THEN
        DECLARE exp_code text;
        BEGIN
            EXECUTE format('SELECT code$ FROM %s', write_ctx.candidate_data_rel) INTO STRICT exp_code;
            IF btrim(coalesce(exp_code, '')) = '' THEN
                exp_code := a_next_object_code(write_ctx.type_id, write_ctx.candidate_data_rel, 'EXP-', 2);
                EXECUTE format('UPDATE %s SET code$ = $1', write_ctx.candidate_data_rel) USING exp_code;
            END IF;
        END;
    ELSIF target = 'demo_sku_kind_property' THEN
        assignment := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_sku_kind_property);
        IF NOT EXISTS (SELECT FROM demo_sku_kind WHERE ref$ = assignment.owner$)
            OR NOT EXISTS (SELECT FROM demo_sku_property WHERE ref$ = assignment.property$)
            OR EXISTS (SELECT FROM demo_sku_kind_property WHERE owner$ = assignment.owner$ AND property$ = assignment.property$ AND ref$ <> write_ctx.ref) THEN
            CALL a_log_error(result.msg, result.failed, 'Choose a kind and a property that is not yet assigned to it.'); RETURN;
        END IF;
    END IF;
END;
$body$ LANGUAGE plpgsql;
