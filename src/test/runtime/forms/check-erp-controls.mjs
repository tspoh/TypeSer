import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import path from "node:path"
import {fileURLToPath} from "node:url"

export async function checkErpControlsBrowser({send, evaluate, frames, key, until, viewport, errors}, url) {
    await viewport(1280, 1150)
    await send("Page.navigate", {url})
    const wait = async (expression, label) => {
        try { await until(() => evaluate(expression)) }
        catch (error) { throw new Error(label + ": " + expression + "\n" + errors.join("\n"), {cause: error}) }
    }
    await wait("!!document.getElementById('erp-mode')", "open control form")
    const run = (fn, ...args) => evaluate("(" + fn.toString() + ")(..." + JSON.stringify(args) + ")")
    const setValue = async (selector, value) => {
        await run((selector, value) => {
            const element = document.querySelector(selector)
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value").set.call(element, value)
            element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", {bubbles: true}))
        }, selector, value)
        await frames()
    }
    const click = async selector => { await run(selector => document.querySelector(selector).click(), selector); await frames() }
    const id = name => "document.getElementById('erp-" + name + "')"
    const text = name => evaluate(id(name) + ".textContent.trim()")
    const check = async (expression, label) => assert.ok(await evaluate(expression), label)
    const radio = await run(() => {
        const group = document.querySelector("#erp-mode")
        return [group.dataset.variant, getComputedStyle(group).gridTemplateColumns.split(" ").length,
            document.querySelector("#erp-confirmed").getAttribute("aria-orientation"), document.querySelectorAll("#erp-confirmed input").length,
            [...document.querySelectorAll("#erp-locked input")].every(input => input.disabled)]
    })
    assert.deepEqual(radio, ["tumbler", 2, "vertical", 2, true])
    await check("[...document.querySelectorAll('#erp-status label')].some(e => e.textContent.includes('Active'))", "application enum presentations")
    if (new URL(url).searchParams.has("erp")) {
        await check("document.querySelectorAll('#erp-sys input').length === 30", "system enumeration")
        const uuidState = () => run(() => {
            const rows = [...erpFixture.rows$]
            return [document.querySelector("#erp-uuid-choice").value,
                [...document.querySelectorAll("#erp-uuid-radio input")].map(input => input.checked),
                erpFixture.external_id$, erpFixture.modified$, erpFixture.message$,
                rows.map(row => row.related$.ref_guid_$)]
        })
        const north = "550e8400-e29b-41d4-a716-446655440000", south = "660e8400-e29b-41d4-a716-446655440000"
        const choose = async label => {
            await evaluate(id("uuid-choice") + ".focus()")
            await key("ArrowDown", 40, 1)
            await wait("document.querySelectorAll('[role=option]').length === 2", "open UUID choices")
            await run(label => [...document.querySelectorAll("[role=option]")].find(el => el.textContent.trim() === label).click(), label)
            await frames()
        }
        const initial = await uuidState(), links = initial[5]
        assert.equal(links.length, 3)
        assert.equal(links[0], links[1])
        assert.notEqual(links[0], links[2])
        assert.deepEqual(initial, ["North", [true,false], north, false, "", links])
        await choose("North")
        assert.deepEqual(await uuidState(), ["North", [true,false], north, false, "!", links])
        await choose("South")
        assert.deepEqual(await uuidState(), ["South", [false,true], south, true, "!!", [links[2], links[2], links[2]]])
        await click("#erp-uuid-radio input")
        assert.deepEqual((await uuidState()).slice(0,3), ["North", [true,false], north])
        await evaluate("document.querySelector('#erp-uuid-radio input').focus()")
        await key("ArrowRight", 39)
        assert.deepEqual((await uuidState()).slice(0,3), ["South", [false,true], south])
        console.log("PASS UUID choice confirmation, two dependent rows, canonical caption and radio selection by mouse and keyboard")
    }
    await click("#erp-mode label:first-child input")
    await evaluate("document.querySelector('#erp-mode input').focus()")
    await key("ArrowRight", 39)
    assert.equal(await text("feedback"), "gross modified")
    await key("Enter", 13)
    await check("document.querySelectorAll('#erp-mode input')[1].checked", "keyboard selection")
    console.log("PASS radio sources, tumbler, keyboard, read-only, on_change and modified")

    const period = await text("period")
    await click('[aria-label="Previous period"]')
    assert.notEqual(await text("period"), period)
    await click('[aria-label="Next period"]')
    assert.equal(await text("period"), period)
    await click('[aria-label="Choose period"]')
    const dialog = "dialog[open]"
    assert.equal(await evaluate("document.querySelectorAll('dialog[open] select option').length"), 30)
    await setValue(dialog + " select", "29")
    await click(dialog + " footer button:first-child")
    assert.notEqual(await text("period"), period)
    await click("#erp-period")
    await setValue(dialog + " select", "5")
    await setValue(dialog + " label:nth-of-type(2) input", "2026-05-20")
    await click(dialog + " footer button")
    assert.equal(await text("period"), "Q2 2026")
    await click('[aria-label="Next period"]')
    assert.equal(await text("period"), "Q3 2026")
    await click("#erp-period")
    await setValue(dialog + " select", "0")
    await setValue(dialog + " label:nth-last-of-type(2) input", "2026-06-01")
    await setValue(dialog + " label:last-of-type input", "2026-05-31")
    await check("!!document.querySelector('dialog[open] [role=alert]') && document.querySelector('dialog[open] footer button').disabled", "reversed range")
    await setValue(dialog + " label:last-of-type input", "2026-06-12")
    await click(dialog + " footer button")
    assert.equal(await text("period"), "2026-06-01 — 2026-06-12")
    await click("#erp-period")
    await key("Escape", 27)
    await check("!document.querySelector('dialog[open]')", "Escape cancels period")
    await click('[aria-label="Clear period"]')
    assert.equal(await text("period"), "Empty period")
    console.log("PASS period navigation, all presets, custom dates, validation, Escape and clear")

    const links = await run(() => [...document.querySelectorAll('a')].filter(a => ["Net price", "Tax <10%>"].includes(a.textContent)).map(a =>
        [a.textContent, getComputedStyle(a).color, getComputedStyle(a).fontStyle, getComputedStyle(a).fontWeight, a.childElementCount]))
    assert.equal(links.length, 2)
    assert.notEqual(links[0][1], links[1][1])
    assert.ok(Number(links[0][3]) >= 600)
    assert.equal(links[1][2], "italic")
    assert.equal(links[1][4], 0)
    await click('a[href$="/prices"]')
    assert.equal(await text("feedback"), "Price /prices")
    await click('a[href$="/tax"]')
    assert.equal(await text("feedback"), "Tax /tax")
    await check(id("comment") + ".placeholder === ''", "floating caption at rest")
    await evaluate(id("comment") + ".focus()")
    await frames()
    await check(id("comment") + ".placeholder === 'Enter comment'", "floating caption on focus")
    await check("document.getElementById(" + id("comment") + ".getAttribute('aria-describedby')).textContent === 'Appears on the invoice'", "inline accessible hint")
    if (new URL(url).searchParams.has("erp")) {
        const width = () => run(() => {
            const label = document.querySelector("#erp-comment").closest("label")
            return (label.closest("[data-extended-tooltip-placement]") ?? label).getBoundingClientRect().width
        })
        const withHint = await width()
        await evaluate("erpFixture.items$.Text$.extended_tooltip$ = ''; erpFixture.items$.Text$.input_hint$ = 'Cannot load property definition'")
        await wait("!document.getElementById('erp-comment').closest('[data-extended-tooltip-placement]') && document.getElementById('erp-comment').placeholder === 'Cannot load property definition'", "reactive system-style error hint")
        assert.ok(Math.abs(await width() - withHint) <= 1, "field width remains stable when help changes")
    }
    await evaluate("document.querySelector('[data-extended-tooltip-placement=button] button[popovertarget]').focus()")
    await click('[data-extended-tooltip-placement="button"] button[popovertarget]')
    await check("document.querySelector('[role=tooltip]:popover-open')?.textContent === 'Approval status'", "popover hint")
    await key("Escape", 27)
    await check(id("password") + ".type === 'password' && " + id("password") + ".autocomplete === 'current-password'", "native password")
    await evaluate(id("password") + ".focus()")
    await key("F4", 115)
    await check("!document.querySelector('[role=listbox]') && !" + id("password") + ".closest('label').querySelector('[data-field-drop-list-button]')", "password suppresses choice")
    assert.equal(await text("masked"), "••••••••")
    console.log("PASS formatted segments and individual link events, hints, accessible tooltip, password")

    const table = 'table[aria-label="Ledger"]'
    await check("!document.querySelector('table[aria-label=Ledger]').innerText.includes('sample-value')", "password hidden throughout grid")
    const cellState = () => run(table => {
        const grid = document.querySelector(table)
        return [...grid.tBodies[0].rows].filter(r => r.querySelector("td[data-fixed]")).map(r =>
            [r.cells[2].textContent.trim(), !!r.querySelector("[data-negative]")])
    }, table)
    assert.deepEqual(await cellState(), [["••••••••", true], ["••••••••", false], ["••••••••", false]])
    for (const [value, negative] of [["-1", true], ["0", false], ["1", false]]) {
        await evaluate(id("amount") + ".focus()")
        if (value === "0") {
            await key("-", 189)
            await evaluate(id("amount") + ".select()")
            await key("0", 48)
        } else if (value === "1") {
            await evaluate(id("amount") + ".select()")
            await key("1", 49)
        }
        assert.equal(await evaluate(id("amount") + ".dataset.negative === '1'"), negative, "number draft " + value)
        await key("Enter", 13)
        await wait("(" + id("total") + ".dataset.negative === '1') === " + negative + " && Number(" + id("total") + ".textContent) === " + value, "numeric label " + value)
        assert.equal(await evaluate("!!document.querySelector('table[aria-label=Ledger] tfoot [data-negative]')"), negative, "footer " + value)
    }

    const geometry = () => run(table => {
        const grid = document.querySelector(table)
        const row = [...grid.tBodies[0].rows].find(r => r.querySelector("[data-fixed]"))
        const cells = group => [...group.cells].map(c => {
            const side = c.dataset.fixed
            return side ? [side, parseFloat(getComputedStyle(c)[side]), c.dataset.fixedEdge ?? "", getComputedStyle(c).position] : null
        })
        return {head: cells(grid.tHead.rows[0]), body: cells(row), foot: cells(grid.tFoot.rows[0]),
            widths: [...grid.tHead.rows[0].cells].map(c => c.getBoundingClientRect().width)}
    }, table)
    function assertGeometry(g) {
        assert.deepEqual(g.head, g.body)
        assert.deepEqual(g.head, g.foot)
        assert.deepEqual(g.head.slice(0, 4).map(c => c?.[0] ?? null), ["left", "left", "left", null])
        assert.equal(g.head[0][1], 0)
        assert.ok(Math.abs(g.head[1][1] - g.widths[0]) <= 1)
        assert.ok(Math.abs(g.head[2][1] - g.widths[0] - g.widths[1]) <= 1)
        assert.deepEqual(g.head.slice(0, 3).map(c => c[2]), ["", "", "1"])
        assert.equal(g.head[4][0], "right")
        assert.equal(g.head[4][2], "1")
        assert.ok(Math.abs(g.head[4][1] - g.widths.slice(5).reduce((a, b) => a + b, 0)) <= 1)
        assert.ok(g.head.filter(Boolean).every(c => c[3] === "sticky"))
    }
    const before = await geometry()
    assertGeometry(before)
    await run(table => document.querySelector(table).focus(), table)
    await frames()
    const [x, y] = await run(table => {
        const handle = document.querySelector(table + ' [role=separator]')
        handle.scrollIntoView({block: "center", inline: "nearest"})
        const r = handle.getBoundingClientRect()
        const x = r.x + r.width / 2, y = r.y + r.height / 2
        return [x, y]
    }, table)
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", x, y})
    await send("Input.dispatchMouseEvent", {type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1})
    await send("Input.dispatchMouseEvent", {type: "mouseMoved", x: x + 36, y, button: "left", buttons: 1, clickCount: 1})
    await frames()
    await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: x + 36, y, button: "left", clickCount: 1})
    await frames()
    const after = await geometry()
    assertGeometry(after)
    assert.ok(Math.abs(after.head[2][1] - before.head[2][1]) >= 2, "offset follows resized preceding column")
    const scrolled = await run(table => {
        const grid = document.querySelector(table), viewport = grid.parentElement
        viewport.scrollLeft = 0
        const x = () => [...grid.tHead.rows[0].cells].map(c => c.getBoundingClientRect().left)
        const initial = x()
        viewport.scrollLeft = 80
        return {delta: viewport.scrollLeft, initial, current: x()}
    }, table)
    assert.ok(scrolled.delta > 0, "lab grid overflows horizontally")
    assert.equal(scrolled.current[3], scrolled.initial[3] - scrolled.delta)
    for (const index of [0, 1, 2, 4, 5]) assert.equal(scrolled.current[index], scrolled.initial[index], "pinned header " + index)
    assert.deepEqual(errors, [])
    console.log("PASS negative drafts, labels, rows and footer; sticky selection, column group and resize across head/body/footer")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL("./check-form-layout-browser.mjs", import.meta.url)),
        "--erp-controls", ...process.argv.slice(2)], {stdio: "inherit", windowsHide: true})
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
}
