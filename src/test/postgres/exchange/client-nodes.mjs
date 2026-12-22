import assert from 'node:assert/strict';
import {realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {bundle,browser,until} from '../../runtime/forms/check-exchange-content.mjs';
import {md,original,change} from './generation.mjs';
import {modelDirectory,pair} from './lab.mjs';
import {materialize} from './materialize.mjs';
import {runtime} from './runtime.mjs';
import {createUser,evidence} from './checks.mjs';

// Only this disposable model exposes editing. Its node policies use the
// same published policy mechanism as the other integration scenarios.
async function clientModel() {
    const source=change(original,'description$: "Exchange nodes",',
        'description$: "Exchange nodes", list_presentation$: "Recipients", navigation_text$: "Delivery", include_in_interface$: sys_include_in_interface.yes$,');
    const files=new Map();
    files.set(md,source);
    const model=await materialize(modelDirectory,{files});
    const projected=await model.generate(true);
    const entry=[...projected.keys()].find(f=>f.endsWith('/app$/md.tsx'));
    assert(entry&&!projected.get(entry).includes('exchange_plan_binding_$'));
    const assets=await bundle(realpathSync(process.cwd()),new Map([[md,projected.get(entry)]]),'./exchange-nodes.tsx');
    return {model,assets};
}

async function visit(e,assets,login,task,route='/132') {
    const errors=[],calls=[];
    await runtime(e,async invoke=>{
        let origin,tail=Promise.resolve();
        const server=createServer(async(req,res)=>{
            try {
                assert.equal('http://'+req.headers.host,origin);
                res.setHeader('Cache-Control','no-store');
                const url=new URL(req.url,origin);
                if(url.pathname==='/api/dev/css-locations')return res.end('{"locations$":[]}');
                if(req.method==='POST'){
                    assert.equal(req.headers.origin,origin);
                    const proc=url.pathname.match(/^\/api\/runtime\/([a-z_]+)$/)?.[1];
                    assert(proc,url.pathname);
                    let raw='';
                    for await(const chunk of req){raw+=chunk.toString();assert(raw.length<1024*1024)}
                    const call=tail.then(()=>invoke(raw,{proc,login}));
                    tail=call.then(()=>{},()=>{});
                    const {observed,...out}=await call;
                    calls.push([proc,out.ok]);
                    const configuration_version={pg_version:observed.pg,deploy_version:observed.deploy,ready:true,enforced:false};
                    const result=proc==='init'?{...out,...out.data,configuration_schema:e.s.name,requested_user$:''}:out;
                    res.setHeader('Content-Type','application/json');
                    return res.end(JSON.stringify({...result,configuration_version}));
                }
                if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(assets.js)}
                if(url.pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');return res.end(assets.css)}
                if(url.pathname.startsWith('/api/'))throw Error(url.pathname);
                res.setHeader('Content-Type','text/html;charset=utf-8');
                res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
            } catch(err){errors.push(String(err));res.writeHead(500);res.end()}
        });
        do {
            await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
            if(server.address().port%10!==1)break;
            await new Promise(resolve=>server.close(resolve));
        }while(true);
        origin='http://127.0.0.1:'+server.address().port;
        try {
            await browser(errors,async(send,evaluate)=>{
                await send('Page.navigate',{url:origin+route});
                await task(send,evaluate,calls);
            });
        } finally {await tail;server.closeAllConnections();server.close()}
    });
    assert.deepEqual(errors,[]);
    evidence(e,'browser nodes',{calls,errors});
}

function controls(send,evaluate) {
    const point=async expression=>until(()=>evaluate(`(()=>{const e=${expression};if(!e)return;const r=e.getBoundingClientRect();if(r.width&&r.height)return {x:r.left+r.width/2,y:r.top+r.height/2}})()`),50);
    const click=async(expr,count=1)=>{
        const pos=await point(expr);
        for(let i=1;i<=count;i++)for(const type of ['mousePressed','mouseReleased'])
            await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:i});
        await delay(220);
    };
    const text=label=>`[...document.querySelectorAll('body *')].reverse().find(e=>e.offsetWidth&&e.innerText===${JSON.stringify(label)})`;
    const title=label=>`[...document.querySelectorAll('[title]')].findLast(e=>e.offsetWidth&&e.title===${JSON.stringify(label)})`;
    const key=async(key,code=key,modifiers=0)=>{
        const number={Tab:9,Enter:13,Escape:27,F2:113,F5:116,F9:120,Delete:46,Insert:45}[key]??key.toUpperCase().charCodeAt(0);
        for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:number,modifiers});
        await delay(180);
    };
    const ready=label=>until(()=>evaluate(`document.body.innerText.includes(${JSON.stringify(label)})`),75);
    return {click,text,title,key,ready};
}

