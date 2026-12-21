import assert from 'node:assert/strict';
import {pair,Endpoint,another,activate,fixture,admin,json,ids} from './lab.mjs';
import {bootstrap} from './publication.mjs';
import {dropTestSchema,lit} from './stand.mjs';
import {closePair,events,evidence,fields,hash,manual,partner,queue,unchanged} from './checks.mjs';
import {findNode,emptyNode} from './node-code.mjs';
import {selectLocal} from './registration.mjs';

const list=e=>JSON.parse(e.sql('SELECT jsonb_object_agg(code$,ref$) FROM exchange_nodes;'));
const mapped=(e,cycle=e.cycle)=>JSON.parse(e.sql(`SELECT jsonb_object_agg(address,node_ref)
    FROM a_exchange_node_map WHERE channel_id=${lit(cycle)} AND plan_type_id=(a_exchange_plan(${e.p})).plan_type_id;`));
const publication=e=>e.sql('SELECT pg_version FROM a_runtime_publication WHERE singleton;');
const pending=e=>['test_partner','manual_item','test_nodes'].flatMap(table=>
    queue(e,table,`node_ref$=${lit(e.address)}`).map(row=>({table,...row})));
const token=e=>({$node:{plan:e.plan,code:'C'}});
const extension=(e,remote)=>JSON.parse(e.value(`a_exchange_extend(${admin},${e.p},${e.remote},
    ${lit(e.cycle)},${remote?json(remote):'NULL'})`));

