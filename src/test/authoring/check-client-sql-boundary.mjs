import assert from "node:assert/strict"
import {readFile,readdir} from "node:fs/promises"
import {join,posix} from "node:path"
import {parse} from "@babel/parser"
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
// Also guard the runtime -> configurator dependency boundary so runtime bundles never import configurator modules.
function isConfiguratorSpecifier$(filePath$, specifier$) {
    if (typeof specifier$ !== "string") return false
    if (specifier$.startsWith("src/platform/configurator/")) return true
    if (!specifier$.startsWith(".")) return false
    const resolved$ = posix.normalize(posix.join(posix.dirname(filePath$), specifier$))
    return resolved$.startsWith("src/platform/configurator/")
}

function findRuntimeConfiguratorImports$(filePath$, text$) {
    const ast$ = parse(text$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const violations$ = []
    const visit$ = node$ => {
        if (!node$ || typeof node$ !== "object") return
        if (node$.type === "ImportDeclaration") {
            const typeOnly$ = node$.importKind === "type" ||
                (node$.specifiers.length > 0 && node$.specifiers.every(s$ => s$.importKind === "type"))
            if (!typeOnly$ && isConfiguratorSpecifier$(filePath$, node$.source?.value)) {
                violations$.push(`import from ${JSON.stringify(node$.source.value)}`)
            }
            return
        }
        if ((node$.type === "ExportNamedDeclaration" || node$.type === "ExportAllDeclaration") && node$.source) {
            const typeOnly$ = node$.exportKind === "type" ||
                (node$.type === "ExportNamedDeclaration" && node$.specifiers.length > 0 && node$.specifiers.every(s$ => s$.exportKind === "type"))
            if (!typeOnly$ && isConfiguratorSpecifier$(filePath$, node$.source.value)) {
                violations$.push(`export from ${JSON.stringify(node$.source.value)}`)
            }
            return
        }
        if (node$.type === "ImportExpression" && node$.source?.type === "StringLiteral") {
            if (isConfiguratorSpecifier$(filePath$, node$.source.value)) {
                violations$.push(`dynamic import(${JSON.stringify(node$.source.value)})`)
            }
        }
        if (node$.type === "CallExpression" && node$.callee?.type === "Import" && node$.arguments[0]?.type === "StringLiteral") {
            if (isConfiguratorSpecifier$(filePath$, node$.arguments[0].value)) {
                violations$.push(`dynamic import(${JSON.stringify(node$.arguments[0].value)})`)
            }
        }
        for (const value$ of Object.values(node$)) {
            if (Array.isArray(value$)) value$.forEach(visit$)
            else if (value$ && typeof value$ === "object" && "type" in value$) visit$(value$)
        }
    }
    visit$(ast$.program)
    return violations$
}

assert.deepEqual(
    findRuntimeConfiguratorImports$("src/platform/runtime/sample.ts", 'import type {Foo} from "src/platform/configurator/root-layout"\nimport {type Bar} from "../configurator/site-policy"'),
    [],
    "Type-only configurator imports remain permitted",
)
for (const [label$, snippet$] of [
    ["multi-line import", 'import {\n  helper$\n} from "src/platform/configurator/site-policy"'],
    ["relative import", 'import {helper$} from "../configurator/site-policy"'],
    ["side-effect import", 'import "../configurator/site-policy"'],
    ["re-export", 'export {helper$} from "../configurator/site-policy"'],
    ["dynamic import", 'const mod = () => import("../configurator/site-policy")'],
]) {
    assert.ok(
        findRuntimeConfiguratorImports$("src/platform/runtime/sample.ts", snippet$).length > 0,
        `Runtime/configurator boundary guard must catch ${label$}`,
    )
}

const platform = "src/platform"
for (const file of await readdir(platform, {recursive: true, withFileTypes: true})) {
    if (!file.isFile() || !/\.tsx?$/.test(file.name)) continue
    const name = join(file.parentPath, file.name)
    const normalized$ = name.replaceAll("\\", "/")
    const text = await readFile(name, "utf8")
    assert.doesNotMatch(text, /["'][\w$]+\$["']\s+in\s+/, name)
    if (/^src\/platform\/(runtime|metadata|query|ui)\//.test(normalized$)) {
        const violations$ = findRuntimeConfiguratorImports$(normalized$, text)
        assert.deepEqual(violations$, [], `${name} must not runtime-import src/platform/configurator/: ${violations$.join(", ")}`)
    }
}
console.log("PASS platform uses minifier-safe property checks and preserves runtime/configurator boundary")
