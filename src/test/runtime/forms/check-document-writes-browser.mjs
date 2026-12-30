import assert from "node:assert/strict"
import {randomInt} from "node:crypto"
import {execFileSync} from "node:child_process"
import {readFileSync, realpathSync} from "node:fs"
import path from "node:path"
import {authoringTarget} from "../../../tooling/configuration-target.mjs"
import {session} from "../../postgres/register-test-session.mjs"
import {setTimeout as delay} from "node:timers/promises"

function postingEditor({send, evaluate, key, frames, until, errors}) {
    const wait = expression => until(async () => {
        assert.deepEqual(errors, [])
        return evaluate("!!(" + expression + ")")
    })
    const click = async expression => {
        await evaluate(expression + ".click()")
        await frames()
    }
    const search = "Array.from(document.getElementsByTagName('input')).find(e=>e.placeholder==='Search metadata')"
    const select = async name => {
        await wait(search)
        await evaluate(search + ".select()")
        await send("Input.insertText", {text: name})
        const row = "Array.from(document.getElementsByTagName('td')).find(t=>t.innerText.trim()===" + JSON.stringify(name) + ")"
        await wait(row)
        await click(row)
    }
    const panel = "Array.from(document.getElementsByTagName('fieldset')).find(e=>e.innerText.includes('Posting registers'))"
    const labels = "Array.from(" + panel + ".getElementsByTagName('label'))"
    const selected = () => evaluate(labels + ".filter(l=>l.control.checked).map(l=>l.innerText.trim())")
    const toggle = name => click(labels + ".find(l=>l.innerText.trim()===" + JSON.stringify(name) + ").control")
    const explicit = "Use an explicit list"
    const moveUp = name => click("Array.from(" + panel + ".getElementsByTagName('button')).find(b=>b.getAttribute('aria-label')===" + JSON.stringify("Move up " + name) + ")")
    const rename = async (name,next) => {
        await select(name)
        const field = "Array.from(document.getElementsByTagName('input')).find(e=>e.value===" + JSON.stringify(name) + " && e.placeholder!=='Search metadata')"
        await wait(field)
        await evaluate(field + ".select()")
        await send("Input.insertText", {text: next})
        await key("Tab", 9)
    }
    return {select,panel,labels,selected,toggle,explicit,moveUp,rename}
}

// The real metadata tree constructs sealed dba_metadata_row instances. A plain draft cannot exercise this path.
export async function checkPostingConfigurator(context, origin) {
    const {send, evaluate, errors} = context
    assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
    await send("Page.navigate", {url: origin + "/?token=1"})
    const {select,panel,labels,selected,toggle,explicit,moveUp,rename} = postingEditor(context)
    await select("wp_invoice")
    assert.deepEqual(await selected(), [explicit, "wp_reserved", "wp_due"])
    await moveUp("wp_due")
    assert.deepEqual(await selected(), [explicit, "wp_due", "wp_reserved"])
    await toggle("wp_reserved")
    assert.match(await evaluate(panel + ".innerText"), /Excluded registers retain existing records.*wp_reserved/)
    await toggle("wp_links")
    assert.deepEqual(await selected(), [explicit, "wp_due", "wp_links (added)"])
    await toggle("wp_links (added)")
    await toggle("wp_due")
    assert.deepEqual(await selected(), [explicit])
    assert.match(await evaluate(panel + ".innerText"), /Posting events only/)
    await toggle(explicit)
    assert.deepEqual(await selected(), [])
    assert.match(await evaluate(panel + ".innerText"), /included automatically/)
    assert.ok(await evaluate(labels + ".slice(1).every(l=>l.control.disabled)"))
    await toggle(explicit)
    await toggle("wp_reserved")
    await toggle("wp_due")
    assert.deepEqual(await selected(), [explicit, "wp_reserved", "wp_due"])
    await rename("wp_due","wp_receivable")
    await select("wp_invoice")
    assert.deepEqual(await selected(), [explicit, "wp_reserved", "wp_receivable"])
    await select("wp_manual")
    assert.deepEqual(await selected(), [explicit])
    await select("wp_ordinary")
    assert.deepEqual(await selected(), [])
    assert.deepEqual(errors, [])
    console.log("PASS posting configurator, metadata tree, reorder, exclude, add, empty, implicit, rename and reselect")
}

