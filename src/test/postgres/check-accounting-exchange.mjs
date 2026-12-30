import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {snapshotSql, snapshot, setPeriod, verifyPair, verifyLedger} from "./accounting-exchange-state.mjs"
import {checkAccountingMissingRecorder, checkAccountingParents} from "./accounting-record-events.mjs"
import {readFileSync, rmSync} from "node:fs"
import {accountingPublication, buildSyntheticModel, installAccountingRuntime} from "./accounting-model.mjs"
import {accountingSession, accountingSql, accountingStand, createAccountingSchema, dropAccountingSchema} from "./accounting-stand.mjs"
import {metadataChanges} from "./accounting-exchange-changes.mjs"
import {checkLocalLinks, itemDocument, linkTypes, linkHandlers, linkBuilder} from "./document-links.mjs"
import {mixedDocument, mixedTypes, mixedHandlers, checkMixed} from "./document-posting.mjs"
import {unionRegisterDimensions, checkUnionTotals} from "./register-union-totals.mjs"
import {checkWriteModes} from "./document-write-modes.mjs"
import {postedCases, postedDocument, postingTriggers} from "./accounting-exchange-conflicts.mjs"

// Each run publishes three isolated schemas.
// Select one trace so long-running cases can be replayed separately.
const commands = process.argv.slice(2).filter(arg=>arg!=="--trace")
const scenario = commands[0] ?? "--delivery"
assert(commands.length<=1 && ["--delivery","--conflicts","--cascade","--changes","--writes","--links","--posting","--posting-unions","--posting-wide","--bench-sets"].includes(scenario),
    "Usage: check-accounting-exchange.mjs [--delivery|--conflicts|--cascade|--changes|--writes|--links|--posting|--posting-unions|--posting-wide|--bench-sets] [--trace]")
const posted = scenario!=="--delivery"
const pilot = scenario==="--bench-sets" || scenario==="--posting" || scenario==="--posting-unions" || scenario==="--posting-wide"
const withLinks = pilot || scenario==="--links"
const extra = scenario==="--posting-wide" ? Array.from({length:51},(_,i)=>"t_aux_"+i) : []
const plans = {
    t_nodes: ["t_sc_types", "t_dept", "t_coa", "t_doc", "t_reg", "t_simple"],
    t_accounts: ["t_coa"],
    t_partial: ["t_doc", "t_reg"],
    t_records: ["t_reg"],
    t_subset: ["t_sc_types", "t_dept", "t_coa", "t_reg"],
}

function exchangeTriggers() {
    const objects = ["t_coa", "t_dept", "t_sc_types", "t_doc", ...Object.keys(plans)]
    const records = ["t_reg", "t_simple", ...pilot ? ["t_accum","t_sales","t_facts",...extra] : []]
    const entries = []
    const add = (name, kind, sources, handler) => {
        entries.push(`${name}$: {ref$: ${entries.length+5}, code$: ${entries.length+320},
            trigger_type$: sys_trigger_type.${kind}$, event_source$: [${sources.join(", ")}],
            sites$: [], handler$: ${JSON.stringify(handler)}}`)
    }
    // Both accounting registers, the chart and the recorder already have read policies.
    for (const table of ["t_dept", "t_sc_types", ...Object.keys(plans), ...withLinks ? ["t_links"] : [], ...pilot ? ["t_accum","t_sales","t_facts",...extra] : []]) {
        const policy = "a_rls_"+(entries.length+320)
        add(table+"$select", "rls_select_permissive", [table], `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS ${policy} ON ${table};
CREATE POLICY ${policy}
ON ${table}
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING ((SELECT a_current_user_ref()) IS NOT NULL);
`)
    }
    for (const kind of ["before_write","on_write","before_delete","on_delete"]) {
        for (const sources of kind.endsWith("delete") ? [objects] : [objects,records]) {
            const name = (sources===records ? "records_" : "object_")+kind
            const context = kind.endsWith("delete") ? "a_delete_ctx" :
                "a_"+(sources===records ? "register_" : "")+kind+"_ctx"
            add(name, kind, sources, `--<<MD
-- Trigger type: ${kind}
DROP PROCEDURE IF EXISTS event_${name} CASCADE;
CREATE PROCEDURE event_${name}(
    IN ctx a_ctx,
    INOUT result a_result,
    ${context === "a_delete_ctx" ? "IN" : "INOUT"} write_ctx ${context}${context==="a_before_write_ctx" ? ",\n    INOUT object_row anyelement" :
        context==="a_on_write_ctx" || context==="a_document_post_ctx" ? ",\n    IN object_row anyelement" :
        context==="a_register_before_write_ctx" ? ",\n    IN old_rows anyarray,\n    INOUT new_rows anyarray" :
        context==="a_register_on_write_ctx" ? ",\n    IN old_rows anyarray,\n    IN stored_rows anyarray,\n    INOUT memory_rows anyarray" : ""}
) AS
--MD>>
$body$
BEGIN
    IF NOT a_reference_admin(ctx) THEN RAISE EXCEPTION 'Accounting fixture permission denied'; END IF;
    INSERT INTO ax_exchange_events(event, detail) VALUES ('${name}',to_jsonb(write_ctx));
    IF current_setting('r1.test_reject',true)='${name}' THEN
        RAISE EXCEPTION 'Accounting fixture rejected ${name}';
    END IF;
END;
$body$ LANGUAGE plpgsql;
`)
        }
    }
    if (pilot) mixedHandlers(add,extra)
    else if (posted) postingTriggers(add)
    if (scenario==="--links") linkHandlers(add)
    return `const base = trigger.spec_$.values$;
trigger.spec_$.values$ = () => ({...base(), ${entries.join(",\n")}});`
}

