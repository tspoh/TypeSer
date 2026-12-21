import assert from 'node:assert/strict';
import {pair,fixture,activate,ids,lab,json} from './lab.mjs';
import {bootstrap,at,publication} from './publication.mjs';
import {lit,dropTestSchema} from './stand.mjs';
import {evidence,hash,partner,events,queue,unchanged,closePair,secondUser} from './checks.mjs';
import {orderedSQL} from './races.mjs';
import {modify} from './boundary.mjs';

const self=e=>e.value(`a_exchange_this_node(${e.p})`);
const blank=e=>'00000000-0000-0000-0000-00000000'+e.self.slice(-4);
const update=(ref,code,other={})=>({'-1':ref,'-3':code,...other});
const mark=(e,ref,code)=>e.write(e.plan,update(ref,code,{'-9':true}),true);
const dependencies=(e,node)=>JSON.parse(e.value(`(SELECT coalesce(jsonb_agg(to_jsonb(h)),'[]')
    FROM a_find_references(${lit(node)}::uuid) h)`));
const marked=(e,ref,dry=true)=>JSON.parse(e.value(`pg_temp.marked(${lit(ref)},${dry})`))[0];
const erase=(e,ref,load=false)=>`pg_temp.delete_obj(${e.p},${lit(ref)},${load})`;
const assign=(e,ref,code,other,load)=>`pg_temp.write_obj(${e.p},${json(update(ref,code,other))},${load})`;
const node=(e,code)=>({$node:{plan:e.plan,code}});
const empty=e=>({$node:{plan:e.plan,$empty:true}});
const clear=(e,id)=>e.check(`NOT EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(id)})
    AND EXISTS(SELECT FROM a_exchange_peer WHERE state='retired' AND node_ref=${lit(id)})`);
function paired(a,b,code) {
    const refs=[a,b].map(e=>{
        const ref=e.node(code,e.plan,{'-9':true});
        e.grant(code);
        return ref;
    });
    assert.notEqual(refs[0],refs[1]);
    return refs;
}

