import assert from 'node:assert/strict';
import {lit} from './stand.mjs';
import {pair,third,another,activate} from './lab.mjs';
import {partner,fields,queue,byRef,rowFor,events,manual,pick,convert,unchanged,hash,evidence,closePair,
    noRight,grantRight} from './checks.mjs';

const table='test_partner';
const present=(e,x)=>e.value(`EXISTS(SELECT FROM test_partner WHERE ref$=${lit(x)})`)==='t';
const pickOne=ref=>({filter:pick(table,ref)});
function send(from,to,ref,result) {
    const payload=from.export(pickOne(ref));
    const [item,...other]=JSON.parse(payload).items;
    assert.deepEqual(other,[]);
    assert.equal(item.ref,ref);
    assert.equal(to.import(payload)[result],1);
    assert.equal(from.import(to.export({filter:pick('manual_item')})).removed,1);
    return item;
}

export async function ring(t) {
    await pair(t,(a,b)=>third(b,async(bc,c)=>{
        const x=partner(a,'Ring'),y=convert(b,table,x),z=convert(c,table,x);
        partner(a,'Ring','Marked',x,true,{'-9':true});
        for (const [from,to,ref] of [[a,b,x],[bc,c,y]]) {
            const marked=send(from,to,ref,'applied');
            assert.equal(marked.data.is_deleted$,true);
            to.check(`(SELECT is_deleted$ FROM test_partner WHERE ref$=${lit(convert(to,table,ref))})`);
        }
        const ac=another(a,c.side),ca=another(c,a.side);
        activate(ac,ca);
        a.flag('before_delete',{table,ref:x,recipients:[{node:ac.address,plan:a.plan,include:false}]});
        assert.equal(a.remove(table,x),'t');
        a.resetFlags();
        const outcome=[];
        for (const [from,to,ref,status] of [[a,b,x,'deleted'],[bc,c,y,'deleted'],[ca,ac,z,'deleted_noop']]) {
            const there=convert(to,table,ref);
            assert.deepEqual(byRef(from,ref).map(r=>r.node_ref$),[from.address]);
            const before=events(to,table,there);
            const packet=send(from,to,ref,status);
            assert.equal(packet.kind,'deletion');
            const after=events(to,table,there);
            if (status==='deleted_noop') assert.deepEqual(after,before);
            else {
                const handlers=after.slice(before.length);
                assert.deepEqual(handlers.map(r=>r.event),['before_delete','on_delete']);
                assert(handlers.every(r=>r.initial.sender===to.address&&r.initial.load_mode));
            }
            assert(!present(to,there));
            outcome.push([from.side,to.side,status,packet.change_id]);
        }
        for (const e of [a,b,c]) assert.deepEqual(queue(e,table),[]);
        assert.equal(JSON.parse(a.export()).items.length,0);
        evidence(a,'T13 mark, physical removal, real transit and termination around a ring',{outcome});
    }));
}

export async function residual(t) {
    await pair(t,(a,b)=>third(b,async(bc,c)=>{
        const x=partner(a,'Lost'),y=convert(b,table,x),z=convert(c,table,x);
        c.flag('before_write',{table,recipients:[{clear:true}]});
        partner(c,'Lost','Remaining',z);
        c.resetFlags();
        assert.equal(a.remove(table,x,true),'t');
        assert(!present(b,y));
        assert.equal(send(a,b,x,'deleted_noop').kind,'deletion');
        assert.deepEqual(events(b,table,y),[]);
        for (const e of [a,b,c]) assert.deepEqual(queue(e,table),[]);
        assert(present(c,z));
        // No implicit traversal, arbitration or repair at B. The application
        // can explicitly register the deletion on its link to C.
        assert.deepEqual(JSON.parse(bc.export()).items,[]);
        assert(present(c,z));
        const change={table,keys:[{ref:y}]};
        for (const right of ['absent','record']) {
            noRight(bc,right);
            unchanged(b,'T13 T39 residual needs '+right,
                ()=>manual(bc,{...change,error:/exchange_access_denied/}));
            grantRight(bc,right);
        }
        manual(bc,change);
        assert.deepEqual(byRef(b,y).map(q=>q.node_ref$),[bc.address]);
        const correction=send(bc,c,y,'deleted');
        assert.equal(correction.kind,'deletion');
        assert(!present(c,z));
        for (const e of [a,b,c]) assert.deepEqual(queue(e,table),[]);
        assert.equal(JSON.parse(c.export()).items.length,0);
        evidence(b,'T13 C retained X after ACK until B explicitly registered that deletion',
            {source:x,via:y,target:z,correction:hash(correction)});
    }));
}

