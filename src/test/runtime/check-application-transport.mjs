import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import http from "node:http";
import {stripTypeScriptTypes} from "node:module";
import {parse} from "@babel/parser";

async function main$() {
    function compile$(path$, names$, dependencies$) {
        const source$ = readFileSync(path$, "utf8");
        const nodes$ = parse(source$, {sourceType: "module", plugins: path$.endsWith(".tsx") ? ["typescript", "jsx"] : ["typescript"]}).program.body;
        const selected$ = nodes$.filter(node$ => node$.type === "ExportNamedDeclaration" &&
            (names$.includes(node$.declaration?.id?.name) ||
                node$.declaration?.declarations?.some(item$ => names$.includes(item$.id.name))));
        return new Function(...Object.keys(dependencies$), stripTypeScriptTypes(selected$.map(node$ =>
            source$.slice(node$.declaration.start, node$.declaration.end)).join("\n")) +
            `\nreturn {${names$.join(",")}};`)(...Object.values(dependencies$));
    }
    const versions$ = compile$("src/platform/auth/configuration-version.ts",
        ["readConfigurationVersion$", "configurationVersionFromHeader$", "sameConfigurationVersion$"], {});
    const version$ = {pg_version: "17", deploy_version: "3", ready: true, enforced: true};
    const browserCalls$ = [], hostCalls$ = [], observed$ = [];
    const controller$ = new AbortController();
    const {fetchAny, fetchPost} = compile$("src/platform/auth/browser-request.ts",
        ["browserRuntimeRequest$", "fetchAny", "fetchPost"], {
            ...versions$, URL, Headers, console: {log() {}}, window: {location: new URL("https://qa-www.fixture.example.test/home")},
            withRequestedUser$: url$ => url$.pathname,
            fetch: async (url$, options$) => {browserCalls$.push({url$, options$}); return Response.json({ok: 1, value: "browser"});},
        });
    const context$ = {configuration_version$: version$, observe_configuration_version$: value$ => observed$.push(value$),
        request_$: async (path$, options$) => {
            hostCalls$.push({path$, options$});
            return Response.json({ok: 1, value: "host", configuration_version: version$});
        }};
    const first$ = await fetchAny("runtime/view", {method: "POST", signal: controller$.signal}, context$);
    assert.equal(first$.value, "host"); assert.equal(browserCalls$.length, 0);
    assert.equal(hostCalls$[0].path$, "runtime/view");
    assert.equal(hostCalls$[0].options$.signal, controller$.signal);
    assert.equal(hostCalls$[0].options$.headers.get("X-PG-Version"), "17");
    assert.equal(hostCalls$[0].options$.headers.get("X-Deploy-Version"), "3");
    await fetchPost("runtime/view", {"1": "native-view"}, context$);
    assert.equal(hostCalls$[1].options$.body, '{"1":"native-view"}');
    for (const payload$ of [{ok: 1}, {ok: 1, configuration_version: {...version$, deploy_version: "4"}},
        {ok: 1, configuration_version: {...version$, ready: false}}, {ok: 1, msg: "invalid", configuration_version: version$}]) {
        const rejected$ = await fetchPost("runtime/view", {}, {...context$, request_$: async () => Response.json(payload$)});
        assert.equal(rejected$.ok, 0, "Host responses retain publication/envelope validation");
    }
    assert.equal((await fetchPost("runtime/view", {}, {...context$, request_$: async () => new Response("denied", {status: 403})})).ok, 0);
    assert.equal(browserCalls$.length, 0, "A refused host request never falls back to browser credentials");
    assert.equal((await fetchPost("runtime/view")).value, "browser");
    assert.equal(browserCalls$[0].url$, "/api/runtime/view");

    // TSR207-F03 & TSR207-N02: ordinary HTTP 403 refusals, mid-body TCP resets where response.body.cancel() rejects,
    // and cloned native responses whose sibling stream stays open must return HTTP status and X-R1-Auth-Error promptly
    // in both browser-request.ts and pre-helpers.ts.
    const openResponses$ = [];
    const refusalServer$ = http.createServer((req, res) => {
        if (req.url === "/api/auth/oauth2/ordinary-403" || req.url === "/api/runtime/ordinary-403") {
            res.writeHead(403, "Forbidden", {"Content-Type": "text/plain", "X-R1-Auth-Error": "OAuth account is disabled"});
            res.end("denied");
            return;
        }
        if (req.url === "/api/auth/oauth2/reset-403" || req.url === "/api/runtime/reset-403") {
            res.writeHead(403, "Forbidden", {
                "Content-Type": "text/plain",
                "Content-Length": "4096",
                "X-R1-Auth-Error": "OAuth provider refused login",
            });
            res.write("partial-body-before-reset", () => {
                setTimeout(() => req.socket.resetAndDestroy(), 10);
            });
            return;
        }
        if (req.url === "/api/auth/oauth2/cloned-open-403" || req.url === "/api/runtime/cloned-open-403") {
            res.writeHead(403, "Forbidden", {
                "Content-Type": "text/plain",
                "X-R1-Auth-Error": "Provider paused",
            });
            res.write("partial");
            openResponses$.push(res);
            return;
        }
        res.writeHead(404);
        res.end();
    });
    await new Promise((resolve, reject) => {
        refusalServer$.once("error", reject);
        refusalServer$.listen(0, "127.0.0.1", () => {
            refusalServer$.off("error", reject);
            resolve();
        });
    });
    const refusalOrigin$ = `http://127.0.0.1:${refusalServer$.address().port}`;
    try {
        const delayedNativeFetch$ = async (path$, options$) => {
            const response$ = await globalThis.fetch(new URL(path$, refusalOrigin$), options$);
            if (String(path$).includes("reset-403")) await new Promise(resolve => setTimeout(resolve, 60));
            return response$;
        };
        // Prove the live mid-body TCP reset really leaves native fetch's body.cancel() rejecting.
        const probeReset$ = await delayedNativeFetch$("/api/auth/oauth2/reset-403", {method: "POST"});
        assert.equal(probeReset$.status, 403);
        await assert.rejects(probeReset$.body.cancel(), /terminated|aborted|closed|reset/i);

        const liveBrowser$ = compile$("src/platform/auth/browser-request.ts",
            ["browserRuntimeRequest$", "fetchAny", "fetchPost"], {
                ...versions$, URL, Headers, console: {log() {}}, window: {location: new URL(refusalOrigin$ + "/home")},
                withRequestedUser$: url$ => `${url$.pathname}${url$.search}${url$.hash}`,
                fetch: delayedNativeFetch$,
            });
        const livePre$ = compile$("src/platform/auth/pre-helpers.ts", ["fetchAny", "fetchPost"], {
            URL, console: {log() {}}, windowLocation: new URL(refusalOrigin$ + "/home"),
            withRequestedUser$: url$ => `${url$.pathname}${url$.search}${url$.hash}`,
            isNetworkError: 0,
            fetch: delayedNativeFetch$,
        });

        // Ordinary HTTP 403 refusals.
        const browserOrdinary$ = await liveBrowser$.fetchAny("runtime/ordinary-403", {method: "POST"});
        assert.deepEqual(browserOrdinary$, {ok: 0, status: 403, er: "Forbidden"});
        const preOAuthOrdinary$ = await livePre$.fetchAny("auth/oauth2/ordinary-403", {method: "POST"});
        assert.deepEqual(preOAuthOrdinary$, {ok: 0, er: "OAuth account is disabled (HTTP 403)"});
        const preRuntimeOrdinary$ = await livePre$.fetchAny("runtime/ordinary-403", {method: "POST"});
        assert.deepEqual(preRuntimeOrdinary$, {ok: 0, er: "Forbidden"});

        // Mid-body TCP reset after HTTP 403 headers over live native fetch.
        const browserReset$ = await liveBrowser$.fetchAny("runtime/reset-403", {method: "POST"});
        assert.deepEqual(browserReset$, {ok: 0, status: 403, er: "Forbidden"});
        const preOAuthReset$ = await livePre$.fetchAny("auth/oauth2/reset-403", {method: "POST"});
        assert.deepEqual(preOAuthReset$, {ok: 0, er: "OAuth provider refused login (HTTP 403)"});
        const preRuntimeReset$ = await livePre$.fetchAny("runtime/reset-403", {method: "POST"});
        assert.deepEqual(preRuntimeReset$, {ok: 0, er: "Forbidden"});

        // Deterministic rejecting body.cancel() also preserves HTTP status and header error.
        const rejectingResponse$ = () => ({
            ok: false,
            status: 403,
            statusText: "Forbidden",
            headers: new Headers({"X-R1-Auth-Error": "Deterministic cancel failure"}),
            body: {cancel: () => Promise.reject(new TypeError("terminated"))},
        });
        const browserRejecting$ = await fetchAny("runtime/view", {method: "POST"}, {...context$, request_$: async () => rejectingResponse$()});
        assert.deepEqual(browserRejecting$, {ok: 0, status: 403, er: "Forbidden"});
        const preRejecting$ = compile$("src/platform/auth/pre-helpers.ts", ["fetchAny"], {
            URL, console: {log() {}}, windowLocation: undefined,
            withRequestedUser$: url$ => url$.pathname,
            isNetworkError: 0,
            fetch: async () => rejectingResponse$(),
        });
        assert.deepEqual(await preRejecting$.fetchAny("auth/oauth2/login", {method: "POST"}),
            {ok: 0, er: "Deterministic cancel failure (HTTP 403)"});

        // TSR207-N02: cloned native Response whose sibling reader holds the HTTP 403 body open must not block fetchAny.
        const cloneReads$ = [];
        const clonedOpenFetch$ = async (path$, options$) => {
            const response$ = await globalThis.fetch(new URL(path$, refusalOrigin$), options$);
            cloneReads$.push(response$.clone().text());
            return response$;
        };
        const clonedBrowser$ = compile$("src/platform/auth/browser-request.ts",
            ["browserRuntimeRequest$", "fetchAny"], {
                ...versions$, URL, Headers, console: {log() {}}, window: {location: new URL(refusalOrigin$ + "/home")},
                withRequestedUser$: url$ => `${url$.pathname}${url$.search}${url$.hash}`,
                fetch: clonedOpenFetch$,
            });
        const clonedPre$ = compile$("src/platform/auth/pre-helpers.ts", ["fetchAny"], {
            URL, console: {log() {}}, windowLocation: new URL(refusalOrigin$ + "/home"),
            withRequestedUser$: url$ => `${url$.pathname}${url$.search}${url$.hash}`,
            isNetworkError: 0,
            fetch: clonedOpenFetch$,
        });
        const raceWithin$ = (promise$, label$) => Promise.race([
            promise$,
            new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for ${label$} while cloned body stayed open`)), 250).unref()),
        ]);
        const clonedBrowserResult$ = await raceWithin$(clonedBrowser$.fetchAny("runtime/cloned-open-403", {method: "POST"}), "browser-request fetchAny");
        assert.deepEqual(clonedBrowserResult$, {ok: 0, status: 403, er: "Forbidden"});
        assert.equal(openResponses$.length, 1, "Server response body must still be held open when browser-request returns");

        const clonedPreResult$ = await raceWithin$(clonedPre$.fetchAny("auth/oauth2/cloned-open-403", {method: "POST"}), "pre-helpers fetchAny");
        assert.deepEqual(clonedPreResult$, {ok: 0, er: "Provider paused (HTTP 403)"});
        assert.equal(openResponses$.length, 2, "Server response body must still be held open when pre-helpers returns");

        for (const res$ of openResponses$) {
            if (!res$.writableEnded) res$.end("-done");
        }
        assert.deepEqual(await Promise.all(cloneReads$), ["partial-done", "partial-done"]);
    } finally {
        for (const res$ of openResponses$) {
            if (!res$.destroyed) res$.destroy();
        }
        await new Promise(resolve => { refusalServer$.close(resolve); refusalServer$.closeAllConnections?.(); });
    }

    // The current ordinary API codec cannot represent the existing native request's columns$ role.
    class AttrRef$ {} class AttrScalar$ {} class AttrTable$ {} class AttrUnknown$ {}
    class MdMemory$ {} class MdBoolean$ {} class MdNumber$ {} class MdString$ {}
    const {apiMemoryObjectContract$} = compile$("src/platform/configurator/api-source.ts", ["apiMemoryObjectContract$"], {
        attr_ref: AttrRef$, attr_scalar: AttrScalar$, attr_table: AttrTable$, md_memory_object: MdMemory$,
        md_boolean: MdBoolean$, md_number: MdNumber$, md_string: MdString$,
    });
    const native$ = readFileSync("src/platform/query/dynamic-view.ts", "utf8");
    assert.match(native$, /columns\$: \{role: attr_unknown, type: null, code\$: 2\}/);
    class Request$ extends MdMemory$ {static fields_$ = {columns$: new AttrUnknown$()};}
    assert.throws(() => apiMemoryObjectContract$(Request$, [{id: 2, new_name: "columns$"}]),
        {message: "Unsupported API field columns: only scalar, typed reference and Memory Object table fields are supported"});
    console.log("PASS instance transport: host/browser separation, native body, cancellation signal, epochs, refusal without credential fallback; current native/API codec incompatibility reproduced");
}
await main$();
