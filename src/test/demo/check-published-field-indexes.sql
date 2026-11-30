-- Inspect the actual expression indexes for the Summary field in a published task template.
BEGIN READ ONLY;
SET LOCAL search_path = demo_typeser, pg_temp;
DO $verify$
DECLARE
    ctx a_ctx;
    input demo_link_input;
    result a_result;
    output demo_link_result;
BEGIN
    result.failed := false;
    input.key$ := 'practice-summary-index';
    CALL event_feature_contracts(ctx, input, result, output);
    IF result.failed OR output.message$ IS NULL OR position('[btree]' IN output.message$) = 0
       OR position('[spgist]' IN output.message$) = 0 OR position('description$' IN output.message$) = 0 THEN
        RAISE EXCEPTION 'Expected ordering and prefix indexes on the published Summary field, got %', output.message$;
    END IF;
END;
$verify$;
ROLLBACK;
