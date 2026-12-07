import assert from "node:assert/strict"
import {existsSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {readFile, readdir, stat} from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {brotliCompressSync, constants, gzipSync} from "node:zlib"

const root = fileURLToPath(new URL("../../../", import.meta.url))
for (const [site, port, initialBudget, totalBudget] of [["empty_template.app", 15220, 306_000, 330_000], ["demo_typeser.app", 15320, 383_000, 423_000]]) {
    const directory = path.join(root, ".local/build", String(port))
    const manifestPath = path.join(directory, ".vite/manifest.json")
    if (!existsSync(manifestPath)) {
        console.log("Building", site, "to measure its static and lazy imports")
        execFileSync(process.execPath, ["scripts/typeser.mjs", "build", "dev", site], {cwd:root, stdio:"inherit", windowsHide:true,
            env:{...process.env,TYPESER_PUBLISH:"0"}})
    }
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
    for (const group of ["pre-auth", "vendor"]) {
        const chunks = [...publicLauncher].filter(name => name.startsWith(group + "-") && /\.m?js$/.test(name))
        assert.equal(chunks.length, 1, site + " launcher must import one " + group + " JavaScript chunk")
        const text = await readFile(path.join(directory, chunks[0]), "utf8")
        assert.equal(text.includes("__REACT_DEVTOOLS_GLOBAL_HOOK__"), group === "vendor",
            site + " must load React from vendor: " + chunks[0])
    }
    let initialGzip = 0, initialBrotli = 0, launcherGzip = 0, initialJs = ""
    const names = (await readdir(directory)).filter(name => /-[\w-]{8,}\.(m?js|css)$/.test(name))
    const draftValidation = "The upper bound must be at least the lower bound."
    const size = {js: {raw: 0, gzip: 0, brotli: 0}, css: {raw: 0, gzip: 0, brotli: 0}}
    assert.ok(names.some(name => /^main-.*\.mjs$/.test(name)), site + " production build is required")
    assert.ok(names.some(name => /^vendor-.*\.css$/.test(name)), site + " font stylesheet is required")
    for (const name of names) {
        const bytes = await readFile(path.join(directory, name))
        const text = bytes.toString("utf8")
        const isCss = name.endsWith(".css")
        const entry = isCss ? size.css : size.js
        entry.raw += bytes.length
        const gz = gzipSync(bytes, {level: 9}).length
        entry.gzip += gz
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
    console.log(site, JSON.stringify({launcherGzip, initialGzip, initialBrotli, totalGzip, totalBrotli:size.js.brotli+size.css.brotli, lazyGzip:totalGzip-initialGzip}))
    assert.ok(initialJs.includes("image/jpeg") && initialJs.includes("Comparison Type") && initialJs.includes("Question Dialog Mode") && initialJs.includes("Geographical schema field"), site+" startup contracts")
    assert.ok(!initialJs.includes(draftValidation), site+" startup includes the list settings editor model")
    for (const name of ["list-options-form","reference-panels","MarkdownEditor",...(port===15320?["preview","xlsx","qr"]:[])]) {
        const chunk = names.find(file => file.startsWith(name+"-") && /\.m?js$/.test(file))
        assert.ok(chunk && !initial.has(chunk), site+" must defer "+name)
    }
    assert.ok(initialGzip <= initialBudget, site+" initial gzip budget "+initialBudget)
    assert.ok(totalGzip <= totalBudget, site+" total gzip budget "+totalBudget)
}
