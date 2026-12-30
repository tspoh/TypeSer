-- Posting documents and their published recorder register sets.
-- The register order is the configuration order. Both the recorder domain
-- and the complete list of registers are checked at publication time.
CREATE TABLE IF NOT EXISTS a_accounting_document_binding (
    type_id text PRIMARY KEY,
    rules jsonb NOT NULL
);
REVOKE ALL ON TABLE a_accounting_document_binding FROM PUBLIC,r1_runtime;
GRANT SELECT ON TABLE a_accounting_document_binding TO r1_runtime;

DROP PROCEDURE IF EXISTS a_publish_accounting_documents(jsonb);
CREATE OR REPLACE PROCEDURE a_publish_accounting_documents(in_documents jsonb, in_types jsonb)
LANGUAGE plpgsql AS $publish$
DECLARE
    doc record;
    rules jsonb;
    expected jsonb;
BEGIN
    in_documents:=coalesce(in_documents,'{}'::jsonb);
    IF jsonb_typeof(in_documents)<>'object' OR jsonb_typeof(in_types) IS DISTINCT FROM 'array'
        OR EXISTS (SELECT FROM jsonb_array_elements(in_types) t WHERE t ? 'posting_registers'
            AND (t->>'typ' IS DISTINCT FROM 'md_document' OR t->>'t_typ' IS DISTINCT FROM 't'
                OR jsonb_typeof(t->'posting_registers')<>'array'))
    THEN RAISE EXCEPTION 'Invalid document posting declaration'; END IF;
    DELETE FROM a_accounting_document_binding b WHERE NOT (in_documents ? b.type_id);
    FOR doc IN
        WITH declarations AS (
            SELECT t->>'id' id,t->'posting_registers' declared FROM jsonb_array_elements(in_types) t
            WHERE t->>'typ'='md_document' AND t->>'t_typ'='t'
        ), eligible AS (
            SELECT m.id AS document_id, r.id, r.typ, r.sites <@ m.sites AS compatible
            FROM a_type_map r
            JOIN a_type_field_map f ON f.owner_id=r.id AND f.field_id='-14' AND f.field_name='recorder$'
            JOIN a_type_map rt ON rt.id=f.field_type_id
            JOIN a_type_map m ON m.id=ANY(rt.reference_type_ids) AND m.t_typ='t' AND m.typ='md_document'
            WHERE r.typ IN ('md_accounting_register','md_info_register','md_accumulation_register','md_turnover_register')
                AND r.t_typ='t' AND r.id ~ '^1[0-9a-f]{4}$'
        )
        SELECT d.id, d.declared,
            EXISTS (SELECT FROM a_type_field_map p WHERE p.owner_id=d.id AND p.field_type_typ='md_boolean'
                AND (p.field_name='posted$' OR p.field_name='is_logged$' AND p.field_id='-10')) AS postable,
            array_agg(e.id ORDER BY e.id) FILTER (WHERE e.typ='md_accounting_register') AS legacy,
            array_agg(e.id) FILTER (WHERE e.compatible) AS allowed
        FROM declarations d LEFT JOIN eligible e ON e.document_id=d.id
        GROUP BY d.id,d.declared
    LOOP
        IF doc.declared IS NOT NULL THEN
            IF NOT doc.postable OR EXISTS (
                SELECT FROM jsonb_array_elements(doc.declared) member
                WHERE jsonb_typeof(member)<>'string' OR ((member#>>'{}')=ANY(doc.allowed)) IS NOT TRUE
            ) OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(doc.declared))<>jsonb_array_length(doc.declared)
            THEN RAISE EXCEPTION 'Invalid posting registers for document %',doc.id; END IF;
            expected:=doc.declared;
        ELSIF doc.postable AND doc.legacy IS NOT NULL THEN
            -- The old configuration order is authoritative. Only compare membership here.
            expected:=to_jsonb(doc.legacy);
        ELSE
            CONTINUE;
        END IF;
        rules:=in_documents->doc.id;
        IF jsonb_typeof(rules) IS DISTINCT FROM 'object'
           OR jsonb_typeof(rules->'registers') IS DISTINCT FROM 'array'
           OR jsonb_typeof(rules->'posting') IS DISTINCT FROM 'array'
           OR jsonb_typeof(rules->'undo_posting') IS DISTINCT FROM 'array'
           OR coalesce(rules->>'deletion','') NOT IN ('AutoDelete','AutoDeleteOff','AutoDeleteOnUnpost')
           OR coalesce(rules->>'writing','') NOT IN ('WriteModified','WriteSelected') THEN
            RAISE EXCEPTION 'Invalid posting policy for document %',doc.id;
        END IF;
        IF (CASE WHEN doc.declared IS NULL THEN
                (SELECT jsonb_agg(value ORDER BY value #>> '{}') FROM jsonb_array_elements(rules->'registers'))
            ELSE rules->'registers' END) IS DISTINCT FROM expected
           OR EXISTS (SELECT FROM jsonb_array_elements_text((rules->'posting')||(rules->'undo_posting')) h
                       WHERE h.value IS NULL OR h.value !~ '^event_[a-z][a-z0-9_$]*$') THEN
            RAISE EXCEPTION 'Invalid register list or posting handler for document %',doc.id;
        END IF;
        INSERT INTO a_accounting_document_binding AS b (type_id,rules) VALUES(doc.id,rules)
        ON CONFLICT (type_id) DO UPDATE SET rules=excluded.rules WHERE b.rules IS DISTINCT FROM excluded.rules;
        in_documents:=in_documents-doc.id;
    END LOOP;
    IF in_documents<>'{}' THEN RAISE EXCEPTION 'Unexpected posting document'; END IF;
END $publish$;
REVOKE ALL ON PROCEDURE a_publish_accounting_documents(jsonb,jsonb) FROM PUBLIC,r1_runtime;

-- Locate a particular set without binding handler code to an ordinal.
CREATE OR REPLACE FUNCTION a_document_set_index(write_ctx anyelement, target regclass)
RETURNS integer STABLE LANGUAGE plpgsql AS $index$
DECLARE pos integer;
BEGIN
    SELECT s.ordinality INTO pos FROM unnest(write_ctx.sets) WITH ORDINALITY s
        JOIN a_type_map t ON t.id=s.type_id AND t.t_typ='t' WHERE t.class_oid=target;
    IF pos IS NULL THEN RAISE EXCEPTION 'Register % does not belong to this document',target; END IF;
    RETURN pos;
END $index$;
REVOKE ALL ON FUNCTION a_document_set_index(anyelement,regclass) FROM PUBLIC,r1_runtime;

-- Prepare a typed array in a document handler. Modifying a set and
-- selecting it for writing are independent operations. The caller can
-- select an empty unmodified set or keep an edited set unselected.
CREATE OR REPLACE PROCEDURE a_document_set_records(
    INOUT write_ctx anyelement, IN data anycompatiblearray,
    IN in_write boolean DEFAULT false, IN in_modified boolean DEFAULT true
)
LANGUAGE plpgsql AS $prepare$
DECLARE
    register_id text;
    records jsonb;
    document record:=write_ctx;
    i integer;
BEGIN
    IF pg_typeof(write_ctx) NOT IN ('a_before_write_ctx'::regtype,'a_on_write_ctx'::regtype,'a_document_post_ctx'::regtype)
       OR write_ctx.sets IS NULL
       OR in_write IS NULL OR in_modified IS NULL THEN
        RAISE EXCEPTION 'Expected a document with posting registers and non-null flags';
    END IF;
    register_id:=a_recorder_array_type(data);
    IF NOT EXISTS (SELECT FROM a_accounting_document_binding b WHERE b.type_id=write_ctx.type_id
                   AND (b.rules->'registers') ? register_id) THEN
        RAISE EXCEPTION 'Register % does not belong to this document',register_id;
    END IF;
    records:=a_recorder_array_json(data,register_id,'replace',false,write_ctx.type_id);
    FOR i IN 1..cardinality(write_ctx.sets) LOOP
        IF (write_ctx.sets[i]).type_id=register_id THEN
            document.sets[i]:=ROW(register_id,records,in_write,in_modified,
                (write_ctx.sets[i]).write_state)::a_document_set;
            write_ctx:=document;
            RETURN;
        END IF;
    END LOOP;
    RAISE EXCEPTION 'Register % does not belong to this document',register_id;
END $prepare$;
REVOKE ALL ON PROCEDURE a_document_set_records(anyelement,anycompatiblearray,boolean,boolean) FROM PUBLIC,r1_runtime;

-- A collection write consumes the flag that selected the sets. A direct
-- record set write always replaces that register and keeps its selection.
CREATE OR REPLACE PROCEDURE a_flush_document_sets(
    IN ctx a_ctx, INOUT result a_result, INOUT write_ctx anyelement, IN target_id text, IN clear_sets boolean DEFAULT NULL
)
LANGUAGE plpgsql AS $write$
DECLARE
    register_id text;
    rules jsonb;
    item a_document_set; i integer:=0;
    document record:=write_ctx;
    saved jsonb;
    loading boolean:=false;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF pg_typeof(write_ctx) NOT IN ('a_before_write_ctx'::regtype,'a_on_write_ctx'::regtype,'a_document_post_ctx'::regtype)
       OR write_ctx.sets IS NULL THEN
        RAISE EXCEPTION 'Expected a document with posting registers';
    END IF;
    IF pg_typeof(write_ctx)<>'a_document_post_ctx'::regtype THEN loading:=write_ctx.load_mode; END IF;
    SELECT b.rules INTO STRICT rules FROM a_accounting_document_binding b WHERE b.type_id=write_ctx.type_id;
    IF target_id IS NOT NULL AND NOT ((rules->'registers') ? target_id) THEN
        RAISE EXCEPTION 'Register % does not belong to this document',target_id;
    END IF;
    IF array_lower(write_ctx.sets,1)<>1 OR array_ndims(write_ctx.sets)>1 OR
       cardinality(write_ctx.sets) IS DISTINCT FROM jsonb_array_length(rules->'registers') THEN
        RAISE EXCEPTION 'Invalid posting register count';
    END IF;
    FOR register_id IN SELECT value FROM jsonb_array_elements_text(rules->'registers') LOOP
        i:=i+1;
        item:=write_ctx.sets[i];
        IF item.type_id IS DISTINCT FROM register_id OR item.selected IS NULL OR item.modified IS NULL
           OR jsonb_typeof(item.write_state) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Invalid register in posting collection';
        END IF;
        -- Undo always discards the staged rows. Only the deletion policy
        -- determines whether to replace stored rows with an empty set.
        IF clear_sets IS NOT NULL THEN
            item.records:='[]';
            item.modified:=false;
            IF NOT clear_sets THEN document.sets[i]:=item; CONTINUE; END IF;
        END IF;
        IF (CASE WHEN clear_sets IS TRUE THEN true
                 WHEN target_id IS NOT NULL THEN register_id=target_id
                 WHEN rules->>'writing'='WriteSelected' THEN item.selected ELSE item.modified END) THEN
            CALL a_write_register_set_with_state(ctx,result,register_id,'replace',write_ctx.ref,item.records,
                saved,write_ctx.params,loading,item.write_state);
            IF result.failed THEN RETURN; END IF;
            item.records:=saved;
            item.modified:=false;
            IF clear_sets IS NULL AND target_id IS NULL AND rules->>'writing'='WriteSelected' THEN item.selected:=false; END IF;
            document.sets[i]:=item;
        END IF;
    END LOOP;
    write_ctx:=document;
END $write$;
REVOKE ALL ON PROCEDURE a_flush_document_sets(a_ctx,a_result,anyelement,text,boolean) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_write_document_set(
    IN ctx a_ctx, INOUT result a_result, INOUT write_ctx anyelement, IN target regclass
)
LANGUAGE plpgsql AS $single$
DECLARE target_id text;
BEGIN
    IF result.failed THEN RETURN; END IF;
    SELECT id INTO target_id FROM a_type_map WHERE class_oid=target AND t_typ='t'
        AND typ IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register');
    IF target_id IS NULL THEN RAISE EXCEPTION 'Expected a published recorder-owned register'; END IF;
    CALL a_flush_document_sets(ctx,result,write_ctx,target_id);
END $single$;
REVOKE ALL ON PROCEDURE a_write_document_set(a_ctx,a_result,anyelement,regclass) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE PROCEDURE a_write_document_sets(
    IN ctx a_ctx, INOUT result a_result, INOUT write_ctx anyelement
)
LANGUAGE plpgsql AS $collection$
BEGIN
    CALL a_flush_document_sets(ctx,result,write_ctx,NULL);
END $collection$;
REVOKE ALL ON PROCEDURE a_write_document_sets(a_ctx,a_result,anyelement) FROM PUBLIC,r1_runtime;

-- Called inside the document writer's subtransaction. UndoPosting runs
-- before persisting the new posted flag. Posting follows the document's
-- OnWrite, including for an explicit repost with no change of that flag.
CREATE OR REPLACE PROCEDURE a_document_accounting_event(
    IN ctx a_ctx, INOUT result a_result, IN action text, IN rules jsonb, IN doc_type text,
    IN doc_ref uuid, IN was_persisted boolean, INOUT write_state jsonb, IN object_row record, IN params jsonb,
    INOUT sets a_document_set[]
)
LANGUAGE plpgsql AS $event$
DECLARE
    posting boolean:=action='post';
    phase text:=CASE WHEN posting THEN 'posting' ELSE 'undo_posting' END;
    clear_sets boolean:=((NOT posting OR was_persisted) AND rules->>'deletion'='AutoDelete')
        OR (NOT posting AND rules->>'deletion'='AutoDeleteOnUnpost');
    write_ctx a_document_post_ctx:=(action,doc_type,doc_ref,write_state,sets,params);
    trigger_name text;
    handler a_document_post_outcome;
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF action IS NULL OR action NOT IN ('post','undo') OR rules IS NULL OR was_persisted IS NULL THEN
        RAISE EXCEPTION 'Invalid posting operation';
    END IF;
    -- AutoDelete applies to an existing draft as well as a posted document.
    IF posting AND clear_sets THEN
        CALL a_flush_document_sets(ctx,result,write_ctx,NULL,true);
        IF result.failed THEN RETURN; END IF;
    END IF;
    FOR trigger_name IN SELECT value FROM jsonb_array_elements_text(rules->phase) LOOP
        EXECUTE format('SELECT * FROM %I.%I($1,$2,$3,$4,$5)',current_schema(),'a_'||phase||'_trigger_dispatch')
            INTO STRICT handler USING trigger_name,ctx,result,write_ctx,object_row;
        result:=handler.result;
        IF result.failed THEN RETURN; END IF;
        write_ctx.write_state:=handler.write_state;
        write_ctx.sets:=handler.sets;
    END LOOP;
    IF posting THEN
        CALL a_write_document_sets(ctx,result,write_ctx);
    ELSE
        -- Undo is an explicit operation even for a draft. With no
        -- persisted recorder the automatic replacement has no filter.
        IF clear_sets AND NOT was_persisted AND cardinality(write_ctx.sets)>0 THEN
            CALL a_log_error(result.msg,result.failed,'Cannot clear register sets with no stored recorder.');
            RETURN;
        END IF;
        CALL a_flush_document_sets(ctx,result,write_ctx,NULL,clear_sets);
    END IF;
    write_state:=write_ctx.write_state;
    sets:=write_ctx.sets;
END $event$;
REVOKE ALL ON PROCEDURE a_document_accounting_event(a_ctx,a_result,text,jsonb,text,uuid,boolean,jsonb,record,jsonb,a_document_set[]) FROM PUBLIC,r1_runtime;
