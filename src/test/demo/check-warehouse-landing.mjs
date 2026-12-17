import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {test} from "node:test"
import {runInNewContext} from "node:vm"

function demoFile(path) {
    return readFile(new URL("../../../solutions.demo/demo_typeser/" + path, import.meta.url), "utf8")
}

test("The website, agent overview and npm describe the same platform and retain ERP as a use case", async () => {
    const landing = await demoFile("app/public/landing.html")
    const overview = await demoFile("app/public/llms.txt")
    const manifest = JSON.parse(await readFile(new URL("../../../package.json", import.meta.url), "utf8"))
    const schema = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(landing)[1])
    const platform = schema["@graph"].find(item => item["@type"] === "SoftwareSourceCode")
    assert.match(manifest.description, /business applications and internal tools/i)
    assert.equal(platform.description, manifest.description)
    assert.equal(/^> (.+)$/m.exec(overview)[1], manifest.description)
    for (const tag of ["description", "og:description", "twitter:description"]) {
        assert.ok(landing.includes('"' + tag + '" content="' + manifest.description + '"'), tag)
    }
    assert.ok(manifest.keywords.includes("erp"))
    assert.ok(platform.keywords.includes("ERP"))
    assert.match(overview, /docs\/engineering-tour\.md/)
    assert.match(overview, /ERP/)
})

test("The first section after the hero offers both applications from every Live demos link", async () => {
    const landing = await demoFile("app/public/landing.html")
    for (const name of ["landing.html", "philosophy.html", "build-your-own-erp.html", "under-the-hood.html"]) {
        const page = await demoFile("app/public/" + name)
        const menu = /<nav [^>]*aria-label="Main navigation">([^]*?)<\/nav>/.exec(page)[1]
        const href = name === "landing.html" ? "#demos" : "./#demos"
        assert.ok(menu.includes(`href="${href}">Live demos</a>`), name)
        assert.doesNotMatch(menu, />(?:Examples|Live demo|FAQ)<\/a>/)
        assert.match(page, /<footer>[^]*?href="https:\/\/github.com\/tspoh\/TypeSer\/blob\/main\/docs\/faq.md">FAQ<\/a>/)
    }
    assert.ok(landing.includes('href="#demos">Explore live demos</a>'))
    const demos = /<section class="hero wrap"[^]*?<\/section>\s*<section [^>]*id="demos"[^>]*>([^]*?)<\/section>/.exec(landing)[1]
    const cards = [...demos.matchAll(/<article\b[^>]*>([^]*?)<\/article>/g)].map(match => match[1])
    assert.equal(cards.length, 2)
    for (const [name, demo, source] of [
        ["Warehouse", "/home", "https://github.com/tspoh/TypeSer/tree/main/solutions.demo/demo_typeser"],
        ["Restaurant", "https://restaurant.typeser.com/home", "https://github.com/tspoh/TypeSer-restaurant"],
    ]) {
        const card = cards.find(text => text.includes("TypeSer " + name))
        assert.ok(card.includes(`class="button" href="${demo}"`))
        assert.ok(card.includes(`href="${source}"`))
        const asset = /<img src="\.\/(assets\/[^"]+\.webp)"/.exec(card)[1]
        const bytes = await readFile(new URL("../../../solutions.demo/demo_typeser/app/public/" + asset, import.meta.url))
        assert.equal(bytes.toString("ascii", 8, 12), "WEBP")
    }
    const share = /<section [^>]*id="open-source-configurations"[^>]*>([^]*?)<\/section>/.exec(landing)[1]
    assert.doesNotMatch(share, /href="(?:\.\/|\/)?#/)
    assert.ok(share.includes('href="https://typeser.com/customer-balances?period=2025-01&amp;tab=1"'))
    assert.ok(share.includes('href="https://restaurant.typeser.com/home"'))
})

test("The platform cards lead to separate walkthroughs and interactive examples", async () => {
    const landing = await demoFile("app/public/landing.html")
    const guide = await demoFile("app/public/under-the-hood.html")
    assert.doesNotMatch(landing, /configurator-(?:sku|stock|register)|postgres-sku|a_call_save_register_set|<pre><code><span class="key">/)
    for (const id of ["example", "configurator", "how-changes-ship", "warehouse", "capabilities"]) {
        assert.ok(landing.includes(`href="./under-the-hood.html#${id}"`), id)
        assert.ok(guide.includes(`id="${id}"`), id)
    }
    const cards = /id="capabilities"[^>]*>([^]*?)<\/section>/.exec(guide)[1]
    const routes = [...cards.matchAll(/href="(\/features?-[^"]+)"/g)].map(match => match[1])
    assert.equal(new Set(routes).size, 12)
    const prompt = await checkPromptClipboard(guide)
    assert.ok(prompt.includes("https://typeser.com/under-the-hood.html"))
})

