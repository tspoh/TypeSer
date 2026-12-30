import assert from "node:assert/strict"
import path from "node:path"
import {Script} from "node:vm"
import {build} from "vite"
import {preserveClassExtensions$} from "../../platform/configurator/source-authoring.ts"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

const root = path.resolve(import.meta.dirname, "../../..")
const bundle = await build({
    root, configFile: false, envFile: false, logLevel: "error",
    resolve: {alias: {src: path.join(root, "src"), "typeser-apps.json": path.join(root, "common-resources/typeser-demo-apps.json")}},
    define: {__IS_DEV__: "1", __DEV_TOKEN__: '"fixture"', "process.env.NODE_ENV": '"production"'},
    build: {write: false, minify: false, target: "esnext", lib: {entry: path.resolve(import.meta.dirname, "accounting-design-fixture.ts"), name: "DesignTest", formats: ["iife"]}},
})
const browser = createFixtureBrowserContext()
new Script([bundle].flat().flatMap(o => o.output).find(f => f.isEntry).code).runInContext(browser, {timeout: 30000})
const {AccountingDesign$, md_chart_of_accounts, md_document, md_accounting_register, sys_any_number, sys_bool} = browser.DesignTest

class chart extends md_chart_of_accounts {
    static fields_$ = {}
    static max_ext_dimension_count$ = 0
    static accounting_flags_$ = () => []
}
class recorder extends md_document { static fields_$ = {} }
class ledger extends md_accounting_register {
    static name$ = "ledger"
    static fields_$ = {}
    static chart_of_accounts$ = undefined
    static correspondence$ = true
    static period_adjustment_length$ = 0
    static accounting_binding_$ = undefined
}
const draft = new AccountingDesign$(ledger)
let writes = 0
const host = {
    available$: [chart, recorder],
    prepare$(owner, name, role, value, original) {
        if (name === "reserved$") throw new Error("Occupied")
        return () => {
            if (original) {
                assert.equal(owner.fields_$[original.name$], original)
                delete owner.fields_$[original.name$]
                original.name$ = name
                owner.fields_$[name] = original
            }
            return this.field$(owner, name, role, value)
        }
    },
    create$() { writes++; return recorder },
    field$(owner, name, role, type) {
        writes++
        return owner.fields_$[name] ??= {metadata_$: role, name$: name, value_type$: type, code$: writes}
    },
    disable$(owner, name) { writes++; delete owner.fields_$[name] },
}
const apply = (...lines$) => draft.setRegister$(host, {chart$: chart, recorder$: null, lines$})
const amount = {name$: "amount", balance$: false, resource$: true, valueType$: sys_any_number}
const unit = {name$: "unit", balance$: true, resource$: false, valueType$: sys_bool, deny$: true}

assert.throws(() => apply(amount, {...unit, name$: "amount_dr"}), /already bound/)
assert.throws(() => apply(amount, {...unit, name$: "reserved"}), /Occupied/)
assert.throws(() => apply(amount, {...unit, name$: "account_cr"}), /reserved/)
assert.throws(() => apply(amount, {...unit, flag$: {}}), /incompatible accounting flag/)
assert.throws(() => apply({...amount, valueType$: sys_bool}), /numeric/)
assert.equal(writes, 0)
apply(amount, unit)
const before = {...ledger.fields_$}
const codes = [before.amount_dr$.code$, before.amount_cr$.code$]
const rename = draft.lines$.map(row => row.resource$ ? {...row, name$: "total"} : row)
apply(...rename)
assert.equal(ledger.fields_$.total_dr$, before.amount_dr$)
assert.equal(ledger.fields_$.total_cr$, before.amount_cr$)
assert.deepEqual([ledger.fields_$.total_dr$.code$, ledger.fields_$.total_cr$.code$], codes)
assert.equal(ledger.fields_$.amount_dr$, undefined)
assert.match(draft.source$(), /ledger\.fields_\$!\.total_dr\$/)
assert.match(draft.source$(), /deny_incomplete_values\$: true/)
ledger.correspondence$ = false
apply(...draft.lines$)
assert.ok(ledger.fields_$.total$ && ledger.fields_$.record_type$ && ledger.fields_$.account$)
assert.ok(!ledger.fields_$.total_dr$ && !ledger.fields_$.total_cr$ && !ledger.fields_$.account_dr$)
assert.ok(!draft.source$().includes("ext_dimensions_dr$"))

const source = (name, expression, extra = "") =>
    `class ${name} extends md_accounting_register {static spec_$ = {static$: () => ({
        accounting_binding_$: () => (${expression})${extra}
    })}}`
const old = source("ledger", "{resources$: [{name$: 'amount$', field$: ledger.fields_$!.amount$}]}")
const generated = source("book", "{resources$: [{name$: 'total$', field$: book.fields_$!.total$}]}")
const renameMap = new Map([["book", "ledger"]])
const merged = preserveClassExtensions$(old, generated, renameMap)
assert.match(merged, /book\.fields_\$!\.total\$/)
assert.ok(!merged.includes("amount$"))
assert.throws(() => preserveClassExtensions$(source("ledger", "build()"), generated, renameMap), /authored code/)
assert.throws(() => preserveClassExtensions$(source("ledger", "{}", ", helper$: () => 1"), generated, renameMap), /requires explicit source/)
assert.throws(() => preserveClassExtensions$(source("ledger", "{ /* memo */ resources$: [] }"), generated, renameMap), /comments/)
assert.match(preserveClassExtensions$(source("book", "{}", ", helper$: () => 1"), generated), /helper\$/)
console.log("Accounting editor checks passed (full configuration)")
