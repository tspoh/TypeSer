import assert from "node:assert/strict"
import {createHash} from "node:crypto"
import {execFileSync} from "node:child_process"
import {mkdir, mkdtemp, readFile, readdir, stat, writeFile} from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {runInNewContext} from "node:vm"
import {brotliCompressSync, constants, gzipSync} from "node:zlib"
import {build, normalizePath} from "vite"
import {runtimeBuild, runtimePropertyNames, typeSerSources} from "../../tooling/package-sources.mjs"

const root = fileURLToPath(new URL("../../../", import.meta.url))
async function fingerprint(directory) {
    const hashes = new Map()
    for (const file of await readdir(directory, {recursive:true, withFileTypes:true})) {
        if (!file.isFile()) continue
        const full = path.join(file.parentPath, file.name)
        const relative = path.relative(directory, full).split(path.sep).join("/")
        hashes.set(relative, createHash("sha256").update(await readFile(full)).digest("hex"))
    }
    return hashes
}

async function checkSite(site, port, initialBudget, totalBudget) {
    const directory = path.join(root, ".local/build", String(port))
    const manifestPath = path.join(directory, ".vite/manifest.json")
    // CI has just built all sites in parallel. Standalone checks start from source, too.
    function build() {
        execFileSync(process.execPath, ["scripts/typeser.mjs", "build", "dev", site], {
            cwd:root, stdio:"inherit", windowsHide:true, env:{...process.env,TYPESER_PUBLISH:"0"},
        })
    }
    if (!process.argv.includes("--compare-existing")) build()
    const first = await fingerprint(directory)
    build()
    const second = await fingerprint(directory)
    const changed = [...new Set([...first.keys(), ...second.keys()])].filter(name => first.get(name) !== second.get(name))
    assert.deepEqual(changed, [], site + " builds differ")
    console.log(site, "identical SHA-256 for", second.size, "files")
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
    const initial = new Set(), publicLauncher = new Set()
    function visit(id, files) {
        const chunk = manifest[id]
        assert.ok(chunk, "Missing manifest dependency " + id)
        if (files.has(chunk.file)) return
        files.add(chunk.file)
        for (const css of chunk.css ?? []) files.add(css)
        for (const dependency of chunk.imports ?? []) visit(dependency, files)
    }
    for (const [id,entry] of Object.entries(manifest)) if (entry.isEntry) {
        visit(id, initial)
        if (entry.name === "launcher") visit(id, publicLauncher)
    }
    assert.ok(publicLauncher.size > 0, site + " must have a public launcher")
    assert.ok(![...publicLauncher].some(name => /^(?:main|form-runtime)-/.test(name)), site + " loads application code before authentication")
    const icons = [...initial].find(name => /^icons-.*\.js$/.test(name))
    assert.ok(icons && !publicLauncher.has(icons), site + " should load application icons only after sign-in")
    for (const group of ["pre-auth", "vendor"]) {
        const chunks = [...publicLauncher].filter(name => name.startsWith(group + "-") && /\.m?js$/.test(name))
        assert.equal(chunks.length, 1, site + " launcher must import one " + group + " JavaScript chunk")
        const text = await readFile(path.join(directory, chunks[0]), "utf8")
        assert.equal(text.includes("__REACT_DEVTOOLS_GLOBAL_HOOK__"), group === "vendor",
            site + " must load React from vendor: " + chunks[0])
    }
    let initialGzip = 0, initialBrotli = 0, launcherGzip = 0, staticGzip = 0, initialJs = ""
    // Vite identifies eager and lazy application chunks. The overall budget also
    // covers scripts and styles copied from public/, with or without a filename hash.
    const scriptOrStyle = name => /\.(m?js|css)$/.test(name)
    const application = new Set(Object.values(manifest)
        .flatMap(({file, css = [], assets = []}) => [file, ...css, ...assets]).filter(scriptOrStyle))
    const names = [...application]
    const draftValidation = "The upper bound must be at least the lower bound."
    const totalsPanel = "Monthly openings"
    const size = {js: {raw: 0, gzip: 0, brotli: 0}, css: {raw: 0, gzip: 0, brotli: 0}}
    assert.ok(names.some(name => /^main-.*\.mjs$/.test(name)), site + " production build is required")
    assert.ok(names.some(name => /^vendor-.*\.css$/.test(name)), site + " font stylesheet is required")
    for (const group of ["form-runtime", "pre-auth", "list-options-form", "reference-panels"]) {
        const css = names.find(name => name.startsWith(group + "-") && name.endsWith(".css"))
        assert.ok(css, site + " missing stylesheet for " + group)
        assert.equal(initial.has(css), group === "form-runtime" || group === "pre-auth", site + " stylesheet loading for " + group)
    }
    for (const name of names) assert.ok(second.has(name), site + " missing manifest output " + name)
    for (const name of second.keys()) {
        if (!scriptOrStyle(name)) continue
        const bytes = await readFile(path.join(directory, name))
        const text = bytes.toString("utf8")
        const isCss = name.endsWith(".css")
        const entry = isCss ? size.css : size.js
        entry.raw += bytes.length
        const gz = gzipSync(bytes, {level: 9}).length
        entry.gzip += gz
        if (!application.has(name)) staticGzip += gz
        if (publicLauncher.has(name)) launcherGzip += gz
        const br = brotliCompressSync(bytes, {params: {[constants.BROTLI_PARAM_QUALITY]: 11}}).length
        entry.brotli += br
        if (initial.has(name)) {initialGzip += gz; initialBrotli += br; if (!isCss) initialJs += text}
        if (isCss) {
            assert.ok(!/url\(["']?data:(?:font\/|application\/(?:font-|x-font-)|[^,]*woff)/i.test(text), "Embedded web font in " + name)
            assert.ok(!text.includes("#devnavigationtoggle:checked"), "Development JSX source-hint stylesheet in " + name)
            if (name.startsWith("vendor-")) {
                const fonts = [...text.matchAll(/url\((?:["']?)([^)"']+\.woff2?)(?:["']?)\)/g)]
                assert.ok(fonts.length, "Expected external font files in " + name)
                assert.ok(gzipSync(bytes, {level: 9}).length <= 2048, "Vendor CSS exceeds 2 KiB gzip")
                for (const [, url] of fonts) {
                    assert.match(url, /^\/(?!\/)/, "Fonts must resolve from the published site root")
                    assert.equal(new URL(url, "https://site.invalid").pathname, url, "Font URL must be canonical")
                    assert.ok((await stat(path.join(directory, url.slice(1)))).size, url)
                }
            }
        } else {
            if (name.startsWith("list-options-form-")) assert.ok(text.includes(draftValidation), site+" list settings must load the draft with its editor")
            if (name.startsWith("reference-panels-")) assert.ok(text.includes(totalsPanel), site+" service panels must include register totals")
            assert.ok(!/api\.iconify\.design|api\.simplesvg\.com|api\.unisvg\.com/.test(text), "Iconify network client in " + name)
            for (const marker of ["metadataClassSourceName$", "Active TypeScript metadata serialization requires MdTsSourceContext$",
                "Additional Properties", "Scalar Attribute",
                "Publish annotations", "Destructive hint", "Attribute Wrappers", "Metadata Tree", "Metadata List", "Metadata Table"]) {
                assert.ok(!text.includes(marker), marker + " in " + name)
            }
            if (name.startsWith("main-")) {
                assert.ok(!/["']dev-jsx-module-location["']|Development login failed\./.test(text), "Development UI in " + name)
            }
        }
    }
    const totalGzip = size.js.gzip + size.css.gzip
    console.log(site, JSON.stringify({launcherGzip, initialGzip, initialBrotli, totalGzip, totalBrotli:size.js.brotli+size.css.brotli,
        lazyGzip:totalGzip-initialGzip-staticGzip, staticGzip}))
    assert.ok(initialJs.includes("image/jpeg") && initialJs.includes("Comparison Type") && initialJs.includes("Question Dialog Mode") && initialJs.includes("Geographical schema field"), site+" startup contracts")
    assert.ok(!initialJs.includes(draftValidation), site+" startup includes the list settings editor model")
    assert.ok(!initialJs.includes(totalsPanel), site+" startup includes the register totals panel")
    for (const name of ["list-options-form","reference-panels","MarkdownEditor",...(port===15320?["preview","xlsx","qr"]:[])]) {
        const chunk = names.find(file => file.startsWith(name+"-") && /\.m?js$/.test(file))
        assert.ok(chunk && !initial.has(chunk), site+" must defer "+name)
    }
    const overBudget = []
    if (initialGzip > initialBudget) overBudget.push(`${site} initial gzip ${initialGzip} > ${initialBudget}`)
    if (totalGzip > totalBudget) overBudget.push(`${site} total gzip ${totalGzip} > ${totalBudget}`)
    return overBudget
}

async function checkPropertyNames() {
    const entry = normalizePath(path.join(root, "property-probe.ts"))
    const cold = Array.from({length: 80}, (_, i) => `field${i}$:${i}`)
    const source = `export function inspect(x, key) {
        const row = {${cold}, x, "y": 2, ["z"]: 3, frequent$: 4}
        Object.defineProperty(row, "p", {value: 9})
        return JSON.stringify([Object.keys(row), row.x, row["y"], row.z, row.frequent$ + row.frequent$, row[key]])
    }`
    const {minify, terserOptions} = runtimeBuild()
    const output = await build({
        configFile: false, envFile: false, publicDir: false, logLevel: "error",
        plugins: [runtimePropertyNames(), {name: "property-probe",
            resolveId: id => normalizePath(id) === entry ? entry : null,
            load: id => normalizePath(id) === entry ? source : null,
        }],
        build: {write: false, minify, terserOptions, lib: {entry, formats: ["iife"], name: "Probe"}},
    })
    const script = [output].flat().flatMap(part => part.output).find(item => item.isEntry)
    const [keys, ...values] = JSON.parse(runInNewContext(script.code + "\nProbe.inspect(1,'p')"))
    assert.equal(new Set(keys).size, cold.length + 4)
    assert.equal(keys.at(-1).length, 1, "A frequent field declared last still gets a short name")
    assert.deepEqual(keys.slice(-4, -1), ["x", "y", "z"])
    assert.deepEqual(values, [1, 2, 3, 8, 9])
}

// The reader can claim a short name before Terser sees the writer's public keys.
async function checkPropertyChunks() {
    const keys = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_$", "ab", "keep$"]
    const properties = keys.map((key, index) => key + ":" + index)
    // Put cold$ outside the warm-up set, so both the warm-up and the chunk passes need reservations.
    const hot = Array.from({length: 300}, (_, i) => "hot" + i + "$")
    const reads = hot.map(key => "x." + key)
    const values = hot.map((key, index) => key + ":" + index)
    for (const packaged of [false, true]) for (const readerFirst of [true, false]) {
        const config = packaged ? typeSerSources({projectRoot: root, mcpEnabled: false})
            : {build: runtimeBuild(), plugins: [runtimePropertyNames()]}
        const writer = normalizePath(path.join(root, packaged ? "node_modules/fixture/writer.mjs?probe" : "writer.ts"))
        const reader = normalizePath(path.join(root, "reader.ts"))
        const input = readerFirst ? {reader, writer} : {writer, reader}
        const modules = new Map([
            [reader, `globalThis.read = x => x.cold$; globalThis.hot = x => [${reads},${reads},${reads}]`],
            [writer, `globalThis.row = {${properties}, cold$: "cold", ${values}}`],
        ])
        config.build.terserOptions.mangle.properties.reserved = ["keep$"]
        const output = await build({
            ...config, configFile: false, envFile: false, publicDir: false, logLevel: "error",
            plugins: [...config.plugins, {
                name: "property-chunks",
                resolveId: id => modules.has(normalizePath(id)) ? normalizePath(id) : null,
                load: id => modules.get(normalizePath(id)),
            }],
            build: {...config.build, write: false, rolldownOptions: {...config.build.rolldownOptions, input}},
        })
        const entries = output.output.filter(chunk => chunk.isEntry)
        assert.equal(entries.length, 2)
        const context = {}
        for (const entry of entries) runInNewContext(entry.code, context)
        const {row, read} = context
        for (const [index, key] of keys.entries()) assert.equal(row[key], index, JSON.stringify({packaged, readerFirst, key}))
        assert.equal(read(row), "cold")
        assert.equal(Object.keys(row).length, keys.length + values.length + 1)
        assert.deepEqual([...context.hot(row)], Array.from({length: hot.length * 3}, (_, i) => i % hot.length))
        assert.ok(!Object.hasOwn(row, "cold$"), "The shared field must still be mangled")
    }
}

async function checkBundles() {
    await checkPropertyNames()
    await checkPropertyChunks()
    const overBudget = [
        ...await checkSite("empty_template.app", 15220, 312_000, 336_000),
        // Warehouse also ships its print examples and the public site's scripts and stylesheet.
        ...await checkSite("demo_typeser.app", 15320, 406_000, 455_000),
    ]
    assert.equal(overBudget.length, 0, overBudget.join("\n"))
}

async function checkSubsystemPictures() {
    const directory = path.join(root, ".local/verification")
    await mkdir(directory, {recursive: true})
    const fixture = await mkdtemp(path.join(directory, "subsystem icons-"))
    const site = path.join(fixture, "app")
    await mkdir(site)
    const schema = path.join(fixture, "md.tsx")
    const projected = path.join(site, "md.tsx")
    await writeFile(schema, 'export const sections = {root$: {picture$: "warehouse"}}')
    async function buildPalette(binding, configurator = false) {
        await writeFile(path.join(site, "main.tsx"), 'import {sections} from ' + JSON.stringify(binding))
        const config = typeSerSources({configurator, mcpEnabled: false})
        config.resolve.alias["#typeser/configuration"] = schema
        const result = await build({
            ...config, configFile: false, root: site, envFile: false, publicDir: false, logLevel: "error",
            build: {write: false, lib: {entry: path.join(root, "src/platform/metadata/subsystem-pictures.ts"),
                formats: ["iife"], name: "Pictures"}},
        })
        const script = [result].flat().flatMap(item => item.output).find(item => item.isEntry)
        const api = runInNewContext(script.code + "\nPictures")
        const icons = api.subsystemPictures$()
        const modules = script.moduleIds.filter(id => normalizePath(id).includes("/@iconify-icons/mdi/"))
        assert.equal(modules.length, Object.keys(icons).length, "Unused picture imports must leave the build graph")
        assert.equal(api.subsystemPicture$("constructor"), undefined)
        for (const [name, icon] of Object.entries(icons)) assert.ok(icon.body && api.subsystemPicture$(name) === icon)
        return Object.keys(icons).sort()
    }
    await writeFile(projected, 'export const sections = {root$: {description$: "picture$: warehouse"}}')
    assert.deepEqual(await buildPalette("./md"), [])
    assert.deepEqual(await buildPalette("#typeser/configuration"), ["warehouse"])
    await writeFile(projected, 'export const sections = {x$: {picture$: "chef-hat"}, y$: {"picture$": "chart-line"}, z$: {picture$: "chef-hat"}}')
    assert.deepEqual(await buildPalette("./md"), ["chart-line", "chef-hat"])
    const all = await buildPalette("./md", true)
    assert.ok(all.includes("warehouse") && all.includes("chef-hat") && all.includes("cart-outline"))
    await writeFile(projected, 'export const sections = {x$: {picture$: chooseAtRuntime()}}')
    assert.deepEqual(await buildPalette("./md"), all)
    console.log("Subsystem icons: empty, packaged, projected, configurable and computed choices passed")
}

await checkSubsystemPictures()
await checkBundles()