// Both the loaded browser identity and the observing database must refer to this disposable fixture.
function fixtureSession(origin) {
    assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
    assert.equal(process.env.PGHOST, "127.0.0.1")
    assert.match(process.env.PGPORT ?? "", /^\d+$/)
    return session()
}

async function verifyFixture({send, watch, until}, db, origin, site) {
    const user = await db.sql(`SELECT u.id FROM wx_probe.a_auth_user u
        WHERE u.dba AND u.email='1@localhost' AND current_database()='register_auxiliary_verification'
          AND inet_server_addr()='127.0.0.1' AND inet_server_port()=${process.env.PGPORT}
          AND EXISTS (SELECT FROM wx_probe.a_type_map WHERE type_name='wp_invoice'
            AND before_write::text[]=ARRAY['event_wp_prepare','event_wp_probe_mark','event_wp_probe_guard']);`)
    assert.match(user, /^[0-9a-f-]{36}$/, "Expected the disposable wx_probe configuration and DBA1")
    let initId, finished
    watch((method, {response, requestId}) => {
        if (method === "Network.responseReceived" && response.url === origin + "/api/auth/init") initId = requestId
        if (method === "Network.loadingFinished" && requestId === initId) finished = true
    })
    await send("Network.enable")
    await send("Page.navigate", {url: origin + (site === 1 ? "/" : "/wp-invoice") + "?token=1"})
    await until(() => finished)
    const response = await send("Network.getResponseBody", {requestId: initId})
    const init = JSON.parse(response.base64Encoded ? Buffer.from(response.body, "base64").toString("utf8") : response.body)
    assert.equal(init.ok, 1)
    assert.equal(init.configuration_schema, "wx_probe")
    assert.equal(init.originMode, site)
    assert.equal(init.email, "1@localhost")
    assert.equal(init.debug_auth_allowed, true)
    // The DBA endpoint returns the source-authoring permission. The app returns its real user UUID.
    if (site === 1) assert.equal(init.source_authoring_allowed, true)
    else assert.equal(init.real_user_ref, user)
}

