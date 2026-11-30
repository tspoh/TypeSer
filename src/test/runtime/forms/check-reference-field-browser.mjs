import assert from "node:assert/strict"

/** --write-reference-fixture records one SKU per creation entry point in the local test database. */
export async function checkDemoReferenceFields({send, evaluate, key, frames, until, viewport, errors}, origin, write) {
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname), "Use a local demo_typeser")
    await send("Page.enable")
    await viewport(1380, 920)
    const navigate = route => send("Page.navigate", {url: new URL(route, origin).href})
    const section = title => `[...document.querySelectorAll('section')].findLast(s=>s.querySelector(':scope > header strong')?.innerText.includes(${JSON.stringify(title)}))`
    const find = (scope, selector, condition) => `[...(${scope}).querySelectorAll(${JSON.stringify(selector)})].find(e=>${condition})`
    const label = (scope, name) => find(scope, "label", `e.firstElementChild?.textContent.trim()===${JSON.stringify(name)}`)
    const control = (scope, selector) => `(${scope}).querySelector(${JSON.stringify(selector)})`
    const button = (scope, name) => find(scope, "button", `e.offsetWidth && e.innerText.trim()===${JSON.stringify(name)}`)
    const click = async target => { await evaluate(`(${target}).click()`); await frames() }
    const exists = target => until(() => evaluate(`!!(${target})`))
    const gone = target => until(() => evaluate(`!(${target})`))
    const value = field => evaluate(control(field, "input") + ".value")
    const row = (grid, text) => find(grid, "tr[aria-rowindex]", `[...e.cells].some(c=>c.innerText.trim()===${JSON.stringify(text)})`)
    const doubleClick = async target => {
        await click(target)
        await evaluate(`(${target}).dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`)
    }
    const showcase = "document";
    const sku = label(showcase, "SKU"), kindField = label(showcase, "Item kind")
    const chooser = section("Items (SKUs)"), list = control(chooser, "table[role=treegrid],table[role=grid]")
    const openExample = async () => {
        await navigate("/feature-lists?token=1")
        const tab = find("document","[role=tab]","e.innerText==='Dependent choice'")
        await exists(tab); await click(tab); await exists(sku)
    }
    const open = field => click(control(field, '[aria-keyshortcuts="Shift+F4"]'))
    const search = async (field, text) => {
        await evaluate(control(field, "input") + ".focus(); " + control(field, "input") + ".select()")
        await send("Input.insertText", {text})
    }
    const dropdown = field => click(control(field, "[data-field-drop-list-button]"))
    const selectOption = async text => {
        const option = find("document", '[role="option"]', `e.innerText.split('\\n').some(t=>t.trim()===${JSON.stringify(text)})`)
        await exists(option)
        await click(option)
    }
    await navigate("/warehouse-access?token=1&new")
    const grant = section("Warehouse access")
    await exists(grant)
    const warehouseGrid = find(grant, "table", "e.tHead?.innerText.trim()==='Warehouse'")
    await exists(warehouseGrid)
    await click(button(grant,"Add row"))
    const editor = section("List item")
    await exists(editor)
    const warehouseValue = label(editor,"Value")
    await dropdown(warehouseValue)
    await click(button("document","Show all…"))
    const warehouseChoice = section("Warehouses")
    const folder = row(warehouseChoice,"Operations")
    await exists(folder)
    await click(control(folder,"td"))
    await click(button(warehouseChoice,"Select"))
    await gone(warehouseChoice)
    await until(async () => await value(warehouseValue)==="Operations")
    await click(button(editor,"OK"))
    await gone(editor)
    await until(() => evaluate(`(${warehouseGrid}).innerText.includes('Operations')`))
    assert.deepEqual(errors,[])
    console.log("PASS choose a warehouse folder in the access form and apply it to the draft row")
    await navigate("/home?token=1")
    await until(() => evaluate(`(async () => {
        const url = performance.getEntriesByType("resource").find(r=>r.name.includes("/runtime/globals.ts"))?.name
        return !!url && [...(await import(url)).gAllOpenForms].some(form=>form.layout_states_$.workspace_active$)
    })()`))
    await evaluate(`(async () => {
        const urls = performance.getEntriesByType("resource").map(r=>r.name)
        const module = suffix => import(urls.find(url=>decodeURIComponent(new URL(url).pathname).endsWith(suffix)))
        const {demo_attachment, demo_sku} = await module("/sites/app$/md.tsx")
        const {gAllOpenForms} = await module("/runtime/globals.ts")
        const owner = [...gAllOpenForms].find(form=>form.layout_states_$.workspace_active$)
        const tea = demo_sku.tea$
        if (tea.description$) throw Error("Expected a cold projected SKU on Home")
        const draft = demo_attachment.create_new_$()
        draft.owner$ = tea
        const original = window.fetch.bind(window)
        const probe = window.__coldPresentation = {calls:0, expected:null}
        const release = new Promise(done=>probe.release=done)
        window.fetch = async (input, options) => {
            const response = await original(input, options)
            if (new URL(input.url ?? input, location.href).pathname.endsWith("/runtime/choice")) {
                const query = JSON.parse(options.body)
                if (query.parameters?.some(p=>p.values.some(v=>v[1]===tea.ref_guid_$))) {
                    probe.calls++
                    const rows = (await response.clone().json()).rows
                    probe.expected = rows.find(row=>row["-1"]===tea.ref_guid_$)["-2"]
                    await release
                }
            }
            return response
        }
        void demo_attachment.main_object_form$.open_$({main$:draft, owner$:owner})
    })()`)
    const draftProject = label("document", "Attached to")
    await exists(draftProject)
    await until(() => evaluate("!!window.__coldPresentation.expected"))
    assert.equal(await value(draftProject), "")
    const storedCaption = await evaluate("window.__coldPresentation.release(); window.__coldPresentation.expected")
    await until(async () => (await value(draftProject)) === storedCaption)
    assert.equal(await evaluate("window.__coldPresentation.calls"), 1)
    console.log("PASS cold SKU reference on a new attachment repaints from one authenticated PostgreSQL presentation read")
    await navigate("/requests?token=1&new")
    const request = section("Request (Creation)")
    await exists(request)
    const kind = label(request,"Status")
    assert.equal(await evaluate(`!!(${control(kind,'[aria-keyshortcuts="Shift+F4"]')})`),false)
    await evaluate(`window.__enumRequests=[]; window.__enumFetch=window.fetch;
        window.fetch=(input,...options)=>{const path=new URL(input.url ?? input,location.href).pathname;
            if(path.startsWith('/api/runtime/')) window.__enumRequests.push(path); return window.__enumFetch(input,...options)}`)
    await dropdown(kind)
    await exists(find("document","[role=option]","e.innerText.trim()==='New'"))
    for (const name of ["Show all…","+ Create"]) assert.equal(await evaluate(`!!(${button("document",name)})`),false,name)
    const visibleChoices = () => evaluate("[...document.querySelectorAll('[role=option]')].map(e=>e.innerText.trim())")
    assert.deepEqual(await visibleChoices(), ["New", "In progress", "Resolved"])
    const kindInput = control(kind, "input")
    await evaluate(kindInput + ".focus(); " + kindInput + ".select()")
    await send("Input.insertText", {text: "Re"})
    await until(async () => (await visibleChoices()).join() === "Resolved")
    // Include the regular suggestion debounce window in the network observation.
    await new Promise(resolve => setTimeout(resolve, 300))
    await selectOption("Resolved")
    const requests = await evaluate("window.fetch=window.__enumFetch; window.__enumRequests")
    assert.deepEqual(requests.filter(path => !path.endsWith("/capabilities") && !path.endsWith("/object-capabilities")), [])
    const summaryInput = control(label(request,"Title"),"input")
    await evaluate(summaryInput + ".focus()")
    for (const keyName of ["ArrowDown","ArrowUp"]) {
        assert.ok(await evaluate(`(${summaryInput}).dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(keyName)},bubbles:true,cancelable:true}))`))
        assert.equal(await evaluate("!!document.querySelector('[role=listbox]')"),false)
    }
    console.log("PASS local enumeration preserves declaration order, filters typed text and selects with zero choice requests")
    await openExample()
    // Change this open form only. The same metadata settings can be authored on a field or a table column.
    const setChoiceButtons = async (placement, choiceButton = null, dropButton = null) => {
        await evaluate(`(async()=>{
            const modules = performance.getEntriesByType("resource").map(r=>r.name)
            const {gAllOpenForms} = await import(modules.find(url=>url.includes("/runtime/globals.ts")))
            const {ui_enum_choice_button_representation: positions} = await import(modules.find(url=>url.includes("/ui/model/ui-enums.ts")))
            const field = [...gAllOpenForms].find(form=>form.items$.Item$).items$.Item$
            field.choice_button_representation$ = positions[${JSON.stringify(placement)}]
            field.choice_button$ = ${JSON.stringify(choiceButton)}
            field.drop_list_button$ = ${JSON.stringify(dropButton)}
            field.update_$()
        })()`)
        await frames()
    }
    const inlineChoice = control(sku, 'button[aria-keyshortcuts="F4"]')
    const arrow = control(sku, "[data-field-drop-list-button]")
    const fullChoice = button("document", "Show all…")
    for (const [placement, inline, footer] of [
        ["auto$", false, true], ["show_in_input_field$", true, false],
        ["show_in_drop_list$", false, true], ["show_in_drop_list_and_in_input_field$", true, true],
    ]) {
        await setChoiceButtons(placement)
        assert.equal(await evaluate(`!!(${inlineChoice})`), inline, placement)
        await dropdown(sku)
        assert.equal(await evaluate(`!!(${fullChoice})`), footer, placement)
        await key("Escape", 27)
    }
    await setChoiceButtons("show_in_drop_list_and_in_input_field$", false, true)
    assert.equal(await evaluate(`!!(${inlineChoice})`), false)
    await dropdown(sku)
    assert.equal(await evaluate(`!!(${fullChoice})`), false)
    await key("Escape", 27)
    await evaluate(control(sku, "input") + ".focus()")
    await key("F4", 115)
    assert.equal(await evaluate(`!!(${chooser})`), false, "disabling the choice action disables F4 too")
    await setChoiceButtons("show_in_input_field$", true, false)
    assert.equal(await evaluate(`!!(${arrow})`), false)
    await click(inlineChoice)
    await exists(chooser)
    await key("Escape", 27)
    await gone(chooser)
    await setChoiceButtons("auto$")
    console.log("PASS reference choice placement, explicit buttons and full chooser opened by ellipsis")
    await dropdown(kindField)
    await selectOption("Ingredient")
    await open(kindField)
    const kindCard = section("Ingredient")
    await exists(kindCard); await key("Escape",27); await gone(kindCard)
    await navigate("/attachments?token=1&new")
    const attachment = section("Attachment"), owner = label(attachment, "Attached to")
    await exists(attachment)
    const fileInput = control(attachment, 'input[type="file"]')
    const clearFile = control(attachment, 'button[aria-label="Clear file"]')
    await exists(fileInput)
    await until(() => evaluate(`(${clearFile})?.disabled === true`))
    await evaluate(`(async () => {
        const canvas = document.createElement("canvas")
        canvas.width = canvas.height = 1
        const image = await new Promise(resolve => canvas.toBlob(resolve, "image/png"))
        const transfer = new DataTransfer()
        transfer.items.add(new File([image], "test-thumbnail.png", {type:"image/png"}))
        const input = ${fileInput}
        input.files = transfer.files
        input.dispatchEvent(new Event("change", {bubbles:true}))
    })()`)
    await until(() => evaluate(`(${clearFile})?.disabled === false`))
    await exists(control(attachment, 'img[src^="blob:"]'))
    assert.equal(await evaluate(`!!(${control(attachment, 'button[aria-label="Replace image"]')})`), false)
    assert.equal(await evaluate(`!!(${button(attachment, "Choose image")})`), false)
    await click(clearFile)
    await until(() => evaluate(`(${clearFile})?.disabled === true`))
    console.log("PASS empty file, attached image, read-only preview and clear in an unsaved draft")
    assert.equal(await evaluate(`!!(${control(owner, '[aria-keyshortcuts="Shift+F4"]')})`), false)
    const setOwner = async mode => {
        await evaluate(`(async () => {
            const urls = performance.getEntriesByType("resource").map(r=>r.name)
            const module = suffix => import(urls.find(url=>decodeURIComponent(new URL(url).pathname).endsWith(suffix)))
            const {demo_sku} = await module("/sites/app$/md.tsx")
            const {gAllOpenForms} = await module("/runtime/globals.ts")
            const form = [...gAllOpenForms].find(form=>form.items$.Owner$ && form.items$.AddedBy$)
            const mode = ${JSON.stringify(mode)}
            form.items$.Owner$.type_restriction$ = mode === "reset" ? undefined : demo_sku
            form.parameters$.main$.owner$ = mode === "reset" ? null : mode === "empty" ? demo_sku.empty_value_$ : demo_sku.oats$
            form.items$.Owner$.update_$()
        })()`)
        await frames()
    }
    const clearOwner = control(owner, 'button[title="Clear"],button[aria-label="Clear value"]')
    await setOwner("empty")
    await until(() => evaluate(`(${clearOwner})?.disabled === true`))
    await setOwner("filled")
    await until(() => evaluate(`(${clearOwner})?.disabled === false`))
    await setOwner("reset")
    console.log("PASS a type-restricted reference keeps Clear visible and enables it for a filled value")
    await click(control(owner, '[title="Choose type"]'))
    await selectOption("Items (SKUs)")
    await search(owner,"Rolled oats")
    await selectOption("Rolled oats")
    await evaluate(control(owner, "input") + ".focus()")
    await key("F4", 115, 8)
    const itemCard = section("Rolled oats (SKU)")
    await exists(itemCard)
    await key("Escape", 27)
    await gone(itemCard)
    // Undo the unsaved attachment owner before navigating away.
    await key("Escape", 27)
    const discard = button("document", "No")
    await exists(discard)
    await click(discard)
    await gone(attachment)
    console.log("PASS Shift+F4 opens the concrete SKU in demo_attachment.owner$")

    await openExample()
    await search(sku, "Rolled oats")
    await selectOption("Rolled oats")
    const openPicker = async () => {
        await evaluate(control(sku,"input")+".focus()")
        await key("F4",115)
        await exists(chooser)
        await until(()=>evaluate(`(${list}).innerText.includes("Rolled oats")`))
        assert.equal(await evaluate(`(${list}).innerText.includes("Black tea")`),false)
    }
    for(const accept of ["Enter","double click","Select"]){
        await openPicker()
        const oats=row(list,"Rolled oats")
        await exists(oats)
        if(accept==="double click") await doubleClick(control(oats,"td"))
        else {
            await click(control(oats,"td"))
            if(accept==="Enter"){await evaluate(list+".focus()");await key("Enter",13)}
            else await click(button(chooser,"Select"))
        }
        await gone(chooser)
        await until(async()=>await value(sku)==="Rolled oats")
    }
    console.log("PASS filtered SKU picker accepts Enter, double-click and Select")
    for (const entry of ["dropdown", "picker"]) {
        const text = "Selection " + entry + " " + new Date().toISOString()
        const previous = await value(sku)
        await evaluate(control(sku, "input") + ".focus(); " + control(sku, "input") + ".select()")
        await send("Input.insertText", {text})
        await exists(button("document", "+ Create"))
        if (entry === "picker") {
            await click(button("document", "Show all…"))
            await exists(chooser)
        }
        await click(button(entry === "picker" ? chooser : "document", "+ Create"))
        const draft = section("SKU (Creation)")
        await exists(draft)
        assert.equal(await value(label(draft, "Item name")), text)
        assert.equal(await value(label(draft, "Item kind")), "Ingredient")
        if (write) {
            await click(button(draft, entry === "dropdown" ? "Save" : "Save and close"))
            await gone(draft)
            await gone(chooser)
            await until(async () => (await value(sku)) === text)
            await open(sku)
            const saved = section(text)
            await exists(saved)
            assert.equal(await value(label(saved, "Item name")), text)
            assert.equal(await value(label(saved, "Item kind")), "Ingredient")
            await key("Escape", 27)
            await gone(saved)
        } else {
            await key("Escape", 27)
            await gone(draft)
            if (entry === "picker") { await key("Escape", 27); await gone(chooser) }
            assert.equal(await value(sku), previous)
        }
        console.log("PASS " + entry + (write ? " creation, save, immediate selection and readback" : " creation defaults and cancellation"))
    }
    await dropdown(kindField)
    await selectOption("Finished product")
    assert.equal(await value(sku), "", "changing the kind clears the SKU")
    await viewport(400, 820)
    await frames()
    await click(control(sku, "button[aria-haspopup=dialog]"))
    const dialog = "document.querySelector('dialog[open]')"
    await exists(dialog)
    await exists(button(dialog, "Show all…"))
    await exists(button(dialog, "+ Create"))
    await click(button(dialog, "Show all…"))
    await gone(dialog)
    await exists(chooser)
    await exists(list)
    const pantry = row(list,"Pantry")
    await exists(pantry)
    if (await evaluate(`(${pantry})?.getAttribute('aria-expanded')==='false'`)) {
        await click(control(pantry,"[data-hierarchy]"))
    }
    await until(() => evaluate(`(${list})?.innerText.includes('Black tea')`)).catch(async error => {
        throw Error(error.message+" · "+await evaluate(`(${chooser})?.innerText.slice(0,650)`))
    })
    assert.equal(await evaluate(`(${list}).innerText.includes('Rolled oats')`), false)
    assert.deepEqual(errors, [])
    console.log("PASS linked clearing and mobile choice panel apply the new SKU kind filter")
}