export async function masters(t) {
    for (const reverse of [false,true]) await pair(t,async(a,b)=>{
        const names=reverse?['N2','N1']:['N1','N2'];
        const [x,bx]=paired(a,b,names[0]),[y,by]=paired(a,b,names[1]);
        ids(a,b);
        let aa=a.setup('offer'),bb=b.setup('offer');
        const ambiguity=JSON.parse(bb);
        ambiguity.addresses[a.plan].push(names[0]);
        unchanged(a,'T32 ambiguous third mapping',()=>a.setup('agree',JSON.stringify(ambiguity),
            {error:/exchange_address_mismatch/}));
        for (const action of ['agree','commit','open']) [aa,bb]=[a.setup(action,bb),b.setup(action,aa)];
        const org='Group';
        a.rows('test_nodes',[{1:x,2:1},{1:y,2:2},{1:blank(a),2:3}]);
        a.rows('test_links',[{1:org,2:x,3:10,4:blank(a)},{1:org,2:y,3:20,4:blank(a)},
            {1:'Other',2:a.self,3:30,4:blank(a)}]);
        const init=a.export();
        const first=JSON.parse(init);
        assert.equal(first.items.length,5);
        const initial=first.items.find(i=>i.type==='test_nodes' && i.filter.member$.$node.$empty);
        assert.deepEqual(initial.filter.member$,empty(a));
        const group=first.items.find(i=>i.filter.org$===org);
        assert.deepEqual(group.rows[0].blocker$,empty(a));
        unchanged(b,'T32 empty is not unknown, ambiguous or a mixed token',()=>{
            for (const token of [node(a,'Missing'),{...empty(a),$node:{...empty(a).$node,code:names[0]}}]) {
                const bad=modify(init,m=>{
                    const item=m.items.find(i=>i.change_id===initial.change_id);
                    item.filter.member$=item.rows[0].member$=token;
                });
                b.import(bad,{error:/exchange_unmapped_node|exchange_node_format/});
            }
        });
        assert.equal(b.import(init).applied,5);
        assert.equal(a.import(b.export()).removed,5);
        b.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(blank(b))} AND value$=3) AND
            EXISTS(SELECT FROM test_nodes WHERE member$=${lit(bx)} AND value$=1) AND
            NOT EXISTS(SELECT FROM test_links WHERE blocker$<>${lit(blank(b))})`);
        const before=a.value("(SELECT count(*) FROM exchange_nodes)");
        const local=queue(a,'test_nodes',`node_ref$=${lit(x)}`);
        assert(local.length===3 && local.every(q=>q.channel_id$===null && q.message_no$===null));
        const out=[];
        for (const [i,ref] of [x,y].entries()) {
            const hits=dependencies(a,ref);
            assert.deepEqual(hits.map(h=>h.source_type).sort(),['test_links','test_nodes']);
            assert(hits.every(h=>h.field_path==='member$'&&h.blocks_deletion&&h.source_key.member$===ref));
            unchanged(a,'T03 T32 T40 preview '+names[i],()=>{
                assert.equal(marked(a,ref).status,'ready');
                a.check(`EXISTS(SELECT FROM test_links WHERE member$=${lit(ref)})`);
            });
            if (i===Number(reverse)) assert.equal(marked(a,ref,false).status,'deleted');
            else assert.equal(a.remove(a.plan,ref,reverse),'t');
            clear(a,ref);
            for (const name of ['test_nodes','test_links'])
                assert.deepEqual(queue(a,name,`node_ref$=${lit(ref)}`),[]);
            const body=a.export();
            const items=JSON.parse(body).items;
            const keyed=items.find(v=>v.type==='test_nodes'),remaining=items.find(v=>v.type==='test_links');
            assert.equal(items.length,2);
            assert.deepEqual(keyed.filter,{member$:node(a,names[i])});
            assert.deepEqual(keyed.rows,[]);
            assert.deepEqual(remaining.filter,{org$:org});
            assert.equal(remaining.rows.length,1-i);
            if (!i) {
                assert.deepEqual(remaining.rows[0].member$,node(a,names[1]));
                assert.equal(remaining.rows[0].value$,20);
            }
            assert.equal(b.import(body).applied,2);
            assert.equal(a.import(b.export()).removed,2);
            b.check(`NOT EXISTS(SELECT FROM test_nodes WHERE member$=${lit(i?by:bx)})
                AND EXISTS(SELECT FROM test_links WHERE org$='Other' AND value$=30)
                AND (SELECT count(*)=${1-i} FROM test_links WHERE org$='Group')`);
            assert.equal(b.value('(SELECT count(*) FROM exchange_nodes)'),before);
            out.push({code:names[i],sha:hash(body),rows:remaining.rows.length});
        }
        // Address reuse creates a new UUID. Archived messages cannot turn
        // it into the node previously negotiated for this channel.
        b.rows('test_nodes',[{1:bx,2:11}]);
        const late=b.export();
        assert.equal(a.import(late).applied,1);
        a.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(x)} AND value$=11)
            AND NOT EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(x)})`);
        assert.equal(b.import(a.export()).removed,1);
        const replacement=a.node(names[0]);
        assert.notEqual(replacement,x);
        assert.equal(a.value(`a_exchange_node_by_code(${a.p},${lit(names[0])})`),replacement);
        b.rows('test_nodes',[{1:bx,2:22}]);
        b.rows('test_links',[{1:'New',2:bx,3:33,4:blank(b)}]);
        const again=b.export();
        assert.equal(a.import(again).applied,2);
        a.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(x)} AND value$=22)
            AND EXISTS(SELECT FROM test_links WHERE org$='New' AND member$=${lit(x)} AND value$=33)
            AND NOT EXISTS(SELECT FROM test_nodes WHERE member$=${lit(replacement)})
            AND NOT EXISTS(SELECT FROM test_links WHERE member$=${lit(replacement)})`);
        assert.equal(b.import(a.export()).removed,2);
        a.rows('test_nodes',[{1:x,2:23}],'write',reverse);
        const original=a.export();
        assert.deepEqual(JSON.parse(original).items.map(v=>v.filter.member$),[node(a,names[0])]);
        assert.equal(b.import(original).applied,1);
        b.check(`EXISTS(SELECT FROM test_nodes WHERE member$=${lit(bx)} AND value$=23)`);
        assert.equal(a.import(b.export()).removed,1);
        a.rows('test_nodes',[{1:replacement,2:99}]);
        unchanged(a,'T32 unnegotiated UUID cannot masquerade as the retired peer',()=>{
            a.export({error:/exchange_unmapped_node/});
        });
        evidence(a,'T03 T17 T32 T40 cascades and references after node deletion',
            {reverse,out,x,replacement,late:hash(late),again:hash(again),original:hash(original)});
    },{active:false});
}

function preview(e,x,expected) {
    const v=unchanged(e,'T03 marked preview '+expected,()=>marked(e,x));
    assert.equal(v.ref,x);
    assert.equal(v.status,expected,JSON.stringify(v));
}

export async function obstruction(t) {
    await pair(t,async(a,b)=>{
        const [x,bx]=paired(a,b,'N1'),[y,by]=paired(a,b,'N2');
        activate(a,b);
        const other=secondUser(a);
        const row=(ref,value,ref2=blank(a))=>({1:'A',2:ref,3:value,4:ref2});
        a.rows('test_links',[row(x,1),row(y,2)]);
        assert.equal(b.import(a.export()).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        a.refuse(`pg_temp.marked(${lit(x)},true,${lit(other)})`,/requires a site administrator/);
        a.refuse(`pg_temp.marked(${lit(x)},false,${lit(other)})`,/requires a site administrator/);
        const identity=description=>a.sql(`UPDATE app_user SET description$=${lit(description)}
            WHERE ref$=(SELECT id FROM a_auth_user WHERE email='1@localhost');`);
        identity('NoLinks');
        preview(a,x,'refused');
        unchanged(a,'T03 hidden DELETE policy blocks removal',()=>{
            assert.equal(marked(a,x,false).status,'refused');
            a.refuse(erase(a,x,true),/exchange_node_access/);
        });
        identity('Owner');
        preview(a,x,'ready');
        // The node also refers to x from an attribute and a nested row.
        a.write(a.plan,update(y,'N2',{'-9':true,3:x,4:[{3:x,5:'Node reference'}]}),true);
        const hits=dependencies(a,x).filter(h=>h.source_type===a.plan);
        assert.equal(hits.length,2);
        assert(hits.every(h=>h.blocks_deletion&&h.source_ref===y&&h.recorder_ref===null));
        assert(hits.some(h=>h.field_path==='contact$'));
        assert(hits.some(h=>h.field_path.includes('lines$')&&h.field_path.includes('member$')));
        preview(a,x,'blocked');
        unchanged(a,'T03 node field and table references block marked deletion',()=>{
            assert.equal(marked(a,x,false).status,'blocked');
        });
        // Marked deletion performs a reference search. A direct Delete()
        // instead keeps ordinary references, including table rows.
        function direct(load,remaining) {
            a.run(`BEGIN;
                DO $probe$
                BEGIN
                    ASSERT ${erase(a,x,load)};
                    ASSERT NOT EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(x)});
                    ASSERT NOT EXISTS(SELECT FROM test_links WHERE member$=${lit(x)});
                    ASSERT NOT EXISTS(SELECT FROM test_links$chngr WHERE node_ref$=${lit(x)});
                    ASSERT ${remaining};
                END $probe$;
                ROLLBACK;`);
        }
        unchanged(a,'T03 direct deletion preserves attributes and nested references',()=>{
            for(const mode of [false,true]) direct(mode,
                `EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(y)} AND contact$=${lit(x)})
                AND (SELECT count(*)=2 FROM a_find_references(ARRAY[${lit(x)}::uuid]) h
                     WHERE h.source_type=${a.p} AND h.source_ref=${lit(y)})`);
        });
        a.write(a.plan,update(y,'N2',{'-9':true,3:blank(a),4:[]}),true);
        preview(a,x,'ready');
        const outgoing=lab+`SELECT pg_temp.group_rows('test_links',${json([row(y,2,x)])});`;
        const eraseMarked=lab+`SELECT pg_temp.marked(${lit(x)},false);`;
        const [,result]=await orderedSQL(a,'T16 T40 row edit after preview before delete',outgoing,eraseMarked);
        assert.equal(JSON.parse(result)[0].status,'blocked');
        assert.equal(queue(a,'test_links',`node_ref$=${lit(a.address)}`).length,1);
        assert.equal(dependencies(a,x).filter(h=>h.source_type==='test_links').length,2);
        preview(a,x,'blocked');
        unchanged(a,'T40 new independent link on surviving row',()=>{
            assert.equal(marked(a,x,false).status,'blocked');
            for(const mode of [false,true]) direct(mode,
                `EXISTS(SELECT FROM test_links WHERE member$=${lit(y)} AND blocker$=${lit(x)})`);
            a.check(`(SELECT count(*)=2 FROM test_links WHERE org$='A') AND
                EXISTS(SELECT FROM test_links WHERE member$=${lit(y)} AND blocker$=${lit(x)})`);
        });
        a.rows('test_links',[row(y,2)]);
        preview(a,x,'ready');
        a.flag('on_delete',{ref:x,deny:true});
        unchanged(a,'T03 T40 rollback cascade on final deletion refusal',()=>{
            assert.equal(marked(a,x,false).status,'refused');
        });
        a.resetFlags();
        a.flag('on_delete',{ref:x,nested:[{action:'group',table:'test_links',rows:[row(y,2,x)]}]});
        unchanged(a,'T03 T40 marked deletion refuses a reference from OnDelete, direct Delete keeps it',()=>{
            direct(true,`EXISTS(SELECT FROM test_links WHERE member$=${lit(y)} AND blocker$=${lit(x)})`);
            assert.equal(marked(a,x,false).status,'refused');
        });
        a.resetFlags();
        a.flag('on_delete',{ref:x,nested:[{action:'save',table:'test_partner',
            fields:{'-2':'From OnDelete','-3':'Later'}}]});
        assert.equal(marked(a,x,false).status,'deleted');
        a.resetFlags();
        clear(a,x);
        assert.deepEqual(queue(a,'test_partner').map(q=>q.node_ref$).sort(),[a.address,y].sort());
        const current=a.export();
        const remaining=JSON.parse(current).items.find(i=>i.type==='test_links');
        assert.deepEqual(remaining.filter,{org$:'A'});
        assert.equal(remaining.rows.length,1);
        assert.deepEqual(remaining.rows[0].member$,node(a,'N2'));
        assert.equal(b.import(current).applied,2);
        b.check(`NOT EXISTS(SELECT FROM test_links WHERE member$=${lit(bx)})
            AND EXISTS(SELECT FROM test_links WHERE member$=${lit(by)} AND value$=2)`);
        assert.equal(a.import(b.export()).removed,2);
        evidence(a,'T03 T16 T40 revalidated deletion with RLS and new reference',
            {paths:hits.map(h=>h.field_path),hash:hash(current)});
    },{active:false});
}

export async function protection(t) {
    await pair(t,async(a,b)=>{
        const date='2026-12-20T00:00:00.000Z';
        const ownVersion=Number(a.value(`(SELECT version$ FROM exchange_nodes WHERE ref$=${lit(a.self)})`));
        for (const load of [false,true]) {
            for (const code of ['', ' ', 'N X', '\t']) {
                const ref=a.write(a.plan,{'-3':code},load);
                assert.equal(a.value(`a_exchange_node_by_code(${a.p},${lit(code)})`),ref);
                a.refuse(`pg_temp.write_obj(${a.p},${json({'-3':code})},${load})`,
                    /exchange_node_protected|duplicate|unique/i);
                assert.equal(a.remove(a.plan,ref,load),'t');
            }
            for (const code of [a.side,a.peer,a.peer.toLowerCase(),a.peer+'  '])
                a.refuse(`pg_temp.write_obj(${a.p},${json({'-3':code})},${load})`,
                    /exchange_node_protected|duplicate|unique/i);
            const free=a.write(a.plan,{'-3':'New','-20':4,'-21':3,'-22':date},load);
            a.check(`EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(free)} AND
                sent_no$=4 AND received_no$=3 AND exchange_date$='2026-12-20')`);
            a.write(a.plan,update(free,'Other',{'-20':0,'-21':0,'-22':date}),load);
            a.check(`EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(free)} AND
                code$='Other' AND sent_no$=0 AND received_no$=0 AND exchange_date$='2026-12-20')`);
            assert.equal(a.remove(a.plan,free,load),'t');
            // Each change of ThisNode is observed in its own transaction.
            const rollback=(action,body)=>unchanged(a,'T03 LAB-16 '+action,()=>{
                a.run(`BEGIN; DO $trial$ BEGIN ${body} END $trial$; ROLLBACK;`);
                assert.equal(self(a),a.self);
                a.check(`EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(a.self)} AND code$=${lit(a.side)}
                    AND NOT is_deleted$)`);
            });
            rollback('code change '+load,`PERFORM ${assign(a,a.self,'OWN',{'-16':ownVersion},load)};
                IF a_exchange_node_by_code(${a.p},'OWN')<>${lit(a.self)} THEN RAISE EXCEPTION 'Wrong id'; END IF;`);
            if (load) {
                rollback('mark',`PERFORM ${assign(a,a.self,a.side,{'-9':true},true)};
                    IF NOT EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(a.self)} AND is_deleted$)
                    THEN RAISE EXCEPTION 'Not marked'; END IF;`);
                rollback('delete',`IF NOT ${erase(a,a.self,true)} THEN RAISE EXCEPTION 'Deletion refused'; END IF;
                    IF EXISTS(SELECT FROM exchange_nodes
                    WHERE ref$=${lit(a.self)}) THEN RAISE EXCEPTION 'Not deleted'; END IF;
                    BEGIN
                        PERFORM a_exchange_this_node(${a.p});
                        RAISE EXCEPTION 'Unexpected ThisNode';
                    EXCEPTION WHEN raise_exception THEN
                        IF SQLERRM<>'exchange_this_node_missing' THEN RAISE; END IF;
                    END;`);
            }
        }
        a.write(a.plan,update(a.address,a.peer,{'-20':4,'-21':3,'-22':date}),true);
        ids(a,b);
        let left,right;
        for (const action of ['offer','agree','commit','open'])
            [left,right]=[a.setup(action,right),b.setup(action,left)];
        const {header}=JSON.parse(a.export());
        assert.deepEqual([header.message_no,header.received_no],[5,3]);
        evidence(a,'T03 independent node codes and counters, first channel header',{header});
    },{active:false});
    await pair(t,async(a,b)=>{
        assert.equal(self(a),a.self);
        const own=update(a.self,a.side);
        const peer=update(a.address,a.peer);
        for (const load of [false,true]) {
            unchanged(a,'T03 ThisNode and zero-counter active pair '+load,()=>{
                for (const fields of [...(load?[]:[{'-9':true}]),{'-3':'Different'},{'-3':''},{'-15':'new$'},{'-20':1},{'-21':1},
                    {'-22':'2020-01-01T00:00:00.000'}])
                    a.refuse(assign(a,a.self,a.side,fields,load),/exchange_node_protected|Object write refused/);
                if (!load) a.refuse(erase(a,a.self),/Predefined objects cannot be deleted/);
                a.refuse(erase(a,a.address,load),/exchange_node_in_use/);
                for (const value of [1.5,-1,'1',10000000000,null,true])
                    a.refuse(assign(a,a.address,a.peer,{'-20':value},load),/exchange_invalid_number/);
                a.refuse(`pg_temp.write_obj(${a.p},${json({'-3':'Second','-15':'this_node$'})},${load})`,
                    /Object write refused/);
            });
        }
        for (const rewrite of ['sent','identity']) {
            a.flag('before_write',{table:a.plan,rewrite});
            unchanged(a,'T03 altered candidate '+rewrite,()=>{
                a.refuse(assign(a,a.address,a.peer,{},true),/exchange_node_protected/);
                a.refuse(assign(a,a.self,a.side,{},true),/exchange_node_protected/);
            });
            a.resetFlags();
        }
        a.flag('on_write',{table:a.plan,recipients:[{node:a.address,plan:a.plan}]});
        a.refuse(assign(a,a.self,a.side,{},true),/exchange_recipient_denied/);
        a.resetFlags();
        a.write(a.plan,{...own,'-2':'Home',1:'Note',3:a.address,4:[{3:a.address,5:'Home row'}]},true);
        const [event]=events(a,a.plan,a.self).filter(v=>v.initial.load_mode);
        assert.equal(event.initial.sender,null);
        assert.deepEqual(event.initial.recipients,[]);
        mark(a,a.address,a.peer);
        assert.equal(a.state().sent,0);
        preview(a,a.address,'refused');
        unchanged(a,'T03 active marked node at zero',()=>assert.equal(marked(a,a.address,false).status,'refused'));
        partner(a,'Marked');
        const old=a.state();
        const body=a.export();
        assert.equal(queue(a,'test_partner')[0].message_no$,1);
        assert.equal(JSON.parse(body).items.length,1);
        unchanged(a,'T03 stale form, issued packet and protected counters',()=>{
            for (const load of [false,true]) {
                a.refuse(assign(a,a.address,a.peer,{'-9':true,'-20':0,'-21':0,'-16':old.version},load),
                    /exchange_node_protected|Object write refused/);
                a.refuse(erase(a,a.address,load),/exchange_node_in_use/);
            }
            assert.equal(marked(a,a.address,false).status,'refused');
        });
        const state=a.state();
        a.publish();
        assert.deepEqual(a.state(),state);
        assert.equal(self(a),a.self);
        assert.equal(a.export({request:null,retry:1}),body);
        a.check(`(SELECT count(*)=1 FROM exchange_nodes WHERE predefined_name$='this_node$')
            AND EXISTS(SELECT FROM exchange_nodes WHERE ref$=${lit(a.self)} AND description$='Home'
                AND note$='Note' AND (lines$[1]).text$='Home row')`);
        assert.equal(b.import(body).applied,1);
        assert.equal(a.import(b.export()).removed,1);
        a.write(a.plan,{...own,3:blank(a),4:[]},true);
        closePair(a,b,'disconnect');
        preview(a,a.address,'ready');
        assert.equal(a.remove(a.plan,a.address,true),'t');
        clear(a,a.address);
        const replacement=a.write(a.plan,{'-3':a.peer},true);
        assert.notEqual(replacement,a.address);
        assert.equal(a.value(a.remote),replacement);
        a.check(`EXISTS(SELECT FROM a_exchange_channel WHERE channel_id=${lit(a.cycle)} AND stage='closed')`);
        evidence(a,'T03 preserved ThisNode, archived identity, stale version', {self:a.self,old,state,peer:peer[-1]});
    });
}

export async function identity(t) {
    const model=await fixture();
    const s=bootstrap(t);
    try {
        const save=options=>publication(t,s,model.payload(s.name),options);
        const sql=q=>at(t,s,q);
        save();
        function invariant() {
            const rows=JSON.parse(sql(`SELECT json_agg(to_jsonb(n)) FROM exchange_nodes n;`));
            assert.equal(rows.length,1);
            const [n]=rows;
            assert.equal(n.predefined_name$,'this_node$');
            assert.deepEqual([n.code$,n.description$,n.sent_no$,n.received_no$,n.is_deleted$],['','',0,0,false]);
            assert.equal(n.exchange_date$,'0001-01-01T00:00:00');
            assert.equal(n.ref$,sql("SELECT a_exchange_this_node('exchange_nodes');"));
            assert.equal(sql(`SELECT count(*) FROM pg_index WHERE indrelid='exchange_nodes'::regclass
                AND indisunique AND indpred IS NOT NULL AND indisvalid;`),'1');
            assert.equal(sql(`SELECT count(*) FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
                WHERE attrelid='exchange_nodes'::regclass AND attname IN ('received_no$','sent_no$')
                AND t.typname='sys_exchange_number' AND format_type(t.typbasetype,t.typtypmod)='numeric(10,0)'
                AND attnotnull AND atthasdef;`),'2');
            return n;
        }
        const first=invariant();
        save();
        assert.deepEqual(invariant(),first);
        // Deliberately break just this disposable fixture. Publication must
        // neither invent a new identity nor repair a forged one.
        sql(`UPDATE a_exchange_plan_binding SET this_node=a_uuid_v7(right(plan_type_id,4))
            WHERE plan_table_name='exchange_nodes';`);
        const bad=save({error:/exchange_this_node_changed/});
        assert.equal(bad.stopped,'conf-save');
        sql(`UPDATE a_exchange_plan_binding SET this_node=${lit(first.ref$)} WHERE plan_table_name='exchange_nodes';
            DELETE FROM exchange_nodes WHERE ref$=${lit(first.ref$)};`);
        const missing=save({error:/exchange_this_node_missing/});
        assert.equal(missing.stopped,'conf-save');
        assert.equal(sql('SELECT count(*) FROM exchange_nodes;'),'0');
        evidence({t,s},'T03 ThisNode on first publication, repeat and damaged fixture',
            {first:first.ref$,missing:missing.result,forged:bad.result});
    } finally {dropTestSchema(t,s);}
}