export async function settlement(t) {
    await pair(t,async(a,b)=>{
        const x=partner(a,'X','1'),bx=convert(b,table,x);
        partner(b,'X','2',bx);
        a.flag('receive',{[table]:{action:'ignore',send_back:true}});
        const inbound=a.import(b.export());
        assert.deepEqual([inbound.ignore,inbound.send_back],[1,1]);
        assert.equal(b.import(a.export({filter:pick('manual_item')})).removed,1);
        assert.equal(a.import(b.export()).ack,1);
        const pending=rowFor(a,x);
        assert.equal(pending.message_no$,null);
        assert.deepEqual(byRef(b,bx),[]);
        const {op}=closePair(a,b,'disconnect');
        for (const e of [a,b]) assert.equal(e.state().state,'closed');
        assert.deepEqual(rowFor(a,x),{...pending,channel_id$:null});
        a.check(`(SELECT description$='1' FROM test_partner WHERE ref$=${lit(x)})`);
        b.check(`(SELECT description$='2' FROM test_partner WHERE ref$=${lit(bx)})`);
        // Change records are managed even while the transport is disconnected.
        manual(a,{table,keys:[{ref:x}],erase:true});
        assert.deepEqual(queue(a,table),[]);
        evidence(a,'T24 T52 closure with different data and a locally removable registration',
            {pending,inbound,op});
    });
}

export async function families(t) {
    await pair(t,async(a,b)=>{
        for (const loading of [false,true]) {
            const code=loading?'Load':'Ordinary';
            const x=partner(a,code);
            const folder='test_folder';
            const f=a.write(folder,fields(code+'Group','G',undefined,{'-7':true,'-8':x}));
            const i=a.write(folder,fields(code+'Item','I',undefined,{'-6':f,'-7':false,'-8':x}));
            a.rows('test_sort',[{1:code,2:x,3:'A',4:10}]);
            assert.equal(b.import(a.export()).applied,4);
            assert.equal(a.import(b.export()).removed,4);
            if (!loading) {
                a.flag('on_delete',{table,ref:x,deny:true});
                unchanged(a,'T13 cascades rolled back on owner refusal',()=>{
                    a.refuse(`pg_temp.delete_obj('test_partner',${lit(x)},false)`,/Fixture refused change/);
                });
                a.resetFlags();
            }
            assert.equal(a.remove(table,x,loading),'t');
            const payload=a.export();
            const items=JSON.parse(payload).items;
            assert.deepEqual(items.filter(r=>r.kind==='deletion').map(r=>r.ref).sort(),loading?[x]:[f,i,x].sort());
            assert.deepEqual(items.filter(r=>r.type==='test_sort').map(r=>r.rows),loading?[]:[[]]);
            if (!loading) {
                b.flag('on_delete',{table,ref:convert(b,table,x),deny:true});
                unchanged(b,'T09 T13 receiver rollback after group cleanup and hierarchy',()=>{
                    b.import(payload,{error:/exchange_delete_refused/});
                });
                b.resetFlags();
            }
            const actual=b.import(payload);
            assert.equal(actual.deleted,loading?1:3);
            assert.equal(actual.applied,loading?0:1);
            assert.equal(a.import(b.export()).removed,items.length);
            for (const e of [a,b]) {
                const ref=convert(e,table,x);
                assert(!present(e,ref));
                e.check(`(SELECT count(*)=${loading?2:0} FROM test_folder WHERE owner$=${lit(ref)}) AND
                    (SELECT count(*)=${loading?1:0} FROM test_sort WHERE partner$=${lit(ref)})`);
                for (const id of [i,f]) assert.equal(events(e,folder,convert(e,folder,id),'on_delete').length,loading?0:1);
                for (const type of [table,folder,'test_sort']) assert.deepEqual(queue(e,type),[]);
            }
            evidence(a,'T13 hierarchy, owner and master '+code,{actual,body:hash(payload)});
        }
    });
}
