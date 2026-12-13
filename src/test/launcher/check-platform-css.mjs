import assert from "node:assert/strict"
import path from "node:path"
import {fileURLToPath} from "node:url"
import {runInNewContext} from "node:vm"
import {build, normalizePath} from "vite"
import {platformCssImports, productionCssNames} from "../../tooling/vite-config.ts"

async function checkPlatformCss() {
    const root = fileURLToPath(new URL("../../../", import.meta.url))
    const file = name => normalizePath(path.join(root, "src/platform", name))
    const entry = file("css-probe.tsx")
    const login = file("styles/no-auth.module.css")
    const panel = file("ui/form/reference-panels.module.css")
    const keywords = file("keywords.module.css")
    const names = () => productionCssNames(root, "solutions.demo/empty_template")
    const forward = names(), backward = names()
    const selectors = ".row, .rowLabel, .row:hover, .row-active {color:red}"
    const locals = ["row", "rowLabel", "row-active", "escaped:name"]
    const expected = locals.map(key => forward(key, panel, selectors))
    assert.deepEqual(locals.toReversed().map(key => backward(key, panel, selectors)).reverse(), expected)
    assert.equal(new Set(expected).size, locals.length)
    assert.notEqual(forward("row", login, selectors), expected[0])
    const plugin = platformCssImports(root)
    const reserved = ["default", "class", "delete", "switch", "static", "return", "in", "new", "await", "yield"]
    const transform = expression => plugin.transform(`import s from "./s.module.css"; export default ${expression}`, entry)
    assert.match(transform("s.active").code, /import \* as s /)
    for (const expression of ["s", "s[key]", "s['active']", ...reserved.map(key => "s." + key)]) {
        assert.equal(transform(expression), undefined, expression + " must use the CSS dictionary")
    }
    async function bundle(slow) {
        const result = await build({
            configFile: false, envFile: false, publicDir: false, logLevel: "error",
            css: {modules: {generateScopedName: names()}},
            plugins: [plugin, {
                name: "css-probe", enforce: "pre",
                resolveId(id) {
                    if (normalizePath(id) === entry) return entry
                    if (id === "./keywords.module.css") return keywords
                },
                async load(id) {
                    if (id === slow) await new Promise(resolve => setTimeout(resolve, 60))
                    if (id === entry) return `
                        import login from "./styles/no-auth.module.css"
                        import panel from "./ui/form/reference-panels.module.css"
                        import keys from "./keywords.module.css"
                        export default [login.containerNotAuthorized, panel.controls, panel.panel,
                            ${reserved.map(key => "keys." + key).join(",")}]
                    `
                    if (id === keywords) return reserved.map(key => "." + key + "{color:red}").join("\n")
                },
            }],
            build: {write: false, target: "esnext", lib: {entry, formats: ["iife"], name: "CssProbe"},
                rolldownOptions: {optimization: {inlineConst: false}, output: {minify: true}}},
        })
        const files = [result].flat().flatMap(group => group.output)
        const script = files.find(item => item.type === "chunk" && item.isEntry)
        const style = files.find(item => item.fileName.endsWith(".css"))
        const classes = runInNewContext(script.code + "\nCssProbe")
        assert.equal(new Set(classes).size, 3 + reserved.length)
        for (const name of classes) {
            assert.equal(typeof name, "string")
            assert.match(style.source, new RegExp("\\." + name + "(?![\\w-])"))
        }
        return [script.code, style.source]
    }
    assert.deepEqual(await bundle(login), await bundle(panel))
    console.log("PASS production CSS modules, reserved properties and reversed loading order")
}

await checkPlatformCss()
