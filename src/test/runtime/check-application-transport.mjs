import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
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
