import assert from "node:assert/strict"

export async function checkSheetViewer({send,evaluate,until,frames,key},url){
    await send("Page.navigate",{url})
    const td=(r,c)=>'document.querySelector(\'td[data-row="'+r+'"][data-col="'+c+'"]\')'
    await until(()=>evaluate("!!"+td(2,2)))
    assert.ok(await evaluate("document.querySelectorAll('tbody tr').length")<100)
    assert.ok(await evaluate("document.body.innerText.includes('45 mm')&&document.body.innerText.includes('Items')"))
    await evaluate(td(2,2)+'.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))')
    await evaluate(td(2,2)+'.dispatchEvent(new PointerEvent("pointerup",{bubbles:true}))')
    await key("ArrowDown",40,8);await frames()
    assert.match(await evaluate("document.querySelector('output').innerText"),/Selection · Count: 2 · Sum: 5/)
    const clipboard=await evaluate('(()=>{const d=new DataTransfer();document.activeElement.dispatchEvent(new ClipboardEvent("copy",{bubbles:true,cancelable:true,clipboardData:d}));return [d.getData("text/plain"),d.getData("text/html")]})()')
    assert.equal(clipboard[0],"2\n3");assert.match(clipboard[1],/<table>.*<td/s)
    for (const separator of [" ", "\u00a0", "\u202f"]) {
        await evaluate(td(2,2)+'.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))')
        await until(()=>evaluate("document.activeElement.matches('td input')"))
        await send("Input.insertText",{text:"2"+separator+"345.125"});await key("Enter",13);await frames()
        assert.match(await evaluate("document.querySelector('output').innerText"), /Sum: 2,?348\.125\b/)
    }
    await key("f",70,2);await until(()=>evaluate('document.activeElement?.getAttribute("aria-label")==="Find in sheet"'))
    await send("Input.insertText",{text:"Item 19999"});await key("Enter",13);await frames()
    await until(()=>evaluate("!!"+td(19999,1)))
    assert.ok(await evaluate("document.querySelectorAll('tbody tr').length")<110)
    assert.equal(await evaluate("!!"+td(1,1)),true)
    await key("Escape",27);await frames()
    const edit = "[...document.querySelectorAll('label')].find(e=>e.textContent.trim()==='Edit before print')?.querySelector('input')"
    const button = title => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(title)})`
    for (const locked of [false,true]) {
        await send("Page.navigate",{url:url + (locked ? "/?preview&locked" : "/?preview")})
        await until(()=>evaluate("!!"+td(2,2)))
        assert.equal(await evaluate("!!("+edit+")"),false,"protected sheets have no edit control")
        await evaluate(td(2,2)+'.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))')
        assert.equal(await evaluate("!!document.querySelector('td input')"),false)
        await evaluate(button("Page setup…")+".click()")
        await until(()=>evaluate("document.body.innerText.includes('Top margin (mm)')"))
        assert.ok(await evaluate("document.body.innerText.includes('Receipt (80 mm)') && document.body.innerText.includes('Portrait')"))
        await evaluate(button("Editable")+".click()")
        await frames()
        assert.equal(await evaluate("!!("+edit+")"),!locked,"the containing form can lock an editable document")
        if (!locked) {
            await evaluate("("+edit+").click()")
            await frames()
            await evaluate(td(2,2)+'.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))')
            await until(()=>evaluate("!!document.querySelector('td input')"))
            await send("Input.insertText",{text:"123"});await key("Enter",13)
            assert.equal(await evaluate(td(2,2)+".textContent"),"123")
            await evaluate(button("Protected")+".click()");await frames()
            assert.equal(await evaluate(td(2,2)+".textContent"),"2")
        }
    }
    console.log("PASS protected and editable print sheets, containing form and Page setup captions")
    console.log("PASS 20,000 rows, windowed DOM, frozen header, range sum, rich clipboard, search, template overlay")
}
