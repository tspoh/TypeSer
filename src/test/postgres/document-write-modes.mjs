import assert from "node:assert/strict"

// Exercise the public WWW envelope and the typed writer against the same
// published handlers and balances. The surrounding exchange fixture owns the seed.
export function checkWriteModes(peer, helpers) {
    const result = peer.sql(helpers + `
BEGIN;
DO $test$
DECLARE
    ctx a_ctx:=pg_temp.lab_ctx(); res a_result;
    d t_doc; saved jsonb; candidate jsonb; req jsonb; reply jsonb;
    mode text; transport text; amount numeric; change_amount boolean;
    first_seq bigint; trace text[]; bad jsonb; before_version bigint;
    type_ref uuid:=a_accounting_empty_uuid(pg_temp.tid('t_doc'));
BEGIN
    ctx.request_mode:='www';
    FOREACH transport IN ARRAY ARRAY['typed','www'] LOOP
        FOREACH change_amount IN ARRAY ARRAY[false,true] LOOP
            d:=NULL; d.code$:=transport||change_amount::text; d.version$:=0; d.date$:='2025-03-01 12:00:00';
            d.is_deleted$:=false; d.posted$:=false; amount:=17;
            candidate:=jsonb_build_object('-3',d.code$,'-4','2025-03-01T12:00:00.000Z','-9',false,'-10',false,'-16',0);
            SELECT max(seq) INTO first_seq FROM ax_exchange_events;
            FOREACH mode IN ARRAY ARRAY['save','post','save','post','undo'] LOOP
                IF mode='post' AND d.posted$ AND change_amount THEN amount:=23; END IF;
                res:=(false,'{}',false)::a_result;
                IF transport='typed' THEN
                    CALL a_call_save_obj(ctx,res,d,jsonb_build_object('amount',amount),in_document_write_mode=>mode);
                ELSE
                    req:=jsonb_build_object('1',type_ref,'2',candidate,'3','[]'::jsonb,'4',
                        CASE WHEN d.ref$ IS NULL THEN gen_random_uuid() END,'6',jsonb_build_object('amount',amount),'7',mode);
                    CALL a_call_www_save_obj(ctx,res,req,reply);
                    candidate:=reply->'1';
                    SELECT * INTO d FROM t_doc WHERE ref$=(candidate->>'-1')::uuid;
                END IF;
                IF res.failed OR d.ref$ IS NULL THEN RAISE EXCEPTION '% % failed: %',transport,mode,res.msg; END IF;
                IF d.posted$ IS DISTINCT FROM (d.version$ BETWEEN 1 AND 3)
                    OR (SELECT sum(amount$) FROM t_reg WHERE recorder$=d.ref$) IS DISTINCT FROM
                        (CASE WHEN d.posted$ THEN amount ELSE NULL::numeric END)
                    OR (SELECT count(*) FROM t_simple WHERE recorder$=d.ref$)<>(CASE WHEN d.posted$ THEN 2 ELSE 0 END)
                    THEN RAISE EXCEPTION 'Unexpected document or register state % %',transport,d; END IF;
            END LOOP;
            SELECT array_agg(event ORDER BY seq) INTO trace FROM ax_exchange_events
                WHERE seq>first_seq AND event NOT LIKE 'records_%';
            IF trace IS DISTINCT FROM ARRAY['object_before_write','object_on_write','object_before_write','object_on_write','posting',
                'object_before_write','object_on_write','object_before_write','object_on_write','posting',
                'object_before_write','undo_posting','object_on_write']
               OR (SELECT count(*) FROM ax_exchange_events WHERE seq>first_seq AND event='records_on_write')<>6
            THEN RAISE EXCEPTION 'Unexpected write sequence %',trace; END IF;
        END LOOP;
    END LOOP;
    req:=jsonb_build_object('1',type_ref,'2',candidate,'3','[]'::jsonb,'4',NULL);
    before_version:=d.version$;
    SELECT max(seq) INTO first_seq FROM ax_exchange_events;
    FOR bad IN SELECT value FROM jsonb_array_elements(
        '[{"7":null},{"7":[]},{"7":1},{"7":" post"},{"7":"POST"},{"7":"unpost"},{"7":"save","6":{"document_write_mode":"save"}},
          {"6":{"document_write_mode":null}},{"6":{"document_write_mode":["post"]}},{"8":true}]'::jsonb)
    LOOP
        res:=(false,'{}',false)::a_result;
        CALL a_call_www_save_obj(ctx,res,req||bad,reply);
        IF NOT res.failed THEN RAISE EXCEPTION 'Invalid mode accepted: %',bad; END IF;
    END LOOP;
    FOREACH mode IN ARRAY ARRAY['post','undo'] LOOP
        res:=(false,'{}',false)::a_result;
        CALL a_call_save_obj(ctx,res,d,in_load_mode=>true,in_document_write_mode=>mode);
        IF NOT res.failed THEN RAISE EXCEPTION 'Invalid load allowed'; END IF;
    END LOOP;
    res:=(false,'{}',false)::a_result;
    CALL a_call_json_save_obj(ctx,res,pg_temp.tid('t_dept'),'{"-3":"bad","-2":"Invalid"}',saved,in_document_write_mode=>'post');
    IF NOT res.failed THEN RAISE EXCEPTION 'Catalog post allowed'; END IF;
    IF (SELECT version$ FROM t_doc WHERE ref$=d.ref$)<>before_version
       OR EXISTS(SELECT FROM ax_exchange_events WHERE seq>first_seq) THEN RAISE EXCEPTION 'Rejected write committed'; END IF;
    res:=(false,'{}',false)::a_result;
    CALL a_call_www_save_obj(ctx,res,req,reply);
    IF res.failed OR (reply->'1'->>'-16')::int<>before_version+1 THEN RAISE EXCEPTION 'Legacy WWW %',res.msg; END IF;
    CALL a_call_www_save_obj(ctx,res,req||'{"7":"save"}',reply);
    IF NOT res.failed OR (SELECT version$ FROM t_doc WHERE ref$=d.ref$)<>before_version+1 THEN
        RAISE EXCEPTION 'Stale command not refused'; END IF;
    req:=jsonb_set(req,'{2}',(SELECT jsonb_set(candidate,'{-16}',to_jsonb(version$)) FROM t_doc WHERE ref$=d.ref$));
    FOR bad IN SELECT value FROM jsonb_array_elements('[null,0,true,"text",["document_write_mode"],{"operation":"data"}]'::jsonb) LOOP
        res:=(false,'{}',false)::a_result;
        CALL a_call_www_save_obj(ctx,res,req||jsonb_build_object('6',bad,'7','save'),reply);
        IF res.failed OR (SELECT detail->'params' FROM ax_exchange_events WHERE event='object_on_write' ORDER BY seq DESC LIMIT 1)
            IS DISTINCT FROM bad THEN RAISE EXCEPTION 'Unexpected WWW params %: %',bad,res.msg; END IF;
        req:=jsonb_set(req,'{2}',reply->'1');
    END LOOP;
    SELECT * INTO STRICT d FROM t_doc WHERE ref$=(req->'2'->>'-1')::uuid;
    d.posted$:=true;
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'save');
    IF res.failed OR d.posted$ THEN RAISE EXCEPTION 'Save changed draft status'; END IF;
    CALL a_call_save_obj(ctx,res,d,'{"amount":17}',false,'post');
    IF res.failed OR NOT d.posted$ THEN RAISE EXCEPTION 'Post with false candidate %',res.msg; END IF;
    d.posted$:=false;
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'save');
    IF res.failed OR NOT d.posted$ THEN RAISE EXCEPTION 'Save cleared posted status'; END IF;
    d.is_deleted$:=true;
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'post');
    IF NOT res.failed THEN RAISE EXCEPTION 'Post with mark accepted'; END IF;
    res:=(false,'{}',false)::a_result;
    CALL a_call_save_obj(ctx,res,d,in_document_write_mode=>'save');
    IF res.failed OR d.posted$ OR NOT d.is_deleted$ OR EXISTS(SELECT FROM t_reg WHERE recorder$=d.ref$)
        OR (SELECT detail->>'document_mode' FROM ax_exchange_events WHERE event='object_on_write' ORDER BY seq DESC LIMIT 1)
           IS DISTINCT FROM 'undo' THEN RAISE EXCEPTION 'Mark failed to undo %',res.msg; END IF;
    d.posted$:=true;
    CALL a_call_save_obj(ctx,res,d,in_load_mode=>true);
    IF NOT res.failed THEN RAISE EXCEPTION 'Accepted marked and posted load'; END IF;
END $test$;
ROLLBACK;
SELECT 'ok';`)
    assert.equal(result, "ok")
    console.log("Verified typed and WWW draft, post, save, repost, undo, set counts and rejected inputs")
}
