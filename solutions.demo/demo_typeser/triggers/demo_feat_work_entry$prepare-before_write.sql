--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_feat_work_entry$prepare CASCADE;
CREATE PROCEDURE event_demo_feat_work_entry$prepare(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    entry demo_feat_work_entry := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_feat_work_entry);
    previous demo_feat_work_entry;
    line demo_feat_work_line;
    lines demo_feat_work_line[] := '{}';
    hours numeric := 0;
    cost numeric := 0;
    visible integer;
    invalid_sku integer;
    line_index integer := 0;
    allocation uuid := predefined_value_$('demo_feat_entry_kind.allocation$');
    work uuid := predefined_value_$('demo_feat_entry_kind.work$');
    policy uuid := predefined_value_$('demo_feat_entry_kind.policy$');
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF NOT demo_workspace_member(ctx.current_user_ref) THEN
        CALL a_log_error(result.msg, result.failed, 'A workspace member is required to change work entries.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' THEN
        previous := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_feat_work_entry);
        IF previous.author$ = demo_work_sample_author() OR previous.author$ IS DISTINCT FROM ctx.current_user_ref OR previous.warehouse$ IS DISTINCT FROM entry.warehouse$ THEN
            CALL a_log_error(result.msg, result.failed, 'An entry can only be changed by its author within its original warehouse.');
            RETURN;
        END IF;
    END IF;
    SELECT q.row_count INTO STRICT visible FROM a_execute_rls_list_query(
        'SELECT count(*)::integer, NULL::jsonb FROM demo_warehouse WHERE ref$ = $1 AND NOT is_group$', entry.warehouse$, current_schema()) q;
    IF visible <> 1 OR entry.kind$ IS NULL OR entry.kind$ NOT IN (allocation, work, policy)
        OR entry.date$ IS NULL OR entry.date$ <= timestamp '0001-01-01' THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a visible warehouse, entry type and date.');
        RETURN;
    END IF;
    -- Serialize capacity decisions for this warehouse and person through the enclosing document transaction.
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':work:' || entry.warehouse$::text || ':' || ctx.current_user_ref::text, 0));
    IF entry.kind$ = policy AND (entry.target$ <= 0 OR entry.target$ IS NULL OR cardinality(entry.lines$) > 0) THEN
        CALL a_log_error(result.msg, result.failed, 'A policy entry needs a positive response target and no work lines.');
        RETURN;
    END IF;
    IF entry.kind$ <> policy AND coalesce(cardinality(entry.lines$), 0) = 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Add at least one work line.');
        RETURN;
    END IF;
    IF entry.kind$ = work THEN
        invalid_sku := demo_stock_first_invalid_sku(ARRAY(
            SELECT l.sku$::uuid FROM unnest(entry.lines$) WITH ORDINALITY l ORDER BY l.ordinality
        ));
    END IF;
    FOREACH line IN ARRAY coalesce(entry.lines$, ARRAY[]::demo_feat_work_line[]) LOOP
        line_index := line_index + 1;
        IF line.hours$ IS NULL OR line.hours$ <= 0 OR line.rate$ IS NULL OR line.rate$ < 0 THEN
            CALL a_log_error(result.msg, result.failed, 'Enter positive hours and a nonnegative hourly rate on each line.');
            RETURN;
        END IF;
        IF line_index = invalid_sku THEN
            CALL a_log_error(result.msg, result.failed, format('Each time entry line needs an existing SKU. Check line %s.', line_index));
            RETURN;
        END IF;
        line.amount$ := round(line.hours$ * line.rate$, 2);
        hours := hours + line.hours$;
        cost := cost + line.amount$;
        lines := array_append(lines, line);
    END LOOP;
    EXECUTE format('UPDATE %s SET author$ = $1, lines$ = $2, total_hours$ = $3, total_amount$ = $4', write_ctx.candidate_data_rel)
        USING ctx.current_user_ref, lines, hours, cost;
END;
$body$ LANGUAGE plpgsql;
