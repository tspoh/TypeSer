import * as authoring$ from "../../platform/configurator/source-authoring.ts"
import {checkSourceAuthoring$} from "../runtime/source-authoring-checks.ts"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import vm from "node:vm"
import {spawnSync} from "node:child_process"
import {stripTypeScriptTypes} from "node:module"
import {fileURLToPath} from "node:url"
import {parse} from "@babel/parser"
import {createServer} from "vite"

function checkSiteImports$() {
    const root$ = fileURLToPath(new URL("../../../", import.meta.url))
    const generator$ = fs.readFileSync(path.join(root$, "src/platform/configurator/save-to-ts.ts"), "utf8")
    const function$ = parse(generator$, {sourceType: "module", plugins: ["typescript"]}).program.body
        .find(node$ => node$.type === "FunctionDeclaration" && node$.id.name === "generatedImports$")
    assert.ok(function$, "Test the current generatedImports$ implementation")
    class fixture_entity {}
    class md_form {}
    fixture_entity.src_path_$ = "path=src/fixture/md.tsx:1"
    md_form.src_path_$ = "path=src/platform/metadata/metadata.ts:1"
    const host$ = {sourceReferences$: authoring$.sourceReferences$, relativeImportPath$: authoring$.relativeImportPath$, sourceName$: class$ => class$.name,
        md_root: {children: {fixture_entity, md_form}}}
    const imports$ = vm.runInNewContext(stripTypeScriptTypes(generator$.slice(function$.start, function$.end), {mode: "transform"}) + "\ngeneratedImports$", host$)
    const actualDriver$ = 'export function message$() {return "The fixture_entity must confirm physical receipt."}'
    assert.ok(actualDriver$.includes("The fixture_entity must confirm physical receipt."), "Exercise a neutral literal with the excluded metadata class name")
    const generate$ = code$ => imports$(code$, [], [], "../md", true, "solutions/work/sites/app$/forms/fixture_form.tsx", module$ => module$.startsWith("src/platform/"))
    const aliased$ = '/*<<MD*/ export class trigger extends generated_base {} /*MD>>*/\nexport {trigger as task_trigger};'
    assert.deepEqual([...authoring$.sourceReferences$(aliased$, "outside-md")], ["trigger"]);
    assert.throws(() => authoring$.sourceReferences$(aliased$.replace("class trigger ", "class other "), "outside-md"), /trigger/);
    assert.ok(!generate$(actualDriver$).includes("fixture_entity"), "Neutral message must not invent a fixture_entity import")
    assert.throws(() => generate$(actualDriver$ + "\nfixture_entity.adjust_value$();"), /fixture_entity - missing/, "A genuine excluded metadata reference still fails")
    assert.throws(() => generate$('message$(`Value: ${fixture_entity.name}`);'), /fixture_entity - missing/, "Template interpolation is a real dependency")

    for (const root of ["solutions.demo/demo_typeser", "solutions/tasks"]) {
        const canonical = root + "/forms/fixture.tsx"
        const projected = root + "/sites/app$/forms/fixture.tsx"
        const customImports = [
            'import "../../../src/platform/core/key-names";',
            'export {fixture} from "../helpers";',
            'export * from "../shared";',
            'import "./fixture.css";',
            'import query from "../triggers/fixture.sql?raw";',
        ].join("\n")
        const specifiers = text => parse(text, {sourceType: "module"}).program.body.map(node => node.source.value)
        const targets = (text, file) => specifiers(text).map(module => path.posix.join(path.posix.dirname(file), module))
        const relocated = authoring$.relocateSourceImports$(customImports, canonical, projected)
        assert.deepEqual(targets(relocated, projected), targets(customImports, canonical))
        assert.equal(targets(relocated, projected)[0], "src/platform/core/key-names")
        assert.ok(fs.existsSync(path.join(root$, targets(relocated, projected)[0] + ".ts")))
    }

    const catalogSource$ = `class FixtureCatalog extends md_catalog {
        static spec_$ = {
            static$: () => ({characteristics_binding_$: () => ({value_register$: FixtureValues,
                applicability_$: {membership_register$: FixtureMembership}})}),
            staticFieldValues$: () => ({})
        }
    }`
    const generatedCatalog$ = "class FixtureCatalog extends md_catalog { static spec_$ = {staticFieldValues$: () => ({})} }"
    const savedCatalog$ = authoring$.preserveClassExtensions$(catalogSource$, generatedCatalog$)
    const projectedCatalog$ = authoring$.preserveClassExtensions$(catalogSource$, generatedCatalog$, undefined,
        new Set(["characteristics_binding_$"]))
    assert.ok(!projectedCatalog$.includes("characteristics_binding_$"))
    for (const name$ of ["FixtureMembership", "FixtureValues"]) {
        assert.ok(authoring$.sourceReferences$(savedCatalog$).has(name$), "Save to TS retains " + name$)
        assert.ok(!authoring$.sourceReferences$(projectedCatalog$).has(name$), "Save Sites omits " + name$)
    }

    const source$ = `/*<<MD*/import {app_site, fixture_entity, fixture_request} from "src/fixture/md";/*MD>>*/
        /*<<MD*/export class fixture_form {static sites$ = [app_site.fixture_site$]}/*MD>>*/
        export function message$() {return [fixture_request, "The fixture_entity must confirm physical receipt."]}`
    const project$ = source$ => {
        const projected$ = authoring$.projectSiteFormImports$(source$, "src/fixture/forms/fixture_form.tsx", "src/fixture/md.tsx", "../md", ["fixture_request", "fixture_result"], "")
        return authoring$.normalizeManagedImports$(authoring$.replaceSourceBlocks$(projected$.source$, [projected$.imports$, "export class fixture_form {}"]),
            projected$.imports$, "src/fixture/sites/fixture_site$/forms/fixture_form.tsx", 0, projected$.source$, false)
    }
    const temporaryRoot$ = path.resolve(".local/source-checks"); fs.mkdirSync(temporaryRoot$, {recursive: true})
    const directory$ = fs.mkdtempSync(path.join(temporaryRoot$, "r1-site-imports-"))
    try {
        fs.mkdirSync(path.join(directory$, "forms"))
        fs.writeFileSync(path.join(directory$, "md.ts"), "export class fixture_request {}\nexport class fixture_result {}\n")
        fs.writeFileSync(path.join(directory$, "tsconfig.json"), JSON.stringify({compilerOptions: {noEmit: true, strict: true, target: "ESNext", module: "ESNext", moduleResolution: "bundler", types: [], skipLibCheck: true}, files: ["md.ts", "forms/fixture_form.ts"]}))
        const compile$ = () => spawnSync(process.execPath, [path.join(root$, "node_modules/typescript/bin/tsc"), "--project", path.join(directory$, "tsconfig.json")], {encoding: "utf8", windowsHide: true})
        fs.writeFileSync(path.join(directory$, "forms/fixture_form.ts"), project$(source$))
        const positive$ = compile$()
        assert.equal(positive$.status, 0, positive$.stdout + positive$.stderr)
        fs.writeFileSync(path.join(directory$, "forms/fixture_form.ts"), project$(source$.replace("return [fixture_request,", "return [fixture_entity, fixture_request,")))
        const negative$ = compile$()
        assert.notEqual(negative$.status, 0, "Missing site export must fail TypeScript compilation")
        assert.match(negative$.stdout + negative$.stderr, /has no exported member 'fixture_entity'/)
    } finally {
        assert.equal(path.dirname(path.resolve(directory$)), temporaryRoot$)
        assert.ok(path.basename(directory$).startsWith("r1-site-imports-"))
        fs.rmSync(directory$, {recursive: true})
    }
    console.log("PASS: neutral literal fixture, excluded-class guard, and positive/negative site import compilation")
}

