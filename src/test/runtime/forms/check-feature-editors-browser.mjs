import assert from "node:assert/strict"

function controls() {
    const panel = () => [...document.querySelectorAll('[role=tabpanel]')].findLast(p => p.checkVisibility({visibilityProperty:true}))
    const tab = name => [...document.querySelectorAll('button[role=tab]')].find(b => b.textContent.trim() === name)
    const field = name => [...panel().querySelectorAll("label[for]")].find(l => l.firstElementChild.textContent === name)
    const input = name => document.getElementById(field(name).htmlFor)
    const clear = name => field(name).querySelector('button[title=Clear]')
    const messages = () => [...document.querySelectorAll('[aria-label=Messages] [role=listitem] button')]
    const button = name => [...document.querySelectorAll("button")].find(b => b.checkVisibility({visibilityProperty:true}) && b.textContent.trim() === name)
    const markdownClear = () => panel().querySelector('[aria-label="Text formatting"] button[aria-label=Clear]')
    const markdown = () => document.getElementById("release-notes-editor")
    const markdownMenu = () => panel().querySelector('[aria-label="Text formatting"] button[title="Open all actions"]')
    function markdownLayout() {
        const editor = markdown(), field = editor.closest("[data-markdown]"), control = editor.closest("[data-multi-line]")
        const body = editor.getBoundingClientRect(), bar = field.querySelector('[aria-label="Text formatting"]').getBoundingClientRect()
        const menu = markdownMenu(), menuBox = menu.getBoundingClientRect(), style = getComputedStyle(editor)
        const x = body.x + body.width / 2, y = body.y + body.height / 2
        return {
            rows: (editor.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / parseFloat(style.lineHeight),
            toolbarTop: bar.top, toolbarBottom: bar.bottom, editorTop: body.top, editorBottom: body.bottom,
            captionBelow: field.nextElementSibling.getBoundingClientRect().top, frameTop: control.getBoundingClientRect().top,
            frameScroll: control.scrollTop, menuReachable: menu.contains(document.elementFromPoint(menuBox.x + menuBox.width / 2, menuBox.y + menuBox.height / 2)),
            scrollRange: editor.scrollHeight - editor.clientHeight, editorReachable: editor.contains(document.elementFromPoint(x,y)), x, y,
        }
    }
    return {panel, tab, field, input, clear, messages, button, markdownClear, markdown, markdownMenu, markdownLayout}
}

export async function checkFeatureEditors({send,evaluate,frames,key,until,viewport,errors},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    const run = (fn, ...args) => evaluate("(" + fn.toString() + ")(window.editorDemo,..." + JSON.stringify(args) + ")")
    const wait = async (fn, ...args) => {
        try { await until(() => run(fn, ...args)) }
        catch (cause) { throw new Error(fn + " " + JSON.stringify(args) + "\n" + await evaluate("document.body.innerText.slice(-550)") + "\n" + errors.join("\n"), {cause}) }
    }
    const openTab = async name => {
        await run((d,n) => d.tab(n).click(),name)
        await wait((d,n) => d.tab(n).ariaSelected === "true",name)
    }
    const choose = async name => {
        await wait((d,n) => !!d.button(n),name)
        await run((d,n) => d.button(n).click(),name)
        await frames()
    }
    const type = async (field, value) => {
        await run((d,n) => { const i=d.input(n); i.focus(); i.select() },field)
        await send("Input.insertText",{text:value})
        await key("Tab",9)
    }
    const resizeSource = async distance => {
        const [x,y] = await run(d => {
            const frame = d.markdown().closest("[data-multi-line]").getBoundingClientRect()
            return [frame.right-3,frame.bottom-3]
        })
        for (const [type,dy,buttons] of [["mousePressed",0,1],["mouseMoved",distance,1],["mouseReleased",distance,0]])
            await send("Input.dispatchMouseEvent",{type,x,y:y+dy,button:"left",buttons,clickCount:1})
        await frames()
    }
    await send("Page.enable")
    await send("Page.addScriptToEvaluateOnNewDocument",{source:"window.editorDemo=(" + controls.toString() + ")()"})
    await viewport(1440,900)
    await send("Page.navigate",{url:new URL("/feature-text?token=2",origin).href})
    await wait(d => d?.tab("Markdown")?.ariaSelected === "true" && !!d.markdownClear())
    assert.deepEqual(await run(d => [...d.tab("Markdown").parentElement.querySelectorAll('[role=tab]')].map(b=>b.textContent.trim())), ["Markdown","Text","Dates","Numbers","Layout","Validation"])
    assert.ok(await run(d => d.panel().innerText.includes("Auto") && !d.messages().length))
    for (const [width, height] of [[1440,900],[1024,560],[390,844]]) {
        await viewport(width,height)
        if (width === 390) await run(() => document.querySelector('button[aria-label="Toggle navigation"][aria-expanded="true"]')?.click())
        for (const mode of ["visual","source"]) {
            await wait((d,m) => m === "source" ? d.markdown() instanceof HTMLTextAreaElement : d.markdown().isContentEditable,mode)
            await run(d => {
                d.markdown().closest("[data-markdown]").scrollIntoView({block:"center"})
                d.markdown().scrollTop = 0
            })
            await frames()
            const before = await run(d => d.markdownLayout())
            assert.ok(before.rows >= 8 && before.captionBelow >= before.editorBottom && before.editorTop >= before.toolbarBottom - 1,
                mode + " editing area at " + width + ": " + JSON.stringify(before))
            assert.ok(before.editorReachable && before.scrollRange > 0,mode + " scroll target at " + width + ": " + JSON.stringify(before))
            await send("Input.dispatchMouseEvent",{type:"mouseWheel",x:before.x,y:before.y,deltaX:0,deltaY:65})
            await wait(d => d.markdown().scrollTop > 0)
            const after = await run(d => d.markdownLayout())
            assert.ok(after.menuReachable && after.frameScroll === 0 && Math.abs(after.toolbarTop-before.toolbarTop) < 1 &&
                Math.abs(after.toolbarTop-after.frameTop) < 2,mode + " toolbar after scrolling at " + width + ": " + JSON.stringify(after))
            if (mode === "source" && width === 1440) {
                const original = await run(d => d.markdown().clientHeight)
                await resizeSource(48)
                assert.ok(await run(d => d.markdown().clientHeight) >= original + 45,"Source keeps its resize handle")
                await resizeSource(-100)
                assert.equal(await run(d => d.markdown().clientHeight),original,"Resizing respects the automatic minimum")
            }
            await run(d => d.markdownMenu().click())
            await choose(mode === "visual" ? "Edit Markdown source" : "Visual editor")
        }
    }
    await viewport(1440,900)
    await run(d => d.markdownClear().click())
    await wait(d => d.markdownClear()?.disabled && !document.getElementById("release-notes-editor").textContent)
    assert.ok(await run(d => d.markdownLayout().rows >= 8),"An empty Markdown editor retains its writing area")
    for (const tab of ["Text","Dates","Numbers","Layout"]) {
        await openTab(tab)
        assert.ok(await run(d => d.panel().innerText.includes("Auto")),tab)
        if (tab === "Text") {
            assert.ok(await run(d => {
                const caption = d.field("Release notes").firstElementChild, text = document.createRange()
                text.selectNodeContents(caption)
                const editor = d.input("Release notes").getBoundingClientRect()
                return editor.top - text.getBoundingClientRect().bottom < 9 && editor.height > 65 && editor.width > 250
            }))
            const width = await run(d => d.field("Short label").getBoundingClientRect().width)
            assert.ok(await run(d => d.clear("Short label").disabled))
            await type("Short label","Release")
            await wait(d => !d.clear("Short label").disabled)
            await run(d => d.clear("Short label").click())
            await wait(d => d.clear("Short label").disabled && d.input("Short label").value === "")
            assert.equal(await run(d => d.field("Short label").getBoundingClientRect().width),width)
            for (const size of [[1440,900],[390,844]]) {
                await viewport(...size)
                await run(d => d.input("Tracking code").focus())
                await key("x",88)
                await wait(() => !!document.querySelector('[data-validation] [role=alert]'))
                const geometry = await run(() => {
                    const r = document.querySelector('[data-validation] [role=alert]').getBoundingClientRect()
                    return {width:r.width,left:r.left,right:r.right,viewport:window.innerWidth}
                })
                assert.ok(geometry.width >= 240 && geometry.left >= 0 && geometry.right <= geometry.viewport,JSON.stringify(geometry))
                await key("Escape",27)
            }
            await viewport(1440,900)
        }
        if (tab === "Dates" || tab === "Numbers") {
            const field = tab === "Dates" ? "Due date" : "Hourly rate"
            await run((d,n) => d.clear(n).click(),field)
            await wait((d,n) => d.clear(n)?.disabled,field)
        }
    }
    await openTab("Validation")
    await wait(d => d.messages().length === 2 && document.activeElement === d.input("Summary"))
    assert.ok(await run(d => d.panel().innerText.includes("Auto") && d.input("Estimated hours").value === "1.25"))
    await openTab("Text")
    await wait(d => !d.messages().length)
    await openTab("Validation")
    await wait(d => d.messages().length === 2 && document.activeElement === d.input("Summary"))
    await run(() => document.querySelector('button[aria-label="Next message"]').click())
    await wait(d => document.activeElement === d.input("Contact phone"))
    await run(() => document.querySelector('button[aria-label="Previous message"]').click())
    await wait(d => document.activeElement === d.input("Summary"))
    await run(d => d.messages()[1].click())
    await wait(d => document.activeElement === d.input("Contact phone"))
    for (const displayed of ["(1","(11","(111) ","(111) 1","(111) 11","(111) 111-","(111) 111-1","(111) 111-11","(111) 111-111","(111) 111-1111"]) {
        await key("1",49)
        assert.equal(await run(d => d.input("Contact phone").value),displayed)
    }
    await type("Contact phone","20255")
    await wait(d => d.input("Contact phone").getAttribute("aria-invalid") === "true" &&
        document.querySelector('[data-validation] [role=alert]')?.textContent.includes("Enter a complete value"))
    await type("Contact phone","2025550146")
    await wait(d => d.input("Contact phone").value === "(202) 555-0146" && !d.clear("Contact phone").disabled)
    await type("Summary","Package the release")
    await choose("Check estimate")
    await wait(d => !d.messages().length && d.panel().innerText.includes("Accepted 1.25 hours for Package the release"))
    await send("Page.navigate",{url:new URL("/feature-reactive?token=2",origin).href})
    await wait(d => !!d?.tab("Menus"))
    await openTab("Menus")
    for (const [width,height,priority] of [[1440,900,"Urgent"],[390,844,"Critical"]]) {
        await viewport(width,height)
        await choose("Release actions")
        await choose("Set priority")
        await wait(d => d.button("Normal")?.getAttribute("aria-checked") === "true")
        await choose("Escalation")
        await wait((d,n) => d.button(n)?.getAttribute("role") === "menuitemcheckbox",priority)
        assert.ok(await run((d,n) => {
            const button = d.button(n), rect = button.getBoundingClientRect()
            return document.querySelectorAll('[role=menu]').length === 3 && button.querySelectorAll("svg").length === 2 &&
                rect.left >= 0 && rect.right <= window.innerWidth && button.contains(document.elementFromPoint((rect.left+rect.right)/2,(rect.top+rect.bottom)/2))
        },priority))
        await choose(priority)
        await wait((d,n) => d.panel().innerText.includes("Priority: " + n),priority)
        await choose("Release actions")
        await choose("Set priority")
        await choose("Escalation")
        await wait((d,n) => d.button(n)?.getAttribute("aria-checked") === "true" && d.button("Normal")?.getAttribute("aria-checked") === "false",priority)
        await key("Escape",27)
        await key("Escape",27)
        await choose("Restore default priority")
        await wait(d => d.panel().innerText.includes("Priority: Normal"))
    }
    await choose("Release actions")
    await choose("Review checks")
    await choose("Review passed")
    await wait(d => d.panel().innerText.includes("1 of 2 checks complete"))
    await choose("Release actions")
    await choose("Review checks")
    await wait(d => d.button("Review passed")?.getAttribute("aria-checked") === "true" && d.button("Tests passed")?.getAttribute("aria-checked") === "false")
    assert.deepEqual(errors,[])
    console.log("PASS Markdown writing area and fixed toolbar in both modes on desktop and phone, six domain guides, memo geometry, stable Clear buttons, validation focus and masks, three menu levels, icons and independent checks")
}
