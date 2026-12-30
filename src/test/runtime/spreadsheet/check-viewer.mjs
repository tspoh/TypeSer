import path from "node:path"
import {copyFileSync,existsSync,mkdtempSync,rmSync,writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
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
    const dir=process.env.SKD_EVIDENCE_DIR
    const size=(width,height)=>send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false})
    const snap=async name=>{
        await frames()
        if(dir) writeFileSync(path.join(dir,name+".png"),Buffer.from((await send("Page.captureScreenshot",{format:"png"})).data,"base64"))
    }
    // Hit the rendered control with real pointer events. A covering element
    // must fail the test even if the underlying DOM node can receive focus.
    async function mouse(expr, count=1) {
        const point=await evaluate(`(()=>{
            const el=${expr}, box=el.getBoundingClientRect()
            const x=box.left+box.width/2, y=box.top+box.height/2
            return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null
        })()`)
        assert(point,"Covered or clipped control: "+expr)
        await send("Input.dispatchMouseEvent",{type:"mouseMoved",...point})
        for(let clickCount=1; clickCount<=count; clickCount++){
            for(const type of ["mousePressed","mouseReleased"]){
                await send("Input.dispatchMouseEvent",{type,button:"left",clickCount,...point})
            }
        }
        await frames()
    }
    const nodes='Array.from(document.getElementsByTagName("button")).filter(b=>b.hasAttribute("data-level"))'
    const at=r=>nodes+'.find(b=>b.parentElement.parentElement.dataset.outlineRow==="'+r+'")'
    const rowIds=()=>evaluate('Array.from(document.getElementsByTagName("td")).filter(t=>t.dataset.col==="1").map(t=>+t.dataset.row)')
    const inspect=async name=>{
        await frames()
        const geometry=await evaluate(nodes+`.map(b=>{
            const h=b.parentElement.parentElement,t=h.parentElement.getElementsByTagName("td")[0]
            const btn=b.getBoundingClientRect(),cell=t.getBoundingClientRect()
            return {row:+h.dataset.outlineRow,level:+b.dataset.level,x:btn.left,delta:Math.abs(btn.y+btn.height/2-cell.y-cell.height/2)}
        })`)
        assert(geometry.length>0)
        assert(geometry.every(g=>g.delta<1.1),JSON.stringify(geometry))
        console.log("alignment",name,geometry.length,"buttons, max px",Math.max(...geometry.map(g=>g.delta)),geometry[0].row,geometry.at(-1).row)
        return geometry
    }
    await size(1280,720)
    for(const mode of ["flat","noGroups","outline"]){
        await send("Page.navigate",{url:url+"/?stock&"+mode})
        await until(()=>evaluate('!!'+td(9,2)+' && document.body.innerText.includes("Stock by category")'))
        await frames()
        assert.equal((await rowIds()).length,9)
        if(mode!=="outline"){
            assert.equal(await evaluate(nodes+".length"),0)
            assert.equal(await evaluate(td(2,1)+'.parentElement.cells.length'),2)
            await snap("ordinary-"+mode)
            continue
        }
        const tree=await inspect("ordinary")
        assert.deepEqual(tree.map(t=>t.row),[2,3,5,7,8])
        assert(tree[1].x>tree[0].x)
        await snap("ordinary-open")
        for(const [width,height] of [[1280,720],[1700,940]]){
            await size(width,height)
            if (width!==1280) {
                await send("Page.reload")
                await until(()=>evaluate('!!'+td(9,2)+' && document.body.innerText.includes("Stock by category")'))
            }
            await inspect("ordinary-"+width)
            const capture=name=>snap("ordinary-"+name+(width===1280?"":"-large"))
            for(const keyboard of [false,true]){
                for(const [n,expected] of [[1,[1,2,7]],[2,[1,2,3,5,7,8]],[3,[1,2,3,4,5,6,7,8,9]]]){
                    const target=button(String(n))
                    if(keyboard){
                        await evaluate(target+".focus()")
                        await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,text:"\r"})
                        await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13})
                        await frames()
                        assert(await evaluate("document.activeElement==="+target))
                    }else await mouse(target)
                    assert.deepEqual(await rowIds(),expected)
                    if(!keyboard) await capture("level-"+n)
                }
            }
            await evaluate(at(3)+'.focus()')
            await key("ArrowLeft",37);await frames()
            assert.deepEqual(await rowIds(),[1,2,3,5,6,7,8,9])
            await key("ArrowRight",39);await frames()
            assert.equal((await rowIds()).length,9)
            await mouse(at(3))
            assert.deepEqual(await rowIds(),[1,2,3,5,6,7,8,9])
            await capture("child")
            await mouse(at(2))
            assert.deepEqual(await rowIds(),[1,2,7,8,9])
            assert.equal(await evaluate(nodes+'.length'),3)
            await capture("parent")
            await mouse(at(2))
            assert.equal(await evaluate(at(3)+'.getAttribute("aria-expanded")'),"false")
            assert.equal(await evaluate(at(8)+'.getAttribute("aria-expanded")'),"true")
            await capture("reopen")
            await mouse(at(3))
            await mouse(td(4,1),2)
            await until(()=>evaluate('document.body.innerText.includes("Cable · item card")'))
            await capture("item")
            await mouse(button("Back"))
            assert.deepEqual(await rowIds(),[1,2,3,4,5,6,7,8,9])
            const downloads=mkdtempSync(path.join(tmpdir(),"viewer-download-"))
            try {
                await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:downloads})
                await mouse(button("Download ▾"))
                await mouse(button("Excel (.xlsx)"))
                const file=path.join(downloads,"Stock by category.xlsx")
                await until(()=>existsSync(file))
                if(dir) copyFileSync(file,path.join(dir,"ordinary-"+width+".xlsx"))
            } finally {
                rmSync(downloads,{recursive:true,force:true})
            }
            console.log("PASS mouse and Enter levels 3/6/9, focus, nodes, Cable, Back, Excel",width,height)
        }
    }
    await size(1280,720)
    await send("Page.navigate",{url:url+"/?tree"})
    await until(()=>evaluate('!!'+td(2,2)+' && document.body.innerText.includes("Department") || !!('+at(2)+') && document.body.innerText.includes("Item 2")'))
    const view=`(()=>{let v=document.getElementsByTagName("table")[0];while(v&&getComputedStyle(v).overflowY!=="auto")v=v.parentElement;return v})()`
    const firstTree=await inspect("long-start")
    const left=firstTree[0].x
    const top=await evaluate(td(1,1)+'.getBoundingClientRect().top')
    await snap("long-start")
    for(const [step,fraction] of [["middle",.5],["end",1]]){
        await evaluate(`(()=>{const v=${view};v.scrollTo(135,v.scrollHeight*${fraction})})()`)
        await until(async()=>(await rowIds()).at(-1)>=(step==="middle"?9500:20000))
        assert((await rowIds()).length<100)
        assert(Math.abs((await evaluate(td(1,1)+'.getBoundingClientRect().top'))-top)<1)
        const measured=await inspect("long-"+step)
        assert(measured.every(g=>Math.abs(g.x-left-17*(g.level-1))<1))
        await snap("long-"+step)
        if(step==="middle"){
            const middle=measured[Math.floor(measured.length/2)].row
            await mouse(at(middle))
            await inspect("long-folded")
            await size(1540,900)
            await inspect("long-resized")
            await snap("long-resized")
        }
    }
    console.log("PASS ordinary stock, child and parent, local Back, variable heights, sticky rail, resize")
}