// Start on Home. The direct /132 route cannot establish menu discoverability.
async function allFunctions(e,assets,login,access) {
    await visit(e,assets,login,async(send,evaluate,calls)=>{
        const {click,key,ready,text}=controls(send,evaluate);
        await until(()=>calls.some(([proc])=>proc==='init'));
        await click('document.querySelector(`button[aria-label="System menu"]`)');
        await click("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.innerText.trim()==='All functions…')");
        const dialog="[...document.querySelectorAll('section')].findLast(e=>e.querySelector(':scope > header strong')?.innerText.includes('All functions'))";
        const search=`(${dialog})?.querySelector('input[aria-label="Search functions"]')`;
        await until(()=>evaluate(`!!(${search})`));
        const tree=()=>evaluate(`(${dialog}).innerText`);
        const initial=await tree();
        const group='Exchange plans';
        assert.equal(initial.includes(group),access!=='none',initial);
        if(access==='full') {
            assert(initial.indexOf('Characteristic plans')>=0 && initial.indexOf('Characteristic plans')<initial.indexOf(group));
            assert(initial.indexOf(group)<initial.indexOf('Registers'));
        }
        const find=async(query,expected)=>{
            await click(search);
            await key('a','KeyA',2);
            await send('Input.insertText',{text:query});
            await until(async()=> (await tree()).includes(expected)).catch(async err=>{throw Error(`${query}: ${await tree()}`,{cause:err})});
            const rows=await tree();
            assert.equal(rows.includes(group),access!=='none'&&expected!=='No results',rows);
            if(access!=='full')assert(!rows.includes('Other nodes'));
            evidence(e,'All functions search',{access,query,rows});
        };
        await find('other_nodes',access==='full'?'Other nodes':'No results');
        if(access==='none'){
            await find('test_partner','Test partner');
            await find('exchange_nodes','No results');
            assert(!calls.some(([proc])=>proc==='get_obj'));
            return;
        }
        await find('exchange_nodes','Recipients');
        await find('other_nodes',access==='full'?'Other nodes':'No results');
        await find('Recipients','Recipients');
        const row=`[...(${dialog}).querySelectorAll('tr')].find(e=>e.offsetWidth&&e.innerText.trim()==='Recipients')`;
        await click(`(${row})?.querySelector('td')`);
        await evaluate(`(${row}).closest('table').focus()`);
        await key('Enter');
        await until(()=>evaluate("location.pathname.endsWith('/132')"));
        await until(()=>calls.some(([proc])=>proc==='view'));
        if(access==='full'){
            await ready('Free branch');
            await click(text('Free branch'),2);
            await ready('Free branch (Exchange nodes)');
            assert(await evaluate("[...document.querySelectorAll('input')].some(e=>e.offsetWidth&&e.value==='FREE')"));
            assert(calls.some(([proc])=>proc==='get_obj'));
        }else{
            await ready('No records to show');
            assert.doesNotMatch(await evaluate("document.body.innerText"),/Free branch|New office|REMOTE/);
        }
        assert(calls.every(([,ok])=>ok===1));
    },'/');
}

