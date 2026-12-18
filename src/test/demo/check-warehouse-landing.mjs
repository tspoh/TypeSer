import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {mkdir, mkdtemp, readdir, readFile, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import path from "node:path"
import {test} from "node:test"
import {runInNewContext} from "node:vm"
import {build} from "vite"
import {staticFrontPage} from "../../tooling/package-sources.mjs"

function demoFile(path) {
    return readFile(new URL("../../../solutions.demo/demo_typeser/" + path, import.meta.url), "utf8")
}

test("All static pages use a new stylesheet URL when only the CSS changes", async t => {
    const root = await mkdtemp(path.join(tmpdir(), "typeser-pages-"))
    t.after(() => rm(root, {recursive: true, force: true}))
    const dir = path.join(root, "public")
    const dist = path.join(root, "dist")
    await mkdir(dir)
    await writeFile(path.join(root, "index.html"), "<title>Runtime</title>")
    const pages = (await readdir(new URL("../../../solutions.demo/demo_typeser/app/public/", import.meta.url)))
        .filter(file => file.endsWith(".html"))
    const source = "typeser-v2.static.css"
    for (const page of pages) {
        const html = await demoFile("app/public/" + page)
        const styles = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/gi)]
        assert.deepEqual(styles.map(link => link[1]), ["./" + source], page)
        await writeFile(path.join(dir, page), html)
    }
    let ready = 0
    const compile = () => build({
        root, configFile: false, envDir: false, logLevel: "silent",
        plugins: [staticFrontPage("www"), {name: "publication-probe", writeBundle() { ready++ }}],
    })
    const cache = new Map()
    async function visit(css) {
        await writeFile(path.join(dir, source), css)
        await compile()
        const name = "typeser-v2-" + createHash("sha256").update(css).digest("hex").slice(0, 12) + ".css"
        assert.ok(!(await readdir(dist)).includes(source))
        for (const page of pages) {
            const output = await readFile(path.join(dist, page), "utf8")
            assert.equal(output, (await demoFile("app/public/" + page)).replace(source, name), page)
        }
        if (!cache.has(name)) cache.set(name, await readFile(path.join(dist, name), "utf8"))
        assert.equal(cache.get(name), css)
        return name
    }
    const css = await demoFile("app/public/" + source)
    const first = await visit(css)
    assert.equal(await visit(css), first)
    assert.notEqual(await visit(css + "\n.demo-grid { gap: 2rem; }\n"), first)
    assert.equal(cache.size, 2)
    assert.equal(ready, 3)
    await rm(path.join(dir, source))
    await assert.rejects(compile, /missing public stylesheet typeser-v2\.static\.css/)
    assert.equal(ready, 3)
})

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
    for (const id of ["example", "configurator", "how-changes-ship", "warehouse", "why-java", "capabilities"]) {
        assert.ok(landing.includes(`href="./under-the-hood.html#${id}"`), id)
        assert.ok(guide.includes(`id="${id}"`), id)
    }
    const cards = /id="capabilities"[^>]*>([^]*?)<\/section>/.exec(guide)[1]
    const routes = [...cards.matchAll(/href="(\/features?-[^"]+)"/g)].map(match => match[1])
    assert.equal(new Set(routes).size, 12)
    const prompt = await checkPromptClipboard(guide)
    assert.ok(prompt.includes("https://typeser.com/under-the-hood.html"))
})

