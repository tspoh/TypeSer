import assert from "node:assert/strict"

function listPage() {
    const visible = e => {
        if (!e.offsetWidth || !e.checkVisibility({visibilityProperty:true})) return false
        for (let parent = e; parent; parent = parent.parentElement) if (parent.inert || parent.ariaHidden === "true") return false
        return true
    }
    const elements = (tag, root = document) => [...root.getElementsByTagName(tag)].filter(visible)
    const button = text => elements("button").filter(b => b.innerText.trim() === text).at(-1)
    const control = (name, index = -1) => elements("*").filter(e => e.ariaLabel === name).at(index)
    const table = heading => elements("table").find(t => t.tHead?.innerText.trim() === heading)
    const option = (name, text, index = -1) => {
        const input = control(name, index), target = input && [...input.options].find(o => o.text === text)
        if (!target) throw Error("Missing " + name + " option " + text)
        input.value = target.value
        input.dispatchEvent(new Event("change", {bubbles:true}))
    }
    const type = (name, text, index = -1) => {
        const input = control(name, index)
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text)
        input.dispatchEvent(new Event("input", {bubbles:true}))
    }
    const available = () => elements("tr", table("Available fields")).map(r => r.innerText.trim()).filter(t => t && t !== "Available fields")
    const choose = text => {
        const row = elements("tr", table("Available fields")).find(r => r.innerText.trim() === text)
        if (!row) throw Error("Unavailable field " + text + ": " + available().join(", "))
        row.click()
        button("Select").click()
    }
    const panel = () => document.getElementById(elements("button").findLast(b => b.role === "tab" && b.ariaSelected === "true")?.getAttribute("aria-controls"))
    const hierarchy = () => elements("label", panel()).find(label => label.innerText.trim() === "Use source hierarchy")?.control
    const groupingDisabled = () => [...panel().getElementsByTagName("table")].map(t => t.ariaDisabled === "true")
    const geometry = () => {
        const pane = panel()
        let form = pane
        while (form && !form.hasAttribute("data-form-host")) form = form.parentElement
        const p = pane.getBoundingClientRect(), content = form.getBoundingClientRect()
        const tables = [...pane.getElementsByTagName("table")]
        const first = tables[0].parentElement.getBoundingClientRect(), grid = tables.at(-1)
        const last = grid.parentElement.getBoundingClientRect(), footer = button("Finish editing").getBoundingClientRect()
        return {width:last.width, height:last.height, left:first.left-p.left, right:p.right-last.right,
            bottom:p.bottom-last.bottom, outside:content.right-p.right, footer:content.bottom-footer.bottom,
            columnsRight:last.right-grid.tHead.rows[0].cells[grid.tHead.rows[0].cells.length-1].getBoundingClientRect().right}
    }
    const stockMode = () => {
        const t = elements("table").find(t => t.tHead?.innerText.includes("Minimum stock"))
        if (t?.querySelector("tbody tr[data-group-row]")) return "grouped"
        if (t?.querySelector("tbody tr[aria-rowindex]")) return t.role === "treegrid" ? "hierarchy" : "flat"
    }
    const docs = () => {
        const t = elements("table").find(t => /number/i.test(t.tHead?.innerText ?? "") && /warehouse/i.test(t.tHead?.innerText ?? ""))
        return t ? [...t.tBodies[0].rows].flatMap(r => [...r.cells].map(c => c.innerText.trim()).filter(t => /^[A-Z]{3}\d{6}$/.test(t))) : []
    }
    const postedStates = () => {
        const grid = elements("table").find(t => /warehouse/i.test(t.tHead?.innerText ?? "") && /number/i.test(t.tHead?.innerText ?? ""))
        if (!grid) return []
        const index = [...grid.tHead.rows[0].cells].findIndex(c=>c.innerText.trim()==="Posted")
        return [...grid.tBodies[0].rows].filter(row=>[...row.cells].some(c=>/^[A-Z]{3}\d{6}$/.test(c.innerText.trim()))).map(row=>{
            const cell=row.cells[index], checkbox=cell?.querySelector('input[type=checkbox],[role=checkbox]')
            if (checkbox) return checkbox.checked ?? checkbox.getAttribute('aria-checked')==='true'
            if (!cell) throw Error("Posted column is missing")
            return !!cell.querySelector("svg") || /^(yes|true|✓)$/i.test(cell.innerText.trim())
        })
    }
    const groupFields = () => [...panel().querySelectorAll('select[aria-label="Field"]')].map(field => field.selectedOptions[0]?.text)
    return {button, control, option, type, choose, available, docs, postedStates, hierarchy, groupingDisabled, groupFields, geometry, stockMode,
        firstPage: () => elements("button").findLast(b => b.title === "First page").click(),
        warehouseRow: text => elements("tr").find(r => r.cells[0]?.innerText.trim() === text && r.cells.length > 1),
        expandWarehouse: () => {
            const folder = elements("tr").find(r => r.cells[0]?.innerText.trim() === "Operations")
            elements("div", folder).find(e => e.dataset.hierarchy === "0").click()
        },
        menu: title => elements("*").find(e => e.role === "menuitem" && e.innerText.trim() === title),
        groupOption: title => elements("button").find(b => b.role === "menuitemcheckbox" && b.innerText.trim() === title),
        tab: title => elements("button").find(e => e.role === "tab" && e.innerText.trim() === title),
        headers: () => elements("th").map(e => e.innerText.trim()),
        selectCondition: (index, extra = false) => {
            let row = control("Comparison", index)
            while (row && row.tagName !== "TR") row = row.parentElement
            row.dispatchEvent(new PointerEvent("pointerdown", {bubbles:true, ctrlKey:extra}))
        },
        visible: () => document.body.innerText,
    }
}

