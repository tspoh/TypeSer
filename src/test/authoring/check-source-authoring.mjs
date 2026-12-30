import * as authoring$ from "../../platform/configurator/source-authoring.ts"
import {checkSourceAuthoring$} from "../runtime/source-authoring-checks.ts"
import {checkModel} from "./check-model.mjs"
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
    const functions$ = parse(generator$, {sourceType: "module", plugins: ["typescript"]}).program.body
    const function$ = functions$.find(node$ => node$.type === "FunctionDeclaration" && node$.id.name === "generatedImports$")
    assert.ok(function$, "Test the current generatedImports$ implementation")
    class fixture_entity {}
    class md_form {}
    fixture_entity.src_path_$ = "path=src/fixture/md.tsx:1"
    md_form.src_path_$ = "path=src/platform/metadata/metadata.ts:1"
    const host$ = {sourceReferences$: authoring$.sourceReferences$, relativeImportPath$: authoring$.relativeImportPath$, sourceName$: class$ => class$.name,
        md_root: {children: {fixture_entity, md_form}}}
    const imports$ = vm.runInNewContext(stripTypeScriptTypes(generator$.slice(function$.start, function$.end)) + "\ngeneratedImports$", host$)
    const actualDriver$ = 'export function message$() {return "The fixture_entity must confirm physical receipt."}'
    assert.ok(actualDriver$.includes("The fixture_entity must confirm physical receipt."), "Exercise a neutral literal with the excluded metadata class name")
    const generate$ = code$ => imports$(code$, [], [], "../md", true, "solutions/work/sites/app$/forms/fixture_form.tsx", {allowedExternalModule$: module$ => module$.startsWith("src/platform/")})
    const formFile$ = "src/fixture/forms/fixture_form.tsx"
    const template$ = functions$.find(node$ => node$.type === "FunctionDeclaration" && node$.id.name === "newFormFile$")
    const newForm$ = vm.runInNewContext(stripTypeScriptTypes(generator$.slice(template$.start, template$.end)) + "\nnewFormFile$",
        {normalizeFormImports$: authoring$.normalizeFormImports$})
    const initialCode$ = "export type Form = typeof fixture_form; export class fixture_form extends md_form {}"
    const initialImports$ = generate$(initialCode$)
    const created$ = newForm$(initialImports$, initialCode$, "fixture_form", formFile$)
    assert.equal(authoring$.formMetadataSource$(created$, formFile$), initialCode$)
    assert.ok(created$.slice(0, created$.indexOf("/*<<MD*/")).includes('import {md_form}') && created$.includes("function FormJSX("))
    assert.equal(authoring$.normalizeFormImports$(created$, initialImports$, formFile$), created$)
    const normalize$ = (source$, required$) => authoring$.normalizeFormImports$(source$, required$, formFile$)
    const language$ = 'import {q_dynamic_query_language} from "src/platform/query/query-metadata";'
    const public$ = 'import {q_dynamic_query_language} from "typeser/query/dynamic-view";'
    const body$ = '/*<<MD*/export class fixture_form {read() {return q_dynamic_query_language.onec$}}/*MD>>*/'
    for (const line$ of [public$, language$]) {
        const existing$ = line$ + "\n" + body$
        assert.equal(normalize$(existing$, language$), existing$)
        assert.equal(normalize$(existing$, public$), existing$)
    }
    const missing$ = normalize$('import {md_form} from "typeser";\n' + body$, language$)
    assert.ok(missing$.includes(public$))
    assert.equal(normalize$(missing$, language$), missing$)
    assert.throws(() => normalize$(public$.replace('dynamic-view', 'other') + "\n" + body$, language$), /expected q_dynamic_query_language/)
    const uiPeriod$ = 'import {sys_standard_period} from "src/platform/ui/field/field-period/standard-period";'
    const queryPeriod$ = 'import {sys_standard_period} from "src/platform/query/query-metadata";'
    const custom$ = '\n/*<<MD*/export class fixture_form {}/*MD>>*/\nexport const period = sys_standard_period;'
    const managed$ = '\n/*<<MD*/export class fixture_form {read() {return sys_standard_period}}/*MD>>*/'
    for (const [owner$, other$] of [[uiPeriod$, queryPeriod$], [queryPeriod$, uiPeriod$]]) {
        for (const imports$ of [owner$ + other$, other$ + owner$]) {
            assert.equal(normalize$(owner$ + custom$, imports$), owner$ + custom$)
            assert.throws(() => normalize$(owner$ + managed$, imports$), /incompatible generated import sys_standard_period/)
            assert.throws(() => normalize$(custom$, imports$), /incompatible generated import sys_standard_period/)
        }
        assert.throws(() => normalize$(owner$ + managed$, other$), /expected sys_standard_period/)
    }
    const draft$ = 'import "./before.css";\n/*<<MD*/export class fixture_form {read() {return fixture_entity}}/*MD>>*/'
    const sources$ = new Map([["src/fixture/md.tsx", "export class fixture_entity {}"],
        ["src/fixture/md-forms.tsx", '/*<<MD*/import {fixture_form} from "./forms/fixture_form"; export const forms = [fixture_form];/*MD>>*/'],
        [formFile$, draft$]])
    const completed$ = authoring$.normalizeAuthoringImports$(draft$, formFile$, sources$)
    assert.ok(completed$.startsWith('import "./before.css";\nimport {fixture_entity} from "../md";'))
    assert.equal(authoring$.normalizeAuthoringImports$(completed$, formFile$, sources$), completed$)
    const manual$ = 'import {path as fixture_entity} from "src/platform/query/custom";\n/*<<MD*/export class fixture_form {}/*MD>>*/\nexport const view = fixture_entity();'
    assert.equal(authoring$.normalizeAuthoringImports$(manual$, formFile$, sources$), manual$)
    class renamed_entity {}
    class deleted_entity {}
    class new_form {}
    const snapshot$ = (class$, row$ = {}) => ({class$, row$})
    const originalClasses$ = [snapshot$(renamed_entity), snapshot$(deleted_entity, {marked_deleted$: true}), snapshot$(new_form, {is_new$: true})]
    host$.sourceName$ = class$ => class$ === renamed_entity ? "current_entity" : class$.name
    const before$ = 'import "./setup";\nimport {renamed_entity, deleted_entity, extra} from "../md";\n/*<<MD*/class Form { run() {return renamed_entity} }/*MD>>*/'
    const previousImports$ = imports$(authoring$.formMetadataSource$(before$, formFile$), [], originalClasses$.slice(0, 2), "../md", true, formFile$, {originalClasses$})
    assert.match(previousImports$, /import \{deleted_entity, renamed_entity\} from "\.\.\/md"/)
    const after$ = authoring$.replaceSourceBlocks$(before$, ["class Form { run() {return current_entity} }"])
    const saved$ = authoring$.normalizeFormImports$(after$, 'import {current_entity} from "../md";', formFile$, previousImports$)
    assert.ok(saved$.startsWith('import "./setup";\nimport {extra, current_entity} from "../md";'))
    assert.equal(authoring$.normalizeFormImports$(saved$, 'import {current_entity} from "../md";', formFile$, previousImports$), saved$)
    class attached_entity {}
    attached_entity.src_path_$ = "path=src/fixture/forms/old_form.tsx:1"
    const crossCode$ = "class Form { run() {return attached_entity} }"
    const oldLocation$ = imports$(crossCode$, [], [], "../md", true, formFile$, {originalClasses$: [snapshot$(attached_entity)]})
    const targetModules$ = new Map([[attached_entity, "src/fixture/forms/new_form"], [new_form, "src/fixture/forms/new_form"]])
    const newLocation$ = imports$(crossCode$, [], [], "../md", true, formFile$, {targetModules$})
    const otherForm$ = 'import "./before";\nimport {attached_entity} from "./old_form";\nimport "./after";\n/*<<MD*/' + crossCode$ + '/*MD>>*/'
    const moved$ = authoring$.normalizeFormImports$(otherForm$, newLocation$, formFile$, oldLocation$)
    assert.deepEqual(authoring$.sourceModulePaths$(moved$).slice(0, 3), ["./before", "./new_form", "./after"])
    assert.equal(authoring$.normalizeFormImports$(moved$, newLocation$, formFile$, oldLocation$), moved$)
    assert.match(imports$("new_form.open()", [], [], "../md", true, formFile$, {targetModules$}), /import \{new_form\} from "\.\/new_form"/)
    assert.throws(() => authoring$.normalizeAuthoringImports$(draft$.replace("/*<<MD*/", "").replace("/*MD>>*/", ""), formFile$, sources$), /exactly one form metadata block/)
    assert.throws(() => authoring$.normalizeAuthoringImports$('/*<<MD*//*MD>>*/' + draft$, formFile$, sources$), /exactly one form metadata block/)
    assert.equal(authoring$.normalizeAuthoringImports$('export const helper = 1;', 'src/fixture/forms/helper.ts', sources$), 'export const helper = 1;')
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

    // The document owns a lazy class list. Site projections must never retain server-only references.
    const previousDoc$ = "class invoice extends md_document { static posting_registers_$() {return [stock, sales]} static spec_$ = {} }"
    const document$ = "class invoice extends md_document { static spec_$ = {} }"
    const generateInvoice$ = list$ => document$.replace("static spec_$", "static override readonly posting_registers_$ = () => [" + list$ + "] as const\n static spec_$")
    const saveDoc$ = (before$, after$) => authoring$.preserveClassExtensions$(before$,after$,undefined,undefined,undefined,undefined,true)
    const renamedInvoice$ = saveDoc$(previousDoc$,generateInvoice$("renamed_sales, stock"))
    assert.equal(renamedInvoice$,generateInvoice$("renamed_sales, stock"))
    assert.equal(saveDoc$(renamedInvoice$, renamedInvoice$),renamedInvoice$)
    assert.equal(saveDoc$(renamedInvoice$, generateInvoice$("")),generateInvoice$(""))
    assert.equal(saveDoc$(renamedInvoice$,document$),document$)
    assert.equal(authoring$.preserveClassExtensions$(renamedInvoice$,document$,undefined,new Set(["posting_registers_$"])),document$)
    assert.throws(()=>saveDoc$(previousDoc$.replace("[stock, sales]","custom()"),document$),/literal list/)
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

    const source$ = `import {app_site, fixture_entity, fixture_request} from "src/fixture/md";
        /*<<MD*/export class fixture_form {static sites$ = [app_site.fixture_site$]}/*MD>>*/
        export function message$() {return [fixture_request, "The fixture_entity must confirm physical receipt."]}`
    const project$ = source$ => {
        const projected$ = authoring$.projectSiteFormImports$(source$, "src/fixture/forms/fixture_form.tsx", "src/fixture/md.tsx", "../md", ["fixture_request", "fixture_result"], [], new Set(["app_site", "fixture_entity"]))
        return authoring$.normalizeFormImports$(authoring$.replaceSourceBlocks$(projected$.source$, ["export class fixture_form {}"]),
            projected$.imports$, "src/fixture/sites/fixture_site$/forms/fixture_form.tsx", projected$.obsoleteImports$)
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
    const formTargets$ = [
        {name$: "included_card", canonicalPath$: "src/fixture/forms/included_card.tsx", siteModule$: "./included_card"},
        {name$: "excluded_card", canonicalPath$: "src/fixture/forms/excluded_card.tsx"},
    ]
    const crossFormCanonical$ = [
        'import {included_card as CardAlias, type IncludedParams$} from "./included_card";',
        'import type {ExcludedParams$} from "./excluded_card";',
        'import {included_card} from "./included_card";',
        '/*<<MD*/export class fixture_form {}/*MD>>*/',
        'export function open$(p$: IncludedParams$, e$?: ExcludedParams$) { return [CardAlias, included_card, p$, e$]; }',
    ].join("\n")
    const crossFormRelocated$ = authoring$.relocateSourceImports$(
        crossFormCanonical$,
        "src/fixture/forms/fixture_form.tsx",
        "src/fixture/sites/fixture_site$/forms/fixture_form.tsx",
    )
    const crossFormProjected$ = authoring$.projectSiteFormImports$(
        crossFormRelocated$,
        "src/fixture/sites/fixture_site$/forms/fixture_form.tsx",
        "src/fixture/md.tsx",
        "../md",
        ["fixture_request"],
        formTargets$,
    )
    assert.deepEqual(crossFormProjected$.missingForms$, [], "Included form and type-only excluded form imports must pass")
    const crossFormFinal$ = authoring$.normalizeFormImports$(
        authoring$.replaceSourceBlocks$(crossFormProjected$.source$, ["export class fixture_form {}"]),
        crossFormProjected$.imports$,
        "src/fixture/sites/fixture_site$/forms/fixture_form.tsx",
    )
    assert.ok(crossFormFinal$.includes('from "./included_card"'), "Included form imports must rewrite to site projection")
    assert.ok(!crossFormFinal$.includes("../../../forms/included_card"), "Included form must not import canonical form")
    assert.ok(crossFormFinal$.includes('import type {ExcludedParams$} from "../../../forms/excluded_card"'), "Excluded form type-only import stays canonical")
    assert.ok(crossFormFinal$.includes("included_card as CardAlias"), "Included form import alias must be preserved")

    const crossFormMissingValue$ = authoring$.relocateSourceImports$(
        'import {excluded_card, type ExcludedParams$} from "./excluded_card";\n/*<<MD*/export class fixture_form {}/*MD>>*/\nexport const x$ = excluded_card;\n',
        "src/fixture/forms/fixture_form.tsx",
        "src/fixture/sites/fixture_site$/forms/fixture_form.tsx",
    )
    const crossFormMissingScan$ = authoring$.projectSiteFormImports$(
        crossFormMissingValue$,
        "src/fixture/sites/fixture_site$/forms/fixture_form.tsx",
        "src/fixture/md.tsx",
        "../md",
        [],
        formTargets$,
    )
    assert.deepEqual(crossFormMissingScan$.missingForms$, ["excluded_card"], "Excluded form value import must be reported")

    const siteFile$ = "src/fixture/sites/fixture_site$/forms/fixture_form.tsx"
    const bare$ = 'import "./included_card";\nimport "../md";\nimport "./excluded_card";\n/*<<MD*/export class fixture_form {}/*MD>>*/'
    const bareSite$ = authoring$.projectSiteFormImports$(authoring$.relocateSourceImports$(bare$, formFile$, siteFile$),
        siteFile$, "src/fixture/md.tsx", "../md", [], formTargets$)
    assert.deepEqual(authoring$.sourceModulePaths$(bareSite$.source$), ["./included_card", "../md", "../../../forms/excluded_card"])
    assert.deepEqual(bareSite$.missingForms$, ["excluded_card"], "A bare import executes the form and requires its inclusion on the site")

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
    const original$ = `import "./before.css"; import query$ from './query.sql?raw';
        import type {sys_string as Text$} from "src/platform/metadata/metadata";
        import "./after.css";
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
    const api$ = vm.runInNewContext(stripTypeScriptTypes(functions$.map(node$ => source$.slice(node$.start, node$.end)).join("\n")) +
        "\n({saveDynamicViewInitializersToTs$, writeFiles$})", host$)
    const update$ = {form$: fixture_form, field_name$: "view$", next$: view$}
    await api$.saveDynamicViewInitializersToTs$([update$])
    const saved$ = files$.get("src/test/fixtures/source/forms/fixture_form.tsx")
    assert.equal(writes$, 1); assert.equal(completions$, 1)
    assert.equal(saved$.slice(saved$.indexOf("export function custom$(")), original$.slice(original$.indexOf("export function custom$(")), "Source sync preserves custom code verbatim")
    assert.ok(saved$.includes("import query$ from './query.sql?raw'"))
    assert.ok(saved$.includes('import {sys_string} from "src/platform/metadata/metadata"'))
    assert.ok(saved$.includes('import type {sys_string as Text$}'))
    assert.ok(saved$.indexOf('./before.css') < saved$.indexOf('./query.sql?raw') && saved$.indexOf('./after.css') > saved$.indexOf('./query.sql?raw'))
    const code$ = authoring$.sourceMdBlockContents$(saved$, 1)[0]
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
        const source$ = `import "./before.css"; import query$ from "./query.sql?raw";
            import styles$ from "./form.module.css"; import "./after.css";
            /*<<MD*/export class Form {}/*MD>>*/
            export function assets$() {return {query$, styles$}}`
        const rewritten$ = authoring$.normalizeFormImports$(authoring$.replaceSourceBlocks$(source$, ["export class Form {}"]), "", "assets.tsx")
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
                "typeser/query/dynamic-view": path.join(root$, manifest$.exports["./query/dynamic-view"]),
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

        // PUB-05: verify master$ validation on md_independent_info_register dimensions and rejection elsewhere.
        const md$ = await server$.ssrLoadModule("src/platform/metadata/metadata.ts")
        const init$ = await server$.ssrLoadModule("src/platform/metadata/metadata-init.ts")
        const reg$ = await server$.ssrLoadModule("src/platform/metadata/independent-info-register.ts")
        const view$ = await server$.ssrLoadModule("typeser/query/dynamic-view")
        const query$ = await server$.ssrLoadModule("src/platform/query/query-metadata")
        const period$ = await server$.ssrLoadModule("src/platform/ui/field/field-period/standard-period")
        assert.equal(typeof query$.q_dynamic_query_language, "function")
        assert.equal(view$.q_dynamic_query_language, query$.q_dynamic_query_language)
        for (const key$ of ["sys_standard_period", "sys_standard_period_variant"]) {
            assert.equal(typeof query$[key$], "function")
            assert.equal(typeof period$[key$], "function")
            assert.notEqual(query$[key$], period$[key$])
        }
        console.log("PASS: Dynamic View re-export and separate UI and report period classes")
        init$.initRootMetadata()
        class SampleCat extends md$.md_catalog {}
        class SampleDoc extends md$.md_document {}
        class SamplePlan extends md$.md_characteristic_type_plan {}
        class SampleEnum extends md$.md_enum {}
        class UnionObj extends md$.md_ref_union { static types_$ = [SampleCat, SampleDoc] }
        class UnionEnum extends md$.md_ref_union { static types_$ = [SampleEnum] }
        class ScalarRefCat extends md$.md_scalar_ref_union { static types_$ = [md$.sys_string, SampleCat] }
        class ScalarOnly extends md$.md_scalar_ref_union { static types_$ = [md$.sys_string, md$.sys_int] }

        const makeField$ = (Role$, value_type$, kind$, master$ = true, main_filter$ = undefined) => Object.defineProperties(Object.create(Role$.prototype), {
            name$: {value: "f$"},
            value_type$: {value: value_type$},
            info_register_kind$: {value: kind$},
            master$: {value: master$},
            main_filter$: {value: main_filter$},
        })
        const {postingBindings$,PostingDraft$} = await server$.ssrLoadModule("src/platform/configurator/posting-registers.ts")
        class Other extends md$.md_document { static fields_$ = {} }
        class NonPostable extends md$.md_document { static fields_$ = {} }
        class Doc extends md$.md_document {
            static fields_$ = {posted$:makeField$(md$.attr_standard,md$.sys_bool)}
            static sites$ = []
        }
        class DocUnion extends md$.md_ref_union { static types_$ = [Doc,Other] }
        class Ledger extends md$.md_accounting_register { static fields_$ = {recorder$:makeField$(md$.attr_standard,Doc)}; static sites$=[] }
        class Sales extends md$.md_turnover_register { static fields_$ = {recorder$:makeField$(md$.attr_standard,DocUnion)}; static sites$=[] }
        class Local extends md$.md_info_register { static fields_$ = {recorder$:makeField$(md$.attr_standard,Other)}; static sites$=[] }
        class Independent extends md$.md_independent_info_register {}
        class Stock extends md$.md_accumulation_register { static fields_$ = {recorder$:makeField$(md$.attr_standard,Doc)}; static sites$=[] }
        const types$ = [Doc,Other,NonPostable,Ledger,Sales,Local,Independent,Stock]
        const draft$ = new PostingDraft$(Doc)
        const plan$ = () => postingBindings$(types$,new Map([[Doc,draft$]])).get(Doc)
        assert.deepEqual(plan$(),{explicit$:false,registers$:[Ledger]})
        draft$.registers$ = []
        assert.deepEqual(plan$(),{explicit$:true,registers$:[]})
        draft$.registers$ = [Sales,Stock]
        assert.deepEqual(plan$(),{explicit$:true,registers$:[Sales,Stock]})
        assert.throws(()=>postingBindings$(types$.filter(t=>t!==Sales),new Map([[Doc,draft$]])),/available recorder register/)
        Sales.sites$=[{value$:{ref_guid_$:"00000000-0000-0000-0000-000000020002"}}]
        assert.throws(plan$,/incompatible site/)
        draft$.registers$=[Ledger,Ledger]
        assert.throws(plan$,/duplicate register/)
        draft$.registers$=[Independent]
        assert.throws(plan$,/available recorder register/)
        draft$.registers$=[Local]
        assert.throws(plan$,/incompatible recorder/)
        NonPostable.posting_registers_$=()=>[]
        assert.throws(()=>postingBindings$(types$),/requires a posting field/)
        console.log("PASS: legacy, empty, explicit, polymorphic and invalid document bindings")

        const dim$ = md$.sys_info_register_field_kind.dimension$
        const res$ = md$.sys_info_register_field_kind.resource$
        const attr$ = md$.sys_info_register_field_kind.attribute$
        assert.ok(dim$ && res$ && attr$ && dim$ !== res$ && dim$ !== attr$, "sys_info_register_field_kind values must be initialized")

        for (const [Role$, target$, label$] of [
            [md$.attr_ref, SampleCat, "catalog ref"],
            [md$.attr_ref, SampleDoc, "document ref"],
            [md$.attr_ref, SamplePlan, "characteristic plan ref"],
            [md$.attr_ref_union, UnionObj, "catalog/document ref union"],
            [md$.attr_scalar_ref_union, ScalarRefCat, "scalar/catalog ref union"],
        ]) {
            const okField$ = makeField$(Role$, target$, dim$, true)
            assert.equal(reg$.isMasterDimensionEligible$(okField$), true, `${label$} must be eligible for master$`)
            assert.equal(reg$.independentInfoRegisterFieldError$(okField$), undefined, `${label$} master dimension must validate`)
            assert.match(reg$.independentInfoRegisterFieldError$(makeField$(Role$, target$, res$, true)) ?? "", /Master flag/,
                `${label$} resource must reject master$`)
            assert.match(reg$.independentInfoRegisterFieldError$(makeField$(Role$, target$, attr$, true)) ?? "", /Master flag/,
                `${label$} attribute must reject master$`)
        }
        for (const [Role$, target$, label$] of [
            [md$.attr_ref, SampleEnum, "enum ref"],
            [md$.attr_scalar, md$.sys_string, "scalar string"],
            [md$.attr_ref_union, UnionEnum, "enum-only ref union"],
            [md$.attr_scalar_ref_union, ScalarOnly, "scalar-only union"],
        ]) {
            const badField$ = makeField$(Role$, target$, dim$, true)
            assert.equal(reg$.isMasterDimensionEligible$(badField$), false, `${label$} must not be eligible for master$`)
            assert.match(reg$.independentInfoRegisterFieldError$(badField$) ?? "", /Master flag/,
                `${label$} dimension must reject master$`)
        }
        assert.equal(reg$.independentInfoRegisterFieldError$(makeField$(md$.attr_ref, SampleCat, dim$, true, false)), undefined)
        assert.match(reg$.independentInfoRegisterFieldError$(makeField$(md$.attr_ref, SampleCat, res$, false, false)), /main_filter\$/)
        class BadMasterCatalog extends md$.md_catalog {
            static spec_$ = md$.registerType(this, {
                staticFieldValues$: () => ({code$: 63591}),
                instanceFields$: () => ({
                    ref_field$: {role: md$.attr_ref, type: SampleCat, code$: 1, master$: true},
                }),
            })
        }
        assert.throws(() => init$.initMetadata(BadMasterCatalog), /master\$ is allowed only on md_independent_info_register/)
        console.log("PASS: master$ dimension validation covers catalog/document/plan/union targets and rejects non-dimensions/scalars/enums/non-registers")
    } finally {
        await server$.close()
    }
}

console.log(`PASS: ${checkSourceAuthoring$(authoring$).length} metadata source authoring checks`)
checkModel()
checkSiteImports$()
await checkDynamicViewSave$()
await checkViteAssets$()
await checkPublicTreeWrappers$()