async function checkDynamicViewSave$() {
    const source$ = fs.readFileSync(new URL("../../platform/configurator/save-to-ts.ts", import.meta.url), "utf8")
    const names$ = ["classSourceFilePath$", "formAutoImportModulePath$", "relativeModulePath$", "dynamicViewTypeImports$", "saveDynamicViewInitializersToTs$", "readAuthoringSource$", "writeFiles$", "valuePayload$"]
    const functions$ = parse(source$, {sourceType: "module", plugins: ["typescript"]}).program.body
        .map(node$ => node$.type === "ExportNamedDeclaration" ? node$.declaration : node$)
        .filter(node$ => node$?.type === "FunctionDeclaration" && names$.includes(node$.id.name))
    assert.equal(functions$.length, names$.length, "Exercise the actual Dynamic View source-save path")
    class md_form {}
    class fixture_form extends md_form {}
    class second_form extends md_form {}
    class sys_string {}
    class md_dynamic_view {}
    fixture_form.src_path_$ = "path=src/test/fixtures/source/forms/fixture_form.tsx:1"
    second_form.src_path_$ = "path=src/test/fixtures/source/forms/second_form.tsx:1"
    sys_string.src_path_$ = "path=src/platform/metadata/metadata.ts:1"
    const store$ = Symbol("source fixture")
    const view$ = new md_dynamic_view()
    const query$ = "select 'fixture_entity', '/*<<MD*/', '/*MD>>*/', '${value$}', '`', '\\'"
    view$[store$] = {fields$: true, query_text$: query$}
    view$.fields$ = {iterate: function* () {yield {field$: {field$: "text$", value_type$: sys_string}}}}
    view$.metadata_$ = {fields_$: {fields$: {valueToJSON$: () => '[{field$: {field$: "text$", value_type$: sys_string}}]'}}}
    const original$ = `/*<<MD*/import "./before.css"; import query$ from './query.sql?raw';
        import type {sys_string as Text$} from "src/platform/metadata/metadata";
        import "./after.css";/*MD>>*/
        /*<<MD*/function view$(): object {const braces$ = /}/; return {query$: \`nested: \${({text$: "}"}).text$}\`, braces$}}
        export class fixture_form {}/*MD>>*/
        export function custom$(value$: Text$) {return [query$, value$, "/*<<MD*/ fixture_entity /*MD>>*/"]}`
    const files$ = new Map([["src/test/fixtures/source/forms/fixture_form.tsx", original$], ["src/test/fixtures/source/forms/second_form.tsx", original$]])
    let writes$ = 0, completions$ = 0, protocol$ = 2
    const host$ = {...authoring$, md_form, md_dynamic_view, STORE_PATH: store$, __DEV_TOKEN__: "fixture", Ref: class {},
        md_settings: class {}, md_subsystem: class {}, md_api_resource: class {}, persistentGuid$: () => undefined,
        sourceName$: type$ => type$.name, classToken$: type$ => typeof type$ === "function", createMdTsSourceContext$: () => ({}),
        devPost$: async (endpoint$, request$) => {
            if (endpoint$ === "get-md") return {ok: 1, source_protocol: protocol$, content: files$.get(request$.filePath)}
            if (endpoint$ === "save-files") {
                for (const file$ of request$) {
                    assert.equal(file$.wholeFile, true)
                    assert.equal(file$.expectedContent, files$.get(file$.filePath), "Exact baseline accompanies every AST-prepared TS write")
                    assert.equal(file$.replacement2, undefined)
                    authoring$.validateSourceSyntax$(file$.replacement)
                }
                writes$++
                for (const file$ of request$) files$.set(file$.filePath, file$.replacement)
                return {ok: 1, save_id: "fixture", written: request$.length}
            }
            assert.equal(endpoint$, "complete-save-files", "Source sync must use the controlled batch, never textual replace-md")
            completions$++
            return {ok: 1}
        }}
    const api$ = vm.runInNewContext(stripTypeScriptTypes(functions$.map(node$ => source$.slice(node$.start, node$.end)).join("\n"), {mode: "transform"}) +
        "\n({saveDynamicViewInitializersToTs$, writeFiles$})", host$)
    const update$ = {form$: fixture_form, field_name$: "view$", next$: view$}
    await api$.saveDynamicViewInitializersToTs$([update$])
    const saved$ = files$.get("src/test/fixtures/source/forms/fixture_form.tsx")
    assert.equal(writes$, 1); assert.equal(completions$, 1)
    assert.equal(authoring$.sourceOutsideMdBlocks$(saved$), authoring$.sourceOutsideMdBlocks$(original$), "Source sync preserves custom raw/CSS imports and functions")
    assert.ok(saved$.includes('import query$ from "./query.sql?raw"'))
    assert.ok(saved$.includes('import {sys_string} from "src/platform/metadata/metadata"'))
    assert.ok(saved$.includes('import type {sys_string as Text$}'))
    assert.ok(saved$.indexOf('./before.css') < saved$.indexOf('./query.sql?raw') && saved$.indexOf('./after.css') > saved$.indexOf('./query.sql?raw'))
    const code$ = authoring$.sourceMdBlockContents$(saved$, 2)[1]
    const initializer$ = parse(code$, {sourceType: "module", plugins: ["typescript"]}).program.body.find(node$ => node$.type === "FunctionDeclaration")
    const value$ = vm.runInNewContext(stripTypeScriptTypes(code$.slice(initializer$.start, initializer$.end)) + "\nview$()",
        {__IS_DEV__: 1, keyNames$: {text$: "text$"}, sys_string})
    assert.equal(value$.query_text$, query$, "SQL, interpolation text and marker strings survive AST source sync")
    assert.equal(value$.fields$[0].field$.field$, "text$")
    await api$.saveDynamicViewInitializersToTs$([update$])
    assert.equal(files$.get("src/test/fixtures/source/forms/fixture_form.tsx"), saved$, "Dynamic View save is idempotent")
    await assert.rejects(api$.saveDynamicViewInitializersToTs$([update$, {...update$, form$: second_form, field_name$: "absent$"}]), /exactly one declaration/)
    assert.equal(writes$, 2, "All files are prepared before a missing initializer can cause a partial write")
    await assert.rejects(api$.writeFiles$([{filePath$: "fixture.tsx", replacement$: "const broken$ = {", wholeFile$: true}]))
    assert.equal(writes$, 2, "Malformed TS never reaches the file transport")
    protocol$ = 1
    await assert.rejects(api$.saveDynamicViewInitializersToTs$([update$]), /protocol 2/)
    assert.equal(writes$, 2)
    console.log("PASS: actual Dynamic View serialization/save, AST imports, exact baselines, batch preflight and protocol/syntax failures")
}

