-- Run against the p1 laboratory after Save to PG. All changes roll back.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=dev_p1,app,pg_temp;
SET LOCAL client_min_messages=warning;
CREATE FUNCTION pg_temp.num_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    actor.request_mode:='dev'; actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;

CREATE FUNCTION pg_temp.num_save(table_name text, fields jsonb, params jsonb DEFAULT NULL,
    loaded boolean DEFAULT false, expected_error text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE type_id text; request jsonb; reply jsonb; stored jsonb; actor a_ctx := pg_temp.num_actor(); res a_result;
BEGIN
    SELECT id INTO STRICT type_id FROM a_type_map WHERE type_name=table_name AND t_typ='t';
    SELECT coalesce(jsonb_object_agg(m.field_id,e.value),'{}') INTO request
        FROM jsonb_each(fields) e JOIN a_type_field_map m ON m.field_name=e.key AND m.owner_id=type_id WHERE m.field_name NOT IN ('predefined_name$');
    res.failed:=false;
    CALL a_call_json_save_obj(actor,res,type_id,request,reply,in_params=>params,in_load_mode=>loaded);
    IF expected_error IS NOT NULL THEN
        ASSERT res.failed AND res.msg::text LIKE '%'||expected_error||'%',coalesce(res.msg::text,'Unexpected success');
        RETURN NULL;
    END IF;
    ASSERT res.failed IS NOT TRUE,format('%s %s: %s',table_name,request,res.msg);
    ASSERT reply ? '-1' AND reply->>'-1' IS NOT NULL, format('Missing reply for %s: request %s, reply %s, result %s',table_name,request,reply,res);
    EXECUTE format('SELECT to_jsonb(r) FROM %I r WHERE "ref$"=$1',table_name) INTO STRICT stored USING (reply->>'-1')::uuid;
    RETURN stored;
END $$;

DO $matrix$
DECLARE sample record; i integer:=0; stamp timestamp; prefix text; got jsonb;
BEGIN
    ASSERT a_prefix_upper_bound('') IS NULL AND a_prefix_upper_bound(chr(1114111)) IS NULL;
    ASSERT a_prefix_upper_bound('АБ-')='АБ.' AND a_prefix_upper_bound('A'||chr(1114111))='B';
    ASSERT a_prefix_upper_bound(chr(55295))=chr(57344);
    FOR sample IN SELECT * FROM (VALUES
        (NULL::text,'  A-','A-000000001'),(NULL,'A B-','A B-0000001'),('A B-0000001','A B-','A B-0000002'),
        ('АБ-00000005','АБ-','АБ-00000006'),('AB 00000005','AB ','AB000000006'),('AB 00000005','AB 0','AB 00000006'),
        ('TS-A-000005','TS-','TS-A-000006'),('AA-01-001','AA-','AA-01-002'),('TS-A09','TS-','TS-A10'),
        ('TS-100','TS-','TS-101'),('S-09','S-','S-10'),('ONLY','','ONLY0000001'),('TS-','TS-','TS-00000001'),
        ('TS-9','TS-',NULL),('99','',NULL),('Q-9','Q-',NULL),('R-99','R-',NULL),('X-9999999','X-',NULL),
        ('01999999999','01',NULL),(NULL,'ABCDEFGHIJK','ABCDEFGHIJK')
    ) s(manual,prefix,expected) LOOP
        i:=i+1; stamp:=make_date(6100+i,2,1);
        IF sample.manual IS NOT NULL THEN PERFORM pg_temp.num_save('num_lab_text_a',jsonb_build_object('date$',stamp,'code$',sample.manual)); END IF;
        got:=pg_temp.num_save('num_lab_text_b',jsonb_build_object('date$',stamp),jsonb_build_object('prefix',sample.prefix),false,
            CASE WHEN sample.expected IS NULL THEN 'series is full' END);
        ASSERT got->>'code$' IS NOT DISTINCT FROM sample.expected, format('prefix %L: %s',sample.prefix,got);
    END LOOP;
    stamp:='6200-01-01';
    PERFORM pg_temp.num_save('num_lab_text_a',jsonb_build_object('date$',stamp,'code$','P-000020'));
    PERFORM pg_temp.num_save('num_lab_text_b',jsonb_build_object('date$',stamp,'code$','P-99'));
    ASSERT a_next_document_number((SELECT id FROM a_type_map WHERE type_name='num_lab_text_a'),stamp,' P- ',6)='P-000021';
END $matrix$;

DO $series$
DECLARE a jsonb; b jsonb; c jsonb; owner1 jsonb; owner2 jsonb; parent1 jsonb; parent2 jsonb; n text;
    actor a_ctx:=pg_temp.num_actor(); res a_result; gone boolean; doc num_lab_integer_b; shared text; own_id text;
BEGIN
    PERFORM pg_temp.num_save('num_lab_integer_a','{"date$":"6299-01-01","code$":-1}',NULL,true);
    ASSERT pg_temp.num_save('num_lab_integer_b','{"date$":"6299-01-01"}')->>'code$'='1';
    ASSERT a_next_object_code((SELECT id FROM a_type_map WHERE type_name='num_lab_integer_a'),'{"date$":"6300-01-01"}'::jsonb)='1';
    a:=pg_temp.num_save('num_lab_integer_a','{"date$":"6300-01-01"}'); ASSERT a->>'code$'='1';
    b:=pg_temp.num_save('num_lab_integer_b','{"date$":"6300-01-31"}'); ASSERT b->>'code$'='2';
    PERFORM pg_temp.num_save('num_lab_integer_b','{"date$":"6300-01-01","code$":1}',NULL,false,'already in use');
    c:=pg_temp.num_save('num_lab_integer_a','{"date$":"6300-02-01"}'); ASSERT c->>'code$'='1';
    b:=pg_temp.num_save('num_lab_integer_b',jsonb_build_object('ref$',b->'ref$','version$',b->'version$','date$','6300-02-02','code$',b->'code$'));
    ASSERT (SELECT scope_key='6300-02-01' FROM a_object_number WHERE object_ref=(b->>'ref$')::uuid);
    ASSERT pg_temp.num_save('num_lab_integer_a','{"date$":"6300-01-20"}')->>'code$'='2';
    SELECT * INTO STRICT doc FROM num_lab_integer_b WHERE ref$=(b->>'ref$')::uuid;
    res.failed:=false; CALL a_call_delete_obj(actor,res,doc,gone); ASSERT gone AND NOT res.failed, res.msg::text;
    ASSERT pg_temp.num_save('num_lab_integer_a','{"date$":"6300-02-03"}')->>'code$'='2';
    a:=pg_temp.num_save('num_lab_text_a','{"date$":"6340-01-01","code$":"LAB-05"}');
    b:=pg_temp.num_save('num_lab_text_b','{"date$":"6340-03-01"}','{"prefix":"LAB-"}'); ASSERT b->>'code$'='LAB-06';
    PERFORM pg_temp.num_save('num_lab_text_a','{"date$":"6340-04-01","code$":"LAB-06"}',NULL,false,'already in use');
    SELECT numbering_series_id,id INTO STRICT shared,own_id FROM a_type_map WHERE type_name='num_lab_text_b';
    UPDATE a_type_map SET numbering_scope='month',numbering_series_id=id WHERE id=own_id;
    CALL a_rebuild_object_numbers(own_id);
    ASSERT (SELECT scope_key='6340-03-01' AND series_id=own_id FROM a_object_number WHERE object_ref=(b->>'ref$')::uuid);
    UPDATE a_type_map SET numbering_scope='year',numbering_series_id=shared WHERE id=own_id;
    CALL a_rebuild_object_numbers();
    ASSERT (SELECT scope_key='6340-01-01' AND series_id=shared FROM a_object_number WHERE object_ref=(b->>'ref$')::uuid);
    owner1:=pg_temp.num_save('num_lab_whole','{"description$":"Scope alpha"}','{"prefix":"OWN-"}');
    owner2:=pg_temp.num_save('num_lab_whole','{"description$":"Scope beta"}','{"prefix":"OWN-"}');
    parent1:=pg_temp.num_save('num_lab_whole','{"description$":"Scope loop"}','{"prefix":"OWN-"}');
    FOREACH n IN ARRAY ARRAY['num_lab_whole','num_lab_owner','num_lab_parent','num_lab_subordinate','num_lab_text_plan','num_lab_integer_plan'] LOOP
        IF n IN ('num_lab_owner', 'num_lab_subordinate') THEN
            a:=pg_temp.num_save(n,jsonb_build_object('description$','Numbering','owner$',parent1->'ref$'));
            b:=pg_temp.num_save(n,jsonb_build_object('description$','Numbering','owner$',parent1->'ref$'));
        ELSE
            a:=pg_temp.num_save(n,jsonb_build_object('description$','Numbering'));
            b:=pg_temp.num_save(n,jsonb_build_object('description$','Numbering'));
        END IF;
        ASSERT a->>'code$'<>b->>'code$', n;
    END LOOP;
    a:=pg_temp.num_save('num_lab_owner',jsonb_build_object('owner$',owner1->'ref$'));
    b:=pg_temp.num_save('num_lab_owner',jsonb_build_object('owner$',owner2->'ref$'));
    ASSERT a->>'code$'=b->>'code$';
    parent1:=pg_temp.num_save('num_lab_subordinate',jsonb_build_object('owner$',owner1->'ref$'));
    parent2:=pg_temp.num_save('num_lab_subordinate',jsonb_build_object('owner$',owner2->'ref$'));
    a:=pg_temp.num_save('num_lab_subordinate',jsonb_build_object('owner$',owner1->'ref$','parent$',parent1->'ref$'));
    b:=pg_temp.num_save('num_lab_subordinate',jsonb_build_object('owner$',owner2->'ref$','parent$',parent2->'ref$'));
    ASSERT a->>'code$'=b->>'code$';
    ASSERT (SELECT scope_key=(owner1->>'ref$')||'|'||(parent1->>'ref$') FROM a_object_number WHERE object_ref=(a->>'ref$')::uuid);
    ASSERT a_number_scope('within_owner',jsonb_build_object('owner$',upper(owner1->>'ref$')))=owner1->>'ref$';
    parent1:=pg_temp.num_save('num_lab_subordinate',jsonb_build_object('owner$',owner1->'ref$'));
    a:=pg_temp.num_save('num_lab_subordinate',jsonb_build_object('owner$',owner1->'ref$','parent$',parent1->'ref$'),'{"prefix":"OPT-"}');
    ASSERT a->>'code$'='OPT-0000001';
    ASSERT a_next_object_code((SELECT id FROM a_type_map WHERE type_name='num_lab_subordinate'),
        jsonb_build_object('owner$',owner1->'ref$','parent$',parent1->'ref$'),'OPT-')='OPT-0000002', format('Stored %s, scope %s',a,(SELECT scope_key FROM a_object_number WHERE object_ref=(a->>'ref$')::uuid));
    parent1:=pg_temp.num_save('num_lab_parent','{}');
    a:=pg_temp.num_save('num_lab_parent',jsonb_build_object('parent$',parent1->'ref$'));
    ASSERT (SELECT scope_key=parent1->>'ref$' FROM a_object_number WHERE object_ref=(a->>'ref$')::uuid);
END $series$;

DO $policies$
DECLARE t text; a jsonb; b jsonb; name text; sample jsonb;
BEGIN
    FOR name IN SELECT unnest(ARRAY['num_lab_integer_plan','num_lab_text_plan']) LOOP
        SELECT id INTO t FROM a_type_map WHERE type_name=name;
        sample:=CASE name WHEN 'num_lab_integer_plan' THEN '{"code$":4731}' ELSE '{"code$":"NUM-4731"}' END;
        UPDATE a_type_map SET auto_numbering=false,check_unique=false WHERE id=t; CALL a_rebuild_object_numbers(t);
        a:=pg_temp.num_save(name,sample); b:=pg_temp.num_save(name,sample);
        ASSERT NOT EXISTS(SELECT FROM a_object_number WHERE type_id=t);
        UPDATE a_type_map SET auto_numbering=false,check_unique=true WHERE id=t; CALL a_rebuild_object_numbers(t);
        PERFORM pg_temp.num_save(name,'{}'); PERFORM pg_temp.num_save(name,'{}');
        PERFORM pg_temp.num_save(name,a||'{"description$":"Preserved duplicate"}');
        PERFORM pg_temp.num_save(name,sample,NULL,false,'already in use');
        UPDATE a_type_map SET auto_numbering=true,check_unique=false WHERE id=t;
        PERFORM pg_temp.num_save(name,sample);
        b:=pg_temp.num_save(name,'{}'); ASSERT b->>'code$' IS DISTINCT FROM a->>'code$';
        UPDATE a_type_map SET check_unique=true WHERE id=t;
        PERFORM pg_temp.num_save(name,sample,NULL,true);
        ASSERT (SELECT count(*)>=4 FROM a_object_number WHERE type_id=t AND coalesce(code_num::text,code_text)=sample->>'code$');
    END LOOP;
END $policies$;
-- Exercise the real published code domains with every catalog/plan policy. The
-- candidate shape is the object shape passed by a_call_save_obj after BeforeWrite.
DO $catalog_scopes$
DECLARE t record; policy record; sample record; row_value jsonb; row_ref uuid; expected integer;
    first_owner uuid:=gen_random_uuid(); other_owner uuid:=gen_random_uuid();
    first_parent uuid:=gen_random_uuid(); other_parent uuid:=gen_random_uuid();
    partition_key text; counts jsonb; serial_value text;
BEGIN
    FOR t IN SELECT id,type_name FROM a_type_map WHERE type_name IN
        ('num_lab_whole','app_catalog_customers','num_lab_text_plan','num_lab_integer_plan') AND t_typ='t' LOOP
        FOR policy IN SELECT * FROM (VALUES ('whole_catalog', false),('within_owner',true),
            ('within_parent',false),('within_parent',true)) p(scope,has_owner) LOOP
            UPDATE a_type_map SET numbering_scope=policy.scope,auto_numbering=true,check_unique=true WHERE id=t.id;
            DELETE FROM a_object_number WHERE type_id=t.id;
            EXECUTE format('CREATE TEMP TABLE num_candidate ON COMMIT DROP AS SELECT ref$,code$ FROM %I WITH NO DATA',t.type_name);
            IF policy.has_owner THEN ALTER TABLE pg_temp.num_candidate ADD COLUMN owner$ uuid; END IF;
            IF policy.scope='within_parent' THEN ALTER TABLE pg_temp.num_candidate ADD COLUMN parent$ uuid; END IF;
            counts:='{}';
            FOR sample IN SELECT * FROM (VALUES (first_owner,first_parent),(first_owner,other_parent),
                (other_owner,first_parent),(first_owner,first_parent),(NULL::uuid,NULL::uuid)) v(owner_ref,parent_ref) LOOP
                row_ref:=a_uuid_v7(right(t.id,4)::a_table_id_domain);
                row_value:=jsonb_build_object('ref$',row_ref,'owner$',sample.owner_ref,'parent$',sample.parent_ref);
                INSERT INTO pg_temp.num_candidate SELECT * FROM jsonb_populate_record(NULL::pg_temp.num_candidate,row_value);
                CALL a_number_candidate(t.id,row_ref,'pg_temp.num_candidate'::regclass);
                SELECT to_jsonb(c) INTO STRICT row_value FROM pg_temp.num_candidate c;
                CALL a_sync_stored_object_number(t.id,row_ref,row_value);
                partition_key:=CASE policy.scope
                    WHEN 'whole_catalog' THEN ''
                    WHEN 'within_owner' THEN coalesce(sample.owner_ref::text,'')
                    ELSE (CASE WHEN policy.has_owner THEN coalesce(sample.owner_ref::text,'')||'|' ELSE '' END)||coalesce(sample.parent_ref::text,'') END;
                expected:=coalesce((counts->>partition_key)::int,0)+1;
                counts:=jsonb_set(counts,ARRAY[partition_key],to_jsonb(expected));
                SELECT coalesce(code_num::text,code_text) INTO STRICT serial_value FROM a_object_number
                    WHERE object_ref=row_ref AND scope_key=partition_key AND series_id=t.id;
                ASSERT serial_value::numeric=expected, format('%s %s %s expected %s, got %s',t.type_name,policy.scope,partition_key,expected,serial_value);
                DELETE FROM pg_temp.num_candidate;
            END LOOP;
            DROP TABLE pg_temp.num_candidate;
        END LOOP;
    END LOOP;
END $catalog_scopes$;

DO $publication$
DECLARE actor a_ctx:=pg_temp.num_actor(); res a_result; answer jsonb; payload jsonb; test record;
    types jsonb:='[{"id":"1ff01","typ":"md_string","t_typ":"d","new_name":"lab_code","new_base":"varchar(11)"},
        {"id":"1ff02","typ":"md_number","t_typ":"d","new_name":"lab_int","new_base":"integer"},
        {"id":"1abcd","typ":"md_document","t_typ":"t","new_name":"lab_doc","numbering_series_id":"n8","numbering_scope":"year","auto_numbering":true,"check_unique":true,
          "attributes":[{"new_name":"code$","new_type":"1ff01"}]}]';
    nums jsonb:='[{"id":"n8","name":"annual","code_type":"1ff01","periodicity":"year","check_unique":true}]';
