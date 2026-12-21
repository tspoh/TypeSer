import assert from 'node:assert/strict';
import * as k from './probe.mjs';
import * as ck from '../checks.mjs';
import * as lab from '../lab.mjs';

// A operates on X01. P requires B's transaction to finish first, W a verified lock edge to A.
export function cases(){
    return `L01 write write R01 P
L02 write write X01 W
L03 write other X01 P
L04 set set R01 P
L05 set set X01 W
L06 write set X01 P
L07 record record R01 P
L08 record record X01 W
L09 record write X01 W
L10 send write R01 P
L11 send write X01 W
L12 send empty R01 W
L13 empty write X01 P
L14 empty empty R01 W
L15 read write R01 P
L16 read write X01 W
L17 read set X01 P
L18 read empty R01 W
L19 empty read X01 W
L20 read read X01 W
L21 write empty R01 P
L22 write read X01 W
L23 set write R01 P
L24 find write X01 P
L25 check write X01 W
L26 check write R01 P
L27 empty write R01 P
L28 read newitem R01 P
L29 send newitem R01 P
L30 write newitem R01 P
L31 empty record X01 P
L32 empty record R01 P
L33 record check X01 P
L34 record check R01 P
L35 write record X01 W
L36 write record R01 P
L37 read record X01 P
L38 send other X01 P
Q01 packet write X01 W
Q02 packet write R01 W
Q03 packet write Z01 P
Q04 filtered write X01 W
Q05 filtered write R01 P
Q06 filtered write Z01 P
Q07 filtered record X01 W
Q08 filtered record R01 P
Q09 filtered filtered R01 W
Q10 filtered another R01 P
Q11 write write R01 P
Q12 write write X01 W
Q13 check write X01 W
Q14 check write R01 P
Q15 check check X01 P
Q16 another filtered R01 P
Q17 read write R01 P
Q18 write filtered R01 P
Q19 write filtered X01 W
Q20 write packet R01 W
Q21 check record X01 P
Q22 record check X01 P
Q23 write check X01 W
Q24 write check R01 P`.split('\n').map(line=>{
        const [id,a,b,key,expected]=line.split(' ');
        return {id,a,b,key,expected};
    });
}
function scenario(ctx,role,mode,key){
    const {a,ids,msg,route,manual}=ctx;
    const ref=ids[key];
    switch(mode){
        case 'write':return k.write(ref,key,role+'-edit');
        case 'other':return k.write(manual,'X01',role+'-edit','manual_item');
        case 'newitem':return k.write(null,'LOCKB001','B-new');
        case 'set':return k.setRows(key,role==='A'?11:22);
        case 'record':return k.record(a,ref);
        case 'check':return k.check(a,ref);
        case 'find':return `SELECT ref$ FROM test_partner WHERE code$=${k.lit(key)}`;
        case 'read':return k.receive(a,msg);
        case 'send': case 'empty': case 'packet':return k.send(a);
        case 'filtered':return k.send(a,ref);
        case 'another':return k.send(route);
        default:throw Error('Unknown mode '+mode);
    }
}
function checked(ctx,v,mode,key,q){
    const {ids,manual}=ctx;
    const val=v.value;
    const result={start:v.start,end:v.end};
    if(mode==='write'||mode==='find') assert.equal(val,ids[key]);
    else if(mode==='other')assert.equal(val,manual);
    else if(mode==='newitem')assert.match(val,/^[a-f0-9-]{36}$/);
    else if(mode==='set')assert.equal(JSON.parse(val)[0][1],key);
    else if(mode==='record')assert.equal(val,'true');
    else if(mode==='check'){assert.equal(val,String(q));result.recorded=q}
    else if(mode==='read'){
        const r=JSON.parse(val);
        assert.equal(r.status,'accepted');assert.equal(r.applied,1);
        result.applied=r.applied;
    }else{
        const r=JSON.parse(val);
        result.number=r.header.message_no;
        result.to=r.header.to;
        result.ids=r.items.map(i=>i.change_id);
        assert.equal(new Set(result.ids).size,r.items.length);
        assert(result.ids.every(i=>typeof i==='string' && i.length===36));
        result.items=r.items.map(i=>i.data.code$).sort();
        assert.equal(result.to,mode==='another'?'BRANCH':'SUB');
        assert.equal(result.number,mode==='another'?1:2);
        const expected={send:['X01'],packet:['R01','X01'],empty:[],filtered:[key],another:[]};
        assert.deepEqual(result.items,expected[mode]);
    }
    return result;
}
async function single(c,expr){
    await c.query('BEGIN;');
    const ans=await k.operation(c,expr);
    return {...ans,...await k.release(c)};
}
async function measure(ctx,clients,m,hold,out,observe){
    const q=m.id.startsWith('Q');
    const x='X01';
    const before=await k.fingerprint(clients[2]);
    const prepare=m.a==='send'?async c=>assert.equal((await k.operation(c,k.record(ctx.a,ctx.ids[x]))).value,'true'):null;
    const r=await k.pairProbe(clients,scenario(ctx,'A',m.a,x),scenario(ctx,'B',m.b,m.key),{hold,prepare});
    const after=await k.fingerprint(clients[2]);
    const finish=(role,mode,key)=>{
        const side=r[role];
        Object.assign(side,checked(ctx,side,mode,key,q));
        delete side.value;
    };
    finish('A',m.a,x);
    finish('B',m.b,m.key);
    out.add('pairs',{...m,hold,before,after,...r});
    console.log(m.id,hold,r.result,(r.B.end-r.B.start)/1000,r.seen?.kind??'-');
    assert.equal(before,after);
    if(!observe)assert.equal(r.result,m.expected,m.id);
}