const extension = {
    children: [...Object.keys(plans), ...withLinks ? ["t_line","t_links"] : [], ...pilot ? ["t_sales","t_facts",...extra] : [],
        ...scenario==="--posting-unions" ? ["t_party"] : []],
    revise: scenario==="--posting-unions" ? source=>unionRegisterDimensions(mixedDocument(source,extra))
        : pilot ? source=>mixedDocument(source,extra) : scenario==="--links" ? itemDocument : posted ? postedDocument : undefined,
    declarations: `
import {md_exchange_plan, sys_exchange_number, sys_auto_change_record} from "src/platform/metadata/metadata";
${Object.entries(plans).map(([plan, targets], index) => `
export class ${plan} extends md_exchange_plan {
    declare code$: string;
    declare description$: string;
    declare is_deleted$: boolean;
    declare sent_no$: number;
    declare received_no$: number;
    declare exchange_date$: Date;
    static exchange_plan_binding_$() {
        return {content$: [
            ${targets.map(t => `{type$: ${t}, auto_record$: sys_auto_change_record.allow$}`).join(",\n            ")}
        ]};
    }
    static spec_$: any = {
        staticFieldValues$: () => ({code$: ${301+index}, description$: "${plan}", sites$: [app_site.admin$, app_site.site1$]}),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: sys_string100},
            description$: {role: attr_standard, type: sys_string100},
            is_deleted$: {role: attr_standard, type: sys_bool},
            sent_no$: {role: attr_standard, type: sys_exchange_number},
            received_no$: {role: attr_standard, type: sys_exchange_number},
            exchange_date$: {role: attr_standard, type: sys_timestamp},
        }),
    };
}`).join("\n")}
${withLinks ? linkTypes() : ""}
${pilot ? mixedTypes(extra) : ""}
${exchangeTriggers()}
`,
}

// Each peer compiles its own full source. Give even the two charts and
// their predefined accounts independent identities before initialization.
function localCodes(model, offset) {
    if (!offset) return
    const names = ["t_code8", "t_code18", "t_order10", "t_str50", "t_amt", "t_qty", "t_dept", "t_sc_val",
        "t_sc_types", "t_coa$ext_dimension_types", "t_coa", "t_coa2", "t_doc", "t_reg", "t_simple", ...extension.children]
    for (const name of names) {
        const spec = model[name].spec_$
        const values = spec.staticFieldValues$
        spec.staticFieldValues$ = () => {
            const v = values()
            return {...v, code$: v.code$ + offset}
        }
        if (spec.values$) {
            const rows = spec.values$
            spec.values$ = () => Object.fromEntries(Object.entries(rows()).reverse().map(
                ([field, row]) => [field, {...row, ref$: row.ref$ + offset}]))
        }
        if (spec.instanceFields$) {
            const fields = spec.instanceFields$
            spec.instanceFields$ = () => Object.fromEntries(Object.entries(fields()).reverse().map(([field, col]) =>
                [field, col.code$ > 0 ? {...col, code$: col.code$ + offset} : col]))
        }
    }
}

function verifyContent(peer) {
    const content = JSON.parse(peer.sql(`SELECT jsonb_agg(jsonb_build_array(plan_table_name,target_table_name,
        dependency_order,key_kind,key_columns#>>'{0,id}',key_columns#>>'{0,name}',chngr_table_name)
        ORDER BY plan_table_name,content_position)
        FROM a_exchange_plan_content JOIN a_exchange_plan_binding USING(plan_type_id)
        WHERE jsonb_array_length(key_columns)=1 AND auto_record='allow'
        AND queue_oid=to_regclass(chngr_table_name)::oid;`))
    const orders = {t_sc_types: 20, t_dept: 30, t_coa: 35, t_doc: 40, t_reg: 90, t_simple: 90}
    assert.deepEqual(content, Object.keys(plans).sort().flatMap(plan => plans[plan].map(t =>
        [plan, t, orders[t], ...orders[t] === 90 ? ["recorder","-14","recorder$"] : ["ref","-1","ref$"], t+"$chngr"])))
}

async function publish(db, owners, label, offset) {
    const owner = createAccountingSchema(db, {bootstrap: true})
    owners.push(owner)
    const peer = {label, owner, sql: sql => accountingSql(db, owner, sql), connect: () => accountingSession(db,owner)}
    console.log(label, owner.name, owner.oid)
    const model = await buildSyntheticModel(owner.name, false, md => localCodes(md, offset), extension)
    try {
        installAccountingRuntime(peer.sql)
        peer.sql("CREATE TABLE ax_exchange_events(seq bigint GENERATED ALWAYS AS IDENTITY, event text NOT NULL, detail jsonb NOT NULL);")
        peer.sql(accountingPublication(owner.name, model.payload))
        if (withLinks) peer.sql(linkBuilder())
        verifyContent(peer)
        peer.payload = model.payload
        setPeriod(peer)
        peer.ids = JSON.parse(peer.sql("SELECT jsonb_object_agg(type_name,id) FROM a_type_map WHERE t_typ IN ('t','d');"))
        return peer
    } finally {
        rmSync(model.tmpDir, {recursive: true, force: true})
    }
}

