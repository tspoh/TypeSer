import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {parse} from '@babel/parser';

async function main() {
    const source = readFileSync('solutions.demo/demo_typeser/shared-ui/playback/request-draft-playback.ts', 'utf8');
    const declaration = parse(source, {sourceType:'module',plugins:['typescript']}).program.body
        .find(node => node.type === 'ExportNamedDeclaration' && node.declaration?.id?.name === 'createRequestDraftPlayback$').declaration;
    const cases = [];
    function fixture(overrides = {}) {
        let time = 0, nextTimer = 0, editorDraft = '';
        const timers = new Map(), calls = [], reports = [], active = [], pointers = [];
        const lifetime = new AbortController();
        const data = {title:'',status:'new',owner:'unchanged'};
        const create = new Function('moveShowPointer$','paintShowPlayback$','revealShowTarget$','performance','setTimeout','clearTimeout',
            stripTypeScriptTypes(source.slice(declaration.start,declaration.end))+'\nreturn createRequestDraftPlayback$;')(
            async (from, select, render, signal) => {signal.throwIfAborted();const point=select();assert.ok(point);render({...point,pressed$:false});calls.push('pointer');},
            async signal => {signal.throwIfAborted();time += 1000;},
            async (element, signal) => {signal.throwIfAborted();assert.ok(element);},
            {now:()=>time},
            (action, delay)=>{const id=++nextTimer;timers.set(id,{action,at:time+delay});return id;},
            id=>timers.delete(id));
        const rect = {left:10,top:20,width:120,height:24};
        const scalar = {element$:{},rect$:rect,accessible$:true,
            edit_$:async text=>{calls.push('edit');editorDraft=text;return true;},
            commit_$:async()=>{calls.push('commit');data.title=editorDraft;return true;}};
        const option = {element$:{},rect$:rect,accessible$:true,value$:{ref_guid_$:'progress'},
            activate_$:async()=>{calls.push('select');data.status='progress';return true;}};
        const reference = {element$:{},rect$:rect,accessible$:true,
            open_$:async()=>{calls.push('open');return true;},
            search_$:async text=>{calls.push('search:'+text);return true;},
            get_options_$:()=>[option], cancel_$:async()=>true};
        const options = {lifetime$:lifetime.signal,editable_new_$:()=>true,
            title_input_$:()=>({get_target_$:()=>scalar}),status_input_$:()=>({get_target_$:()=>reference}),
            title_$:()=>data.title,status_guid_$:()=>data.status,
            example_title$:'Explore typed metadata',example_status_guid$:'progress',example_status_text$:'In progress',
            report_$:(text,busy,playing)=>reports.push({text,busy,playing}),allowed_event_$:()=>false,...overrides};
        const controller = create(options);
        controller.cover_props_$.subscribe$(value=>active.push(value));
        controller.cover_props_$.subscribe_pointer_$(value=>pointers.push(value));
        controller.cover_props_$.mounted$();
        const settle = async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
        const advance = async()=>{time += 1200;for(const [id,timer] of [...timers])if(timer.at<=time){timers.delete(id);timer.action();}await settle();};
        const finish = async promise=>{
            let done=false;promise.finally(()=>{done=true;});
            for(let i=0;i<40&&!done;i++)await advance();
            assert.ok(done,'Controller must settle under deterministic interaction/timer completion');
            return promise;
        };
        return {controller,options,scalar,reference,option,calls,data,reports,active,pointers,timers,lifetime,settle,advance,finish};
    }
    {
        const f=fixture();assert.deepEqual(f.calls,[],'No autostart');
        const run=f.controller.start_$();assert.equal(f.controller.start_$(),run,'One in-flight run');
        assert.equal(await f.finish(run),true);
        assert.deepEqual(f.calls.filter(x=>x!=='pointer'),['edit','commit','open','search:In progress','select']);
        assert.deepEqual(f.data,{title:'Explore typed metadata',status:'progress',owner:'unchanged'});
        assert.match(f.reports.at(-1).text,/unsaved draft/);assert.equal(f.reports.at(-1).busy,false);
        assert.equal(f.active.at(-1),false);assert.equal(f.pointers.at(-1),undefined);
        assert.equal(await f.finish(f.controller.start_$()),true);assert.equal(f.calls.filter(x=>x==='edit').length,2);
        cases.push('Explicit start, single-flight, ordinary edit/commit/reference selection, observed values and repeat');
    }
    {
        const f=fixture({editable_new_$:()=>false});assert.equal(await f.controller.start_$(),false);
        assert.deepEqual(f.calls,[]);assert.match(f.reports.at(-1).text,/new editable request/);
        cases.push('Saved/read-only request refused before any interaction');
    }
    {
        const f=fixture();const run=f.controller.start_$();await f.settle();
        assert.equal(f.timers.size,1);f.controller.stop_$('User stopped');
        assert.equal(await f.finish(run),false);assert.equal(f.calls.includes('commit'),false);
        assert.equal(f.timers.size,0);assert.match(f.reports.at(-1).text,/unsaved draft/);
        cases.push('Stop during reading cancels pacing and prevents later commit');
    }
    {
        const f=fixture();let release;
        f.scalar.edit_$=()=>{f.calls.push('edit-pending');return new Promise(resolve=>{release=resolve;});};
        const run=f.controller.start_$();await f.settle();assert.equal(typeof release,'function');
        assert.equal(f.controller.cover_props_$.owned_event_$({isTrusted:false}),true);
        assert.equal(f.controller.cover_props_$.owned_event_$({isTrusted:true}),false);
        f.controller.stop_$('Stop pending edit');assert.equal(f.reports.at(-1).busy,true);
        assert.equal(f.controller.start_$(),run,'No replacement run while the old interaction is pending');
        release(true);assert.equal(await f.finish(run),false);assert.equal(f.calls.includes('commit'),false);
        assert.equal(f.reports.at(-1).busy,false);
        cases.push('Stop drains an in-flight interaction; late completion cannot advance or report success');
    }
    for(const phase of ['edit_$','commit_$']) {
        const f=fixture();f.scalar[phase]=async()=>false;
        assert.equal(await f.finish(f.controller.start_$()),false);assert.equal(f.calls.includes('open'),false);
        assert.match(f.reports.at(-1).text,/not accepted/);cases.push('Refused '+phase+' stops the scenario');
    }
    {
        const f=fixture();f.scalar.commit_$=async()=>true;
        assert.equal(await f.finish(f.controller.start_$()),false);assert.match(f.reports.at(-1).text,/did not retain the edited title/);
        cases.push('Accepted callback without an observed domain change is not success');
    }
    {
        const f=fixture();f.reference.get_options_$=()=>[];
        assert.equal(await f.finish(f.controller.start_$()),false);assert.match(f.reports.at(-1).text,/status option is unavailable/);
        assert.equal(f.data.title,'Explore typed metadata');assert.equal(f.data.status,'new');
        cases.push('Missing registered reference option fails while preserving partial draft changes');
    }
    {
        const f=fixture();f.option.activate_$=async()=>false;
        assert.equal(await f.finish(f.controller.start_$()),false);assert.match(f.reports.at(-1).text,/Status selection was not accepted/);
        cases.push('Reference selection refusal is visible');
    }
    {
        const f=fixture();const run=f.controller.start_$();await f.settle();const before=f.reports.length;
        f.lifetime.abort(new DOMException('Closed','AbortError'));
        assert.equal(await f.finish(run),false);assert.equal(f.reports.length,before);assert.equal(f.timers.size,0);
        assert.equal(await f.controller.start_$(),false);cases.push('Form disposal cancels work and prevents later status updates/restart');
    }
    {
        const f=fixture();const run=f.controller.start_$();await f.settle();
        f.controller.cover_props_$.next_action_$();await f.settle();
        assert.ok(f.calls.includes('commit'),'Space continues the reading phase without a timer deadline');
        assert.equal(await f.finish(run),true);cases.push('Explicit next action advances reading only');
    }
    {
        const f=fixture();f.option.activate_$=async()=>{f.data.status='progress';f.controller.stop_$('Stopped at selection');return true;};
        assert.equal(await f.finish(f.controller.start_$()),false);
        assert.ok(f.reports.every(item=>!item.text.startsWith('Example filled.')));
        cases.push('Stop at the last interaction cannot produce a false completion');
    }
    console.log(JSON.stringify({status:'PASS',checks:cases.length,cases,boundary:'Actual controller; registered interaction and clock fixtures; no browser, HTTP, SQL or automatic save'}));
}
await main();
