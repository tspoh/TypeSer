import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
import {build} from 'vite';

// Exercise the actual frame adapter with an in-process host; no network requests leave this test.
export async function checkRequestWidgetSession() {
    const entry = fileURLToPath(new URL('../../../solutions.demo/demo_typeser/shared-ui/integration/request-widget.tsx', import.meta.url));
    const compiled = await build({configFile:false, envFile:false, logLevel:'error',
        build:{write:false,minify:false,target:'esnext',lib:{entry,formats:['cjs']},
            rolldownOptions:{external:id => id.startsWith('src/') || id.startsWith('@modelcontextprotocol/') || id.startsWith('react/')}}});
    const outputText = [compiled].flat().flatMap(result => result.output).find(chunk => chunk.isEntry).code;
    const actor = randomUUID(), requestId = randomUUID(), sessionId = randomUUID();
    function fixture({action = 'new', approver = actor, stale = false, impersonated = false} = {}) {
        const calls = [], states = new Map();
        const receipt = {scope:'c'.repeat(64), generation:'3', opening_id:randomUUID()};
        if (stale) states.set('typeser-request-widget:' + receipt.scope, '4/previous-instance');
        let host, requests = 0;
        const init = {ok:1,real_user_ref:actor,impersonated,browser_session_kind:'embedded',
            configuration_version:{ready:true,enforced:true,pg_version:'7',deploy_version:'4'}};
        class Host {
            constructor() { host = this; }
            async connect() { await this.ontoolresult({_meta:{'r1/widgetOpening':receipt},structuredContent:{actor,action}}); }
            async callServerTool(tool) {
                assert.deepEqual(JSON.parse(JSON.stringify(tool)), {name:'authorize_request_widget', arguments:{action:requestId}});
                return {structuredContent:{actor:approver,action:requestId}};
            }
            async sendSizeChanged({height}) { assert.ok(height > 0); }
            async close() {}
        }
        const exports = {};
        const imports = {'react/jsx-runtime':{jsx(){return null;}},
            '@modelcontextprotocol/ext-apps':{App:Host},
            'src/platform/auth/pre-helpers':{rootReact:{render(){}}},
            'src/platform/auth/configuration-version':{readConfigurationVersion$:v=>v,sameConfigurationVersion$:(a,b)=>JSON.stringify(a)===JSON.stringify(b)},
            'src/platform/core/helpers':{browserRuntimeRequest$(route, options) {
                assert.equal(options.headers.get('X-R1-Session-Kind'), 'embedded');
                requests++; return Promise.resolve({});
            }},
        };
        const module = {exports};
        vm.runInNewContext(outputText, {exports,module, require(name){assert.ok(Object.hasOwn(imports, name), name);return imports[name];},
            AbortController, Headers, window:{setTimeout,clearTimeout},crypto:{randomUUID},
            BroadcastChannel:class {postMessage() {} close() {}},
            navigator:{locks:{request:(_key, activate) => Promise.resolve().then(activate)}},
            localStorage:{getItem:key=>states.get(key) ?? null,setItem:(key,value)=>states.set(key,value)},
            fetch:async (route, options) => {
                const body = JSON.parse(options.body);
                calls.push({route,body});
                assert.equal(options.headers['X-R1-Session-Kind'], 'embedded');
                if (route === '/api/auth/embedded/start') return {ok:true,json:async()=>({ok:1,request_id:requestId,session_id:sessionId})};
                assert.equal(route,'/api/auth/init');
                if (calls.length === 2) assert.equal(body.bootstrap, sessionId + ':' + calls[0].body.nonce);
                else assert.deepEqual(body,{});
                return {ok:true,json:async()=>init};
            }});
        return {open: () => module.exports.openRequestWidget$(), calls, get requests(){return requests;},
            supersede: () => host.ontoolresult({_meta:{'r1/widgetOpening':{...receipt,generation:'4'}},structuredContent:{actor,action:'list'}})};
    }
    for (const [action, route] of [['new','/requests?new'],['list','/requests']]) {
        const frame = fixture({action}), {context$,route$} = await frame.open();
        assert.equal(route$, route);
        assert.equal(context$.init$.real_user_ref, actor);
        assert.equal(frame.calls.length, 3);
        await context$.request_$('runtime/list', {});
        assert.equal(frame.requests,1);
        await frame.supersede();
        assert.throws(() => context$.request_$('runtime/list', {}));
        assert.equal(frame.requests,1);
    }
    for (const [options, error, requests] of [
        [{action:'unknown'}, /Invalid request window opening/, 0],
        [{stale:true}, /replaced/, 0],
        [{approver:randomUUID()}, /did not approve/, 1],
        [{impersonated:true}, /does not match/, 3],
    ]) {
        const frame = fixture(options);
        await assert.rejects(frame.open, error);
        assert.equal(frame.calls.length, requests);
    }
}
