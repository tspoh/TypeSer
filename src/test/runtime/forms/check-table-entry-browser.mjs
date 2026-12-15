import assert from "node:assert/strict"

export async function checkRequiredBrowser({send, url, evaluate, frames, until, errors}) {
    await send("Page.navigate", {url: url + "/?grid=required"})
    await until(async () => {
        if (errors.length) throw Error(String(errors))
        return evaluate("!!window.requiredForm?.items$.Property_code$?.elementRef$.current")
    })
    const code = "requiredForm.items$.Property_code$.elementRef$.current"
    const input = async () => {
        await evaluate(code + ".focus()")
        await frames()
        await send("Input.insertText", {text: "b"})
        await frames()
    }
    await input()
    await until(() => evaluate("document.body.innerText.includes('Codes are assigned automatically.')"))
    assert.equal(await evaluate("requiredForm.parameters$.main$.code$"), "", "Unconfirmed typing cannot dirty the code")
    const reply = async answer => {
        await evaluate(`Object.values(customRowForm.items$).find(b => b.name$.startsWith('QueryButton') && b.elementRef$.current?.textContent.trim() === '${answer}').elementRef$.current.click()`)
        await until(() => evaluate("!document.body.innerText.includes('Codes are assigned automatically.')"))
        await frames()
    }
    await reply("No")
    assert.equal(await evaluate(code + ".value"), "", "Cancel preserves the empty code")
    await input()
    await until(() => evaluate("document.body.innerText.includes('Codes are assigned automatically.')"))
    await reply("Yes")
    assert.equal(await evaluate(code + ".value"), "b", "Confirmation resumes the attempted edit once")
    assert.equal(await evaluate("requiredForm.save_$()"), false, "Required fields block Save even without form flags")
    assert.deepEqual(await evaluate("requiredForm.fill_check_state_$.messages$.map(m=>m.item$?.name$ || m.table_item_$?.name$).sort()"),
        ["Property_description$", "Property_vendor$", "Table_lines$"])
    await evaluate("requiredForm.parameters$.main$.lines$.addLast({quantity$:0}).id")
    assert.equal(await evaluate("requiredForm.check_filling_$()"), false)
    assert.equal(await evaluate("requiredForm.fill_check_state_$.messages$.filter(m=>m.table_cell_$?.field_name$ === 'quantity$').length"), 1)
    assert.deepEqual(errors, [])
    console.log("PASS automatic catalog code warning, required inputs, reference, table and row in Chromium")
}

