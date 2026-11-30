import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'

export async function checkSpreadsheetBrowser({send,evaluate,frames,until,key,viewport,errors},origin){
    const directory=process.argv.find(s=>s.startsWith('--output='))?.slice(9)
    if(directory)await mkdir(directory,{recursive:true})
    await viewport(1280,900)
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`
        window.__sheetRequests=0;window.__lastSheetRequest=performance.now();
        const request=window.fetch;window.fetch=async function(...args){window.__sheetRequests++;try{return await request.apply(this,args)}finally{window.__sheetRequests--;window.__lastSheetRequest=performance.now()}};
        if(window!==parent)window.print=()=>{parent.__printResult={html:document.documentElement.outerHTML,ready:[...document.images].every(i=>i.complete&&i.naturalWidth>0)};dispatchEvent(new Event('afterprint'))};
        const original=URL.createObjectURL;URL.createObjectURL=function(blob){window.__lastBlob=blob;return original.call(URL,blob)};
    `})
    const has=text=>evaluate('document.body?.innerText.includes('+JSON.stringify(text)+')??false')
    const idle=()=>until(()=>evaluate('!window.__sheetRequests && performance.now()-(window.__lastSheetRequest??0)>400'))
    const go=async(route,guest=false)=>{await idle();const url=new URL(route,origin);url.searchParams.set('token','1');if(guest)url.searchParams.set('by_user','<undefined>');await send('Page.navigate',{url:url.href})}
    const element=(label,scope='document')=>'Array.from('+scope+'.querySelectorAll("button,[role=menuitem]")).findLast(el=>el.offsetWidth&&el.innerText.trim()==='+JSON.stringify(label)+')'
    const press=async(label,scope='document')=>{const expr=element(label,scope);try{await until(()=>evaluate('!!('+expr+')&&!('+expr+').disabled'))}catch{throw Error('Missing enabled '+label+' · '+(await evaluate('document.body.innerText')).slice(-550))};await evaluate('('+expr+').click()');await frames()}
    const waitText=async label=>{try{await until(()=>has(label))}catch{throw Error('Missing text '+label+' · '+(await evaluate('document.body.innerText')).slice(-1000))}}
    const preview="document.querySelector('section[class*=preview]')"
    const previewHas=text=>evaluate("("+preview+")?.innerText.includes("+JSON.stringify(text)+")??false")
    async function journal(route,title,expected,guest=false){await go(route,guest);await waitText(expected);await press('Print');await press(title);await until(()=>previewHas(title));await idle()}
    async function cellClick(expr,count=1,modifiers=0){await evaluate('('+expr+').scrollIntoView({block:"center",inline:"nearest"})');await frames();const box=await evaluate('('+expr+').getBoundingClientRect().toJSON()')
        for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x:box.x+box.width/2,y:box.y+box.height/2,button:'left',clickCount:count,modifiers});await frames()}
    const kinds=[['goods-receipts','Goods receipt note','NTH000001'],['goods-expenses','Goods issue note','NTH000002'],['warehouse-transfers','Warehouse transfer note','TBW000001'],['warehouse-audits','Warehouse audit sheet','NTH000003']]
    for(const guest of [false,true])for(const [route,title,code] of kinds){
        await journal(route,title,code,guest)
        assert.equal(await evaluate("!!("+preview+").querySelector('img[src^=\"data:image/svg\"]')"),true)
        assert.equal(await evaluate("!!("+element('Template…',preview)+")"),!guest)
        console.log('PASS journal',route,guest?'visitor':'administrator')
        await go(route,guest);await waitText(code)
        const tc="Array.from(document.querySelectorAll('tbody td')).find(td=>td.innerText.trim()==="+JSON.stringify(code)+")"
        await cellClick(tc,2);await until(()=>has('Document number'));await press('Print');await press(title)
        await until(()=>previewHas(code));console.log('PASS card',route,guest?'visitor':'administrator')
    }
    await journal(...kinds[0])
    assert.equal(await previewHas('Edit before print'),false)
    const cell=preview+".querySelector('td[data-row=\"1\"][data-col=\"2\"]')"
    const original=await evaluate("("+cell+").textContent")
    await cellClick(cell,2)
    assert.equal(await evaluate("!!("+cell+").querySelector('input')"),false,"protected receipt cells stay read-only")
    await press('Download ▾',preview);await press('Excel (.xlsx)',preview)
    await until(()=>evaluate("!!window.__lastBlob"))
    if(directory){const bytes=await evaluate('window.__lastBlob.arrayBuffer().then(buffer=>Array.from(new Uint8Array(buffer)))');await writeFile(path.join(directory,'live-receipt.xlsx'),Buffer.from(bytes))}
    await press('Print',preview);await until(()=>evaluate('!!window.__printResult'))
    assert.equal(await evaluate('window.__printResult.ready'),true);assert.ok(original && (await evaluate('window.__printResult.html')).includes(original))
    await press('Template…',preview);await until(()=>previewHas('Template Debug Overlay'))
    await press('Download template',preview)
    const template=await evaluate("window.__lastBlob.text().then(JSON.parse)")
    template.sections.Header.rows[0].cells[0].text='Warehouse receipt variant'
    await evaluate('(()=>{const file=new File(['+JSON.stringify(JSON.stringify(template))+'],"test.tsdoc.json",{type:"application/json"}),transfer=new DataTransfer();transfer.items.add(file);const input=document.querySelector("input[type=file]");input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()')
    await until(()=>previewHas('Warehouse receipt variant'));await press('Save template',preview)
    await journal(...kinds[0],true);await until(()=>previewHas('Warehouse receipt variant'))
    await journal(...kinds[0]);await press('Template…',preview);await press('Restore default template',preview);await until(async()=>!(await previewHas('Restore default template'))&&await previewHas('Goods receipt note'))
    await go('goods-receipts');await waitText('NTH000001')
    const firstRows="Array.from(document.querySelectorAll('tbody')).find(b=>b.innerText.includes('NTH000001')).rows"
    await until(()=>evaluate('('+firstRows+').length>=3'))
    for(let i=0;i<3;i++)await cellClick('('+firstRows+')['+i+'].querySelector("input[data-row-selection]")')
    await press('Print');await press('Goods receipt note');await until(()=>evaluate('('+preview+')?.querySelectorAll("[role=tab]").length===3'))
    await press('Print',preview);await until(()=>evaluate("window.__printResult?.html.includes('</article><article')??false"))
    assert.equal(await evaluate("new DOMParser().parseFromString(window.__printResult.html,'text/html').body.querySelectorAll('article').length"),3)
    await go('warehouse-documents',true);await waitText('NTH000001')
    for(const [,,code] of kinds){
        const row='Array.from(document.querySelectorAll("tbody tr")).find(r=>Array.from(r.cells).some(c=>c.innerText.trim()==='+JSON.stringify(code)+'))'
        await cellClick('('+row+').querySelector("input[data-row-selection]")')
    }
    await press('Print');await press('Warehouse documents');await until(()=>evaluate('('+preview+')?.querySelectorAll("[role=tab]").length===4'))
    const names=await evaluate('Array.from(('+preview+').querySelectorAll("[role=tab]"),b=>b.innerText)')
    for(const [,title] of kinds)assert.ok(names.some(n=>n.includes(title)),title)
    console.log('PASS mixed guest packet chose four templates')
    await go('sku-stock',true);await waitText('Rolled oats');await press('Print SKU stock');await until(()=>previewHas('SKU stock'))
    const count=()=>evaluate('('+preview+').querySelectorAll("td").length'),before=await count()
    await press('1',preview);assert.ok(await count()<before);await press('3',preview)
    const sku=preview+".querySelector('td[data-detail=true]')"
    await cellClick(sku,2);await until(()=>has('Item kind'))
    const configurator=process.argv.find(arg=>arg.startsWith('--configurator-origin='))?.slice('--configurator-origin='.length)
    if(configurator){
        await idle();await send('Page.navigate',{url:new URL('/?token=1',configurator).href});await waitText('Print templates')
        const search="Array.from(document.querySelectorAll('input')).find(input=>input.placeholder==='Search metadata')"
        await evaluate(search+'.focus()');await send('Input.insertText',{text:'sku_stock_template'});await waitText('sku_stock_template')
        await cellClick('Array.from(document.querySelectorAll("tbody td")).find(c=>c.innerText.trim()==="sku_stock_template")')
        await waitText('Template Debug Overlay');await waitText('[quantity]');await waitText('25 mm')
        await evaluate('Array.from(document.querySelectorAll("summary")).find(s=>s.innerText.includes("Template source")).click()')
        await waitText('schema_version');console.log('PASS configurator template tree, source and debug preview')
    }
    assert.deepEqual(errors,[]);console.log('PASS protected receipt, download, print, DB overlay, restore, three selected documents, stock groups and drill-down')
}
