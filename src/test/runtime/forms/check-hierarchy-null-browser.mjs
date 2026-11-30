import assert from "node:assert/strict"

export async function checkHierarchyNullPictures({send,evaluate,until,errors}, origin) {
    await send("Page.navigate",{url:new URL("/hnu-warehouse-flags?token=1",origin).href})
    for (const [name,checked,color] of [["Operations",false,null],["South warehouse",false,"red"],["North warehouse",true,"green"]]) {
        const state = await until(() => evaluate(`(() => {
            const row=[...document.querySelectorAll("tbody tr")].find(tr=>[...tr.cells].some(c=>c.innerText.trim()===${JSON.stringify(name)}))
            const box=row?.querySelector('input[type="checkbox"][aria-label="Verified"]')
            if (!box) return null
            const image=row.querySelector('img[src^="data:image/svg+xml"]')
            return {checked:box.checked, mixed:box.indeterminate, image:image && decodeURIComponent(image.src).match(/fill="(green|red)"/)?.[1]}
        })()`))
        assert.deepEqual(state,{checked,mixed:false,image:color},name)
    }
    assert.deepEqual(errors,[])
    console.log("PASS NULL, false and true in a dynamic-list checkbox and Boolean row picture")
}

export async function checkHierarchyNullGroups({send, evaluate, until, errors}, origin) {
    assert.ok(["localhost","127.0.0.1"].includes(new URL(origin).hostname))
    const open = path => send("Page.navigate", {url:new URL(path+"?token=1",origin).href})
    const button = label => `[...document.querySelectorAll('button')].find(e=>e.offsetWidth && e.innerText.trim()===${JSON.stringify(label)})`
    const wait = async expression => {
        try {return await until(()=>evaluate(expression))}
        catch (error) {throw new Error(expression+"\n"+(await evaluate("document.body.innerText")).slice(-1500)+"\n"+errors.join("\n"),{cause:error})}
    }
    await open("/items")
    await wait(button("Group by")+" !== undefined")
    await wait("[...document.querySelectorAll('table')].some(t=>t.tHead?.innerText.includes('SKU code') && t.tBodies[0]?.rows.length && t.tBodies[0].innerText.trim())")
    await evaluate(button("Group by")+".click()")
    const option = "[...document.querySelectorAll('[role^=menuitem]')].find(e=>e.checkVisibility({visibilityProperty:true}) && e.innerText.trim()==='Item kind')"
    await wait(option+" !== undefined")
    await evaluate(option+".click()")
    const blank = "[...document.querySelectorAll('tr[data-group-row]')].find(e=>e.innerText.trim()==='')"
    await wait(blank+" !== undefined")
    const toggle = "("+blank+").querySelector('[data-hierarchy]')"
    if (await evaluate(toggle+".dataset.hierarchy==='1'")) await evaluate(toggle+".click()")
    await wait("[...document.querySelectorAll('tr[data-group-row]')].some(e=>e.innerText.trim())")
    assert.equal(await evaluate("[...document.querySelectorAll('tr[data-group-row]')].some(e=>/00000000-0000/.test(e.innerText))"),false)
    await evaluate(toggle+".click()")
    await wait("document.querySelectorAll('tr[data-group-row]').length && [...document.querySelectorAll('table')].some(t=>t.querySelector('[data-group-row]') && [...t.rows].some(r=>!r.hasAttribute('data-group-row') && r.querySelector('td') && r.innerText.trim()))")
    for (const [path, marker] of [["/sku-stock","Stock"],["/feature-grouping","Group by"],["/warehouse-setup","Load large pack"]]) {
        await open(path)
        await wait(`location.pathname===${JSON.stringify(path)} && document.body.innerText.includes(${JSON.stringify(marker)}) && !document.body.innerText.includes("Render error")`)
    }
    assert.ok(await evaluate(button("Load small pack")+" !== undefined"))
    assert.deepEqual(errors,[])
    console.log("PASS Items group captions and folder expansion, SKU stock, grouping gallery and both initial setup packs")
}
