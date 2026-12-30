-- Verify T-09 (shared plan, md_document characteristics, dedicated and shared md_ref_union registers)
-- and T-10 (strict narrowed md_number characteristic validation without silent rounding).
-- Runs against a locally published Warehouse demo and rolls back all changes.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL client_min_messages = warning;
SET LOCAL plpgsql.check_asserts = on;

CREATE FUNCTION pg_temp.ch_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.is_debug := true;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;

DO $t09_t10$
DECLARE
    prior_definition jsonb;
    actor a_ctx := pg_temp.ch_actor();
    r a_result;
    sku_id text := (SELECT id FROM a_type_map WHERE type_name='demo_sku');
    doc_id text := (SELECT id FROM a_type_map WHERE type_name='demo_purchase_receipt');
    wh_id text := (SELECT id FROM a_type_map WHERE type_name='demo_warehouse');
    plan_id text := (SELECT id FROM a_type_map WHERE type_name='demo_sku_property');
    reg_id text := (SELECT id FROM a_type_map WHERE type_name='demo_sku_value');
    union_id text := (SELECT field_type_id FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='value$');
    orig_binding jsonb := a_characteristic_binding('object', sku_id);
    sku_ref uuid := (SELECT ref$::uuid FROM demo_sku LIMIT 1);
    doc_ref uuid := (SELECT ref$::uuid FROM demo_purchase_receipt LIMIT 1);
    wh_ref uuid := (SELECT ref$::uuid FROM demo_warehouse LIMIT 1);
    prop_num_ref uuid := a_uuid_v7(right(plan_id, 4)::a_table_id_domain);
    prop_text_ref uuid := a_uuid_v7(right(plan_id, 4)::a_table_id_domain);
    shared_reg_id text := '13991';
    shared_union_id text := '3992';
    narrow_num_id text := '13993';
    ded_doc_reg_id text := '13994';
    dec_union_id text := '13995';
    narrow_member jsonb;
    sku_binding jsonb;
    doc_binding jsonb;
    doc_ded_binding jsonb;
    all_bindings jsonb;
    res jsonb;
    saved jsonb;
    candidate_rows record;
    failed_ok boolean;
    doc_type_ref uuid := ('00000000-0000-0000-0000-00000000' || right(doc_id, 4))::uuid;
    sku_type_ref uuid := ('00000000-0000-0000-0000-00000000' || right(sku_id, 4))::uuid;
    view_req jsonb;
    view_res jsonb;
    doc_view_ref uuid;
    plan_cand regclass;
    plan_prev regclass;
    cand_reg regclass;