export async function checkListOptionsBrowser({send, evaluate, frames, until, viewport, errors}, origin, publishedGrouping = false) {
    const read = expression => evaluate("window.opts." + expression)
    const wait = async (expression, hint = expression) => {
        try {await until(() => read(expression))} catch {throw Error(hint + "\n" + (await evaluate("document.body.innerText")).slice(-1600) + "\n" + errors.join("\n"))}
    }
    const act = async expression => {await read(expression); await frames()}
    const click = text => act("button(" + JSON.stringify(text) + ").click()")
    const tab = async text => {
        const target = "tab(" + JSON.stringify(text) + ")"
        if (await read(target + " !== undefined")) await act(target + ".click()")
        else {await click("All 4 tabs"); await click(text)}
    }
    const choose = text => act("choose(" + JSON.stringify(text) + ")")
    const option = (name, text, index = -1) => act("option(" + [name,text,index].map(JSON.stringify).join(",") + ")")
    const type = (name, text, index = -1) => act("type(" + [name,text,index].map(JSON.stringify).join(",") + ")")
    const open = async () => {
        await click("All actions"); await wait("menu('Configure list…') !== undefined")
        await act("menu('Configure list…').click()"); await wait("button('Finish editing') !== undefined")
    }
    const finish = async () => {await click("Finish editing"); await wait("button('Finish editing') === undefined", "List settings did not apply")}
    const navigate = async path => {
        await send("Page.navigate", {url: origin + "/" + path + "?token=1"})
        await until(() => evaluate("location.pathname===" + JSON.stringify("/"+path) + " && !!window.opts && window.opts.docs().length>0")).catch(async error => {
            throw Error(path + ": " + error.message + " " + await evaluate("[typeof window.opts,document.body.innerText.slice(-650)]") + " " + errors.join("\n"))
        })
    }
    await send("Page.enable")
    await send("Page.addScriptToEvaluateOnNewDocument", {source:"window.opts=("+listPage.toString()+")()"})
    const stock = async mode => {
        await send("Page.navigate", {url: origin + "/sku-stock" + (publishedGrouping ? "" : "?token=1")})
        await until(()=>evaluate("!!window.opts?.stockMode()"))
        if (mode === "grouped") await act("firstPage()")
        await wait("stockMode() === "+JSON.stringify(mode))
    }
    const fits = async () => {
        const g = await read("geometry()")
        for (const edge of ["left","right","bottom","outside","footer"]) assert.ok(g[edge] >= -1 && g[edge] < 26,edge+" "+JSON.stringify(g))
        return g
    }
    await viewport(1440,900)
    await stock("hierarchy"); await open(); await tab("Conditional appearance")
    const initial = await fits()
    await act("control('Maximize form').click()")
    const expanded = await fits()
    assert.ok(expanded.width > initial.width + 50 && expanded.height > initial.height + 50, "The appearance table grows with the window: "+JSON.stringify({initial,expanded}))
    assert.ok([initial,expanded].every(g=>g.columnsRight >= -1 && g.columnsRight < 26), "The appearance columns fill the grid")
    for (const title of ["Filter","Order","Grouping"]) {await tab(title); await fits()}
    await act("control('Restore form size').click()")
    assert.ok(await read("hierarchy().checked && !window.opts.hierarchy().disabled"))
    assert.deepEqual(await read("groupingDisabled()"),[true,true])
    assert.ok(await read("button('Add').disabled"))
    await act("hierarchy().click()"); assert.deepEqual(await read("groupingDisabled()"),[false,false])
    await choose("Unit of measure"); await click("Cancel")
    await wait("stockMode()==='hierarchy'"); await open(); await tab("Grouping")
    assert.ok(await read("hierarchy().checked"))
    await act("hierarchy().click()"); assert.equal(await read("control('Field')"),undefined)
    await finish(); await wait("stockMode()==='flat'")
    await open(); await tab("Grouping"); await choose("Unit of measure")
    assert.equal(await read("control('Field').selectedOptions[0].text"),"Unit of measure")
    assert.ok(await read("control('Enabled').checked"))
    await finish(); await act("firstPage()"); await wait("stockMode()==='grouped'")
    await stock("grouped"); await open(); await tab("Grouping")
    assert.equal(await read("hierarchy().checked"),false)
    assert.equal(await read("control('Field').selectedOptions[0].text"),"Unit of measure")
    await act("hierarchy().click()"); await finish(); await wait("stockMode()==='hierarchy'")
    await stock("hierarchy"); await open(); await tab("Grouping"); await act("hierarchy().click()")
    assert.equal(await read("control('Enabled').matches(':disabled')"),false)
    assert.equal(await read("control('Field').matches(':disabled')"),false)
    await act("control('Enabled').click()"); assert.equal(await read("control('Enabled').checked"),false)
    await act("control('Enabled').click()")
    assert.ok(await read("control('Enabled').checked"))
    const otherField = await read("control('Field').querySelector('option:not(:checked)').text")
    await option("Field",otherField); assert.equal(await read("control('Field').selectedOptions[0].text"),otherField)
    await option("Field","Unit of measure")
    await finish(); await act("firstPage()"); await wait("stockMode()==='grouped'")
    const toolbarGroup = async title => {
        await click("Group by")
        const target = "groupOption("+JSON.stringify(title)+")"
        await wait(target+" !== undefined"); await act(target+".click()")
    }
    await open(); await tab("Grouping"); await act("hierarchy().click()"); await finish(); await wait("stockMode()==='hierarchy'")
    await toolbarGroup("Unit of measure"); await open(); await tab("Grouping")
    assert.deepEqual(await read("groupFields()"),["Unit of measure"])
    await click("Cancel"); await toolbarGroup("Flat list"); await wait("stockMode()==='flat'")
    await toolbarGroup("Hierarchy"); await wait("stockMode()==='hierarchy'"); await open(); await tab("Grouping")
    assert.deepEqual(await read("groupFields()"),[])
    await click("Cancel")
    for (const action of ["disable","delete"]) {
        await toolbarGroup("Hierarchy"); await wait("stockMode()==='hierarchy'")
        await toolbarGroup("Unit of measure")
        // The refreshed window can seek the current SKU inside an expanded group before painting its header.
        await until(async () => {
            if (await read("stockMode()==='grouped'")) return true
            await act("firstPage()")
            return false
        })
        await open(); await tab("Grouping"); assert.equal(await read("hierarchy().checked"),false)
        if (action === "disable") await act("control('Enabled').click()")
        else await click("Delete")
        await finish(); await wait("stockMode()==='flat'"); await stock("flat")
    }
    console.log("PASS source hierarchy, flat list and grouping, Cancel, restored grouping fields and maximized layout",JSON.stringify({initial,expanded}))
    if (publishedGrouping) {assert.deepEqual(errors,[]); return}
    await navigate("warehouse-documents")
    await checkProtectedSettings(evaluate)
    await open(); await tab("Grouping")
    assert.ok(await read("hierarchy().disabled"))
    assert.deepEqual(await read("groupingDisabled()"),[true,true])
    await click("Cancel")
    await navigate("warehouse-documents")
    // Opening the editor can fetch more rows for the virtual viewport. Compare a stable ordered prefix on return.
    const original = await read("docs().slice(0, 8)")
    const numbers = [...new Set(await read("docs()"))].sort()
    assert.ok(new Set(numbers).size >= 5, "At least five distinct Warehouse documents are required")
    await open()
    assert.ok(await read("headers().includes('Presentation')"))
    await tab("Conditional appearance"); await wait("button('Add rule') !== undefined")
    assert.equal(await read("button('Add rule').disabled"), false)
    for (const action of ["Edit rule", "Delete rule", "Move rule up", "Move rule down"])
        assert.equal(await read("button(" + JSON.stringify(action) + ").disabled"), true, action + " requires a rule")
    await tab("Filter"); await choose("Document number"); await option("Comparison","Between")
    await type("Lower bound",numbers[2]); await type("Upper bound",numbers[1]); await click("Finish editing")
    await wait("visible().includes('upper bound')", "Reversed bounds should identify the condition in the open form")
    await click("Cancel"); assert.deepEqual(await read("docs().slice(0, 8)"), original)
    await open(); await choose("Document number"); await option("Comparison","Between")
    await type("Lower bound",numbers[1]); await type("Upper bound",numbers[2]); await finish()
    const ranged = await read("docs()")
    assert.ok(ranged.includes(numbers[1]) && ranged.includes(numbers[2]) && ranged.every(n=>n>=numbers[1] && n<=numbers[2]))
    await open(); assert.equal(await read("control('Lower bound').value"), numbers[1])
    await act("selectCondition(0)"); await click("Delete")
    await choose("Document number"); await option("Comparison","Equal"); await type("Value",numbers[0])
    await choose("Document number"); await option("Comparison","Equal"); await type("Value",numbers[3])
    await act("selectCondition(0)"); await act("selectCondition(1,true)"); await click("Group conditions")
    await wait("button('More actions') !== undefined","Selecting a group must reveal its ungroup command")
    await click("More actions"); await wait("menu('Ungroup conditions') !== undefined")
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    await act("selectCondition(0)")
    await wait("button('More actions') === undefined","Selecting a condition must hide the group-only overflow menu")
    await option("Logical operator","OR group"); await finish()
    assert.deepEqual([...new Set(await read("docs()"))].sort(), [numbers[0],numbers[3]])
    await open(); assert.equal(await read("control('Logical operator').selectedOptions[0].text"), "OR group")
    await act("control('Enabled',0).click()"); await finish(); assert.deepEqual(await read("docs().slice(0, 8)"), original)
    await open(); await choose("Document number"); await option("Comparison","In list")
    await act("control('Edit value list').click()"); await wait("button('OK') !== undefined")
    await click("Add"); await type("List value",numbers[0]); await click("Add"); await type("List value",numbers[2])
    await click("OK"); await finish()
    assert.deepEqual([...new Set(await read("docs()"))].sort(), [numbers[0],numbers[2]])
    await open(); await tab("Order"); await choose("Document number"); await option("Sort direction","Descending")
    await finish(); assert.deepEqual([...new Set(await read("docs()"))], [numbers[2],numbers[0]])
    await open(); await tab("Grouping"); await choose("Warehouse"); await finish()
    await open(); await tab("Grouping"); assert.equal(await read("control('Field').selectedOptions[0].text"),"Warehouse")
    await choose("Posted"); await click("↑")
    assert.equal(await read("control('Field',0).selectedOptions[0].text"), "Posted")
    await tab("Order"); assert.equal(await read("control('Sort direction').selectedOptions[0].text"),"Descending")
    await choose("Date"); await click("↑"); assert.equal(await read("control('Field',0).selectedOptions[0].text"), "Date")
    await click("Cancel")
    await navigate("goods-receipts"); const receiptNumbers=await read("docs().slice(0, 8)"); await open(); await choose("Posted")
    await option("Value","No"); await finish(); await wait("postedStates().every(v => !v)")
    await open(); await option("Value","Yes"); await finish(); await wait("docs().length > 0 && window.opts.postedStates().every(Boolean)")
    await open(); await choose("Number"); await option("Comparison","Equal")
    await act("control('Compare with another field').click()"); await option("Right field","Number"); await finish()
    await wait("docs().length > 0 && window.opts.postedStates().every(Boolean)")
    await open(); await wait("control('Right field')?.selectedOptions[0].text === 'Number'")
    await click("Cancel")
    await navigate("goods-receipts"); await open()
    await wait("control('Right field')?.selectedOptions[0].text === 'Number'", "A reload must restore the typed filter")
    await click("Cancel")
    await click("All actions"); await wait("menu('Reset settings') !== undefined")
    await act("menu('Reset settings').click()"); await open()
    await wait("control('Comparison') === undefined")
    await click("Cancel"); assert.deepEqual(await read("docs().slice(0, 8)"),receiptNumbers)
    for (const route of ["goods-receipts","goods-expenses","warehouse-transfers","warehouse-audits","minimum-stock-levels"]) {
        await navigate(route); await open()
        assert.ok(!(await read("available()")).includes("Document type"), route + " cannot change its fixed kind filter")
        await tab("Grouping"); assert.equal(await read("button('More actions')"),undefined); const grouping = await read("available()")
        assert.ok(await read("hierarchy().disabled && !window.opts.hierarchy().checked"))
        assert.deepEqual(await read("groupingDisabled()"),[false,false])
        assert.ok(grouping.includes("Posted") && !grouping.includes("Date") && !grouping.includes("Document number"),route+" grouping")
        await tab("Order"); assert.equal(await read("button('More actions')"),undefined); const ordering = await read("available()")
        assert.ok(ordering.includes("Date") && ordering.includes("Number") && !ordering.includes("Posted"),route+" sort")
        await click("Cancel")
    }
    await open(); await choose("Warehouse"); await act("control('Value — choose reference').click()")
    await wait("warehouseRow('Operations') !== undefined")
    await act("expandWarehouse()"); await wait("warehouseRow('North warehouse') !== undefined")
    await act("warehouseRow('North warehouse').click()")
    await act("button('Select').click()"); await wait("control('Value — choose reference')?.innerText.includes('warehouse')")
    await click("Cancel")
    await open(); await choose("Warehouse"); await option("Comparison","In hierarchy")
    await act("control('Parent — choose reference').click()"); await wait("warehouseRow('Operations') !== undefined")
    await act("warehouseRow('Operations').click()"); await click("Select")
    await wait("control('Parent — choose reference')?.innerText.includes('Operations')", "A hierarchy filter accepts a folder")
    await finish()
    const folderGuid = await evaluate(`(async()=>{
        const url=performance.getEntriesByType('resource').map(r=>r.name).find(url=>decodeURIComponent(new URL(url).pathname).endsWith('/sites/app$/md.tsx'))
        return (await import(url)).demo_warehouse.operations$.ref_guid_$
    })()`)
    const intercept = await send("Page.addScriptToEvaluateOnNewDocument", {source:`{
        const original=window.fetch.bind(window), ref=${JSON.stringify(folderGuid)}
        const probe=window.coldFolder={calls:0,caption:""}, held=new Promise(done=>probe.release=done)
        window.fetch=async (input,options)=>{
            const response=await original(input,options)
            if(new URL(input.url ?? input,location.href).pathname.endsWith('/runtime/choice') &&
                JSON.parse(options.body).parameters?.some(p=>p.values.some(v=>v[1]===ref))){
                probe.calls++
                probe.caption=(await response.clone().json()).rows.find(row=>row['-1']===ref)['-2']
                await held
            }
            return response
        }
    }`})
    await navigate("minimum-stock-levels"); await open()
    await until(()=>evaluate("!!window.coldFolder.caption"))
    assert.ok(!(await read("control('Parent — choose reference').innerText")).includes("Operations"))
    await evaluate("window.coldFolder.release()")
    await wait("control('Parent — choose reference')?.innerText.includes(window.coldFolder.caption)")
    assert.equal(await evaluate("window.coldFolder.calls"),1)
    await send("Page.removeScriptToEvaluateOnNewDocument",{identifier:intercept.identifier})
    console.log("PASS a saved hierarchy filter repaints its cold folder from one live presentation read")
    await click("Cancel")
    await click("All actions"); await wait("menu('Reset settings') !== undefined"); await act("menu('Reset settings').click()")
    await viewport(390,760); await frames(); await open(); await fits()
    await tab("Grouping"); await fits(); assert.ok(await read("hierarchy().disabled")); await tab("Filter")
    const rect = await evaluate("window.opts.button('Finish editing').getBoundingClientRect().toJSON()")
    assert.ok(rect.x >= 0 && rect.right <= 391 && rect.bottom <= 761, "Actions fit the phone viewport: " + JSON.stringify(rect))
    await choose("Date"); await option("Comparison","Between")
    assert.ok(await read("control('Lower bound')?.type.includes('date')"))
    await click("Cancel")
    await viewport(1280,820)
    await send("Page.navigate", {url: origin + "/attachments?token=1"})
    await wait("headers().some(h => h.startsWith('Attached to'))")
    await open(); await choose("Attached to")
    await option("Value type","Empty value"); await finish()
    await open(); assert.equal(await read("control('Value type').selectedOptions[0].text"), "Empty value")
    await option("Value type","SKU"); assert.ok(await read("control('Value — choose reference') !== undefined"))
    await click("Cancel")
    await checkRegisterEditor({evaluate,until,frames})
    assert.deepEqual(errors, [])
    console.log("PASS: Warehouse list settings, inclusive bounds, Cancel, OR groups, lists, field comparison, Boolean, sorting, grouping, reload, five journals, reference choice, phone editing and nullable union branches")
}

