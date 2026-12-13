import assert from "node:assert/strict"
import path from "node:path"
import {Script} from "node:vm"
import {build} from "vite"
import {runtimeBuild, runtimePropertyNames} from "../../tooling/package-sources.mjs"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

// Exercise the published demo metadata with the standard form, its materialized
// controls and the runtime request envelope. The PostgreSQL suite covers dispatch.
const source = `
import {configuration, app_site, demo_sku_stock, demo_sku_cost} from "solutions.demo/demo_typeser/md"
import {forms} from "solutions.demo/demo_typeser/md-forms"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {md_form} from "src/platform/metadata/metadata"
import {app_manager} from "src/platform/runtime/app-manager"
import {prepareSystemMenu$} from "src/platform/runtime/app-system-menu"
import {LiveCapabilities$} from "src/platform/runtime/live-capabilities"
import {persistentGuid$} from "src/platform/runtime/impl-ref"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {ui_enum_dialog_return_code} from "src/platform/ui/model/ui-enums"

export async function check() {
    const grants = {epoch:"1", types:{3457:1,3522:1}, commands:{}, system:7, system_ext:8}
    const capabilities = new LiveCapabilities$(grants, () => "administrator", async () => ({...grants,epoch:"2",types:{}}))
    let totals, confirm = false, submitted = [], confirms = 0, resume, invalid = false
    class totals_shell extends md_form {
        static spec_$ = {staticFieldValues$: () => ({code$:63932})}
        static get standard_forms_$() {return app_manager.standard_forms_$}
        static render_form_$(form) {form.capabilities$=capabilities; return null}
        async open_form$(type, params) {
            if (type === app_manager.standard_forms_$.sys_ui_do_query_box) {
                confirms++
                if (confirms === 1) await new Promise(resolve => {resume = resolve})
                return confirm ? ui_enum_dialog_return_code.yes$ : ui_enum_dialog_return_code.no$
            }
            if (type !== app_manager.standard_forms_$.sys_ui_recalculate_totals) throw Error("Unexpected standard form")
            totals = new RuntimeForm(type, params, this)
            await totals.when_initialized_$()
        }
    }
    initMetadata(configuration, true, [...forms,totals_shell])
    const manager = new RuntimeForm(totals_shell, {classes$:[configuration,...forms],system_menu$:true,
        application_context$:{init$:{site_ref:persistentGuid$(app_site.app$),reference_admin:true}}})
    await manager.when_initialized_$()
    const notifications = []
    manager.items$.Observer$ = {notify_changed_$:type => notifications.push(type.code$)}
    const menu = prepareSystemMenu$({manager$:manager,forms$:()=>[]})
    function serviceCommand() {
        const element = menu.contents$()
        const submenu = element.type(element.props).props.children.find(child => child?.props?.label$ === "Service")
        return submenu?.props.children.find(child => child?.props?.label$ === "Recalculate totals…")
    }
    const standard = app_manager.standard_forms_$
    const explorer = new RuntimeForm(standard.sys_ui_all_functions, {}, manager)
    await explorer.when_initialized_$()
    function command() {
        const group = [...explorer.entries$].find(row => row.caption$ === "Standard")
        return group && [...group.children].find(row => row.caption$ === "Recalculate totals")
    }
    const id = type => "1" + type.code$.toString(16).padStart(4,"0")
    window.fetch = async (url, options) => {
        if (url !== "/api/runtime/register_totals") throw Error("Unexpected request")
        const data = JSON.parse(options.body)
        if (invalid) return Response.json({ok:1,data:{}})
        if (data.action === "recalculate" && totals.items$.Close$.enabled$)
            throw Error("Close enabled while writing")
        if (data.action === "recalculate") submitted.push(data.registers)
        return Response.json({ok:1,data:data.action === "list" ? [
            {id:id(demo_sku_stock),first:"2026-03",last:"2026-03",through:"2026-02",present:true},
            {id:id(demo_sku_cost),first:null,last:null,through:null,present:true}] : data.registers})
    }
    serviceCommand().props.onClick$()
    await new Promise(resolve => setTimeout(resolve,0))
    if (!totals || totals.owner_form_$ !== manager || [...totals.registers$].length !== 2)
        throw Error("Service did not open Recalculate totals")
    const serviceForm = totals
    await command().launch$()
    if (totals === serviceForm || totals.owner_form_$ !== explorer) throw Error("Standard did not open Recalculate totals")
    // Bind class-based materialized controls without mounting a browser view.
    const bind = node => {
        if (Array.isArray(node)) return node.forEach(bind)
        if (!node || typeof node !== "object") return
        if (node.type?.prototype?.render) {
            const item = new node.type(node.props)
            bind(item.render())
        }
        bind(node.props?.children)
    }
    bind(totals.jsx_$.props.content$)
    // The fixture has no application animation loop. Run the same path scan
    // as the manager after request and selection changes.
    const settle = async () => {
        await new Promise(resolve => setTimeout(resolve,0))
        totals.doRender_$()
    }
    await settle()
    const {Recalculate$,SelectAll$,Clear$,Status$,Selected$,Close$,Refresh$} = totals.items$
    const first = [...totals.registers$].map(row=>[row.caption$,row.monthly$,row.current$])
    const off = !Recalculate$.enabled$
    const stock = [...totals.registers$].find(row=>row.type_id$===id(demo_sku_stock))
    if (!stock) throw Error("No stock register. " + Status$.title$)
    // A direct checkbox writes the field and raises the column's change event.
    stock.selected$ = true
    totals.notify_interactive_change_$(Selected$)
    Selected$.on_change$({item$:Selected$})
    await settle()
    const on = Recalculate$.enabled$
    const pending = Recalculate$.command$.action$()
    await settle()
    if (!resume || !Close$.enabled$ || Recalculate$.enabled$) throw Error("Incorrect confirmation state")
    await Recalculate$.command$.action$()
    if (confirms !== 1) throw Error("Duplicate confirmation")
    resume()
    await pending
    const cancelled = submitted.length===0
    confirm = true
    await Recalculate$.command$.action$()
    await SelectAll$.command$.action$()
    if (SelectAll$.enabled$ || !Recalculate$.enabled$ || !Clear$.enabled$) throw Error("Select all did not update the actions")
    await Recalculate$.command$.action$()
    const success = Status$.title$
    await Clear$.command$.action$()
    await settle()
    const cleared = !Recalculate$.enabled$ && ![...totals.registers$].some(row=>row.selected$)
    invalid = true
    await Refresh$.command$.action$()
    if ([...totals.registers$].length || !Status$.title$.includes("Could not load registers")) throw Error("Invalid list accepted")
    invalid = false
    await Refresh$.command$.action$()
    if ([...totals.registers$].length !== 2) throw Error("List did not recover")
    const oldCommand = command(), oldForm = totals
    await capabilities.refresh$()
    await oldCommand.launch$()
    const revoked = totals === oldForm && !command() && !serviceCommand() && ![...totals.registers$].length && ![...serviceForm.registers$].length
    return {off,on,first,cancelled,confirms,submitted,notifications,success,cleared,revoked}
}
`

