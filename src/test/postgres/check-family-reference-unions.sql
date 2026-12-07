-- p1 family-reference fixture. For the two-publication test run first with -v before_growth=1,
-- publish fru_lab_future_document, then run again without the flag.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = dev_p1, pg_temp;
CREATE FUNCTION pg_temp.fru_ref(table_name text, prefix text) RETURNS uuid
LANGUAGE sql STABLE STRICT AS $$
    SELECT (prefix || right(id,4))::uuid FROM a_type_map WHERE type_name = table_name AND t_typ = 't'
$$;

-- A family can have exactly the same UUID check as a closed union. Its authored
-- membership still disqualifies it as the recorder of a register table.
DO $recorder$
DECLARE
    members jsonb; source jsonb; closed_union jsonb; reg jsonb; family_id text; message text;
BEGIN
    SELECT jsonb_agg(jsonb_build_object('id', id, 't_typ', 't', 'typ', 'md_document', 'new_name', type_name, 'sites', '[]'::jsonb)),
        jsonb_build_object('id', '1234', 't_typ', 'u', 'typ', 'md_ref_union', 'new_name', 'explicit_documents',
            'sites', '[]'::jsonb, 'new_base', 'uuid', 'reference_type_ids', jsonb_agg(id ORDER BY id),
            'new_checks', jsonb_build_array(format('check (VALUE::text ~ %L)',
                '(' || string_agg(right(id,4),'|' ORDER BY id) || ')$')))
        INTO members, closed_union FROM a_type_map WHERE type_name IN ('prr_document_a','prr_document_b') AND t_typ='t';
    reg := jsonb_build_object('id','11000','t_typ','t','typ','md_info_register','new_name','example_register',
        'sites','[]'::jsonb,'attributes',jsonb_build_array(jsonb_build_object('id','-14','new_name','recorder$','typ','s','new_type','1234')));
    PERFORM a_conf_validate_recorder_types(members || jsonb_build_array(reg,closed_union));
    FOREACH family_id IN ARRAY ARRAY['1234','f7c7','f7cc'] LOOP
        source := members || jsonb_build_array(jsonb_set(reg,'{attributes,0,new_type}',to_jsonb(family_id)),
            closed_union || jsonb_build_object('id',family_id,'reference_family',true));
        BEGIN
            PERFORM a_conf_validate_recorder_types(source);
        EXCEPTION WHEN raise_exception THEN
            GET STACKED DIAGNOSTICS message = MESSAGE_TEXT;
            IF message NOT LIKE 'Register recorder$ (-14)%' THEN RAISE; END IF;
            CONTINUE;
        END;
        RAISE EXCEPTION 'Register accepted a family domain with exact document suffixes, %',family_id;
    END LOOP;
END $recorder$;

\if :{?before_growth}
DO $seed$
DECLARE
    d uuid := pg_temp.fru_ref('prr_document_a','019afe10-0000-7000-8000-00000010');
    sample uuid := pg_temp.fru_ref('fru_lab_sample','019afe10-0000-7000-8000-00000010');
BEGIN
    ASSERT to_regclass('fru_lab_future_document') IS NULL, 'seed must precede the new document';
    INSERT INTO prr_document_a ("ref$","code$","date$","version$","is_deleted$") VALUES (d,706001,'2026-12-05',1,false)
        ON CONFLICT ("ref$") DO NOTHING;
    INSERT INTO fru_lab_sample ("ref$","version$","description$","document$","mixed$","link$","variant$")
        VALUES (sample,1,'FRU before publication',d,d,d,ROW(d,NULL)::fru_scalar_doc) ON CONFLICT ("ref$") DO NOTHING;
END $seed$;
\else
DO $growth$
DECLARE
    old_doc uuid := pg_temp.fru_ref('prr_document_a','019afe10-0000-7000-8000-00000010');
    sample uuid := pg_temp.fru_ref('fru_lab_sample','019afe10-0000-7000-8000-00000010');
    new_doc uuid := pg_temp.fru_ref('fru_lab_future_document','019afe10-0000-7000-8000-00000020');
    new_sample uuid := pg_temp.fru_ref('fru_lab_sample','019afe10-0000-7000-8000-00000020');
    catalog_ref uuid := pg_temp.fru_ref('prr_warehouse','019afe10-0000-7000-8000-00000020');
BEGIN
    ASSERT EXISTS (SELECT FROM fru_lab_sample WHERE "ref$"=sample AND "document$"=old_doc AND "mixed$"=old_doc
        AND "link$"=old_doc AND "version$"=1 AND "description$"='FRU before publication'), 'shadow lost the original row';
    ASSERT new_doc IS NOT NULL, 'new document must be published';
    INSERT INTO fru_lab_future_document ("ref$","code$","date$","version$") VALUES (new_doc,706002,'2026-12-05',1)
        ON CONFLICT ("ref$") DO NOTHING;
    INSERT INTO fru_lab_sample ("ref$","version$","description$","document$","mixed$","link$","variant$")
        VALUES (new_sample,1,'FRU after publication',new_doc,new_doc,new_doc,ROW(NULL,'text')::fru_scalar_doc) ON CONFLICT ("ref$") DO NOTHING;
    ASSERT EXISTS (SELECT FROM fru_lab_sample WHERE "ref$"=new_sample AND "document$"=new_doc AND "mixed$"=new_doc);
    ASSERT catalog_ref::fru_mixed_ref = catalog_ref AND new_doc::sys_register_recorder_ref = new_doc;
    BEGIN
        PERFORM catalog_ref::sys_any_document_ref;
        RAISE EXCEPTION 'Document domain accepted a catalog';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    ASSERT NOT EXISTS (SELECT FROM pg_constraint WHERE contypid='sys_any_ref'::regtype AND contype='c');
    ASSERT EXISTS (SELECT FROM pg_indexes WHERE schemaname=current_schema() AND tablename='fru_lab_sample'
        AND indexname LIKE '%_6_s_prefix' AND indexdef LIKE '%USING spgist%');
    ASSERT EXISTS (SELECT FROM pg_indexes WHERE schemaname=current_schema() AND tablename='fru_lab_sample'
        AND indexname LIKE '%_6_r_order' AND indexdef LIKE '%USING btree%');
    -- The text branch may exceed a B-tree tuple even when a reference branch is indexed.
    UPDATE fru_lab_sample SET "variant$".s = (SELECT string_agg(md5(n::text), '') FROM generate_series(1,200) n) WHERE "ref$" = new_sample;
    ASSERT (SELECT length(("variant$").s) FROM fru_lab_sample WHERE "ref$"=new_sample)=6400;
    UPDATE fru_lab_sample SET "variant$".s = 'Delivery recorded' WHERE "ref$" = new_sample;
END $growth$;
\endif
COMMIT;