async function checkViteAssets$() {
    const temporaryRoot$ = path.resolve(".local/source-checks"); fs.mkdirSync(temporaryRoot$, {recursive: true})
    const directory$ = fs.mkdtempSync(path.join(temporaryRoot$, "r1-source-assets-"))
    let server$
    try {
        const query$ = "select 'fixture_entity', '/*<<MD*/', '/*MD>>*/', '${literal$}'"
        fs.writeFileSync(path.join(directory$, "query.sql"), query$)
        fs.writeFileSync(path.join(directory$, "form.module.css"), ".fixture_entity { color: red; }")
        fs.writeFileSync(path.join(directory$, "before.css"), ".before { color: blue; }")
        fs.writeFileSync(path.join(directory$, "after.css"), ".after { color: green; }")
        const source$ = `/*<<MD*/import "./before.css"; import query$ from "./query.sql?raw";
            import styles$ from "./form.module.css"; import "./after.css";/*MD>>*/
            /*<<MD*/export function assets$() {return {query$, styles$}}/*MD>>*/`
        const rewritten$ = authoring$.normalizeManagedImports$(authoring$.replaceSourceBlocks$(source$, ['', authoring$.sourceMdBlockContents$(source$, 2)[1]]), '', 'assets.tsx', 0, source$)
        fs.writeFileSync(path.join(directory$, "assets.tsx"), rewritten$)
        server$ = await createServer({root: directory$, configFile: false, envFile: false, cacheDir: path.join(directory$, ".vite"),
            logLevel: "silent", server: {middlewareMode: true, ws: false, watch: null}, optimizeDeps: {noDiscovery: true},
            css: {modules: {generateScopedName: "[local]__fixture"}}})
        const assets$ = (await server$.ssrLoadModule('/assets.tsx')).assets$()
        assert.equal(assets$.query$, query$, "Vite loads raw SQL as exact text after Save to TS normalization")
        assert.equal(assets$.styles$.fixture_entity, "fixture_entity__fixture", "Vite processes the preserved CSS module import")
        for (const file$ of ["before.css", "after.css"]) assert.ok((await server$.transformRequest('/' + file$)).code.includes("color:"))
        for (const [name$, import$] of [["raw", 'import text$ from "./absent.sql?raw"; export function read$() {return text$}'],
            ["css", 'import "./absent.css"; export function read$() {}']]) {
            // Missing files are intentional negative fixtures; Vite must reject them.
            fs.writeFileSync(path.join(directory$, `missing-${name$}.ts`), import$)
            await assert.rejects(server$.ssrLoadModule(`/missing-${name$}.ts`), /absent\.(sql|css)/)
        }
        console.log("PASS: Vite raw SQL/CSS module/side-effect loading and missing raw/CSS rejection")
    } finally {
        await server$?.close()
        assert.equal(path.dirname(path.resolve(directory$)), temporaryRoot$)
        assert.ok(path.basename(directory$).startsWith("r1-source-assets-"))
        fs.rmSync(directory$, {recursive: true})
    }
}

