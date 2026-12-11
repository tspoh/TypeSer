import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import {fileURLToPath} from "node:url"

export async function checkTableFillCheckBrowser({send, url, evaluate, key, frames, until, viewport, errors}) {
    await viewport(1280, 820)
    await send("Page.navigate", {url: url + "/?grid=fill-check"})
    const grid = "gridForm.items$.Grid$"
    const table = grid + ".elementRef$.current"
    await until(async () => {
        if (errors.length) throw Error("Browser errors on fill-check: " + errors.join("\n"))
        return evaluate("!!window.gridForm?.items$.Grid$?.elementRef$?.current?.tFoot")
    })

    // 1. Seed errors across: existing visible row (row 1), offscreen row (row 50), cross-row duplicate (row 2 & row 55),
    //    bulk-updated row (row 40), and a programmatically hidden required column (Skip$, visible$=false) on row 3.
    await evaluate(`(() => {
        const rows = [...gridForm.rows$]
        rows[0].label$ = ""
        rows[2].skip$ = ""
        rows[39].typed$ = ""
        rows[49].typed$ = ""
        rows[54].label$ = "L2"
        window.fillCheckRows = {r1: rows[0], r3: rows[2], r40: rows[39], r50: rows[49], r55: rows[54]}
        window.fillCheckAcceptedCount = 0
    })()`)
    await frames()

    // 2. accept_$() must be blocked by whole-table fill-check and show all errors in Messages with row/column context.
    assert.equal(await evaluate("gridForm.accept_$()"), false, "Whole-table fill-check must block accept_$()")
    await frames()
    assert.equal(await evaluate("window.fillCheckAcceptedCount"), 0, "before_accept$ must not run when table cells are invalid")
    const messages = await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].map(b => b.textContent.trim())`)
    assert.ok(messages.length >= 5, "Expected errors for existing, hidden, bulk-updated, offscreen, and duplicate rows: " + JSON.stringify(messages))
    assert.ok(messages.some(m => m.includes("row 1") && m.includes("Label")), "Row 1 missing Label reported: " + JSON.stringify(messages))
    assert.ok(messages.some(m => m.includes("row 3") && m.includes("Skipped")), "Row 3 hidden Skipped reported: " + JSON.stringify(messages))
    assert.ok(messages.some(m => m.includes("row 40") && m.includes("Typed")), "Row 40 bulk-updated Typed reported: " + JSON.stringify(messages))
    assert.ok(messages.some(m => m.includes("row 50") && m.includes("Typed")), "Row 50 offscreen Typed reported: " + JSON.stringify(messages))
    assert.ok(messages.some(m => m.includes("row 55") && m.includes('Duplicate label "L2"')), "Row 55 cross-row duplicate reported: " + JSON.stringify(messages))

    // 3. Visible invalid cell on row 1 has data-invalid-cell="1".
    assert.ok(await evaluate(`!!${table}.tBodies[0].querySelector('[data-invalid-cell="1"]')`), "Visible invalid cell must be marked")

    // 4. Clicking message for hidden column (row 3, Skipped) activates row 3 WITHOUT unhiding Skip$ (visible$ stays false).
    await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].find(b => b.textContent.includes('row 3') && b.textContent.includes('Skipped')).click()`)
    await frames()
    assert.equal(await evaluate("gridForm.items$.Skip$.visible$"), false, "Clicking hidden-column message must NOT unhide visible$ = false column")
    assert.equal(await evaluate("gridForm.items$.Grid$.current_data$ === window.fillCheckRows.r3"), true, "Hidden-column message must still activate target row")

    // 5. Clicking message for offscreen row 50 scrolls table to row 50, activates it, marks invalid cell, and focuses inline editor.
    await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].find(b => b.textContent.includes('row 50') && b.textContent.includes('Typed')).click()`)
    await until(() => evaluate(`gridForm.items$.Grid$.current_data$ === window.fillCheckRows.r50 && ${table}.parentElement.scrollTop > 200 && gridForm.items$.Grid$.editing_$() && ${table}.contains(document.activeElement) && document.activeElement?.tagName === 'INPUT'`))
    assert.ok(await evaluate(`!!${table}.tBodies[0].querySelector('[data-invalid-cell="1"]')`), "Scrolled-in offscreen invalid cell must pick up invalid marker")

    // 6. Editing the cell inline clears mark_active$ for that cell immediately.
    await send("Input.insertText", {text: "T50-fixed"})
    await frames()
    await key("Enter", 13)
    const afterEditInfo = await evaluate(`({
        typed: window.fillCheckRows.r50.typed$,
        editing: gridForm.items$.Grid$.editing_$(),
        activeItem: gridForm.layout_states_$.active_item$?.name$,
        hasErr: gridForm.has_active_table_cell_error_$(gridForm.items$.Grid$, window.fillCheckRows.r50, gridForm.items$.Typed$),
    })`)
    assert.equal(afterEditInfo.typed, "T50-fixed", "Inline edit must commit value: " + JSON.stringify(afterEditInfo))
    assert.equal(afterEditInfo.hasErr, false,
        "Editing a marked cell must clear its active mark: " + JSON.stringify(afterEditInfo))

    // 7. Reordering/sorting rows keeps error identity anchored to the exact Row<R> reference (updates live row number).
    await evaluate(`(() => {
        window.fillCheckRows.r55.move(-54)
        gridForm.Form$.update_$()
    })()`)
    await frames()
    const afterSortMessages = await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].map(b => b.textContent.trim())`)
    assert.ok(afterSortMessages.some(m => m.includes("row 1") && m.includes('Duplicate label "L2"')),
        "Row<R> identity must survive reordering and update displayed row number: " + JSON.stringify(afterSortMessages))

    // 8. Deleting a row with an active error prunes its message cleanly (both interactive delete_row_$ and programmatic delete).
    await evaluate("window._delRes = window.fillCheckRows.r55.delete(); gridForm.items$.Grid$.update_$(); gridForm.doRender_$()")
    await frames()
    const afterDeleteMessages = await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].map(b => b.textContent.trim())`)
    assert.ok(!afterDeleteMessages.some(m => m.includes('Duplicate label "L2"')),
        "Deleting an invalid row must clear its fill-check message: " + JSON.stringify({delRes: await evaluate("window._delRes"), found: await evaluate("!!gridForm.rows$.getById(window.fillCheckRows.r55.id)"), msgs: afterDeleteMessages}))

    // 9. New row, copied row, and attr_field descriptor error fail fill-check; raw string field name throws.
    await evaluate(`(() => {
        window.fillCheckRows.r1.label$ = "L1-fixed"
        window.fillCheckRows.r3.skip$ = "S3-fixed"
        window.fillCheckRows.r40.typed$ = "T40-fixed"
        const added = gridForm.rows$.addLast({label$: "", typed$: "BAD_ATTR", skip$: "S-new", quantity$: 1, tag$: "Tag-new"})
        const copied = gridForm.rows$.addLast({label$: "L-copy", typed$: "", skip$: "S-copy", quantity$: 2, tag$: "Tag-copy"})
        window.addedAndCopied = [added, copied]
    })()`)
    await frames()
    assert.equal(await evaluate("gridForm.accept_$()"), false, "New, copied, and attr_field-flagged rows must block accept_$()")
    await frames()
    const attrMsgs = await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].map(b => b.textContent.trim())`)
    assert.ok(attrMsgs.some(m => m.includes("Typed") && m.includes("Attr-field error")),
        "attr_field descriptor must address Typed column: " + JSON.stringify(attrMsgs))

    const rawRejected = await evaluate(`(async () => {
        gridForm.parameters$.testRawStringError = true
        try { await gridForm.check_filling_$(); return false }
        catch (err) { return /table column item, metadata field descriptor, or typed row path/.test(String(err)) }
        finally { gridForm.parameters$.testRawStringError = false }
    })()`)
    assert.equal(rawRejected, true, "Raw string field name in report_table_error_$ must be rejected")

    // 10. REV-11 + REV-14: unmounted table message clears pending_table_focus_$ after retries exhaust (not blocking init_focus_$)
    //     and deleting all invalid rows hides Messages instead of leaving an empty pane.
    await evaluate(`(() => {
        window.addedAndCopied[0].label$ = "L-new-ok"
        window.addedAndCopied[0].typed$ = "T-new-ok"
        window.addedAndCopied[1].typed$ = "T-copy-ok"
        gridForm.items$.HiddenTab$.visible$ = false
        gridForm.Form$.update_$()
        window.hiddenBadRow = gridForm.hidden_rows$.addLast({label$: "", typed$: "ok", skip$: "ok", quantity$: 1})
    })()`)
    await frames()
    assert.equal(await evaluate("gridForm.items$.HiddenGrid$.focus_fill_check_cell_$ === undefined"), true,
        "HiddenGrid$ inside hidden tab must be unmounted")
    assert.equal(await evaluate("gridForm.check_filling_$()"), false, "Invalid row in unmounted tab table must fail fill-check")
    await frames(); await frames(); await frames()
    assert.equal(await evaluate("gridForm.fill_check_state_$.pending_table_focus_$ === undefined"), true,
        "Exhausting focus retries for a hidden/unmounted table must clear pending_table_focus_$ (REV-14)")
    await evaluate("gridForm.init_focus_$(gridForm.items$.Note$)")
    await until(() => evaluate("gridForm.layout_states_$.active_item$ === gridForm.items$.Note$"))
    assert.ok(await evaluate(`!!document.querySelector('section[aria-label="Messages"]')`), "Messages pane must open for unmounted tab error")
    await evaluate(`window.hiddenBadRow.delete(); gridForm.Form$.update_$()`)
    await frames()
    assert.equal(await evaluate(`document.querySelector('section[aria-label="Messages"]')`), null,
        "Deleting all invalid rows of an unmounted table must hide the empty Messages pane")

    // 10b. REV-13: toggling Grid$.visible$ (true -> false -> true) must re-register focus_fill_check_cell_$ cleanly.
    await evaluate(`(() => {
        gridForm.items$.Grid$.visible$ = false
        gridForm.Form$.update_$()
    })()`)
    await frames()
    assert.equal(await evaluate("gridForm.items$.Grid$.focus_fill_check_cell_$ === undefined"), true,
        "Hiding Grid$ must unregister focus_fill_check_cell_$")
    await evaluate(`(() => {
        gridForm.items$.Grid$.visible$ = true
        window.fillCheckRows.r1.label$ = ""
        gridForm.Form$.update_$()
    })()`)
    await frames()
    assert.equal(await evaluate("typeof gridForm.items$.Grid$.focus_fill_check_cell_$ === 'function'"), true,
        "Re-showing Grid$ must re-register focus_fill_check_cell_$ (REV-13)")
    assert.equal(await evaluate("gridForm.check_filling_$()"), false)
    await until(() => evaluate(`gridForm.items$.Grid$.current_data$ === window.fillCheckRows.r1 && gridForm.items$.Grid$.editing_$() && ${table}?.contains(document.activeElement) && document.activeElement?.tagName === 'INPUT'`))
    await send("Input.insertText", {text: "L1-after-toggle"})
    await frames()
    await key("Enter", 13)
    assert.equal(await evaluate("window.fillCheckRows.r1.label$"), "L1-after-toggle")

    // 11. REV-05: clicking a message for a table on an inactive tab switches tabs, waits for exposure, and focuses the inline cell editor.
    await evaluate(`(() => {
        gridForm.items$.HiddenTab$.visible$ = true
        gridForm.items$.MainTab$.active$ = true
        gridForm.Form$.update_$()
        window.hiddenBadRow2 = gridForm.hidden_rows$.addLast({label$: "", typed$: "ok", skip$: "ok", quantity$: 1})
    })()`)
    await frames()
    assert.equal(await evaluate("gridForm.check_filling_$()"), false)
    await frames()
    await evaluate(`gridForm.items$.MainTab$.active$ = true; gridForm.Form$.update_$()`)
    await frames()
    assert.equal(await evaluate("gridForm.items$.MainTab$.active$ === true && gridForm.items$.HiddenTab$.active$ === false"), true,
        "MainTab$ must be active before clicking hidden-tab error")
    await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].find(b => b.textContent.includes('Hidden Lines')).click()`)
    const hiddenTable = "gridForm.items$.HiddenGrid$.elementRef$.current"
    await until(() => evaluate(`gridForm.items$.HiddenTab$.active$ === true && gridForm.items$.HiddenGrid$.current_data$ === window.hiddenBadRow2 && gridForm.items$.HiddenGrid$.editing_$() && ${hiddenTable}?.contains(document.activeElement) && document.activeElement?.tagName === 'INPUT'`))
    assert.ok(await evaluate(`!!${hiddenTable}.tBodies[0].querySelector('[data-invalid-cell="1"]')`),
        "Revealed hidden-tab table cell must carry invalid marker")
    await send("Input.insertText", {text: "Fixed-in-tab"})
    await frames()
    await key("Enter", 13)
    assert.equal(await evaluate("window.hiddenBadRow2.label$"), "Fixed-in-tab")

    // 12. POST208-08: empty required field inside an in_cell$ column group must mark the group cell
    //     with both data-invalid-cell="1" and aria-invalid="true" even after scrolling in, and clear on repair.
    await evaluate(`(() => {
        gridForm.items$.MainTab$.active$ = true
        gridForm.Form$.update_$()
        window.inCellBadRow = [...gridForm.rows$][48]
        window.inCellBadRow.tag$ = ""
    })()`)
    await frames()
    assert.equal(await evaluate("gridForm.accept_$()"), false, "Missing required field inside in_cell$ group must fail accept_$()")
    await frames()
    assert.ok(await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].some(b => b.textContent.includes('row 49') && b.textContent.includes('Tag'))`),
        "Messages must report row 49 Tag inside in_cell$ group")
    await evaluate(`[...document.querySelectorAll('section[aria-label="Messages"] button[data-addressed]')].find(b => b.textContent.includes('row 49') && b.textContent.includes('Tag')).click()`)
    await until(() => evaluate(`gridForm.items$.Grid$.current_data$ === window.inCellBadRow && !!${table}.tBodies[0].querySelector('[data-column-layout="in-cell"] [data-invalid-cell="1"][aria-invalid="true"]')`))
    await evaluate(`(() => {
        window.inCellBadRow.tag$ = "Tag49-fixed"
        gridForm.clear_fill_check_messages_for_table_cell_$(gridForm.items$.Grid$, window.inCellBadRow, gridForm.items$.InCellTag$)
    })()`)
    await frames()
    assert.equal(await evaluate(`!!${table}.tBodies[0].querySelector('[data-column-layout="in-cell"] [data-invalid-cell="1"]')`), false,
        "Repairing empty field inside in_cell$ group must clear data-invalid-cell")
    assert.equal(await evaluate(`!!${table}.tBodies[0].querySelector('[data-column-layout="in-cell"] [aria-invalid="true"]')`), false,
        "Repairing empty field inside in_cell$ group must clear aria-invalid")

    assert.equal(await evaluate("gridForm.accept_$()"), true, "Fixing all invalid table cells must allow accept_$() to succeed")
    assert.equal(await evaluate("window.fillCheckAcceptedCount"), 1)
    assert.deepEqual(errors, [])
    console.log("PASS whole-table fill-check validation (existing/offscreen/hidden-col/hidden-tab/unmounted-prune/typed-field/raw-reject/duplicate/sort/delete/new/copy) in Chromium")
}

