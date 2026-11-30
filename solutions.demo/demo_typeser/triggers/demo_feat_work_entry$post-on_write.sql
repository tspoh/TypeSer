--<<MD
-- Trigger type: on_write
DROP PROCEDURE IF EXISTS event_demo_feat_work_entry$post CASCADE;
CREATE PROCEDURE event_demo_feat_work_entry$post(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_on_write_ctx
) AS
--MD>>
$body$
DECLARE
    entry demo_feat_work_entry := a_write_temp_row(write_ctx.stored_data_rel, NULL::demo_feat_work_entry);
    allocation uuid := predefined_value_$('demo_feat_entry_kind.allocation$');
    work uuid := predefined_value_$('demo_feat_entry_kind.work$');
    policy uuid := predefined_value_$('demo_feat_entry_kind.policy$');
    line demo_feat_work_line;
    capacity demo_feat_capacity;
    time_line demo_feat_time;
    service demo_feat_service_policy;
    capacities demo_feat_capacity[] := '{}';
    times demo_feat_time[] := '{}';
    policies demo_feat_service_policy[] := '{}';
    remaining numeric;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF entry.posted$ AND entry.kind$ IN (allocation, work) THEN
        capacity.active$ := true;
        capacity.is_debit$ := entry.kind$ = allocation;
        capacity.rn$ := 1;
        capacity.period$ := entry.date$;
        capacity.recorder$ := entry.ref$;
        capacity.warehouse$ := entry.warehouse$;
        capacity.author$ := entry.author$;
        capacity.hours$ := entry.total_hours$;
        capacities := array_append(capacities, capacity);
        IF entry.kind$ = work THEN
            time_line.active$ := true;
            time_line.period$ := entry.date$;
            time_line.recorder$ := entry.ref$;
            time_line.warehouse$ := entry.warehouse$;
            time_line.author$ := entry.author$;
            FOREACH line IN ARRAY entry.lines$ LOOP
                time_line.rn$ := cardinality(times) + 1;
                time_line.sku$ := line.sku$;
                time_line.hours$ := line.hours$;
                times := array_append(times, time_line);
            END LOOP;
        END IF;
    ELSIF entry.posted$ AND entry.kind$ = policy THEN
        service.active$ := true;
        service.rn$ := 1;
        service.period$ := entry.date$;
        service.recorder$ := entry.ref$;
        service.warehouse$ := entry.warehouse$;
        service.author$ := entry.author$;
        service.target$ := entry.target$;
        policies := array_append(policies, service);
    END IF;
    CALL a_call_save_register_set(ctx, result, entry.ref$, capacities, 'replace');
    IF result.failed THEN RETURN; END IF;
    SELECT sum(CASE WHEN is_debit$ THEN hours$ ELSE -hours$ END) INTO remaining
    FROM demo_feat_capacity WHERE active$ AND warehouse$ = entry.warehouse$ AND author$ = entry.author$;
    IF remaining < 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Not enough allocated capacity. Reduce the hours or post an allocation first.');
        RETURN;
    END IF;
    CALL a_call_save_register_set(ctx, result, entry.ref$, times, 'replace');
    IF result.failed THEN RETURN; END IF;
    CALL a_call_save_register_set(ctx, result, entry.ref$, policies, 'replace');
END;
$body$ LANGUAGE plpgsql;