// Only inspect the static markup shipped by these pages. Ignore raw script text
// before walking hidden subtrees, including nested elements and HTML void tags.
function staticMarkup(page) {
    let depth = 0
    return page.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi, "")
        .replace(/<(\/?)([\w-]+)(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+/g, (token, end, tag) => {
            if (!tag) return depth ? "" : token
            if (end && depth) {
                depth--
                return ""
            }
            if (end) return token
            const skip = depth || /^(template|svg|noscript)$/i.test(tag) ||
                /\s(?:hidden\b|aria-hidden\s*=\s*["']?true\b|style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden))/i.test(token)
            if (!skip) return token
            if (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(tag) && !token.endsWith("/>")) depth++
            return ""
        })
}

function plainText(markup) {
    return markup.replace(/<[^>]*>/g, " ").replaceAll("&amp;", "&").replaceAll("&gt;", ">")
        .replaceAll("&rarr;", "→").replace(/\s+/g, " ").trim()
}

function checkReceiptTable(block) {
    // The page has several ledgers. Only the one under this heading describes the correction.
    const section = block.split(/<h[2-4]\b/i, 1)[0]
    const table = section.match(/<table\b[^>]*>([^]*?)<\/table\s*>/i)?.[1]
    const body = table?.match(/<tbody\b[^>]*>([^]*?)<\/tbody\s*>/i)?.[1]
    assert.ok(body, "Missing visible table body in #receipt-posting")
    const rows = [...body.matchAll(/<tr\b[^>]*>([^]*?)<\/tr\s*>/gi)]
    const columns = ["units", "stock value", "amount owed to supplier"]
    const expected = [[10, 20, 20], [8, 16, 16], [8, 16, 16], [6, 12, 16], [6, 12, 16]]
    assert.equal(rows.length, expected.length, "Expected five visible steps in #receipt-posting")
    for (const [index, row] of rows.entries()) {
        const [action, ...cells] = [...row[1].matchAll(/<(th|td)\b[^>]*>([^]*?)<\/\1\s*>/gi)]
            .map(match => plainText(match[2]))
        const step = "#receipt-posting step " + (index + 1)
        assert.ok(action, step + " is missing its action")
        assert.equal(cells.length, columns.length, step + " needs three visible values")
        for (const [column, cell] of cells.entries()) {
            const text = cell.replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/&dollar;|&#36;|&#x24;/gi, "$").trim()
            const amount = text.match(/^(?:USD|US\$|\$)?\s*(\d+(?:[.,]\d+)?)\s*(?:USD|US\$|\$)?$/i)
            const value = amount ? Number(amount[1].replace(",", ".")) : NaN
            const wanted = expected[index][column]
            assert.equal(value, wanted, step + " (" + action + "), " + columns[column] +
                " expected " + wanted + ", found " + (cell || "an empty cell"))
        }
    }
}

test("The four articles and receipt evidence are readable before JavaScript runs", async () => {
    const sitemap = await demoFile("app/public/sitemap.xml")
    const bodies = new Map()
    const links = html => [...html.matchAll(/<a\b[^>]*\shref=["']([^"']+)["'][^>]*>([^]*?)<\/a>/gi)]
        .filter(match => plainText(match[2])).map(match => match[1].replaceAll("&amp;", "&"))
    for (const file of ["landing.html", "philosophy.html", "build-your-own-erp.html", "under-the-hood.html"]) {
        const url = "https://typeser.com/" + (file === "landing.html" ? "" : file)
        const page = staticMarkup(await demoFile("app/public/" + file))
        const head = page.match(/<head\b[^>]*>([^]*?)<\/head>/i)?.[1] ?? ""
        const body = page.match(/<body\b[^>]*>([^]*?)<\/body>/i)?.[1] ?? ""
        assert.ok(sitemap.includes("<loc>" + url + "</loc>"), file)
        assert.match(head, /<title>[^<]*\S[^<]*<\/title>/i, file)
        assert.ok(head.includes('<link rel="canonical" href="' + url + '">'), file)
        const headings = [...body.matchAll(/<h1\b[^>]*>([^]*?)<\/h1>/gi)]
        assert.equal(headings.length, 1, file)
        assert.ok(plainText(headings[0][1]), file)
        assert.ok([...body.matchAll(/<p\b[^>]*>([^]*?)<\/p>/gi)].some(match => plainText(match[1])), file)
        bodies.set(file, body)
        if (file !== "under-the-hood.html") assert.ok(links(body).includes("./under-the-hood.html#receipt-posting"), file)
    }

    const guide = bodies.get("under-the-hood.html")
    const block = guide.match(/<h[2-4]\b[^>]*\sid="receipt-posting"[^>]*>([^]*?)<\/section>/)?.[1]
    assert.ok(block, "Missing visible #receipt-posting heading in under-the-hood.html")
    checkReceiptTable(block)
    const text = plainText(block)
    for (const clue of [/receipt/i, /10\s*→\s*8\s*→\s*8/, /(?:reject|block|refus)[^.]*\b(?:sale|invoice)\b/i,
        /100\s*−\s*8\s*−\s*20\s*−\s*1\s*=\s*71 kg/, /80 kg/, /\$12\b/, /\$16\b/,
        /public guest/i, /local warehouse/i, /source checkout/i, /node src\/test\/postgres\/run-demo-postgres-suite\.mjs/])
        assert.match(text, clue, "Missing visible receipt evidence: " + clue)

    const targets = links(block)
    const source = "https://github.com/tspoh/TypeSer/blob/main/"
    for (const href of ["/sku-stock?warehouse=north&sku=oats", "./build-your-own-erp.html#options",
        source + "solutions.demo/demo_typeser/triggers/demo_purchase_receipt%24post-on_write.sql",
        source + "docs/warehouse-commerce.md#correct-one-purchase-receipt",
        source + "docs/warehouse-commerce.md#fresh-disposable-test-database"]) assert.ok(targets.includes(href), href)
    assert.match(bodies.get("build-your-own-erp.html"), /<h2\b[^>]*\sid="options"/)
    const testFile = "src/test/demo/check-warehouse-commerce.sql"
    const link = targets.find(href => href.startsWith(source + testFile + "#"))
    assert.ok(link, "Missing receipt SQL test link to " + testFile)
    const range = new URL(link).hash.match(/^#L(\d+)-L(\d+)$/)
    assert.ok(range, link)
    const read = file => readFile(new URL("../../../" + file, import.meta.url), "utf8")
    const lines = (await read(testFile)).split(/\r?\n/).slice(Number(range[1]) - 1, Number(range[2]))
    assert.ok(lines.includes("DO $receipt_correction$") && lines.includes("END $receipt_correction$;"), link)
    const success = lines.find(line => line.startsWith("\\echo PASS receipt correction"))
    assert.ok(success && text.includes(success.slice(6)), "Show the SQL runner's success line")
    for (const file of ["docs/application-examples.md", "docs/warehouse-commerce.md"])
        assert.ok((await read(file)).includes("](../" + testFile + range[0] + ")"), file + " SQL link")
})

test("Posting links reach SQL from the bundled receipt handler", async () => {
    const landing = await demoFile("app/public/landing.html")
    const philosophy = await demoFile("app/public/philosophy.html")
    const guide = staticMarkup(await demoFile("app/public/under-the-hood.html"))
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
