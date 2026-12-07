import assert from "node:assert/strict"

export async function checkChoiceUnionBrowser({send, evaluate, key, until, errors}, origin) {
    assert.match(origin, /^http:\/\/localhost:\d+$/)
    await send("Page.navigate", {url: new URL("/702?token=1", origin).href})
    const field = "[...document.querySelectorAll('label')].find(e=>e.firstElementChild?.textContent.trim()==='Dependent' && e.offsetWidth)?.querySelector('input')"
    const result = "[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.trim()==='Болт М8')"
    await until(() => evaluate("!!(" + field + ") && !(" + field + ").disabled"))
    for (const [text, enter] of [["ART-42", true], ["болт ART-42", false]]) {
        await evaluate("(" + field + ").focus(); (" + field + ").select()")
        await send("Input.insertText", {text})
        await until(() => evaluate("!!(" + result + ")"))
        if (enter) await key("Enter", 13)
        else await evaluate("(" + result + ").click()")
        await until(() => evaluate("(" + field + ").value === 'Болт М8' && !(" + result + ")"))
    }
    assert.deepEqual(errors, [])
    console.log("PASS p1 FieldInput: Enter and dropdown accept a search-only article with a different presentation")
}
