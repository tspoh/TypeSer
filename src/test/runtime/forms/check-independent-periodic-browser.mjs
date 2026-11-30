import assert from "node:assert/strict"

export async function checkIndependentPeriodicBrowser({send,evaluate,frames,until,key}, origin) {
    const item = "IPR-browser-" + Date.now()
    const body = () => evaluate("document.body.innerText")
    const goto = async (route) => {
        await send("Page.navigate",{url:origin + "/" + route + "?token=1"})
        await until(() => evaluate("document.readyState === 'complete' && document.body.innerText.trim().length > 0"))
    }
    const dialog = "[...document.querySelectorAll('section')].findLast(s => s.querySelector(':scope > header') && s.querySelector('button[aria-label=\"Save and close\"]'))"
    const clickButton = async (name) => {
        const clicked = await evaluate(`(() => {const button=[...document.querySelectorAll('button')].reverse().find(b=>b.offsetWidth && (b.innerText.trim()===${JSON.stringify(name)} || b.getAttribute('aria-label')===${JSON.stringify(name)}));button?.click();return !!button})()`)
        assert.ok(clicked, "Button " + name)
        await frames()
    }
    const create = async () => {
        await until(()=>evaluate("document.querySelector('button[title^=Create]') && !document.body.innerText.includes('Loading data')"))
        await evaluate("document.querySelector('button[title^=Create]').click()")
        await until(()=>evaluate(`!!(${dialog})`))
        assert.deepEqual(await evaluate(`[...(${dialog}).querySelectorAll('input[aria-labelledby]')].map(x=>document.getElementById(x.getAttribute('aria-labelledby')).textContent)`),["Period","Price","Item"])
    }
    const field = async (name, value) => {
        if (name === "Period") {
            assert.ok(await evaluate(`(()=>{const e=(${dialog}).querySelector('input[type=datetime-local]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`))
        } else {
            await evaluate(`(()=>{const e=[...(${dialog}).querySelectorAll('input[aria-labelledby]')].find(x=>document.getElementById(x.getAttribute('aria-labelledby')).textContent===${JSON.stringify(name)});e.focus();e.select()})()`)
            await send("Input.insertText",{text:value})
        }
        await key("Tab",9)
    }
    const write = async (date, price) => {
        await create()
        await field("Period", date)
        await field("Price", price)
        await field("Item", item)
        await clickButton("Save and close")
    }
    const rows = `[...document.querySelectorAll('tr,[role=row]')].filter(x=>x.innerText.includes(${JSON.stringify(item)}))`
    const waitRows = async count => {
        try { await until(()=>evaluate(`(${rows}).length === ${count} && !(${dialog})`)) }
        catch (error) { throw new Error("Expected " + count + " rows. " + (await body()).slice(-1100),{cause:error}) }
    }
    await goto("ipr-day")
    try {await until(()=>evaluate("!!document.querySelector('button[title^=Create]')"))}
    catch (error) {throw new Error("IPR day fixture did not open: "+(await body()).slice(-650),{cause:error})}

    const validation = await evaluate(`(async () => {
        const resources = performance.getEntriesByType("resource").map(e=>e.name)
        const model = await import(resources.find(name=>decodeURI(name).includes("/sites/app$/md.tsx")))
        const metadataUrl = resources.find(name=>name.includes("/metadata/metadata.ts"))
        const md = await import(metadataUrl)
        const {validateIndependentInfoRegister$} = await import(new URL("independent-info-register.ts",metadataUrl).href)
        const {period$,item$,price$} = model.ipr_day.fields_$
        function error(periodicity,fields,totals=false,name="probe") {
            class Probe extends md.md_independent_info_register {}
            Object.defineProperties(Probe,{name$:{value:name},periodicity$:{value:periodicity},
                enable_totals_slice_first$:{value:totals}, enable_totals_slice_last$:{value:false}})
            try { validateIndependentInfoRegister$(Probe,fields); return "" } catch(e) {return e.message}
        }
        const p=md.sys_info_register_periodicity
        const nonstandard = Object.create(price$)
        Object.defineProperty(nonstandard,"name$",{value:"period$"})
        const nonTemporal = Object.create(period$)
        Object.defineProperty(nonTemporal,"value_type$",{value:md.sys_integer})
        return [error(undefined,[item$]), error(p.day$,[period$,price$]), error(undefined,[]),
            error(undefined,[period$,item$]), error(p.month$,[item$]), error(p.recorder_position$,[period$]),
            error(undefined,[item$],true), error(p.year$,[nonstandard]), error(p.day$,[nonTemporal]),
            error(p.day$,[period$,item$],false,"app_web_socket")]
    })()`)
    assert.deepEqual(validation.slice(0,2), ["",""])
    for (const [i,match] of [/dimension/,/Period/,/Period/,/calendar periodicity/,/totals/,/standard temporal/,/standard temporal/,/nonperiodic/].entries()) {
        assert.match(validation[i+2],match)
    }
    await write("2040-05-02T17:40", "111")
    await waitRows(1)
    await write("2040-05-04T08:10", "444")
    await waitRows(2)
    await write("2040-05-04T22:20", "888")
    await until(async()=>/key is already in use/i.test(await body()))
    await clickButton("OK")
    await evaluate(`(${dialog}).querySelector('button[aria-label="Close form"]').click()`)
    await frames()
    if (await evaluate("document.body.innerText.includes('Discard changes') || document.body.innerText.includes('Save changes')")) {
        const no = await evaluate("[...document.querySelectorAll('button')].some(b=>b.offsetWidth && b.innerText.trim()==='No')")
        await clickButton(no ? "No" : "Yes")
    }
    await waitRows(2)
    await evaluate(`(()=>{const cell=(${rows}).find(x=>x.innerText.includes("111")).querySelector("td");cell.click();cell.dispatchEvent(new MouseEvent("dblclick",{bubbles:true,detail:2}))})()`)
    await until(()=>evaluate(`!!(${dialog})`))
    const normalized = await evaluate(`(${dialog}).querySelector('input[type=datetime-local]').value`)
    assert.match(normalized,/^2040-05-02T00:00/, "Stored period in the editor")
    await field("Period","2040-05-03T13:14")
    await field("Price","333")
    await clickButton("Save and close")
    await waitRows(2)
    await until(()=>evaluate(`(${rows}).some(x=>x.innerText.includes("333"))`))
    const prices = await evaluate(`(async () => {
        const url = performance.getEntriesByType("resource").find(e => decodeURI(e.name).includes("/sites/app$/md.tsx")).name
        const {ipr_day} = await import(url)
        const filter = {item$: ${JSON.stringify(item)}}
        const at = new Date("2040-05-03T00:00:00Z")
        const last = await ipr_day.slice_last_$(at, filter)
        const {sys_register_boundary} = await import(performance.getEntriesByType("resource").find(e => e.name.includes("/metadata/metadata.ts")).name)
        const bound = sys_register_boundary.adjust_value$({period$:at,recorder$:null,inclusive$:false})
        const next = await ipr_day.slice_first_$(bound, filter)
        const exclusive = await ipr_day.slice_first_$(at, filter, false)
        return [last.length, next.length, last[0] instanceof ipr_day, last[0].period$.toISOString(), last[0].price$, next[0].price$, exclusive[0].price$]
    })()`)
    assert.deepEqual(prices,[1,1,true,"2040-05-03T00:00:00.000Z",333,444,444])
    await goto("ipr-history")
    await until(()=>evaluate(`(${rows}).length === 2`))
    const historical = await evaluate(`(${rows}).map(row => row.innerText)`)
    assert.match(historical[0], /333/)
    assert.match(historical[1], /444/)
    await goto("ipr-day")
    await waitRows(2)
    for (const remaining of [1,0]) {
        await evaluate(`(${rows})[0].querySelector('td,[role=gridcell]').click()`)
        await key("Delete",46)
        await until(async()=>/Delete the selected register record/i.test(await body()))
        await clickButton("Yes")
        await waitRows(remaining)
    }
    console.log("PASS register list, temporal editor, normalized key, duplicate, move, typed managers, both historical Dynamic Views and delete")
}