const sqlHelpers = `
-- Use the isolated configuration's DBA context directly in PostgreSQL.
CREATE FUNCTION pg_temp.lab_ctx(login text DEFAULT '1@localhost') RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE c a_ctx;
BEGIN
    SELECT id,id,email,debug INTO STRICT c.real_user_ref,c.current_user_ref,c.email,c.is_debug
    FROM a_auth_user WHERE email=login AND dba;
    c.site:=a_runtime_site_ref(1::smallint);
    c.request_id:=gen_random_uuid();
    c.request_mode:='dba';
    CALL a_set_user_context(c);
    RETURN c;
END $$;
CREATE FUNCTION pg_temp.tid(n text) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT id FROM a_exchange_type WHERE name=n;
$$;
CREATE FUNCTION pg_temp.write_obj(n text, fields jsonb, loading boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; saved jsonb;
BEGIN
    CALL a_call_json_save_obj(ctx,res,pg_temp.tid(n),fields,saved,NULL,NULL,loading);
    IF res.failed OR saved->>'-1' IS NULL THEN RAISE EXCEPTION 'Object write refused: %',res.msg; END IF;
    RETURN (saved->>'-1')::uuid;
END $$;
CREATE FUNCTION pg_temp.delete_obj(n text, object_ref uuid, loading boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; removed boolean; audit jsonb; v bigint;
BEGIN
    EXECUTE format('SELECT version$ FROM %I.%I WHERE ref$=$1',current_schema(),n) INTO v USING object_ref;
    CALL a_delete_obj_tracked(ctx,res,pg_temp.tid(n),object_ref,v,loading,removed,audit);
    IF res.failed THEN RAISE EXCEPTION 'Object deletion refused: %',res.msg; END IF;
    RETURN removed;
END $$;
CREATE FUNCTION pg_temp.movements(n text, doc uuid, rows jsonb, op text DEFAULT 'replace', loading boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; saved jsonb;
BEGIN
    CALL a_call_json_register_set(ctx,res,pg_temp.tid(n),op,doc,rows,saved,NULL,loading);
    IF res.failed THEN RAISE EXCEPTION 'Recorder set refused: %',res.msg; END IF;
    RETURN saved;
END $$;
CREATE FUNCTION pg_temp.export_message(p text,node uuid,cycle uuid,request uuid,
    filter jsonb DEFAULT NULL,retry bigint DEFAULT 0,dictionary uuid DEFAULT NULL,login text DEFAULT '1@localhost')
RETURNS text LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(login); res a_result:=(false,'{}',false)::a_result; body text;
BEGIN
    CALL a_exchange_export_message(ctx,res,p,node,cycle,request,body,filter,retry,dictionary);
    IF res.failed THEN RAISE EXCEPTION 'Export refused: %',res.msg; END IF;
    RETURN body;
END $$;
CREATE FUNCTION pg_temp.import_message(p text,body text,numbers text DEFAULT NULL,remove_numbered boolean DEFAULT true,
    resolver regprocedure DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result; summary jsonb;
    state jsonb; sender uuid;
BEGIN
    CALL a_exchange_read_message(ctx,p,body,state,numbers,remove_numbered);
    sender:=(state->>'sender')::uuid;
    IF remove_numbered AND (state->>'ack')::bigint>0 THEN
        CALL a_exchange_delete_change_records(ctx,p,ARRAY[sender],NULL,NULL,(state->>'ack')::bigint);
    END IF;
    CALL a_exchange_apply_items(ctx,res,p,sender,body::jsonb->'items',summary,resolver);
    CALL a_exchange_end_read(p,sender,(state->>'number')::bigint);
    IF res.failed THEN
        RAISE EXCEPTION 'Import refused: %',res.msg;
    END IF;
    RETURN summary;
END $$;
`

const quote = value => value == null ? "NULL" : "'" + String(value).replaceAll("'", "''") + "'"
const json = value => quote(JSON.stringify(value))+"::jsonb"
const query = (peer, expression, settings="") => peer.sql(settings+sqlHelpers+"SELECT "+expression+";")
const remote = (plan, dest) => `a_exchange_node_by_code(${quote(plan)},${quote(dest.label)})`
const save = (peer, type, fields, load=false) => query(peer, `pg_temp.write_obj(${quote(type)},${json(fields)},${load})`)

function configure(peers, plan="t_nodes") {
    for (const peer of peers) {
        const others = peers.filter(p => p !== peer)
        const p = quote(plan)
        peer.sql(`BEGIN;
            CALL a_exchange_configure(${p},'accounting/1',${quote(peer.label)},${quote(others[0].label)},'greater');
            CALL a_exchange_compile_contract(${p});
            ${others.map(other => `CALL a_exchange_grant(${p},${quote(other.label)},'1@localhost',1,
                ARRAY['configure','close','export','import','ack','read','write','erase','absent','record','send_back','scope']);`).join("\n")}
            COMMIT;`)
        const self = peer.sql(`SELECT a_exchange_this_node(${p});`)
        assert.equal(save(peer,plan,{"-1": self,"-3": peer.label}), self)
        for (const other of others) save(peer,plan,{"-3": other.label})
    }
}

function activate(left, right, plan="t_nodes") {
    const operation = randomUUID(), id = randomUUID(), p = quote(plan)
    const setup = (peer, dest, action, reply) => query(peer, `a_exchange_setup(pg_temp.lab_ctx(),${p},
        ${remote(plan,dest)},'${id}','${operation}',${quote(action)},${quote(reply)}::jsonb)`)
    let a, b
    for (const action of ["offer","agree","commit","open"]) {
        ;[a,b] = [setup(left,right,action,b),setup(right,left,action,a)]
    }
    const direction = (from, to) => {
        const node = remote(plan,to)
        const status = () => JSON.parse(query(from, `a_exchange_node_status(${p},${node})`))
        const state = status()
        assert.equal(state.state,"active")
        assert.equal(state.channel,id)
        assert.equal(state.sent + state.received + state.ack,0)
        const issue = ({request=randomUUID(), filter=null, retry=0, department=null}={}) =>
            query(from, `pg_temp.export_message(${p},${node},'${id}',${quote(request)},
                ${filter ? json(filter) : "NULL"},${retry},${filter ? `(a_exchange_plan(${p})).dictionary` : "NULL"})`,
                department ? `SET "r1.test_dept"=${quote(department)};` : "")
        const deliver = (packet, mode=null, rejection=null) => JSON.parse(query(to,
            `pg_temp.import_message(${p},${quote(packet)},${quote(mode)})`,
            rejection ? `SET "r1.test_reject"=${quote(rejection)};` : ""))
        return {from, to, id, plan, node, issue, deliver, status}
    }
    return [direction(left,right),direction(right,left)]
}

