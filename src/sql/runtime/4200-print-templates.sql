CREATE TABLE IF NOT EXISTS a_print_template_site (
    site a_site_ref NOT NULL, code integer NOT NULL, owner_code integer, PRIMARY KEY(site,code)
);
REVOKE ALL ON a_print_template_site FROM PUBLIC,r1_runtime;

-- Print overrides belong to one site in this configuration schema.
CREATE TABLE IF NOT EXISTS a_print_template_override (
    site uuid NOT NULL, template_code integer NOT NULL, variant text NOT NULL,
    source jsonb NOT NULL, updated_by uuid NOT NULL, updated_at timestamptz NOT NULL,
    PRIMARY KEY (site, template_code, variant)
);
REVOKE ALL ON a_print_template_override FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_call_print_template(IN ctx a_ctx, INOUT result a_result, IN request jsonb, INOUT response jsonb)
LANGUAGE plpgsql AS $body$
DECLARE
    op text := request->>'action';
    key_code integer;
    key_variant text := coalesce(request->>'variant', 'default');
    document_source jsonb := request->'source';
    can_edit boolean := coalesce(a_reference_admin(ctx),false) AND a_runtime_write_refusal(ctx) IS NULL;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF pg_input_is_valid(request->>'code','integer') THEN key_code := (request->>'code')::integer; END IF;
    IF ctx.site IS NULL OR key_code IS NULL OR key_code < 1 OR length(key_variant) NOT BETWEEN 1 AND 100 THEN
        CALL a_log_error(result.msg,result.failed,'Invalid template key'); RETURN;
    END IF;
    IF NOT EXISTS (SELECT FROM a_auth_user WHERE id=ctx.real_user_ref AND email<>'<undefined>')
        OR NOT EXISTS (SELECT FROM a_auth_user WHERE id=ctx.current_user_ref AND email<>'<undefined>')
        OR NOT EXISTS (SELECT FROM a_print_template_site t WHERE t.site=ctx.site AND t.code=key_code AND
            CASE WHEN t.owner_code IS NULL THEN on_read_shared_print_template(ctx,key_code)
                 ELSE (coalesce((a_capabilities(ctx)->'types'->>t.owner_code::text)::int,0) & 1)=1 AND (
                     EXISTS (
                         SELECT FROM a_type_map m WHERE m.t_typ='t' AND ctx.site=ANY(m.sites)
                           AND m.id='1'||a_www_type_suffix_from_code(t.owner_code) AND a_capability_can_read(m.class_oid,true)
                     )
                     OR EXISTS (
                         SELECT FROM a_capability_report r WHERE r.site=ctx.site AND r.code=t.owner_code
                     )
                 ) END) THEN
        CALL a_log_error(result.msg,result.failed,'Print template is unavailable'); RETURN;
    END IF;
    IF op = 'read' THEN
        SELECT o.source INTO document_source FROM a_print_template_override o
        WHERE o.site=ctx.site AND o.template_code=key_code AND o.variant=key_variant;
    ELSIF NOT can_edit THEN
        CALL a_log_error(result.msg,result.failed,'Changing print templates requires write access as a site administrator'); RETURN;
    ELSIF op = 'save' THEN
        IF document_source IS NULL OR document_source->>'kind' IS DISTINCT FROM 'template'
            OR document_source->'schema_version' IS DISTINCT FROM '1'::jsonb
            OR (jsonb_typeof(document_source->'sections') IS DISTINCT FROM 'object' AND jsonb_typeof(document_source->'rows') IS DISTINCT FROM 'array')
            OR octet_length(document_source::text)>4194304 THEN RAISE EXCEPTION 'Invalid print template'; END IF;
        INSERT INTO a_print_template_override VALUES(ctx.site,key_code,key_variant,document_source,ctx.current_user_ref,clock_timestamp())
        ON CONFLICT(site,template_code,variant) DO UPDATE SET source=excluded.source,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
    ELSIF op = 'restore' THEN
        DELETE FROM a_print_template_override o WHERE o.site=ctx.site AND o.template_code=key_code AND o.variant=key_variant;
        document_source := NULL;
    ELSE RAISE EXCEPTION 'Unknown print template operation';
    END IF;
    response := jsonb_build_object('data',jsonb_build_object('source',document_source,'editable',can_edit));
END;
$body$;
REVOKE ALL ON PROCEDURE a_call_print_template(a_ctx,a_result,jsonb,jsonb) FROM PUBLIC,r1_runtime;
