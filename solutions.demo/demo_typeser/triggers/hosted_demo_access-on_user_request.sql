--<<MD
-- Trigger type: on_user_request
DROP PROCEDURE IF EXISTS event_hosted_demo_access CASCADE;
CREATE PROCEDURE event_hosted_demo_access(
    IN ctx a_ctx,
    INOUT result a_result
) AS
--MD>>
$$
DECLARE
    refusal text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF ctx.proc IN ('init', 'capabilities', 'view', 'choice', 'get_obj', 'characteristics', 'blob-read')
        OR (ctx.proc = 'print_template' AND ctx.dispatch_target = 'print_template.read')
        OR (ctx.proc = 'skd_report' AND ctx.dispatch_target IN (
            'skd_report.execute', 'skd_report.details_read', 'skd_report.drilldown',
            'skd_report.close_result', 'skd_report.close_window', 'skd_report.fields_expand',
            'skd_report.settings_list', 'skd_report.settings_read', 'skd_report.variant_list', 'skd_report.variant_read'
        ))
        OR (ctx.proc = 'info_register' AND ctx.dispatch_target IN ('info_register.read', 'info_register.load', 'info_register.read_set', 'info_register.slice_first', 'info_register.slice_last'))
        OR (ctx.proc = 'web_socket' AND ctx.dispatch_target IN ('web_socket.open', 'web_socket.poll'))
        OR (ctx.proc = 'custom_trigger' AND ctx.dispatch_target IN (
            'event_feature_contracts', 'event_demo_feat_work_summary', 'event_demo_stock_balance', 'event_demo_warehouse_overview', 'event_demo_stock_print', 'event_demo_stock_pack_status',
            'event_demo_stock_document_valuation', 'event_demo_counterparty_balance', 'event_demo_profit_loss_report', 'event_demo_walkthrough_links',
            'event_mcp' -- The MCP adapter checks the individual tool after decoding the request.
        )) THEN
        RETURN;
    END IF;
    refusal := a_runtime_write_refusal(ctx);
    IF refusal IS NOT NULL THEN CALL a_log_error(result.msg, result.failed, refusal); END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_runtime_write_refusal(ctx a_ctx) RETURNS text
LANGUAGE plpgsql STABLE AS $policy$
DECLARE
    deployment text := current_setting('typeser.environment');
BEGIN
    IF deployment = '' THEN RAISE EXCEPTION 'The application host must select a deployment environment'; END IF;
    IF demo_is_warehouse_perspective(ctx.current_user_ref) THEN RETURN 'Warehouse perspectives are read-only.'; END IF;
    IF deployment NOT IN ('qa', 'prod') THEN RETURN NULL; END IF;
    IF EXISTS (
        SELECT FROM a_auth_user actor JOIN a_auth_user effective ON effective.id = ctx.current_user_ref
         WHERE actor.id = ctx.real_user_ref AND actor.corp AND effective.corp
           AND actor.email <> '<undefined>' AND effective.email <> '<undefined>'
    ) THEN RETURN NULL; END IF;
    RETURN 'This online demo is read-only. Its source code is open, and you can run it locally to make changes.';
END;
$policy$;