// Write only primary objects and sets. No mutations of queues, caches or totals.
const seed = `
DO $seed$
DECLARE
    ctx a_ctx := pg_temp.lab_ctx();
    res a_result := (false,'{}',false)::a_result;
    dept uuid; duplicate uuid; blank uuid; no_kind uuid; k t_sc_types; c t_coa; p t_coa;
    sub t_coa$ext_dimension_types; doc t_doc; a80 uuid; a71 uuid; a72 uuid;
    nil t_sc_val := jsonb_populate_record(NULL::t_sc_val,'{}');
    m t_reg; s t_simple; mixed t_reg[]; simple t_simple[];
BEGIN
    SELECT ref$ INTO STRICT dept FROM t_dept WHERE code$='D';
    duplicate:=pg_temp.write_obj('t_dept','{"-2":"Same","-3":"D2"}');
    blank:=a_accounting_empty_uuid(pg_temp.tid('t_dept'));
    no_kind:=a_accounting_empty_uuid(pg_temp.tid('t_sc_types'));
    SELECT type$ INTO STRICT k.type$ FROM t_sc_types WHERE code$='001';
    k.code$:='DREF'; k.description$:='Departments'; k.version$:=0;
    CALL a_call_save_obj(ctx,res,k);
    IF res.failed THEN RAISE EXCEPTION 'Kind: %',res.msg; END IF;
    SELECT ref$ INTO STRICT p.parent$ FROM t_coa WHERE code$='41';
    p.is_deleted$:=false; p.version$:=0; p.account_type$:=0; p.off_balance$:=false;
    p.flag_qty$:=true; p.description$:='Parent'; p.code$:='41.08'; p.order$:='41.08';
    p.ext_dimension_types$:='{}';
    CALL a_call_save_obj(ctx,res,p);
    IF res.failed THEN RAISE EXCEPTION 'Parent: %',res.msg; END IF;
    c:=p; c.ref$:=NULL; c.version$:=0; c.parent$:=p.ref$;
    c.code$:='41.08.1'; c.order$:='41.08.1'; c.description$:='Child';
    sub.ext_dimension_type$:=k.ref$; sub.turnovers_only$:=false; sub.predefined$:=false;
    sub.sum_flag$:=true; sub.qty_flag$:=true;
    c.ext_dimension_types$:=ARRAY[sub];
    SELECT ref$ INTO STRICT sub.ext_dimension_type$ FROM t_sc_types WHERE code$='002';
    sub.turnovers_only$:=true; sub.sum_flag$:=false;
    c.ext_dimension_types$:=array_append(c.ext_dimension_types$,sub);
    CALL a_call_save_obj(ctx,res,c);
    IF res.failed THEN RAISE EXCEPTION 'Child: %',res.msg; END IF;
    ${posted ? "doc.posted$:=false;" : ""}
    ${pilot ? "doc.amount$:=0; doc.alternate$:=false; doc.note$:='';" : ""}
    ${withLinks ? "doc.item$:=blank; doc.lines$:='{}';" : ""}
    doc.code$:='DOC-1'; doc.date$:=timestamp '2025-02-28 01:02:03'; doc.is_deleted$:=false; doc.version$:=0;
    CALL a_call_save_obj(ctx,res,doc);
    IF res.failed THEN RAISE EXCEPTION 'Document: %',res.msg; END IF;
    SELECT ref$ INTO STRICT a80 FROM t_coa WHERE code$='80';
    SELECT ref$ INTO STRICT a71 FROM t_coa WHERE code$='71';
    SELECT ref$ INTO STRICT a72 FROM t_coa WHERE code$='72';
    m.recorder$:=doc.ref$; m.period$:=doc.date$; m.period_adjustment$:=1; m.rn$:=1; m.active$:=true;
    m.account_dr$:=c.ref$; m.account_cr$:=a80; m.dept_bal$:=dept;
    m.flag_dept_dr$:=duplicate; m.flag_dept_cr$:=blank; m.tag_dr$:='Dr'; m.tag_cr$:='Cr';
    m.amount$:=11.27; m.qty_dr$:=3.168; m.qty_cr$:=0;
    m.ext_kind_dr1$:=k.ref$; m.ext_val_dr1$:=jsonb_populate_record(NULL::t_sc_val,jsonb_build_object('r',duplicate));
    m.ext_kind_dr2$:=sub.ext_dimension_type$; m.ext_val_dr2$:=jsonb_populate_record(NULL::t_sc_val,'{"s":""}');
    m.ext_kind_cr1$:=no_kind; m.ext_kind_cr2$:=no_kind; m.ext_val_cr1$:=nil; m.ext_val_cr2$:=nil;
    mixed:=ARRAY[m];
    m.rn$:=2; m.period_adjustment$:=2; m.dept_bal$:=duplicate;
    m.ext_val_dr1$:=jsonb_populate_record(NULL::t_sc_val,jsonb_build_object('r',blank));
    m.ext_val_dr2$:=jsonb_populate_record(NULL::t_sc_val,'{"s":"note"}');
    m.amount$:=12.01; mixed:=array_append(mixed,m);
    m.rn$:=3; m.period_adjustment$:=3; m.account_dr$:=a71; m.account_cr$:=a72;
    SELECT ref$ INTO STRICT m.ext_kind_dr1$ FROM t_sc_types WHERE code$='003';
    SELECT ref$ INTO STRICT m.ext_kind_dr2$ FROM t_sc_types WHERE code$='004';
    SELECT ref$ INTO STRICT m.ext_kind_cr1$ FROM t_sc_types WHERE code$='005';
    m.ext_val_dr1$:=jsonb_populate_record(NULL::t_sc_val,'{"n":0}');
    m.ext_val_dr2$:=jsonb_populate_record(NULL::t_sc_val,'{"b":false}');
    m.ext_val_cr1$:=jsonb_populate_record(NULL::t_sc_val,'{"t":"2025-02-28T12:31:02"}');
    m.amount$:=18.33; m.qty_cr$:=0.002; mixed:=array_append(mixed,m);
    CALL a_call_save_register_set(ctx,res,doc.ref$,mixed,'replace');
    IF res.failed THEN RAISE EXCEPTION 'Main: %',res.msg; END IF;
    s.recorder$:=doc.ref$; s.period$:=doc.date$; s.rn$:=1; s.active$:=true;
    s.record_type$:=0; s.account$:=c.ref$; s.flag_tag$:=''; s.qty_s$:=0; s.amount_s$:=24;
    s.ext_kind1$:=k.ref$; s.ext_val1$:=(mixed[1]).ext_val_dr1$;
    s.ext_kind2$:=sub.ext_dimension_type$; s.ext_val2$:=(mixed[1]).ext_val_dr2$;
    simple:=ARRAY[s];
    s.rn$:=2; s.record_type$:=1;
    SELECT ref$ INTO STRICT s.account$ FROM t_coa WHERE code$='41';
    s.ext_kind1$:=no_kind; s.ext_kind2$:=no_kind; s.ext_val1$:=nil; s.ext_val2$:=nil;
    simple:=array_append(simple,s);
    CALL a_call_save_register_set(ctx,res,doc.ref$,simple,'replace');
    IF res.failed THEN RAISE EXCEPTION 'Simple: %',res.msg; END IF;
END $seed$;
`

