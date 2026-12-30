import assert from "node:assert/strict"
import path from "node:path"
import {runInNewContext} from "node:vm"
import {rolldown} from "rolldown"

async function loadClientModule(file) {
    const src = path.resolve(import.meta.dirname, "../..")
    const bundle = await rolldown({input:path.join(src, "platform", file), resolve:{alias:{src}}})
    try {
        const {output} = await bundle.generate({format:"iife", name:"SkdTest", codeSplitting:false})
        return runInNewContext(output[0].code + "\nSkdTest", {Headers, Response, console, structuredClone})
    } finally {
        await bundle.close()
    }
}

async function checkTransport() {
    const {createSkdClient$, executeSkdReportHeadless$, SkdClientError$} = await loadClientModule("skd/client.ts")
    const version = {pg_version:"42", deploy_version:"7", ready:true, enforced:true}
    const observed = [], requests = []
    let reply = version
    const requestContext$ = {
        configuration_version$: version,
        observe_configuration_version$: next => observed.push(next),
        request_$: async (path, init) => {
            requests.push({path, init, body:JSON.parse(init.body)})
            return Response.json({ok:1,data:{stream:[]}}, {headers:{"X-Configuration-Version":JSON.stringify(reply)}})
        }
    }
    const signal = new AbortController().signal
    const client = createSkdClient$({windowId:"parent", requestContext$})
    await client.settingsRead("301", "WarehouseChart", signal)
    await client.forWindow("child").execute({reportCode:"demo_sales_analysis"})
    await executeSkdReportHeadless$({reportCode:"301", requestContext$, windowId:"widget"})
    assert.equal(requests.length, 4)
    for (const {path,init} of requests) {
        assert.equal(path,"runtime/skd_report")
        assert.equal(init.headers.get("X-PG-Version"),"42")
        assert.equal(init.headers.get("X-Deploy-Version"),"7")
    }
    assert.equal(requests[0].init.signal, signal)
    assert.equal(requests[0].body.reportTypeCode, 301)
    assert.equal("reportCode" in requests[0].body, false)
    assert.equal(requests[1].body.reportCode, "demo_sales_analysis")
    assert.equal(requests[1].body.windowId, "child")
    assert.equal(requests[2].body.reportTypeCode, 301)
    assert.equal(requests[3].body.action, "close_window")
    reply = {...version, pg_version:"43"}
    await assert.rejects(client.settingsRead("301"), e => e instanceof SkdClientError$ && /updated/.test(e.message))
    assert.equal(observed.at(-1).pg_version, "43")
    const custom = createSkdClient$({transport: async (_path, body) => ({ok:1, data:{windowId:body.windowId}})})
    assert.equal((await custom.forWindow("custom").execute({reportCode:"x"})).windowId, "custom")
}

async function checkDescribe() {
    const {rewriteRegisterFunctionsForDescribe$} = await loadClientModule("configurator/skd-describe-client.ts")
    const sql = 'CREATE FUNCTION "demo"."a_reg_123"() RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT 1; END;'
    const untouched = "E'x\\'a_reg_123()', 'a_reg_123()', $$a_reg_123()$$, other.a_reg_123() /* a_reg_123() */ -- a_reg_123()"
    const result = rewriteRegisterFunctionsForDescribe$(
        'SELECT "demo"."a_reg_123"(), demo.a_reg_123(), "a_reg_123"(), ' + untouched,
        "demo", [{name:"a_reg_123",sql}])
    assert.equal(result.querySql, "SELECT pg_temp.a_skd_tmp_a_reg_123(), pg_temp.a_skd_tmp_a_reg_123(), pg_temp.a_skd_tmp_a_reg_123(), " + untouched)
    assert.equal(result.tempFunctions[0], sql.replace('"demo"."a_reg_123"', "pg_temp.a_skd_tmp_a_reg_123"))
}

async function checkPublication() {
    const {compileReportForPublication$} = await loadClientModule("skd/schema-compiler.ts")
    const report = {
        queryText:"SELECT 1 AS amount", queryLanguage:"sql",
        fields:[{logicalId:1, field:"amount", dataPath:"amount", title:"Amount", scalarKind:"decimal", ordinal:1}],
        fieldTemplates:[{kind:"field", areaRole:"field", templateName:"SummaryTpl", sectionName:"Amount", field:"amount", parameters:[]}],
    }
    const options = {reportCode:"summary",templateCodes:new Map([["SummaryTpl",912]])}
    const single = compileReportForPublication$(report, options)
    assert.equal(single.default_settings.templateBindings[0].templateCode,912)
    const multiple = compileReportForPublication$({...report,variants:[{name:"Main",settings:{}}]}, options)
    assert.equal(multiple.templates[0].templateCode,912)
    assert.equal(multiple.variants[0].templateBindings[0].templateCode,912)
    assert.throws(() => compileReportForPublication$(report,{...options,templateCodes:new Map()}),/Unknown template/)
}

await checkTransport()
await checkDescribe()
await checkPublication()
console.log("PASS SKD transport, version changes, child windows, headless execution, register Describe and template publication")
