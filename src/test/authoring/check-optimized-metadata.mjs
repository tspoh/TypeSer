import assert from "node:assert/strict"
import path from "node:path"
import {Script} from "node:vm"
import {build} from "vite"
import {runtimeBuild} from "../../tooling/package-sources.mjs"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

// Keep construction and validation in the same chunk so both use the production property dictionary.
async function check(optimized) {
    const root = path.resolve(import.meta.dirname, "../../..")
    const entry = path.resolve(import.meta.dirname, "optimized-metadata-fixture.mjs")
    const {minify, terserOptions} = runtimeBuild()
    const bundle = await build({
        root, configFile: false, envFile: false, logLevel: "error",
        resolve: {alias: {src: path.join(root, "src"), "typeser-apps.json": path.join(root, "common-resources/typeser-demo-apps.json")}},
        define: {__IS_DEV__: optimized ? "0" : "1", __DEV_TOKEN__: '"fixture"', "process.env.NODE_ENV": '"production"'},
        build: {write: false, minify: optimized ? minify : false, terserOptions, target: "esnext",
            lib: {entry, name: "MetadataCheck", formats: ["iife"]}},
    })
    const browser = createFixtureBrowserContext()
    new Script([bundle].flat().flatMap(o => o.output).find(f => f.isEntry).code).runInContext(browser, {timeout: 30000})
    const {errors, results, field, state, mode} = JSON.parse(browser.MetadataCheck.exercise())
    assert.equal(field !== "data_sets$", optimized)
    assert.equal(errors.length, 3)
    assert.match(errors[0], /unresolved accounting flag/)
    assert.match(errors[1], /unresolved accounting flag/)
    assert.match(errors[2], /available only for dimensions/)
    assert.equal(state, "disabled")
    assert.equal(mode, "inaccessible")
    assert.deepEqual(results, ["sql", "sql", "onec", "onec"].map(language => ["SELECT 7", language, language]))
    const selection = JSON.parse(await browser.MetadataCheck.exerciseSelection())
    assert.equal(selection.calls.length, 1)
    const [call] = selection.calls
    assert.equal(call.end.period_adjustment, 17)
    assert.equal(call.end.inclusive, false)
    assert.equal(call.order, "8")
    assert.equal(call.descending, true)
    assert.deepEqual(call.filter, {id:"8", value:null})
    assert.equal(selection.errors.length, 4)
    for (const error of selection.errors.slice(0,3)) assert.match(error, /ASC or DESC/)
    assert.match(selection.errors[3], /period adjustment/)
    console.log("PASS accounting flags, record selection and report metadata", optimized ? "with property mangling" : "in development")
}

await check(false)
await check(true)