export async function checkThemeScopePortalBrowser({send, url, evaluate, key, frames, until, viewport, errors}) {
    await viewport(1280, 820)
    await send("Page.navigate", {url: url + "/?grid=theme-scope"})
    await until(() => evaluate("!!window.themeForm?.items$?.Choice$?.elementRef$?.current"))
    await frames()

    // 1. theme_class_name$ applies scope class to form viewport/window WITHOUT disabling auto-layout.
    const hostInfo = await evaluate(`(() => {
        const host = document.querySelector('[data-form-host]')
        const win = host.closest('section')
        const style = getComputedStyle(host)
        return {
            hasThemeOnHost: host.classList.contains('custom-portal-theme'),
            hasThemeOnWindow: win.classList.contains('custom-portal-theme'),
            accent: style.getPropertyValue('--ts-portal-accent').trim(),
            display: style.display,
            paddingTop: parseFloat(style.paddingTop),
        }
    })()`)
    assert.equal(hostInfo.hasThemeOnHost, true, "Form viewport must receive theme_class_name$")
    assert.equal(hostInfo.hasThemeOnWindow, true, "Floating window must receive theme_class_name$")
    assert.equal(hostInfo.accent, "rgb(98, 76, 54)", "CSS custom properties must resolve on form host")
    assert.equal(hostInfo.display, "flex", "theme_class_name$ must NOT disable automatic flex layout")
    assert.ok(hostInfo.paddingTop > 0, "theme_class_name$ must NOT strip automatic groupContentStyle$ padding")

    // 2. DropDownPortal$ (menu) inherits theme_class_name$.
    await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Theme menu')).click()`)
    await until(() => evaluate("!!document.querySelector('[role=menu]')"))
    const menuTheme = await evaluate(`(() => {
        const menu = document.querySelector('[role=menu]')
        return {hasClass: menu.classList.contains('custom-portal-theme'), accent: getComputedStyle(menu).getPropertyValue('--ts-portal-accent').trim()}
    })()`)
    assert.deepEqual(menuTheme, {hasClass: true, accent: "rgb(98, 76, 54)"}, "DropDownPortal$ must receive OverlayThemeScope$ class and CSS vars")
    await key("Escape", 27)
    await frames()

    // 3. fieldDropList inherits theme_class_name$.
    await evaluate(`themeForm.items$.Choice$.coverRef$.current.querySelector('button[aria-label*="list"], button[title*="list"], button').click()`)
    await until(() => evaluate("!!document.querySelector('[role=listbox]')"))
    const dropListTheme = await evaluate(`(() => {
        const list = document.querySelector('[role=listbox]').closest('.custom-portal-theme')
        return {found: !!list, accent: list ? getComputedStyle(list).getPropertyValue('--ts-portal-accent').trim() : ''}
    })()`)
    assert.deepEqual(dropListTheme, {found: true, accent: "rgb(98, 76, 54)"}, "fieldDropList portal must receive theme_class_name$")
    await key("Escape", 27)
    await frames()

    // 4. fieldValidationBalloon inherits theme_class_name$.
    assert.equal(await evaluate("themeForm.check_filling_$()"), false)
    await until(() => evaluate("!!document.querySelector('aside[role=alert]')"))
    const balloonTheme = await evaluate(`(() => {
        const aside = document.querySelector('aside[role=alert]')
        return {hasClass: aside.classList.contains('custom-portal-theme'), accent: getComputedStyle(aside).getPropertyValue('--ts-portal-accent').trim()}
    })()`)
    assert.deepEqual(balloonTheme, {hasClass: true, accent: "rgb(98, 76, 54)"}, "fieldValidationBalloon portal must receive theme_class_name$")

    // 5. Mobile/narrow <dialog> (fieldChoicePanel) inherits theme_class_name$ while keeping native top-layer <dialog>.
    await viewport(390, 844)
    await frames()
    await evaluate(`themeForm.items$.Choice$.coverRef$.current.querySelector('button').click()`)
    await until(() => evaluate("!!document.querySelector('dialog[open]')"))
    const dialogTheme = await evaluate(`(() => {
        const dialog = document.querySelector('dialog[open]')
        return {open: dialog.open, hasClass: dialog.classList.contains('custom-portal-theme'), accent: getComputedStyle(dialog).getPropertyValue('--ts-portal-accent').trim()}
    })()`)
    assert.deepEqual(dialogTheme, {open: true, hasClass: true, accent: "rgb(98, 76, 54)"}, "fieldChoicePanel <dialog> must receive theme_class_name$ in top layer")
    await viewport(1280, 820)
    assert.deepEqual(errors, [])
    console.log("PASS OverlayThemeScope$ / theme_class_name$ propagation across portals without disabling auto-layout in Chromium")
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const runner = fileURLToPath(new URL("./check-form-layout-browser.mjs", import.meta.url))
    const result = spawnSync(process.execPath, [runner, "--table-fill-check"], {stdio: "inherit"})
    process.exit(result.status ?? 1)
}