// Publish a new model with identical field names and SQL types. A change
// in period qualification still changes the meaning of a received posting.
async function variant(peer, from, to) {
    const model = await buildSyntheticModel(peer.owner.name, false, undefined, {
        ...extension,
        revise(source) {
            assert(source.includes(from))
            return source.replaceAll(from,to)
        },
    })
    try {
        return accountingPublication(peer.owner.name,model.payload)
    } finally {
        rmSync(model.tmpDir,{recursive:true,force:true})
    }
}

async function checkContracts(a, ab, pendingMessage) {
    const invalid = await variant(a,"period_adjustment_length$: 2","period_adjustment_length$: 3")
    unchanged(a,"period-contract",()=>a.sql("BEGIN;\n"+invalid+"\nROLLBACK;"),/exchange_contract_changed/)
    const reject = (signature,publication) =>
        unchanged(a,signature,()=>a.sql("BEGIN;\n"+publication+"\nROLLBACK;"),/exchange_contract_changed/)
    reject("assignment-flag",await variant(a,
        "ext_dimension_accounting_flag$: t_coa$ext_dimension_types.fields_$!.sum_flag$",
        "ext_dimension_accounting_flag$: t_coa$ext_dimension_types.fields_$!.qty_flag$"))
    reject("empty-dimension",await variant(a,"deny_incomplete_values$: true","deny_incomplete_values$: false"))
    reject("code-mask",await variant(a,'code_mask$: "@@.@@"','code_mask$: "##.##"'))
    const renamed = await variant(a,"tag_dr$","caption_dr$")
    reject("unmapped-field",renamed)
    const republish = (source,names) => a.sql(`BEGIN;
        CALL a_exchange_configure('t_nodes','accounting/1','A','B','greater',${json(names)});
        ${source}
        COMMIT;`)
    const before = snapshot(a,"rename-before")
    const dictionary = () => a.sql("SELECT (a_exchange_plan('t_nodes')).dictionary;")
    const earlier = dictionary()
    republish(renamed,{fields:{t_reg:{caption_dr$:"tag_dr$"}}})
    assert.notEqual(dictionary(),earlier)
    assert.equal(a.sql("SELECT count(*) FROM t_reg WHERE caption_dr$='Dr';"),"3")
    assert.equal(ab.issue({retry:2,request:null}),pendingMessage)
    const projected = a.sql(sqlHelpers+`BEGIN;
        SELECT pg_temp.export_message('t_nodes',${ab.node},'${ab.id}','${randomUUID()}');
        ROLLBACK;`)
    assert.deepEqual(items(projected),items(pendingMessage))
    republish(accountingPublication(a.owner.name,a.payload),{})
    const after = snapshot(a,"rename-restored")
    for (const table of [...plans.t_nodes,...plans.t_nodes.map(t=>t+"$chngr"),"a_exchange_packet","a_exchange_channel"])
        assert.deepEqual(after[table],before[table],table+" on publication")
    verifyLedger(a,after)
    console.log("Verified incompatible accounting contracts, stable alias across two publications and byte-for-byte archive retry")
    assert.equal(ab.issue({retry:2,request:null}),pendingMessage)
}

async function initialPeers(a,b,c) {
    configure([a,b,c])
    const [ab,ba] = activate(a,b)
    const [ac,ca] = activate(a,c)
    const [bc,cb] = activate(b,c)
    const dept = save(a,"t_dept",{"-3":"D", "-2":"Same"})
    const packet = ab.issue()
    assert.equal(JSON.parse(packet).items.length,1)
    const applied = ab.deliver(packet)
    assert.equal(applied.applied,1)
    assert.equal(b.sql("SELECT code$ FROM t_dept;"),"D")
    const ack = ba.issue()
    assert.equal(JSON.parse(ack).items.length,0)
    assert.equal(ba.deliver(ack).ack,1)
    a.sql(sqlHelpers+seed)
    const data = ab.issue()
    const items = JSON.parse(data).items
    console.log("Primary transfer",items.map(t=>[t.type,t.kind,t.rows?.length]))
    assert.equal(items.length,7)
    await checkContracts(a,ab,data)
    const bad = JSON.parse(data)
    const r = bad.items.find(x => x.type==="t_reg").rows[0]
    assert.equal(r.ext_kind_cr1$, null)
    assert.equal(r.ext_val_cr1$, null)
    r.ext_val_cr1$ = r.ext_val_dr1$
    const before = snapshot(b,"before")
    assert.throws(() => ab.deliver(JSON.stringify(bad)), /exchange_unbound_accounting_value/)
    assert.deepEqual(snapshot(b,"unbound"),before)
    const result = ab.deliver(data)
    assert.equal(result.applied,7)
    const [,received] = verifyPair(a,b,"primary")
    verifyLedger(c,snapshot(c,"primary"))
    assert.equal(received.t_reg$ed.length,7)
    assert.equal(received.t_simple$ed.length,2)
    assert.equal(received.t_reg$ct.length,3)
    assert.equal(received.t_reg$chngr.length,1)
    assert.equal(received.t_simple$chngr.length,1)
    assert.equal(received.t_nodes.find(x=>x.ref$===received.t_reg$chngr[0].node_ref$).code$,"C")
    console.log("Accepted",result)
    return {ab,ba,ac,ca,bc,cb,data}
}

function unchanged(peer, step, run, expected) {
    const before = snapshot(peer,step+"-before")
    if (expected) assert.throws(run,expected)
    else run()
    const after = snapshot(peer,step+"-after")
    assert.deepEqual(after,before,step)
}

function pending(state, label, table, plan="t_nodes") {
    const ref = state[plan].find(node=>node.code$===label).ref$
    return state[table+"$chngr"].filter(row=>row.node_ref$===ref)
}

