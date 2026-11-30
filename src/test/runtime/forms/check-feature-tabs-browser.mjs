import assert from "node:assert/strict"

export async function checkFeatureTabs({send,evaluate,frames,key,until,viewport,errors},origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    const expr = (fn, ...args) => "(" + fn.toString() + ")(..." + JSON.stringify(args) + ")"
    const tab = name => [...document.querySelectorAll('[role=tab]')].find(b => b.textContent.trim() === name && !b.closest("[inert]"))
    const wait = async (fn, ...args) => {
        const condition = expr(fn,...args)
        try { await until(() => evaluate("Boolean(" + condition + ")")) }
        catch (cause) {
            throw new Error(condition + "\n" + await evaluate("location.href + ' ' + [...document.querySelectorAll('[role=tab][aria-selected=true]')].map(b => b.textContent)") + "\n" + errors.join("\n"), {cause})
        }
    }
    const selected = (caption,index) => wait((caption,index) => {
        const values = new URL(location.href).searchParams.getAll("tab")
        return (index === 0 ? values.length === 0 : values.length === 1 && values[0] === String(index)) &&
            [...document.querySelectorAll('[role=tab][aria-selected=true]')].some(b => b.textContent.trim() === caption && !b.closest("[inert]"))
    },caption,index)
    const navigate = (route,query) => send("Page.navigate",{url:new URL(route + "?token=2" + query,origin).href})
    const clickTab = async caption => {
        await wait(tab,caption)
        await evaluate(expr(tab,caption) + ".click()")
        await frames()
    }
    await send("Page.enable")
    await viewport(1440,900)
    for (const [route,index,caption] of [
        ["/feature-dashboard",2,"Composite keys"], ["/feature-mcp",1,"Retry a delivery"],
        ["/feature-notifications",1,"Event journal"], ["/feature-lists",7,"Lists"],
        ["/feature-reactive",2,"Menus"], ["/feature-text",5,"Validation"],
    ]) {
        await navigate(route,"&tab=" + index)
        await selected(caption,index)
    }
    for (const value of ["","&tab=0","&tab=-1","&tab=x","&tab=6","&tab=1&tab=2"]) {
        await navigate("/feature-text",value)
        await selected("Markdown",0)
    }
    await navigate("/feature-text","&tab=02&fixture=a&fixture=b#sample")
    await selected("Dates",2)
    await clickTab("Numbers")
    await selected("Numbers",3)
    const length = await evaluate("history.length")
    await clickTab("Numbers")
    assert.equal(await evaluate("history.length"),length,"Reselecting the current tab leaves history alone")
    await clickTab("Markdown")
    await selected("Markdown",0)
    assert.deepEqual(await evaluate("Array.from(new URLSearchParams(location.search))"),[["token","2"],["fixture","a"],["fixture","b"]])
    assert.equal(await evaluate("location.hash"),"#sample")
    await evaluate("history.back()"); await selected("Numbers",3)
    await evaluate("history.back()"); await selected("Dates",2)
    await evaluate("history.forward()"); await selected("Numbers",3)
    const loadedAt = await evaluate("performance.timeOrigin")
    await send("Page.reload")
    await wait(stamp => performance.timeOrigin !== stamp,loadedAt)
    await selected("Numbers",3)
    await clickTab("Home")
    await wait(() => location.pathname === "/home" && !new URL(location.href).searchParams.has("tab"))
    await evaluate(`[...document.querySelectorAll('[aria-label="Application sections"] [role=tab]')].find(b=>b.textContent.includes('Inputs, Markdown')).click()`)
    await selected("Numbers",3)
    await navigate("/feature-reactive","&tab=1")
    await selected("Edit and preview",1)
    const nestedHistory = await evaluate("history.length")
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open preview' && !b.closest('[inert]')).click()")
    await selected("Preview",1)
    assert.equal(await evaluate("history.length"),nestedHistory,"The nested Write/Preview group keeps its own state")
    await viewport(390,844)
    await evaluate(expr(tab,"Edit and preview") + ".closest('[role=tablist]').parentElement.querySelector('button[aria-haspopup=menu]').click()")
    await wait(() => !!document.querySelector('[role=menu] [role=menuitem]'))
    await evaluate("[...document.querySelector('[role=menu]').querySelectorAll('button')].find(b=>b.textContent.trim()==='Menus').click()")
    await selected("Menus",2)
    await viewport(1440,900)
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Release actions' && !b.closest('[inert]')).focus()")
    await key("PageUp",33,1)
    await selected("Edit and preview",1)
    assert.deepEqual(errors,[])
    console.log("PASS all six feature routes, zero and invalid indices, overflow and keyboard selection, reload, back/forward, query context, retained forms and nested tabs")
}