async function checkProtectedSettings(evaluate) {
    const result = await evaluate(`(async()=>{
        const resources=performance.getEntriesByType("resource").map(r=>r.name)
        const {gAllOpenForms}=await import(resources.find(r=>r.includes("/runtime/globals.ts")))
        const {q_settings_item_view_mode:mode}=await import(resources.find(r=>r.includes("/query/query-metadata.ts")))
        const list=[...gAllOpenForms].map(f=>f.main_field_$).find(item=>item?.quick_filter_commands_$ && item.source_$?.firstRow)
        const rows=[...list.source_$.iterate(true)]
        const row=rows.find(r=>list.selection_key_$(r)!==undefined)
        const column=[...list.child_items_$,...list.auto_columns_$??[]].find(c=>list.is_column_sortable_$(c) && list.quick_filter_commands_$(row,c).length)
        const settings=list.data_path$.settings$.firstRow ?? list.data_path$.settings$.addLast({})
        const groups=()=>list.get_auto_command_groups_$().some(g=>g.title$==="Group by")
        const before=[!!column,groups()]
        settings.order$.view_mode$=mode.inaccessible$
        settings.filter$.view_mode$=mode.inaccessible$
        settings.structure$.view_mode$=mode.inaccessible$
        const original=JSON.stringify(settings.toJSON("0"))
        await list.sort_by_column_$(column,false)
        const locked=[list.is_column_sortable_$(column),groups(),list.quick_filter_commands_$(row,column).length]
        return {before,locked,preserved:original===JSON.stringify(settings.toJSON("0"))}
    })()`)
    assert.deepEqual(result, {before:[true,true],locked:[false,false,0],preserved:true})
    console.log("PASS locked SKD order, grouping and filter block quick actions and preserve settings")
}