async function series(ctx,prefix,out,{observe,quick,filter}){
    const {a}=ctx;
    const before=ck.snapshot(a);
    const names=cases().filter(m=>m.id.startsWith(prefix)&&(!filter||filter.has(m.id)));
    await k.withClients(a,3,async(A,B,O)=>{
        assert.equal(A.plans,2);
        assert.equal(new Set([A.pid,B.pid,O.pid]).size,3);
        for(const c of [A,B]){
            const modes=prefix==='L'?['write','set','record','check','empty','read','other','newitem','find']:['packet','filtered','another','check','read'];
            for(let i=0;i<3;i++){
                for(const mode of modes){
                    const op=await single(c,scenario(ctx,'B',mode,'X01'));
                    const data=checked(ctx,op,mode,'X01',prefix==='Q');
                    out.add('solo',{prefix,mode,pid:c.pid,i,...data});
                }
            }
        }
        for(const ms of quick?[180]:[400,900,1400]){
            for(const m of ms===900?[...names].reverse():names)await measure(ctx,[A,B,O],m,ms,out,observe);
        }
    });
    const after=ck.snapshot(a);
    out.put('fingerprint-'+prefix.toLowerCase(),{before:ck.hash(before),after:ck.hash(after),tables:Object.keys(before).length});
    assert.deepEqual(after,before);
}
export async function matrix(t,out,options){
    assert.equal(cases().length,62);
    await k.activeClients(t,async ctx=>{
        const {a,ids}=ctx;
        ck.manual(a,{table:'test_partner',keys:[{ref:ids.X01}]});
        assert.equal(ck.queue(a,'test_partner').length,1);
        ck.manual(a,{erase:true,table:'test_partner',keys:[{ref:ids.X01}]});
        assert.equal(ck.queue(a,'test_partner').length,0);
        ctx.manual=a.write('manual_item',ck.fields('X01','Other'));
        assert.equal(ck.queue(a,'test_partner').length,0);
        await series(ctx,'L',out,options);
        ck.manual(a,{table:'test_partner',keys:['X01','R01'].map(code=>({ref:ids[code]}))});
        const initial=ck.queue(a,'test_partner');
        assert.equal(initial.length,2);assert(initial.every(row=>row.message_no$===null));
        await lab.third(a,async route=>{
            ctx.route=route;
            const queued=ck.queue(a,'test_partner');
            assert.deepEqual(queued,initial);
            await series(ctx,'Q',out,options);
            assert.deepEqual(ck.queue(a,'test_partner'),initial);
            assert.equal(ck.queue(a,'test_rates').length,0);
        });
    });
}