// Only the first save must come from the live draft. All later operations start from the files it wrote.
export async function checkPostingRoundTrip(context, origin) {
    const {send, evaluate, until, watch, errors} = context
    const folder = process.argv.find(arg => arg.startsWith("--fixture-root="))?.slice("--fixture-root=".length)
    assert.ok(folder, "Pass --fixture-root for a separate disposable checkout")
    const root = realpathSync(folder)
    assert.notEqual(root, realpathSync(path.resolve(import.meta.dirname, "../../../..")))
    const target = authoringTarget(root, "dev", "wx_probe")
    assert.equal(target.origin, origin)
    assert.equal(target.database, "register_auxiliary_verification")
    const cli = (operation, ...args) => {
        const result = JSON.parse(execFileSync(process.execPath, ["scripts/typeser.mjs", operation, "dev", "wx_probe", ...args],
            {cwd:root, encoding:"utf8", windowsHide:true, maxBuffer:16*1024*1024}))
        assert.equal(result.origin, origin)
        assert.equal(result.schema, "wx_probe")
        assert.equal(result.database, target.database)
        assert.ok(!result.msg?.some(line => line.startsWith("e:")))
        return result
    }
    cli("save-to-pg", "--dry-run")
    const db = fixtureSession(origin)
    const types = ["wp_invoice","wp_manual","wp_ordinary","wp_reserved","wp_due","wp_optional"]
    const ids = async names => JSON.parse(await db.sql(`SELECT json_agg(id ORDER BY array_position(ARRAY['${names.join("','")}'],type_name::text))
        FROM wx_probe.a_type_map WHERE t_typ='t' AND type_name IN ('${names.join("','")}');`))
    const checkBindings = async order => {
        const data = await db.sql(`SELECT json_object_agg(d.type_name,coalesce((
            SELECT json_agg(t.type_name ORDER BY r.i)
            FROM jsonb_array_elements_text(b.rules->'registers') WITH ORDINALITY r(id,i)
            JOIN wx_probe.a_type_map t ON t.id=r.id),'[]'::json))
            FROM wx_probe.a_accounting_document_binding b JOIN wx_probe.a_type_map d ON d.id=b.type_id
            WHERE d.type_name IN ('wp_invoice','wp_manual','wp_ordinary');`)
        assert.deepEqual(JSON.parse(data),{wp_invoice:order,wp_manual:[]})
    }
    try {
        await send("Page.enable")
        await verifyFixture(context,db,origin,1)
        const alreadyEdited = readFileSync(target.md, "utf8").includes("export class wp_renamed ")
        const startNames = alreadyEdited ? [...types.slice(0,-1),"wp_renamed"] : types
        const initialIds = await ids(startNames)
        assert.equal(new Set(initialIds).size, types.length)
        const {select, selected, explicit, toggle, moveUp, rename} = postingEditor(context)
        const initial = ["wp_reserved","wp_due"]
        const edited = ["wp_due","wp_renamed","wp_reserved"]
        await checkBindings(alreadyEdited ? edited : initial)
        const source = () => readFileSync(target.md, "utf8")
        const identity = (text, names) => names.map(name => {
            const start = text.indexOf("export class " + name + " extends ")
            assert.ok(start >= 0, name)
            const body = text.slice(start, text.indexOf("\n}", start))
            return Number(body.match(/staticFieldValues\$:.*?code\$: (\d+)/)?.[1])
        })
        const codes = identity(source(), startNames)
        assert.ok(codes.every(code => Number.isInteger(code) && code > 0))
        const checkPanel = async order => {
            await select("wp_invoice")
            assert.deepEqual(await selected(), [explicit,...order])
            await select("wp_manual")
            assert.deepEqual(await selected(),[explicit])
            await select("wp_ordinary")
            assert.deepEqual(await selected(),[])
        }
        const button = title => "Array.from(document.getElementsByTagName('button')).find(b=>b.title===" +
            JSON.stringify(title) + " || b.getAttribute('aria-label')===" + JSON.stringify(title) +
            " || b.innerText.trim()===" + JSON.stringify(title) + ")"
        for (const restore of (alreadyEdited ? [true,false,true] : [false,true])) {
            const order = restore ? initial : edited
            const names = restore ? types : [...types.slice(0,-1),"wp_renamed"]
            await select("wp_invoice")
            assert.deepEqual(await selected(),[explicit,...(restore ? edited : initial)])
            if (restore) {
                await toggle("wp_renamed")
                await moveUp("wp_reserved")
                await rename("wp_renamed","wp_optional")
            } else {
                await moveUp("wp_due")
                await toggle("wp_optional")
                await moveUp("wp_optional")
                await rename("wp_optional","wp_renamed")
            }
            await select("wp_invoice")
            assert.deepEqual(await selected(),[explicit,...order.map(n=>n==="wp_renamed" ? n + " (added)" : n)])
            let release, ready, reloaded
            watch((method, {response, requestId}) => {
                if (method === "Network.responseReceived" && response.status === 200) {
                    if (response.url === origin + "/api/dev/complete-save-files") release = true
                    if (response.url === origin + "/api/auth/init") ready = requestId
                }
                if (method === "Network.loadingFinished" && requestId === ready) reloaded = true
            })
            console.log("Save to TS from the live tree",order)
            await evaluate(button("Save to TS") + ".click()")
            await until(async () => {
                const text = await evaluate("document.body.innerText")
                if(text.includes("Save to TS failed")) throw Error(text.slice(-600))
                return text.includes("Save to TS completed")
            })
            const saved = source()
            assert.deepEqual(identity(saved,names),codes)
            assert.deepEqual(Array.from(saved.matchAll(/posting_registers_\$ = \(\) => \[([^\]]*)\] as const/g), m=>m[1]),[order.join(", "), ""])
            await evaluate(button("OK") + ".click()")
            await until(() => release && reloaded)
            await checkPanel(order)
            // The CLI runs its own reload cycles. Leave the fully checked UI before starting it.
            await send("Page.navigate", {url: "about:blank"})
            await until(async () => (await send("Page.getFrameTree")).frameTree.frame.url === "about:blank")
            console.log("Checking the repeated generation and publication")
            cli("save-to-ts")
            assert.equal(source() === saved, true, "Second Save to TS changed the browser's source")
            cli("save-sites")
            const site = readFileSync(path.join(path.dirname(target.md),"sites/app$/md.tsx"),"utf8")
            assert.match(site,/export class wp_invoice /)
            assert.doesNotMatch(site,/posting_registers_\$|wp_renamed|wp_optional|wp_due|wp_reserved|wp_links/)
            assert.equal(cli("save-to-pg").publication_outcome, "committed")
            assert.deepEqual(await ids(names),initialIds)
            await checkBindings(order)
            console.log("Reopening the published configuration")
            await verifyFixture(context,db,origin,1)
            await checkPanel(order)
            assert.deepEqual(errors,[])
            console.log("PASS designer draft, reload, stable TS, sites, committed, matching ids, reopened",order,initialIds)
        }
    } finally {
        db.close()
        watch(undefined)
    }
}