function changeMain(peer, verb, updates, loading=false, extra=null) {
    assert(["replace","append","clear"].includes(verb))
    peer.sql(sqlHelpers+`
        DO $change$
        DECLARE
            ctx a_ctx := pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
            doc uuid; lines t_reg[]:='{}'; r t_reg;
        BEGIN
            SELECT ref$ INTO STRICT doc FROM t_doc WHERE code$='DOC-1';
            FOR r IN SELECT * FROM t_reg WHERE recorder$=doc ORDER BY rn$ LOOP
                ${updates}
                lines:=array_append(lines,r);
                ${verb==="append" ? "EXIT;" : ""}
            END LOOP;
            ${verb==="clear" ? "lines:='{}';" : "IF cardinality(lines)=0 THEN RAISE EXCEPTION 'Missing lines'; END IF;"}
            CALL a_call_save_register_set(ctx,res,doc,lines,'${verb==="append" ? "append" : "replace"}',
                ${extra ? json({accounting_dimensions:extra}) : "NULL"},${loading});
            IF res.failed THEN RAISE EXCEPTION 'Updating main: %',res.msg; END IF;
        END $change$;`)
}

const items = body => JSON.parse(body).items
function confirm(direction,count) {
    const receipt = direction.issue()
    assert.equal(items(receipt).length,0)
    const response = direction.deliver(receipt)
    assert.equal(response.removed,count)
    assert.equal(response.applied,0)
    return response
}

function retries({ab,ba,ac,ca,data}) {
    const a = ab.from, b = ba.from, c = ac.to
    unchanged(b,"duplicate",()=>ab.deliver(data),/exchange_old_number/)
    unchanged(a,"lost-packet",()=>assert.equal(ab.issue({retry:2,request:null}),data))
    const delayed = ba.issue()
    assert.deepEqual(items(delayed),[])
    const resent = ab.issue()
    assert.deepEqual(items(resent),items(data))
    const before = snapshot(b,"new-envelope")
    assert.equal(ab.deliver(resent).applied,7)
    const [,after] = verifyPair(a,b,"applied-again")
    assert.equal(after.ax_exchange_events.length,before.ax_exchange_events.length+14)
    const original = pending(snapshot(a,"queued"),"B","t_reg")[0]
    changeMain(a,"append","r.amount$:=13; r.period_adjustment$:=4;")
    const updated = snapshot(a,"append")
    verifyLedger(a,updated)
    const change = pending(updated,"B","t_reg")
    assert.equal(change.length,1)
    assert.notEqual(change[0].change_id$,original.change_id$)
    assert.equal(change[0].message_no$,null)
    assert.equal(ba.deliver(delayed).removed,6)
    const late = snapshot(a,"late-ack")
    assert.deepEqual(pending(late,"B","t_reg"),change)
    assert.deepEqual(pending(late,"C","t_reg"),pending(updated,"C","t_reg"))
    const first = late.t_dept.find(row=>row.code$==="D")
    unchanged(a,"hidden-line",()=>ab.issue({department:first.ref$}),/exchange_access_denied/)
    const doc = late.t_doc[0].ref$
    const request = randomUUID()
    const active = ab.issue({request,filter:[{type:"t_reg",keys:[{recorder_type:"t_doc",recorder:doc}]}]})
    assert.deepEqual(items(active).map(t=>[t.type,t.rows.length]),[["t_reg",4]])
    assert.deepEqual(items(active)[0].rows.map(r=>r.rn$),[1,2,3,4])
    unchanged(b,"after-write",()=>ab.deliver(active,null,"records_on_write"),
        /exchange_write_refused/)
    assert.equal(ab.deliver(active).applied,1)
    verifyPair(a,b,"append-delivered")
    confirm(ba,1)
    changeMain(b,"replace","r.active$:=false;")
    const reversed = ba.issue()
    assert.deepEqual(items(reversed).map(t=>[t.type,t.rows.length]),[["t_reg",4]])
    assert.equal(ba.deliver(reversed).applied,1)
    verifyPair(a,b,"inactive")
    confirm(ab,1)
    changeMain(a,"replace","r.active$:=true; r.period$:=timestamp '2025-03-01 01:02:03';")
    assert.equal(ab.deliver(ab.issue()).applied,1)
    verifyPair(a,b,"period")
    confirm(ba,1)
    const next = ac.issue()
    assert.equal(items(next).length,8)
    assert.equal(ac.deliver(next).applied,8)
    verifyPair(a,c,"third")
    confirm(ca,8)
    console.log("Verified lost packet, duplicate, new envelope, delayed ACK, hidden rows, rollback, both directions and third node")
}

function loadedDimensions({ab,ba}) {
    const a = ab.from, b = ab.to
    const state = snapshot(a,"before-extra")
    const number = state.t_sc_types.find(k=>k.code$==="003").ref$
    const entries = [{line:1,side:0,kind:number,value:[2,5.01]}]
    changeMain(a,"replace",`
        IF r.rn$=1 THEN
            -- Preserve a number, a reference and Undefined outside the
            -- receiving chart. Omitted positions stay absent on the credit.
            r.qty_cr$:=7.125; r.flag_dept_cr$:=r.dept_bal$;
            r.ext_kind_cr1$:=r.ext_kind_dr1$; r.ext_val_cr1$:=r.ext_val_dr1$;
            r.ext_kind_cr2$:=r.ext_kind_dr2$; r.ext_val_cr2$:=NULL;
            r.ext_val_dr2$:=NULL;
        END IF;`,true,entries)
    const data = ab.issue()
    const [item] = items(data)
    assert.equal(item.type,"t_reg")
    const first = item.rows[0]
    const keys = first["@dimensions"]
    assert.equal(keys.length,3)
    assert.equal(first.qty_cr$,7.125)
    assert.equal(first.ext_kind_cr1$,null)
    const changed = JSON.parse(data)
    const parts = changed.items[0].rows[0]["@dimensions"]
    const part = parts.find(e=>e.value===null)
    part.value = parts.find(e=>e.side===0).value
    unchanged(b,"bad-key-type",()=>ab.deliver(JSON.stringify(changed)),/exchange_write_refused|incompatible value/)
    assert.equal(ab.deliver(data).applied,1)
    const [,received] = verifyPair(a,b,"extra-keys")
    assert.equal(received.t_reg$ed.length,state.t_reg$ed.length+3)
    assert.equal(received.t_reg.find(r=>r.rn$===1)["@dimensions"].length,3)
    confirm(ba,1)
    changeMain(b,"replace",`
        IF r.rn$=1 THEN
            r.qty_cr$:=0; r.flag_dept_cr$:=NULL;
            r.ext_val_dr2$:=jsonb_populate_record(NULL::t_sc_val,'{"s":""}');
        END IF;`)
    const back = ba.issue()
    assert(!items(back)[0].rows.some(row=>"@dimensions" in row))
    assert.equal(ba.deliver(back).applied,1)
    const [restored] = verifyPair(a,b,"extra-removed")
    assert.deepEqual(restored.t_reg$ed,state.t_reg$ed)
    confirm(ab,1)
    console.log("Verified unassigned keys and disabled resources on load, type rejection and replacement")
}

