import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {another,json,lab,pair} from './lab.mjs';
import {evidence,exportSQL,manual,manualSQL,queue,unchanged,partner} from './checks.mjs';
import {actor,byOrg,entry,full,rates,select} from './groups.mjs';
import {balance,docKey,docType,document,stock} from './sets.mjs';
import {filterModel} from './generation.mjs';
import {modify} from './boundary.mjs';
import {empty} from './wire.mjs';
import {orderedSQL} from './races.mjs';

const key=s=>({...s[0]==='*'?{}:{org$:s[0]},...s[1]==='*'?{}:{key_code$:s[1]}});
const selector=pattern=>select(full,...pattern.split(' ').map(key));
const id=f=>f.org$+f.key_code$;
const by=(table,filter)=>({table,keys:[{filter}]});
const registered=(e,table,filter)=>e.value(`a_exchange_is_change_recorded(pg_temp.lab_ctx(),
    ${e.p},${e.remote},${lit(table)},${json({filter})})`)==='t';
const data={AX:10,AY:20,BX:30,BY:40};
const rows=Object.entries(data).map(([k,v])=>entry(k[0],k[1],v));

function registration(a) {
    for (const table of [full,rates]) {
        a.rows(table,rows.slice(0,3));
        const mixed=table===rates;
        const states=[];
        for (const [filter,found] of [[{},false],[key('A*'),mixed],[key('*X'),false],[key('AX'),true],
                [key('AQ'),mixed],[key('Q*'),false]]) {
            assert.equal(registered(a,table,filter),found);
            states.push({filter,found});
        }
        const blank=byOrg('','');
        manual(a,by(table,blank));
        assert(registered(a,table,blank));
        assert.equal(registered(a,table,{}),false);
        assert.equal(registered(a,table,byOrg('')),mixed);
        assert.equal(registered(a,table,{key_code$:''}),false);
        manual(a,{...by(table,blank),erase:true});
        const withExtra=key('AQ');
        manual(a,{...by(table,withExtra),erase:true});
        assert.equal(registered(a,table,key('AX')),!mixed);
        assert(registered(a,table,key('BX')));
        manual(a,by(table,withExtra));
        assert(registered(a,table,withExtra));
        if (!mixed) manual(a,{...by(table,withExtra),erase:true});
        const actual=queue(a,table);
        assert.equal(actual.length,mixed?2:3);
        assert(actual.every(r=>r.message_no$===null));
        evidence(a,'T05 T12 full and mixed registration filters',{table,states,actual});
    }
    unchanged(a,'T12 non-main fields cannot select changes',()=>{
        for (const filter of [key('AX'),key('*X')]) a.export({...select(rates,filter),error:/exchange_extra_field/});
    });
    // The replaced group is still indivisible under RLS.
    actor(a,'Partial');
    unchanged(a,'T25 partially visible register with no filter conditions',
        ()=>a.export({...select(rates,{}),error:/exchange_access_denied/}));
    actor(a,'Owner');
    const packet=JSON.parse(a.export(select(rates,{})));
    assert.deepEqual(packet.items.map(i=>[i.filter,i.rows.map(r=>r.value$)]),[[byOrg('A'),[10,20]],[byOrg('B'),[30]]]);
    manual(a,{table:rates,erase:true});
    a.rows(full,[rows[3]]);
}

const forward=['AX','**','A*','*X','B* A*','*Y *X','*X A*','A* *X','BX **','** BX',
    'AY A*','A* AY','A* A*','Z*','BZ *Z','AX BY'];
const reverse=['BX AX','BY AY BX AX','BY ** AX','** A*','A* **','*Y BX','BX *Y','BX BX',
    '** **','** ZZ','*X BY AX','** A* B*'];
const single=['B* A*','A* B*','**','** B*','B* **','A* A*','** Z*','** **'];

