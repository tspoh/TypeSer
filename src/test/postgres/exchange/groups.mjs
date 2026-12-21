import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit} from './stand.mjs';
import {pair,third,json,lab} from './lab.mjs';
import {partner,convert,events,queue,manual,unchanged,hash,evidence} from './checks.mjs';
import {modify,isolated,refusal,runOnce} from './boundary.mjs';
import {exportRequest,importRequest} from './runtime.mjs';
import {orderedSQL} from './races.mjs';

export const rates='test_rates',full='test_full';
export const entry=(org,code,v)=>({1:org,2:code,...v===undefined?{}:{3:v}});
export const byOrg=(org$,key_code$)=>key_code$===undefined?{org$}:{org$,key_code$};
export const select=(type,...keys)=>({filter:[{type,keys:keys.map(filter=>({filter}))}]});
export const edit=(e,table,key,fields,opts)=>e.value(`pg_temp.edit_info(${lit(table)},${json(key)},${json(fields)})`,opts);
export const actor=(e,name)=>e.sql(`UPDATE app_user SET description$=${lit(name)}
    WHERE ref$=(SELECT id FROM a_auth_user WHERE email='1@localhost');`);
const wire=(org$,key_code$,value$)=>({org$,key_code$,value$});
const list=(e,type=rates,org)=>JSON.parse(e.sql(`SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY org$,key_code$),'[]')
    FROM ${type} r ${org?'WHERE org$='+lit(org):''};`));
const items=packet=>JSON.parse(packet).items;
const first=(packet,n=1)=>{const all=items(packet); assert.equal(all.length,n); return all[0];};
const checked=(item,type,filter,rows)=>{
    const {change_id,...content}=item;
    assert.match(change_id,/^[0-9a-f-]{36}$/);
    assert.deepEqual(content,{kind:'info_register_set',type,filter,rows});
    return change_id;
};
const changes=(e,type=rates)=>queue(e,type,`node_ref$=${lit(e.address)}`);

