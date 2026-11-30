import assert from "node:assert/strict"

export async function checkHierarchyBrowser({send,evaluate,frames,key,until,dialogs}, origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    await send("Page.enable")
    const goto = route => send("Page.navigate",{url:new URL(route,origin).href})
    const section = suffix => `[...document.querySelectorAll('section')].findLast(e=>e.querySelector(':scope > header strong')?.innerText.includes(${JSON.stringify(suffix)}))`
    const field = (scope,text) => `[...((${scope})?.querySelectorAll('label') ?? [])].find(e=>e.firstElementChild?.textContent.trim()===${JSON.stringify(text)})`
    const button = (scope,text) => `[...((${scope})?.querySelectorAll('button') ?? [])].find(e=>e.offsetWidth && e.innerText.trim()===${JSON.stringify(text)})`
    const row = (scope,text) => `[...((${scope})?.querySelectorAll('tr') ?? [])].find(e=>e.offsetWidth && [...e.querySelectorAll('td')].some(c=>c.innerText.trim()===${JSON.stringify(text)}))`
    const wait = async selector => {
        try {await until(()=>evaluate(`!!(${selector})`))}
        catch(error) {throw new Error("Hierarchy control not found: "+selector+" "+(await evaluate("document.body.innerText")).slice(-700),{cause:error})}
    }
    const click = async selector => {await wait(selector); await evaluate(`(${selector}).click()`); await frames()}
    const dbl = async selector => {await click(selector);await evaluate(`(${selector}).dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);await frames()}
    const enterRow = async (scope, name) => {
        await click(`(${row(scope,name)})?.querySelector('td')`)
        await evaluate(`(${row(scope,name)}).closest('table').focus()`)
        await key("Enter",13)
    }
    const next = async (scope, name, keyName) => click(`(${field(scope,name)})?.querySelector(${JSON.stringify(keyName)})`)
    const drop = (s,n) => next(s,n,"[data-field-drop-list-button]")
    const input = (s,n) => `(${field(s,n)})?.querySelector('input')`
    const choose = async (s,n) => {
        await wait(input(s,n))
        await evaluate(input(s,n)+".focus()")
        await key("F4",115)
    }
    const value = (s,n) => evaluate(input(s,n)+".value")
    const options = () => evaluate("[...document.querySelectorAll('[role=option]')].filter(e=>e.offsetWidth).map(e=>e.innerText.trim())")
    const lab = section("Hierarchy lab (Creation)")
    await goto("/hierarchy-lab?token=1&new")
    await wait(field(lab,"Item text"))
    assert.deepEqual(await evaluate(`[${lab}.innerText.includes("Item rows"),${lab}.innerText.includes("Shared rows"),${lab}.innerText.includes("Folder rows"),!!(${field(lab,"Folder text")})]`),[true,true,false,false])
    await drop(lab,"Mixed choice");await until(async()=>(await options()).some(x=>x.includes("Operations")))
    assert.ok((await options()).some(x=>x.includes("North warehouse")));await key("Escape",27)
    await choose(lab,"Mixed choice")
    const mixed = section("HCH choice"), distribution = row(mixed,"Operations")
    await wait(distribution)
    await dbl(`(${distribution})?.querySelector('td')`)
    await wait(row(mixed,"North warehouse"))
    await click(`(${distribution})?.querySelector('td')`)
    await click(button(mixed,"Select"));await until(async()=>await value(lab,"Mixed choice")==="Operations")
    await choose(lab,"Folder choice")
    const folders = section("HCH folder_choice")
    await wait(row(folders,"Operations"))
    assert.equal(await evaluate(`!!(${row(folders,"North warehouse")})`),false)
    await dbl(`(${row(folders,"Operations")})?.querySelector('td')`)
    await until(async()=>await value(lab,"Folder choice")==="Operations")
    await choose(lab,"Folder choice")
    await enterRow(folders,"Operations")
    await until(()=>evaluate(`!(${folders})`))
    await choose(lab,"Mixed choice")
    await enterRow(mixed,"Operations")
    await wait(row(mixed,"North warehouse"))
    await enterRow(mixed,"North warehouse")
    await until(async()=>await value(lab,"Mixed choice")==="North warehouse")

    await goto("/goods-receipts?token=1&new")
    const doc = section("(Creation)")
    await wait(field(doc,"Warehouse"))
    await drop(doc,"Warehouse")
    await until(async()=>(await options()).some(x=>x.includes("North warehouse")))
    assert.ok(!(await options()).some(x=>x.includes("Operations")));await key("Escape",27)
    await choose(doc,"Warehouse")
    await wait(distribution)
    await click(`(${distribution})?.querySelector('td')`)
    assert.equal(await evaluate(`(${button(mixed,"Select")}).disabled`),true)
    await dbl(`(${distribution})?.querySelector('td')`);await wait(row(mixed,"North warehouse"))
    await dbl(`(${row(mixed,"North warehouse")})?.querySelector('td')`)
    await until(async()=>await value(doc,"Warehouse")==="North warehouse")
    const addButton = button(doc,"Add row")
    await wait(addButton)
    await evaluate(`(${addButton}).scrollIntoView({block:'nearest'})`)
    await frames()
    const point = () => evaluate(`(()=>{const el=${addButton}, r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
        return !el.disabled && el.contains(document.elementFromPoint(x,y)) ? {x,y} : null})()`)
    const target = await until(point).catch(async error => {
        const hit = await evaluate(`(()=>{const el=${addButton}, r=el.getBoundingClientRect();
            return {bounds:r.toJSON(),disabled:el.disabled,active:document.activeElement?.outerHTML.slice(0,160),
                above:document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).slice(0,4).map(n=>[n.tagName,n.className,n.innerText?.slice(0,60)])}})()`)
        throw new Error("Add row cannot receive a click: "+JSON.stringify(hit),{cause:error})
    })
    await send("Input.dispatchMouseEvent",{type:"mouseMoved",...target})
    for (const type of ["mousePressed","mouseReleased"]) await send("Input.dispatchMouseEvent",{type,...target,button:"left",clickCount:1})
    await frames()
    const inlineButton = action => `[...((${doc})?.querySelectorAll('tbody [${action}]')??[])].find(el=>el.offsetWidth)`
    await click(inlineButton("data-field-drop-list-button"))
    await until(async()=>(await options()).some(x=>x.includes("Rolled oats")))
    assert.ok(!(await options()).some(x=>x.includes("Pantry")));await key("Escape",27)
    await evaluate(`[...((${doc})?.querySelectorAll("tbody input")??[])].findLast(el=>el.offsetWidth)?.focus()`)
    await key("F4",115)
    const skuList = section("Items (SKUs)")
    await click(`(${row(skuList,"Pantry")})?.querySelector('td')`)
    assert.equal(await evaluate(`(${button(skuList,"Select")}).disabled`),true)
    await enterRow(skuList,"Pantry")
    await wait(row(skuList,"Rolled oats"))
    await enterRow(skuList,"Rolled oats")
    await until(()=>evaluate(`!(${skuList})`))

    await goto("/warehouse-transfers?token=1&new")
    const destination = "To warehouse"
    await wait(field(doc,destination));await drop(doc,destination)
    await until(async()=>(await options()).some(x=>x.includes("South warehouse")))
    assert.ok(!(await options()).some(x=>x.includes("Operations")));await key("Escape",27)
    await choose(doc,destination)
    await wait(distribution)
    // An authored picker can close itself with any reference. The caller must recheck that result.
    await evaluate(`(async()=>{
        const urls=performance.getEntriesByType("resource").map(r=>r.name)
        const {gAllOpenForms}=await import(urls.find(x=>x.includes("/runtime/globals.ts")))
        const {demo_warehouse}=await import(urls.find(x=>decodeURI(x).includes("/sites/app$/md.tsx")))
        const picker=[...gAllOpenForms].at(-1)
        picker.close$(demo_warehouse.operations$,{skip_before_close$:true})
    })()`)
    await until(()=>evaluate(`!(${mixed})`))
    await until(()=>dialogs.some(d=>d.message.includes("unavailable")) ||
        evaluate(`document.body.innerText.includes("unavailable") || [...document.querySelectorAll('[title]')].some(e=>e.title.includes("unavailable"))`))
    assert.equal(await value(doc,destination),"")
    console.log("PASS actual suggestion, Enter, double-click and Select in all modes; item-only document, transfer and SKU fields")

    const warehouse = "00000000-0000-0000-0000-000000010d76"
    await goto("/warehouses?token=1&open&row="+warehouse)
    const group = section("HCH folder")
    await wait(field(group,"Department"))
    await choose(group,"Department")
    await wait(folders)
    await until(()=>evaluate(`!(${folders}).innerText.includes("Loading data")`))
    assert.equal(await evaluate(`!!(${row(folders,"Operations")}) || !!(${row(folders,"Nested department")}) || !!(${row(folders,"North warehouse")})`),false)
    await goto("/items?token=1&open&row=00000000-0000-0000-0000-000000010d7b")
    const pantry = section("Pantry")
    await wait(field(pantry,"Item name"))
    assert.equal(await evaluate(`!!(${field(pantry,"Item kind")}) || !!(${field(pantry,"Unit of measure")})`),false)
    await drop(pantry,"Item folder")
    await until(async()=>(await options()).some(x=>x.includes("Supplies")))
    assert.ok(!(await options()).some(x=>x.includes("Pantry") || x.includes("Rolled oats")));await key("Escape",27)
    await choose(pantry,"Item folder");await wait(row(skuList,"Supplies"))
    assert.equal(await evaluate(`!!(${row(skuList,"Pantry")}) || !!(${row(skuList,"Rolled oats")})`),false)
    await goto("/warehouses?token=1&open&row=00000000-0000-0000-0000-000000020d76")
    await wait(field(section("HCH object"),"Warehouse or department"))
    await goto("/item-properties?token=1")
    await click(button("document","Create group"))
    const planFolder=section("(Create group)")
    await wait(field(planFolder,"Property"))
    assert.equal(await evaluate(`!!(${field(planFolder,"Value type")})`),false)
    await goto("/hierarchy-lab?token=1")
    await click(button("document","Create group"))
    const folder = section("Hierarchy lab (Create group)")
    await wait(field(folder,"Folder text"))
    assert.deepEqual(await evaluate(`[${folder}.innerText.includes("Folder rows"),${folder}.innerText.includes("Shared rows"),${folder}.innerText.includes("Item rows"),!!(${field(folder,"Item text")})]`),[true,true,false,false])
    console.log("PASS saved row routes, subtree exclusion, custom object/folder forms and automatic fields and tables")

    // Exercise fill checking on an explicitly shared editor (including a non-applicable input), and both copy paths.
    const result = await evaluate(`(async()=>{
        const resources=performance.getEntriesByType("resource").map(r=>r.name)
        const model=await import(resources.find(x=>decodeURI(x).includes("/sites/app$/md.tsx")))
        const metaURL=resources.find(x=>x.includes("/metadata/metadata.ts"))
        const {copyPersistentDraft$}=await import(new URL("../runtime/persistent-standard-commands.ts",metaURL))
        const {sys_ui_memory_object_properties}=await import(new URL("../ui/form/system-forms.tsx",metaURL))
        const {RuntimeForm}=await import(new URL("../ui/form/runtime-form.tsx",metaURL))
        const {fieldAppliesToObject$,effectiveChoiceFoldersAndItems$,objectIsFolder$}=await import(new URL("./hierarchy.ts",metaURL))
        const {sys_ui_f_field_input}=await import(new URL("../ui/model/ui-items.tsx",metaURL))
        const react=await import(resources.find(url=>new URL(url).pathname.endsWith("/deps/react.js")))
        const element=(react.default ?? react).createElement
        class SharedEditor extends sys_ui_memory_object_properties {}
        Object.defineProperty(SharedEditor,"render_form_$",{value:form=>{
            const {Item$,Folder$}=form.createMaterializedItems_$(sys_ui_f_field_input)
            return element(form.Form$,{auto_fill_check$:true},
                element(Item$,{data_path$:form.path_$.item_text$,auto_mark_incomplete$:true}),
                element(Folder$,{data_path$:form.path_$.folder_text$,auto_mark_incomplete$:true}))
        }})
        const md=await import(metaURL), type=model.hch_catalog, checks=[]
        for(const kind of [false,true]){
            const object=type.create_new_$(kind)
            object.item_text$="item";object.folder_text$="folder";object.common_text$="both"
            const copied=await copyPersistentDraft$(object)
            checks.push(objectIsFolder$(copied)===kind && copied.common_text$==="both" &&
                (kind ? copied.folder_text$==="folder" && !copied.item_text$ : copied.item_text$==="item" && !copied.folder_text$))
            const form=new RuntimeForm(SharedEditor,{main$:object,auto_fill_check$:true})
            const tree=form.jsx_$.props.content$;Reflect.construct(tree.type,[tree.props]).render()
            const own=kind?"folder_text$":"item_text$",other=kind?"item_text$":"folder_text$"
            checks.push(!!form.items$.Item$ && !!form.items$.Folder$)
            object[other]="";checks.push(await form.check_filling_$());object[own]="";checks.push(!await form.check_filling_$())
            checks.push(fieldAppliesToObject$(type.fields_$[own],type,kind)&&!fieldAppliesToObject$(type.fields_$[other],type,kind))
            form.close$()
        }
        const choice=md.ui_enum_folders_and_items
        checks.push(effectiveChoiceFoldersAndItems$({choice_folders_and_items$:choice.items$},type.fields_$.folders$,model.demo_warehouse)===choice.items$)
        return checks
    })()`)
    assert.ok(result.length===11 && result.every(Boolean),JSON.stringify(result))
    console.log("PASS mandatory inputs, field override, group and item copies")
    await goto("/home?token=1")
    await click("document.querySelector('button[aria-label=\"System menu\"]')")
    await click("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.innerText.trim()==='All functions…')")
    const functions = section("All functions")
    const filter = "("+functions+")?.querySelector('input[aria-label=\"Search functions\"]')"
    await wait(filter)
    await evaluate("("+filter+").focus()")
    await send("Input.insertText",{text:"HCH folder_choice"})
    await wait(row(functions,"HCH folder_choice"))
    await enterRow(functions,"HCH folder_choice")
    await wait(row(section("HCH folder_choice"),"Operations"))
    console.log("PASS All functions opens the configured folder-choice form")
}

export async function checkHierarchyConfigurator({send,evaluate,frames,until},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    await send("Page.navigate",{url:new URL("/?token=1",origin).href})
    const search="document.querySelector('input[placeholder=\"Search metadata\"]')"
    await until(()=>evaluate("!!"+search))
    assert.ok(await evaluate(`(() => {
        const panel = document.querySelector('table[aria-label="Metadata"]').closest('[role=tabpanel]')
        const pages = panel.parentElement.parentElement, viewport = pages.parentElement
        const style = getComputedStyle(viewport), bounds = pages.getBoundingClientRect()
        return Math.abs(bounds.width - viewport.clientWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) < 2 &&
            Math.abs(bounds.height - viewport.clientHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)) < 2
    })()`),"Configurator tabs should fill the form viewport on both axes")
    async function select(prefix, exact=false) {
        await evaluate(search+".focus(); "+search+".select()")
        await send("Input.insertText",{text:prefix})
        const text=JSON.stringify(prefix)
        const cell=`[...document.querySelectorAll('td')].find(e=>${exact ? "e.innerText.trim().split(' (')[0]==="+text : "e.innerText.trim().startsWith("+text+")"})`
        await until(()=>evaluate("!!("+cell+")"))
        await evaluate("("+cell+").click()")
        await frames()
    }
    function label(name) {
        return `[...document.querySelectorAll('label')].find(e=>e.firstElementChild?.textContent.trim()===${JSON.stringify(name)})`
    }
    const value=name=>evaluate(`(${label(name)})?.querySelector('input')?.value`)
    await select("folder_text")
    assert.equal(await value("Use for"),"For folder")
    assert.equal(await value("Choice of folders and items"),undefined)
    await evaluate(`(${label("Use for")}).querySelector('button[title="Open drop-down list"]').click()`)
    await until(()=>evaluate("!!document.querySelector('[role=option]')"))
    const options=await evaluate("[...document.querySelectorAll('[role=option]')].map(e=>e.innerText.trim())")
    assert.deepEqual(new Set(options),new Set(["For item","For folder","For folder and item"]))
    await select("folders:")
    assert.equal(await value("Use for"),"For item")
    assert.equal(await value("Choice of folders and items"),"Folders")
    await select("form_hch_folder_choice")
    assert.equal(await value("Main folder choice form"),"Yes")
    assert.equal(await value("Main folder form"),"Auto")
    await select("form_hch_folder",true)
    assert.equal(await value("Main folder form"),"Yes")
    console.log("PASS configurator inspector, field use options, reference mode and both folder form roles")
}