function sample(e,program,extra='') {
    return JSON.parse(e.run(`BEGIN;
        CREATE FUNCTION pg_temp.sample() RETURNS jsonb LANGUAGE plpgsql AS $trial$
        DECLARE ctx a_ctx:=pg_temp.lab_ctx(); items jsonb; initial jsonb; after jsonb; ack1 jsonb; ${extra}
        BEGIN
            ${program}
        END $trial$;
        SELECT pg_temp.sample();
        ROLLBACK;`));
}
const ack=(a,n)=>manualSQL(a,{erase:true,upTo:n});
const local=(a,n,filter)=>`CALL a_exchange_select_changes(ctx,${a.p},${a.remote},${n},items,${json(filter)});`;

function selection(a,c,table,pattern,aged,backwards) {
    const mixed=table===rates;
    const stamps=e=>`(SELECT coalesce(jsonb_object_agg(${mixed?'org$':'org$||key_code$'},message_no$),'{}')
        FROM ${table}$chngr WHERE node_ref$=${e.remote})`;
    const filters=p=>select(table,...p.split(' ').map(key)).filter;
    const observed=sample(a,`
        ${aged?local(a,1,filters(mixed?'B*':'BX')):''}
        initial:=${stamps(a)};
        ${local(a,2,filters(pattern))}
        after:=${stamps(a)};
        ${ack(a,1)}
        ack1:=${stamps(a)};
        ${ack(a,2)}
        RETURN jsonb_build_object('initial',initial,'items',items,'after',after,'ack1',ack1,
            'ack2',${stamps(a)},'third',${stamps(c)});`);
    const blank=mixed?{A:null,B:null}:{AX:null,AY:null,BX:null,BY:null};
    const initial={...blank,...aged?{[mixed?'B':'BX']:1}:{}};
    const parts=pattern.split(' ').filter(p=>p!=='**');
    const expected=Object.keys(initial).filter(k=>!parts.length||
        parts.some(p=>[...k].every((v,i)=>p[i]==='*'||p[i]===v)));
    if (mixed&&parts.length) expected.sort((a,b)=>parts.indexOf(a+'*')-parts.indexOf(b+'*'));
    else expected.sort((a,b)=>(initial[a]??2)-(initial[b]??2));
    const {items}=observed;
    const after={...initial};
    for (const k of expected) after[k]??=2;
    const remaining=n=>Object.fromEntries(Object.entries(after).filter(([,v])=>v===null||v>n));
    evidence(a,'T04 T12 T50 partial record-set conditions',{table,backwards,aged,pattern,...observed});
    assert.deepEqual(observed.initial,initial);
    assert.deepEqual(items.map(i=>mixed?i.filter.org$:id(i.filter)),expected);
    for (const [i,item] of items.entries()) {
        const k=expected[i];
        assert.equal(item.type,table);
        assert.equal(item.kind,'info_register_set');
        assert.deepEqual(item.filter,mixed?byOrg(k):key(k));
        assert.deepEqual(item.rows,Object.keys(data).filter(v=>v.startsWith(k)).map(v=>({...key(v),value$:data[v]})));
    }
    assert.deepEqual(observed.after,after);
    assert.deepEqual(observed.ack1,remaining(1));
    assert.deepEqual(observed.ack2,remaining(2));
    assert.deepEqual(observed.third,blank);
}

function matrix(a) {
    const c=another(a,'C');
    for (const [table,patterns] of [[full,forward],[full,reverse],[rates,single]]) {
        const backwards=patterns!==forward;
        if (patterns===reverse) {
            a.rows(table,rows.map(({1:x,2:y})=>entry(x,y)),'delete');
            manual(a,{nodes:[a.address,c.address],table,erase:true});
        }
        const batch=backwards?[...rows].reverse():rows;
        a.rows(table,batch.slice(0,2));
        a.rows(table,batch.slice(2));
        for (const aged of [false,true]) for (const p of patterns) selection(a,c,table,p,aged,backwards);
    }
}

