--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_stock_access$write CASCADE;
CREATE PROCEDURE event_demo_stock_access$write(
    IN ctx a_ctx,
    INOUT result a_result,
    IN write_ctx a_before_write_ctx
) AS
--MD>>
$body$
DECLARE
    grant_row demo_stock_access := a_write_temp_row(write_ctx.candidate_data_rel, NULL::demo_stock_access);
    previous demo_stock_access;
    account uuid;
BEGIN
    IF NOT demo_can_manage_stock_access(ctx) THEN
        CALL a_log_error(result.msg, result.failed, 'Only the demo administrator can manage warehouse access.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' THEN
        previous := a_write_temp_row(write_ctx.old_data_rel, NULL::demo_stock_access);
        IF previous.group$ IS DISTINCT FROM grant_row.group$ THEN
            CALL a_log_error(result.msg, result.failed, 'An existing access record must keep its account or group type.'); RETURN;
        END IF;
    END IF;
    IF grant_row.group$ THEN
        IF nullif(btrim(grant_row.description$), '') IS NULL THEN
            CALL a_log_error(result.msg, result.failed, 'Enter a group name.'); RETURN;
        END IF;
        IF EXISTS (SELECT FROM unnest(grant_row.members$) member_ref WHERE NOT EXISTS (
            SELECT FROM a_auth_user WHERE id = member_ref AND email <> '<undefined>'
        )) OR EXISTS (SELECT FROM unnest(grant_row.members$) member_ref GROUP BY member_ref HAVING count(*) > 1) THEN
            CALL a_log_error(result.msg, result.failed, 'Choose each group member once from the existing accounts.'); RETURN;
        END IF;
        SELECT (repeat('0', 28) || right(id, 4))::uuid INTO STRICT account FROM a_type_map WHERE type_name = 'app_user' AND t_typ = 't';
        EXECUTE format('UPDATE %s SET description$ = btrim(description$), account$ = $1, finance$ = coalesce(finance$, false)', write_ctx.candidate_data_rel) USING account;
        RETURN;
    END IF;
    SELECT id INTO account FROM a_auth_user WHERE email = lower(btrim(grant_row.description$)) AND email <> '<undefined>';
    IF NOT FOUND OR coalesce(cardinality(grant_row.members$), 0) > 0 THEN
        CALL a_log_error(result.msg, result.failed, 'Use one existing account email for individual access.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' AND previous.account$ IS DISTINCT FROM account THEN
        CALL a_log_error(result.msg, result.failed, 'Each individual access record belongs to one account.'); RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':stock-access:' || account::text, 0));
    IF EXISTS (SELECT FROM demo_stock_access WHERE account$ = account AND ref$ <> write_ctx.ref) THEN
        CALL a_log_error(result.msg, result.failed, 'This account already has a warehouse access record.'); RETURN;
    END IF;
    EXECUTE format('UPDATE %s SET description$ = lower(btrim(description$)), account$ = $1, finance$ = coalesce(finance$, false)', write_ctx.candidate_data_rel) USING account;
END;
$body$ LANGUAGE plpgsql;
