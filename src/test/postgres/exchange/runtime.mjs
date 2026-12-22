import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {lit,session} from './stand.mjs';
import {use} from './publication.mjs';

const lock='hashtext(current_database()),hashtext(current_schema())';
const holds=`EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid()
    AND classid=hashtext(current_database())::oid AND objid=hashtext(current_schema())::oid
    AND objsubid=2 AND granted)`;

// Helpers run on a single physical psql connection. No test transaction,
// fixture wrapper or DO around the actual call. No cookie sent to stdout.
export async function runtime(e,task) {
    const c=await session(e.t);
    try {
        let pinned=false;
        const invoke=async (raw,{mode='www',site=2,login='1@localhost',byUser='',hook,claim=false,transport={},invalid=false,version,proc='custom_trigger'}={})=>{
            assert(!pinned && ['www','corp'].includes(mode) && [1,2].includes(site) && ['custom_trigger','get_obj','save_obj','delete_obj','init','view','choice','edit_lock','capabilities','reference_tools'].includes(proc));
            let locked=false;
            try {
                await c.query(use(e.s));
                assert.equal(await c.query(`SELECT ${holds};`),'f');
                await c.query(`SELECT pg_advisory_lock_shared(${lock});`);
                locked=pinned=true;
                await c.query(use(e.s));
                const info=JSON.parse(await c.query(`SELECT json_build_object('pg',p.pg_version::text,
                    'deploy',coalesce(s.deploy_version,0)::text,'site',a_runtime_site_ref(${site}::smallint),
                    'locked',${holds},'published',a_configuration_is_published(),'pid',pg_backend_pid())
                    FROM a_runtime_publication p LEFT JOIN a_runtime_site_publication s
                        ON s.entry_point_id=${site} WHERE p.singleton;`));
                assert(info.locked && info.site && info.published && BigInt(info.pg)>0n);
                if (version) assert.equal(info.pg,String(version));
                await c.query(`SELECT encode(s.token_hash,'hex') AS exchange_cookie FROM a_auth_session s
                    JOIN a_auth_user u ON s.owner=u.id WHERE u.email=${lit(login)} AND s.site_id=${site} \\gset`);
                const head=`${lit(mode)},${site}::smallint,${site},'http://localhost',${invalid?"''":":'exchange_cookie'"}`;
                const body=`${lit(proc)},${lit(typeof raw==='string'?raw:JSON.stringify(raw))},${lit(byUser)}`;
                const call=hook
                    ? `CALL a_call_runtime_hook(${head},${body},${lit(hook)}::uuid,${lit(JSON.stringify(transport))}::jsonb,${claim},NULL);`
                    : `CALL a_call_runtime(${head},'','',${body},NULL,false);`;
                const result=JSON.parse(await c.query(call));
                return {...result,observed:info};
            } finally {
                if (locked) {
                    const unlocked=await c.query(`SELECT pg_advisory_unlock_shared(${lock});`);
                    assert.equal(unlocked,'t');
                    assert.equal(await c.query(`SELECT ${holds};`),'f');
                    pinned=false;
                }
            }
        };
        await task(invoke,c);
    } finally {
        await c.close();
    }
}

export const exportRequest=(e,id=randomUUID(),number=undefined)=>({
    trigger_id:1,value:{1:e.peer,2:e.cycle,3:id,4:number}
});
export const importRequest=(body,numbers)=>({
    trigger_id:2,value:{1:body,2:numbers}
});
