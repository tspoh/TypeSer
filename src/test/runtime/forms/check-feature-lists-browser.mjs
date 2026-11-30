import assert from "node:assert/strict"

function featurePage() {
    const panel = () => [...document.querySelectorAll('[role=tabpanel]')].findLast(p =>
        p.getAttribute("aria-hidden") !== "true" && p.checkVisibility({visibilityProperty:true}))
    const dialog = name => [...document.querySelectorAll("section")].find(s => s.querySelector(":scope > header strong")?.innerText.replace(/^\*\s*/, "") === name)
    const button = (scope, name) => [...scope.querySelectorAll("button")].find(b => b.textContent.trim() === name)
    const tab = name => [...document.querySelectorAll("button[role=tab]")].find(b => b.textContent.trim() === name)
    const input = (scope, value) => [...scope.querySelectorAll("input")].find(i => i.value === value)
    const row = title => [...panel().querySelectorAll("tbody tr")].find(r => r.innerText.includes(title))
    const geometry = () => {
        const table = panel().querySelector("table"), body = table.tBodies[0].rows[0], head = table.tHead.rows[0]
        return [head,body].map(r => {
            const pair = r.cells[0].querySelector('[data-column-layout=horizontal]')
            const rect = e => e.getBoundingClientRect()
            const upper = rect(pair.previousElementSibling), [left,right] = [...pair.firstElementChild.children].map(rect)
            const side = rect(r.cells[1])
            return upper.height >= 14 && left.height >= 14 && upper.bottom <= left.top + 1 &&
                Math.abs(right.top-left.top) < 1 && right.left >= left.right-1 &&
                upper.width >= left.width + right.width-2 && side.left >= upper.right-1 &&
                side.top <= upper.top+1 && side.bottom >= right.bottom-1
        })
    }
    return {panel, dialog, button, tab, input, row, geometry}
}

