import assert from "node:assert/strict"
import {stringMaskSlots$, formatStringMask$, parseStringMask$, editStringMask$} from "../../../platform/ui/field/field-input/string-input-mask.ts"

function check$() {
    const mask$ = "(999) 999-9999"
    assert.equal(stringMaskSlots$(mask$), 10)
    assert.throws(() => stringMaskSlots$("###"))
    assert.throws(() => stringMaskSlots$("+1 (999)"))
    assert.equal(formatStringMask$(mask$, "2125550199"), "(212) 555-0199")
    assert.equal(parseStringMask$(mask$, "(212) 555-0199"), "2125550199")
    assert.equal(parseStringMask$(mask$, "2125550199"), "2125550199")
    assert.equal(parseStringMask$(mask$, ""), "")
    assert.equal(formatStringMask$(mask$, "legacy-bad"), "legacy-bad", "Invalid stored data is never silently rewritten")
    assert.equal(formatStringMask$(mask$, "12125550199"), "12125550199", "Legacy overflow is not truncated")
    for (const invalid$ of ["212555019", "12125550199", "+1 (212) 555-0199", "abc2125550199", "２１２５５５０１９９", "212-555-0199", "(212)555-0199"]) {
        assert.equal(parseStringMask$(mask$, invalid$), undefined, invalid$)
    }
    let state$ = {text$: "", caret$: 0}
    for (const char$ of "2125550199") state$ = editStringMask$(mask$, state$.text$, state$.caret$, state$.caret$, char$)
    assert.equal(state$.text$, "(212) 555-0199")
    assert.equal(state$.caret$, 14)
    assert.deepEqual(editStringMask$(mask$, state$.text$, 6, 9, "646"), {text$: "(212) 646-0199", caret$: 10})
    assert.deepEqual(editStringMask$(mask$, state$.text$, 6, 6, "", "backward"), {text$: "(215) 550-199", caret$: 3})
    assert.deepEqual(editStringMask$(mask$, state$.text$, 9, 9, "", "forward"), {text$: "(212) 555-199", caret$: 10})
    assert.equal(editStringMask$(mask$, state$.text$, 0, 14, "(646) 555-0123").text$, "(646) 555-0123")
    const overflow$ = editStringMask$(mask$, state$.text$, 14, 14, "8")
    assert.equal(overflow$.text$, state$.text$)
    assert.equal(overflow$.rejected$, true)
    for (const invalid$ of ["+12125550199", "abc2125550199", "212-555-0199", "(212)555-0199", "12125550199"]) {
        const rejected$ = editStringMask$(mask$, state$.text$, 0, 14, invalid$)
        assert.equal(rejected$.text$, state$.text$)
        assert.equal(rejected$.rejected$, true)
    }
    assert.deepEqual(editStringMask$(mask$, state$.text$, 4, 4, ")"), {text$: state$.text$, caret$: 5})
    assert.equal(editStringMask$(mask$, state$.text$, 6, 6, ")").rejected$, true)
    assert.equal(editStringMask$(mask$, state$.text$, 6, 6, "x").rejected$, true)
    assert.equal(editStringMask$(mask$, state$.text$, 0, 14, "").text$, "")
    assert.equal(editStringMask$(mask$, "abc", 0, 3, "212555019").text$, "(212) 555-019")
    for (let length$ = 1; length$ <= 10; length$++) {
        const digits$ = "0123456789".slice(0, length$)
        assert.equal(parseStringMask$(mask$, formatStringMask$(mask$, digits$), false), digits$)
    }
    assert.equal(formatStringMask$("99/99", "0123"), "01/23")
    console.log("PASS mask parser/formatter, incremental input, selected replacement, separator deletion, strict paste, overflow, empty, partial and alternate mask")
}
check$()
