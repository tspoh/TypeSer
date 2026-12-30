--<<MD
-- Trigger type: before_write
DROP PROCEDURE IF EXISTS event_demo_stock_access$write CASCADE;
CREATE PROCEDURE event_demo_stock_access$write(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT write_ctx a_before_write_ctx,
    INOUT object_row anyelement
) AS
--MD>>
$body$
DECLARE
    grant_row demo_stock_access := object_row;
    previous demo_stock_access;
    account uuid;
BEGIN
    IF NOT demo_can_manage_stock_access(ctx) THEN
        CALL a_log_error(result.msg, result.failed, 'Only the demo administrator can manage warehouse access.'); RETURN;
    END IF;
    IF write_ctx.operation = 'update' THEN
        SELECT p.* INTO STRICT previous FROM demo_stock_access AS p WHERE p.ref$ = write_ctx.ref;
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
        grant_row.description$ := btrim(grant_row.description$);
        grant_row.account$ := account;
        grant_row.finance$ := coalesce(grant_row.finance$, false);
        object_row := grant_row;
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
    grant_row.description$ := lower(btrim(grant_row.description$));
    grant_row.account$ := account;
    grant_row.finance$ := coalesce(grant_row.finance$, false);
    object_row := grant_row;
END;
$body$ LANGUAGE plpgsql;