export async function clientNodes(t) {
    const {model,assets}=await clientModel();
    await pair(t,async a=>{
        a.check("(SELECT presentation(n) FROM exchange_nodes n WHERE code$='SUB')='<>'");
        createUser(a,'2@localhost','Hidden');
        a.write('exchange_nodes',{'-3':'FREE','-2':'Free branch'});
        await allFunctions(a,assets,'1@localhost','full');
        await visit(a,assets,'1@localhost',async(send,evaluate,calls)=>{
            const {click,text,title,key,ready}=controls(send,evaluate);
            await ready('Free branch');
            await ready("Delivery");
            await ready("Recipients");
            assert(!await evaluate("document.body.innerText.includes('Create group')"));
            const field=i=>`[...document.querySelectorAll('input')].filter(e=>e.type==="text"&&e.offsetWidth&&!e.placeholder).slice(-8)[${i}]`;
            const enter=async(i,value)=>{
                await click(field(i));
                await key('a','KeyA',2);
                await send('Input.insertText',{text:value});
                await key('Tab');
            };
            await click(title('Create (Ins)'));
            await ready('Save and close');
            await enter(0,'New office');
            await enter(1,'OFFICE');
            await click(text('Save and close'));
            await ready('OFFICE');
            await click(text('New office'),2);
            await ready('New office (Exchange nodes)');
            assert.equal(await evaluate(field(1)+'.value'),'OFFICE');
            const actions=async()=>click("[...document.querySelectorAll('[title]')].filter(e=>e.offsetWidth&&e.title==='Open all actions').at(-3)");
            await actions();
            await click(title('Reread (F5)'));
            await until(()=>calls.filter(([p])=>p==='get_obj').length>=2);
            await actions();
            await click(title('Copy (F9)'));
            await ready('Creation');
            assert.equal(await evaluate(field(0)+'.value'),'New office');
            assert.equal(await evaluate(field(1)+'.value'),'');
            await enter(0,'Remote copy');
            await enter(1,'REMOTE');
            await click(field(7));
            await send('Input.insertText',{text:'New'});
            await ready('1 options');
            await key("Enter");
            await click(text("Save and close"));
            await until(()=>calls.filter(([p])=>p==='save_obj').length>=2);
            await ready("REMOTE");
            await until(()=>evaluate("!document.body.innerText.includes('Creation')"));
            await actions();
            const mark=async(deleted,total)=>{
                await click(text(deleted?'Mark for deletion':'Unmark for deletion'));
                await click(text('Yes'));
                await until(()=>calls.filter(([p])=>p==='save_obj').length>=total);
                a.check(`EXISTS(SELECT FROM exchange_nodes WHERE code$='OFFICE' AND is_deleted$=${deleted})`);
                await actions();
            };
            await mark(true,3);
            await mark(false,4);
            await click(text('Find references'));
            await ready('contact$');
            await click('document.querySelector(\'section[aria-label="Find references"] td button\')');
            await ready('Remote copy (Exchange nodes)');
            assert.equal(await evaluate(field(1)+'.value'),'REMOTE');
            a.check(`EXISTS(SELECT FROM exchange_nodes n JOIN exchange_nodes r ON n.contact$=r.ref$
                WHERE n.code$='REMOTE' AND r.code$='OFFICE' AND n.ref$<>r.ref$ AND NOT r.is_deleted$)`);
            assert(calls.every(([,ok])=>ok===1));
        });
        createUser(a,'3@localhost','No plans');
        a.sql(`CREATE OR REPLACE FUNCTION on_resolve_capabilities(ctx a_ctx, defaults jsonb)
            RETURNS jsonb LANGUAGE sql AS $caps$ SELECT CASE WHEN ctx.email='2@localhost'
                THEN jsonb_set(jsonb_set(defaults,'{types,132}','1'),'{types,133}','0')
                WHEN ctx.email='3@localhost' THEN jsonb_set(jsonb_set(defaults,'{types,132}','0'),'{types,133}','0')
                ELSE defaults END $caps$;`);
        await allFunctions(a,assets,'2@localhost','view');
        await allFunctions(a,assets,'3@localhost','none');
        await visit(a,assets,'2@localhost',async(send,evaluate,calls)=>{
            await until(()=>calls.some(([p])=>p==='view'));
            await until(()=>evaluate("document.body.innerText.includes('No records to show')"));
            assert.doesNotMatch(await evaluate("document.body.innerText"),/Free branch|New office|REMOTE|Other nodes/);
            assert.equal(await evaluate(`[...document.querySelectorAll('[title]')].some(
                e=>e.offsetWidth && /^(Create|Copy|Mark for deletion|Delete permanently)/.test(e.title))`),false);
            assert(!calls.some(([p])=>p==='save_obj'||p==='get_obj'));
            assert(calls.every(([,ok])=>ok===1));

        });
    },{left:{model}});
}
