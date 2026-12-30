--<<MD
-- Trigger type: on_configuration_pre_policies
-- Trigger OnConfigurationPrePolicies: skd_report_capabilities
--MD>>

CREATE OR REPLACE FUNCTION on_resolve_capabilities(ctx a_ctx, defaults jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $skd_caps$
DECLARE
    v_types jsonb := coalesce(defaults->'types', '{}'::jsonb);
    v_allow_reports boolean := false;
    v_reports jsonb := '{}'::jsonb;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM a_auth_user u
         WHERE u.id = ctx.current_user_ref
           AND u.email <> '<undefined>'
           AND u.email <> 'user_denied@localhost'
    ) INTO v_allow_reports;

    SELECT coalesce(jsonb_object_agg(r.code::text, CASE WHEN v_allow_reports THEN 1 ELSE 0 END), '{}'::jsonb)
      INTO v_reports
      FROM a_site_reports(ctx.site) r;

    RETURN defaults
        || jsonb_build_object('types', v_types || v_reports, 'object_types', '[]'::jsonb);
END;
$skd_caps$;
REVOKE ALL ON FUNCTION on_resolve_capabilities(a_ctx, jsonb) FROM PUBLIC, r1_runtime;