function recorder(a) {
    const first=document(a,'ONE'),second=document(a,'TWO');
    a.sets(stock,first,[balance(first,10)]);
    a.sets(stock,second,[balance(second,20)]);
    const none=empty(a,docType);
    const stamps=`jsonb_build_object('reg',(SELECT coalesce(jsonb_object_agg(recorder$,message_no$),'{}')
        FROM test_stock$chngr WHERE node_ref$=${a.remote}),'doc',
        (SELECT coalesce(jsonb_object_agg(ref$,message_no$),'{}') FROM test_document$chngr WHERE node_ref$=${a.remote}))`;
    for (const [which,table,k] of [['One',stock,docKey(first)],['None',stock,{}],
            ['Empty',stock,docKey(none)],['Doc',docType,{ref:none}]]) {
        const live=which==='One',keys=[k];
        const test=`a_exchange_is_change_recorded(ctx,${a.p},${a.remote},${lit(table)},${json(k)})`;
        for (const act of ['has','rec','del','sel']) {
            const rec=act==='rec',del=act==='del',refused=(rec||del)&&!live;
            const observed=sample(a,`
                ${rec?manualSQL(a,{erase:true}):''}
                initial:=${stamps};
                BEGIN
                    ${act==='has'?`found_key:=${test};`:''}
                    ${rec||del?manualSQL(a,{table,keys,erase:del}):''}
                    ${rec||act==='sel'?local(a,1,rec?[]:[{type:table,keys}]):''}
                EXCEPTION WHEN raise_exception THEN
                    IF SQLERRM NOT IN ('exchange_empty_reference','exchange_incomplete_key') THEN RAISE; END IF;
                    refusal:=SQLERRM;
                END;
                after:=${stamps};
                ${ack(a,1)}
                RETURN jsonb_build_object('initial',initial,'found',found_key,'refusal',refusal,'items',items,
                    'after',after,'ack',${stamps});`, 'found_key boolean; refusal text;');
            evidence(a,'T05 T12 recorder and empty reference filters',{op:act+which,first,second,...observed});
            const both={[first]:null,[second]:null};
            const initial=rec?{}:both;
            assert.deepEqual(observed.initial,{reg:initial,doc:initial});
            assert.equal(observed.refusal,!refused?null:which==='None'?'exchange_incomplete_key':'exchange_empty_reference');
            assert.equal(observed.found,act==='has'?live:null);
            const reg={...initial};
            if (live&&del) delete reg[first];
            if ((rec&&!refused)||act==='sel') {
                const values=observed.items.map(i=>[i.type,i.recorder,i.recorder_type,i.rows.map(r=>r.value$)]);
                assert.deepEqual(values,live?[[stock,first,docType,[10]]]:[]);
                if (live) reg[first]=1;
            } else assert.equal(observed.items,null);
            assert.deepEqual(observed.after,{reg,doc:initial});
            if (reg[first]===1) delete reg[first];
            assert.deepEqual(observed.ack,{reg,doc:initial});
        }
    }
    // An empty reference must not become an identity, nor widen another key.
    for (const [type,keys] of [[stock,[{},docKey(first)]],[docType,[{ref:none},{ref:first}]]]) {
        const body=JSON.parse(a.export({filter:[{type,keys}]}));
        assert.deepEqual(body.items.map(i=>i.ref??i.recorder),[first]);
    }
    a.check(`NOT EXISTS(SELECT FROM a_exchange_key WHERE val->>'-1'=${lit(none)} OR val->>'-14'=${lit(none)})`);
}

const midnight='T00:00:00.000Z',instant='2026-12-18T17:18:19.000Z',zero='0001-01-01'+midnight;
const ticks={
    day:['2026-12-17'+midnight,'2026-12-18'+midnight],
    month:['2026-11-01'+midnight,'2026-12-01'+midnight],
    quarter:['2026-07-01'+midnight,'2026-10-01'+midnight],
    year:['2025-01-01'+midnight,'2026-01-01'+midnight],
    second:['2026-12-18T17:18:18.000Z',instant]
};
const stampList=(table,e)=>`(SELECT coalesce(jsonb_object_agg(to_char(period$,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    message_no$),'{}') FROM ${table}$chngr WHERE node_ref$=${e.remote})`;
const stamped=(table,e)=>JSON.parse(e.value(stampList(table,e)));