BEGIN
    ASSERT orig_binding IS NOT NULL, 'demo_sku characteristic binding must exist';

    -- Create base numeric(10,4) domain, narrowed md_number domain (numeric(6,2), range 0..1000), and decimal scalar-ref union for T-10
    CREATE DOMAIN ch_base_num AS numeric(10,4);
    CREATE DOMAIN ch_narrow_num AS numeric(6,2) CHECK (VALUE >= 0) CHECK (VALUE <= 1000);
    INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, before_write, on_write, before_delete, on_delete)
    VALUES ('13996', 'd', 'md_number', 'ch_base_num', 'domain', ARRAY[actor.site], '{}', '{}', '{}', '{}'),
           (narrow_num_id, 'd', 'md_number', 'ch_narrow_num', 'domain', ARRAY[actor.site], '{}', '{}', '{}', '{}');

    CREATE TYPE ch_dec_union AS (n ch_base_num, s sys_string);
    INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, type_oid, class_oid, sites, before_write, on_write, before_delete, on_delete)
    SELECT dec_union_id, 'c', 'md_scalar_ref_union', 'ch_dec_union', 'type', p.oid, p.typrelid, ARRAY[actor.site], '{}', '{}', '{}', '{}'
      FROM pg_type p WHERE p.oid = 'ch_dec_union'::regtype;
    INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, type_oid, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing)
    SELECT dec_union_id, 'c'::a_t_typ, 'ch_dec_union', 'md_scalar_ref_union', 'type', p.oid, p.typrelid,
        v.fid, v.fname, 'a'::a_attr_typ, a.attnum, v.tid, v.tname, 'd'::a_t_typ, v.mtyp, false, 'Auto'
    FROM pg_type p
    JOIN (VALUES
        ('n', 'n', '13996', 'ch_base_num', 'md_number'::a_type_typ),
        ('s', 's', '1ffd7', 'sys_string', 'md_string'::a_type_typ)
    ) v(fid, fname, tid, tname, mtyp) ON true
    JOIN pg_attribute a ON a.attrelid = p.typrelid AND a.attname = v.fname
    WHERE p.oid = 'ch_dec_union'::regtype;

    -- Create shared md_ref_union domain over demo_sku, demo_stock_document, demo_warehouse
    EXECUTE format('CREATE DOMAIN ch_shared_owner AS uuid CHECK (VALUE::text ~ ''(%s|%s|%s)$'')',
        right(sku_id,4), right(doc_id,4), right(wh_id,4));
    INSERT INTO a_type_map(id, t_typ, typ, type_name, pg_object_kind, sites, reference_type_ids, before_write, on_write, before_delete, on_delete)
    VALUES (shared_union_id, 'u', 'md_ref_union', 'ch_shared_owner', 'domain', ARRAY[actor.site], ARRAY[sku_id, doc_id, wh_id], '{}', '{}', '{}', '{}');

    -- Create Variant B shared independent info register (object$: ch_shared_owner, value$: ch_dec_union)
    EXECUTE format('CREATE TABLE ch_shared_values (object$ ch_shared_owner NOT NULL, property$ %I NOT NULL, value$ ch_dec_union NOT NULL, PRIMARY KEY (object$, property$))',
        (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'));
    ALTER TABLE ch_shared_values ENABLE ROW LEVEL SECURITY;
    CREATE POLICY ch_shared_values_all ON ch_shared_values FOR ALL TO r1_runtime USING (true) WITH CHECK (true);
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ch_shared_values TO r1_runtime;
    INSERT INTO a_type_map(id, t_typ, typ, type_name, sites, class_oid, pg_object_kind, before_write, on_write, before_delete, on_delete)
    VALUES (shared_reg_id, 't', 'md_independent_info_register', 'ch_shared_values', ARRAY[actor.site], 'ch_shared_values'::regclass, 'table', '{}', '{}', '{}', '{}');
    INSERT INTO a_type_field_map(owner_id, owner_t_typ, owner_name, owner_typ, pg_object_kind, class_oid, field_id, field_name, field_typ, attnum, field_type_id, field_type_name, field_type_t_typ, field_type_typ, included_in_representation, indexing)
    SELECT shared_reg_id, 't'::a_t_typ, 'ch_shared_values', 'md_independent_info_register', 'table', 'ch_shared_values'::regclass,
        v.fid, v.fname, v.ftyp::a_attr_typ, a.attnum, v.tid, v.tname, v.ttyp, v.mtyp, false, 'Auto'
    FROM (VALUES
        ('1', 'object$', 'd', shared_union_id, 'ch_shared_owner', 'u'::a_t_typ, 'md_ref_union'::a_type_typ),
        ('2', 'property$', 'd', (SELECT field_type_id FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'),
            (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'), 'f'::a_t_typ, 'md_characteristic_type_plan'::a_type_typ),
        ('3', 'value$', 'i', dec_union_id, 'ch_dec_union', 'c'::a_t_typ, 'md_scalar_ref_union'::a_type_typ)
    ) v(fid, fname, ftyp, tid, tname, ttyp, mtyp)
    JOIN pg_attribute a ON a.attrelid='ch_shared_values'::regclass AND a.attname=v.fname;

    -- Create Variant A dedicated register for document to test multi-register plan validation
    EXECUTE format('CREATE TABLE ch_doc_dedicated (object$ %I NOT NULL, property$ %I NOT NULL, value$ ch_dec_union NOT NULL, PRIMARY KEY (object$, property$))',
        (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_purchase_receipt' AND field_name='ref$'),
        (SELECT field_type_name FROM a_type_field_map WHERE owner_name='demo_sku_value' AND field_name='property$'));
    ALTER TABLE ch_doc_dedicated ENABLE ROW LEVEL SECURITY;
    CREATE POLICY ch_doc_dedicated_all ON ch_doc_dedicated FOR ALL TO r1_runtime USING (true) WITH CHECK (true);
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ch_doc_dedicated TO r1_runtime;

    -- Register narrowed number member in binding descriptors
    narrow_member := jsonb_build_object(
        'branch', 'n', 'type', narrow_num_id, 'number_domain', 'ch_narrow_num',
        'digit_count', 6, 'precision', 2, 'min_value', 0, 'max_value', 1000);

    sku_binding := (orig_binding - 'applicability')
        || jsonb_build_object('id', 901, 'register_type', shared_reg_id, 'register_table', 'ch_shared_values',
            'register_object', 'object$', 'register_property', 'property$', 'register_value', 'value$',
            'members', (orig_binding -> 'members') || jsonb_build_object(narrow_num_id, narrow_member));

    doc_binding := sku_binding || jsonb_build_object('id', 902, 'object_type', doc_id);
    doc_ded_binding := doc_binding || jsonb_build_object('id', 903, 'register_type', ded_doc_reg_id, 'register_table', 'ch_doc_dedicated');

    all_bindings := jsonb_build_object(
        'object', jsonb_build_object(sku_id, sku_binding, doc_id, doc_binding),
        'definition', jsonb_build_object(plan_id, jsonb_build_array(sku_binding, doc_binding, doc_ded_binding)),
        'register', jsonb_build_object(shared_reg_id, jsonb_build_array(sku_binding, doc_binding))
    );

    EXECUTE format($fn$
        CREATE OR REPLACE FUNCTION a_characteristic_binding(in_kind text, in_type text)
        RETURNS jsonb LANGUAGE sql IMMUTABLE AS $b$ SELECT %L::jsonb #> ARRAY[in_kind, in_type]; $b$;
    $fn$, all_bindings::text);

    -- Insert two characteristic definitions in shared plan: one using narrowed md_number, one using string
    INSERT INTO demo_sku_property(ref$, version$, description$, type$)
    VALUES
        (prop_num_ref, 0, 'T10 Narrow Pct', narrow_num_id),
        (prop_text_ref, 0, 'T09 Shared Note', '1ffd7');

    -- Test 1: T-09 a_call_www_characteristics works for md_document
    r := NULL; r.failed := false;
    CALL a_call_www_characteristics(actor, r, jsonb_build_object('1', doc_type_ref, '2', doc_ref, '3', NULL), res);
    ASSERT NOT r.failed AND EXISTS (SELECT FROM jsonb_array_elements(res->'1') e WHERE e->>'1' = prop_num_ref::text),
        format('Document characteristics read failed: %s %s', r.msg, res);

    -- Test 2: T-09 & T-10 write valid narrowed numeric value to BOTH catalog and document in shared md_ref_union register
    CREATE TEMP TABLE ch_cand ON COMMIT DROP AS TABLE ch_shared_values WITH NO DATA;
    INSERT INTO ch_cand VALUES
        (sku_ref, prop_num_ref, ROW(125.50, NULL)::ch_dec_union),
        (doc_ref, prop_num_ref, ROW(999.99, NULL)::ch_dec_union);
    SELECT array_agg(c) AS items INTO candidate_rows FROM ch_cand c;
    CALL a_validate_characteristic_assignments(shared_reg_id, actor.site, candidate_rows.items);
    INSERT INTO ch_shared_values SELECT * FROM ch_cand;

    -- Test 3: T-10 reject excess fractional digits WITHOUT silent rounding (12.345 for numeric(6,2))
    TRUNCATE ch_cand;
    INSERT INTO ch_cand VALUES (doc_ref, prop_num_ref, ROW(12.345, NULL)::ch_dec_union);
    failed_ok := false;
    BEGIN
        SELECT array_agg(c) AS items INTO candidate_rows FROM ch_cand c;
        CALL a_validate_characteristic_assignments(shared_reg_id, actor.site, candidate_rows.items);
    EXCEPTION WHEN raise_exception THEN
        failed_ok := SQLERRM LIKE '%fractional digits%';
    END;
    ASSERT failed_ok, 'Excess fractional digits must be rejected without silent rounding';

    -- Test 4: T-10 reject excess integer digits / out-of-range (1000.01 for max 1000, -1 for min 0)
    TRUNCATE ch_cand;
    INSERT INTO ch_cand VALUES (doc_ref, prop_num_ref, ROW(1000.01, NULL)::ch_dec_union);
    failed_ok := false;
    BEGIN
        SELECT array_agg(c) AS items INTO candidate_rows FROM ch_cand c;
        CALL a_validate_characteristic_assignments(shared_reg_id, actor.site, candidate_rows.items);
    EXCEPTION WHEN raise_exception THEN
        failed_ok := SQLERRM LIKE '%out of allowed range%' OR SQLERRM LIKE '%digit count%';
    END;
    ASSERT failed_ok, 'Out-of-range number must be rejected';

    TRUNCATE ch_cand;
    INSERT INTO ch_cand VALUES (doc_ref, prop_num_ref, ROW(-1, NULL)::ch_dec_union);
    failed_ok := false;
    BEGIN
        SELECT array_agg(c) AS items INTO candidate_rows FROM ch_cand c;
        CALL a_validate_characteristic_assignments(shared_reg_id, actor.site, candidate_rows.items);
    EXCEPTION WHEN raise_exception THEN
        failed_ok := SQLERRM LIKE '%out of allowed range%';
    END;
    ASSERT failed_ok, 'Negative number below min_value must be rejected';

    -- Test 5: T-09 reject unbound union member (demo_warehouse is in ch_shared_owner union, but has NO binding)
    TRUNCATE ch_cand;
    INSERT INTO ch_cand VALUES (wh_ref, prop_num_ref, ROW(10, NULL)::ch_dec_union);
    failed_ok := false;
    BEGIN
        SELECT array_agg(c) AS items INTO candidate_rows FROM ch_cand c;
        CALL a_validate_characteristic_assignments(shared_reg_id, actor.site, candidate_rows.items);
    EXCEPTION WHEN raise_exception THEN
        failed_ok := SQLERRM LIKE '%not bound to this register%';
    END;
    ASSERT failed_ok, 'Unbound union member must be rejected';

    -- Test 6: T-09 a_validate_characteristic_definition checks ALL registers sharing the plan (including dedicated doc register!)
    INSERT INTO ch_doc_dedicated VALUES (doc_ref, prop_text_ref, ROW(NULL, 'doc-only')::ch_dec_union);
    CREATE TEMP TABLE ch_plan_cand ON COMMIT DROP AS SELECT * FROM demo_sku_property WHERE ref$ = prop_text_ref;
    UPDATE ch_plan_cand SET type$ = narrow_num_id;
    failed_ok := false;
    BEGIN
        SELECT jsonb_build_object('type$',p.type$) INTO STRICT prior_definition FROM demo_sku_property p WHERE p.ref$=prop_text_ref;
        CALL a_validate_characteristic_definition(plan_id, prop_text_ref, 'ch_plan_cand', prior_definition);
    EXCEPTION WHEN raise_exception THEN
        failed_ok := SQLERRM LIKE '%while assignments exist%';
    END;
    ASSERT failed_ok, 'Shared plan must block type change when any bound register holds assignments';

    -- Test 7: T-09 isolation in a_call_www_characteristics (doc sees 999.99, sku sees 125.5, no cross-type leak)
    r := NULL; r.failed := false;
    CALL a_call_www_characteristics(actor, r, jsonb_build_object('1', doc_type_ref, '2', doc_ref, '3', NULL), res);
    ASSERT NOT r.failed AND EXISTS (
        SELECT FROM jsonb_array_elements(res->'1') e WHERE e->>'1' = prop_num_ref::text AND e->'4' = '[2, 999.99]'::jsonb
    ), format('Expected doc characteristic value 999.99, got: %s', res);
    CALL a_call_www_characteristics(actor, r, jsonb_build_object('1', sku_type_ref, '2', sku_ref, '3', NULL), res);
    ASSERT NOT r.failed AND EXISTS (
        SELECT FROM jsonb_array_elements(res->'1') e WHERE e->>'1' = prop_num_ref::text AND e->'4' = '[2, 125.5]'::jsonb
    ), format('Expected sku characteristic value 125.5, got: %s', res);

    -- Test 8: T-09 Dynamic View list characteristic column for md_document reads only document rows from shared register
    doc_view_ref := ('00000000-0000-0000-0000-0000' || right(doc_id, 4) || 'ffec')::uuid;
    view_req := jsonb_build_object(
        '1', doc_view_ref,
        '2', jsonb_build_array(jsonb_build_object('path', '[-1]'::jsonb, 'definition', prop_num_ref, 'binding', 902)),
        '3', '{}'::jsonb, '4', '{}'::jsonb, '5', '{}'::jsonb,
        '6', '{"1":"00000000-0000-0000-0000-00000001fa6a","4":100}'::jsonb
    );
    r := NULL; r.failed := false;
    CALL a_call_www_view_query(actor, r, view_req, view_res);
    ASSERT NOT r.failed AND EXISTS (
        SELECT FROM jsonb_array_elements(view_res->'1') row_item
        WHERE row_item->>1 = doc_ref::text AND row_item->2 = '999.99'::jsonb
    ), format('Document list characteristic column failed: %s %s', r.msg, view_res);

    -- Test 9 (POST208-04): value exceeding base numeric(10,4) scale (12.34001 -> would silently round to 12.3400
    -- and pass narrowed numeric(6,2)) must be rejected on BOTH batch write and single-record editor paths,
    -- preserving existing stored values.

    -- 9a. Batch write path (a_call_json_info_register) rejects 12.34001 and preserves 999.99
    r := NULL; r.failed := false;
    CALL a_call_json_info_register(actor, r, shared_reg_id, 'write',
        jsonb_build_array(jsonb_build_object('1', doc_ref, '2', prop_num_ref, '3', jsonb_build_array(2, 12.34001))),
        '{}'::jsonb, saved);
    ASSERT r.failed AND r.msg::text LIKE '%fractional digits%',
        format('Batch write must reject 12.34001 before numeric(10,4) cast: %s', r.msg);
    ASSERT EXISTS (SELECT FROM ch_shared_values WHERE object$ = doc_ref AND property$ = prop_num_ref AND (value$).n = 999.99),
        'Rejected batch write must preserve previous stored value 999.99';

    -- 9b. Single-record editor update path (a_call_json_info_register_editor) rejects 12.34001 and preserves 125.50
    r := NULL; r.failed := false;
    CALL a_call_json_info_register_editor(actor, r, shared_reg_id, 'load',
        jsonb_build_object('1', sku_ref, '2', prop_num_ref), NULL, NULL, res);
    ASSERT NOT r.failed AND res ->> 'expected' IS NOT NULL, format('Editor load failed: %s', r.msg);
    r := NULL; r.failed := false;
    CALL a_call_json_info_register_editor(actor, r, shared_reg_id, 'update',
        jsonb_build_object('1', sku_ref, '2', prop_num_ref),
        res -> 'expected',
        jsonb_build_object('3', jsonb_build_array(2, 12.34001)), saved);
    ASSERT r.failed, format('Editor update must reject 12.34001 before numeric(10,4) cast: %s', saved);
    ASSERT EXISTS (SELECT FROM ch_shared_values WHERE object$ = sku_ref AND property$ = prop_num_ref AND (value$).n = 125.50),
        'Rejected editor update must preserve previous stored value 125.50';

    -- 9c. Exact trailing zeros ("12.34000") are accepted as 12.34, while 12.345 is still rejected after cast
    r := NULL; r.failed := false;
    CALL a_call_json_info_register_editor(actor, r, shared_reg_id, 'update',
        jsonb_build_object('1', sku_ref, '2', prop_num_ref),
        res -> 'expected',
        jsonb_build_object('3', jsonb_build_array(2, '12.34000')), saved);
    ASSERT NOT r.failed AND EXISTS (SELECT FROM ch_shared_values WHERE object$ = sku_ref AND property$ = prop_num_ref AND (value$).n = 12.34),
        format('Exact value 12.34000 should be accepted as 12.34: %s', r.msg);
    r := NULL; r.failed := false;
    CALL a_call_json_info_register(actor, r, shared_reg_id, 'write',
        jsonb_build_array(jsonb_build_object('1', sku_ref, '2', prop_num_ref, '3', jsonb_build_array(2, 12.345))),
        '{}'::jsonb, saved);
    ASSERT r.failed AND r.msg::text LIKE '%fractional digits%',
        format('Batch write must still reject 12.345 against narrowed numeric(6,2): %s', r.msg);
    ASSERT EXISTS (SELECT FROM ch_shared_values WHERE object$ = sku_ref AND property$ = prop_num_ref AND (value$).n = 12.34),
        'Rejected 12.345 write must preserve 12.34';
END $t09_t10$;

ROLLBACK;
\echo PASS T-09 shared plan, md_document characteristics, shared md_ref_union register, and T-10 narrowed md_number validation