export async function checkDocumentRepost(context, origin) {
    const {send, evaluate, key, frames, until, errors, watch} = context
    const db = fixtureSession(origin)
    let intercept = false
    try {
        await verifyFixture(context, db, origin, 2)
        const run = randomInt(100000, 1000000)
        const markers = ["A","B","C"].map(id => "repost-" + id + "-" + run)
        const sql = statement => db.sql(statement)
        const calls = []
        const inspect = async () => {
            const result = await sql(`SELECT coalesce(json_agg(json_build_array(item$,ref$,version$,posted$) ORDER BY item$),'[]')
                FROM wx_probe.wp_invoice WHERE item$ IN ('${markers.join("','")}');`)
            for (const [,id] of result.matchAll(/wp-call:([\da-f-]{36}):/g)) calls.push(id)
            return JSON.parse(result.split("\n").find(line => line.startsWith("[")))
        }
        assert.deepEqual(await inspect(), [])
        await sql("LISTEN wp_post_" + run + ";")
        const seen = []
        let paused
        watch((method, {request, requestId, responseStatusCode}) => {
            if (method === "Fetch.requestPaused") paused = {requestId, responseStatusCode}
            if (method === "Network.requestWillBeSent" && request.url === origin + "/api/runtime/save_obj")
                seen.push(request.postData?.match(/"7":\s*"(\w+)"/)?.[1])
        })
        const text = value => until(async () => {
            assert.deepEqual(errors, [])
            return (await evaluate("document.body?.innerText"))?.includes(value)
        })
        const click = async title => {
            await evaluate("Array.from(document.getElementsByTagName('button')).filter(b=>b.innerText.trim()===" + JSON.stringify(title) + ").at(-1).click()")
            await frames()
        }
        const type = async (index, value) => {
            await evaluate("Array.from(document.getElementsByTagName('input')).at(" + index + ").focus()")
            await key("a", 65, 2)
            await send("Input.insertText", {text: value})
            await key("Tab", 9)
        }
        await text("Payment invoice")
        for (const marker of markers) {
            await frames()
            await evaluate("Array.from(document.getElementsByTagName('table')).find(e=>e.getAttribute('role')==='grid').focus()")
            await key("Insert", 45)
            await text("Creation")
            await type(-3, marker)
            await type(-2, "7")
            await key("Enter", 13, 2)
            await text(marker)
        }
        const ids = (await inspect()).map(row => row[1])
        assert.equal(new Set(ids).size, 3)
        const state = async (versions, sequence) => {
            assert.deepEqual(await inspect(), markers.map((marker, i) => [marker,ids[i],versions[i],true]))
            assert.deepEqual(calls, sequence.map(i => ids[i]))
        }
        await state([0,0,0], [0,1,2])
        const row = marker => "Array.from(document.getElementsByTagName('tr')).find(t=>t.innerText.includes(" + JSON.stringify(marker) + ")).getElementsByTagName('input')[0]"
        const selected = async expected => {
            await frames()
            assert.deepEqual(await evaluate("[" + markers.map(m => row(m) + ".checked").join(",") + "]"), expected)
        }
        const select = async marker => {
            await evaluate(row(marker) + ".click()")
            await frames()
        }
        const repost = async count => {
            await text(count + " selected ×")
            await click("Repost")
            await text(count + " selected?")
            await click("Yes")
        }
        for (const marker of markers) await select(marker)
        assert.equal(await sql("SELECT pg_try_advisory_lock(19202002," + run + ");"), "t")
        await repost(3)
        await text("Invoice temporarily on hold")
        await text("1 written, 0 skipped, 2 remaining.")
        await state([1,0,0], [0,1,2,0])
        await click("OK")
        await selected([false,true,true])
        assert.equal(await sql("SELECT pg_advisory_unlock(19202002," + run + ");"), "t")
        await repost(2)
        await until(async () => seen.length === 7 && !await evaluate("document.body.innerText.includes('selected ×')"))
        await selected([false,false,false])
        await state([1,1,1], [0,1,2,0,1,2])
        assert.deepEqual(seen, Array(7).fill("post"))
        console.log("PASS refusal and explicit continuation: versions 1,0,0 -> 1,1,1, committed postings A B C A B C")

        // Pause the actual HTTP response only after PostgreSQL committed. No substitute success or error body.
        await select(markers[1])
        await send("Fetch.enable", {patterns: [{urlPattern: origin + "/api/runtime/save_obj", requestStage: "Response"}]})
        intercept = true
        await repost(1)
        await until(() => paused)
        assert.equal(paused.responseStatusCode, 200)
        await state([1,2,1], [0,1,2,0,1,2,1])
        await send("Fetch.failRequest", {requestId: paused.requestId, errorReason: "ConnectionReset"})
        await send("Fetch.disable")
        intercept = false
        await text("If the response was lost, check the current record before continuing.")
        await click("OK")
        await selected([false,true,false])
        await frames()
        await state([1,2,1], [0,1,2,0,1,2,1])
        assert.deepEqual(seen, Array(8).fill("post"))
        assert.deepEqual(errors, [])
        console.log("PASS lost response after commit: warning, B remains selected, versions 1,2,1, no automatic retry")
    } finally {
        db.close()
        watch(undefined)
        if (intercept) await send("Fetch.disable")
    }
}