function calendarFilters(a,c,table,per) {
    const [prev,last]=ticks[per],initial={[prev]:null,[last]:null};
    const observed=[];
    for (const source of [instant,zero]) {
        const typed=source===zero||per==='second'?source:ticks.day[1];
        const filter={period$:source},live=typed===last;
        for (const action of ['has','rec','del','sel']) {
            const rec=action==='rec',del=action==='del',sel=action==='sel';
            const state=sample(a,`
                initial:=${stampList(table,a)};
                ${rec?manualSQL(a,{erase:true}):''}
                ${rec||del?manualSQL(a,{...by(table,filter),erase:del}):''}
                ${sel?local(a,1,select(table,filter).filter):''}
                RETURN jsonb_build_object('initial',initial,'after',${stampList(table,a)},'third',${stampList(table,c)},
                    'found',a_exchange_is_change_recorded(ctx,${a.p},${a.remote},${lit(table)},${json({filter})}),'items',items);`);
            observed.push({source,action,...state});
            const after=rec?{[typed]:null}:{...initial};
            if (live&&del) delete after[typed];
            if (live&&sel) after[typed]=1;
            assert.deepEqual(state.initial,initial);
            assert.deepEqual(state.after,after);
            assert.deepEqual(state.third,initial);
            assert.equal(state.found,rec||(!del&&live));
            if (sel) {
                assert.deepEqual(state.items.map(i=>i.filter),live?[{period$:typed}]:[]);
                assert.deepEqual(state.items.flatMap(i=>i.rows.map(r=>r.value$)),!live?[]:per==='day'?[10,20]:[30]);
            } else assert.equal(state.items,null);
        }
    }
    evidence(a,'T05 T12 period in a set condition',{per,table,observed});
}

function calendarFile(a,b,c,table,per) {
    const day=per==='day',full=ticks[per];
    for (const [op,source] of [['issue',instant],['part',instant],['blank',zero]]) {
        const typed=source===zero?zero:ticks.day[1];
        const send=e=>{
            manual(e,{table,erase:true});
            manual(e,by(table,{period$:source}));
            assert.deepEqual(stamped(table,e),{[typed]:null});
            return e.export(op==='part'?select(table,{period$:source}):{filter:[{type:table}]});
        };
        const packet=JSON.parse(send(a));
        const other=JSON.parse(send(b)).header.message_no;
        const [item]=packet.items;
        assert.equal(packet.items.length,1);
        assert.deepEqual(item.filter,{period$:typed});
        assert.deepEqual(item.rows.map(r=>r.value$),day&&source!==zero?[10,20]:[]);
        const state=b.import(JSON.stringify(packet),{numbers:'next',remove:false});
        assert.equal(state.applied,1);
        const after=stamped(table,b),third=stamped(table,c);
        assert.deepEqual(after,{[typed]:other});
        const want=Object.fromEntries([...full,typed].map(x=>[x,null]));
        assert.deepEqual(third,want);
        b.check(day?`(SELECT count(*)=3 AND sum(value$)=60 FROM test_calendar)`:
            `(SELECT count(*)=2 AND sum(value$)=40 FROM test_period)`);
        manual(b,{erase:true,upTo:other});
        assert.deepEqual(stamped(table,b),{});
        evidence(b,'T05 T12 T50 offsets in period conditions, receive and ACK',{op,table,packet,other,state,after,third});
        if (!full.includes(typed)) manual(c,{...by(table,{period$:source}),erase:true});
    }

    manual(a,{table,erase:true});
    manual(a,{table});
    const raw=a.export({filter:[{type:table}]});
    const edit=(condition,period)=>modify(raw,m=>{
        const it=m.items.find(v=>v.filter.period$===full[1]);
        it.filter.period$=condition;
        for (const row of it.rows) row.period$=period;
        it.rows[0].value$=70;
    });
    if (!day) {
        const outside=edit(instant,instant);
        unchanged(b,'T12 normalize month before checking set at write',()=>{
            for (const stamp of [ticks.day[1],instant]) b.import(edit(stamp,stamp),
                {numbers:'next',remove:false,error:/exchange_write_refused/});
        });
        b.flag('receive',{[table]:{free:{action:'ignore'},pending:{action:'ignore'}}});
        unchanged(b,'T12 period mismatch is not a write when skipped',()=>{
            const ignored=JSON.parse(b.run(`BEGIN;
                SELECT pg_temp.import_message(${b.p},${lit(outside)},'next',false); ROLLBACK;`));
            assert.equal(ignored.ignore,2);
        });
        b.resetFlags();
    }
    const received=edit(day?instant:full[1],instant);
    const result=b.import(received,{numbers:'next',remove:false});
    assert.equal(result.applied,2);
    b.check(`(SELECT count(*)=1 FROM ${table} WHERE period$=${lit(full[1])}::timestamp AND value$=70)`);
    b.check(day?`(SELECT count(*)=3 AND sum(value$)=120 FROM test_calendar)`:
        `(SELECT count(*)=2 AND sum(value$)=80 FROM test_period)`);
    evidence(b,'T12 typed date and normalized storage period',{table,received:JSON.parse(received),result});
}

