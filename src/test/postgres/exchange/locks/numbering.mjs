import assert from 'node:assert/strict';
import {modes} from './controls.mjs';
import {withClients} from './probe.mjs';
import {numberingModel} from './number-model.mjs';
import {driver,op,ok,failure,update} from './number-driver.mjs';

const duplicate=/already in use within its numbering series/;
const prefix={prefix:'TS-',width:4};
const catalog=(fields={},opt={})=>op('test_partner',{description:'seed',...fields},opt);
const manual=code=>op('manual_item',{code});
const owned=(owner,opt={})=>op('probe_owner',{owner},opt);
const date=(month,day=11,year=2028)=>year+'-'+String(month).padStart(2,'0')+'-'+day+'T00:00:00.000Z';
const doc=(side,month,code=0)=>op('probe_'+side,{date:date(month),code});

async function n01n02(d,peer,e){
    const {one,duel}=d;
    let first=await one(catalog({},prefix),'TS-0001');
    let second=await one(catalog(),'TS-0002');
    if(peer){
        assert.equal(peer.import(e.export()).applied,2);
        assert.equal(e.import(peer.export()).removed,2);
    }
    for(const commit of [false,true]){
        const [a,b,after]=await duel('N01.auto',catalog(update(first,{description:'First',code:first.saved.code$})),
            catalog(update(second,{description:'Second',code:second.saved.code$+'  '})),commit,'P');
        ok(a,'TS-0001');ok(b,'TS-0002');
        assert.equal(a.before,1);assert.equal(b.before,1);
        assert.equal(a.saved.description$,'First');
        assert.equal(b.saved.description$,'Second');
        if(commit)first=a;
        second=b;
        assert.deepEqual(after.queue??[],peer?(commit?[first.ref,second.ref]:[second.ref]).sort():[]);
        const m=commit?'S':'T';
        const [c,f]=await duel('N02.different',manual(m+'0'),manual(m+'1'),commit,'P');
        ok(c,m+'0');ok(f,m+'1');
        const [g,h]=await duel('N02.same',manual(m+'2'),manual(m+'2    '),commit,'W');
        ok(g,m+'2');
        if(commit)failure(h,duplicate);else ok(h,m+'2');
        await one(manual(m+'2'),duplicate);
    }
    const next=await one(catalog(),'TS-0003');
    if(peer){
        assert.equal(peer.import(e.export()).applied,3);
        assert.equal(e.import(peer.export()).removed,3);
    }
    await d.audit();
    return [first,second,next];
}

export async function numbering(t,out,{observe,quick}){
    await modes(t,false,false,async(e,peer,label)=>{
        await withClients(e,3,async(...clients)=>{
            const d=await driver(clients,out,label,observe);
            const objects=await n01n02(d,peer,e);
            if(!quick && label==='plain')await scopes(d,objects);
            if(!quick && peer)await queuedNumbers(d,peer,e);
        });
    },{transform:numberingModel});
}

