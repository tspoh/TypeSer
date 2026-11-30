import assert from "node:assert/strict"

export async function checkWorkspaceControls({send, evaluate, frames, key, until, viewport, errors}, origin) {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
    const open = async (path, extra = {}) => {
        const url = new URL(path, origin)
        url.searchParams.set("token", "2")
        for (const [name, value] of Object.entries(extra)) url.searchParams.set(name, value)
        await send("Page.navigate", {url: url.href})
        await until(() => evaluate("!!document.querySelector('[title*=\"2@localhost\"]')"))
    }
    const button = (selector, title) => `[...document.querySelectorAll(${JSON.stringify(selector)})].findLast(e => e.checkVisibility() && e.textContent.trim() === ${JSON.stringify(title)})`
    const click = async (selector, title) => {
        const target = button(selector, title)
        await until(() => evaluate(`!!(${target}) && !(${target}).disabled`))
        await evaluate(`(${target}).click()`)
    }
    const resetState = async expectedDisabled => {
        await click("button", "All actions")
        const reset = button("[role=menuitem]", "Reset settings")
        await until(() => evaluate(`!!(${reset})`))
        assert.equal(await evaluate(`(${reset}).disabled`), expectedDisabled, "Reset availability before and after changes")
        if (expectedDisabled) await key("Escape", 27)
        else await evaluate(`(${reset}).click()`)
        await until(() => evaluate("!document.querySelector('[role=menu]')"))
    }
    const chooseGrouping = async caption => {
        await click("button", "Group by")
        await click("[role=menuitemcheckbox]", caption)
    }
    await send("Page.enable")
    await send("Network.enable")
    await viewport(1440, 900)
    await open("/goods-expenses")
    const listBar = "document.querySelector('select[aria-label=\"Search column\"]')?.closest('[aria-label=\"Form commands\"]')"
    await until(() => evaluate(`!!(${listBar})?.querySelector('button[title="Open all actions"]')`))
    const widths = await evaluate(`(() => {
        const bar = ${listBar}, box = e => e.getBoundingClientRect()
        const commands = box(bar.firstElementChild.firstElementChild), search = box(bar.querySelector("section"))
        const more = box(bar.querySelector('button[title="Open all actions"]')), row = box(bar)
        return {left:commands.left-row.left, right:row.right-more.right, gap:more.left-search.right,
            room:search.left-box(bar.firstElementChild.lastElementChild).right, top:more.top-commands.top}
    })()`)
    assert.ok(Math.abs(widths.left) < 2 && Math.abs(widths.right) < 2 && widths.gap >= 0 && widths.gap < 9 && widths.room > 25 && Math.abs(widths.top) < 2, JSON.stringify(widths))
    const appTabs = `document.querySelector('[aria-label="Application sections"]')`
    const keyboardTab = async (strip, destination) => {
        await evaluate(`(${strip}).querySelector('[role=tab][aria-selected=true]').focus()`)
        await key("Tab", 9)
        await until(() => evaluate(`(${strip}).querySelector('button[aria-haspopup=menu]').getAttribute('aria-expanded') === 'true' && !!document.activeElement.closest('[role=menu]')`))
        await key("Home", 36)
        if (destination !== "Home") await key("End", 35)
        assert.ok((await evaluate("document.activeElement.innerText")).includes(destination))
        await send("Input.dispatchKeyEvent", {type:"keyDown", key:"Enter", code:"Enter", windowsVirtualKeyCode:13, text:"\r"})
        await send("Input.dispatchKeyEvent", {type:"keyUp", key:"Enter", code:"Enter", windowsVirtualKeyCode:13})
        await until(() => evaluate(`(${strip}).querySelector('[role=tab][aria-selected=true]').innerText.includes(${JSON.stringify(destination)})`))
    }
    await keyboardTab(appTabs, "Home")
    console.log("PASS right-aligned list search and actions, keyboard access to every application tab")
    const ref = process.argv.find(v => v.startsWith("--expense-ref="))?.slice("--expense-ref=".length)
    await open("/goods-expenses", ref ? {open: "", row: ref} : {})
    if (!ref) {
        const cell = `document.querySelector('table:has(thead):has(input[data-row-selection]) tbody tr[aria-rowindex] td:last-child')`
        await until(() => evaluate(`!!(${cell})`))
        await evaluate(`(${cell}).dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`)
    }
    const object = `[...document.querySelectorAll('section')].find(s=>s.querySelector(':scope > header strong')?.textContent.includes('Warehouse document'))`
    await until(() => evaluate(`!!(${object})?.innerText.includes('Read only')`))
    const pages = `(${object}).querySelector('[role=tablist]').parentElement`
    const geometry = () => evaluate(`(() => {
        const obj = ${object}, pages = ${pages}, tabs = ${appTabs}
        const box = e => e.getBoundingClientRect()
        const bar = [...obj.querySelectorAll('[aria-label="Form commands"]')].find(e=>[...e.querySelectorAll('button')].some(b=>b.innerText.trim()==='Print'))
        const print = box([...bar.querySelectorAll('button')].find(b=>b.innerText.trim()==='Print'))
        const more = box(bar.querySelector('button[title="Open all actions"]'))
        return {form:box(pages.querySelector('[role=tab]')).height, app:box(tabs.querySelector('[role=tab]')).height,
            edge:parseFloat(getComputedStyle(document.querySelector('[class*=navigationPanel]')).borderInlineEndWidth),
            right:box(bar).right-more.right, top:more.top-print.top,
            stripHeights:[box(pages).height,box(tabs).height], allowed:!bar.querySelector('button[title="Open all actions"]').disabled}
    })()`)
    const desktop = await geometry()
    assert.ok(Math.abs(desktop.form-desktop.app) < 1 && desktop.stripHeights.every(h=>Math.abs(h-desktop.form) < 1) && desktop.edge===0, JSON.stringify(desktop))
    assert.ok(desktop.allowed && Math.abs(desktop.top) < 1 && Math.abs(desktop.right) < 2, JSON.stringify(desktop))
    await keyboardTab(pages, "Attachments")
    await viewport(390,844)
    await frames()
    const phone = await geometry()
    assert.ok(phone.allowed && Math.abs(phone.top) < 1 && Math.abs(phone.right) < 2, "Phone read-only actions "+JSON.stringify(phone))
    console.log("PASS read-only expense toolbar and equal tab heights, desktop and phone", desktop, phone)
    await viewport(1440,900)
    await open("/item-kind-properties")
    const assignments = `[...document.querySelectorAll('table')].find(t=>t.tHead?.innerText.includes('Assignment name'))`
    const grouped = `(${assignments})?.querySelector('tr[data-group-row]')`
    const flat = `(${assignments})?.getAttribute('role') === 'grid' && !!(${assignments}).querySelector('tr[aria-rowindex]')`
    await until(() => evaluate(`!!(${grouped})`))
    await click("button","Group by")
    assert.equal(await evaluate(`(${button("[role=menuitemcheckbox]", "Item kind")}).getAttribute('aria-checked')`), "true")
    await key("Escape",27)
    await resetState(true)
    await evaluate(`(${grouped}).querySelector('[data-hierarchy]').click()`)
    await until(() => evaluate(`!!(${assignments}).querySelector('tr[aria-level="2"]:not([data-group-row])')`))
    await chooseGrouping("Flat list")
    await until(() => evaluate(flat))
    await open("/item-kind-properties")
    await until(() => evaluate(flat))
    await resetState(false)
    await until(() => evaluate(`!!(${grouped})`))
    await resetState(true)
    console.log("PASS default Item kind groups, expandable assignments, persisted Flat list and Reset settings")
    await open("/feature-grouping")
    await until(() => evaluate("!![...document.querySelectorAll('table')].find(t=>t.tHead?.innerText.includes('Item name'))"))
    await resetState(true)
    await chooseGrouping("Item kind")
    await until(() => evaluate("!!document.querySelector('table:has(thead) tr[data-group-row]')"))
    await click("button","Columns")
    await click("[role=menuitemcheckbox]","SKU code")
    const codeColumn = "[...document.querySelectorAll('th')].some(h=>h.checkVisibility() && h.innerText.trim().startsWith('SKU code'))"
    await until(() => evaluate("!("+codeColumn+")"))
    await open("/feature-grouping")
    await until(() => evaluate("!!document.querySelector('table:has(thead) tr[data-group-row]')"))
    assert.equal(await evaluate(codeColumn),false)
    await resetState(false)
    await until(() => evaluate("[...document.querySelectorAll('table[role=grid]')].some(t=>t.tHead?.innerText.includes('Item name') && !!t.querySelector('tbody tr[aria-rowindex]'))"))
    assert.equal(await evaluate(codeColumn),true)
    await resetState(true)
    console.log("PASS grouping showcase restores its flat default and hidden column")
    await open("/feature-grant-paths")
    const documents = `[...document.querySelectorAll('table')].find(t=>t.tHead?.innerText.includes('Document number'))`
    const destinationColumn = `[...(${documents}).tHead.rows[0].cells].some(c=>c.innerText.includes('To warehouse'))`
    const settingsKeys = "Object.keys(localStorage).filter(key => key.startsWith('r1.browser-form-settings.v1:')).sort()"
    await until(() => evaluate(`!!(${documents})?.querySelector('tbody tr[aria-rowindex]')`))
    const persisted = await evaluate(settingsKeys)
    await click("button","Columns")
    await click("[role=menuitemcheckbox]","To warehouse")
    await until(() => evaluate("!(" + destinationColumn + ")"))
    await resetState(false)
    await until(() => evaluate(destinationColumn))
    assert.deepEqual(await evaluate(settingsKeys), persisted)
    console.log("PASS current-session reset on a table without a settings identity")
    assert.deepEqual(errors,[])
}
