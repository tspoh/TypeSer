import assert from 'node:assert/strict';
import {another,json,pair} from './lab.mjs';
import {lit} from './stand.mjs';
import {events,evidence,manual,queue,unchanged} from './checks.mjs';
import {modify} from './boundary.mjs';
import {entry,rates,select} from './groups.mjs';
import {balance,docFields,document,element,pending,pickSets,prices,records,salesRow,stock,there} from './sets.mjs';

// A sequence is observable even if the caller rolled back the entire
// write. A failed replacement must have reached BeforeWrite exactly once.
const calls=e=>Number(e.sql('SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM fixture_witness;'));
const skip=(e,table)=>e.flag('receive',{[table]:{free:{action:'ignore'},pending:{action:'ignore'}}});
const regs=e=>Object.fromEntries(queue(e,rates,`node_ref$=${lit(e.address)}`).map(q=>[q.org$,q.message_no$]));
const current=e=>JSON.parse(e.sql(`SELECT jsonb_agg(jsonb_build_array(org$||key_code$,value$)
    ORDER BY org$,key_code$) FROM test_rates;`));
const keyed=([id,n])=>entry(id[0],id[1],n);
const original=[['AX',10],['AY',20],['BX',30]];
export async function setWrite(t) {
    await pair(t,(a,b)=>{
        const c=another(b,'C'),selection=select(rates,{org$:'A'});
        b.numbers('next');
        a.rows(rates,original.map(keyed));
        b.rows(rates,original.map(keyed));
        for (const kind of ['plain','foreign','duplicate','foreignignore','duplicateignore','swap']) {
            const foreign=kind.startsWith('foreign'),duplicate=kind.startsWith('duplicate');
            const ignored=kind.endsWith('ignore');
            const file=modify(a.export(selection),(m,h,{rows})=>{
                if (foreign) rows[1].org$='Q';
                if (duplicate) rows[1].key_code$='X';
                if (kind==='swap') [rows[0].key_code$,rows[1].key_code$]=['Y','X'];
            });
            const packet=JSON.parse(file);
            assert.equal(packet.items.length,1);
            const n=packet.header.message_no;
            assert.equal(JSON.parse(b.export(selection)).header.message_no,n);
            assert.deepEqual(current(b),original);
            const prior=regs(b);
            assert.deepEqual(prior,{A:n,B:null});
            const start=events(b,rates).length;
            const opt={table:rates,trace_load:true};
            let fails=0;
            if (ignored) skip(b,rates);
            else if (foreign||duplicate) {
                b.flag('before_write',opt);
                const seq=calls(b);
                unchanged(b,'T12 T61 rollback after BeforeWrite '+kind,()=>{
                    b.import(file,{numbers:'next',remove:false,error:/exchange_write_refused/});
                });
                fails=calls(b)-seq;
                assert.equal(fails,1);
                assert.equal(events(b,rates).length,start);
                assert.deepEqual(regs(b),prior);
                // Same bytes and number. Only the configuration's handler changes.
                Object.assign(opt,foreign?{rewrite:'key',org:'A'}:{rewrite:'repair_code',code:'Z',value:20});
            }
            b.flag('before_write',opt);
            const seq=calls(b);
            const state=b.import(file,{numbers:'next',remove:false});
            assert.equal(state.number,n);
            assert.equal(state.applied,Number(!ignored));
            assert.equal(state.ignore,Number(ignored));
            assert.equal(calls(b)-seq,Number(!ignored));
            const journal=events(b,rates).slice(start);
            assert.deepEqual(journal.map(r=>r.event),ignored?[]:['before_write','on_write']);
            const want=kind==='duplicate'?[['AX',10],['AZ',20],['BX',30]]:
                kind==='swap'?[['AX',20],['AY',10],['BX',30]]:original;
            const final=current(b),after=regs(b),third=regs(c);
            assert.deepEqual(final,want);
            assert.deepEqual(after,prior);
            assert.deepEqual(third,{A:null,B:null});
            b.resetFlags();
            manual(b,{erase:true,upTo:n});
            const ack=regs(b);
            assert.deepEqual(ack,{B:null});
            assert.deepEqual(regs(c),third);
            evidence(b,'T12 T60 T61 group at decision and write',{kind,packet,prior,fails,state,journal,final,after,third,ack});
            if (kind==='duplicate') b.rows(rates,[entry('A','Z')],'delete');
            b.rows(rates,original.map(keyed));
            manual(b,{table:rates,keys:[{filter:{org$:'A'}}]});
        }
    });
}