export async function checkIndependentPeriodicConfigurator({send, evaluate, frames, until, key}, origin) {
    const cell = name => `[...document.querySelectorAll('td')].find(e => e.innerText.trim() === ${JSON.stringify(name)})`
    const control = name => `[...document.querySelectorAll('label')].find(e => e.innerText.split('\\n')[0] === ${JSON.stringify(name)})`
    const displayed = name => `(()=>{const l=${control(name)};return l?.querySelector('input')?.value || l?.querySelector('button[aria-haspopup=dialog]')?.innerText})()`
    const totals = ["Enable totals slice first", "Enable totals slice last"]
    const text = () => evaluate("document.body.innerText")
    const choose = async (name, option) => {
        await evaluate(control(name) + ".querySelector('button[title=\"Open drop-down list\"]').click()")
        await until(() => evaluate("!!document.querySelector('[role=option]')"))
        const options = await evaluate("[...document.querySelectorAll('[role=option]')].map(e => e.innerText.trim())")
        assert.ok(options.includes(option), String(options))
        await evaluate(`[...document.querySelectorAll('[role=option]')].find(e => e.innerText.trim() === ${JSON.stringify(option)}).click()`)
        await frames()
        return options
    }
    async function openRegister() {
        await send("Page.navigate", {url:origin + "/?token=1"})
        await until(() => evaluate(`!!document.querySelector('input[placeholder="Search metadata"]')`))
        await evaluate(`document.querySelector('input[placeholder="Search metadata"]').focus()`)
        await send("Input.insertText", {text:"ipr_second"})
        await until(() => evaluate("!!" + cell("ipr_second")))
        await evaluate(cell("ipr_second") + ".click()")
        await until(() => evaluate(displayed("Periodicity")))
    }
    async function openPeriod(valueType) {
        await evaluate(`(()=>{const e=document.querySelector('input[placeholder="Search metadata"]');e.focus();e.select()})()`)
        await key("Backspace", 8)
        await until(() => evaluate("!!" + cell("ipr_day")))
        await evaluate(cell("ipr_second") + ".querySelector('[data-hierarchy]').click()")
        await frames()
        await evaluate(`(()=>{let e=${cell("ipr_second")}; while(e && e.scrollHeight <= e.clientHeight+20) e=e.parentElement; if(e) e.scrollTop+=85})()`)
        await until(() => evaluate("!!" + cell("Standard Fields")))
        await evaluate(cell("Standard Fields") + ".querySelector('[data-hierarchy]').click()")
        const field = cell("period: " + valueType)
        await until(() => evaluate("!!" + field))
        await evaluate(field + ".scrollIntoView({block:'center'})")
        await frames()
        await evaluate(field + ".click()")
        await until(() => evaluate("!!" + control("Value type")))
    }
    async function confirmResult(button, success) {
        await evaluate(`document.querySelector('button[title="${button}"]').click()`)
        try { await until(async () => (await text()).includes(success) || (await text()).includes(button + " failed")) }
        catch (error) { throw new Error(button + " result: " + (await text()).slice(-750), {cause:error}) }
        assert.ok((await text()).includes(success), (await text()).slice(-700))
        await evaluate(`[...document.querySelectorAll('button')].find(e => e.offsetWidth && e.innerText.trim() === 'OK').click()`)
        await frames()
    }
    for (const [initial, next, oldType, newType] of [
        ["Second", "Quarter", "Timestamp", "Calendar date"],
        ["Quarter", "Second", "Calendar date", "Timestamp"],
    ]) {
        await openRegister()
        assert.equal(await evaluate(displayed("Periodicity")), initial)
        const options = await choose("Periodicity", "Nonperiodic")
        assert.deepEqual(options, ["Nonperiodic", "Second", "Day", "Month", "Quarter", "Year"])
        for (const name of totals) {
            assert.deepEqual(await evaluate(`(()=>{const e=${control(name)}.querySelector('input');return [e.disabled,e.checked]})()`), [true,false])
        }
        await choose("Periodicity", next)
        for (const name of totals) {
            assert.equal(await evaluate(control(name) + ".querySelector('input').disabled"), false)
            await evaluate(control(name) + ".querySelector('input').click()")
        }
        await openPeriod(oldType)
        const types = await choose("Value type", newType)
        assert.ok(types.includes("Timestamp") && types.includes("Calendar date"))
        await confirmResult("Save to TS", "Save to TS completed")
        await openRegister()
        assert.equal(await evaluate(displayed("Periodicity")), next)
        await until(() => evaluate(`document.querySelector('button[title="Save Sites"]:enabled') !== null`))
        await confirmResult("Save Sites", "Site files recreated")
    }
    await openRegister()
    assert.equal(await evaluate(displayed("Periodicity")), "Second")
    for (const name of totals) assert.equal(await evaluate(control(name) + ".querySelector('input').checked"), true)
    await openPeriod("Timestamp")
    console.log("PASS configurator period and totals, temporal standard field, Save to TS, Save Sites and reload")
}
