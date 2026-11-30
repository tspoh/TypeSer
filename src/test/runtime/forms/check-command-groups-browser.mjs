import assert from "node:assert/strict"

export async function checkCommandGroups({send, evaluate, frames, key, until, errors}, origin) {
    const url = new URL("/?token=1", origin)
    assert.ok(["localhost", "127.0.0.1"].includes(url.hostname))
    if (!process.argv.includes("--chooser"))
        await send("Emulation.setDeviceMetricsOverride", {width:1440,height:1600,deviceScaleFactor:1,mobile:false})
    await send("Page.navigate", {url: url.href})

    const cell = name => `[...document.querySelectorAll('td')].find(el => el.innerText.trim() === ${JSON.stringify(name)})`
    const field = name => `[...document.querySelectorAll('label')].find(el => el.firstElementChild?.textContent.trim() === ${JSON.stringify(name)})`
    const input = name => `(${field(name)})?.querySelector('input')`
    const add = 'document.querySelector(\'button[title="Add"]\')'
    const path = 'new URL(location.href).searchParams.get("md")'
    async function click(selector) {
        try { await until(() => evaluate(`!!(${selector})`)) }
        catch { throw Error(`Unavailable control ${selector}\n${await evaluate("document.body.innerText.slice(-1200)")}\n${errors.join("\n")}`) }
        await evaluate(`(${selector}).click()`)
        await frames()
    }
    async function edit(name, text) {
        await evaluate(`(el => { el.focus(); el.select() })(${input(name)})`)
        await send("Input.insertText", {text})
        await key("Enter", 13)
    }
    async function choose(name, text) {
        await click(`(${field(name)}).querySelector('button[title="Open drop-down list"]')`)
        await click(`[...document.querySelectorAll('[role=option]')].find(el => el.innerText.trim() === ${JSON.stringify(text)})`)
    }

    if (process.argv.includes("--chooser")) {
        await click(cell("Commands"))
        await click(add)
        const chooseBox = name => `(${field(name)})?.querySelector('button[title^="Select"],button[title^="Show all"]')`
        const modal = '[...document.querySelectorAll("section")].findLast(el => el.offsetWidth && el.querySelector("table input[type=checkbox]") && [...el.querySelectorAll("button")].some(b => b.innerText.trim() === "OK"))'
        const prompt = '[...document.querySelectorAll("section")].findLast(s => s.querySelector(":scope > header strong")?.textContent === "Unsaved changes")'
        const action = (owner, title) => `[...(${owner}).querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(title)})`
        async function setCheck(name,checked,closeWith="OK") {
            await click(chooseBox(name))
            const box = `(${modal})?.querySelector('table input[type=checkbox]:not([data-row-selection])')`
            await until(() => evaluate(`!!(${box})`))
            const grid = `(${box}).closest('table')`
            const headers = await evaluate(`[...(${grid}).tHead.rows[0].cells].map(h => h.innerText.trim())`)
            assert.deepEqual(headers, ["", name === "Parameter types" ? "Type" : "Value"])
            assert.ok(await evaluate(`!(${grid}).tHead.rows[0].cells[0].draggable && !(${grid}).tHead.rows[0].cells[0].querySelector('[role=separator]')`))
            const buttons = await evaluate(`[...(${modal}).querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.getAttribute('aria-label') || b.textContent.trim())`)
            assert.ok(buttons.includes("OK") && buttons.includes("Cancel"))
            for (const extra of ["Add row","Edit row","Copy row","Delete row","All actions","Maximize"]) assert.ok(!buttons.includes(extra), extra)
            const dialogs = () => evaluate("document.querySelectorAll('section').length")
            const before = await dialogs()
            await evaluate(grid + ".focus()")
            await key("F2", 113)
            await frames()
            assert.equal(await dialogs(), before, name + " F2 must keep the picker")
            const labelCell = `(${box}).closest('tr').querySelector('td:last-of-type')`
            await evaluate(labelCell + ".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
            await frames()
            assert.ok(!await evaluate("[...document.querySelectorAll('[role=menu] button')].some(b=>b.innerText.includes('Edit row'))"), name)
            if (await evaluate("!!document.querySelector('[role=menu]')")) await key("Escape",27)
            await evaluate(labelCell + ".dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))")
            await frames()
            assert.equal(await dialogs(), before, name + " double-click must keep the picker")
            if (await evaluate(`(${box}).checked`) !== checked) await click(box)
            assert.equal(await evaluate(`(${box}).checked`),checked,name)
            if (closeWith === "OK" || closeWith === "Cancel") await click(action(modal,closeWith))
            else {
                if (closeWith === "Yes") await click(`(${modal}).querySelector('button[aria-label="Close form"]')`)
                else { await evaluate(grid+".focus()"); await key("Escape",27) }
                await click(action(prompt,closeWith))
            }
            await until(() => evaluate(`!(${modal})`))
        }
        await setCheck("Parameter types",true,"No")
        await setCheck("Parameter types",true,"Cancel")
        await click(chooseBox("Parameter types"))
        assert.ok(!await evaluate(`(${modal}).querySelector('table input[type=checkbox]').checked`), "discard paths preserve the owner")
        await click(action(modal,"Cancel"))
        await setCheck("Parameter types",true,"Yes")
        await click(chooseBox("Parameter types"))
        assert.ok(await evaluate(`(${modal}).querySelector('table input[type=checkbox]:not([data-row-selection])').checked`))
        await key("Escape",27)

        await click(cell("Forms"))
        await click(add)
        await setCheck("Sites",true,"Yes")
        await setCheck("Default form for sites",true)
        await click(`(${field("Sites")})?.querySelector('button[title="Clear"]')`)
        await click(chooseBox("Sites"))
        assert.equal(await evaluate(`(${modal}).querySelectorAll('table input:checked:not([data-row-selection])').length`),0)
        await key("Escape",27)
        await setCheck("Sites",true)
        await click(chooseBox("Default form for sites"))
        assert.equal(await evaluate(`(${modal}).querySelectorAll('table input:checked:not([data-row-selection])').length`),0)
        await key("Escape",27)
        await click(chooseBox("Sites"))
        await until(()=>evaluate("!!("+modal+")"))
        await evaluate(`(async()=>{
            const uri=performance.getEntriesByType("resource").find(r=>r.name.includes("/runtime/globals.ts")).name
            const {gAllOpenForms}=await import(uri)
            const chooser=[...gAllOpenForms].find(f=>f.parameters$.check_mode$ && f.parameters$.attribute_form$==="list")
            void chooser.layout_states_$.manager$.form_class_$.standard_forms_$.sys_ui_collection_view.open_$({
                ...chooser.parameters$,owner$:chooser,title$:"Plain value list",check_mode$:false,on_accept_state$:undefined
            })
        })()`)
        const plain='[...document.querySelectorAll("section")].findLast(s=>s.querySelector(":scope > header strong")?.textContent==="Plain value list")'
        await until(()=>evaluate("!!("+plain+")?.querySelector('table thead')"))
        assert.deepEqual(await evaluate("[...("+plain+").querySelectorAll('table thead th')].map(h=>h.innerText.trim())"),["Value"])
        await click(action(plain,"Cancel")); await click(action(modal,"Cancel"))
        console.log("PASS type and site checkboxes, limited commands, cancel, discard, save on close and one column in a plain value list")
        await checkMetadataDialogs({evaluate, click, frames, until, errors})
        assert.deepEqual(errors, [])
        return
    }

    await click(cell("Command groups"))
    const remove = 'document.querySelector(\'button[title="Delete"]\')'
    assert.ok(await evaluate(`${remove}.disabled`))
    await click(add)
    await click(remove)
    assert.equal(await evaluate(`!!(${cell("command_group1")})`), false)
    await click(cell("Command groups"))
    for (let i = 0; i < 8; i++) await click(add)
    const branch = await evaluate(`(() => {
        const heading = (${cell("Command groups")}).closest("tr")
        const depth = Number(heading.getAttribute("aria-level"))
        const rows = []
        for (let row = heading.nextElementSibling; row && Number(row.getAttribute("aria-level")) > depth; row = row.nextElementSibling) {
            rows.push([row.innerText.trim(), Number(row.getAttribute("aria-level")) - depth, row.hasAttribute("aria-expanded")])
        }
        return rows
    })()`)
    assert.deepEqual(branch, Array.from({length: 8}, (_, i) => ["command_group" + (i + 1), 1, false]))
    assert.ok(await evaluate(`document.querySelector('button[title="Add Group"]').disabled`))
    await click(cell("command_group4"))
    await evaluate("history.back()")
    await until(() => evaluate(`${input("Name")}?.value === "command_group8$"`))

    await edit("Name", "command_group1")
    assert.match(await evaluate('document.querySelector("[role=alert]")?.textContent') ?? "", /command_group1.*already exists/)
    await edit("Name", "command_group12")
    assert.match(await evaluate(path), /\.command_group12$/)
    await click(add)
    assert.equal(await evaluate(`${input("Name")}.value`), "command_group13$")
    await edit("Synonym", "Warehouse review")
    await edit("Name", "warehouse_review")
    assert.equal(await evaluate(`${input("Synonym")}.value`), "Warehouse review")
    await edit("Comment", "Groups the warehouse review commands.")
    await choose("Category", "Form command bar")
    assert.equal(await evaluate(`${input("Category")}.value`), "Form command bar")
    await choose("Category", "Navigation")

    await click(cell("Commands"))
    await click(add)
    await choose("Group", "Navigation.Warehouse review")
    assert.equal(await evaluate(`${input("Group")}.value`), "Navigation.Warehouse review")
    await click(cell("warehouse_review"))
    assert.equal(await evaluate(`${input("Comment")}.value`), "Groups the warehouse review commands.")
    assert.deepEqual(errors, [])
    console.log("PASS: flat command groups, unique names, Back navigation, category and command assignment")
}

// Open the metadata palette's editors on detached drafts in this browser.
async function checkMetadataDialogs({evaluate, click, frames, until, errors}) {
    const windowWith = title => `[...document.querySelectorAll("section")].findLast(s=>s.querySelector(":scope > header strong")?.textContent.includes(${JSON.stringify(title)}))`
    const button = (scope,title) => `[...(${scope}).querySelectorAll("button")].find(b=>b.offsetWidth && b.textContent.trim()===${JSON.stringify(title)})`
    async function open(mode) {
        await evaluate(`(async()=>{
            const resources=performance.getEntriesByType("resource").map(r=>r.name)
            const base=resources.find(r=>r.includes("/src/platform/")).split("/src/platform/")[0]+"/src/platform"
            const module=part=>import(resources.find(r=>r.includes(part)) ?? base+part)
            const {gAllOpenForms}=await module("/runtime/globals.ts")
            const owner=[...gAllOpenForms].find(f=>f.parameters$.configuration?.children)
            const config=owner.parameters$.configuration
            const item=Object.values(config.children).find(t=>t.name==="demo_sku")
            if(${JSON.stringify(mode)}==="list"){
                const {md_dynamic_view}=await module("/query/dynamic-view.ts")
                const {openDynamicViewProperties$}=await module("/query/dynamic-view-form.tsx")
                const {ui_enum_form_window_open_lock_mode:lock,ui_enum_form_view_mode:view}=await module("/ui/model/ui-enums.ts")
                void openDynamicViewProperties$(md_dynamic_view.adjust_value$({main_table$:item},config),config,{owner$:owner,title$:"Probe list",window_opening_mode$:lock.lock_owner$,view_mode$:view.floating$})
            } else {
                const {editChoicePolicy$}=await module("/configurator/choice-editors.tsx")
                void editChoicePolicy$(item.fields_$.kind$,item,${JSON.stringify(mode)}==="links",owner)
            }
        })()`)
    }
    await open("list")
    const list=windowWith("Probe list")
    await until(()=>evaluate(`!!(${list})`))
    const captions=await evaluate(`[...(${list}).querySelectorAll("label")].map(l=>l.firstElementChild?.textContent || l.textContent)`)
    for(const title of ["Main table","Key type","Key fields","Query text","Fill available fields automatically"]) assert.ok(captions.includes(title),title+": "+captions)
    const actions=await evaluate(`[...(${list}).querySelectorAll("button")].filter(b=>b.offsetWidth).map(b=>b.textContent.trim())`)
    assert.equal(actions.filter(n=>n==="OK").length,1)
    for(const name of ["Options","Settings","All actions","Reread","Find references"]) assert.ok(!actions.includes(name),name)
    async function changeDraftOrder(valid) {
        await evaluate(`(async () => {
            const url = performance.getEntriesByType("resource").find(r=>r.name.includes("/runtime/globals.ts")).name
            const {gAllOpenForms} = await import(url)
            const draft = [...gAllOpenForms].find(f=>f.parameters$.title$ === "Probe list").parameters$.main$
            if (${valid}) draft.settings$.clear()
            else draft.settings$.addLast({}).order$.items$.addLast({order_item$: {use$:true, field$: {path$: [9876543]}}})
        })()`)
    }
    await changeDraftOrder(false)
    await click(button(list,"OK"))
    const validation=windowWith("Dynamic list settings")
    await until(() => evaluate(`!!(${validation})`))
    assert.match(await evaluate(`(${validation}).innerText`), /order field|field path/i)
    await click(button(validation,"OK"))
    await until(() => evaluate(`!(${validation}) && !!(${list})`))
    await changeDraftOrder(true)
    await click(button(list,"OK"))
    await until(()=>evaluate(`!(${list})`))
    for(const [mode,title] of [["fixed","Choice parameters"],["links","Choice parameter links"]]){
        await open(mode)
        const dialog=windowWith(title)
        await until(()=>evaluate(`!!(${dialog})`))
        assert.equal(await evaluate(`(${dialog}).innerText.includes("Validation")`),false)
        await click(button(dialog,"Add named parameter"))
        const row=`(${dialog})?.querySelector("tbody tr[aria-rowindex]")`
        await until(async () => {
            assert.deepEqual(errors, [], title)
            return evaluate(`!!(${row})`)
        })
        const count=await evaluate('document.querySelectorAll("section").length')
        await evaluate(row+'.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))')
        await frames()
        assert.equal(await evaluate('document.querySelectorAll("section").length'),count)
        assert.equal(await evaluate(`!!(${dialog}).querySelector('button[aria-label="Row actions"]')`),false)
        await click(button(dialog,"Remove"))
        await click(button(dialog,"Cancel"))
        await until(()=>evaluate(`!(${dialog})`))
    }
    console.log("PASS validated dynamic list dialog and both choice parameter editors")
}
