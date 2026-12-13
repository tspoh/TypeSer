--<<MD
-- Trigger type: before_view
DROP PROCEDURE IF EXISTS event_feature_text CASCADE;
CREATE PROCEDURE event_feature_text(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT view_ctx a_before_view_ctx
) AS
--MD>>
$body$
DECLARE
    phrase text := lower(btrim(view_ctx.command->>'1'));
    policy view_ai_policy;
    proposal view_ai_proposal;
    title_field jsonb;
    fields jsonb;
    condition jsonb;
    label text;
BEGIN
    IF view_ctx.view_ref IS DISTINCT FROM '00000000-0000-0000-0000-000109cbffec'::uuid OR coalesce(phrase,'') = '' THEN RETURN; END IF;
    policy := ROW('gpt-4.1-mini-2025-04-14', 'tasks_view_ai', 'Use only the displayed SKU fields for filtering, sorting, grouping and appearance.', 32768, 1536, 8192, 0.4, 1.6)::view_ai_policy;
    CALL a_view_ai_prepare(ctx, policy, view_ctx);
    SELECT jsonb_object_agg(value->>'name', value->'field') INTO fields
    FROM jsonb_array_elements(view_ctx.subscriber_state->'capabilities');
    title_field := fields->'item_name$';
    IF phrase = 'order item names' THEN
        IF nullif(view_ctx.command->>'7','') IS NULL THEN
            proposal.question$ := 'Should item names be ascending or descending?';
            CALL a_view_ai_accept(ctx, view_ctx, proposal, result);
            RETURN;
        END IF;
        phrase := 'item names ' || lower(btrim(view_ctx.command->>'6'));
    END IF;
    IF phrase IN ('item names descending','названия товаров по убыванию','nombres de artículos descendentes') THEN
        proposal.patch$ := jsonb_build_object('order',jsonb_build_array(jsonb_build_object('field', title_field, 'direction','desc')),
            'filter',NULL, 'group',NULL, 'appearance',NULL, 'reset',false,'summary','Item names now run from Z to A.')::text;
        view_ctx.cache_hit := true;
    ELSIF phrase IN ('item names ascending','названия товаров по возрастанию','nombres de artículos ascendentes') THEN
        proposal.patch$ := jsonb_build_object('order',jsonb_build_array(jsonb_build_object('field', title_field, 'direction','asc')),
            'filter',NULL, 'group',NULL, 'appearance',NULL, 'reset',false,'summary','Item names now run from A to Z.')::text;
        view_ctx.cache_hit := true;
    ELSIF phrase = 'ingredients sorted by code' THEN
        SELECT description$ INTO STRICT label FROM demo_sku_kind WHERE ref$ = predefined_value_$('demo_sku_kind.ingredient$');
        condition := jsonb_build_object('field', fields->'kind_name$', 'comparison', 'eq',
            'operand', jsonb_build_object('kind','constant','value',label));
        proposal.patch$ := jsonb_build_object('filter',jsonb_build_array(condition),
            'order',jsonb_build_array(jsonb_build_object('field',fields->'sku_code$','direction','asc')),
            'group',NULL,'appearance',NULL,'reset',false,'summary','Ingredients ordered by SKU code.');
        view_ctx.cache_hit := true;
    ELSIF phrase = 'group by item kind' THEN
        proposal.patch$ := jsonb_build_object('group',jsonb_build_array(fields->'kind_name$'),
            'order',NULL,'filter',NULL,'appearance',NULL,'reset',false,'summary','Grouped by item kind.');
        view_ctx.cache_hit := true;
    ELSIF phrase = 'highlight boxes in yellow' THEN
        SELECT description$ INTO STRICT label FROM demo_uom WHERE ref$ = predefined_value_$('demo_uom.box$');
        condition := jsonb_build_object('field',fields->'unit_name$','comparison','eq',
            'operand',jsonb_build_object('kind','constant','value',label));
        proposal.patch$ := jsonb_build_object('appearance',jsonb_build_array(jsonb_build_object(
            'conditions',jsonb_build_array(condition),'fields',jsonb_build_array(title_field),
            'background_color','#ffdf75','text_color','#29220f')), 'order',NULL,'filter',NULL,'group',NULL,
            'reset',false,'summary','Items measured in boxes are highlighted in yellow.');
        view_ctx.cache_hit := true;
    ELSIF phrase = 'reset view' THEN
        proposal.patch$ := jsonb_build_object('group',NULL,'order',NULL,'filter',NULL,'appearance',NULL,'reset',true,'summary','Restored the original SKU view.');
        view_ctx.cache_hit := true;
    ELSIF phrase LIKE 'ask provider:%' THEN
        IF ctx.current_user_ref IS DISTINCT FROM ctx.real_user_ref OR NOT EXISTS (
            SELECT FROM a_auth_user WHERE id = ctx.real_user_ref AND dba IS TRUE AND email = '1@localhost'
        ) THEN
            view_ctx.outcome := 'refusal'; view_ctx.summary := 'The operator account must run external provider requests.'; RETURN;
        END IF;
        CALL a_view_ai_plan(ctx, policy, view_ctx, proposal);
        IF (view_ctx.subscriber_state->>'pending_ai') = 'true' AND (ctx.hook).response IS NULL THEN RETURN; END IF;
    ELSE
        view_ctx.outcome := 'refusal';
        view_ctx.summary := CASE WHEN phrase = 'delete all items'
            THEN 'Blocked. List instructions cannot delete records.'
            ELSE 'Unsupported phrase. Try “Ingredients sorted by code” or choose a preset.' END;
        RETURN;
    END IF;
    CALL a_view_ai_accept(ctx, view_ctx, proposal, result);
END;
$body$ LANGUAGE plpgsql;