async function dates(t) {
    for (const per of ['month','quarter','year','second']) {
        const left={model:await filterModel('MAIN',per)},right={model:await filterModel('SUB',per)};
        await pair(t,(a,b)=>{
            b.numbers('next');
            const ac=another(a,'C'),bc=another(b,'C');
            const [one,two]=ticks[per];
            const month=[{'-13':one,1:10},{'-13':two,1:30}];
            for (const e of [a,b]) e.rows('test_period',month);
            calendarFilters(a,ac,'test_period',per);
            if (per==='month') {
                calendarFile(a,b,bc,'test_period','month');
                const data=rows.slice(0,3).map(r=>({...r,'-13':ticks.day[r[1]==='A'?1:0]}));
                for (const e of [a,b]) e.rows('test_calendar',data);
                calendarFilters(a,ac,'test_calendar','day');
                calendarFile(a,b,bc,'test_calendar','day');
            }
        },{left,right});
    }
}

// Both selectors match AX. The first export must see the committed
// resource (or the prior value on rollback), including its registration.
async function waitAndReplay(a,b) {
    const trace=[];
    for (const end of ['COMMIT','ROLLBACK']) {
        const commit=end==='COMMIT',pattern=commit?'A*':'*X';
        const args={...selector(pattern),request:randomUUID()};
        const [,body]=await orderedSQL(a,'T12 T16 partial filter after writer',
            lab+`SELECT pg_temp.group_rows('test_full',${json([entry('A','X',commit?70:90)])});`,
            lab+`SELECT ${exportSQL(a,args)};`,{end});
        const {header,items}=JSON.parse(body);
        assert.deepEqual(items.map(i=>[id(i.filter),i.rows[0].value$]),commit?[['AX',70],['AY',20]]:[['AX',71],['BX',30]]);
        actor(a,'Hidden');
        unchanged(a,'T25 recheck disclosure on partial filter replay',()=>{
            a.export({...args,error:/exchange_access_denied/});
            a.export({...selector(pattern),error:/exchange_access_denied/});
        });
        actor(a,'Owner');
        a.rows(full,commit?[entry('A','X',71),entry('A','Z',50)]:[entry('A','X',72)]);
        assert.equal(a.export(args),body);
        assert.equal(b.import(body).applied,2);
        assert.equal(a.import(b.export()).removed,1);
        const left=queue(a,full);
        assert.deepEqual(left.map(id).sort(),commit?['AX','AZ','BX','BY']:['AX','AZ','BY']);
        assert(left.every(q=>q.message_no$===null));
        trace.push({pattern,end,header,items,left});
    }
    const none=a.export(selector('Q*'));
    assert.deepEqual(JSON.parse(none).items,[]);
    a.check(`NOT EXISTS(SELECT FROM a_exchange_key WHERE target_type_id=pg_temp.tid('test_full')
        AND NOT val ?& ARRAY['1','2'])`);
    evidence(a,'T12 T16 T35 T50 replay of partial request and later registrations',{trace,none});
}