// Creates two disposable invoices in the posting fixture. Run only against the isolated local development app.
export async function checkDocumentWritesBrowser({send, evaluate, key, frames, errors, watch},origin) {
    assert.match(origin,/^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
    const waitText = async text=>{
        for (let i=0;i<13;i++) {
            const visible = await evaluate("document.body?.innerText")
            if (visible?.includes(text)) return
            if (errors.length || i===12) throw Error(JSON.stringify({visible:visible?.slice(0,950),errors:errors.slice(0,3)}))
            await delay(Math.min(150*(i+1),1000))
        }
    }
    await send("Network.enable")
    await send("Page.navigate",{url:origin+"/wp-invoice?token=1"})
    await waitText("Payment invoice")
    await frames()
    const focusList=()=>evaluate("Array.from(document.getElementsByTagName('table')).find(e=>e.getAttribute('role')==='grid').focus()")
    await focusList()
    await key("Insert",45)
    await waitText("Creation")
    await frames()
    const writes=[], completed=[]
    const inFlight=new Map()
    watch((method,{request,requestId})=>{
        if(method==="Network.loadingFinished" && inFlight.has(requestId)) completed.push(inFlight.get(requestId))
        if(method!=="Network.requestWillBeSent" || !request.postData) return
        if (new URL(request.url).pathname!=="/api/runtime/save_obj") return
        const mode=request.postData.match(/"7":\s*"(save|post|undo)"/)?.[1]
        writes.push(mode)
        inFlight.set(requestId,mode)
    })
    const type=async (index,value)=>{
        await evaluate("Array.from(document.getElementsByTagName('input')).at("+index+").focus()")
        await key("a",65,2)
        await send("Input.insertText",{text:value})
        await key("Tab",9)
    }
    const num=String(Math.floor(100000+Math.random()*800000))
    await type(-3,"fixture-"+num)
    await type(-2,"7")
    const submit = async (expected,action)=>{
        const index=writes.length
        await action()
        for (let i=0;completed.length<=index;i++) {
            if (errors.length || i>13) throw Error(JSON.stringify({expected,writes,completed,errors,visible:await evaluate("document.body.innerText.slice(-500)")}))
            await delay(Math.min(150*(i+1),1000))
        }
        await frames()
        assert.deepEqual(writes.slice(index),[expected])
        assert.deepEqual(completed,writes)
    }
    await submit("save",()=>key("s",83,2))
    await waitText("fixture-"+num)
    await frames()
    const click = text=>evaluate("Array.from(document.getElementsByTagName('button')).filter(b=>b.innerText.trim()==="+JSON.stringify(text)+").at(-1).click()")
    await submit("post",()=>click("Post"))
    await submit("save",()=>key("s",83,2))
    await submit("post",()=>key("Enter",13,2))
    for(let i=0;await evaluate("document.body.innerText.includes('Post and close')");i++){
        if (i>=10) throw Error("Post did not close the form")
        await delay(150*(i+1))
    }
    const point=await evaluate("(()=>{const e=Array.from(document.getElementsByTagName('td')).find(t=>t.innerText.trim()==='fixture-"+num+"'); const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
    for(const clickCount of [1,2]) for (const type of ["mousePressed","mouseReleased"])
        await send("Input.dispatchMouseEvent",{type,button:"left",...point,clickCount})
    await waitText("Post and close")
    await click("All actions")
    await waitText("Cancel posting")
    await submit("undo",()=>click("Cancel posting"))
    assert.deepEqual(writes,["save","post","save","post","undo"])
    await send("Page.navigate",{url:origin+"/wp-invoice?token=1"})
    await waitText("fixture-"+num)
    await focusList()
    await key("Insert",45)
    await waitText("Creation")
    const other="row-"+num
    await type(-3,other)
    await type(-2,"4")
    await submit("post",()=>key("Enter",13,2))
    await waitText(other)
    const row=value=>"Array.from(document.getElementsByTagName('tr')).find(t=>t.innerText.includes("+JSON.stringify(value)+"))"
    await evaluate(row(other)+".getElementsByTagName('td')[2].click()")
    await frames()
    await focusList()
    await key("F10",121,8)
    await waitText("Cancel posting")
    await submit("post",()=>click("Post"))
    for(const marker of [other,"fixture-"+num]) {
        await evaluate(row(marker)+".getElementsByTagName('input')[0].click()")
        await frames()
    }
    await waitText("2 selected ×")
    await click("Repost")
    await waitText("2 selected?")
    await submit("post",()=>click("Yes"))
    await waitText("1 written, 1 skipped, 0 remaining.")
    assert.equal(await evaluate("document.body.innerText.includes('2 selected ×')"),false)
    assert.deepEqual(writes,["save","post","save","post","undo","post","post","post"])
    assert.deepEqual(errors,[])
    console.log("PASS payment invoice",num,"Ctrl+S, Post, Ctrl+S, Ctrl+Enter, undo, row Post and mixed Repost",writes)
}