export async function checkTableEntryBrowser({send, url, evaluate, key, frames, until, viewport, errors}) {
    await send("Page.navigate", {url: url + "/?grid=1"})
    const grid = "gridForm.items$.Grid$"
    const form = "gridForm"
    const table = grid + ".elementRef$.current"
    const box = table + ".parentElement"
    const state = () => evaluate(`({
        editing: ${grid}.editing_$(), field: ${grid}.current_item$?.title$, trace: gridForm.parameters$.trace.slice(-6),
        active: document.activeElement?.tagName, value: document.activeElement?.value, footer: ${table}.tFoot?.innerText,
        scroll: ${box}.scrollTop, input: !!${table}.tBodies[0].querySelector('input'),
        row: ${grid}.current_data$?.label$, size: [...gridForm.rows$].length, visible: ${table}.tBodies[0].innerText.slice(0,85)
    })`)
    await until(async () => {
        if (errors.length) throw Error(errors.join("\n"))
        return evaluate("!!window.gridForm?.items$.Grid$?.elementRef$?.current?.tFoot")
    }).catch(async e => {throw Error(e.message+" "+await evaluate("document.body.innerText.slice(0,900)"))})
    async function assertState(expected, why) {
        await frames()
        const actual = await state()
        for (const [key, value] of Object.entries(expected)) assert.deepEqual(actual[key], value, why + " " + JSON.stringify(actual))
    }
    async function point(expression) {
        const coords = await evaluate(`(() => {const r = (${expression}).getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
        assert.ok(coords.x >= 0 && coords.y >= 0, "target is visible " + expression)
        return coords
    }
    async function click(expression) {
        await evaluate("("+expression+").scrollIntoView({block:'nearest',inline:'nearest'})")
        await frames()
        const coords = await point(expression)
        const hit = await evaluate(`(() => {const e=${expression}, h=document.elementFromPoint(${coords.x},${coords.y}); return e.contains(h) || h?.contains(e) || [h?.outerHTML.slice(0,180), e.outerHTML.slice(0,150), ${coords.x}, ${coords.y}]})()`)
        assert.equal(hit, true, "hit test "+JSON.stringify(hit))
        for (const type of ["mousePressed","mouseReleased"]) await send("Input.dispatchMouseEvent", {type,...coords,button:"left",clickCount:1})
        await frames()
    }
    const cell = (index, column) => `${table}.tBodies[0].querySelector('tr[aria-rowindex="${index + 2}"]').cells[${column}].firstElementChild.lastElementChild`
    const trace = () => evaluate(form + ".parameters$.trace")
    await evaluate(`(() => {
        const [first, second] = gridForm.rows$
        const choice = first.metadata_$.fields_$.cleared_choice$.value_type$.getRef$(1)
        for (const row of [first, second]) {
            row.set("cleared_choice$", choice)
            row.set("kept_choice$", choice)
        }
    })()`)
    await click(cell(0,1))
    await assertState({editing:false,field:"Typed"}, "single click selects EnterOnInput")
    await key("x",88)
    await assertState({editing:true,field:"Typed",value:"x"}, "first character belongs to the editor")
    await key("Tab",9)
    await assertState({editing:true,field:"Skipped"}, "Tab visits SkipOnInput")
    assert.equal(await evaluate("getComputedStyle(document.activeElement).textAlign"), "right", "the inline editor inherits the column override")
    assert.equal(await evaluate(form+".rows$.firstRow.typed$"),"x")
    assert.deepEqual(await evaluate(`(() => {
        const [first, second] = gridForm.rows$
        const choice = first.metadata_$.fields_$.cleared_choice$.value_type$
        return [first.cleared_choice$ === choice.empty_value_$, first.kept_choice$ === choice.getRef$(1),
            second.cleared_choice$ === choice.getRef$(1), second.kept_choice$ === choice.getRef$(1)]
    })()`), [true,true,true,true])
    const cellChangeEvents = await trace()
    assert.equal(cellChangeEvents.filter(event => event === "changed Typed").length, 1)
    assert.equal(cellChangeEvents.filter(event => event === "table changed").length, 1)
    assert.ok(cellChangeEvents.indexOf("changed Typed") >= 0 && cellChangeEvents[cellChangeEvents.indexOf("changed Typed")+1]==="table changed")
    assert.equal(await evaluate(form+".modified$"),true,"committing a stored cell marks the form modified")
    await key("Escape",27)
    await assertState({editing:false}, "Escape discards the active draft and keeps previously accepted cells")
    assert.equal(await evaluate(form+".rows$.firstRow.typed$"),"x")
    await click(cell(0,0))
    await key("z",90)
    await assertState({editing:false,active:"INPUT",value:"z"}, "Enter mode sends typing to table search")
    await key("Escape",27)
    await key("F2",113)
    await assertState({editing:true,field:"Label"}, "F2 enters the selected cell")
    await key("Enter",13)
    await assertState({editing:false, row:"L1"}, "Enter completes an existing non-direct row")
    const quantityCell = table + '.tBodies[0].querySelector(\'tr[aria-rowindex="2"]\').cells[3]'
    const measurements = () => evaluate(`(() => {
        const cell = ${quantityCell}, row = cell.parentElement, field = cell.querySelector('[data-grid-editor]'),
            input = field?.querySelector('input'), control = input?.parentElement, button = field?.querySelector('[title="Increase"]');
        const bounds = el => {const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}};
        const text = cell.querySelector('div[data-current-cell]') ?? cell.firstElementChild.lastElementChild;
        return {cell:bounds(cell), row:bounds(row), next:bounds(row.nextElementSibling), align:getComputedStyle(text).textAlign,
            padding:parseFloat(getComputedStyle(text).paddingRight), field: field && bounds(field), control:control && bounds(control),
            input:input && bounds(input), inputAlign:input && getComputedStyle(input).textAlign, inputMargin:input && getComputedStyle(input).margin,
            inputPadding:input && parseFloat(getComputedStyle(input).paddingRight), button:button && bounds(button),
            arrow:button && [getComputedStyle(button,'::before').width,getComputedStyle(button,'::before').height]};
    })()`)
    await evaluate(quantityCell+".scrollIntoView({block:'nearest',inline:'nearest'})")
    await frames()
    const beforeEdit = await measurements()
    const headingAlign = index => evaluate(`getComputedStyle(${table}.tHead.rows[0].cells[${index}].querySelector('span')).textAlign`)
    assert.equal(await headingAlign(3), "start", "Auto header alignment is independent of numeric values")
    assert.equal(await headingAlign(2), "center", "explicit header alignment")
    assert.equal(await evaluate("getComputedStyle("+cell(0,2)+").textAlign"), "right", "explicit cell alignment")
    assert.equal(beforeEdit.row.h,29,"one editable row at the default form scale")
    assert.equal(beforeEdit.padding,8,"default horizontal text inset"); assert.equal(beforeEdit.align,"right")
    await click(cell(0,3))
    await assertState({editing:true,field:"Quantity",active:"INPUT"}, "Directly opens the number editor on selection")
    const editing = await measurements()
    assert.equal(editing.row.h,beforeEdit.row.h,"editing preserves row height")
    assert.equal(editing.row.y,beforeEdit.row.y,"editing preserves row position")
    assert.equal(editing.next.y,beforeEdit.next.y,"editing preserves the following row position")
    assert.deepEqual(editing.control,editing.cell,"the editor fills the complete cell, including the button strip")
    assert.ok(Math.abs(editing.input.y+editing.input.h/2-editing.cell.y-editing.cell.h/2)<=1,"numeric text is vertically centered")
    assert.equal(editing.inputAlign,"right"); assert.equal(editing.inputPadding,8); assert.equal(editing.inputMargin,"0px")
    assert.equal(editing.button.w,20); assert.equal(editing.button.h,14)
    assert.deepEqual(editing.arrow,["12px","7px"],"arrow size")
    await evaluate(form+".items$.Quantity$.width$=42"); await frames()
    const wideEdit = await measurements()
    assert.ok(wideEdit.cell.w>editing.cell.w,"a wider authored numeric column actually grows")
    assert.deepEqual(wideEdit.control,wideEdit.cell,"editor follows a wide column during editing")
    await evaluate(form+".items$.Quantity$.width$=28"); await frames()
    await click(quantityCell+".querySelector('[title=Increase]')"); await assertState({editing:true},"increment keeps the active row")
    assert.equal(await evaluate(form+".rows$.firstRow.quantity$"),2)
    await click(quantityCell+".querySelector('[title=Decrease]')"); assert.equal(await evaluate(form+".rows$.firstRow.quantity$"),1)
    await key("7",55)
    await key("Enter",13)
    await assertState({editing:true,field:"Label",row:"L2"}, "direct Enter at the last editable column starts the next row")
    assert.equal(await evaluate(table+".tFoot.rows[0].cells[3].innerText.replace(/[^0-9]/g, '')"),"1836")
    await key("Escape",27)
    await key("Insert",45)
    await assertState({editing:true,field:"Label"}, "Insert starts the first input cell")
    await send("Input.insertText",{text:"added"})
    await key("Enter",13)
    await assertState({editing:true,field:"Typed"}, "new row accepts cell and advances")
    await key("Enter",13)
    await assertState({editing:true,field:"Quantity"}, "new row Enter skips SkipOnInput")
    await key("Escape",27)
    await assertState({editing:false,row:"L2"}, "cancel new row restores the original selection")
    assert.ok((await trace()).includes("end true true"))
    await click(cell(1,1))
    await key("F9",120)
    await assertState({editing:true,row:"L2",size:61},"F9 copies the selected row into a separate draft")
    assert.ok((await trace()).includes("start true true"))
    assert.ok(await evaluate(`(() => {const r=document.activeElement.closest('tr').getBoundingClientRect();return r.top>=${table}.tHead.getBoundingClientRect().bottom-1 && r.bottom<=${table}.tFoot.getBoundingClientRect().top+1})()`),"the new draft is visible in the editing window")
    await key("Escape",27)
    await assertState({editing:false,row:"L2",size:60},"cancelling a copy restores its source")
    await click(cell(1,1))
    await evaluate(form+".parameters$.veto=true")
    await key("F2",113)
    await assertState({editing:false}, "BeforeRowChange veto prevents an editor and modal")
    await evaluate(form+".parameters$.veto=false")
    await key("F2",113)
    const thumb = await evaluate(`(() => {
        const viewport = ${box}, rect = viewport.getBoundingClientRect()
        const gutter = viewport.offsetWidth - viewport.clientWidth - 2 * viewport.clientLeft
        // Start below the native scrollbar's up arrow while the thumb is at the top.
        return {x: rect.left + viewport.clientLeft + viewport.clientWidth + gutter / 2, y: rect.top + 24}
    })()`)
    assert.ok(await evaluate(`document.elementFromPoint(${thumb.x},${thumb.y})===${box}`), "drag starts on the table's scrollbar")
    await send("Input.dispatchMouseEvent",{type:"mousePressed",...thumb,button:"left",buttons:1,clickCount:1})
    await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:thumb.x,y:thumb.y+60,button:"left",buttons:1})
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:thumb.x,y:thumb.y+60,button:"left",buttons:0,clickCount:1})
    await until(async ()=>(await state()).scroll>40)
    await assertState({editing:false},"dragging the native scrollbar thumb accepts the row")
    await evaluate(box+".scrollTop=0"); await frames()
    await click(cell(1,1)); await key("F2",113)
    // The header may continue beyond the visible columns after Auto width resolves their real types.
    const wheel = await evaluate(`(() => {
        const header = ${table}.tHead.getBoundingClientRect(), viewport = ${box}.getBoundingClientRect()
        return {x: (Math.max(0, header.left, viewport.left) + Math.min(innerWidth, header.right, viewport.right)) / 2,
                y: (Math.max(0, header.top, viewport.top) + Math.min(innerHeight, header.bottom, viewport.bottom)) / 2}
    })()`)
    await send("Input.dispatchMouseEvent", {type:"mouseWheel",...wheel,deltaY:410,deltaX:0})
    await until(async () => (await state()).scroll>250).catch(async error => {
        const hit = await evaluate(`(() => {const e=document.elementFromPoint(${wheel.x},${wheel.y});return [e?.tagName,e?.className,${box}.clientHeight,${box}.scrollHeight]})()`)
        throw new Error("Wheel over table header: " + JSON.stringify({hit, state: await state()}), {cause: error})
    })
    await assertState({editing:false}, "wheel accepts the row")
    const geometry = () => evaluate(`(() => {const t=${table},b=t.parentElement.getBoundingClientRect(),foot=t.tFoot.getBoundingClientRect();
        return {bottom:b.top+t.parentElement.clientTop+t.parentElement.clientHeight-foot.bottom, sticky:getComputedStyle(t.tFoot).position, widths:[...t.tHead.rows[0].cells].map((c,i)=>[c.offsetWidth,t.tFoot.rows[0].cells[i].offsetWidth]), color:getComputedStyle(t.tFoot).backgroundColor, align:getComputedStyle(t.tFoot.rows[0].cells[3].firstChild).textAlign}})()`)
    const first = await geometry()
    assert.ok(Math.abs(first.bottom)<=4, "sticky footer stays in viewport: "+JSON.stringify(first))
    assert.equal(first.sticky,"sticky"); assert.equal(first.align,"right")
    await evaluate("document.documentElement.toggleAttribute('data-typeser-inverted-theme')")
    await frames()
    assert.notEqual((await geometry()).color,first.color,"footer follows the application theme")
    await evaluate(box+".scrollLeft=0"); await frames()
    const handle = await point(table+".tHead.rows[0].cells[0].querySelector('[role=separator]')")
    assert.equal(await evaluate(`document.elementFromPoint(${handle.x},${handle.y})?.getAttribute('role')`),"separator",
        await evaluate(`document.elementFromPoint(${handle.x},${handle.y})?.outerHTML.slice(0,300)`))
    await send("Input.dispatchMouseEvent",{type:"mousePressed",...handle,button:"left",buttons:1,clickCount:1,modifiers:2})
    await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:handle.x+40,y:handle.y,button:"left",buttons:1,modifiers:2})
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:handle.x+40,y:handle.y,button:"left",clickCount:1,modifiers:2})
    await frames()
    assert.deepEqual(errors,[])
    const resized = await geometry()
    assert.notEqual(resized.widths[0][0],first.widths[0][0],"resize actually changed column width")
    assert.ok(resized.widths.every(([head,foot])=>head===foot),"footer uses the resized column widths")
    await evaluate(box+".scrollTop=0")
    await frames()
    await click(cell(0,1)); await key("F2",113)
    await evaluate(form+".parameters$.veto=true")
    await send("Input.dispatchMouseEvent",{type:"mouseWheel",...wheel,deltaY:1050,deltaX:0})
    await until(async ()=>(await state()).scroll>620)
    await assertState({editing:true,field:"Typed",input:true,row:"L1"}, "scrolling past vetoed row keeps its editor mounted")
    const events = await trace()
    assert.ok(await evaluate(`[...${table}.tBodies[0].rows].some(r=>Number(r.getAttribute('aria-rowindex'))>32)`),"far rows rendered while the current row is pinned")
    assert.deepEqual(events.slice(-2),["before end false false","before end false true"])
    await evaluate(form+".parameters$.veto=false")
    await evaluate(grid+".end_edit_row_$(true)")
    await click(form+".items$.Note$.elementRef$.current")
    await key("Enter",13)
    assert.ok(await evaluate("document.activeElement===gridForm.items$.Next$.elementRef$.current"),"form ControlNavigation advances normal input")
    await evaluate(grid+".footer$=false"); await frames()
    assert.equal(await evaluate("!!"+table+".tFoot"),false,"footer disabled removes its row")
    await evaluate(box+".scrollTop=0"); await frames()
    await evaluate("gridForm.items$.Date$.read_only$=false"); await frames()
    await click(cell(0,4))
    await key("F2",113)
    await assertState({editing:true,field:"Date"},"temporal editor uses the active row")
    await key("F2",113,8)
    await assertState({editing:false},"Shift+F2 accepts the row")
    await click(cell(0,3)); await key("End",35,2)
    await assertState({editing:true,field:"Quantity",row:"L60"},"Ctrl+End in a direct editor")
    await key("Home",36,2)
    await assertState({editing:true,field:"Quantity",row:"L1"},"Ctrl+Home returns to the first row")
    await key("Insert",45)
    await assertState({editing:true,field:"Quantity",size:60},"Insert belongs to the focused text editor")
    await key("Escape",27)
    await assertState({editing:false,row:"L1",size:60},"Escape leaves the existing row")

    // Route the same edit command through small-screen, coarse-pointer and nested-row policies.
    const modal = async label => {
        await evaluate("window.rowDialog=undefined; gridForm.items$.Grid$.edit_row_$()")
        assert.equal(await evaluate("window.rowDialog?.label"),"L1",label)
        assert.equal(await evaluate("window.rowDialog?.discard"),true,label+" supports cancellation")
        assert.ok(!await evaluate(grid+".editing_$()"),label+" leaves edit mode")
    }
    await viewport(390,844); await frames()
    await modal("narrow viewport")
    await viewport(1280,820)
    await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:3})
    await frames()
    assert.ok(await evaluate("matchMedia('(pointer: coarse)').matches"), "touch emulation is active")
    await modal("coarse pointer on a wide viewport")
    await send("Emulation.setTouchEmulationEnabled",{enabled:false})
    await send("Page.navigate",{url:url+"/?grid=nested"})
    await until(()=>evaluate("!!window.gridForm?.items$.Grid$?.current_data$"))
    await modal("row containing a nested collection on desktop")
    await send("Page.navigate",{url:url+"/?grid=checkbox"})
    await until(()=>evaluate("!!window.gridForm?.items$.Grid$?.current_data$"))
    const popup = "[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Selected row actions'))"
    await until(() => evaluate(popup))
    await evaluate(grid + ".current_row$ = undefined")
    await until(() => evaluate("!(" + popup + ")"))
    await click(cell(1,0))
    await until(() => evaluate(popup))
    const check = table+".tBodies[0].rows[0].querySelector('input[type=checkbox]')"
    await evaluate(form + ".layout_states_$.rect$ = {...gridForm.layout_states_$.rect$,width$:1150}")
    await frames()
    await evaluate(form+".parameters$.veto=true"); await click(check)
    assert.equal(await evaluate(form+".rows$.firstRow.checked$"),false,"veto protects checkbox value")
    await evaluate(form+".parameters$.veto=false"); await click(check)
    await assertState({editing:true,field:"Checked"},"checkbox joins the row session")
    const checkGeometry = await evaluate(`(() => {
        const box = el => el.getBoundingClientRect(), input = ${check}, cell = input.closest('td')
        const frame = box(cell.querySelector('[data-current-cell]')), rect = box(cell), mark = box(input)
        return {width: rect.width, frame: frame.width, offset: (mark.left + mark.right - rect.left - rect.right) / 2}
    })()`)
    assert.ok(checkGeometry.width > 45 && Math.abs(checkGeometry.offset) <= 1 && checkGeometry.width - checkGeometry.frame <= 2,
        "standalone checkbox and current-cell frame use the entire column: " + JSON.stringify(checkGeometry))
    assert.equal(await evaluate(form+".rows$.firstRow.checked$"),true)
    assert.deepEqual((await trace()).slice(-2),["changed Checked","table changed"])
    await key("Tab",9,8)
    await assertState({editing:true,field:"Quantity"},"Shift+Tab leaves the checkbox for the previous editor")
    await key("Escape",27)
    await send("Page.navigate",{url:url+"/?grid=default"})
    await until(()=>evaluate("!!window.gridForm?.items$.Grid$?.current_data$"))
    await evaluate("gridForm.Form$.enter_key_behavior$=gridForm.Form$.enter_key_behavior$.metadata_$.control_navigation$")
    await click(form+".items$.Note$.elementRef$.current")
    await key("Enter",13); await frames()
    assert.equal((await trace()).filter(v=>v==="default button").length,1,"form default button executes once")
    await click(cell(0,3)); await key("9",57)
    await click(form+".items$.Submit$.elementRef$.current")
    await assertState({editing:false},"one outside click commits the row and runs its command")
    assert.equal((await trace()).filter(v=>v==="default button").length,2)
    assert.equal(await evaluate(form+".rows$.firstRow.quantity$"),9)
    await evaluate(grid+".auto_insert_new_row$=true")
    await click(cell(0,0)); await key("Insert",45)
    await send("Input.insertText",{text:"Restocked"})
    await key("Enter",13); await key("Enter",13); await key("Enter",13)
    await assertState({editing:true,field:"Label",size:62},"continuous input opens the next draft")
    await click(form+".items$.Note$.elementRef$.current")
    await assertState({editing:false,size:61},"leaving an untouched automatic row removes only that draft")
    assert.ok((await trace()).includes("end true true"))
    await evaluate("gridForm.rows$.clear(); gridForm.items$.Grid$.auto_add_incomplete$=true")
    await frames()
    await evaluate(grid+".elementRef$.current.focus()")
    await assertState({editing:true,field:"Label",size:1},"focusing an empty required table starts a line")
    await key("Escape",27)
    await assertState({editing:false,size:0},"Escape from the only new line keeps the table empty until its next activation")
    await viewport(1280,820)
    await send("Page.navigate", {url: url + "/?grid=reuse"})
    await until(() => evaluate("!!window.gridForm?.items$.Grid$?.elementRef$.current?.tHead.querySelector('input[data-row-selection]')"))
    const centers = await evaluate(`[...${table}.querySelectorAll('input[data-row-selection]')].slice(0,4).map(el => {
        const r = el.getBoundingClientRect(), cell = el.closest('td,th').getBoundingClientRect()
        return Math.abs((r.left + r.right - cell.left - cell.right) / 2)
    })`)
    assert.ok(centers.length > 1 && centers.every(delta => delta <= 1), "reused selection column centers header and row checkboxes: " + centers)
    const clipped = `[...${table}.tBodies[0].rows].flatMap(r=>[...r.cells]).find(c=>c.textContent.includes("A long custom table cell"))`
    await evaluate("(" + clipped + ").scrollIntoView({block:'nearest',inline:'nearest'})")
    await frames()
    const tipPoint = await point(clipped)
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", ...tipPoint})
    await until(() => evaluate("(" + clipped + ").title === 'A long custom table cell that needs an overflow tooltip'"))
    assert.ok(await evaluate(`(() => {const text=(${clipped}).querySelector('span').parentElement;
        return getComputedStyle(text).textOverflow === 'ellipsis' && text.scrollWidth > text.clientWidth})()`))

    // T-07: custom md_memory_object.main_object_form$ routing, detached copy, fill-check, Copy (F9) + on_start_edit$, Cancel.
    await send("Page.navigate", {url: url + "/?grid=custom-row"})
    await until(() => evaluate("!!window.gridForm?.items$.Grid$?.current_data$"))
    await evaluate("window.customRowForm=undefined; window.rowDialog=undefined; void gridForm.items$.Grid$.edit_row_$()")
    await until(() => evaluate("!!window.customRowForm?.items$?.Label$?.elementRef$?.current"))
    const openInfo = await evaluate(`({
        formName: customRowForm.form_class_$.name,
        embedded: customRowForm.embedded_object_$,
        autoFillCheck: customRowForm.Form$.auto_fill_check$,
        detached: customRowForm.parameters$.main$ !== gridForm.custom_rows$.firstRow,
        label: customRowForm.parameters$.main$.label$,
        fallbackUsed: !!window.rowDialog,
        trace: gridForm.parameters$.trace.slice(-3),
    })`)
    assert.equal(openInfo.formName, "custom_row_line$editor", "openRowEditor$ must route md_memory_object to main_object_form$")
    assert.equal(openInfo.embedded, true)
    assert.equal(openInfo.autoFillCheck, true)
    assert.equal(openInfo.detached, true)
    assert.equal(openInfo.label, "L1")
    assert.equal(openInfo.fallbackUsed, false)
    assert.ok(openInfo.trace.includes("editor open L1|T1"), "on_row_editor_open$ must run for custom main_object_form$")
    // Validation failure blocks accept when auto_mark_incomplete$ field is empty, then valid accept updates row.
    await evaluate("customRowForm.parameters$.main$.label$ = ''")
    assert.equal(await evaluate("customRowForm.accept_$()"), false, "auto_fill_check$ blocks empty required field in custom row form")
    await evaluate("customRowForm.parameters$.main$.label$ = 'L1-edited'; customRowForm.modified$ = true")
    assert.equal(await evaluate("customRowForm.accept_$()"), true)
    await frames()
    assert.equal(await evaluate("gridForm.custom_rows$.firstRow.label$"), "L1-edited")
    assert.equal(await evaluate("gridForm.modified$"), true)
    // Copy (F9): new Row identity, on_start_edit$(clone$: true) clears typed$ BEFORE detached copy is opened, Cancel leaves source intact.
    const firstRowId = await evaluate("gridForm.custom_rows$.firstRow.id")
    await evaluate("window.customRowForm=undefined; void gridForm.items$.Grid$.add_row_$(undefined, true)")
    await until(() => evaluate("!!window.customRowForm?.items$?.Label$?.elementRef$?.current"))
    const copyInfo = await evaluate(`({
        size: [...gridForm.custom_rows$].length,
        currentId: gridForm.items$.Grid$.current_data$.id,
        copyLabel: customRowForm.parameters$.main$.label$,
        copyTyped: customRowForm.parameters$.main$.typed$,
        sourceTyped: gridForm.custom_rows$.firstRow.typed$,
    })`)
    assert.equal(copyInfo.size, 4)
    assert.notEqual(copyInfo.currentId, firstRowId, "Copy must create a fresh Row identity")
    assert.equal(copyInfo.copyLabel, "L1-edited", "Platform preserves copied fields not cleared by app")
    assert.equal(copyInfo.copyTyped, "", "Custom main_object_form$ must see fields cleared in on_start_edit$ (clone$: true)")
    assert.equal(copyInfo.sourceTyped, "T1", "Source row remains untouched during copy")
    await evaluate("customRowForm.request_close_$(undefined, {discard_changes$: true})")
    await frames()
    assert.equal(await evaluate("[...gridForm.custom_rows$].length"), 3, "Cancelling copied row removes draft")
    assert.equal(await evaluate("gridForm.custom_rows$.firstRow.typed$"), "T1", "Cancelling copied row leaves original unchanged")

    // T-02: static row$ table with command bar rendered BEFORE table gets Columns/Column order, and Reset settings preserves programmatic visible$=false.
    await send("Page.navigate", {url: url + "/?grid=static-settings"})
    await until(() => evaluate("!!window.gridForm?.items$.Grid$?.get_list_settings_auto_command_groups_$"))
    await frames()
    const staticGroups = await evaluate(`gridForm.items$.Grid$.get_list_settings_auto_command_groups_$().map(g => ({title: g.title$, options: g.options$.map(o => o.command$.title$)}))`)
    assert.deepEqual(staticGroups.map(g => g.title), ["Columns", "Column order"], "Static row$ table must expose Columns and Column order")
    assert.ok(staticGroups[0].options.includes("Typed") && staticGroups[0].options.includes("Skipped"), "All static columns must appear in Columns group: " + JSON.stringify(staticGroups))
    await until(() => evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'All actions' && b.offsetWidth > 0)`))
    // Open All actions menu on the command bar rendered BEFORE <Grid$> and verify Columns/Column order are present.
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'All actions' && b.offsetWidth > 0).click()`)
    await frames()
    assert.ok(await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(m => m.textContent.includes('Columns'))`),
        "Command bar rendered before <Grid$> must sync and show Columns submenu")
    assert.ok(await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(m => m.textContent.includes('Column order'))`),
        "Command bar rendered before <Grid$> must sync and show Column order submenu")
    assert.ok(await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(m => m.textContent.trim() === 'Sort ascending')`),
        "Flat table All actions must include Sort ascending")
    assert.ok(await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(m => m.textContent.trim() === 'Sort descending')`),
        "Flat table All actions must include Sort descending")
    assert.ok(!await evaluate(`[...document.querySelectorAll('[role=menuitem]')].some(m => m.textContent.includes('recursively'))`),
        "Flat table All actions must not show recursive tree sort commands")
    await key("Escape", 27)
    // User hides Typed via Columns group, moves Quantity left, while app programmatically sets Skip$.visible$ = false.
    await evaluate(`(async () => {
        const groups = gridForm.items$.Grid$.get_list_settings_auto_command_groups_$()
        await groups[0].options$.find(o => o.command$.title$ === 'Typed').command$.action$()
        await groups[1].options$.find(o => o.command$.title$ === 'Move Quantity left').command$.action$()
    })()`)
    await frames()
    assert.equal(await evaluate("gridForm.items$.Typed$.visible$"), false, "User-hidden column becomes invisible")
    await evaluate("gridForm.items$.Skip$.visible$ = false")
    await frames()
    assert.equal(await evaluate("gridForm.items$.Skip$.visible$"), false)
    // Now click Reset settings -> user-hidden Typed returns, column order resets, programmatic Skip$.visible$ === false is PRESERVED!
    await evaluate(`(async () => {
        const cmds = gridForm.items$.Grid$.get_list_settings_auto_commands_$()
        await cmds.reset_settings$.action$()
    })()`)
    await frames()
    assert.notEqual(await evaluate("gridForm.items$.Typed$.visible$"), false, "Reset settings must restore user-hidden column")
    assert.equal(await evaluate("gridForm.items$.Skip$.visible$"), false, "Reset settings must preserve programmatic visible$ = false")
    assert.deepEqual(await evaluate(`[...${table}.tHead.rows[0].cells].map(c => c.innerText.trim()).filter(Boolean)`), ["Label", "Typed", "Quantity", "Date"],
        "Visible headers after Reset settings must restore Typed/order while keeping programmatic Skip hidden")

    // In-memory hierarchical tree: sorting ONLY in All actions + mouse drag-and-drop & All actions column reordering.
    await send("Page.navigate", {url: url + "/?grid=tree-sort"})
    const treeItem = "treeSortForm.items$.TreeView$"
    const treeTable = treeItem + ".elementRef$.current"
    const displayItem = "treeSortForm.items$.DisplayTree$"
    const displayTable = displayItem + ".elementRef$.current"
    await until(async () => {
        if (errors.length) throw Error("Browser errors on tree-sort: " + errors.join("\n"))
        return evaluate(`!!window.treeSortForm?.items$.TreeView$?.elementRef$?.current?.tHead && !!window.treeSortForm?.items$.DisplayTree$?.elementRef$?.current?.tHead`)
    })
    await frames()
    assert.equal(await evaluate(`${treeTable}.tHead.querySelectorAll('button').length`), 0, "In-memory tree must not render sort buttons in column headers")
    assert.equal(await evaluate(`${displayTable}.tHead.querySelectorAll('button').length`), 0, "Read-only in-memory tree must not render sort buttons in column headers")
    assert.ok(!await evaluate(`[...document.querySelectorAll('button')].some(b => b.offsetWidth > 0 && /Sort (ascending|descending)/.test(b.textContent.trim()))`),
        "Sort ascending/descending must not appear outside All actions")
    const treeHeaders = () => evaluate(`[...${treeTable}.tHead.rows[0].cells].map(c => c.innerText.trim()).filter(Boolean)`)
    const treeSnapshot = () => evaluate(`treeSortForm.tree$.toArray().map(r => [r.label$, r.quantity$, r.checked$, r.children.toArray().map(c => c.label$)])`)
    const allActions = index => `treeSortForm.items$.${index === 0 ? "TreeBar$" : "DisplayBar$"}.interaction_$.get_all_actions_$()?.element$`
    const openAllActions = async index => {
        await until(() => evaluate(`!!(${allActions(index)})`))
        await evaluate(`(${allActions(index)}).click()`)
        await frames()
    }
    const menuItem = title => `[...document.querySelectorAll('[role=menuitem]')].find(m => m.offsetWidth > 0 && m.textContent.trim() === ${JSON.stringify(title)})`

    // Clicking column header sets context column without sorting rows.
    assert.deepEqual(await treeHeaders(), ["Done", "Title", "Priority", "Custom"])
    await click(`${treeTable}.tHead.rows[0].cells[1]`)
    assert.deepEqual(await treeSnapshot(), [
        ["Bravo", 20, true, ["Bravo-Z", "Bravo-A"]],
        ["alpha", 5, false, ["alpha-2", "alpha-1"]],
        ["Charlie", 10, true, []],
    ], "Clicking a column header must not sort an in-memory tree")

    // Select a cell in Title column on top-level row -> non-recursive Sort ascending / descending sorts only root level.
    const activeIdBeforeSort = await evaluate(`treeSortForm.tree$.firstRow.id`)
    await click(`${treeTable}.tBodies[0].rows[0].cells[1]`)
    assert.equal(await evaluate(`${treeItem}.current_data$.id`), activeIdBeforeSort)
    await openAllActions(0)
    assert.equal(await evaluate(`(${menuItem("Sort ascending")})?.title`), "Sort ascending by Title")
    assert.equal(await evaluate(`(${menuItem("Sort descending")})?.title`), "Sort descending by Title")
    assert.equal(await evaluate(`(${menuItem("Sort ascending (recursively)")})?.title`), "Sort ascending (recursively) by Title")
    assert.equal(await evaluate(`(${menuItem("Sort descending (recursively)")})?.title`), "Sort descending (recursively) by Title")
    assert.equal(await evaluate(`(${menuItem("Sort ascending")})?.disabled`), false)
    await evaluate(`(${menuItem("Sort ascending")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["alpha", 5, false, ["alpha-2", "alpha-1"]],
        ["Bravo", 20, true, ["Bravo-Z", "Bravo-A"]],
        ["Charlie", 10, true, []],
    ], "Non-recursive Sort ascending sorts only root level and leaves children intact")
    assert.equal(await evaluate(`${treeItem}.current_data$.id`), activeIdBeforeSort, "Sorting preserves current row identity")
    assert.equal(await evaluate(`treeSortForm.modified$`), true, "Sorting a stored-data tree marks the form modified")

    // Non-recursive Sort descending at root level.
    await openAllActions(0)
    await evaluate(`(${menuItem("Sort descending")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["Charlie", 10, true, []],
        ["Bravo", 20, true, ["Bravo-Z", "Bravo-A"]],
        ["alpha", 5, false, ["alpha-2", "alpha-1"]],
    ], "Non-recursive Sort descending reverses only root level")

    // Non-recursive Sort ascending / descending on a nested child row sorts only that parent's children.
    await click(`${treeTable}.tBodies[0].rows[2].cells[1]`) // Bravo-Z (child of Bravo)
    await openAllActions(0)
    await evaluate(`(${menuItem("Sort ascending")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["Charlie", 10, true, []],
        ["Bravo", 20, true, ["Bravo-A", "Bravo-Z"]],
        ["alpha", 5, false, ["alpha-2", "alpha-1"]],
    ], "Non-recursive Sort ascending on a child row sorts only its sibling level")
    await openAllActions(0)
    await evaluate(`(${menuItem("Sort descending")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["Charlie", 10, true, []],
        ["Bravo", 20, true, ["Bravo-Z", "Bravo-A"]],
        ["alpha", 5, false, ["alpha-2", "alpha-1"]],
    ], "Non-recursive Sort descending on a child row reverses only its sibling level")

    // Recursive Sort ascending and Sort descending sort both top-level and all nested levels.
    await openAllActions(0)
    await evaluate(`(${menuItem("Sort ascending (recursively)")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["alpha", 5, false, ["alpha-1", "alpha-2"]],
        ["Bravo", 20, true, ["Bravo-A", "Bravo-Z"]],
        ["Charlie", 10, true, []],
    ], "Recursive Sort ascending sorts case-insensitively at every tree level")

    await openAllActions(0)
    await evaluate(`(${menuItem("Sort descending (recursively)")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["Charlie", 10, true, []],
        ["Bravo", 20, true, ["Bravo-Z", "Bravo-A"]],
        ["alpha", 5, false, ["alpha-2", "alpha-1"]],
    ], "Recursive Sort descending reverses both top-level and nested children")

    // Sort numerically by Priority column (recursively).
    await click(`${treeTable}.tBodies[0].rows[0].cells[2]`)
    await openAllActions(0)
    assert.equal(await evaluate(`(${menuItem("Sort ascending (recursively)")})?.title`), "Sort ascending (recursively) by Priority")
    await evaluate(`(${menuItem("Sort ascending (recursively)")}).click()`)
    await frames()
    assert.deepEqual(await treeSnapshot(), [
        ["alpha", 5, false, ["alpha-1", "alpha-2"]],
        ["Charlie", 10, true, []],
        ["Bravo", 20, true, ["Bravo-A", "Bravo-Z"]],
    ], "Priority sorts numerically (5 < 10 < 20) and recursively")

    // Sort by boolean Done checkbox column (select column via header click so checkbox value is not toggled).
    await click(`${treeTable}.tHead.rows[0].cells[0]`)
    await openAllActions(0)
    assert.equal(await evaluate(`(${menuItem("Sort descending (recursively)")})?.title`), "Sort descending (recursively) by Done")
    await evaluate(`(${menuItem("Sort descending (recursively)")}).click()`)
    await frames()
    assert.equal(await evaluate(`treeSortForm.tree$.firstRow.checked$`), true, "Boolean descending places true before false")
    assert.equal(await evaluate(`treeSortForm.tree$.lastRow.checked$`), false, "Boolean descending places false last")
    assert.equal(await evaluate(`treeSortForm.tree$.lastRow.children.firstRow.checked$`), true, "Boolean descending sorts nested checkboxes too")
    await openAllActions(0)
    assert.equal(await evaluate(`(${menuItem("Sort ascending (recursively)")})?.title`), "Sort ascending (recursively) by Done")
    await evaluate(`(${menuItem("Sort ascending (recursively)")}).click()`)
    await frames()
    assert.equal(await evaluate(`treeSortForm.tree$.firstRow.checked$`), false, "Boolean ascending places false before true")
    assert.equal(await evaluate(`treeSortForm.tree$.lastRow.children.firstRow.checked$`), false, "Boolean ascending sorts nested checkboxes too")

    // Unbound custom_table_cell$ column disables all four sort commands.
    await click(`${treeTable}.tBodies[0].rows[0].cells[3]`)
    await openAllActions(0)
    assert.equal(await evaluate(`(${menuItem("Sort ascending")})?.disabled`), true, "Unbound custom column disables Sort ascending")
    assert.equal(await evaluate(`(${menuItem("Sort descending")})?.disabled`), true, "Unbound custom column disables Sort descending")
    assert.equal(await evaluate(`(${menuItem("Sort ascending (recursively)")})?.disabled`), true, "Unbound custom column disables recursive Sort ascending")
    assert.equal(await evaluate(`(${menuItem("Sort descending (recursively)")})?.disabled`), true, "Unbound custom column disables recursive Sort descending")
    await key("Escape", 27)

    // Non-stored read_only$ tree can still be sorted via All actions without marking form modified.
    await evaluate(`treeSortForm.modified$ = false`)
    await click(`${displayTable}.tBodies[0].rows[0].cells[0]`)
    await openAllActions(1)
    assert.equal(await evaluate(`(${menuItem("Sort ascending")})?.disabled`), false, "Non-stored read_only$ tree permits sorting")
    await evaluate(`(${menuItem("Sort ascending")}).click()`)
    await frames()
    assert.deepEqual(await evaluate(`treeSortForm.display_tree$.toArray().map(r => r.label$)`), ["Alpha", "Zeta"])
    assert.equal(await evaluate(`treeSortForm.modified$`), false, "Sorting a non-stored display tree does not mark form modified")

    // change_row_order$ = false and stored-data read_only$ = true remove sort commands.
    await click(`${treeTable}.tBodies[0].rows[0].cells[1]`)
    await evaluate(`${treeItem}.change_row_order$ = false`)
    await frames()
    assert.equal(await evaluate(`!!${treeItem}.get_auto_commands_$().sort_ascending$`), false, "change_row_order$=false removes sort_ascending$")
    await evaluate(`${treeItem}.change_row_order$ = null; ${treeItem}.read_only$ = true`)
    await frames()
    assert.equal(await evaluate(`!!${treeItem}.get_auto_commands_$().sort_ascending$`), false, "Stored-data read_only$=true removes sort_ascending$")
    await evaluate(`${treeItem}.read_only$ = false`)
    await frames()

    // Mouse drag-and-drop column reordering (including titled checkbox column Done!) + All actions Column order + Reset settings.
    assert.deepEqual(await evaluate(`[...${treeTable}.tHead.rows[0].cells].slice(0, 4).map(th => th.draggable)`), [true, true, true, true],
        "All ordinary columns including titled checkbox column must be draggable")
    await evaluate(`(() => {
        const cells = [...${treeTable}.tHead.rows[0].cells]
        const source = cells[0], target = cells[2]
        const rect = target.getBoundingClientRect()
        const dt = new DataTransfer()
        source.dispatchEvent(new DragEvent("dragstart", {bubbles: true, cancelable: true, dataTransfer: dt}))
        target.dispatchEvent(new DragEvent("dragover", {bubbles: true, cancelable: true, clientX: rect.left + rect.width * 0.8, dataTransfer: dt}))
        target.dispatchEvent(new DragEvent("drop", {bubbles: true, cancelable: true, clientX: rect.left + rect.width * 0.8, dataTransfer: dt}))
        source.dispatchEvent(new DragEvent("dragend", {bubbles: true, dataTransfer: dt}))
    })()`)
    await frames()
    assert.deepEqual(await treeHeaders(), ["Title", "Priority", "Done", "Custom"], "Mouse drag-and-drop reorders checkbox column after Priority")
    assert.equal(await evaluate(`${treeTable}.tBodies[0].rows[0].cells[0].innerText.trim()`), "alpha", "Body cells follow mouse-reordered headers")

    await openAllActions(0)
    assert.ok(await evaluate(`!!(${menuItem("Column order")})`), "In-memory tree All actions contains Column order")
    await evaluate(`(${menuItem("Column order")}).click()`)
    await frames()
    await evaluate(`(${menuItem("Move Title right")}).click()`)
    await frames()
    assert.deepEqual(await treeHeaders(), ["Priority", "Title", "Done", "Custom"], "Column order submenu moves Title right")

    await openAllActions(0)
    await evaluate(`(${menuItem("Reset settings")}).click()`)
    await frames()
    assert.deepEqual(await treeHeaders(), ["Done", "Title", "Priority", "Custom"], "Reset settings restores initial in-memory tree column order")

    assert.deepEqual(errors,[])
    console.log("PASS table editing, custom md_memory_object main_object_form$, static table settings/reset, in-memory tree sorting and column reordering, selection checkbox alignment, custom JSX clipping and overflow tooltip in Chromium")
}
