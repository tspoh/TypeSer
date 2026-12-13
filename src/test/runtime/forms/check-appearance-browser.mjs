import assert from "node:assert/strict"

function page() {
    const visible = el => el.checkVisibility({visibilityProperty:true}) && el.offsetWidth && !el.closest('[inert],[aria-hidden="true"]')
    const get = selector => [...document.querySelectorAll(selector)].filter(visible)
    const button = text => get("button").findLast(el => el.innerText.trim() === text)
    const menu = text => get('[role="menuitem"]').findLast(el => el.innerText.trim() === text)
    const tab = text => get('[role="tab"]').findLast(el => el.innerText.trim() === text)
    const named = text => get("[aria-label]").findLast(el => el.ariaLabel === text)
    const cell = text => get("td").findLast(el => el.innerText.trim() === text)
    const oat = () => get("tr").find(r => [...r.cells].some(c => c.innerText.trim() === "Rolled oats"))
    const tea = () => get("tr").find(r => [...r.cells].some(c => c.innerText.trim() === "Black tea"))
    const marked = row => [...row.cells].filter(c=>c.innerText.trim()).map(c => !!c.querySelector('[data-appearance-class]'))
    function stockColumnEdges(row, title) {
        const header = [...row.closest("table").tHead.rows[0].cells].find(cell =>
            [...cell.querySelectorAll("span")].some(span => span.textContent === title))
        function textEdge(cell) {
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
            let node = walker.nextNode()
            while (node && !node.textContent.trim()) node = walker.nextNode()
            if (!node) throw Error("Expected visible text in " + title)
            const range = document.createRange()
            range.selectNodeContents(node)
            const text = range.getBoundingClientRect(), bounds = cell.getBoundingClientRect()
            return text.left - bounds.left < bounds.right - text.right ? "left" : "right"
        }
        return [textEdge(header), textEdge(row.cells[header.cellIndex])]
    }
    return {button, menu, tab, named, cell, oat, tea, marked, get, stockColumnEdges}
}