async function checkRegisterEditor({evaluate,until,frames}) {
    const editor = '[...document.querySelectorAll("section")].findLast(s=>s.querySelector(":scope > header strong")?.textContent.includes("Item property values"))'
    for (const readOnly of [false,true]) {
        await evaluate(`(async()=>{
            const urls=performance.getEntriesByType("resource").map(r=>r.name)
            const {demo_sku_value:type}=await import(urls.find(r=>decodeURI(r).includes("/sites/app$/md.tsx")))
            const {gAllOpenForms}=await import(urls.find(r=>r.includes("/runtime/globals.ts")))
            const {referenceWindow$}=await import(urls.find(r=>r.includes("/ui/form/reference-tools.ts")))
            const owner=[...gAllOpenForms].find(f=>f.main_field_$?.quick_filter_commands_$)
            const forms=owner.layout_states_$.manager$.form_class_$.standard_forms_$
            void forms.sys_ui_memory_object_properties.open_$({...referenceWindow$(owner), main$:type.create_record_manager_$().record_$, read_only$:${readOnly},
                before_accept$:async()=>true})
        })()`)
        await until(()=>evaluate("!!("+editor+")"))
        const actions=await evaluate(`[...(${editor}).querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.ariaLabel || b.textContent.trim())`)
        for (const title of ["Save and close","Save"]) assert.equal(actions.includes(title),!readOnly)
        for (const title of ["OK","Cancel"]) assert.ok(!actions.includes(title))
        await evaluate(`(${editor}).querySelector('button[aria-label="Close form"]').click()`)
        await until(()=>evaluate("!("+editor+")"))
    }
    console.log("PASS independent register has its own title, Save and Ctrl+S only for an editable record")
}
