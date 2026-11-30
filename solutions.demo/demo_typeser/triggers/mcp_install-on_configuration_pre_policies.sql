--<<MD
-- Trigger type: on_configuration_pre_policies
-- Trigger OnConfigurationPrePolicies: mcp_install
--MD>>
-- The owning compiler assembles sys_sql_library.mcp$ here.

CREATE OR REPLACE FUNCTION a_mcp_tool_refusal(ctx a_ctx, tool_name text) RETURNS text
LANGUAGE plpgsql STABLE AS $policy$
BEGIN
    -- Opening the widget and authorizing its session do not save a request.
    IF tool_name IN ('get_request', 'open_request_widget', 'authorize_request_widget') THEN RETURN NULL; END IF;
    RETURN a_runtime_write_refusal(ctx);
END;
$policy$;