const root = process.cwd()
const entry = path.join(root,"src/test/runtime/register-totals-fixture.ts")
const menuPath = path.join(root,"src/platform/runtime/app-system-menu.tsx")
const production = runtimeBuild()
for (const dev of [true,false]) {
    const result = await build({
        root,configFile:false,envFile:false,logLevel:"error",
        plugins:[runtimePropertyNames(),{name:"register-totals", enforce:"pre",
            resolveId(id,importer) {
                if (path.normalize(id)===entry) return entry
                if (id==="react" && importer && path.normalize(importer)===menuPath) return "virtual:menu-react"
            },
            load(id) {
                if (path.normalize(id)===entry) return source
                // The fixture reads the menu twice without mounting a React tree.
                if (id==="virtual:menu-react") return 'export {useEffect,useState} from "react"; export const useSyncExternalStore = (_,get) => get()'
            }}],
        resolve:{alias:{src:path.join(root,"src"),"solutions.demo":path.join(root,"solutions.demo")}},
        define:{__IS_DEV__:dev?"1":"0",__DEV_TOKEN__:'""',"process.env.NODE_ENV":'"production"'},
        build:{write:false,minify:dev?false:production.minify,terserOptions:production.terserOptions,
            rolldownOptions:dev?undefined:{output:{minify:production.rolldownOptions.output.minify}},
            target:production.target,lib:{entry,name:"RegisterTotals",formats:["iife"]}},
    })
    const context = createFixtureBrowserContext()
    new Script([result].flat().flatMap(r=>r.output).find(c=>c.isEntry).code).runInContext(context)
    const actual = JSON.parse(JSON.stringify(await context.RegisterTotals.check()))
    assert.deepEqual(actual,{
        off:true,on:true,first:[["Inventory cost movements","None","Yes"],["Stock movements","2026-03","Yes"]],
        cancelled:true,confirms:3,submitted:[["10d81"],["10d81","10dc2"]],
        notifications:[3457,3522,3457],success:"Totals recalculated for 2 registers.",cleared:true,revoked:true,
    })
    console.log("PASS register totals menu, selection, confirmation, notification and revocation",dev?"dev":"mangled")
}