export async function checkAppearanceBrowser({send,evaluate,frames,until,errors}, origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    await send("Page.enable")
    await send("Page.addScriptToEvaluateOnNewDocument", {source:"window.ap=("+page.toString()+")()"})
    const read = expr => evaluate("(()=>{const {button,menu,tab,named,cell,oat,tea,marked,get}=window.ap; return ("+expr+")})()")
    const wait = async expr => {
        try {await until(() => read("!!("+expr+")"))} catch {throw Error(expr + " | " + JSON.stringify(await read("oat() && tea() && [marked(oat()),marked(tea())]").catch(()=>undefined)) + "\n" + (await evaluate("document.body.innerText")).slice(-2300) + "\n" + errors.join("\n"))}
    }
    const click = async expr => {await wait(expr); await read(expr+".click()"); await frames()}
    const open = async () => {await click('button("All actions")'); await click('menu("Configure list…")'); await click('tab("Conditional appearance")')}
    const url = new URL("/sku-stock?token=1&row=00000000-0000-0000-0000-000000030d7b", origin).href
    await send("Page.navigate", {url})
    await wait('!!oat() && !!tea()')
    for (const [title, valueEdge] of [["Stock", "right"], ["Minimum stock", "right"], ["Code", "right"], ["Unit", "left"]]) {
        assert.deepEqual(await read('window.ap.stockColumnEdges(oat(), ' + JSON.stringify(title) + ')'), ["left", valueEdge], title)
    }
    assert.deepEqual(await read('marked(oat()).map((v,i)=>v ? i : null).filter(v=>v!==null)'),[1])
    assert.ok(!(await read('marked(tea())')).some(Boolean))
    const background = 'getComputedStyle(oat().querySelector(\'[data-appearance-class]\')).backgroundColor'
    const originalColor = await read(background)
    const themes = ["rgb(255, 227, 206)", "rgb(100, 52, 31)"]
    assert.ok(themes.includes(originalColor), "Stock uses the active theme's named style")
    await read('document.getElementById("themetoggle").click()')
    await wait(background + "===" + JSON.stringify(themes.find(color => color !== originalColor)))
    await read('document.getElementById("themetoggle").click()')
    await wait(background + "===" + JSON.stringify(originalColor))
    await open()
    await wait('cell("Below minimum stock")')
    await click('button("Edit rule")')
    await wait('named("Style")?.selectedOptions[0].text==="Low stock"')
    await click('tab("Condition")')
    await wait('named("Right field")?.selectedOptions[0].text==="Minimum stock"')
    await click('tab("Formatted fields")')
    assert.deepEqual(await read('get("fieldset label").filter(e=>e.querySelector("input")?.checked).map(e=>e.innerText.trim())'),["Stock"])
    await click('button("Cancel")')
    await click('named("Enable rule")')
    await click('button("Finish editing")')
    await wait('oat() && !marked(oat()).some(Boolean)')
    assert.ok(await read('oat().innerText.includes("80")'), "Minimum remains visible with the rule disabled")
    await send("Page.navigate",{url})
    await wait('oat() && !marked(oat()).some(Boolean)')
    await open()
    await click('button("Add rule")'); await wait('named("Style")')
    await read('(s=>{s.selectedIndex=1;s.dispatchEvent(new Event("change",{bubbles:true}))})(named("Style"))')
    await click('button("OK")'); await click('button("Finish editing")')
    await wait('tea() && marked(tea()).every(Boolean)')
    await open(); await click('cell("Appearance rule")')
    await click('button("Move rule up")')
    assert.equal(await read('cell("Appearance rule").closest("table").tBodies[0].rows[0].cells[1].innerText.trim()'),"Appearance rule")
    await click('button("Move rule down")'); await click('button("Delete rule")'); await click('button("Cancel")')
    await wait('tea() && marked(tea()).every(Boolean)')
    await click('button("All actions")'); await click('menu("Reset settings")')
    await wait('oat() && marked(oat())[1] && tea() && !marked(tea()).some(Boolean)')
    await send("Page.navigate",{url:new URL("/minimum-stock-levels?token=1",origin).href})
    await wait('get("tbody tr").some(row=>row.innerText.includes("North warehouse"))')
    await send("Page.navigate",{url:new URL("/minimum-stock-levels?token=1&new",origin).href})
    await wait('button("Post and close") && get("th").some(e=>e.innerText.trim()==="Minimum stock")')
    assert.ok(await read('document.body.innerText.includes("Minimum stock level (Creation)")'), "New document opens its dedicated class")
    await wait('document.body.innerText.includes("Minimum stock levels.")')
    assert.deepEqual(errors,[])
    console.log("PASS: minimum stock journal, strict threshold, column scope, typed condition, style selection, entire row, cancel, persistence and reset")
}

export async function checkStyleConfigurator({send,evaluate,frames,until},origin) {
    await send("Page.navigate",{url:new URL("/?token=1",origin).href})
    const search='document.querySelector(\'input[placeholder="Search metadata"]\')'
    await until(()=>evaluate("!!"+search))
    await evaluate(search+".focus()")
    await send("Input.insertText",{text:"low_stock"})
    const cell='[...document.querySelectorAll("td")].find(e=>e.innerText.trim()==="low_stock")'
    await until(()=>evaluate("!!("+cell+")"))
    await evaluate("("+cell+").click()"); await frames()
    const preview='document.querySelector(\'table[aria-label="Style preview"]\')'
    await until(()=>evaluate("!!"+preview))
    assert.deepEqual(await evaluate("Array.from("+preview+".rows,r=>[...r.cells].map(c=>!!c.style.cssText))"),[
        [false,false,false],[false,true,false],[false,true,false],[false,false,false],[false,false,false]])
    const colors=await evaluate("[1,2].map(i=>getComputedStyle("+preview+".rows[i].cells[1]).backgroundColor)")
    assert.deepEqual(colors,["rgb(255, 227, 206)","rgb(100, 52, 31)"])
    const input='[...document.querySelectorAll("label")].find(el=>el.textContent.includes("CSS declarations"))?.querySelector("textarea")'
    assert.ok(await evaluate("!!("+input+")"),"CSS declarations use a multiline editor")
    await evaluate("("+input+").focus(); ("+input+").select()")
    await send("Input.insertText",{text:"color: light-dark(blue, yellow)"})
    await until(()=>evaluate("getComputedStyle("+preview+".rows[1].cells[1]).color==='rgb(0, 0, 255)'"))
    assert.equal(await evaluate("getComputedStyle("+preview+".rows[2].cells[1]).color"),"rgb(255, 255, 0)")
    console.log("PASS: configuration style, five rows, three columns and both theme previews")
}