export async function addNode(t) {
    await pair(t,async(a,b)=>{
        const pg=[publication(a),publication(b)];
        const old=a.cycle;
        const before=list(a);
        assert.deepEqual(before,{MAIN:a.self,SUB:a.address});
        assert.equal(findNode(a,'C'),emptyNode(a.self));
        const historical=partner(a,'Earlier');
        const extra=a.node('C');
        assert.deepEqual(list(a),{...before,C:extra});
        assert.equal(findNode(a,'c '),extra);
        assert.equal(findNode(b,'C'),emptyNode(b.self));
        assert.deepEqual(mapped(a),before);
        assert.deepEqual(queue(a,'test_partner',`node_ref$=${lit(extra)}`),[]);
        const manualItem=a.write('manual_item',fields('Local'));
        const target={table:'manual_item',keys:[{ref:manualItem}],nodes:[extra]};
        unchanged(a,'T03 creation alone does not grant rights for C',()=>{
            manual(a,{...target,error:/exchange_access_denied/});
        });
        const toC=another(a,'C',a.plan,false); // grant separately, reuse the new row
        assert.equal(toC.address,extra);
        assert.equal(toC.state().channel,null);
        const both=partner(a,'Common');
        const start=events(a,'test_partner',both)[0];
        assert.deepEqual(start.initial.recipients.sort(),[a.address,extra].sort());
        assert.deepEqual(queue(a,'manual_item'),[]);
        manual(a,target);
        a.flag('before_write',{table:'test_partner',recipients:[{plan:a.plan,node:a.address,include:false}]});
        const branch=partner(a,'Branch');
        a.resetFlags();
        const beforeAB=pending(a);
        assert.deepEqual(beforeAB.map(q=>q.ref$).sort(),[historical,both].sort());
        assert.deepEqual(pending(toC).map(q=>q.ref$).sort(),[branch,both,manualItem].sort());
        const local=selectLocal(a,1,null,extra);
        assert.deepEqual(local.map(item=>item.ref).sort(),[branch,both,manualItem].sort());
        const marked=pending(toC);
        assert(marked.every(r=>r.message_no$===1&&r.channel_id$===null));
        assert.deepEqual(pending(a),beforeAB);
        const ab=a.export();
        assert.equal(b.import(ab).applied,2);
        assert.equal(a.import(b.export()).removed,2);
        assert.deepEqual(pending(a),[]);
        assert.deepEqual(pending(toC),marked);

        const config={side:'C',peer:a.side,alternate:true};
        const model=await fixture(config);
        const host=bootstrap(t);
        try{
            const c=new Endpoint(t,host,model,config).init();
            activate(toC,c);
            assert.equal(a.cycle,old);
            assert.notEqual(toC.cycle,a.cycle);
            assert.notEqual(c.self,extra);
            const ac=toC.export();
            assert.deepEqual(JSON.parse(ac).items.map(it=>it.change_id).sort(),marked.map(q=>q.change_id$).sort());
            assert.equal(c.import(ac).applied,3);
            assert.equal(toC.import(c.export()).removed,3);
            assert.deepEqual(pending(toC),[]);
            c.check("EXISTS(SELECT FROM test_partner WHERE code$='Branch') AND NOT EXISTS(SELECT FROM test_partner WHERE code$='Earlier')");
            b.check("EXISTS(SELECT FROM test_partner WHERE code$='Earlier') AND NOT EXISTS(SELECT FROM test_partner WHERE code$='Branch')");
            evidence(a,'T03 T32 third recipient after opening',{old,before,extra,beforeAB,marked,local,created:list(a),ab:hash(ab),ac:hash(ac)});

            // A-C is live. This does not add C to the old A-B wire map.
            a.rows('test_nodes',[{1:extra,2:20}]);
            const acHeld=pending(toC);
            assert.equal(acHeld.length,1);
            const deny=label=>unchanged(a,label,()=>a.export({error:/exchange_unmapped_node/}));
            deny('T32 C missing from the original map');
            closePair(a,b,'rotate');
            activate(a,b);
            const onlyOne=a.cycle;
            assert.equal(mapped(a).C,undefined);
            deny('T32 one unilateral description of C');
            const remote=b.node('C');
            b.grant('C');
            assert.notEqual(remote,extra);
            assert.equal(findNode(b,'C'),remote);
            const extA=extension(a),extB=extension(b);
            assert(extA.addresses[a.plan].includes('C')&&extB.addresses[b.plan].includes('C'));
            extension(a,extB);extension(b,extA);
            assert.equal(mapped(a).C,undefined);
            assert.equal(mapped(b).C,undefined);
            deny('T32 extending a type dictionary leaves negotiated addresses unchanged');
            closePair(a,b,'rotate');
            activate(a,b);
            assert.equal(mapped(a).C,extra);
            assert.equal(mapped(b).C,remote);
            assert.deepEqual(mapped(a,old),before);
            assert.equal(mapped(a,onlyOne).C,undefined);
            const mappedPacket=a.export();
            const [item]=JSON.parse(mappedPacket).items;
            assert.deepEqual(item.filter.member$,token(a));
            assert.deepEqual(item.rows[0].member$,token(a));
            assert.equal(b.import(mappedPacket).applied,1);
            assert.equal(a.import(b.export()).removed,1);
            b.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(remote)} AND value$=20)`);
            assert.deepEqual(pending(toC),acHeld);
            assert.equal(c.import(toC.export()).applied,1);
            c.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(c.self)} AND value$=20)`);
            assert.equal(toC.import(c.export()).removed,1);
            assert.deepEqual(pending(toC),[]);

            // B has no channel to C. Removing B's free description while
            // loading cannot turn an archived identity into the next UUID.
            assert.equal(b.remove(b.plan,remote,true),'t');
            const successor=b.node('C');
            assert.notEqual(successor,remote);
            assert.equal(findNode(b,'C'),successor);
            assert.equal(mapped(b).C,remote);
            a.rows('test_nodes',[{1:extra,2:22}]);
            assert.equal(b.import(a.export()).applied,1);
            b.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(remote)} AND value$=22)
                AND NOT EXISTS(SELECT FROM test_nodes WHERE member$=${lit(successor)})`);
            assert.equal(a.import(b.export()).removed,1);
            b.rows('test_nodes',[{1:successor,2:99}]);
            unchanged(b,'T32 replacement code is not an agreed UUID',()=>b.export({error:/exchange_unmapped_node/}));
            assert.deepEqual([publication(a),publication(b)],pg);
            evidence(a,'T03 T32 C in a value and the boundary of extend',{pg,old,onlyOne,cycle:a.cycle,
                c:toC.cycle,extra,remote,successor,wire:item,atA:mapped(a),atB:mapped(b),queue:pending(toC)});
        }finally{dropTestSchema(t,host);}
    });
}

export async function renamePeer(t) {
    await pair(t,async(a,b)=>{
        const old=a.cycle;
        partner(a,'Archive');
        const ab=a.export();
        assert.equal(b.import(ab).applied,1);
        const ba=b.export();
        assert.equal(a.import(ba).removed,1);
        const saved=partner(a,'Pending');
        const identity=a.address;
        const map=mapped(a);
        const retained=()=>a.sql(`SELECT jsonb_agg(to_jsonb(f) ORDER BY f.outgoing,f.number)
            FROM a_exchange_fingerprint f WHERE channel_id=${lit(old)};`);
        const fingerprints=retained();
        assert.equal(JSON.parse(fingerprints).length,2);
        closePair(a,b);
        assert.equal(pending(a)[0].channel_id$,null);
        const revision=(e,id)=>({'-1':id,'-16':Number(e.sql(`SELECT version$ FROM exchange_nodes WHERE ref$=${lit(id)};`))});
        assert.equal(a.node('EAST',a.plan,revision(a,identity)),identity);
        assert.equal(findNode(a,'SUB'),emptyNode(a.self));
        assert.equal(findNode(a,'EAST'),identity);
        const east=another(a,'EAST',a.plan,false);
        assert.equal(east.address,identity);
        ids(east,b);
        const setup=(e,action,offer)=>`a_exchange_setup(${admin},${e.p},${e.remote},
            ${lit(e.cycle)},${lit(e.op)},${lit(action)},${offer?json(offer):'NULL'})`;
        // Roll back the mismatched offers. There is no valid reciprocal
        // receipt with which to finish even a coordinated cancellation.
        const offered=JSON.parse(b.run(`BEGIN; SELECT ${setup(b,'offer')}; ROLLBACK;`));
        assert.equal(offered.from,'SUB');
        unchanged(a,'T32 unilateral rename cannot bind a new channel',()=>{
            a.run(`BEGIN; SELECT ${setup(east,'offer')}; SELECT ${setup(east,'agree',offered)}; ROLLBACK;`,
                {error:/exchange_contract_mismatch/});
        });
        assert.equal(b.node('EAST',b.plan,revision(b,b.self)),b.self);
        b.side='EAST';
        const channel=activate(east,b);
        assert.notEqual(channel,old);
        assert.deepEqual(mapped(a,old),map);
        assert.deepEqual(mapped(east),{MAIN:a.self,EAST:identity});
        unchanged(a,'T32 previous sender is no longer current',()=>east.import(ba,{error:/exchange_address_mismatch/}));
        unchanged(b,'T32 file from closed cycle cannot address a renamed recipient',()=>{
            b.import(ab,{error:/exchange_wrong_channel/});
        });
        assert.equal(retained(),fingerprints);
        assert.equal(pending(east)[0].ref$,saved);
        const next=east.export();
        const {header,items}=JSON.parse(next);
        assert.equal(header.to,'EAST');
        assert.equal(header.message_no,1);
        assert.deepEqual(items.map(it=>it.ref),[saved]);
        assert.equal(b.import(next).applied,1);
        assert.equal(east.import(b.export()).removed,1);
        assert.deepEqual(pending(east),[]);
        b.check(`(SELECT count(*)=2 FROM test_partner WHERE code$ IN ('Pending','Archive'))`);
        assert.equal(retained(),fingerprints);
        evidence(a,'T32 rename after bilateral close with old archive and queued data',
            {old,channel,map,newMap:mapped(east),original:hash(ab),next:hash(next),fingerprints:hash(fingerprints)});
    });
}
