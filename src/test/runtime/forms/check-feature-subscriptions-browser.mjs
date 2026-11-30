import assert from "node:assert/strict"

function releasePlan() {
    const panel = () => [...document.querySelectorAll('[role=tabpanel]')].find(p => p.checkVisibility({visibilityProperty:true}))
    const grid = name => panel()?.querySelector('table[aria-label="' + name + '"]')
    const rows = name => [...grid(name)?.querySelectorAll("tbody tr[aria-rowindex]") ?? []]
    const cell = (name, text, column = 0) => rows(name).find(r => r.cells[0].textContent.trim() === text)?.cells[column]
    const dialog = () => [...document.querySelectorAll("section")].findLast(s =>
        ["Release draft","Release workstream","Checklist step"].some(title => s.querySelector(":scope > header strong")?.textContent.trim().endsWith(title)))
    const field = (name, container = panel()) => [...container?.querySelectorAll("label") ?? []].find(l => l.textContent.trim() === name)?.querySelector("input")
    return {panel, grid, rows, cell, dialog, field}
}

export async function checkFeatureSubscriptions({send,evaluate,frames,key,until,viewport,errors},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    const run = (fn, ...args) => evaluate("(" + fn.toString() + ")(window.releasePlan,..." + JSON.stringify(args) + ")")
    async function wait(fn, ...args) {
        try { await until(() => run(fn, ...args)) }
        catch (cause) { throw new Error(fn + " " + JSON.stringify(args) + "\n" + await evaluate("document.body.innerText.slice(-1400)") + "\n" + errors.join("\n"),{cause}) }
    }
    const available = (grid,text) => wait((p,g,t) => !!p.cell(g,t),grid,text)
    async function select(grid,text,column = 0) {
        await available(grid,text)
        await run((p,g,t,i) => p.cell(g,t,i).scrollIntoView({block:"center",inline:"nearest"}),grid,text,column)
        await frames()
        const point = await run((p,g,t,i) => {
            const cell = p.cell(g,t,i), box = cell.getBoundingClientRect()
            const x = box.x + box.width / 2, y = box.y + box.height / 2
            return {x,y,visible:cell.contains(document.elementFromPoint(x,y))}
        },grid,text,column)
        assert.ok(point.visible,"Cell is reachable: " + grid + " / " + text)
        for (const type of ["mousePressed","mouseReleased"])
            await send("Input.dispatchMouseEvent",{type,x:point.x,y:point.y,button:"left",clickCount:1})
        await frames()
        await wait((p,g,t) => p.cell(g,t)?.parentElement.getAttribute("aria-selected") === "true",grid,text)
    }
    async function edit(name,text,inDialog = false) {
        await wait((p,n,d) => !!p.field(n,d ? p.dialog() : p.panel()),name,inDialog)
        await run((p,n,d) => { const input = p.field(n,d ? p.dialog() : p.panel()); input.focus(); input.select() },name,inDialog)
        await send("Input.insertText",{text})
        await key("Tab",9)
    }
    async function accept() {
        await run(p => [...p.dialog().querySelectorAll("button")].find(b => b.textContent.trim() === "OK").click())
        await wait(p => !p.dialog())
    }
    async function resize(width,height) {
        await viewport(width,height)
        await frames()
        if (width === 390) await run(() => document.querySelector('button[aria-label="Toggle navigation"][aria-expanded="true"]')?.click())
        await frames()
    }
    await send("Page.enable")
    await send("Page.addScriptToEvaluateOnNewDocument",{source:"window.releasePlan=(" + releasePlan.toString() + ")()"})
    await viewport(1440,900)
    await send("Page.navigate",{url:new URL("/feature-reactive?token=2",origin).href})
    await available("Acceptance checks","Read a carton label")
    for (const [width,height] of [[1440,900],[390,844]]) {
        await resize(width,height)
        const geometry = await run(p => {
            const box = n => p.field(n).closest("label").getBoundingClientRect()
            const priority = box("Current priority"), review = box("Review passed"), tests = box("Tests passed")
            const notes = box("Dispatch note"), grids = ["Releases","Workstreams","Acceptance checks"].map(n => p.grid(n).parentElement.getBoundingClientRect())
            return {below:review.top >= priority.bottom+3, sameLine:Math.abs(review.top-tests.top)<2,
                gap:tests.left-review.right, notesFit:notes.right <= innerWidth, stacked:grids[1].top >= grids[0].bottom && grids[2].top >= grids[1].bottom}
        })
        assert.ok(geometry.below && geometry.sameLine && geometry.gap >= 8 && geometry.notesFit,JSON.stringify({width,geometry}))
        assert.equal(geometry.stacked,width === 390)
    }
    await viewport(1440,900)
    await edit("Handoff note","Dispatch before noon")
    await wait(p => p.field("Dispatch note").value === "Dispatch before noon")
    await edit("Dispatch note","Hold for receiving")
    await wait(p => p.field("Handoff note").value === "Hold for receiving")
    await edit("Selected release lead","Riley Moss")
    await wait(p => p.cell("Releases","Warehouse mobile 2.4",1).textContent === "Riley Moss")
    await run(p => p.field("Selected workstream hours").focus())
    await key("a",65,2)
    await send("Input.insertText",{text:"7.75"})
    await key("Tab",9)
    assert.equal(await run(p => p.field("Selected workstream hours").value),"7.75","Replacing a full decimal value")
    await wait(p => p.cell("Workstreams","Barcode scanning",2).textContent === "7.75")
    await run(p => p.field("Selected workstream hours").focus())
    await key("a",65,2)
    for (const [digit,code] of [["8",56],[".",190],["2",50],["5",53]]) await key(digit,code)
    assert.equal(await run(p => p.field("Selected workstream hours").value),"8.25")
    await key("Enter",13)
    await wait(p => p.cell("Workstreams","Barcode scanning",2).textContent === "8.25")
    await select("Releases","Warehouse mobile 2.4")
    await key("F2",113)
    await edit("Lead","Devon Wells",true)
    await accept()
    await wait(p => p.field("Selected release lead").value === "Devon Wells")
    await available("Acceptance checks","Read a carton label")
    assert.equal(await run(p => p.field("Selected workstream hours").value),"8.25")
    await edit("Selected check","Scan the shipping label")
    await available("Acceptance checks","Scan the shipping label")
    await run(p => p.field("Check passed").click())
    await wait(p => !p.cell("Acceptance checks","Scan the shipping label",1).querySelector("input").checked)
    await select("Acceptance checks","Scan the shipping label")
    await key("F2",113)
    await wait(p => !!p.grid("Acceptance checks").querySelector("[data-editing-cell] input"))
    await run(p => p.grid("Acceptance checks").querySelector("[data-editing-cell] input").select())
    await send("Input.insertText",{text:"Read a pallet label"})
    await key("Enter",13)
    await wait(p => p.field("Selected check").value === "Read a pallet label")
    await select("Workstreams","Offline sync")
    await available("Acceptance checks","Queue a receipt offline")
    await select("Releases","Customer portal 1.7")
    await available("Acceptance checks","Find last month's order")
    await select("Releases","Warehouse mobile 2.4")
    await available("Acceptance checks","Read a pallet label")
    assert.equal(await run(p => p.field("Selected workstream hours").value),"8.25")
    await select("Releases","Returns pilot")
    await wait(p => p.rows("Workstreams").length === 0 && !p.grid("Acceptance checks") && !p.field("Selected check"))
    await run(p => p.grid("Workstreams").focus())
    await key("Insert",45)
    await edit("Workstream","Inbound inspection",true)
    await accept()
    await wait(p => p.cell("Workstreams","Inbound inspection") && p.grid("Acceptance checks") && !p.field("Selected check"))
    await run(p => p.grid("Acceptance checks").focus())
    await key("Insert",45)
    await wait(p => !!p.grid("Acceptance checks").querySelector("[data-editing-cell] input"))
    await send("Input.insertText",{text:"Weigh the parcel"})
    await run(p => p.field("Handoff note").focus())
    await available("Acceptance checks","Weigh the parcel")
    await select("Acceptance checks","Weigh the parcel")
    await key("Delete",46)
    await wait(p => p.rows("Acceptance checks").length === 0 && !p.field("Selected check"))
    await select("Workstreams","Inbound inspection")
    await key("Delete",46)
    await wait(p => !p.grid("Acceptance checks") && !p.field("Selected workstream hours"))
    await resize(390,844)
    await select("Releases","Customer portal 1.7")
    await available("Acceptance checks","Find last month's order")
    await select("Acceptance checks","Find last month's order")
    await key("F2",113)
    await edit("Step","Find a paid order",true)
    await accept()
    await wait(p => p.field("Selected check").value === "Find a paid order")
    await viewport(1440,900)
    for (const release of ["Warehouse mobile 2.4","Customer portal 1.7","Returns pilot"]) {
        await select("Releases",release)
        await key("Delete",46)
        await wait((p,n) => !p.cell("Releases",n),release)
    }
    await wait(p => !p.grid("Workstreams") && !p.grid("Acceptance checks") && !p.field("Selected release lead"))
    await run(p => p.grid("Releases").focus())
    await key("Insert",45)
    await edit("Release","Evening rollout",true)
    await accept()
    await wait(p => p.cell("Releases","Evening rollout") && p.grid("Workstreams") && !p.grid("Acceptance checks"))
    assert.deepEqual(errors,[])
    console.log("PASS shared editors, three editable collection levels, switching parents, creating and deleting children, empty details, phone row editing and checkbox layout")
}