function absentRecorder({ab,ba}) {
    const a = ab.from, b = ba.from
    configure([a,b],"t_records")
    const [send, ack] = activate(a,b,"t_records")
    checkAccountingMissingRecorder(a.sql, () => {
        const data = send.issue()
        const groups = items(data)
        assert.equal(groups.length,4)
        assert.equal(new Set(groups.map(x=>x.recorder)).size,4)
        for (const group of groups) {
            assert.equal(group.type,"t_reg")
            assert.equal(group.recorder_type,"t_doc")
            assert.equal(group.rows.length,1)
        }
        assert.equal(send.deliver(data).applied,4)
        const [,received] = verifyPair(a,b,"absent-recorder")
        const doc = received.t_doc[0].ref$
        assert.equal(received.t_doc.length,1)
        assert.deepEqual(received.t_reg.filter(row=>row.recorder$!==doc).map(row=>row.amount$).sort(),[91,92,93,94])
        assert.equal(b.sql("SELECT count(*) FROM t_reg m WHERE NOT EXISTS(SELECT FROM t_doc d WHERE d.ref$=m.recorder$);"),"4")
        confirm(ack,4)
    })
    const clear = send.issue()
    assert.deepEqual(items(clear).map(x=>x.rows.length),[0,0,0,0])
    assert.equal(send.deliver(clear).applied,4)
    confirm(ack,4)
    verifyPair(a,b,"absent-empty")
    // The independent, complete plan still has its own registrations.
    const full = ab.issue()
    assert.deepEqual(items(full).map(x=>x.rows.length),[0,0,0,0])
    assert.equal(ab.deliver(full).applied,4)
    confirm(ba,4)
    console.log("Verified four absent recorders with a complete and a recorder-only plan")
}

function registration(direction,table,key,remove) {
    const {plan,node,from} = direction
    const args = `pg_temp.lab_ctx(),${quote(plan)},ARRAY[${node}],'${table}',${json(key)}`
    const operation = remove ? "delete_change_records" : "record_changes"
    const check = `a_exchange_is_change_recorded(pg_temp.lab_ctx(),${quote(plan)},${node},'${table}',${json(key)})`
    assert.equal(from.sql(`${sqlHelpers} CALL a_exchange_${operation}(${args}); SELECT ${check};`),remove?"f":"t")
}

// W adds a movement not in the package. D receives deletions AND both
// replacements. Only W's new row can still be referencing the account.
async function receiveRace(route,packet,expectedError=/Accounting movements still reference/) {
    const peer = route.from
    const orphan = randomUUID().slice(0,-4)+peer.ids.t_doc.slice(-4)
    const before = snapshot(peer,"race")
    const writer = await peer.connect()
    let receiver
    try {
        receiver = await peer.connect()
        const w = Number(await writer.query("BEGIN; SELECT pg_backend_pid();"))
        const d = Number(await receiver.query("BEGIN; SELECT pg_backend_pid();"))
        assert(Number.isInteger(w) && Number.isInteger(d) && d>0 && w>0 && d!==w)
        await writer.query(sqlHelpers+`DO $new$
            DECLARE
                ctx a_ctx:=pg_temp.lab_ctx(); res a_result:=(false,'{}',false)::a_result;
                r t_reg; data t_reg[];
            BEGIN
                SELECT * INTO STRICT r FROM t_reg WHERE rn$=1;
                r.recorder$:='${orphan}'; r.active$:=false;
                data:=ARRAY[r];
                CALL a_call_save_register_set(ctx,res,r.recorder$,data,'replace');
                IF res.failed THEN RAISE EXCEPTION 'Concurrent write: %',res.msg; END IF;
            END $new$;`)
        const expected = JSON.parse(await writer.query(snapshotSql))
        const result = receiver.query(sqlHelpers+`SELECT pg_temp.import_message('t_nodes',${quote(packet)}); COMMIT;`)
            .then(()=>null,e=>e)
        const deadline = Date.now()+5000
        let waited = false
        while (Date.now()<deadline) {
            if (peer.sql(`SELECT ${w}=ANY(pg_blocking_pids(${d}));`)==="t") {
                waited = true
                break
            }
        }
        assert.deepEqual(snapshot(peer,"read-during-receive"),before)
        await writer.query("COMMIT;")
        const error = await result
        assert.match(error?.message ?? "accepted",expectedError)
        assert(waited,"Receiver did not wait for concurrent movement")
        const after = snapshot(peer,"writer-won")
        assert.deepEqual(after,expected,"Only the writer may commit")
        verifyLedger(peer,after)
    } finally {
        await writer.close()
        await receiver?.close()
    }
    query(peer,`pg_temp.movements('t_reg','${orphan}','[]','replace',true)`)
    const key = {recorder_type:"t_doc",recorder:orphan}
    const isOrphan = row => row.recorder$===orphan
    const first = pending(snapshot(peer,"manual-before"),route.to.label,"t_reg").find(isOrphan)
    assert(first)
    registration(route,"t_reg",key,true)
    registration(route,"t_reg",key,false)
    const current = pending(snapshot(peer,"reissued"),route.to.label,"t_reg").find(isOrphan)
    assert.notEqual(current.change_id$,first.change_id$)
    const file = route.issue({filter:[{type:"t_reg",keys:[key]}]})
    assert.deepEqual(items(file).map(x=>x.rows),[[]])
    assert.equal(route.deliver(file).applied,1)
    registration(route,"t_reg",key,true)
    console.log("Verified concurrent receipt, independent reader and new registration after manual reissue")
    return orphan
}

