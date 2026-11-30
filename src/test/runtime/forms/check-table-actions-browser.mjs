import assert from "node:assert/strict"

/** Read-only demo acceptance. Each run starts in an empty browser profile. */
export async function checkDemoTablesBrowser({send, evaluate, frames, key, until, viewport, errors}, origin) {
    const table = "document.querySelector('table:has(thead input[data-row-selection])')"
    const first = table + ".tBodies[0].querySelector('tr:has(input[data-row-selection])')"
    const visibleMenu = "[...document.querySelectorAll('[role=menuitem],[role=menuitemcheckbox]')].filter(el=>el.getClientRects().length)"
    const chips = "document.querySelector('[aria-label=\"Quick filters\"]')"
    const bar = "document.querySelector('[aria-label=\"Selected rows\"]')"
    async function navigate(path, ready) {
        await send("Page.navigate", {url: origin + "/" + path})
        await until(async () => {
            if (errors.length) throw Error(errors.join("\n"))
            return evaluate("location.pathname===" + JSON.stringify("/"+path.split("?")[0]) + " && !!(" + ready + ")")
        }).catch(async error => {throw Error(path + " " + error.message + " " + await evaluate("document.body.innerText.slice(-650)"))})
        await frames()
    }
    async function click(target, button = "left", count = 1) {
        await evaluate("(" + target + ").scrollIntoView({block:'nearest',inline:'nearest'})")
        await frames()
        const point = await evaluate("(() => {const r=("+target+").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
        await send("Input.dispatchMouseEvent", {type: "mouseMoved", ...point})
        for (let n = 1; n <= count; n++)
            for (const type of ["mousePressed", "mouseReleased"])
                await send("Input.dispatchMouseEvent", {type, ...point, button, clickCount: n})
        await frames()
    }
    // Capture the application payload without accessing the host clipboard.
    await send("Page.enable")
    await send("Page.addScriptToEvaluateOnNewDocument", {source:
        "Object.defineProperty(navigator.clipboard, 'writeText', {value: async text => {window.copiedTableLinks = text}})"})
    await viewport(1360, 840)
    const nav = "[...document.getElementsByTagName('table')].find(t=>t.getAttribute('aria-label')==='Application navigation')"
    const toggle = "[...document.getElementsByTagName('button')].find(b=>b.getAttribute('aria-label')==='Toggle navigation')"
    const group = "[..." + nav + ".tBodies[0].rows].find(r=>r.hasAttribute('aria-expanded'))"
    const rowButtons = "[..." + nav + ".getElementsByTagName('button')].filter(b=>b.getAttribute('aria-label')==='Row actions').length"
    async function openNavigation() {
        if (await evaluate(toggle + ".getAttribute('aria-expanded')==='false'")) await click(toggle)
        await until(() => evaluate("!!(" + nav + "?.offsetWidth && " + group + ")"))
    }
    await navigate("home?token=1", toggle)
    await openNavigation()
    assert.equal(await evaluate(nav + ".getAttribute('aria-readonly')"), "true")
    await click(group + ".cells[0]")
    const expanded = () => evaluate(group + ".getAttribute('aria-expanded')")
    const initiallyExpanded = await expanded()
    await click(group + ".cells[0]")
    assert.notEqual(await expanded(), initiallyExpanded, "clicking the active navigation group toggles it")
    assert.equal(await evaluate(rowButtons), 0)
    await click(group + ".cells[0]", "right")
    assert.equal(await evaluate(visibleMenu + ".length"), 0)
    await evaluate(nav + ".focus()")
    await key("F10", 121, 8)
    assert.equal(await evaluate(visibleMenu + ".length"), 0)
    const navRows = () => evaluate(nav + ".getAttribute('aria-rowcount') + ' ' + " + nav + ".tBodies[0].innerText")
    const before = await navRows()
    for (const [name, code] of [["F2", 113], ["F9", 120], ["Insert", 45], ["Delete", 46]]) {
        await key(name, code)
        assert.equal(await navRows(), before, name + " preserves navigation rows")
        assert.ok(await evaluate("document.activeElement === " + nav), name + " keeps focus in navigation")
    }
    await viewport(390, 800)
    await send("Emulation.setTouchEmulationEnabled", {enabled:true})
    await openNavigation()
    assert.equal(await evaluate(rowButtons), 0, "touch navigation has no row overflow button")
    const search = "[...document.getElementsByTagName('input')].find(i=>i.placeholder==='Search navigation' && i.offsetWidth)"
    await click(search)
    await send("Input.insertText", {text:"Goods receipts"})
    const receipts = "[..." + nav + ".getElementsByTagName('a')].find(a=>a.pathname==='/goods-receipts')"
    await until(() => evaluate("!!(" + receipts + "?.offsetWidth)"))
    await click(receipts)
    await until(() => evaluate("location.pathname==='/goods-receipts' && " + toggle + ".getAttribute('aria-expanded')==='false'"))
    console.log("PASS read-only navigation, group toggle, row menu, shortcuts and mobile search-to-form")
    await send("Emulation.setTouchEmulationEnabled", {enabled:false})
    await viewport(1360, 840)
    await checkWarehouseListFields({navigate, click, evaluate, until, table, first, visibleMenu})
    const multiTable = table
    for (const [path, column, expectedBulk] of [["goods-receipts","Warehouse","Post"],["warehouse-transfers","To warehouse","Post"],["item-kinds","Item kind",null],["items","Item name","Mark for deletion"]]) {
        const table = expectedBulk ? multiTable : "[...document.querySelectorAll('table')].find(t=>t.tHead?.innerText.includes('Item kind'))"
        const rowSelector = expectedBulk ? "tr:has(input[data-row-selection])" : "tr[aria-rowindex]"
        const first = table + ".tBodies[0].querySelector("+JSON.stringify(rowSelector)+")"
        await navigate(path + "?token=1", table + " && " + first)
        if (path === "items") {
            await click("[...document.querySelectorAll('button')].find(b=>b.offsetWidth && b.innerText.trim()==='Group by')")
            await click(visibleMenu + ".find(e=>e.innerText.trim()==='Flat list')")
            await until(()=>evaluate("!!("+first+") && ("+table+").getAttribute('role')==='grid'"))
        }
        const topButtons = await evaluate("[...document.querySelectorAll('button')].filter(b=>b.offsetWidth && !b.closest('tbody')).map(b=>b.innerText.trim())")
        assert.ok(!topButtons.some(title=>["Edit","Delete permanently","Mark for deletion","Post"].includes(title)), path+" top toolbar contains only list actions")
        const index = await evaluate("[..." + table + ".tHead.rows[0].cells].findIndex(th=>th.innerText.split('\\n')[0]===" + JSON.stringify(column) + ")")
        assert.ok(index >= 0, path+" has "+column)
        const cell = first + ".cells[" + index + "]"
        const value = await evaluate(cell + ".innerText.trim()")
        const label = column + " = " + value
        await click(cell, "right")
        let entries = await evaluate(visibleMenu + ".map(el=>el.getAttribute('aria-label')??el.innerText)")
        assert.ok(entries.includes("Filter: "+label), path+" right-click on " + column + " " + JSON.stringify(entries))
        await click(visibleMenu + ".find(el=>el.innerText.startsWith('Filter: '))")
        await until(() => evaluate("!!" + chips + " && " + chips + ".innerText.includes("+JSON.stringify(label)+")"))
        await until(() => evaluate("!!(" + table + " && " + first + ")"))
        const values = "[..." + table + ".tBodies[0].rows].filter(r=>r.matches("+JSON.stringify(rowSelector)+")).map(r=>r.cells["+index+"].innerText.trim())"
        await until(() => evaluate("!!("+first+") && ("+values+").every(v=>v==="+JSON.stringify(value)+")"))
        if (path === "goods-receipts") {
            const markCell = first + ".cells[4]"
            await click(markCell, "right")
            await click(visibleMenu + ".find(el=>el.innerText==='Filter: Marked for deletion = No')")
            await until(() => evaluate(chips + "?.querySelectorAll('button').length===2"))
            await until(() => evaluate("!!(" + table + " && " + first + ")"))
            await click(markCell, "right")
            await click(visibleMenu + ".find(el=>el.innerText==='Clear filter')")
            await until(() => evaluate(chips + "?.querySelectorAll('button').length===1 && "+chips+".innerText.includes('North warehouse')"))
            await until(() => evaluate("!!(" + table + " && " + first + ")"))
        }
        await click(cell, "right")
        entries = await evaluate(visibleMenu + ".map(el=>el.getAttribute('aria-label')??el.innerText)")
        assert.ok(entries.includes("Clear filter"), path+" offers to clear its active field")
        await send("Input.dispatchKeyEvent", {type:"keyDown",key:"Escape",windowsVirtualKeyCode:27})
        await send("Input.dispatchKeyEvent", {type:"keyUp",key:"Escape",windowsVirtualKeyCode:27})
        await frames()
        await click(chips + ".querySelector('button')")
        await until(() => evaluate("!" + chips + " && !!(" + table + " && " + first + ")"))
        if (path === "items") {
            const deadline = await evaluate("[..." + table + ".tHead.rows[0].cells].findIndex(th=>th.innerText.startsWith('Item kind'))")
            const blank = "[..." + table + ".tBodies[0].rows].find(r=>r.matches("+JSON.stringify(rowSelector)+") && !r.cells["+deadline+"].innerText.trim()).cells["+deadline+"]"
            await click(blank, "right")
            await click(visibleMenu + ".find(el=>el.innerText==='Filter: Item kind is empty')")
            await until(() => evaluate("!!(" + chips + " && " + first + ")"))
            assert.ok(await evaluate("[..." + table + ".tBodies[0].rows].filter(r=>r.matches("+JSON.stringify(rowSelector)+")).every(r=>!r.cells["+deadline+"].innerText.trim())"))
            await click(chips + ".querySelector('button')")
            await until(() => evaluate("!" + chips + " && !!(" + table + " && " + first + ")"))
        }
        if (!expectedBulk) {
            assert.equal(await evaluate("!!("+table+").querySelector('input[data-row-selection]')"),false,"a view-only list has no link-only selection")
            continue
        }
        await click(table + ".tHead.querySelector('input')")
        await until(() => evaluate("!!" + bar))
        const bulk = await evaluate(bar + ".innerText")
        assert.ok(bulk.includes(expectedBulk), path+" bulk commands "+bulk)
        if (path === "items") {
            const copy = "[...document.querySelectorAll('button')].find(b=>b.offsetWidth && (b.ariaLabel==='Copy links' || b.innerText.trim()==='Copy links'))"
            if (!await evaluate("!!("+copy+")")) await click(bar+".querySelector('[aria-label=\"More selected row actions\"]')")
            await click(copy)
            const links = (await until(() => evaluate("window.copiedTableLinks"))).split("\n").map(text => new URL(text))
            assert.ok(links.length && links.every(link => link.pathname==="/items" && link.searchParams.has("open") &&
                link.searchParams.has("row") && !link.searchParams.has("token") && !link.searchParams.has("by_user")))
        }
        await click(bar + ".querySelector('button')")
        console.log("PASS "+path+" — "+label+", filter/reset and bulk selection")
    }
    await viewport(390, 800)
    await send("Emulation.setTouchEmulationEnabled",{enabled:true})
    await navigate("goods-receipts?token=1", table+" && "+first)
    await click(first + ".querySelector('[aria-label=\"Row actions\"]')")
    const touch = await evaluate(visibleMenu + ".map(el=>el.getAttribute('aria-label')??el.innerText)")
    assert.ok(touch.includes("Edit") && touch.some(title=>title.startsWith("Filter: ")), "phone menu includes quick actions and a filter")
    console.log("PASS phone row menu")
    await send("Emulation.setTouchEmulationEnabled", {enabled: false})
    await viewport(1360, 840)
    await navigate("goods-receipts?token=1&new", "[...document.querySelectorAll('section')].some(form => form.querySelector(':scope > header strong')?.innerText.includes('(Creation)') && [...form.querySelectorAll('th')].some(header => header.innerText.trim() === 'Quantity'))")
    assert.ok(!await evaluate("document.body.innerText.includes('Render error')"))
    await checkWarehouseLineChoice({click, evaluate, key, until})
    assert.deepEqual(errors, [])
}

async function checkWarehouseListFields({navigate, click, evaluate, until, table, first, visibleMenu}) {
    const buttons = "[...document.getElementsByTagName('button')].filter(b=>b.offsetWidth)"
    const choices = buttons + ".filter(b=>b.getAttribute('role')==='menuitemcheckbox')"
    const choice = title => choices + ".find(b=>b.innerText.trim()===" + JSON.stringify(title) + ")"
    const headers = "[..." + table + ".tHead.rows[0].cells]"
    const groupRows = "[...document.getElementsByTagName('tr')].filter(r=>r.hasAttribute('data-group-row'))"
    async function openGroups() {
        await click(buttons + ".filter(b=>b.innerText.trim()==='All actions').at(-1)")
        const groupMenu = visibleMenu + ".find(b=>b.innerText.trim()==='Group by')"
        await until(() => evaluate("!!(" + groupMenu + ")"))
        await click(groupMenu)
        await until(() => evaluate("!!(" + choice("Flat list") + ")"))
    }
    async function checkNumberSort(header, requireDistinct = false) {
        const column = headers + ".find(h=>h.innerText.trim().split('\\n')[0]===" + JSON.stringify(header) + ")"
        const button = column + ".getElementsByTagName('button')[0]"
        const index = await evaluate(column + ".cellIndex")
        const numbers = "[..." + table + ".tBodies[0].rows].filter(r=>r.cells.length>1).map(r=>r.cells[" + index + "].innerText.trim())"
        let ascending
        for (const direction of ["asc", "desc"]) {
            await click(button)
            await until(() => evaluate("(" + button + ").dataset.sortDirection===" + JSON.stringify(direction)))
            const sorted = await until(async () => {
                const values = await evaluate(numbers)
                if (!values.length || requireDistinct && new Set(values).size < 2) return false
                return values.every((value, i) => !i || (direction === "asc" ? values[i - 1] <= value : values[i - 1] >= value)) && values
            })
            if (direction === "asc") ascending = sorted
            else if (requireDistinct) assert.notDeepEqual(sorted, ascending, "descending order changes the returned document rows")
        }
        await click(button)
    }
    for (const path of ["goods-receipts", "goods-expenses", "warehouse-transfers", "warehouse-audits"]) {
        await navigate(path + "?token=1", table + " && " + first)
        const initialCount = await evaluate("[..." + table + ".tBodies[0].rows].filter(r=>r.cells.length>1).length")
        const warehouses = path === "warehouse-transfers" ? ["From warehouse", "To warehouse"] : ["Warehouse"]
        const sortable = await evaluate(headers + ".filter(h=>h.getElementsByTagName('button').length).map(h=>h.innerText.trim().split('\\n')[0])")
        assert.deepEqual(sortable, ["Number", "Date", ...warehouses], path + " sortable headers")
        await checkNumberSort("Number")
        await openGroups()
        const options = await evaluate(choices + ".map(b=>b.innerText.trim())")
        assert.deepEqual(options.sort(), ["Flat list", "Posted", ...warehouses].sort(), path + " grouping menu")
        for (const field of ["Posted", ...warehouses]) {
            await click(choice(field))
            await until(() => evaluate(groupRows + ".some(r=>r.innerText.trim())"))
            await openGroups()
            assert.equal(await evaluate(choice(field) + ".getAttribute('aria-checked')"), "true", path + " grouped by " + field)
        }
        await click(choice("Flat list"))
        await until(() => evaluate("!" + groupRows + ".length && !!(" + table + " && " + first + ")"))
        console.log("PASS " + path + " grouping choices, grouped rows and both number orders (" + initialCount + " visible)")
    }
    await navigate("warehouse-documents?token=1", table + " && " + first)
    await checkNumberSort("Document number", true)
    console.log("PASS the combined warehouse document list changes actual row order in both directions")
}

async function checkWarehouseLineChoice({click, evaluate, key, until}) {
    const receipt = "[...document.querySelectorAll('section')].find(s=>s.querySelector(':scope > header strong')?.innerText.includes('(Creation)'))"
    const lines = `(${receipt}).querySelector('table')`
    const editor = `(${lines}).querySelector('[data-editing-cell]')`
    const drop = `(${editor})?.querySelector('[data-field-drop-list-button]')`
    const picker = "[...document.querySelectorAll('section')].find(s=>s.querySelector(':scope > header strong')?.innerText.includes('Items (SKUs)'))"
    const button = (scope, title) => `[...(${scope}).querySelectorAll('button')].find(b=>b.offsetWidth && b.innerText.trim()===${JSON.stringify(title)})`
    const cell = (scope, title) => `[...(${scope}).querySelectorAll('tbody td')].find(c=>c.innerText.trim()===${JSON.stringify(title)})`
    const present = target => until(() => evaluate(`!!(${target})`))
    const closed = target => until(() => evaluate(`!(${target})`))
    const openPicker = async (keyboard = false) => {
        await present(drop)
        assert.equal(await evaluate(`!!(${editor}).querySelector('button[aria-keyshortcuts=F4]')`), false, "Auto keeps the full chooser in the SKU dropdown")
        if (keyboard) await key("F4", 115)
        else {
            await click(drop)
            const all = button("document", "Show all…")
            await present(all)
            await click(all)
        }
        await present(picker)
        await present(cell(picker, "Pantry"))
        if (!await evaluate(`!!(${cell(picker, "Black tea")})`)) {
            await click(`(${cell(picker, "Pantry")}).closest('tr').querySelector('[data-hierarchy="0"]')`)
            await present(cell(picker, "Black tea"))
        }
    }
    // The unit in the next column is read through the row's reference, even while the SKU editor has focus.
    const readLines = () => evaluate(`(() => {
        const table = ${lines}, columns = [...table.tHead.rows[0].cells].map(c=>c.innerText.trim())
        return [...table.tBodies[0].rows].filter(r=>r.hasAttribute('aria-rowindex')).map(row =>
            ["SKU", "Unit of measure"].map(title => {
                const cell = row.cells[columns.indexOf(title)]
                return cell.querySelector('input')?.value ?? cell.innerText.trim()
            }))
    })()`)
    const expectLines = async expected => {
        try { await until(async () => JSON.stringify(await readLines()) === JSON.stringify(expected)) }
        catch { assert.deepEqual(await readLines(), expected, "The warehouse document must show each chosen SKU and its unit in the originating line") }
    }
    const tea = ["Black tea", "Box"], oats = ["Rolled oats", "Kilogram"]
    const add = button(receipt, "Add row")
    await present(add)
    await click(add)
    await openPicker()
    await click(cell(picker, "Black tea"))
    await click(button(picker, "Select"))
    await closed(picker)
    await expectLines([tea])

    await click(add)
    await openPicker()
    await click(cell(picker, "Rolled oats"), "left", 2)
    await closed(picker)
    await expectLines([tea, oats])

    await click(cell(lines, "Black tea"))
    await openPicker(true)
    await click(cell(picker, "Rolled oats"))
    await key("Escape", 27)
    await closed(picker)
    await expectLines([tea, oats])
    await openPicker(true)
    await click(cell(picker, "Rolled oats"))
    await key("Enter", 13)
    await closed(picker)
    await expectLines([oats, oats])

    // Leaving for the document header ends inline editing and renders both stored references.
    const warehouse = `[...(${receipt}).querySelectorAll('label')].find(l=>l.firstElementChild?.textContent.trim()==='Warehouse').querySelector('input')`
    await click(warehouse)
    await closed(editor)
    await expectLines([oats, oats])
    console.log("PASS receipt line SKU and unit on Select, double-click, Enter and cancel")
}

export async function checkTableActionsBrowser({send, url, evaluate, key, frames, until, viewport, errors}) {
    const grid = "window.gridForm.items$.Grid$"
    const table = grid + ".elementRef$.current"
    const row = i => table + ".tBodies[0].rows[" + i + "]"
    const checkbox = i => row(i) + ".querySelector('input[data-row-selection]')"
    const header = table + ".tHead.querySelector('input[data-row-selection]')"
    const more = i => row(i) + ".querySelector('button[aria-label=\"Row actions\"]')"
    const toolbar = "document.querySelector('[aria-label=\"Selected rows\"]')"
    const menu = () => evaluate("[...document.querySelectorAll('[role=menuitem],[role=menuitemcheckbox]')].filter(el=>el.getClientRects().length).map(el=>el.getAttribute('aria-label')??el.innerText)")
    const selected = () => evaluate(grid + ".selected_rows$")
    async function open(scenario) {
        await send("Page.navigate", {url: url + "/?grid=" + scenario})
        await until(async () => {
            if (errors.length) throw Error(errors.join("\n"))
            return evaluate("location.search === " + JSON.stringify("?grid=" + scenario) +
                " && !!window.gridForm?.items$.Grid$?.elementRef$?.current?.tBodies[0]?.rows[2]")
        })
        await frames()
    }
    async function pointer(target, button = "left", modifiers = 0, hover = false) {
        await evaluate(`(${target}).scrollIntoView({block:'nearest',inline:'nearest'})`)
        await frames()
        const point = await evaluate(`(() => { const el=(${target}); const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2} })()`)
        await send("Input.dispatchMouseEvent", {type:"mouseMoved", ...point})
        if (!hover) for (const type of ["mousePressed","mouseReleased"])
            await send("Input.dispatchMouseEvent", {type, ...point, button, modifiers, clickCount:1})
        await frames()
    }
    await viewport(1280, 820)
    await open("legacy")
    for (const label of ["Legacy form action", "Legacy class action"])
        assert.equal(await evaluate(`[...document.querySelectorAll('button')].some(b => b.innerText === ${JSON.stringify(label)})`), true,
            label + " coexists with materialized row commands")
    assert.equal(await evaluate(table + ".getAttribute('aria-multiselectable')"), "true", "legacy buttons preserve the authored bulk command")
    await evaluate("[...document.querySelectorAll('button')].find(b => b.innerText === 'Legacy class action').click()")
    assert.ok((await evaluate("window.gridForm.parameters$.trace")).includes("legacy class clicked"))
    await open("actions")
    assert.equal(await evaluate(table + ".getAttribute('aria-multiselectable')"), "true", "authored bulk command enables checkboxes")
    assert.equal(await evaluate("!![...document.querySelectorAll('button')].find(el=>el.innerText==='Inspect row' && el.offsetWidth)"), false)
    await pointer(row(1) + ".cells[2]", "left", 0, true)
    assert.equal(await evaluate(row(1) + ".querySelector('[aria-label=\"Inspect row\"]').offsetWidth > 0"), true)
    await pointer(row(1) + ".querySelector('[aria-label=\"Inspect row\"]')")
    assert.ok((await evaluate("window.gridForm.parameters$.trace")).includes("inspect L2"))
    await pointer(more(1))
    const overflow = await menu()
    assert.ok(overflow.length > 0)
    await pointer("document.querySelector('[role=menuitem]')", "left", 0, true)
    assert.equal(await evaluate(more(1) + ".getAttribute('aria-expanded')"), "true")
    assert.ok(await evaluate(more(1) + ".offsetWidth > 0"), "the menu anchor stays visible when the pointer leaves its row")
    await key("Escape", 27)
    assert.ok(await evaluate("document.activeElement === " + more(1)), "Escape restores focus to the row menu button")
    await pointer(row(1) + ".cells[2]", "right")
    const context = await menu()
    assert.ok(overflow.every(name => context.includes(name)), "the context menu includes all overflow commands")
    for (const name of ["Inspect row","Copy row","Delete row","Edit row"]) assert.ok(context.includes(name), name)
    await key("Escape", 27)
    await evaluate(table + ".focus()")
    await key("F10", 121, 8)
    assert.deepEqual(await menu(), context, "Shift+F10 opens the same row commands as a right click")
    assert.ok(await evaluate("[...document.querySelectorAll('[role=menuitem]')].every(b=>{const r=b.getBoundingClientRect(); return r.top>=0 && r.bottom<=innerHeight})"),
        "Keyboard row commands fit in the viewport")
    await key("Escape", 27)
    const focused = await evaluate(grid + ".current_row$")
    await pointer(checkbox(0))
    await pointer(checkbox(2), "left", 8)
    const range = await selected()
    assert.equal(range.length, 3, "Shift+Click covers both ends and the middle")
    assert.deepEqual(await evaluate(grid + ".current_row$"), focused, "checking a row preserves current row")
    assert.equal(await evaluate(header + ".indeterminate"), true)
    const bulk = "[..." + toolbar + ".querySelectorAll('button')].find(el=>el.innerText==='Process selected')"
    await pointer(bulk)
    assert.ok((await evaluate("window.gridForm.parameters$.trace")).includes("bulk " + range.join(",")))
    await pointer(header)
    assert.equal((await selected()).length, 60, "select-all spans local rows outside the viewport")
    await pointer(header)
    assert.deepEqual(await selected(), [])
    await pointer(checkbox(1))
    await pointer(toolbar + ".querySelector('button')")
    assert.deepEqual(await selected(), [])
    assert.equal(await evaluate("!!" + toolbar), false)
    await pointer(row(0) + ".cells[2]")
    await pointer(row(1) + ".cells[2]", "left", 2)
    assert.deepEqual(await selected(), [1,2], "Ctrl-click starts with the focused row and adds the clicked row")
    await evaluate(table + ".focus()")
    await key(" ", 32, 2)
    assert.deepEqual(await selected(), [1], "Ctrl+Space toggles the focused row")
    await open("single")
    assert.equal(await evaluate("!!" + header), false, "explicit single selection hides checkboxes even with a bulk command")
    await open("hidden")
    assert.equal(await evaluate("!!" + more(0)), false)
    assert.ok(await evaluate("[...document.querySelectorAll('button')].some(el=>el.innerText==='Inspect row' && el.offsetWidth)"), "dont_show keeps the authored toolbar")
    await pointer(row(0) + ".cells[2]", "right")
    assert.deepEqual(await menu(), [], "dont_show also suppresses the row context menu")
    await key("Escape", 27)
    await open("actions")
    await evaluate(`gridForm.items$.Process$.command$ = ${grid}.get_auto_commands_$().copy_row$; ${grid}.read_only$ = true`)
    await frames()
    await pointer(row(1) + ".cells[2]", "left", 0, true)
    await pointer(more(1))
    assert.deepEqual(await menu(), ["Inspect row"], "a read-only table offers inspection even when a toolbar button binds the standard copy command")
    await key("Escape", 27)
    await pointer(row(1) + ".cells[2]", "left", 0, true)
    const inspect = "[..." + row(1) + ".getElementsByTagName('button')].find(b=>b.getAttribute('aria-label')==='Inspect row')"
    await pointer(inspect)
    assert.ok((await evaluate("gridForm.parameters$.trace")).includes("inspect L2"))
    await open("actions")
    await evaluate("for (const name of ['Label$','Typed$','Skip$','Quantity$','Date$']) gridForm.items$[name].read_only$=true")
    await frames()
    await pointer(row(0) + ".cells[2]", "right")
    assert.ok(!(await menu()).includes("Edit row"), "No row editor when every data column is read-only")
    await key("Escape", 27)
    await evaluate(table + ".focus()")
    await key("F2", 113)
    assert.equal(await evaluate(grid + ".editing_$()"), false)
    await open("view-only")
    assert.deepEqual(await evaluate(`({
        canEdit: !gridForm.capability_read_only_$(),
        stored: gridForm.item_stored_data_$(${grid}),
        readOnly: gridForm.item_read_only_$(${grid})
    })`), {canEdit: false, stored: true, readOnly: true}, "the stored rows require edit permission")
    await pointer(row(0) + ".cells[0]")
    await pointer(row(0) + ".cells[0]", "left", 0, true)
    assert.equal(await evaluate("!!" + more(0)), false, "no empty row toolbar when write access is denied")
    await pointer(row(0) + ".cells[0]", "right")
    assert.deepEqual(await menu(), [])
    await evaluate(table + ".focus()")
    await key("F10", 121, 8)
    assert.deepEqual(await menu(), [], "Shift+F10 has no application menu without available commands")
    const labels = () => evaluate("[...gridForm.rows$].map(r=>r.label$)")
    const before = await labels()
    for (const [name, code] of [["F2", 113], ["F9", 120], ["Insert", 45], ["Delete", 46]]) {
        await key(name, code)
        assert.equal(await evaluate(grid + ".editing_$()"), false, name + " must not start an editor")
        assert.deepEqual(await labels(), before, name + " must preserve the stored rows")
    }
    await open("choice")
    assert.equal(await evaluate("!!" + more(0)), false)
    assert.equal(await evaluate("!!" + header), false)
    await open("reuse")
    assert.deepEqual(await selected(), [3], "a prechecked application field initializes the shared selection")
    assert.equal(await evaluate(row(0) + ".querySelectorAll('input[type=checkbox]').length"), 1)
    await pointer(checkbox(0))
    assert.equal(await evaluate("window.gridForm.rows$.firstRow.checked$"), true)
    await viewport(390, 800)
    await send("Emulation.setTouchEmulationEnabled", {enabled:true})
    await open("actions")
    assert.ok(await evaluate(`(() => {const r=${more(0)}.getBoundingClientRect(), v=${table}.parentElement.getBoundingClientRect(); return r.width>0 && r.left>=v.left && r.right<=v.right+1})()`), "touch overflow is at the visible right edge before hover")
    await pointer(more(0))
    const touchMenu = await menu()
    assert.ok(touchMenu.includes("Inspect row") && overflow.every(title => touchMenu.includes(title)))
    assert.equal(await evaluate(row(0) + ".querySelector('[aria-label=\"Inspect row\"]')?.offsetWidth || 0"), 0)
    await key("Escape", 27)
    await send("Emulation.setTouchEmulationEnabled", {enabled:false})
    await viewport(1280, 820)
    assert.deepEqual(errors, [])
    console.log("PASS table actions, context menu, range and bulk selection in desktop and touch Chromium")
}
