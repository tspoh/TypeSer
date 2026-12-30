import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {mkdir, mkdtemp, readdir, readFile, rm, writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import path from "node:path"
import {test} from "node:test"
import {runInNewContext} from "node:vm"
import {parse} from "@babel/parser"
import {build} from "vite"
import {staticFrontPage} from "../../tooling/package-sources.mjs"

function demoFile(path) {
    return readFile(new URL("../../../solutions.demo/demo_typeser/" + path, import.meta.url), "utf8")
}

function platformCards(html) {
    const section = /<section\b[^>]*\bid="capabilities"[^>]*>([^]*?)<\/section>/.exec(staticMarkup(html))?.[1]
    const grid = section?.match(/<div class="capability-grid(?: platform-overview)?">([^]*?<\/article>)\s*<\/div>/)?.[1]
    assert.ok(grid, "Missing platform capabilities grid")
    const cards = new Map()
    for (const [article, heading] of grid.matchAll(/<article\b[^>]*>\s*<h3>([^<]+)<\/h3>[^]*?<\/article>/g)) {
        assert.ok(!cards.has(heading), "Duplicate capability " + heading)
        assert.match(article, /<a href="[^"]+">/, heading)
        cards.set(heading, article)
    }
    return cards
}

test("The accounting walkthrough links to the chart, journal, statements and reconciliation", async () => {
    for (const page of ["landing.html", "under-the-hood.html"]) {
        const html = await demoFile("app/public/" + page)
        const cards = platformCards(html)
        assert.equal(html.match(/id="double-entry"/g)?.length, 1, page)
        assert.match(cards.get("Double-entry accounting"), /<article id="double-entry">/)
        const block = [cards.get("Double-entry accounting"), cards.get("Interactive reports")].join("")
        assert.doesNotMatch(block, /coming soon/i)
        for (const route of ["chart-of-accounts", "general-journal", "balance-sheet", "trial-balance", "account-reconciliation"]) {
            assert.ok(block.includes(`href="/${route}"`), `${page} → ${route}`)
        }
    }
})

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

test("Every Live demos link leads to Warehouse, Restaurant and Local Work", async () => {
    const landing = await demoFile("app/public/landing.html")
    for (const name of ["landing.html", "philosophy.html", "build-your-own-erp.html", "under-the-hood.html"]) {
        const page = await demoFile("app/public/" + name)
        const menu = /<nav [^>]*aria-label="Main navigation">([^]*?)<\/nav>/.exec(page)[1]
        const href = name === "landing.html" ? "#demos" : "./#demos"
        assert.ok(menu.includes(`href="${href}">Live demos</a>`), name)
        assert.doesNotMatch(menu, />(?:Examples|Live demo|FAQ)<\/a>/)
        assert.match(page, /<footer>[^]*?href="https:\/\/github.com\/tspoh\/TypeSer\/blob\/main\/docs\/faq.md">FAQ<\/a>/)
    }
    assert.ok(landing.includes('href="#demos">Explore live demos ↓</a>'))
    const demos = /<section class="hero wrap"[^]*?<\/section>\s*<section [^>]*id="demos"[^>]*>([^]*?)<\/section>/.exec(landing)[1]
    assert.doesNotMatch(demos, /portfolio|okhin\.dev/i)
    const cards = [...demos.matchAll(/<article\b[^>]*>([^]*?)<\/article>/g)].map(match => match[1])
    const examples = [
        ["TypeSer Warehouse", "/home", "warehouse-home", "https://github.com/tspoh/TypeSer/tree/main/solutions.demo/demo_typeser"],
        ["TypeSer Restaurant", "https://restaurant.typeser.com/home", "restaurant-home", "https://github.com/tspoh/TypeSer-restaurant"],
        ["Local Work", "https://local-work.typeser.com/home", "local-work-home", "https://local-work.typeser.com/find-workers"],
    ]
    assert.equal(cards.length, examples.length)
    for (const [index, [title, url, image, related]] of examples.entries()) {
        const card = cards[index]
        assert.ok(card.includes(`>${title}</h3>`), title)
        assert.ok(card.includes(`class="demo-preview" href="${url}"`), title)
        assert.ok(card.includes(`class="button" href="${url}"`), title)
        assert.ok(card.includes(`href="${related}"`), title)
        const asset = `assets/${image}.webp`
        assert.ok(card.includes(`<img src="./${asset}"`), title)
        const bytes = await readFile(new URL("../../../solutions.demo/demo_typeser/app/public/" + asset, import.meta.url))
        assert.equal(bytes.toString("ascii", 8, 12), "WEBP", asset)
    }
    assert.match(cards[2], /vibe coding with TypeSer/i)
    const share = /<section [^>]*id="open-source-configurations"[^>]*>([^]*?)<\/section>/.exec(landing)[1]
    assert.doesNotMatch(share, /href="(?:\.\/|\/)?#/)
    assert.ok(share.includes('href="https://typeser.com/customer-balances?period=2025-01&amp;tab=1"'))
    assert.ok(share.includes('href="https://restaurant.typeser.com/home"'))
})

test("The introduction connects the TypeScript model to forms and APIs and links to hosting details", async () => {
    const page = await demoFile("app/public/landing.html")
    const intro = /<div class="architecture">([^]*?)<\/div>/.exec(page)[1]
    assert.match(intro, /single TypeScript model.*PostgreSQL schema.*React list views and record forms/)
    assert.match(intro, /same model defines.*custom APIs and MCP tools.*input and output types/)
    assert.doesNotMatch(intro, /stock correction/i)
    assert.doesNotMatch(page, /One Java service to maintain/)
    assert.match(intro, /thin middle tier.*web server for the React UI/)
    assert.match(intro, /authentication and request routing.*multiple domains.*several sites.*No Java coding is required/)
    assert.ok(intro.includes("docs/faq.md#why-is-there-a-java-host"))

    const faq = await readFile(new URL("../../../docs/faq.md", import.meta.url), "utf8")
    const hosting = faq.split("## Why is there a Java host?")[1].split("\n## ")[0]
    assert.match(hosting, /without rebuilding the JAR or restarting Java/)
    assert.match(hosting, /domain without restarting Java.*reloads its routes on an existing port/)
})

test("The landing page opens the generated shipping box draft from every view", async () => {
    const page = await demoFile("app/public/landing.html")
    const card = /<aside class="box-example"[^>]*>([^]*?)<\/aside>/.exec(page)[1]
    assert.doesNotMatch(card, /<(?:img|pre|code)\b/)
    assert.deepEqual([...card.matchAll(/<label for="show-\w+">([^<]+)<\/label>/g)].map(m => m[1]),
        ["TypeScript", "PostgreSQL", "Runtime", "Why?"])
    assert.match(card, /aria-controls="box-why"/)
    assert.match(card, /id="box-why"[^]*?read and write permissions[^]*?validation rules[^]*?first custom form/)
    assert.match(card, /Signature required<\/dt><dd>Drop-down list<\/dd>/)
    const runtime = card.split('id="box-control">')[1].split('id="box-why">')[0]
    assert.ok(runtime.includes("0.755 kg · $50.00"))
    assert.ok(runtime.includes("(212) 555-0101"))
    assert.ok(runtime.includes("Markdown editor"))
    assert.match(card, /aria-controls="box-control" checked/)
    assert.match(card, /class="box-actions"[^]*?href="\/shipping-boxes\?preview=new"/)
    assert.ok(card.includes("TypeSer generates both the list and the record form"))
    assert.ok(card.includes("docs/reactive-forms.md#boolean-fields-in-generated-forms"))
    assert.match(card, /0 lines of custom UI code\./)
})

test("Shipping box contacts use reserved, non-working numbers", async () => {
    // NANPA reserves 555-0100 through 555-0199. https://www.nanpa.com/numbering/555-line-numbers
    const sql = await demoFile("triggers/demo_stock_initialize-on_configuration_saved.sql")
    const examples = sql.split("DO $shipping_boxes$")[1].split(") AS s(")[0]
    const phones = [...examples.matchAll(/'(\d{10})'/g)].map(m => m[1])
    assert.equal(phones.length, 3)
    for (const phone of phones) assert.match(phone, /^[2-9]\d{2}55501\d{2}$/)
    const page = await demoFile("app/public/landing.html")
    const phone = /<dt>Local phone \(\+1\)<\/dt><dd>([^<]+)<\/dd>/.exec(page)[1]
    assert.match(phone, /^\([2-9]\d{2}\) 555-01\d{2}$/)
    assert.equal(phone.replace(/\D/g, ""), phones[0], "The landing page shows the Tea sampler contact")
})

test("Shipping box GitHub links point to the current TypeScript declarations", async t => {
    const model = "solutions.demo/demo_typeser/md.tsx"
    const platform = "src/platform/metadata/metadata.ts"
    const classes = new Map()
    for (const file of [model, platform]) {
        const text = await readFile(new URL("../../../" + file, import.meta.url), "utf8")
        const {program} = parse(text, {sourceType: "module", plugins: file === model ? ["typescript", "jsx"] : ["typescript"]})
        for (const {declaration} of program.body) {
            if (declaration?.type === "ClassDeclaration") classes.set(declaration.id.name, {file, declaration})
        }
    }
    const sourceRoot = "https://github.com/tspoh/TypeSer/blob/main/"
    function github(file, start, end = start) {
        return sourceRoot + file + "#L" + start + (end === start ? "" : "-L" + end)
    }
    function classLink(first, last = first) {
        const start = classes.get(first), end = classes.get(last)
        assert.ok(start && end && start.file === end.file, "Missing type declaration for " + first + " / " + last)
        return github(start.file, start.declaration.loc.start.line, end.declaration.loc.end.line)
    }
    // The individual declare lines are link targets. The compact spec binds each field to its actual type.
    const members = classes.get("demo_shipping_box").declaration.body.body
    const fields = new Map(members.filter(m => m.declare && !m.static).map(m => [m.key.name, m.loc.start.line]))
    function properties(node) {
        while (node.type === "TSSatisfiesExpression" || node.type === "TSAsExpression") node = node.expression
        return node.properties
    }
    const spec = properties(members.find(m => m.key.name === "spec_$").value)
    const bindings = properties(spec.find(p => p.key.name === "instanceFields$").value.body)
    const types = new Map(bindings.map(p => [p.key.name, properties(p.value).find(v => v.key.name === "type").value.name]))
    const rows = [
        ["3 Boolean types", {fragile$: "Fragile", signature_required$: "signature required", insured$: "insured"}],
        ["3 decimal places", {weight$: "Weight", max_weight$: "max. weight"}],
        ["Money in USD", {declared_value$: "Declared value"}],
        ["Text up to 100 characters", {description$: "Box name", label$: "shipping label"}],
        ["Input mask and regex", {phone$: "Local phone"}],
        ["Typed reference", {warehouse$: "Warehouse"}],
        ["Embedded object", {dimensions$: "Dimensions"}],
        ["Collection of items", {contents$: "Contents"}],
        ["Markdown", {notes$: "Notes"}],
    ]
    const keys = rows.flatMap(([, fields]) => Object.keys(fields)).sort()
    assert.deepEqual([...fields.keys()].sort(), keys, "Every declared field needs a source link")
    assert.deepEqual([...types.keys()].sort(), keys, "Every metadata field needs a type link")

    const page = staticMarkup(await demoFile("app/public/landing.html"))
    const tab = page.split('id="box-class">')[1].split('id="box-column">')[0]
    const anchors = html => [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([^]*?)<\/a>/g)].map(m => [plainText(m[2]), m[1]])
    await t.test("Why links to the full model and the visual Configurator", async () => {
        const why = page.split('id="box-why">')[1].split("</div>")[0]
        assert.deepEqual(anchors(why), [
            ["md.tsx", sourceRoot + model],
            ["visual Configurator", "./under-the-hood.html#configurator"],
        ])
        assert.match(await demoFile("app/public/under-the-hood.html"), /<section [^>]*id="configurator"/)
    })
    await t.test("demo_shipping_box", () => {
        assert.deepEqual(anchors(tab.split("<dl>")[0]), [["catalog model", classLink("demo_shipping_box")]])
    })
    const actual = [...tab.matchAll(/<dt>([^]*?)<\/dt>\s*<dd>([^]*?)<\/dd>/g)]
    assert.equal(actual.length, rows.length)
    for (const [index, [typeLabel, captions]] of rows.entries()) {
        const [, left, right] = actual[index]
        const links = anchors(left)
        const names = Object.keys(captions)
        assert.equal(links.length, names.length, typeLabel)
        for (const [i, name] of names.entries()) {
            await t.test("demo_shipping_box." + name, () => {
                assert.deepEqual(links[i], [captions[name], github(model, fields.get(name))])
            })
        }
        const targets = [...new Set(names.map(name => types.get(name)))]
        await t.test(targets.join(", "), () => {
            // The three consecutive Boolean classes share one link starting at the first class.
            assert.equal(targets.length, names.includes("fragile$") ? 3 : 1)
            const href = classLink(targets[0], targets.at(-1))
            assert.deepEqual(anchors(right), [[typeLabel, href]])
            if (targets.length > 1) {
                const declared = [...classes.values()].filter(c => c.file === model).map(c => c.declaration.id.name)
                const start = declared.indexOf(targets[0])
                assert.deepEqual(declared.slice(start, start + targets.length), targets)
            }
        })
    }
})

test("The platform cards lead to separate walkthroughs and interactive examples", async () => {
    const landing = await demoFile("app/public/landing.html")
    const guide = await demoFile("app/public/under-the-hood.html")
    assert.doesNotMatch(landing, /configurator-(?:sku|stock|register)|postgres-sku|a_call_save_register_set|<pre><code><span class="key">/)
    for (const id of ["example", "configurator", "how-changes-ship", "warehouse", "why-java", "capabilities"]) {
        assert.ok(landing.includes(`href="./under-the-hood.html#${id}"`), id)
        assert.ok(guide.includes(`id="${id}"`), id)
    }
    const overview = platformCards(landing), full = platformCards(guide)
    assert.equal(overview.size, 9)
    assert.equal(full.size, 25)
    assert.ok(landing.includes(`#capabilities">Explore all ${full.size} platform examples`))
    assert.ok(guide.includes(`#capabilities">${full.size} platform examples`))
    assert.ok(guide.includes(`Explore ${full.size} examples.`))
    assert.ok(!overview.has("Visual configuration"))
    assert.match(full.get("Visual configuration"), /href="#configurator"/)
    assert.match(full.get("Interactive reports"), /href="\/balance-sheet"/)
    assert.match(full.get("Interactive charts"), /href="\/sales-margin\?skdVariant=WarehouseChart"/)
    for (const title of overview.keys()) assert.ok(full.has(title), "Missing full example for " + title)
    const prompt = await checkPromptClipboard(guide)
    assert.ok(prompt.includes("https://typeser.com/under-the-hood.html"))
})

test("The full grid covers the overview links and every Warehouse feature route", async () => {
    const guide = await demoFile("app/public/under-the-hood.html")
    const links = html => new Set([...platformCards(html).values()].flatMap(card =>
        [...card.matchAll(/href="([^"]+)"/g)].map(([, url]) => url.replace(/^\.\/under-the-hood\.html#/, "#"))))
    const full = links(guide)
    for (const href of links(await demoFile("app/public/landing.html"))) assert.ok(full.has(href), href)
    const forms = await readdir(new URL("../../../solutions.demo/demo_typeser/sites/app$/forms/", import.meta.url))
    const files = ["md.tsx", ...forms.filter(name => name.endsWith(".tsx")).map(name => "forms/" + name)]
    const sources = await Promise.all(files.map(file => demoFile("sites/app$/" + file)))
    const routes = new Set([...sources.join("\n").matchAll(/route_path\$:\s*"([^"]+)"/g)].map(([, path]) => "/" + path))
    const destinations = new Set([...full].map(href => href.split("?")[0]))
    for (const target of destinations) {
        if (target.startsWith("#")) assert.ok(guide.includes(`id="${target.slice(1)}"`), target)
        if (target.startsWith("/")) assert.ok(routes.has(target), "Unknown application route " + target)
    }
    const examples = [...routes].filter(path => /^\/features?-/.test(path))
    assert.equal(examples.length, 17)
    for (const route of examples) assert.ok(destinations.has(route), "Missing demo " + route)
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

test("Philosophy follows REA with business logic first and keeps its contents and agent prompt in sync", async () => {
    const page = await demoFile("app/public/philosophy.html")
    const article = staticMarkup(page)
    const toc = /<nav class="contents"[^>]*>([^]*?)<\/nav>/.exec(article)[1]
    const links = [...toc.matchAll(/href="#([^"]+)"/g)].map(match => match[1])
    const sections = [...article.matchAll(/<section (?:id="([^"]+)" )?aria-labelledby="([^"]+)">([^]*?)<\/section>/g)]
    assert.deepEqual(links, sections.map(([, id, heading]) => id ?? heading))
    assert.deepEqual(links.slice(0, 3), ["rea", "business-logic-first", "balance"])
    const content = new Map(sections.map(([, id, heading, body]) => [id ?? heading, body]))
    const first = content.get("business-logic-first")
    assert.ok(first.includes("Business logic first. Custom UI later."))
    assert.ok(first.includes('href="/shipping-boxes?preview=new"'))
    assert.match(plainText(first), /TypeScript model.*PostgreSQL schema.*React.*runtime/)
    assert.match(plainText(content.get("migration")), /SaaS.*legacy ERP.*one department/)
    assert.match(plainText(content.get("postgres")), /input and output types for custom APIs and MCP tools/)
    assert.match(plainText(content.get("hosting")), /web server.*React UI.*multiple domains.*without writing Java/)
    assert.ok(content.get("balance").includes('href="/sales-profit?period=2025-01"'))
    assert.ok(content.get("ledger").includes('href="/customer-balances?period=2025-01&amp;tab=1"'))
    assert.match(plainText(content.get("ledger")), /PAY000002.*\$20\b.*\$280\b.*\$200\b.*\$100\b/)
    const prompt = await checkPromptClipboard(page)
    assert.ok(prompt.includes("https://typeser.com/philosophy.html"))
    assert.ok(article.includes(prompt))
    for (const [, id] of article.matchAll(/href="#([^"]+)"/g)) {
        assert.equal(article.split(`id="${id}"`).length, 2, id)
    }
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

test("The home page copies the same TypeSer skill command as the public guides", async () => {
    const page = await demoFile("app/public/landing.html")
    const command = /<code id="skill-command">([^<]+)<\/code>/.exec(page)?.[1]
    assert.equal(command, "npx skills add tspoh/TypeSer --skill typeser-erp")
    assert.match(page, /<button [^>]*id="copy-skill"[^>]*hidden>Copy command<\/button>/)
    assert.match(page, /role="status" id="skill-copy-status"/)
    for (const file of ["README.md", "docs/README.md", "solutions.demo/demo_typeser/app/public/llms.txt"]) {
        const guide = await readFile(new URL("../../../" + file, import.meta.url), "utf8")
        assert.ok(guide.includes(command), file)
    }
    await checkClipboard(command, "skill-command", "copy-skill", "skill-copy-status")
})

async function checkPromptClipboard(page) {
    const textContent = /<pre id="workflow-prompt">([^<]+)<\/pre>/.exec(page)?.[1]
    assert.ok(textContent)
    assert.ok(page.includes('src="./workflow-copy-v2.js"'))
    assert.match(page, /<button [^>]*id="copy-prompt"[^>]*hidden>Copy prompt<\/button>/)
    assert.match(page, /role="status" id="copy-status"/)
    await checkClipboard(textContent, "workflow-prompt", "copy-prompt", "copy-status")
    return textContent
}

async function checkClipboard(textContent, textId, buttonId, statusId) {
    const script = await demoFile("app/public/workflow-copy-v2.js")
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
        const controls = {[textId]: {textContent}, [buttonId]: button, [statusId]: status}
        runInNewContext(script, {navigator: {clipboard}, document: {getElementById: id => controls[id]}})
        assert.deepEqual(writes, [])
        assert.equal(button.hidden, access === "unavailable")
        if (button.hidden) continue
        await button.click()
        assert.deepEqual(writes, access === "allowed" ? [textContent.trim()] : [])
        assert.match(status.textContent, access === "allowed" ? /copied/i : /manually/i)
    }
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