export async function dimensions(t) {
    await pair(t,async(a,b)=>{
        const x=byOrg('A','X'),y=byOrg('A','Y');
        const rows=[entry('A','X',10),entry('A','Y',20)];
        for (const strategy of ['pending','next','both']) {
            a.rows(full,rows);
            const start=changes(a,full);
            assert.equal(start.length,2);
            assert(start.every(r=>r.message_no$===null));
            assert.deepEqual(start.map(r=>r.key_code$).sort(),['X','Y']);
            unchanged(a,'T12 T50 incomplete main filter in registration, deletion and lookup',()=>{
                for (const filter of [byOrg('A'),{key_code$:'Y'},{}]) {
                    const invalid={table:full,keys:[{filter}]};
                    manual(a,{...invalid,error:/exchange_missing_field/});
                    manual(a,{...invalid,erase:true,error:/exchange_missing_field/});
                    a.check(`NOT a_exchange_is_change_recorded(pg_temp.lab_ctx(),${a.p},${a.remote},
                        'test_full',${json({filter})})`);
                }
            });
            const one=a.export(select(full,...strategy==='both'?[y,x]:[x]));
            const header=JSON.parse(one).header;
            const selected=items(one);
            assert.equal(selected.length,strategy==='both'?2:1);
            const xId=checked(selected.find(i=>i.filter.key_code$==='X'),full,x,[wire('A','X',10)]);
            if (strategy==='both') checked(selected.find(i=>i.filter.key_code$==='Y'),full,y,[wire('A','Y',20)]);
            assert.equal(b.import(one).applied,selected.length);
            const reply=b.export();
            assert.equal(JSON.parse(reply).header.received_no,header.message_no);
            let two;
            if (strategy==='next') {
                two=a.export(select(full,y));
                assert.equal(JSON.parse(two).header.message_no,header.message_no+1);
            }
            assert.equal(a.import(reply).removed,selected.length);
            const remaining=changes(a,full);
            if (strategy!=='both') {
                assert.equal(remaining.length,1);
                assert.equal(remaining[0].key_code$,'Y');
                assert.equal(remaining[0].message_no$,two?header.message_no+1:null);
                two??=a.export(select(full,y));
                assert.equal(items(two).length,1);
                checked(items(two).find(i=>i.filter.key_code$==='Y'),full,y,[wire('A','Y',20)]);
                const accepted=b.import(two);
                assert.equal(accepted.applied,1);
                assert.equal(a.import(b.export()).removed,1);
            }
            assert.deepEqual(changes(a,full),[]);
            assert.deepEqual(list(b,full),[wire('A','X',10),wire('A','Y',20)]);
            a.rows(full,[entry('A','X')],'delete');
            const empty=a.export(select(full,x));
            checked(first(empty),full,x,[]);
            assert.equal(b.import(empty).applied,1);
            assert.deepEqual(list(b,full),[wire('A','Y',20)]);
            assert.equal(a.import(b.export()).removed,1);
            evidence(a,'T50 T65 cumulative ACK '+strategy,{number:header.message_no,xId,after:remaining.map(r=>r.message_no$)});
        }
        a.rows(rates,[...rows,entry('B','X',99)]);
        const together=a.export();
        assert.equal(items(together).length,2);
        checked(items(together).find(i=>i.filter.org$==='A'),rates,byOrg('A'),[wire('A','X',10),wire('A','Y',20)]);
        assert.equal(b.import(together).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        a.rows(rates,rows.map(r=>entry(r[1],r[2])),'delete');
        const empty=a.export();
        checked(first(empty),rates,byOrg('A'),[]);
        assert.equal(b.import(empty).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(list(b),[wire('B','X',99)]);
        evidence(a,'T12 T50 T65 two dimensions, one filter and empty group',{together:hash(together),empty:hash(empty)});
    });
}

async function blocked(e,request,label,secret) {
    await isolated(e,label,async()=>{
        const result=refusal(await runOnce(e,request),'exchange_access_denied');
        assert(!JSON.stringify(result).includes(secret));
        assert.equal(result.expected,undefined);
    });
}

export async function visibility(t) {
    await pair(t,async(a,b)=>{
        const org='CompanyWithRestrictedAccess';
        const rows=[entry(org,'X',10),entry(org,'Y',20)];
        a.rows(rates,rows);
        for (const who of ['Partial','NoneRates']) {
            actor(a,who);
            await blocked(a,exportRequest(a),'T25 source '+who,org);
            assert.equal(a.state().sent,0);
            actor(a,'Owner');
        }
        const packet=a.export();
        checked(first(packet),rates,byOrg(org),[wire(org,'X',10),wire(org,'Y',20)]);
        assert.equal(b.import(packet).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        a.rows(rates,[entry(org,'Y')],'delete');
        a.rows(rates,[entry(org,'X',42)]);
        const smaller=a.export();
        checked(first(smaller),rates,byOrg(org),[wire(org,'X',42)]);
        for (const who of ['Partial','NoneRates','KeepX']) {
            actor(b,who);
            await blocked(b,importRequest(smaller),'T25 receiver '+who,org);
            assert.equal(b.state().received,1);
            assert.deepEqual(list(b),[wire(org,'X',10),wire(org,'Y',20)]);
            actor(b,'Owner');
        }
        assert.equal(b.import(smaller).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(list(b),[wire(org,'X',42)]);
        evidence(b,'T25 withheld and then applied whole group',{header:JSON.parse(smaller).header});
    });
}

export async function departures(t) {
    await pair(t,(a,b)=>third(b,async(bc,c)=>{
        const x=partner(a,'Depart','Previously visible',undefined,false,{1:'private'});
        const atC=convert(c,'test_partner',x);
        const gone='FormerRegion';
        a.rows(rates,[entry(gone,'Y',18)]);
        for (const [sender,receiver] of [[a,b],[bc,c]]) {
            assert.equal(receiver.import(sender.export()).applied,2);
            assert.equal(sender.import(receiver.export()).removed,2);
        }
        a.remove('test_partner',x);
        a.rows(rates,[entry(gone,'Y')],'delete');
        assert.deepEqual(list(a),[]);
        const trace=[];
        for (const [from,to] of [[a,b],[bc,c]]) {
            const label=from===a?'source':'transit';
            const prior=from.state();
            actor(from,'Partial');
            await blocked(from,exportRequest(from),'T39 '+label+' former organization',gone);
            unchanged(from,'T39 '+label+' old object and last group row',()=>{
                for (const type of ['test_partner',rates]) {
                    from.export({filter:[{type}],error:/exchange_access_denied/});
                    manual(from,{erase:true,table:type,error:/exchange_access_denied/});
                }
            });
            assert.deepEqual(from.state(),prior);
            actor(from,'Owner');
            const request=randomUUID();
            const file=from.export({request});
            const n=JSON.parse(file).header.message_no;
            assert.equal(items(file).length,2);
            assert.equal(items(file).find(i=>i.type==='test_partner').kind,'deletion');
            assert.deepEqual(items(file).find(i=>i.type===rates).rows,[]);
            actor(from,'Partial');
            await blocked(from,exportRequest(from,request),'T39 '+label+' archive request',gone);
            unchanged(from,'T39 '+label+' archive by number',()=>from.export({request:null,retry:n,error:/exchange_access_denied/}));
            actor(from,'Owner');
            assert.equal(from.export({request:null,retry:n}),file);
            assert.equal(from.export({request}),file);
            const status=to.import(file);
            assert.equal(status.deleted,1);
            assert.equal(status.applied,1);
            assert.equal(from.import(to.export()).removed,2);
            trace.push({sender:from.side,hash:hash(file),n});
        }
        assert.deepEqual(list(c),[]);
        c.check(`NOT EXISTS(SELECT FROM test_partner WHERE ref$=${lit(atC)})`);
        evidence(c,'T39 permitted physical delete and last row, archive and transit to C',{trace});
    }));
}

export async function movement(t) {
    await pair(t,async(a,b)=>{
        const g=byOrg('G'),h=byOrg('H');
        a.rows(rates,[entry('G','X',10),entry('G','Y',20)]);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        const patch=edit(a,rates,entry('G','X'),{1:'H'});
        assert.deepEqual(JSON.parse(patch).key,entry('H','X'));
        const current=changes(a);
        assert.deepEqual(current.map(z=>z.org$).sort(),['G','H']);
        const pending=current.find(z=>z.org$==='H');
        const old=current.find(z=>z.org$==='G');
        a.check(`EXISTS(SELECT FROM a_exchange_departure WHERE key_id=${old.key_id$}
            AND witness @> ${json([entry('G','X')])})`);
        a.publish();
        actor(a,'OldX');
        a.run(`DO $proof$ BEGIN PERFORM pg_temp.lab_ctx();
            IF jsonb_array_length(a_exchange_rows(pg_temp.tid('test_rates'),'{"1":"G"}',true))<>1 OR
               jsonb_array_length(a_exchange_rows(pg_temp.tid('test_rates'),'{"1":"H"}',true))<>1
                THEN RAISE EXCEPTION 'Expected both present groups to be visible'; END IF;
        END $proof$;`);
        const prev=a.state();
        unchanged(a,'T12 T25 T39 T60 EX7-11 X moved, old G still has fully visible Y',()=>{
            a.export({...select(rates,g),error:/exchange_access_denied/});
            manual(a,{table:rates,keys:[{filter:g}],erase:true,error:/exchange_access_denied/});
        });
        assert.deepEqual(a.state(),prev);
        assert.deepEqual(changes(a),current);
        assert.deepEqual(list(b),[wire('G','X',10),wire('G','Y',20)]);
        actor(a,'Owner');
        const packet=a.export(select(rates,g));
        checked(first(packet),rates,g,[wire('G','Y',20)]);
        assert.deepEqual(changes(a).find(z=>z.org$==='H'),pending);
        actor(b,'KeepX');
        await blocked(b,importRequest(packet),'EX7-11 receiver cannot delete moved X','key_code$');
        actor(b,'Owner');
        assert.equal(b.import(packet).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(list(b),[wire('G','Y',20)]);
        actor(a,'OldX');
        const second=a.export(select(rates,h));
        checked(first(second),rates,h,[wire('H','X',10)]);
        assert.equal(b.import(second).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        assert.deepEqual(list(b),[wire('G','Y',20),wire('H','X',10)]);
        assert.deepEqual(changes(a),[]);
        evidence(a,'T12 T25 T39 T60 EX7-11 separate editor G and H',{g:hash(packet),h:hash(second)});
    });
}

// Only on disposable schemas. A sequence proves that the second DML
// statement really ran after DELETE, even if the subtransaction rolls back.
function watchDml(e) {
    e.sql(`CREATE SEQUENCE fixture_insertion;
        CREATE FUNCTION fixture_insert_check() RETURNS boolean VOLATILE LANGUAGE plpgsql AS $probe$
        BEGIN
            IF pg_stat_get_xact_tuples_deleted('test_rates'::regclass)>0 THEN
                PERFORM nextval('fixture_insertion');
                IF fixture_flag('interrupt_dml')='true' THEN RETURN false; END IF;
            END IF;
            RETURN true;
        END $probe$;
        ALTER TABLE test_rates ADD CONSTRAINT fixture_dml_check CHECK (fixture_insert_check()) NOT VALID;`);
    return ()=>Number(e.sql('SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_insertion;'));
}

const oldGroup=[entry('A','X',10),entry('A','Y',20)];
const initial=[wire('A','X',10),wire('A','Y',20)];
const newGroup=[entry('A','Y',22),entry('A','Z',30)];
const replaced=[wire('A','Y',22),wire('A','Z',30)];
function change(a) {
    a.rows(rates,[entry('A','X')],'delete');
    a.rows(rates,newGroup);
    const payload=a.export(select(rates,byOrg('A')));
    checked(first(payload),rates,byOrg('A'),replaced);
    return payload;
}
export async function groupRefusals(t) {
    await pair(t,async(a,b)=>{
        a.rows(rates,oldGroup);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        const payload=change(a),writes=watchDml(b);
        const denied=()=>b.import(payload,{error:/exchange_write_refused/});
        for (const option of [{rewrite:'key',org:'B'},{rewrite:'duplicate'},
            {rewrite:'dimension',old:'Y',key:'Z'},{deny:true},
            {permission:'KeepX'},{permission:'NoneRates'}]) {
            b.flag('before_write',{table:rates,...option});
            unchanged(b,'T12 T60 no DML on invalid candidate '+JSON.stringify(option),denied);
            b.resetFlags();
            assert.equal(writes(),0,JSON.stringify(option));
            b.check(`(SELECT description$='Owner' FROM app_user WHERE ref$=(SELECT id FROM a_auth_user
                WHERE email='1@localhost'))`);
        }
        b.flag('interrupt_dml');
        unchanged(b,'T12 T60 DELETE followed by refusal at INSERT',denied);
        assert.equal(writes(),1);
        b.resetFlags();
        b.flag('on_write',{table:rates,deny:true});
        unchanged(b,'T12 T60 late refusal with completed DML',denied);
        assert(writes()>=3);
        b.resetFlags();
        unchanged(b,'T12 uncorrected group rejected on write',()=>b.import(modify(payload,(m,h,i)=>{
            i.rows[1].org$='Foreign';
        }),{error:/exchange_write_refused/}));
        assert.deepEqual(list(b),initial);
        assert.equal(b.import(payload).applied,1);
        assert.deepEqual(list(b),replaced);
        assert.equal(a.import(b.export()).removed,1);
        evidence(b,'T12 T60 validation precedes difference, DML and handler refusal',{insertChecks:writes()});
    });
}

function replacementEvents(b,bc,original,final,offset) {
    const context=events(b,rates).slice(offset);
    const [before,after]=context;
    assert.deepEqual(context.map(x=>x.event),['before_write','on_write']);
    assert.deepEqual(before.current,after.initial);
    const keys=rows=>rows.map(r=>entry(r.org$,r.key_code$));
    for (const e of context) {
        assert.equal(e.load_mode,true);
        assert.equal(e.operation,final.length?'write':'delete');
        assert.equal(e.recorder,null);
        assert.deepEqual(e.original_keys,keys(original));
        assert.deepEqual(e.snapshots.old_data_rel,original);
        assert.equal(e.initial.sender,b.address);
        assert.equal(e.current.sender,b.address);
        assert.equal(e.initial.sender_plan,b.plan);
        assert(e.current.load_mode&&e.current.replacement);
        assert.deepEqual(e.current.filter,{1:'A'});
    }
    assert.deepEqual(before.snapshots.candidate_data_rel,final);
    assert(!('stored_data_rel' in before||'final_keys' in before));
    assert(!('candidate_data_rel' in after));
    assert.deepEqual(after.snapshots.stored_data_rel,final);
    assert.deepEqual(after.final_keys,keys(final));
    assert.deepEqual([...before.initial.recipients].sort(),[b.address,bc.address].sort());
    assert.deepEqual(before.current.recipients,[b.address]);
    assert.deepEqual(after.current.recipients,[bc.address]);
    assert.deepEqual(queue(b,rates).map(q=>q.node_ref$),[bc.address]);
    evidence(b,'T60 '+before.operation+' old, candidate and final',{context});
}
export async function replacements(t) {
    await pair(t,(a,b)=>third(b,async(bc,c)=>{
        const route={node:bc.address,plan:b.plan};
        const configure=()=>{
            b.flag('before_write',{table:rates,recipients:[{...route,include:false}]});
            b.flag('on_write',{table:rates,recipients:[{clear:true},route,route]});
        };
        const forward=expected=>{
            const payload=bc.export();
            checked(first(payload),rates,byOrg('A'),expected);
            assert.equal(c.import(payload).applied,1);
            assert.equal(bc.import(c.export()).removed,1);
            assert.deepEqual(list(c),expected);
        };
        a.rows(rates,oldGroup);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        forward(initial);
        configure();
        const firstBody=change(a),start=events(b,rates).length;
        assert.equal(b.import(firstBody).applied,1);
        replacementEvents(b,bc,initial,replaced,start);
        assert.deepEqual(list(b),replaced);
        assert.equal(a.import(b.export()).removed,1);
        forward(replaced);
        const versions=()=>b.sql('SELECT key_code$,xmin FROM test_rates ORDER BY key_code$;');
        const xmin=versions();
        const prior=events(b,rates);
        a.rows(rates,newGroup);
        const same=a.export();
        assert.notEqual(first(same).change_id,first(firstBody).change_id);
        assert.equal(b.import(same).applied,1);
        replacementEvents(b,bc,replaced,replaced,prior.length);
        forward(replaced);
        const beforeEmpty=events(b,rates).length;
        assert.equal(versions(),xmin);
        assert.equal(a.import(b.export()).removed,1);
        const ordinary=events(a,rates).length;
        a.rows(rates,[entry('A','Y'),entry('A','Z')],'delete');
        const [outside]=events(a,rates).slice(ordinary);
        assert.equal(outside.operation,'delete');
        assert.equal(outside.current.replacement,false);
        assert.equal(outside.load_mode,false);
        assert.equal(outside.candidate_data_rel,null);
        assert.equal(outside.snapshots.candidate_data_rel,null);
        const last=a.export();
        checked(first(last),rates,byOrg('A'),[]);
        assert.equal(b.import(last).applied,1);
        replacementEvents(b,bc,replaced,[],beforeEmpty);
        b.resetFlags();
        assert.deepEqual(list(b),[]);
        assert.equal(a.import(b.export()).removed,1);
        forward([]);
        evidence(b,'T60 unchanged group retained xmin, normal delete has NULL candidate',
            {xmin,ordinary:outside.operation,changes:[first(firstBody).change_id,first(same).change_id]});
    }));
}

export async function editor(t) {
    await pair(t,async(a,b)=>{
        const g=byOrg('G');
        a.rows(rates,[entry('G','X',10)]);
        const stable=list(a);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        a.flag('before_write',{table:rates,rewrite:'key',org:'H'});
        a.rows(rates,[entry('G','X',22)]);
        a.resetFlags();
        assert.deepEqual(changes(a).map(r=>r.org$),['H']);
        assert.deepEqual(list(a,rates,'G'),stable);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        a.flag('before_write',{table:rates,rewrite:'dimension',old:'X',key:'Y'});
        edit(a,rates,entry('G','X'),{3:12});
        a.resetFlags();
        const group=a.export(select(rates,g));
        checked(first(group),rates,g,[wire('G','Y',12)]);
        assert.equal(b.import(group).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        a.flag('before_write',{table:rates,rewrite:'key',org:'I'});
        edit(a,rates,entry('G','Y'),{1:'Skipped',3:90});
        a.resetFlags();
        const assigned=changes(a).map(r=>r.org$).sort();
        assert.deepEqual(assigned,['G','I']);
        const final=a.export();
        assert.equal(items(final).length,2);
        checked(items(final).find(v=>v.filter.org$==='G'),rates,g,[]);
        checked(items(final).find(v=>v.filter.org$==='I'),rates,byOrg('I'),[wire('I','Y',90)]);
        assert.equal(b.import(final).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        assert.deepEqual(list(b),[wire('H','X',22),wire('I','Y',90)]);
        a.flag('before_write',{table:rates,rewrite:'key',org:'J'});
        a.flag('on_write',{table:rates,deny:true});
        unchanged(a,'T12 editor rollback after confirmed keys',()=>{
            edit(a,rates,entry('H','X'),{1:'K'},{error:/Edit refused/});
        });
        a.resetFlags();
        evidence(a,'T12 handler before write, editor and actual groups only',{assigned,hash:hash(final)});
    });
}

export async function overlap(t) {
    await pair(t,async(a,b)=>{
        a.rows(rates,oldGroup);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        b.rows(rates,[entry('A','Y',25)]);
        const incoming=b.export();
        a.flag('receive',{[rates]:{pending:{action:'ignore'},free:{action:'accept'}}});
        const result=await orderedSQL(a,'T12 T16 T27 editor changes X while import changes Y',
            lab+`SELECT pg_temp.edit_info('test_rates',${json(entry('A','X'))},'{"3":15}');`,
            lab+`SELECT pg_temp.import_message(${a.p},${lit(incoming)});`);
        assert.equal(JSON.parse(result[1]).ignore,1);
        a.resetFlags('receive');
        const winner=[wire('A','X',15),wire('A','Y',20)];
        assert.deepEqual(list(a),winner);
        const correction=a.export();
        checked(first(correction),rates,byOrg('A'),winner);
        assert.equal(b.import(correction).applied,1);
        assert.deepEqual(list(b),winner);
        assert.equal(a.import(b.export()).removed,1);
        a.rows(rates,[entry('A','Y',31)]);
        const next=a.export();
        const [done]=await orderedSQL(b,'T12 T16 editor follows group replacement',
            lab+`SELECT pg_temp.import_message(${b.p},${lit(next)});`,
            lab+`SELECT pg_temp.edit_info('test_rates',${json(entry('A','X'))},'{"3":16}');`);
        assert.equal(JSON.parse(done).applied,1);
        const live=[wire('A','X',16),wire('A','Y',31)];
        assert.deepEqual(list(b),live);
        const final=b.export();
        checked(first(final),rates,byOrg('A'),live);
        const status=a.import(final);
        assert.equal(status.removed,1);
        assert.equal(status.applied,1);
        assert.equal(b.import(a.export()).removed,1);
        assert.deepEqual(list(a),live);
        evidence(a,'T12 T16 T27 no merging of concurrent rows within one logical key',
            {conflicting:hash(incoming),winner:hash(correction),after:hash(final)});
    });
}

const day=(n,month='03',time='00:00:00.000Z')=>'2026-'+month+'-'+String(n).padStart(2,'0')+'T'+time;
const afternoon=(n,month)=>day(n,month,'13:27:01.123Z');
const dated=(n,value,org='A')=>({'-13':afternoon(n),...entry(org,'X',value)});
const expectedDay=(n,value,org='A')=>({period$:day(n),...wire(org,'X',value)});
function slices(e,expected) {
    for (const [i,suffix] of ['first','last'].entries()) {
        const actual=e.sql(`SELECT to_char("period$",'YYYY-MM-DD'),value$::integer FROM test_calendar$slice_${suffix}
            WHERE org$='A' AND key_code$='X';`);
        assert.equal(actual,expected.length?expected[i]:'');
        e.check(`EXISTS(SELECT FROM test_calendar$slice_${suffix} WHERE org$='B' AND value$=40)`);
    }
}
export async function calendar(t) {
    await pair(t,async(a,b)=>{
        const period='test_period',calendar='test_calendar';
        a.rows(calendar,[dated(9,90),dated(3,30),dated(4,40,'B')]);
        a.rows(period,[{'-13':afternoon(2),1:10},{'-13':afternoon(9,'04'),1:20}]);
        const file=a.export();
        const packet=items(file);
        assert.equal(packet.length,4);
        const days=m=>m.items.find(i=>i.type===calendar&&i.filter.org$==='A');
        const month=(m,n)=>m.items.find(i=>i.type===period&&i.filter.period$===day(1,n));
        checked(days(JSON.parse(file)),calendar,byOrg('A'),[expectedDay(3,30),expectedDay(9,90)]);
        for (const [m,v] of [['03',10],['04',20]]) {
            const k={period$:day(1,m)};
            checked(month(JSON.parse(file),m),period,k,[{...k,value$:v}]);
        }
        unchanged(b,'T12 T27 period normalization outside group and month-only key',()=>{
            for (const date of [day(2),day(3)]) b.import(modify(file,m=>{
                const it=month(m,'03');
                it.filter.period$=it.rows[0].period$=date;
            }),{error:/exchange_write_refused/});
            // A time component is valid. The writer stores the day or
            // month, then checks the normalized row against the filter.
            const timed=modify(file,m=>{
                days(m).rows[0].period$=afternoon(3);
                month(m,'03').rows[0].period$=afternoon(18);
            });
            const trial=b.run(`BEGIN;
                SELECT (pg_temp.import_message(${b.p},${lit(timed)})::jsonb->>'applied');
                SELECT count(*) FROM test_calendar WHERE period$='2026-03-03' AND value$=30;
                SELECT count(*) FROM test_period WHERE period$='2026-03-01' AND value$=10;
                ROLLBACK;`);
            assert.deepEqual(trial.split(/\r?\n/),['4','1','1']);
        });
        assert.equal(b.import(file).applied,4);
        assert.equal(a.import(b.export()).removed,4);
        for (const e of [a,b]) slices(e,['2026-03-03|30','2026-03-09|90']);
        a.flag('before_write',{table:calendar,rewrite:'period',date:afternoon(1)});
        edit(a,calendar,dated(9),{'-13':afternoon(7),3:11});
        a.resetFlags();
        edit(a,period,{'-13':afternoon(9,'04')},{'-13':afternoon(22,'05'),1:50});
        const changeset=changes(a,period);
        assert.equal(changeset.length,2);
        assert.deepEqual(changeset.map(r=>r.period$.slice(0,10)).sort(),['2026-04-01','2026-05-01']);
        const second=a.export();
        assert.equal(items(second).length,3);
        checked(days(JSON.parse(second)),calendar,byOrg('A'),[expectedDay(1,11),expectedDay(3,30)]);
        checked(month(JSON.parse(second),'04'),period,{period$:day(1,'04')},[]);
        checked(month(JSON.parse(second),'05'),period,{period$:day(1,'05')},[{period$:day(1,'05'),value$:50}]);
        b.flag('before_write',{table:calendar,rewrite:'period',date:afternoon(9)});
        unchanged(b,'T12 T60 reject duplicate normalized keys from local handler',()=>{
            b.import(second,{error:/exchange_write_refused/});
        });
        b.resetFlags();
        slices(b,['2026-03-03|30','2026-03-09|90']);
        assert.equal(b.import(second).applied,3);
        assert.equal(a.import(b.export()).removed,3);
        for (const e of [a,b]) {
            slices(e,['2026-03-01|11','2026-03-03|30']);
            e.check(`(SELECT count(*)=2 AND sum(value$)=60 FROM test_period)`);
        }
        a.rows(calendar,[dated(1),dated(3)],'delete');
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        for (const e of [a,b]) slices(e,[]);
        evidence(a,'T12 T27 normalized days, month key, real editor moves and first/last slices',
            {first:hash(file),second:hash(second)});
    });
}

// Independent sets exclude the sender from added recipients, without
// cancelling its older change. Exercise a real write on each selection.
export async function registerSender(t) {
    await pair(t,(a,b)=>third(b,async(bc,c)=>{
        const filter=byOrg('A');
        b.rows(rates,oldGroup);
        a.rows(rates,oldGroup);
        const issued=b.export(),firstB=changes(b)[0];
        checked(first(issued),rates,filter,initial);
        assert.equal(firstB.message_no$,1);
        const cases=[
            ['same',{},initial],
            ['value',{rewrite:'value',value:45},[wire('A','X',45),wire('A','Y',45)]],
            ['secondary',{rewrite:'dimension',old:'X',key:'P'},[wire('A','P',22),wire('A','Y',20)]],
            ['one',{rewrite:'one_row',key:'X'},[wire('A','Y',20)]],
            ['empty',{rewrite:'drop'},[]],
            ['extra',{rewrite:'extra_rate',org:'A',key:'Q',value:100},
                [wire('A','Q',100),wire('A','X',22),wire('A','Y',20)]],
        ];
        for (const [name,option,expected] of cases) {
            if (name==='value') a.rows(rates,[entry('A','X',22)]);
            const before=events(b,rates).length;
            const existing=bc.export();
            const old=changes(bc)[0],body=a.export(select(rates,filter));
            assert.equal(old.message_no$,JSON.parse(existing).header.message_no);
            if (name==='same') {
                actor(b,'KeepX');
                b.flag('before_write',{table:rates,rewrite:'one_row',key:'X'});
                unchanged(b,'T25 T60 handler cannot remove a protected key of an identical group',
                    ()=>b.import(body,{error:/exchange_(?:write_refused|access_denied)/}));
                actor(b,'Owner');
            }
            b.flag('before_write',{table:rates,...option});
            const result=b.import(body);
            b.resetFlags();
            assert.deepEqual([result.applied,result.removed],[1,0]);
            assert.deepEqual(list(b),expected);
            const [enter,leave,...rest]=events(b,rates).slice(before);
            assert.deepEqual(rest,[]);
            assert.equal(enter.event,'before_write');
            assert.equal(enter.initial.sender,b.address);
            assert.deepEqual(leave.snapshots.stored_data_rel.toSorted((u,v)=>u.key_code$.localeCompare(v.key_code$)),expected);
            assert.equal(leave.event,'on_write');
            assert.deepEqual(changes(b),[firstB]);
            const [pending]=changes(bc);
            assert.equal(pending.message_no$,null);
            assert.notEqual(pending.change_id$,old.change_id$);
            assert.deepEqual(first(b.export()).rows,expected);
            assert.deepEqual(changes(b),[firstB]);
            assert.equal(b.export({request:null,retry:1}),issued);
            assert.equal(c.import(existing).applied,1);
            assert.equal(bc.import(c.export()).removed,0);
            assert.deepEqual(changes(bc),[pending]);
            evidence(b,'T12 T60 independent set '+name,{previous:first(existing),message:first(body),
                applied:result,rows:expected,peer:firstB,other:pending});
        }
        const [change]=changes(b);
        manual(b,{erase:true,upTo:change.message_no$});
        assert.deepEqual(changes(b),[]);
        assert.equal(b.import(a.export()).applied,1);
        assert.deepEqual(changes(b),[]);
        const key=byOrg('A','Z');
        manual(a,{table:full,keys:[{filter:key}]});
        const empty=a.export(select(full,key));
        checked(first(empty),full,key,[]);
        assert.equal(b.import(empty).applied,1);
        assert.deepEqual(changes(b,full),[]);
        const [out]=changes(bc,full);
        assert.deepEqual([out.node_ref$,out.org$,out.key_code$,out.message_no$],[bc.address,'A','Z',null]);
        checked(first(bc.export(select(full,key))),full,key,[]);
        assert.deepEqual(list(b,full),[]);
        evidence(b,'T12 T60 keyed empty replacement with no physical row',{out,message:first(empty)});
    }));
}
