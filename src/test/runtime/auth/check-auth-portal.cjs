// Run the actual shared auth launcher with bounded local HTTP/window doubles.
// No provider requests, browser sessions or persisted credentials are used.
async function checkAuthPortal$() {
    const assert$ = require('node:assert/strict');
    const fs$ = require('node:fs');
    const vm$ = require('node:vm');
    const parser$ = require('@babel/parser');
    const {transformWithOxc: transform$} = require('vite');
    function functions$(path$) {
        const source$ = fs$.readFileSync(path$, 'utf8');
        const ast$ = parser$.parse(source$, {sourceType: 'module', plugins: ['typescript', 'jsx']});
        return ast$.program.body.map(node$ => node$.declaration ?? node$)
            .filter(node$ => node$.type === 'FunctionDeclaration')
            .map(node$ => source$.slice(node$.start, node$.end)).join('\n');
    }
    const code$ = (await transform$(functions$('src/platform/auth/auth-intent.ts') + '\n' +
        functions$('src/platform/auth/auth-launch.tsx'),
        'auth-portal-test.tsx', {jsx: {runtime: 'classic'}})).code;
    const transportSource$ = fs$.readFileSync('src/platform/auth/pre-helpers.ts', 'utf8');
    const transportAst$ = parser$.parse(transportSource$, {sourceType: 'module', plugins: ['typescript']});
    const fetchAnyDeclaration$ = transportAst$.program.body.flatMap(node$ => {
        const declaration$ = node$.declaration ?? node$;
        return declaration$.type === 'VariableDeclaration' ? declaration$.declarations : [];
    }).find(declaration$ => declaration$.id.name === 'fetchAny');
    assert$.ok(fetchAnyDeclaration$, 'Read the real HTTP response adapter.');
    const transportCode$ = (await transform$('const ' + transportSource$.slice(fetchAnyDeclaration$.start, fetchAnyDeclaration$.end) + ';',
        'auth-transport-test.ts', {})).code;
    const transportContext$ = vm$.createContext({URL, isNetworkError: 0, windowLocation: new URL('https://auth.example.test/'),
        withRequestedUser$: url$ => url$.pathname, console: {log() {}},
        fetch: async () => new Response(null, {status: 403, statusText: 'Forbidden',
            headers: {'X-R1-Auth-Error': 'Microsoft did not verify the email domain owner'}})});
    vm$.runInContext(transportCode$, transportContext$);
    const authRefusal$ = await vm$.runInContext('fetchAny("auth/oauth2/example/microsoft", {})', transportContext$);
    assert$.equal(authRefusal$.er, 'Microsoft did not verify the email domain owner (HTTP 403)');
    const otherRefusal$ = await vm$.runInContext('fetchAny("runtime/example", {})', transportContext$);
    assert$.equal(otherRefusal$.er, 'Forbidden', 'Auth diagnostics must not change other HTTP failures.');
    const origin$ = 'https://site.example.test';
    const mode$ = Buffer.from(origin$).toString('base64');
    const request$ = '0199cccc-0000-7000-8000-000000000001';
    const browserState$ = '0199cccc-0000-7000-8000-000000000002';
    const resource$ = 'https://api.example.test/api/runtime-mcp/open-ai';
    const callback$ = 'https://client.example.test/callback?code=synthetic-one-use';
    async function run$(options$ = {}) {
        const listeners$ = new Set(), messages$ = [], calls$ = [], rendered$ = [];
        const storage$ = options$.storage ?? new Map(options$.saved ? [['r1-auth-intent', JSON.stringify(options$.saved)]] : []);
        const result$ = {messages: messages$, calls: calls$, rendered: rendered$, storage: storage$, closed: false};
        const opener$ = options$.browser ? {postMessage(message$, target$) {
            assert$.equal(target$, origin$);
            messages$.push(message$);
            queueMicrotask(() => {
                for (const listener$ of [...listeners$]) listener$({origin: origin$, source: opener$,
                    data: {kind: 'r1-auth-accepted', state: message$.state, ok: 1}});
            });
        }} : null;
        const window$ = {opener: opener$, location: {href: 'auth-page'},
            addEventListener(name$, callback$) { if (name$ === 'message') listeners$.add(callback$); },
            removeEventListener(name$, callback$) { if (name$ === 'message') listeners$.delete(callback$); },
            setTimeout, clearTimeout, close() {result$.closed = true;}};
        result$.window = window$;
        const context$ = vm$.createContext({URL, URLSearchParams, TextDecoder, Uint8Array, atob,
            WINDOW: window$, initPathname: '/' + mode$ + (options$.providerReturn ? '/' + (options$.provider ?? 'google') : ''),
            initSearch: options$.query ?? '?login_request=' + request$,
            sessionStorage: {getItem: key$ => storage$.get(key$) ?? null,
                setItem: (key$, value$) => storage$.set(key$, value$), removeItem: key$ => storage$.delete(key$)},
            React: {createElement: (type$, props$) => ({type: type$, props: props$})},
            rootReact: {render: value$ => rendered$.push(value$.props)},
            fetchPost: async path$ => {
                calls$.push(path$);
                const route$ = path$.split('?', 1)[0];
                if (route$.endsWith('/context')) return {ok: 1, opener_origin: origin$, debug_allowed: false, external_providers_allowed: true, apple_sign_in_enabled: true, microsoft_sign_in_enabled: true,
                    delivery: options$.browser ? 'browser' : 'redirect', provider_intent: options$.browser ? '' : request$,
                    client_id: 'test-client', resource: resource$, ...options$.context};
                if (/\/(google|apple|microsoft)\/start$/.test(route$)) return {ok: 1, authorization_url: 'https://provider.example.test/sign-in'};
                if (/\/(google|apple|microsoft)$/.test(route$)) return options$.completion ?? {ok: 1, authorization_redirect: callback$};
                if (route$.endsWith('/cancel')) return {ok: 1, authorization_redirect: 'https://client.example.test/callback?error=access_denied'};
                throw new Error('Unexpected test HTTP route: ' + path$);
            }});
        vm$.runInContext(code$, context$);
        await context$.launchAuth$(function AuthForm$() {});
        return result$;
    }
    const browser$ = await run$({browser: true, query: '?state=' + browserState$});
    assert$.equal(browser$.rendered[0].initialError$, '');
    assert$.equal(browser$.rendered[0].connectionLabel$, '');
    assert$.equal(browser$.calls.length, 1, 'Opening the shared form must not automatically start provider login.');
    const restricted$ = await run$({browser: true, query: '?state=' + browserState$, context: {external_providers_allowed: false}});
    assert$.equal(restricted$.rendered[0].externalProvidersAllowed$, false);
    await assert$.rejects(restricted$.rendered[0].onAppleStart$(), /does not support Apple or Microsoft/);
    await assert$.rejects(restricted$.rendered[0].onMicrosoftStart$(), /does not support Apple or Microsoft/);
    assert$.equal(restricted$.calls.length, 1, 'Excluded configurations must not start external provider requests.');
    const appleDisabled$ = await run$({browser: true, query: '?state=' + browserState$, context: {apple_sign_in_enabled: false}});
    assert$.equal(appleDisabled$.rendered[0].appleSignInEnabled$, false);
    await assert$.rejects(appleDisabled$.rendered[0].onAppleStart$(), /currently disabled/);
    assert$.equal(appleDisabled$.calls.length, 1, 'Disabled Apple must not start a provider request.');
    await appleDisabled$.rendered[0].onMicrosoftStart$();
    assert$.ok(appleDisabled$.calls.at(-1).split('?', 1)[0].endsWith('/microsoft/start'));
    for (const enabled$ of [false, undefined]) {
        const microsoftDisabled$ = await run$({browser: true, query: '?state=' + browserState$, context: {microsoft_sign_in_enabled: enabled$}});
        assert$.equal(microsoftDisabled$.rendered[0].microsoftSignInEnabled$, false);
        await assert$.rejects(microsoftDisabled$.rendered[0].onMicrosoftStart$(), /currently disabled/);
        assert$.equal(microsoftDisabled$.calls.length, 1, 'Missing or false Microsoft enable flag must not start a provider request.');
    }
    await browser$.rendered[0].onGoogleStart$();
    assert$.equal(browser$.window.location.href, 'https://provider.example.test/sign-in');
    assert$.deepEqual(browser$.messages.map(message$ => message$.kind), ['r1-auth-provider-return', 'r1-auth-provider-start']);
    const browserReturn$ = await run$({browser: true, providerReturn: true,
        query: '?code=provider-code&state=provider-state', saved: {origin: origin$, state: browserState$, login_request: '', provider: 'google'},
        completion: {ok: 1, session_id: browserState$, secret: 'synthetic-bootstrap-secret'}});
    assert$.equal(browserReturn$.closed, true);
    assert$.equal(browserReturn$.window.location.href, 'auth-page');
    assert$.equal(browserReturn$.messages.at(-1).kind, 'r1-auth-result');
    assert$.equal(browserReturn$.messages.at(-1).secret, 'synthetic-bootstrap-secret');
    const portal$ = await run$();
    assert$.equal(portal$.rendered[0].initialError$, '');
    assert$.equal(portal$.rendered[0].connectionLabel$, 'Connect test-client to ' + resource$);
    assert$.equal(portal$.messages.length, 0, 'External login must not require a browser opener.');
    assert$.equal(portal$.calls.length, 1);
    await portal$.rendered[0].onGoogleStart$();
    assert$.equal(new URL(portal$.calls.at(-1), 'https://auth.example.test').searchParams.get('login_request'), request$);
    assert$.equal(portal$.window.location.href, 'https://provider.example.test/sign-in');
    const saved$ = {origin: origin$, state: request$, login_request: request$, provider: 'google'};
    const returned$ = await run$({providerReturn: true, query: '?code=provider-code&state=provider-state', saved: saved$});
    assert$.equal(returned$.window.location.href, callback$);
    assert$.equal(returned$.storage.has('r1-auth-intent'), false);
    assert$.equal(returned$.messages.length, 0);
    assert$.equal(returned$.rendered.length, 0);
    assert$.ok(returned$.calls.every(path$ => new URL(path$, 'https://auth.example.test').searchParams.get('login_request') === request$));
    for (const browserMode$ of [false, true]) {
        const providerIntent$ = {origin: origin$, state: browserMode$ ? browserState$ : request$,
            login_request: browserMode$ ? '' : request$, provider: 'microsoft'};
        const failed$ = await run$({browser: browserMode$, providerReturn: true, provider: 'microsoft',
            query: '?code=first-provider-code&state=first-provider-state', saved: providerIntent$,
            completion: {ok: 0, er: 'Microsoft did not verify the email domain owner (HTTP 403)'}});
        assert$.match(failed$.rendered[0].initialError$, /did not verify the email domain owner/);
        assert$.equal(JSON.parse(failed$.storage.get('r1-auth-intent')).provider, 'microsoft');
        const repeated$ = await run$({browser: browserMode$, providerReturn: true, provider: 'microsoft',
            query: '?code=first-provider-code&state=first-provider-state', storage: failed$.storage});
        assert$.match(repeated$.rendered[0].initialError$, /provider callback has already run/);
        assert$.ok(!repeated$.rendered[0].initialError$.includes('Debug'));
        assert$.ok(!repeated$.calls.some(path$ => path$.split('?', 1)[0].endsWith('/microsoft')),
            'The same provider callback must not be exchanged twice.');
        const fresh$ = await run$({browser: browserMode$, providerReturn: true, provider: 'microsoft',
            query: '?code=new-provider-code&state=new-provider-state', storage: failed$.storage,
            completion: browserMode$ ? {ok: 1, session_id: browserState$, secret: 'synthetic-bootstrap-secret'} : undefined});
        assert$.ok(fresh$.calls.some(path$ => path$.split('?', 1)[0].endsWith('/microsoft')),
            'A fresh provider state must be accepted within the same browser/OAuth request.');
        assert$.equal(fresh$.closed, browserMode$);
        assert$.equal(fresh$.window.location.href, browserMode$ ? 'auth-page' : callback$);
    }
    for (const [provider$, callbackName$] of [['apple', 'onAppleStart$'], ['microsoft', 'onMicrosoftStart$']]) {
        for (const browserMode$ of [false, true]) {
            const started$ = await run$({browser: browserMode$, query: browserMode$ ? '?state=' + browserState$ : '?login_request=' + request$});
            await started$.rendered[0][callbackName$]();
            assert$.ok(started$.calls.at(-1).split('?', 1)[0].endsWith('/' + provider$ + '/start'));
            const providerIntent$ = JSON.parse(started$.storage.get('r1-auth-intent'));
            assert$.equal(providerIntent$.provider, provider$);
            const finished$ = await run$({browser: browserMode$, providerReturn: true, provider: provider$,
                query: '?code=provider-code&state=provider-state', saved: providerIntent$,
                completion: browserMode$ ? {ok: 1, session_id: browserState$, secret: 'synthetic-bootstrap-secret'} : undefined});
            assert$.ok(finished$.calls.at(-1).split('?', 1)[0].endsWith('/' + provider$));
            assert$.equal(finished$.closed, browserMode$);
            assert$.equal(finished$.window.location.href, browserMode$ ? 'auth-page' : callback$);
        }
    }
    const cancelled$ = await run$();
    await cancelled$.rendered[0].onLeave$();
    assert$.equal(cancelled$.window.location.href, 'https://client.example.test/callback?error=access_denied');
    assert$.equal(cancelled$.storage.has('r1-auth-intent'), false);
    let refused$ = 0;
    for (const options$ of [
        {context: {provider_intent: browserState$}},
        {context: {delivery: 'browser'}},
        {context: {delivery: 'unknown'}},
        {context: {ok: 0}},
        {context: {client_id: null}},
        {query: '?state=' + browserState$, context: {delivery: 'browser', provider_intent: ''}},
        {providerReturn: true, query: '?code=provider-code&state=provider-state', saved: {...saved$, origin: 'https://other.example.test'}},
        {providerReturn: true, provider: 'microsoft', query: '?code=provider-code&state=provider-state', saved: saved$},
        {providerReturn: true, provider: 'microsoft', query: '?code=provider-code&state=provider-state', saved: {...saved$, provider: 'microsoft'}, context: {external_providers_allowed: false}},
        {providerReturn: true, provider: 'microsoft', query: '?code=provider-code&state=provider-state', saved: {...saved$, provider: 'microsoft'}, context: {microsoft_sign_in_enabled: false}},
        {providerReturn: true, provider: 'apple', query: '?code=provider-code&state=provider-state', saved: {...saved$, provider: 'apple'}, context: {apple_sign_in_enabled: false}},
        {providerReturn: true, provider: 'apple', query: '?error=user_cancelled_authorize&state=provider-state', saved: {...saved$, provider: 'apple'}},
        {providerReturn: true, query: '?error=access_denied', saved: saved$},
        {providerReturn: true, query: '?code=provider-code&state=provider-state', saved: saved$, completion: {ok: 0, msg: ['e:Account is unavailable']}},
        {providerReturn: true, query: '?code=provider-code&state=provider-state', saved: saved$, completion: {ok: 1}}
    ]) {
        const failed$ = await run$(options$);
        assert$.ok(failed$.rendered[0].initialError$, 'Invalid context/completion must fixture_a an error.');
        assert$.equal(failed$.window.location.href, 'auth-page');
        assert$.equal(failed$.messages.length, 0);
        refused$++;
    }
    console.log(`PASS shared auth form: browser/provider return, opener-free connection/provider return, cancellation, ${refused$} refusals; real launcher, local doubles only.`);
}
checkAuthPortal$().catch(error$ => {console.error(error$); process.exitCode = 1;});