async function checkPublicTreeWrappers$() {
    const root$ = fileURLToPath(new URL("../../../", import.meta.url))
    const manifest$ = JSON.parse(fs.readFileSync(path.join(root$, "package.json"), "utf8"))
    assert.equal(manifest$.exports["./tree-wrappers"], "./src/platform/metadata/tree-wrappers.ts",
        "package.json must expose public typeser/tree-wrappers entry point")
    const server$ = await createServer({
        root: root$,
        configFile: false,
        envFile: false,
        logLevel: "silent",
        server: {middlewareMode: true, ws: false, watch: null},
        optimizeDeps: {noDiscovery: true},
        define: {__IS_DEV__: "1"},
        resolve: {
            alias: {
                "src/platform": path.join(root$, "src/platform"),
                "typeser/tree-wrappers": path.join(root$, manifest$.exports["./tree-wrappers"]),
            },
        },
    })
    try {
        const publicMod$ = await server$.ssrLoadModule("typeser/tree-wrappers")
        const internalMod$ = await server$.ssrLoadModule("src/platform/metadata/tree-wrappers")
        for (const name$ of ["attr_table_wrapper", "attr_tree_wrapper", "attr_list_wrapper"]) {
            assert.equal(typeof publicMod$[name$], "function", `Public typeser/tree-wrappers must export ${name$}`)
            assert.equal(publicMod$[name$], internalMod$[name$], `${name$} must preserve identical class identity across public and legacy imports`)
        }
        console.log("PASS: public typeser/tree-wrappers export preserves exact class identity with legacy alias")
    } finally {
        await server$.close()
    }
}

console.log(`PASS: ${checkSourceAuthoring$(authoring$).length} metadata source authoring checks`)
checkSiteImports$()
await checkDynamicViewSave$()
await checkViteAssets$()
await checkPublicTreeWrappers$()
