// node src/test/runtime/check-wide-view.mjs <file produced by psql -XqAt -f src/test/postgres/check-wide-view.sql>
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

const source = name => readFileSync("src/platform/query/dynamic-view-" + name, "utf8")
const moduleURL = code => "data:text/javascript;base64," + Buffer.from(stripTypeScriptTypes(code)).toString("base64")
// Only the identity functions are imported by the wire reader.
const index = moduleURL(source("branch-index.ts").split("export class DynamicViewBranchIndex$")[0])
const {decodeDynamicViewBranchWindow$} = await import(moduleURL(
    source("branch-wire.ts").replace("src/platform/query/dynamic-view-branch-index", index)))

// The flat decoder and totals reader are private to the form. Extract their actual bodies.
const ui = source("ui.tsx")
const declarations = parse(ui, {sourceType: "module", plugins: ["typescript", "jsx"]})
    .program.body.map(node => node.declaration ?? node)
const decoder = declarations.find(node => node.type === "FunctionDeclaration" && node.id?.name === "decodeDynamicViewResponse$")
const totals = declarations.filter(node => node.type === "ClassDeclaration").flatMap(node => node.body.body)
    .find(node => node.type === "ClassMethod" && node.key.name === "take_report_$")
assert.ok(decoder && totals)
const {decodeDynamicViewResponse$, Reader} = await import(moduleURL(`
    const q_dynamic_view_api_res = {fields_$: {data$: {code$: 1}, refs$: {code$: 2}, report$: {code$: 14}}}
    export ${ui.slice(decoder.start, decoder.end)}
    export class Reader {
        report_projection_$(fields) {
            return {flags$: fields.map(() => true), indexes$: fields.map((_,i) => i)}
        }
        ${ui.slice(totals.start, totals.end)}
    }
`))
const reader = new Reader()
const samples = readFileSync(process.argv[2], "utf8").trim().split(/\r?\n/).map(line => JSON.parse(line))
const seen = new Set()
for (const {n, operation, reply} of samples) {
    const fields = Array.from({length: n}, (_, i) => ({name$: "value_" + (i + 1) + "$"}))
    const expected = fields.map((_, i) => (i + 1) * 17)
    const count = operation === "flat" ? reply[1].length : reply[14][0]
    assert.ok(count === 0 || count === 1)
    seen.add([n, operation, count].join("/"))
    if (operation !== "flat") {
        const report = reader.take_report_$(reply, fields)
        assert.deepEqual(report.sums$, count ? expected : expected.map(() => 0))
    }
    if (reply[4]) {
        const tree = operation === "tree"
        const decoded = decodeDynamicViewBranchWindow$(reply, {
            mode$: tree ? 1 : 2, levels$: tree ? [] : [[1]],
            scope$: tree ? null : operation === "group" ? [] : reply[4][2],
            projection_count$: n, max_rows$: 1000, snapshot$: n + operation,
            validate_detail_key_$: key => assert.equal(key, reply[2][0][-1]),
        })
        assert.equal(decoded.rows$.length, count)
        if (count) assert.deepEqual(decoded.rows$[0].payload$.values$, operation === "group" ? Array(n).fill(null) : expected)
    } else {
        if (operation === "window") delete reply[3]
        const {data$, refs$} = decodeDynamicViewResponse$(reply, null, fields, false)
        assert.equal(data$.length, operation === "totals" ? 0 : count)
        if (data$.length) assert.deepEqual(data$[0], [0, refs$[0][-1], ...expected])
    }
}
for (const n of [1,98,99,100,101,201]) for (const count of [0,1]) {
    for (const operation of ["flat","window","export","totals","tree","group",...(count ? ["detail"] : [])])
        assert.ok(seen.has([n, operation, count].join("/")), operation + " at " + n)
}
console.log("PASS", seen.size, "wide View responses, row keys, projections and totals")
