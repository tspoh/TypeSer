import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {test} from "node:test"
import {runInNewContext} from "node:vm"

function demoFile(path) {
    return readFile(new URL("../../../solutions.demo/demo_typeser/" + path, import.meta.url), "utf8")
}

test("Both posting links reach SQL from the bundled receipt handler", async () => {
    const landing = await demoFile("app/public/landing.html")
    const philosophy = await demoFile("app/public/philosophy.html")
    assert.ok(landing.includes('href="#receipt-posting"'))
    assert.ok(philosophy.includes('href="/#receipt-posting"'))
    const excerpt = /id="receipt-posting"[^]*?<pre><code>([^<]+)<\/code>/.exec(landing)?.[1]
    assert.ok(excerpt)
    const handler = await demoFile("triggers/demo_purchase_receipt$post-on_write.sql")
    const normalize = text => text.trim().replace(/\r?\n\s*/g, "\n")
    assert.ok(normalize(handler).includes(normalize(excerpt)))
    for (const moves of ["stock_moves", "cost_moves", "sett_moves"]) {
        assert.ok(excerpt.includes(moves + ", 'replace'"))
    }
})

test("Local setup shows Docker addresses separately from the create-typeser commands", async () => {
    const read = async path => (await readFile(new URL("../../../" + path, import.meta.url), "utf8")).replaceAll("\r\n", "\n")
    const landing = await read("solutions.demo/demo_typeser/app/public/landing.html")
    const hub = JSON.parse(await read("docker/hub.json"))
    const intro = landing.slice(0, landing.indexOf('id="local-setup"'))
    assert.ok(intro.includes('href="#local-setup">Run locally</a>'))
    assert.doesNotMatch(intro, /href="#(?:npm|docker|docker-hub)-setup"/)
    assert.doesNotMatch(landing, /href=["'](?:https?:)?\/\/(?:localhost|127\.0\.0\.1)/i)
    const section = /<section [^>]*id="local-setup"[^>]*>([^]*?)<\/section>/.exec(landing)?.[1]
    assert.ok(section)
    assert.doesNotMatch(section, /\.zip|download|:8080/i)
    const [visible, other] = section.split("<details>")
    assert.equal(section.match(/<details\b/g)?.length, 1)
    assert.ok(other?.includes("<summary>Other local sites</summary>"))
    const docker = [
        "git clone https://github.com/tspoh/TypeSer.git .\ndocker compose up -d --wait",
        "docker compose -f oci://docker.io/" + hub.namespace + "/demo:latest up -d --wait",
        "// Warehouse demo Configurator — saving is disabled\nopen browser http://localhost:19551/?token=1\n\n" +
        "// Warehouse demo\nopen browser http://localhost:19571/home?token=1",
    ]
    const npm = "npm create typeser my-app -- --with-demo\ncd my-app\nnpm run dev"
    const readme = await read("README.md")
    const guide = await read("docs/docker-dev.md")
    assert.deepEqual([...visible.matchAll(/<pre><code>([^<]+)<\/code><\/pre>/g)].map(match => match[1]), [npm, ...docker])
    const dockerSetup = visible.split('<h3 id="docker-setup">')[1]
    assert.ok(dockerSetup?.includes(docker[0]))
    assert.match(dockerSetup, /empty (?:folder|directory)[^<]*<\/p>\s*<pre><code>git clone/i)
    assert.doesNotMatch(dockerSetup, /<\/div>|<h3|<a\b/)
    assert.match(dockerSetup, /<\/code><\/pre>\s*<p>[^<]*browser[^<]*<\/p>\s*<pre><code>\/\/ Warehouse demo Configurator/)
    const hidden = other.split("</details>")[0]
    assert.ok(hidden.includes("// my-app Configurator — edit and save your application\nopen browser http://localhost:19501/?token=1"))
    assert.equal(hidden.match(/\/\/ [^\n]+\nopen browser http:\/\/localhost:/g)?.length, 5)
    const all = [...section.matchAll(/open browser (http:\/\/localhost:[^<\s]+)/g)].map(match => match[1])
    const documented = [...guide.matchAll(/^\| .*\]\((http:\/\/localhost:[^)]+)\)/gm)].map(match => match[1])
    assert.deepEqual(all.map(url => new URL(url).port).sort(), ["19501", "19521", "19551", "19571", "19581", "19591", "19601"])
    assert.deepEqual(all.sort(), documented.sort())
    assert.ok(readme.includes(npm))
    assert.ok((await read("docs/getting-started.md")).includes(npm))
    for (const text of [section, readme, guide]) {
        assert.doesNotMatch(text, /http:\/\/localhost:(?:19511|19561)\b/)
        for (const block of docker) assert.ok(text.includes(block), block)
        assert.equal(text.includes("Docker Hub (coming soon)"), !hub.verified)
    }
    for (const text of [visible, readme, guide]) {
        assert.ok(text.includes("Warehouse → Initial setup → Load large pack"))
    }
})

