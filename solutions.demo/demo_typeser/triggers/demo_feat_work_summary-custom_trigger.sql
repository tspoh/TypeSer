--<<MD
-- Trigger type: custom_trigger
DROP PROCEDURE IF EXISTS event_demo_feat_work_summary CASCADE;
CREATE PROCEDURE event_demo_feat_work_summary(
    IN ctx a_ctx,
    IN input_value demo_feat_ledger_input,
    INOUT result a_result,
    OUT output_value demo_feat_ledger_result
) AS
--MD>>
$body$
DECLARE
    view_author uuid := ctx.current_user_ref;
    filter jsonb;
    begin_at timestamp := nullif(input_value.begin$, timestamp '0001-01-01');
    end_at timestamp := nullif(input_value.end$, timestamp '0001-01-01');
    current_rows demo_feat_capacity$balance[] := '{}';
    past_rows demo_feat_capacity$balance[] := '{}';
    time_rows demo_feat_time$turnover[] := '{}';
    prior_rows demo_feat_service_policy[] := '{}';
    next_rows demo_feat_service_policy[] := '{}';
    visible integer;
    titles jsonb;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF begin_at > end_at THEN
        CALL a_log_error(result.msg, result.failed, 'Period start must be on or before period end.'); RETURN;
    END IF;
    SELECT q.row_count INTO STRICT visible FROM a_execute_rls_list_query(
        'SELECT count(*)::integer, NULL::jsonb FROM demo_warehouse WHERE ref$ = $1 AND NOT is_group$', input_value.warehouse$, current_schema()) q;
    IF visible <> 1 THEN
        CALL a_log_error(result.msg, result.failed, 'Choose a visible warehouse.'); RETURN;
    END IF;
    IF NOT EXISTS (SELECT FROM demo_feat_work_entry WHERE warehouse$=input_value.warehouse$ AND author$=view_author AND posted$) THEN
        view_author := demo_work_sample_author();
    END IF;
    filter := jsonb_build_object('1',input_value.warehouse$,'2',view_author);
    CALL a_call_read_register_balance(ctx, result, NULL::timestamp, true, filter, current_rows);
    IF result.failed THEN RETURN; END IF;
    CALL a_call_read_register_balance(ctx, result, end_at, true, filter, past_rows);
    IF result.failed THEN RETURN; END IF;
    CALL a_call_read_register_turnovers(ctx, result, begin_at, end_at, true, true,
        CASE WHEN input_value.monthly$ THEN 'month' ELSE 'day' END, filter, time_rows);
    IF result.failed THEN RETURN; END IF;
    CALL a_call_read_register_slice_boundary(ctx, result, 'last', end_at, NULL::uuid, NULL::bigint, true, filter, prior_rows);
    IF result.failed THEN RETURN; END IF;
    CALL a_call_read_register_slice_boundary(ctx, result, 'first', end_at, NULL::uuid, NULL::bigint, true, filter, next_rows);
    IF result.failed THEN RETURN; END IF;
    SELECT q.rows INTO STRICT titles FROM a_execute_rls_list_query(
        'SELECT count(*)::integer, jsonb_object_agg(ref$::text, description$) FROM demo_sku WHERE ref$ IN
            (SELECT sku$ FROM demo_feat_time WHERE warehouse$ = $1 AND active$)',
        input_value.warehouse$, current_schema()) q;
    output_value.balance$ := coalesce((current_rows[1]).hours$, 0);
    output_value.as_of$ := coalesce((past_rows[1]).hours$, 0);
    SELECT coalesce(sum(hours$), 0),
        coalesce(string_agg(format('%s · %s · %s h', to_char(period$, 'YYYY-MM-DD'), coalesce(titles->>sku$::text, 'Unavailable SKU'), hours$),
            E'\n' ORDER BY period$, sku$), 'No time entries in this interval.')
        INTO output_value.worked$, output_value.buckets$ FROM unnest(time_rows);
    output_value.previous$ := CASE WHEN cardinality(prior_rows) > 0 THEN format('%s h from %s', (prior_rows[1]).target$, to_char((prior_rows[1]).period$, 'YYYY-MM-DD HH24:MI')) ELSE 'No earlier policy' END;
    output_value.next$ := CASE WHEN cardinality(next_rows) > 0 THEN format('%s h from %s', (next_rows[1]).target$, to_char((next_rows[1]).period$, 'YYYY-MM-DD HH24:MI')) ELSE 'No later policy' END;
END;
$body$ LANGUAGE plpgsql;