test("Both posting links reach SQL from the bundled receipt handler", async () => {
    const landing = await demoFile("app/public/landing.html")
    const philosophy = await demoFile("app/public/philosophy.html")
    const guide = await demoFile("app/public/under-the-hood.html")
    for (const page of [landing, philosophy]) assert.ok(page.includes('href="./under-the-hood.html#receipt-posting"'))
    const excerpt = /id="receipt-posting"[^]*?<pre><code>([^<]+)<\/code>/.exec(guide)?.[1]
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
    const prompt = await checkPromptClipboard(landing)
    assert.ok(prompt.includes("https://typeser.com/#rea"))
    assert.ok(landing.includes('id="rea"'))
    assert.ok(prompt.includes("TypeSer Warehouse"))
    assert.match(prompt, /balance falls from \$300 to \$100/)
    assert.match(prompt, /gross profit stays at \$136/)
    assert.match(prompt, /per customer or per invoice/)
    assert.match(prompt, /adapt this report in my own TypeSer application/)
})

test("The ERP guide opens both sides of the January transfer without database-specific IDs", async () => {
    const guide = await demoFile("app/public/build-your-own-erp.html")
    const href = /href="(\/inventory-movements\?[^"]+)"/.exec(guide)[1]
    const report = new URL(href.replaceAll("&amp;", "&"), "https://typeser.com/")
    assert.deepEqual([...report.searchParams].sort(), [["period","2025-01"], ["sku","oats"], ["tab","1"]])
    assert.match(guide, /TBW000001[^]*?North[^]*?Expense[^]*?20 kg[^]*?South[^]*?Receipt[^]*?20 kg/)
})

test("Public demo reports use stable selections across sample data reloads", async () => {
    for (const file of ["landing.html", "philosophy.html", "build-your-own-erp.html", "under-the-hood.html"]) {
        const page = await demoFile("app/public/" + file)
        for (const [, href] of page.matchAll(/href="([^"]+\?[^"]+)"/g)) {
            const url = new URL(href.replaceAll("&amp;", "&"), "https://typeser.com/")
            if (url.hostname !== "typeser.com") continue
            assert.doesNotMatch(url.search, /[?&]row=|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/i, file + " " + href)
        }
    }
})

test("The Restaurant example identifies the package and keeps hypothetical prices separate", async () => {
    const guide = await demoFile("app/public/build-your-own-erp.html")
    const landing = await demoFile("app/public/landing.html")
    assert.ok(landing.includes('href="./build-your-own-erp.html#return"'))
    assert.ok(landing.includes('href="./build-your-own-erp.html#prototype"'))
    const examples = /<h2 id="examples">([^]*?)<\/section>/.exec(guide)[1]
    for (const name of ["typeser", "@typeser/restaurant"]) {
        assert.ok(examples.includes("https://www.npmjs.com/package/" + name + '"'))
    }
    assert.ok(examples.includes('href="#return"'))
    const rows = /<caption>Six flat whites at two coffee prices<\/caption>([^]*?)<\/table>/.exec(guide)[1]
    assert.match(rows, /Recorded batch[^]*Hypothetical batch/)
    const values = [...rows.matchAll(/<td>\$([\d.]+)<\/td>/g)].map(m => Math.round(Number(m[1]) * 100))
    const batch = [130, 190]
    const costs = batch.map(coffee => coffee + 108 + 1)
    const revenue = 6 * 475
    assert.deepEqual(values, [...batch, ...costs, revenue, revenue, ...costs.map(cost => revenue - cost)])
})

test("The ERP guide is discoverable and its prompt shares the canonical article", async () => {
    const file = "build-your-own-erp.html"
    const url = "https://typeser.com/" + file
    const guide = await demoFile("app/public/" + file)
    assert.ok((await demoFile("app/public/landing.html")).includes(`href="./${file}"`))
    assert.ok((await demoFile("app/public/sitemap.xml")).includes(`<loc>${url}</loc>`))
    assert.ok((await demoFile("app/public/llms.txt")).includes(`(${url})`))
    assert.ok(guide.includes(`<link rel="canonical" href="${url}">`))
    const article = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(guide)[1])
    assert.equal(article.url, url)
    assert.equal(article.inLanguage, "en")
    for (const [, id] of guide.matchAll(/href="#([^"]+)"/g)) {
        assert.ok(guide.includes(`id="${id}"`), id)
    }
    const prompt = await checkPromptClipboard(guide)
    assert.ok(prompt.includes(url))
})

async function checkPromptClipboard(page) {
    const textContent = /<pre id="workflow-prompt">([^<]+)<\/pre>/.exec(page)?.[1]
    assert.ok(textContent)
    assert.ok(page.includes('src="./workflow-prompt.js"'))
    assert.match(page, /<button [^>]*id="copy-prompt"[^>]*hidden>Copy prompt<\/button>/)
    assert.match(page, /role="status" id="copy-status"/)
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
    return textContent
}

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
