import assert from "node:assert/strict"
import {readFile,readdir} from "node:fs/promises"
import {join} from "node:path"
import {configurationSqlBoundary, projectClientSql$} from "../../tooling/configuration-sql-boundary.mjs"

async function checkClientSqlBoundary$() {
    const fixtures$ = [
        ['export const view = {query_text$: "select private_value from secret_table", title$: "Public"}',
            'export const view = {query_text$: "", title$: "Public"}'],
        ['export const views = [{nested$: {"query_text$": `select ${privateName$} from secret_table`}}]',
            'export const views = [{nested$: {"query_text$": ""}}]'],
        ['export class View {declare query_text$: string; spec = {query_text$: {role: attr_scalar, type: sys_string}}}',
            'export class View {declare query_text$: string; spec = {query_text$: {role: attr_scalar, type: sys_string}}}'],
        ['export function edit(value) {value.query_text$ = input; return {query_text$: value.query_text$}}',
            'export function edit(value) {value.query_text$ = input; return {query_text$: value.query_text$}}'],
        ['export const title = "Public"', 'export const title = "Public"'],
    ]
    for (const [source$, expected$] of fixtures$) {
        const projected$ = projectClientSql$(source$)
        assert.equal(projected$, expected$)
        assert.equal(projectClientSql$(projected$), projected$, "Client projection must be idempotent")
    }
    const actual$ = await readFile("src/test/fixtures/client-sql-source.txt", "utf8")
    const projected$ = projectClientSql$(actual$)
    assert.notEqual(projected$, actual$, "The structured custom-query fixture must lose its SQL literal")
    assert.equal(projectClientSql$(projected$), projected$)
    console.log(`PASS: ${fixtures$.length} client SQL projection fixtures and structured custom-query source fixture`)
}
await checkClientSqlBoundary$()

const runtime = configurationSqlBoundary()
let handle
const server = {middlewares: {use(callback) { handle = callback }}}
configurationSqlBoundary(true).configureServer(server)
assert.equal(handle, undefined, "The configurator owns its SQL sources")
runtime.configureServer(server)
for (const [url, expected] of [
    ["/forms/Report%20Layout.S%51L?raw", "empty"],
    ["/forms/view.sQl#fragment", "empty"],
    ["/forms/calendar.tsx?title=report.sql", "next"],
    ["/forms/invalid%zz.tsx", "bad request"],
]) {
    let result
    const response = {setHeader() {}, end(value) {
        if (this.statusCode !== 400) assert.equal(value, 'export default "";')
        result = this.statusCode === 400 ? "bad request" : "empty"
    }}
    handle({url}, response, () => { result = "next" })
    assert.equal(result, expected, url)
}
assert.equal(runtime.load("Report.SQL#fragment"), 'export default "";')
assert.equal(configurationSqlBoundary(true).load("Report.SQL?raw"), undefined)
assert.equal(runtime.transform('export const v = {query_text$: "select 1"}', "view.TSX#fragment").code,
    'export const v = {query_text$: ""}')
console.log("PASS the application and configurator keep their separate SQL source boundaries")

// Terser renames dollar properties. A quoted operand of "in" would keep its source spelling.
const platform = "src/platform"
for (const file of await readdir(platform, {recursive: true, withFileTypes: true})) {
    if (!file.isFile() || !/\.tsx?$/.test(file.name)) continue
    const name = join(file.parentPath, file.name)
    assert.doesNotMatch(await readFile(name, "utf8"), /["'][\w$]+\$["']\s+in\s+/, name)
}
console.log("PASS platform uses minifier-safe property checks")