async function scopes({one,duel,audit},[a,b,c]){
    const [l,r]=await duel('N03.default',catalog(update(a,{description:'without code'})),catalog(),true,'W');
    ok(l,'TS-0004');ok(r,'TS-0005');
    for(const commit of [true,false]){
        const base=commit?1:7;
        const [u,v]=await duel('N03.shared',doc('left',base),doc('right',base),commit,'W');
        ok(u,1);ok(v,commit?2:1);
        await one(doc('right',base),commit?3:2);
        const [m,n]=await duel('N03.explicit',doc('left',base+1,1),doc('right',base+1),commit,'W');
        ok(m,1);ok(n,commit?2:1);
        await one(doc('left',base+1),commit?3:2);
        const [o,p]=await duel('N03.auto',doc('left',base+2),doc('right',base+2,1),commit,'W');
        ok(o,1);
        if(commit)failure(p,duplicate);else ok(p,1);
        await one(doc('left',base+2),2);
        const top=await one(doc('right',base+3,8),8);
        const [del,after]=await duel('N03.delete',op('probe_right',{ref:top.ref},{},true),doc('left',base+3),commit,'W');
        assert.equal(del.saved,null);ok(after,commit?1:9);
        await one(doc('right',base+3),commit?2:10);
        const max=await one(doc('left',base+4,8),8);
        const [edit,next]=await duel('N03.change',op('probe_left',update(max,{code:4,date:date(base+4)})),
            doc('right',base+4),commit,'W');
        ok(edit,4);ok(next,commit?5:9);
        await one(doc('right',base+4),commit?6:10);
        const prefix={prefix:commit?'PA-':'PB-',width:3};
        const [s,t]=await duel('N03.prefix',catalog({},prefix),catalog({},prefix),commit,'W');
        ok(s,prefix.prefix+'001');ok(t,prefix.prefix+(commit?'002':'001'));
        await one(catalog({},prefix),prefix.prefix+(commit?'003':'002'));
    }
    await one(catalog({code:'EDGE-99'}),'EDGE-99');
    await one(catalog({},{prefix:'EDGE-',width:2}),/series is full/);
    await one(catalog({},{prefix:'EDGE-',width:3}),'EDGE-001');
    await one(catalog({},{prefix:'W'.repeat(100),width:1}),/must fit/);
    await one(manual('   '),'');
    await one(manual(''),'');
    // Two distinct dates in different months of a single series. User handlers active.
    const [jan,feb]=await duel('N04.period',doc('left',6),doc('right',12),true,'P');
    ok(jan,1);ok(feb,1);
    const [lhs,rhs]=await duel('N04.series',doc('right',6),catalog({},prefix),true,'P');
    ok(lhs,2);ok(rhs,'TS-0006');
    const [mv1,mv2]=await duel('N04.dates',op('probe_left',update(jan,{date:date(6),code:1}),{date:date(12,12,2030)}),
        op('probe_right',{date:date(12,14,2030)}),true,'W');
    ok(mv1,1);ok(mv2,2);
    assert.equal(mv1.index.scope_key,'2030-12-01');
    await one(doc('left',6),3);

    const parents=[];
    for(const code of ['A01','B01'])parents.push(await one(op('probe_parent',{is_group:true,code}),code));
    const [from,to]=parents.map(x=>x.ref);
    const child=(p,fields={},opt=prefix)=>op('probe_parent',{parent:p,...fields},opt);
    const [x,y]=await duel('N04.parent',child(from),child(to),true,'P');
    ok(x,'TS-0001');ok(y,'TS-0001');
    const y2=await one(child(to),'TS-0002');
    const [p,q]=await duel('N04.parent-move',child(to,update(x,{code:'TS-0003'}),{}),
        child(from,update(y2,{code:'TS-0002'}),{}),true);
    assert.equal(p.index.scope_key,to);assert.equal(q.index.scope_key,from);
    await one(child(from),'TS-0003');
    await one(child(to),'TS-0004');
    const [o1,o2]=await duel('N04.owner',owned(a.ref,prefix),owned(b.ref,prefix),true,'P');
    ok(o1,'TS-0001');ok(o2,'TS-0001');
    const extra=await one(owned(a.ref,prefix),'TS-0002');
    const [transfer,taken]=await duel('N04.handler',owned(a.ref,{...prefix,owner:c.ref}),owned(c.ref,prefix),true,'W');
    ok(transfer,'TS-0003');ok(taken,'TS-0004');
    assert.equal(transfer.index.scope_key,c.ref);
    await one(owned(a.ref,prefix),'TS-0003');
    await one(owned(c.ref,prefix),'TS-0005');
    const [g,h]=await duel('N04.owner-move',op('probe_owner',update(extra,{owner:b.ref,code:'TS-0002'})),
        op('probe_owner',update(o2,{owner:a.ref,code:'TS-0005'})),true);
    assert.equal(g.index.scope_key,b.ref);assert.equal(h.index.scope_key,a.ref);
    await one(owned(a.ref,prefix),'TS-0006');
    await one(owned(b.ref,prefix),'TS-0003');
    await one(owned(b.ref,{...prefix,owner:c.ref}),duplicate);
    await one(owned(b.ref,prefix),'TS-0004');
    const [mv,other]=await duel('N04.rollback',op('probe_owner',update(g,{owner:a.ref,code:'TS-0002'})),
        op('probe_owner',update(h,{owner:b.ref,code:'TS-0005'})),false);
    assert.equal(mv.index.scope_key,a.ref);assert.equal(other.index.scope_key,b.ref);
    await one(owned(a.ref,prefix),'TS-0007');
    await one(owned(b.ref,prefix),'TS-0006');
    const [picked,conflict]=await duel('N04.handler-code',catalog({code:'unrelated'},{assign:'edited'}),
        catalog({code:'edited '}),true,'W');
    ok(picked,'edited');failure(conflict,duplicate);
    await audit();
}

async function queuedNumbers({one,duel,audit},peer,e){
    const [cancelled,explicit,q1]=await duel('N03.active.rollback',catalog(),catalog({code:'TS-0004'}),false,'W');
    ok(cancelled,'TS-0004');ok(explicit,'TS-0004');
    assert.deepEqual(q1.queue,[explicit.ref]);
    const [given,auto,q2]=await duel('N03.active.explicit',catalog({code:'TS-0005'}),catalog(),true,'W');
    ok(given,'TS-0005');ok(auto,'TS-0006');
    assert.deepEqual(q2.queue,[explicit.ref,given.ref,auto.ref].sort());
    assert.equal(peer.import(e.export()).applied,3);
    assert.equal(e.import(peer.export()).removed,3);
    const [removed,recycled,q3]=await duel('N03.active.max',op('test_partner',{ref:auto.ref},{},true),catalog(),true,'W');
    assert.equal(removed.saved,null);ok(recycled,'TS-0006');
    assert.deepEqual(q3.queue,[auto.ref,recycled.ref].sort());
    const seven=await one(catalog(),'TS-0007');
    const deletion=e.export();
    const reply=peer.import(deletion);
    assert.deepEqual([reply.applied,reply.deleted],[2,1]);
    assert.equal(e.import(peer.export()).removed,3);
    assert.deepEqual((await audit()).queue,[]);
    peer.check(`(SELECT count(*)=1 FROM test_partner WHERE code$='TS-0006')
        AND (SELECT count(*)=1 FROM test_partner WHERE code$='${seven.saved.code$}')`);
}