const empty=ref=>'00000000-0000-0000-0000-00000000'+ref.slice(-4);
const amounts=(e,table,recorder)=>records(e,table,recorder).map(r=>r.value$);
const two=(d,v,article)=>[balance(d,v,article+'1'),balance(d,v+2,article+'2',2)];
function verifyRows(journal,recorder,addresses,kind,other,typed=false) {
    const loading=!kind.endsWith('regular');
    assert.deepEqual(journal.map(r=>[r.event,r.load_mode,r.recorder]),
        [['before_write',loading,recorder],['on_write',loading,recorder]]);
    const [before,after]=journal;
    // In load mode the typed wrapper encodes a typed empty reference as JSON null in
    // original_keys. The actual candidate relation always has the UUID.
    assert.deepEqual(before.original_keys.map(k=>k['-14']),typed?[null,null]:addresses);
    if (typed) assert.deepEqual(addresses,[empty(recorder),empty(recorder)]);
    const candidates=before.snapshots.candidate_data_rel.toSorted((a,b)=>a.rn$-b.rn$);
    const refs=candidates.map(r=>r.recorder$);
    assert.deepEqual(refs,kind==='setother'?[recorder,other]:
        kind==='setempty'?[recorder,empty(recorder)]:addresses);
    assert.deepEqual(after.snapshots.stored_data_rel.map(r=>r.recorder$),[recorder,recorder]);
}
function rewrite(e,table,kind,y) {
    if (kind==='setother'||kind==='setempty') e.flag('before_write',
        {table,rewrite:'row_recorder',recorder:kind==='setother'?y:empty(y)});
}