// Emit genuine partial and complete packets from the same, consistent
// transaction. C receives empty sets first, B receives deletions first.
async function protectedDeletion({ab,ba,ac,ca}) {
    const a = ab.from, b = ab.to, c = ac.to
    configure([a,b],"t_accounts")
    configure([a,b],"t_subset")
    const [accounts] = activate(a,b,"t_accounts")
    const [subset] = activate(a,b,"t_subset")
    const old = snapshot(a,"before-removal")
    const doc = old.t_doc[0].ref$
    const account = old.t_coa.find(x=>x.code$==="41.08.1").ref$
    const kind = old.t_sc_types.find(x=>x.code$==="DREF").ref$
    const filters = [
        [{type:"t_coa",keys:[{ref:account}]}],
        [{type:"t_sc_types",keys:[{ref:kind}]}],
        [{type:"t_reg",keys:[{recorder_type:"t_doc",recorder:doc}]}],
        [{type:"t_simple",keys:[{recorder_type:"t_doc",recorder:doc}]}],
    ]
    a.sql(sqlHelpers+`BEGIN;
        DO $clear$
        BEGIN
            IF NOT pg_temp.delete_obj('t_coa','${account}',true)
               OR NOT pg_temp.delete_obj('t_sc_types','${kind}',true)
            THEN RAISE EXCEPTION 'Expected two deletions'; END IF;
            IF (SELECT count(*) FROM t_reg)<>4 OR (SELECT count(*) FROM t_simple)<>2 THEN
                RAISE EXCEPTION 'Unexpected cascade from an accounting object';
            END IF;
            PERFORM pg_temp.movements('t_reg','${doc}','[]','replace',true);
            PERFORM pg_temp.movements('t_simple','${doc}','[]','replace',true);
        END $clear$;
        COMMIT;`)
    verifyLedger(a,snapshot(a,"removed"))
    const onlyAccount = accounts.issue()
    assert.deepEqual(items(onlyAccount).map(x=>x.type),["t_coa"])
    unchanged(b,"hidden-dependencies",()=>b.sql(`SET "r1.test_dept"='00000000-0000-0000-0000-000000000000';
        ${sqlHelpers} SELECT pg_temp.import_message('t_accounts',${quote(onlyAccount)});`),
        /Accounting movements still reference the account/)
    const onlyKind = subset.issue({filter:filters[1]})
    assert.deepEqual(items(onlyKind).map(x=>x.type),["t_sc_types"])
    unchanged(b,"kind-only",()=>subset.deliver(onlyKind),/Accounting movements still reference the extra dimension type/)
    const missing = subset.issue()
    assert.deepEqual(items(missing).map(t=>t.type).sort(),["t_coa","t_reg","t_sc_types"])
    unchanged(b,"outside-plan",()=>subset.deliver(missing),/Accounting movements still reference/)
    for (const [send,receipt,target,filter] of [[ab,ba,b,filters],[ac,ca,c,[...filters].reverse()]]) {
        const full = send.issue({filter})
        assert.deepEqual(items(full).map(x=>x.type),filter.map(f=>f[0].type))
        assert.deepEqual(items(full).filter(x=>x.rows).map(x=>x.rows),[[],[]])
        if (send===ab) await receiveRace(ba,full)
        const result = send.deliver(full)
        assert.deepEqual([result.deleted,result.applied],[2,2])
        const [,after] = verifyPair(a,target,"removed-"+target.label)
        assert.equal(after.t_reg.length+after.t_simple.length,0)
        assert.equal(after.t_doc.length,1)
        confirm(receipt,4)
    }
    console.log("Verified account-only and kind-only refusals, hidden postings, omitted register, both package orders and ACK")
}

function absentParents({ab,ba}) {
    const a=ab.from, b=ab.to
    checkAccountingParents(a.sql,()=>{
        const file=ab.issue()
        assert.deepEqual(items(file).map(i=>i.type),Array(4).fill("t_coa"))
        assert.equal(ab.deliver(file).applied,4)
        const [,state]=verifyPair(a,b,"absent-parents")
        const rows=state.t_coa.filter(r=>/^PARENT[1-4]$/.test(r.code$))
        assert.equal(rows.length,4)
        for (const row of rows) {
            assert.equal(row.parent$,"01234567-89ab-7000-8000-44444444"+b.ids.t_coa.slice(-4))
            assert(!state.t_coa.some(a=>a.ref$===row.parent$))
        }
        confirm(ba,4)
    })
    assert.equal(ab.deliver(ab.issue()).deleted,4)
    confirm(ba,4)
    verifyPair(a,b,"without-parents")
}

const db = accountingStand()
const owners = []
async function run() {
    const a = await publish(db, owners, "A", 0)
    if (pilot) {
        const b = await publish(db,owners,"B",500)
        configure([a,b])
        activate(a,b)
        save(a,"t_dept",{"-3":"D","-2":"Department"})
        a.sql(sqlHelpers+seed)
        if (scenario==="--posting-unions") return checkUnionTotals(a,sqlHelpers)
        if (scenario==="--bench-sets") {
            const source=readFileSync(new URL("./benchmark-register-write.sql",import.meta.url),"utf8")
            return checkMixed(a,sqlHelpers,extra,source)
        }
        return checkMixed(a,sqlHelpers,extra)
    }
    const b = await publish(db, owners, "B", 500)
    const c = await publish(db, owners, "C", 1000)
    // t_line is a nested memory type. Peer.ids contains only tables and domains.
    for (const name of [...plans.t_nodes, ...Object.keys(plans), ...scenario==="--links" ? ["t_links"] : []])
        assert.equal(new Set([a.ids[name], b.ids[name], c.ids[name]]).size, 3, name)
    console.log("Verified",Object.keys(plans).length,"accounting plans with independent keys on three peers")
    if (posted) {
        await postedCases(a,b,c,{configure,activate,sqlHelpers,confirm,items,save,pending,seed,scenario,
            metadataChanges,registration,unchanged,quote,receiveRace,checkWriteModes,checkLocalLinks})
    } else {
        const routes = await initialPeers(a,b,c)
        retries(routes)
        loadedDimensions(routes)
        absentRecorder(routes)
        await protectedDeletion(routes)
        absentParents(routes)
    }
}
try {
    await run()
} finally {
    const errors = []
    for (const owner of owners.reverse()) {
        try { dropAccountingSchema(db, owner) } catch (e) { errors.push(e) }
    }
    if (errors.length) throw new AggregateError(errors, "Accounting exchange cleanup")
}