export async function setFilters(t) {
    await pair(t,async(a,b)=>{
        registration(a);
        await waitAndReplay(a,b);
    });
    await pair(t,matrix);
    await pair(t,recorder);
    await dates(t);
}

// Compare expansion to the unfiltered queue predicate. Include exact
// absent keys, overlapping dimensions and several values for one column.
export async function typedFilters(t) {
    await pair(t,a=>{
        const c=another(a,'C');
        const texts=['B',"Тест'$_",'A','Я ','% _'];
        const pairs=texts.flatMap(x=>texts.map(y=>entry(x,y,10)));
        a.rows(full,pairs);
        manual(a,{table:full,keys:[{filter:{org$:'A',key_code$:'B'}}],erase:true});
        assert.equal(queue(c,full,`node_ref$=${lit(c.address)}`).length,25);
        const subjects=['One','Two'].map(code=>partner(a,code));
        const types=subjects.map((x,i)=>a.write('test_property',{'-2':'P'+i,'-5':a.domains.test_partner}));
        a.rows('assignments',subjects.flatMap(x=>types.map(y=>({1:x,2:y,3:[0,x]}))));
        const counts=[];
        for(const [type,x,y] of [[full,texts,texts.toReversed()],['assignments',subjects,types]]){
            const parts=[...x.map(v=>({1:v})),...y.map(v=>({2:v}))];
            const exact=type===full?[{1:'A',2:'B'},{1:'Q',2:'X'}]:[{1:x[0],2:y[0]}];
            const probes=[parts,exact,[...exact,...parts],...parts.flatMap(p=>[
                [p],[p,...exact],...parts.map(q=>[p,...exact,q])
            ])];
            for(const e of [a,c]){
                const data=JSON.parse(e.run(`WITH channel AS (
                    SELECT a_exchange_channel_for(pg_temp.lab_ctx(),${e.p},${e.remote},'export',
                        ${e.cycle?lit(e.cycle):'NULL'},true) AS ch
                ), content AS (
                    SELECT pc,ARRAY(SELECT val->>'id' FROM jsonb_array_elements(pc.key_columns) val) AS names
                    FROM a_exchange_plan_content pc WHERE pc.plan_type_id=pg_temp.tid(${e.p})
                        AND pc.target_table_name=${lit(type)}
                )
                SELECT jsonb_agg(jsonb_build_array(a_exchange_match_filters(ch,pc,terms,names),
                    (SELECT coalesce(jsonb_agg(val ORDER BY val),'[]') FROM (
                        SELECT k.val FROM ${type}$chngr q JOIN a_exchange_key k ON k.key_id=q.key_id$
                        WHERE q.plan_type_id$=(ch).plan_type_id AND q.node_ref$=(ch).peer
                            AND q.channel_id$ IS NOT DISTINCT FROM (ch).channel_id
                            AND EXISTS(SELECT FROM jsonb_array_elements(terms) v WHERE k.val @> v)
                        UNION SELECT v FROM jsonb_array_elements(terms) v WHERE v ?& names
                    ) expected)
                ) ORDER BY i)
                FROM channel,content,jsonb_array_elements(${json(probes)}) WITH ORDINALITY p(terms,i);`));
                assert.equal(data.length,probes.length);
                for(const [i,[actual,expected]] of data.entries())assert.deepEqual(actual,expected,JSON.stringify(probes[i]));
                counts.push([type,e.peer,data.length,data[0][0].length]);
            }
        }
        assert.deepEqual(counts.map(c=>c[3]),[24,25,4,4]);
        evidence(a,'T12 typed partial filters vs complete queue scan',{counts});
    });
}