export async function movementRows(t) {
    await pair(t,(a,b)=>{
        b.numbers('next');
        const d=document(a,'ONE'),other=document(a,'TWO'),x=there(b,d),y=there(b,other);
        assert.equal(b.import(a.export()).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        a.sets(stock,d,two(d,10,'A'));
        a.sets(stock,other,two(other,20,'B'));
        b.sets(stock,y,two(y,20,'B'));
        for (const kind of ['plain','foreign','foreignmix','blank','setother','setempty','foreignignore']) {
            b.sets(stock,x,two(x,10,'A'));
            const own=JSON.parse(b.export(pickSets(x,stock))).header.message_no;
            const old=pending(b,stock,y),initial=records(b,stock,y);
            assert.equal(old.message_no$,null);
            assert.equal(pending(b,stock,x).message_no$,own);
            const refs=kind.startsWith('foreign')?[other,kind==='foreignmix'?d:other]:
                kind==='blank'?[empty(d),empty(d)]:[d,d];
            const send=a.export(pickSets(d,stock));
            const file=modify(send,(m,h,{rows})=>rows.forEach((r,i)=>{
                r.recorder$=refs[i];
                r.value$=80+2*i;
            }));
            assert.equal(element(file,stock).recorder,d);
            const ignored=kind==='foreignignore';
            if (ignored) skip(b,stock);
            rewrite(b,stock,kind,y);
            const offset=events(b,stock).length;
            const state=b.import(file,{numbers:'next',remove:false});
            const journal=events(b,stock).slice(offset);
            assert.equal(state.ignore,Number(ignored));
            assert.equal(state.applied,Number(!ignored));
            if (ignored) assert.deepEqual(journal,[]);
            else verifyRows(journal,x,refs.map(ref=>there(b,ref)),kind,y);
            const saved=[amounts(b,stock,x),amounts(b,stock,y)];
            assert.deepEqual(saved,[ignored?[10,12]:[80,82],[20,22]]);
            assert.deepEqual(records(b,stock,y),initial);
            const remaining=pending(b,stock,x);
            if (ignored) assert.equal(remaining.message_no$,own);
            else assert.equal(remaining,undefined);
            assert.deepEqual(pending(b,stock,y),old);
            b.resetFlags();
            manual(b,{erase:true,upTo:own});
            assert.equal(pending(b,stock,x),undefined);
            assert.deepEqual(pending(b,stock,y),old);
            evidence(b,'T14 T26 recorder from set after BeforeWrite',
                {kind,packet:JSON.parse(file),state,own,remaining,old,journal,saved});
        }
    });
}

// No envelope or exchange address. Both entry points use the same writer.
export function directRecorder(e,planned,helpers,hasEvents=true) {
    const submit=(expr,error)=>e.sql(helpers+'SELECT '+expr+';',error?{error}:undefined);
    const create=code=>submit(`pg_temp.write_obj('test_document',${json(docFields(code))})`);
    const x=create('WR1'),y=create('WR2');
    for (const [table,make] of [[stock,balance],['test_sales',salesRow],
        ['test_prices',(ref,v,code,n)=>prices(ref,v,19,n,code)]]) {
        const rows=(d,v,tag)=>[make(d,v,tag+'1',1),make(d,v+2,tag+'2',2)];
        const write=(ref,set,loading=true,mode='replace')=>
            `pg_temp.movements(${lit(table)},${lit(ref)},${json(set)},${lit(mode)},${loading})`;
        submit(write(y,rows(y,20,'B'),false));
        const prior=records(e,table,y);
        const trace=[];
        for (const kind of hasEvents?['plain','foreign','blank','setother','setempty','foreignappend','blankappend',
            'foreignregular','blankregular']:['foreign','blank']) {
            submit(write(x,rows(x,10,'A'),false));
            const ref=kind.startsWith('foreign')?y:kind.startsWith('blank')?empty(y):x;
            const before=events(e,table).length;
            rewrite(e,table,kind,y);
            const set=rows(ref,80,'A'),append=kind.endsWith('append'),regular=kind.endsWith('regular');
            if (append) {
                e.flag('before_write',{table,trace_load:true});
                const seq=calls(e);
                submit(write(x,set,true,'append'),/cannot be performed during data loading/);
                assert.equal(calls(e)-seq,1);
            } else if (regular) {
                const result=JSON.parse(submit(write(x,set,false)));
                assert.deepEqual(result.map(r=>[r['-14'],r['-12'],r['2']]),[[x,1,80],[x,2,82]]);
            } else if (kind==='blank') {
                const records=set.map((r,i)=>`jsonb_populate_record(NULL::${table},${json({
                    recorder$:ref,rn$:i+1,active$:true,period$:r['-13'],article$:r[1],value$:r[2],
                    ...table===stock?{is_debit$:true}:{}
                })})`);
                e.sql(helpers+`DO $typed$
                DECLARE res a_result:=(false,'{}',false)::a_result; v ${table}[]:=ARRAY[${records.join(',')}];
                BEGIN
                    CALL a_call_save_register_set(pg_temp.lab_ctx(),res,${lit(x)},v,'replace',NULL,true);
                    ASSERT NOT res.failed AND array_length(v,1)=2 AND v[1].recorder$=${lit(x)} AND v[2].recorder$=${lit(x)};
                END $typed$;`);
            } else submit(write(x,set));
            const journal=events(e,table).slice(before);
            if (append||!hasEvents) assert.deepEqual(journal,[]);
            else verifyRows(journal,x,[ref,ref],kind,y,kind==='blank');
            const saved=[amounts(e,table,x),amounts(e,table,y)];
            assert.deepEqual(saved,[append?[10,12]:[80,82],[20,22]]);
            assert.deepEqual(records(e,table,y),prior);
            e.resetFlags();
            trace.push({kind,saved,journal});
        }
        evidence(e,'Direct register-set recorder from filter',{planned,hasEvents,table,x,y,trace});
    }
}