test("The list and spreadsheet examples have separate destinations", async () => {
    const landing = await demoFile("app/public/landing.html")
    assert.ok(landing.includes('href="/feature-dashboard?tab=1"'))
    assert.ok(landing.includes('href="/feature-print"'))
})

test("The bakery prompt copies the visible example only when requested", async () => {
    const landing = await demoFile("app/public/landing.html")
    const textContent = /<pre id="workflow-prompt">([^<]+)<\/pre>/.exec(landing)?.[1]
    assert.ok(textContent)
    assert.ok(landing.includes('src="./workflow-prompt.js"'))
    const script = await demoFile("app/public/workflow-prompt.js")
    for (const access of ["unavailable", "denied", "allowed"]) {
        const writes = []
        const clipboard = access === "unavailable" ? undefined : {
            async writeText(text) {
                if (access === "denied") throw new Error("Clipboard access denied")
                writes.push(text)
            }
        }
        const button = {hidden: true, addEventListener(type, listener) { this[type] = listener }}
        const status = {}
        const controls = {"workflow-prompt": {textContent}, "copy-prompt": button, "copy-status": status}
        runInNewContext(script, {navigator: {clipboard}, document: {getElementById: id => controls[id]}})
        assert.deepEqual(writes, [])
        assert.equal(button.hidden, access === "unavailable")
        if (button.hidden) continue
        await button.click()
        assert.deepEqual(writes, access === "allowed" ? [textContent.trim()] : [])
        assert.match(status.textContent, access === "allowed" ? /copied/i : /manually/i)
    }
})

test("Comparison links use the same stock filters on both sites without changing manager views", async () => {
    const landing = await demoFile("app/public/landing.html")
    const filename = /<script defer src="\.\/(warehouse-links-\d+\.js)"/.exec(landing)?.[1]
    assert.ok(filename, "The comparison links use a versioned script")
    const script = await demoFile("app/public/" + filename)
    for (const signed_in of [false, true]) {
        const managers = []
        const links = new Map(["erp-stock-link", "warehouse-portal-link"].map(id => [id, {after() {}}]))
        const session = {signed_in, application_sites: [2, 4].map(site_id => ({
            site_id, request_mode: "www", url: "https://site" + site_id + ".example/"
        }))}
        await runInNewContext(script, {
            URL, fetch: async () => ({ok: true, json: async () => session}),
            document: {
                getElementById: id => links.get(id),
                createElement: () => ({setAttribute() {}, append: link => managers.push(new URL(link.href))})
            }
        })
        assert.equal(links.get("erp-stock-link").href, "https://site2.example/sku-stock?warehouse=north&sku=oats")
        assert.equal(links.get("warehouse-portal-link").href, "https://site4.example/home?warehouse=north&sku=oats")
        assert.equal(managers.length, signed_in ? 4 : 0)
        for (const url of managers) assert.deepEqual([...url.searchParams.keys()], ["by_user"])
    }
})
