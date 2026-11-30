import assert from "node:assert/strict"
import {createRequire} from "node:module"
import path from "node:path"
import vm from "node:vm"
import {createElement} from "react"
import {renderToStaticMarkup} from "react-dom/server"
import {build} from "vite"

// Use the actual renderer, router link and CSS module without writing build artifacts.
const bundle = await build({
    configFile: false,
    logLevel: "silent",
    resolve: {alias: {src: path.resolve("src")}},
    build: {
        write: false,
        minify: false,
        lib: {entry: "src/platform/ui/field/MarkdownText.tsx", formats: ["cjs"]},
        rolldownOptions: {external: id => /^react(?:-dom)?(?:\/|$)/.test(id)},
    },
})
function check(output) {
    const module = {exports: {}}
    vm.runInNewContext(output[0].code, {module, exports: module.exports, require: createRequire(import.meta.url),
        URL, URLSearchParams, window: {location: new URL("http://localhost:15411/example?token=1")}})
    const render = text => renderToStaticMarkup(createElement(module.exports.MarkdownText, {text, form$: {layout_states_$: {}}}))
    const sample = render("# Heading\r\n\r\n> **bold *italic***\n\n3. First\n   - Nested\n4. Next")
    assert.match(sample, /<h1>Heading<\/h1>/)
    assert.match(sample, /<blockquote><p><strong>bold <em>italic<\/em><\/strong><\/p><\/blockquote>/)
    assert.match(sample, /<ol start="3"><li><p>First<\/p><ul><li><p>Nested<\/p><\/li><\/ul><\/li><li><p>Next/)
    const table = render("| Left | Right |\n| --- | ---: |\n| a\\|b | `x|y` |")
    assert.match(table, /<td style="text-align:left">a\|b<\/td>/)
    assert.match(table, /<td style="text-align:right"><code>x\|y<\/code><\/td>/)
    const code = render("````html\n<b>literal</b>\n```\n````")
    assert.match(code, /Copy code/)
    assert.match(code, /<pre><code>&lt;b&gt;literal&lt;\/b&gt;\n```<\/code><\/pre>/)
    assert.match(render("`` `literal` ``"), /<code>`literal`<\/code>/)
    assert.match(render("\\*plain\\* and snake_case_name"), /<p>\*plain\* and snake_case_name<\/p>/)
    assert.match(render("**unfinished `code"), /<p>\*\*unfinished `code<\/p>/)
    assert.match(render("<b>plain</b>"), /&lt;b&gt;plain&lt;\/b&gt;/)
    const links = render("[external](https://example.org/a_(b)) [local](/home) [unavailable](data:text/plain,hello)")
    assert.match(links, /href="https:\/\/example.org\/a_\(b\)"/)
    assert.match(links, /href="\/home\?token=1"/)
    assert.doesNotMatch(links, /href="data:/)
    assert.match(links, /unavailable/)
    console.log("PASS Markdown headings, nested lists/emphasis, tables, code, escapes, incomplete input and link handling")
}
check((Array.isArray(bundle) ? bundle[0] : bundle).output)