export async function checkFeatureLists({send,evaluate,key,until,viewport,errors}, origin) {
    const url = new URL("/feature-lists?token=2", origin)
    assert.ok(["localhost","127.0.0.1"].includes(url.hostname))
    const run = fn => evaluate("(" + fn.toString() + ")(window.featureLists)")
    const pointerClick = async expression => {
        const {x,y} = await evaluate("((b) => { b.scrollIntoView({block:'nearest'}); const r=b.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2} })(" + expression + ")")
        for (const type of ["mousePressed","mouseReleased"]) await send("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1})
    }
    const signOffButton = "window.featureLists.button(window.featureLists.panel(),'Edit sign-off')"
    const wait = async fn => {
        try { await until(() => run(fn)) }
        catch (cause) { throw new Error(fn.toString() + "\n" + await evaluate("document.body.innerText.slice(-420)") + "\n" + errors.join("\n"), {cause}) }
    }
    await viewport(1440,900)
    await send("Page.enable")
    await send("Page.addScriptToEvaluateOnNewDocument", {source:"window.featureLists=(" + featurePage.toString() + ")()"})
    await send("Page.navigate", {url:url.href})
    await wait(f => f?.tab("Lists")?.isConnected)
    assert.deepEqual(await run(f => [...f.tab("Lists").parentElement.querySelectorAll("[role=tab]")].map(t=>t.innerText.trim()).slice(-2)), ["Grouped columns","Lists"])
    assert.equal(await run(f => f.tab("Scalar union").ariaSelected), "true")
    await run(f => f.tab("Lists").click())
    await wait(f => f.panel().innerText.includes("release") && f.panel().innerText.includes("Related record"))
    await run(f => f.tab("Checklist").click())
    await wait(f => !!f.row("Verify release notes"))
    assert.deepEqual(await run(f => [...f.panel().querySelector("thead tr").cells].slice(0,2).map(c=>c.innerText.trim())), ["Done","Checklist step"])
    await run(f => f.row("Verify release notes").cells[0].querySelector('input[type=checkbox]').click())
    await wait(f => f.panel().innerText.includes("2 of 3 steps complete"))
    await run(f => f.row("Prepare release").cells[1].querySelector("[data-hierarchy]").click())
    await wait(f => !f.row("Verify release notes"))
    await run(f => f.row("Prepare release").cells[1].querySelector("[data-hierarchy]").click())
    await wait(f => f.row("Verify release notes")?.cells[0].querySelector("input")?.checked)
    await run(f => f.tab("Grouped columns").click())
    await wait(f => !!f.panel().querySelector("tbody [data-column-layout=vertical]"))
    assert.deepEqual(await run(f => f.geometry()), [true,true], "Two-tier header and data next to the independent Work area column")
    assert.equal(await run(f => f.panel().querySelector("table").ariaRowCount), "13")
    await run(f => f.button(f.panel(),"Toggle Done column").click())
    await wait(f => !f.panel().querySelector("td input[aria-label=Done]"))
    await run(f => f.button(f.panel(),"Toggle Done column").click())
    await wait(f => f.row("Scan the pallet label")?.querySelector("input[aria-label=Done]")?.checked)
    await viewport(390,844)
    await wait(f => f.geometry().every(Boolean))
    await viewport(1440,900)
    await pointerClick("window.featureLists.tab('Lists').closest('[role=tablist]').parentElement.querySelector('button[aria-haspopup=menu]')")
    await wait(f => !!document.querySelector('[role=menu]') && !!f.button(document.querySelector('[role=menu]'),"Nested editor"))
    await pointerClick("window.featureLists.button(document.querySelector('[role=menu]'),'Nested editor')")
    await wait(f => !!f.button(f.panel(),"Edit sign-off"))
    const surfaces = []
    for (const preference of ["light","dark"]) {
        await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-color-scheme", value:preference}]})
        await wait(f => f.panel() && !!f.button(f.panel(),"Edit sign-off"))
        const [background,border,body] = await run(f => {
            const b = getComputedStyle(f.button(f.panel(),"Edit sign-off"))
            return [b.backgroundColor,b.borderTopWidth,getComputedStyle(document.body).backgroundColor]
        })
        assert.notEqual(background,body)
        assert.notEqual(background,"rgba(0, 0, 0, 0)")
        assert.equal(border,"1px")
        surfaces.push(background)
        await pointerClick(signOffButton)
        await wait(f => !!f.dialog("Edit sign-off"))
        assert.deepEqual(await run(f => {
            const editor = f.dialog("Edit sign-off")
            return [editor.querySelector('button[title="Select (F4)"]'),f.button(editor,"Cancel")].map(b=>getComputedStyle(b).backgroundColor)
        }), [background,background])
        await pointerClick("window.featureLists.button(window.featureLists.dialog('Edit sign-off'),'Cancel')")
        await wait(f => !f.dialog("Edit sign-off"))
    }
    assert.notEqual(surfaces[0],surfaces[1])
    const original = "Scan the pallet label", replacement = "Confirm the outbound lot"
    const dialogAction = async (name,caption) => {
        await evaluate("window.featureLists.button(window.featureLists.dialog(" + JSON.stringify(name) + ")," + JSON.stringify(caption) + ").click()")
        await until(() => evaluate("!window.featureLists.dialog(" + JSON.stringify(name) + ")"))
    }
    for (const cancelAt of ["Checklist step","Inspection","Edit sign-off",null]) {
        await pointerClick(signOffButton)
        await wait(f => f.dialog("Edit sign-off") && f.input(f.dialog("Edit sign-off"),"Receiving dock") !== undefined)
        await run(f => f.dialog("Edit sign-off").querySelector('button[title="Select (F4)"]').click())
        await wait(f => !!f.dialog("Inspection"))
        await run(f => f.dialog("Inspection").querySelector('button[title="Select (F4)"]').click())
        await wait(f => !!f.dialog("Checklist step"))
        await run(f => {const editor = f.input(f.dialog("Checklist step"),"Scan the pallet label"); editor.focus(); editor.select()})
        await send("Input.insertText",{text:replacement})
        await key("Tab",9)
        await dialogAction("Checklist step",cancelAt === "Checklist step" ? "Cancel" : "OK")
        assert.equal(await run(f => !!f.input(f.dialog("Inspection"),"Confirm the outbound lot")), cancelAt !== "Checklist step")
        await dialogAction("Inspection",cancelAt === "Inspection" ? "Cancel" : "OK")
        await dialogAction("Edit sign-off",cancelAt === "Edit sign-off" ? "Cancel" : "OK")
        const expected = cancelAt ? original : replacement
        await until(() => evaluate("!!window.featureLists.input(window.featureLists.panel()," + JSON.stringify(expected) + ")"))
    }
    assert.deepEqual(errors,[])
    console.log("PASS feature lists tab order, checklist progress and hierarchy, 12 two-tier inspection rows on desktop and phone, button surfaces in both themes, three-level editing and cancellation at every level")
}