BEGIN
    actor.proc:='conf-save';
    PERFORM a_conf_validate_numbering(types,nums);
    FOR test IN SELECT * FROM (VALUES
        (jsonb_set(types,'{2,attributes,0,new_type}','"1ff02"'),nums,'does not match'),
        (jsonb_set(types,'{2,numbering_scope}','"month"'),nums,'does not match'),
        (types,jsonb_set(nums,'{0,periodicity}','"week"'),'Invalid document numerator'),
        (jsonb_set(types,'{2,check_unique}','false'),nums,'does not match'),
        (types,jsonb_set(nums,'{0,code_type}','"missing"'),'Invalid document numerator code type'),
        (jsonb_set(types,'{2,attributes}','[]'),nums,'Invalid numbering policy'),
        (jsonb_set(jsonb_set(types,'{2,typ}','"md_catalog"'),'{2,numbering_scope}','"within_owner"'),nums,'requires its reference field')
    ) v(test_types,test_nums,message) LOOP
        res:=NULL; res.failed:=false;
        payload:=jsonb_build_object('schema_name',current_schema(),'types',test.test_types,'numerators',test.test_nums);
        BEGIN
            CALL a_call_conf(actor,res,payload,answer);
            ASSERT res.failed AND res.msg::text LIKE '%'||test.message||'%',res.msg::text;
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM NOT LIKE '%'||test.message||'%' THEN RAISE; END IF;
        END;
        ASSERT (SELECT count(*) FROM a_numerator_map)=2;
    END LOOP;
END $publication$;
ROLLBACK;
\echo PASS prefix matrix, shared document numbers, scopes, flags, deletion, rollback and rebuilding
