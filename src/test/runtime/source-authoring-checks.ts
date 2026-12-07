/** Runs the same pure authoring functions in Node and the browser. */
export function checkSourceAuthoring$(api$: {
    preserveClassExtensions$: (old$: string, generated$: string) => string,
    normalizeManagedImports$: (source$: string, imports$: string, file$: string, blockIndex$?: number, previous$?: string, preservePreviousSideEffects$?: boolean) => string,
    replaceSourceBlocks$: (source$: string, blocks$: readonly string[]) => string,
    completeSourceIdentities$: (sources$: ReadonlyMap<string, string>) => Map<string, string>,
    sourceReferences$: (source$: string) => ReadonlySet<string>,
    sourceReferenceKinds$?: (source$: string, region$?: "all" | "outside-md") => {readonly values$: ReadonlySet<string>, readonly types$: ReadonlySet<string>, readonly topLevelValues$?: ReadonlyMap<string, "local" | "exported" | "imported">},
    projectedSourceReferences$?: (source$: string, managedBlock$: string) => {readonly values$: ReadonlySet<string>, readonly types$: ReadonlySet<string>, readonly topLevelValues$: ReadonlyMap<string, "local" | "exported" | "imported">},
    sourceModulePaths$: (source$: string) => string[],
    sourceMdBlockContents$: (source$: string, expectedCount$?: number) => string[],
    sourceOutsideMdBlocks$: (source$: string) => string,
    replaceSourceFunction$: (source$: string, name$: string, replacement$: string) => string,
    dynamicViewFieldsSource$: (source$: string, fields$: readonly {field$: string, source_field$?: string}[]) => string,
    validateSourceSyntax$: (source$: string) => void,
    projectSiteFormImports$: (source$: string, file$: string, mainFile$: string, siteModule$: string, siteClasses$: readonly string[], generatedImports$: string) => {source$: string, imports$: string},
}) {
    const results$: string[] = []
    const assert$ = (value$: unknown, label$: string) => { if (!value$) throw new Error(label$); results$.push(label$) }
    const reject$ = (run$: () => unknown, label$: string) => { let caught$ = false; try { run$() } catch { caught$ = true } assert$(caught$, label$) }
    for (const source$ of [
        'message$("Return started. The fixture_entity must confirm physical receipt.");',
        '// fixture_entity\n/* fixture_entity */ const text$ = `fixture_entity`; const pattern$ = /fixture_entity/;',
        'const query$ = /* language=SQL */ `select fixture_entity from fixture_entity`;',
        'function FormJSX() { return <div title="fixture_entity">fixture_entity</div> }',
        'const value$ = {fixture_entity: 1}; value$.fixture_entity; type Row = {fixture_entity: string};',
        'function helper$(fixture_entity: string) { return fixture_entity }',
        'function helper$({fixture_entity}: {fixture_entity: string}) { return fixture_entity }',
        'function helper$() { return fixture_entity; var fixture_entity = "local"; }',
        'function helper$<fixture_entity>(value$: fixture_entity): fixture_entity { return value$ }',
        'import {fixture_entity} from "src/other/md";',
    ]) assert$(!api$.sourceReferences$(source$).has("fixture_entity"), "No class dependency: " + source$)
    for (const source$ of [
        'fixture_entity.adjust_value$();',
        'const value$ = {fixture_entity};',
        'const value$ = {[fixture_entity]: true};',
        'const text$ = `value: ${fixture_entity.description$}`;',
        'function FormJSX() { return <div>{fixture_entity.description$}</div> }',
        'function FormJSX() { return <fixture_entity.Component/> }',
        'type Value = Ref<fixture_entity>; type Token = typeof fixture_entity;',
        'function helper$(fixture_entity: string) { return fixture_entity } fixture_entity.adjust_value$();',
        'function helper$(fixture_entity: string, value$: Ref<fixture_entity>) { return value$ }',
    ]) assert$(api$.sourceReferences$(source$).has("fixture_entity"), "Keep real class reference: " + source$)
    reject$(() => api$.sourceReferences$('const broken$ = {'), "Invalid TypeScript fails AST parsing")
    if (api$.sourceReferenceKinds$) {
        const aliasOnly$ = api$.sourceReferenceKinds$('export class item { static text_limit$(type$: Review_text) { return type$.length$ } }')
        assert$(aliasOnly$.types$.has("Review_text") && !aliasOnly$.values$.has("Review_text") &&
            !aliasOnly$.types$.has("type$") && !aliasOnly$.values$.has("type$"),
            "Method signature type alias is recorded as type-only reference")
        const queryAndGeneric$ = api$.sourceReferenceKinds$('export class item { static meta$(type$: typeof review_text): Ref<review_hidden> { return type$ as unknown as Ref<review_hidden> } }')
        assert$(queryAndGeneric$.types$.has("review_text") && queryAndGeneric$.types$.has("review_hidden") && queryAndGeneric$.types$.has("Ref") &&
            !queryAndGeneric$.values$.has("review_text") && !queryAndGeneric$.values$.has("review_hidden"),
            "typeof query, return generic, and as-assertion stay type-only")
        const predicate$ = api$.sourceReferenceKinds$('export class item { static is_hidden$(value$: unknown): value$ is review_hidden { return false } }')
        assert$(predicate$.types$.has("review_hidden") && !predicate$.values$.has("review_hidden") &&
            !predicate$.types$.has("value$") && !predicate$.values$.has("value$"),
            "Type predicate binds value parameter and keeps target type-only")
        const runtimeValue$ = api$.sourceReferenceKinds$('export class item extends review_base implements Review_iface { static bad$(arg$: Review_text) { return review_text.length$ } }')
        assert$(runtimeValue$.values$.has("review_base") && runtimeValue$.values$.has("review_text") &&
            runtimeValue$.types$.has("Review_iface") && runtimeValue$.types$.has("Review_text") &&
            !runtimeValue$.values$.has("Review_iface") && !runtimeValue$.values$.has("Review_text"),
            "Superclass and method body references remain runtime values while implements/annotations stay type-only")
        const exportType$ = api$.sourceReferenceKinds$('/*<<MD*/ export type Review_text = typeof review_text; /*MD>>*/\nconst local$ = 1; export type {local$, Review_text};', "outside-md")
        assert$(exportType$.types$.has("Review_text") && !exportType$.values$.has("Review_text") &&
            !exportType$.types$.has("local$") && !exportType$.values$.has("local$"),
            "Type-only export outside MD resolves local values and marks omitted MD symbols type-only")
        for (const paramCase$ of [
            'export class item { static aux$(value$: number = review_text.length$) { var review_text = 0; return value$ + review_text; } }',
            'export class item { static aux$(value$: number = review_text.length$) { if (true) { var review_text = 0; } return value$ + review_text; } }',
            'export class item { static aux$(value$: () => number = () => review_text.length$) { const review_text = 0; return value$() + review_text; } }',
            'export class item { static aux$(value$: number = review_text()) { function review_text() { return 0; } return value$ + review_text(); } }',
            'export class item { static [review_text.code$](review_text: number) { return review_text; } }',
        ]) {
            const scoped$ = api$.sourceReferenceKinds$(paramCase$)
            assert$(scoped$.values$.has("review_text"), "Body or parameter binding must not shadow outer initializer/key dependency: " + paramCase$)
        }
        const siblingParam$ = api$.sourceReferenceKinds$('export class item { static aux$(review_text: number = 1, next$: number = review_text) { return next$; } }')
        assert$(!siblingParam$.values$.has("review_text"), "Earlier parameter still binds later parameter default")
        const switchDiscriminant$ = api$.sourceReferenceKinds$('export class item { static aux$() { switch (review_text.length$) { case 0: const review_text = 3; return review_text; default: return 1; } } }')
        assert$(switchDiscriminant$.values$.has("review_text"), "Switch discriminant resolves in outer scope, not case-block scope")
        const localEnum$ = api$.sourceReferenceKinds$('export class item { static aux$() { enum Local { review_text = 1, valid = review_text + 1 } return Local.valid; } }')
        assert$(!localEnum$.values$.has("review_text") && !localEnum$.types$.has("review_text"), "Local enum member names bind inside enum initializers")
        const stringEnum$ = api$.sourceReferenceKinds$('export class item { static aux$() { enum Local { "review_text" = 1, valid = review_text + 1 } return Local.valid; } }')
        assert$(!stringEnum$.values$.has("review_text"), "String-named enum member binds inside enum initializers")
        const enumOuterRef$ = api$.sourceReferenceKinds$('export class item { static aux$() { enum Local { a = 1, b = review_text.length$ } return Local.b; } }')
        assert$(enumOuterRef$.values$.has("review_text"), "Genuine external reference inside enum initializer remains a runtime dependency")
        const enumAfterRef$ = api$.sourceReferenceKinds$('export class item { static aux$() { enum Local { review_text = 1, valid = review_text + 1 } return Local.valid + review_text.length$; } }')
        assert$(enumAfterRef$.values$.has("review_text"), "External reference after enum declaration is not shadowed by enum members")
    }
    if (api$.projectedSourceReferences$) {
        const outsideRuntime$ = api$.projectedSourceReferences$(
            '/*<<MD*/export type Review_text = typeof review_text; export class review_text {} export class portal_item { static aux$() { return review_length$(); } }/*MD>>*/\nexport function review_length$() { return review_text.length$; }',
            'export class portal_item { static aux$() { return review_length$(); } }',
        )
        assert$(outsideRuntime$.values$.has("review_text") && !outsideRuntime$.values$.has("review_length$"),
            "Projected analysis flags runtime references in outside-MD helpers while resolving helper bindings")
        const outsideType$ = api$.projectedSourceReferences$(
            '/*<<MD*/export type Review_text = typeof review_text; export class review_text {} export class portal_item {}/*MD>>*/\nexport function review_length$(type$: Review_text) { return type$.length$; }',
            'export class portal_item {}',
        )
        assert$(outsideType$.types$.has("Review_text") && !outsideType$.values$.has("Review_text") && !outsideType$.values$.has("review_text"),
            "Projected analysis keeps type-only outside-MD parameter annotations in types$")
        const mergedValue$ = api$.projectedSourceReferences$(
            '/*<<MD*/export type Review_text = typeof review_text; export class review_text {} export class item { static lim$(t$: Review_text) { return t$.length$; } static aux$() { return Review_text(); } }/*MD>>*/\nexport const Review_text = () => 64;',
            'export class item { static lim$(t$: Review_text) { return t$.length$; } static aux$() { return Review_text(); } }',
        )
        assert$(!mergedValue$.values$.has("Review_text") && mergedValue$.types$.has("Review_text") &&
            mergedValue$.topLevelValues$.get("Review_text") === "exported",
            "Projected analysis binds outside-MD value Review_text in value namespace while tracking type-namespace reference and export kind")
        const reexportedType$ = api$.projectedSourceReferences$(
            '/*<<MD*/export type Review_text = typeof review_text; export class review_text {} export class portal_item {}/*MD>>*/\nexport const Review_text = () => 64;\nexport type {Review_text as PublicScalar};',
            'export class portal_item {}',
        )
        assert$(!reexportedType$.values$.has("Review_text") && reexportedType$.types$.has("Review_text") &&
            reexportedType$.topLevelValues$.get("Review_text") === "exported",
            "Re-exported canonical type preserves type-space reference alongside same-named value export")
        const importedValue$ = api$.projectedSourceReferences$(
            '/*<<MD*/export type Review_text = typeof review_text; export class review_text {} export class item { static lim$(t$: Review_text) { return t$.length$; } }/*MD>>*/\nimport {keyNames$ as Review_text} from "src/platform/core/key-names";',
            'export class item { static lim$(t$: Review_text) { return t$.length$; } }',
        )
        assert$(importedValue$.types$.has("Review_text") && importedValue$.topLevelValues$.get("Review_text") === "imported",
            "Top-level value import is tracked for merged canonical type emission")
        const declaredFn$ = api$.projectedSourceReferences$(
            '/*<<MD*/export type Review_text = typeof review_text; export class review_text {} export class item { static lim$(t$: Review_text) { return t$.length$; } }/*MD>>*/\nexport declare function Review_text(): number;',
            'export class item { static lim$(t$: Review_text) { return t$.length$; } }',
        )
        assert$(declaredFn$.types$.has("Review_text") && declaredFn$.topLevelValues$.get("Review_text") === "exported",
            "Top-level ambient declare function is tracked for merged canonical type emission")
    }
    const fakeMarkers$ = `const message$ = "/*<<MD*/ fixture_entity /*MD>>*/";
        const query$ = \`select '/*<<MD*/', '/*MD>>*/'\`;
        function FormJSX() {return <div title="/*<<MD*/ fixture_entity /*MD>>*/">/*&lt;&lt;MD*/ fixture_entity /*MD&gt;&gt;*/</div>}`
    const marked$ = fakeMarkers$ + '\n/*<<MD*/\r\nimport {model} from "src/test/fixtures/source/md";\r\n/*MD>>*/\n/*<<MD*/\nconst value$ = model;\n/*MD>>*/'
    assert$(api$.sourceMdBlockContents$(marked$, 2)[0] === 'import {model} from "src/test/fixtures/source/md";', "MD regions come from AST comments with CRLF preserved outside content")
    assert$(api$.sourceOutsideMdBlocks$(marked$) === fakeMarkers$ + '\n\n', "Message, SQL and JSX marker text never delimits managed source")
    assert$(api$.replaceSourceBlocks$(marked$, ['', 'const value$ = 1;']).startsWith(fakeMarkers$), "Block replacement retains literal marker text verbatim")
    reject$(() => api$.replaceSourceBlocks$('/*<<MD*//*<<MD*//*MD>>*//*MD>>*/', ['', '']), "Nested managed comments fail before writing")
    reject$(() => api$.sourceMdBlockContents$('/*MD>>*/'), "Unmatched managed end fails before writing")
    reject$(() => api$.sourceMdBlockContents$('/*<<MD*/'), "Unmatched managed start fails before writing")
    reject$(() => api$.sourceMdBlockContents$(fakeMarkers$, 2), "Marker-looking literals do not supply missing form blocks")
    const initializer$ = 'function view$(): object { const pattern$ = /[}]/; const value$ = `value: ${(() => ({nested: "}"}))()}`; return {value$, pattern$} }'
    const surrounding$ = '// function view$() { fake }\nconst text$ = "function view$() { fake }";\n' +
        'function helper$() {function view$() {return "nested"} return view$()}\n'
    const replacement$ = 'function view$() {return {next$: true} as const}'
    assert$(api$.replaceSourceFunction$(surrounding$ + initializer$ + '\nconst after$ = 1;', 'view$', replacement$) === surrounding$ + replacement$ + '\nconst after$ = 1;', "Initializer replacement uses the declaration span through regex, templates and nested functions")
    reject$(() => api$.replaceSourceFunction$(surrounding$, 'view$', replacement$), "Nested functions and text cannot supply the controlled initializer")
    reject$(() => api$.replaceSourceFunction$(initializer$ + '\nfunction view$() {}', 'view$', replacement$), "Duplicate top-level initializer fails")
    reject$(() => api$.replaceSourceFunction$('function view$(arg$: string) {}', 'view$', replacement$), "Initializer signature remains parameterless")
    const fields$ = `[{field$: {field$: 'first$', source_field$: "name$", title$: "field$: first$"}, _r: [
        {field$: {"field$": "second$", source_field$: 'name$'}}]}] as const`
    const rewrittenFields$ = api$.dynamicViewFieldsSource$(fields$, [{field$: "first$", source_field$: "name$"}, {field$: "second$", source_field$: "name$"}])
    assert$(rewrittenFields$.includes('field$: keyNames$.first$ as "first$"') && rewrittenFields$.includes('"field$": keyNames$.second$ as "second$"'), "AST rewrites actual field values including quoted keys in nested result rows")
    assert$((rewrittenFields$.match(/keyNames\$\.name\$/g) ?? []).length === 2 && rewrittenFields$.includes('title$: "field$: first$"'), "Each source-field occurrence changes while message text remains intact")
    reject$(() => api$.dynamicViewFieldsSource$('[{field$: {title$: "field$: first$"}}]', [{field$: 'first$'}]), "Literal field text cannot satisfy a missing result-field property")
    reject$(() => api$.dynamicViewFieldsSource$('[{field$: {field$: "other$"}}]', [{field$: 'first$'}]), "Mismatched serialized field identity fails")
    const siteSource$ = `/*<<MD*/
        import {app_site, fixture_form_request as request$, fixture_entity} from "src/site_configuration/md";
        import {md_form} from "src/platform/metadata/metadata";
        import type {FForm} from "src/platform/ui/contracts/types-ui";
        import {sys_ui_f_button} from "src/platform/ui/model/ui-items";
        /*MD>>*/
        import {doQueryBox$} from "src/platform/ui/form/system-forms";
        /*<<MD*/class fixture_form extends md_form {static spec_$ = {sites$: [app_site.fixture_site$]}}/*MD>>*/
        function FormJSX(form: FForm<typeof fixture_form>) {
            form.createMaterializedItems_$(sys_ui_f_button);
            return doQueryBox$("Return started. The fixture_entity must confirm physical receipt.", request$);
        }`
    const project$ = (source$: string, classes$: readonly string[] = ["fixture_form_request", "fixture_form_result", "site_configuration"]) => {
        const imports$ = api$.projectSiteFormImports$(source$, "src/site_configuration/forms/fixture_form.tsx", "src/site_configuration/md.tsx", "../md", classes$, 'import {md_form} from "src/platform/metadata/metadata";')
        return api$.normalizeManagedImports$(api$.replaceSourceBlocks$(imports$.source$, [imports$.imports$, "class fixture_form extends md_form {static spec_$ = {}}"]),
            imports$.imports$, "src/site_configuration/sites/fixture_site$/forms/fixture_form.tsx", 0, imports$.source$, false)
    }
    const siteResult$ = project$(siteSource$)
    assert$(siteResult$.includes("fixture_form_request, fixture_form_result, site_configuration") && siteResult$.includes('from "../md"'), "Form imports every selected site class, including unused ones")
    assert$(siteResult$.includes("fixture_form_request as request$") && !siteResult$.includes('from "src/site_configuration/md"'), "Preserved aliases resolve only against site metadata")
    assert$(siteResult$.includes("import {sys_ui_f_button}") && siteResult$.includes("import type {FForm}"), "Keep declared library imports used only by custom JSX")
    assert$(siteResult$.slice(siteResult$.indexOf("function FormJSX")) === siteSource$.slice(siteSource$.indexOf("function FormJSX")), "Site generation preserves custom form source verbatim")
    assert$(!siteResult$.slice(0, siteResult$.indexOf("/*MD>>*/")).includes("fixture_entity") && !siteResult$.includes("app_site"), "Literal fixture_entity and removed sites$ metadata do not retain imports")
    const missing$ = project$(siteSource$.replace('return doQueryBox$(', 'fixture_entity.adjust_value$(); return doQueryBox$('))
    assert$(missing$.includes("fixture_entity") && !missing$.includes('from "src/site_configuration/md"') && /import \{[^}]*fixture_entity[^}]*\} from "\.\.\/md"/.test(missing$), "A genuinely used excluded import remains a missing site export, never a canonical-module escape")
    const relativeSource$ = siteSource$.replace('from "src/site_configuration/md";', 'from "../md";')
    assert$(project$(relativeSource$) === siteResult$, "AST resolves relative and src-alias metadata imports identically")
    const previous$ = `export class model extends md_memory_object {
        declare old$: number;
        private helper$() { return "{ literal }" }
        get computed$() { return this.helper$() }
        static make$() { return new model() }
        static spec_$ = {static$: () => ({custom$: () => "static"}), instance$: () => ({local$: "instance"}),
            staticFieldValues$: () => ({code$: 101}), instanceFields$: () => ({old$: {role: attr_scalar, code$: 1}})};
    }`
    const generated$ = `export class model extends md_memory_object {
        declare next$: number;
        static spec_$ = {staticFieldValues$: () => ({code$: 101}), instanceFields$: () => ({next$: {role: attr_scalar, code$: 2}})};
    }`
    const retained$ = api$.preserveClassExtensions$(previous$, generated$)
    for (const member$ of ["private helper$()", "get computed$()", "static make$()", 'custom$: () => "static"', 'local$: "instance"', "declare next$"]) {
        assert$(retained$.includes(member$), `Retain ${member$}`)
    }
    assert$(!retained$.includes("declare old$"), "Remove deleted metadata declaration")
    assert$(api$.preserveClassExtensions$(retained$, generated$) === retained$, "Class extension round trip is idempotent")
    for (const suffix$ of [', // trailing comma\n', ' // no trailing comma\n']) {
        const commentedSpec$ = generated$.replace('code$: 2}})};', 'code$: 2}})' + suffix$ + '};')
        const appendedHook$ = api$.preserveClassExtensions$(previous$, commentedSpec$)
        api$.validateSourceSyntax$(appendedHook$)
        assert$(appendedHook$.includes('custom$: () => "static"'), "AST property insertion preserves hooks next to trailing comments")
    }
    const multiline$ = generated$.replace('code$: 2}})};', 'code$: 2}}),\n        };')
    const indented$ = api$.preserveClassExtensions$(previous$, multiline$)
    assert$(indented$.includes('\n            static$:') && indented$.includes('\n            instance$:') &&
        !/^[ \t]+$/m.test(indented$), "Retained hooks follow the indentation of a multiline spec")
    const commented$ = api$.preserveClassExtensions$(previous$.replace('private helper$()', '// @ts-expect-error deliberate authored override\n        private helper$()'), generated$)
    assert$(commented$.includes('// @ts-expect-error deliberate authored override'), "Retain authored member directives/comments")
    const oldForm$ = `export class form extends md_form { static spec_$ = {static$: () => ({owner$: oldOwner, render_form_$: OldJSX, custom$: 7})}; }`
    const newForm$ = `export class form extends md_form { static spec_$ = {static$: () => ({owner$: newOwner, render_form_$: FormJSX})}; }`
    const form$ = api$.preserveClassExtensions$(oldForm$, newForm$)
    assert$(form$.includes("custom$: 7") && form$.includes("owner$: newOwner") && !form$.includes("oldOwner"), "Preserve form static extension with current owner/render")
    reject$(() => api$.preserveClassExtensions$(oldForm$.replace("() => ({owner$: oldOwner, render_form_$: OldJSX, custom$: 7})", "opaqueHook"), newForm$), "Opaque form hook fails before write")
    const required$ = `import {model} from "src/test/fixtures/source/md"; import type {Ref} from "src/platform/runtime/impl-ref";`
    const source$ = `/*<<MD*/${required$}/*MD>>*/
        import type {model} from "../md";
        import {Ref, untouched} from "src/platform/runtime/impl-ref";
        import "./side-effect";
        /*<<MD*/const x: Ref<model> = model.first$;/*MD>>*/
        function FormJSX() { return "custom" }`
    const normalized$ = api$.normalizeManagedImports$(source$, required$, "src/test/fixtures/source/forms/form.tsx")
    assert$((normalized$.match(/import.*\{model\}/g) ?? []).length === 1, "One owner for metadata value import")
    assert$(normalized$.includes("import {Ref}") && !normalized$.includes("import type {Ref}"), "Manual value use promotes generated type import")
    assert$(normalized$.includes("import {untouched}") && normalized$.includes('import "./side-effect"'), "Split mixed manual import; preserve unrelated side effect")
    assert$(normalized$.includes('function FormJSX() { return "custom" }'), "Preserve custom source verbatim")
    assert$(api$.normalizeManagedImports$(normalized$, required$, "src/test/fixtures/source/forms/form.tsx") === normalized$, "Import normalization is idempotent")
    const helperSource$ = source$.replace("import {Ref, untouched}", "import {Ref, getRef$, untouched}")
        .replace("const x: Ref<model> = model.first$", "const x: Ref<model> = getRef$(model.first$)")
    const helperMoved$ = api$.normalizeManagedImports$(helperSource$, required$ + 'import {getRef$} from "src/platform/runtime/impl-ref";', "src/test/fixtures/source/forms/form.tsx")
    const helperRegenerated$ = api$.replaceSourceBlocks$(helperMoved$, [required$, "const x: Ref<model> = getRef$(model.first$);"])
    assert$(api$.normalizeManagedImports$(helperRegenerated$, required$, "src/test/fixtures/source/forms/form.tsx", 0, helperMoved$).includes("getRef$}"), "Next Save to TS retains used helper moved into auto imports")
    const customUsed$ = source$.replace('return "custom"', 'return untouched()')
    assert$(api$.normalizeManagedImports$(customUsed$, required$, "src/test/fixtures/source/forms/form.tsx").includes('import {untouched} from'), "Used unrelated custom binding remains in custom imports")
    const autoEffects$ = source$.replace('/*<<MD*/' + required$, '/*<<MD*/import "./before"; ' + required$ + ' import "./after";')
    const effectsResult$ = api$.normalizeManagedImports$(autoEffects$, required$, "src/test/fixtures/source/forms/form.tsx")
    assert$(effectsResult$.indexOf('import "./before"') < effectsResult$.indexOf('import {model}') && effectsResult$.indexOf('import "./after"') > effectsResult$.indexOf('import {model}'), "Managed side-effect imports retain evaluation order")
    const roundTripEffects$ = `/*<<MD*/import "./before"; import {model} from "src/test/fixtures/source/md"; import "./after";/*MD>>*/
        /*<<MD*/console.log(model);/*MD>>*/`
    const effectsImports$ = 'import {model} from "src/test/fixtures/source/md";'
    const regeneratedEffects$ = api$.normalizeManagedImports$(api$.replaceSourceBlocks$(roundTripEffects$, [effectsImports$, "console.log(model);"]), effectsImports$, "src/test/fixtures/source/forms/form.tsx", 0, roundTripEffects$)
    assert$(regeneratedEffects$.indexOf('import "./before"') < regeneratedEffects$.indexOf('import {model}') && regeneratedEffects$.indexOf('import "./after"') > regeneratedEffects$.indexOf('import {model}'), "Replace then normalize preserves both previous auto-block side effects and order")
    const twiceEffects$ = api$.normalizeManagedImports$(api$.replaceSourceBlocks$(regeneratedEffects$, [effectsImports$, "console.log(model);"]), effectsImports$, "src/test/fixtures/source/forms/form.tsx", 0, regeneratedEffects$)
    assert$(twiceEffects$ === regeneratedEffects$ && (twiceEffects$.match(/import "\.\/before"/g) ?? []).length === 1, "Repeated Save to TS keeps bare imports once, without drift")
    const assetImports$ = `import "./before.css";
        import query$ from './query.sql?raw';
        import styles$, {panel as panel$} from "./form.module.css";
        import * as rawNamespace$ from "./notes.txt?raw";
        import "./after.css";`
    const customAssets$ = `import {default as customSql$} from "./custom.sql?raw";
        import "./custom.css";
        function FormJSX() { return <div className={styles$.panel}>{[query$, panel$, rawNamespace$.default, customSql$]}</div> }`
    const assetSource$ = `/*<<MD*/${assetImports$}/*MD>>*/\n/*<<MD*/const value$ = 1;/*MD>>*/\n${customAssets$}`
    const assetResult$ = api$.normalizeManagedImports$(api$.replaceSourceBlocks$(assetSource$, ['', 'const value$ = 2;']), '', 'src/test/fixtures/source/forms/assets.tsx', 0, assetSource$)
    assert$(JSON.stringify(api$.sourceModulePaths$(assetResult$)) === JSON.stringify(['./before.css', './query.sql?raw', './form.module.css', './form.module.css', './notes.txt?raw', './after.css', './custom.sql?raw', './custom.css']), "AST retains raw query suffixes and CSS module/side-effect evaluation order")
    assert$(assetResult$.includes('import query$ from "./query.sql?raw"') && assetResult$.includes('panel as panel$') && assetResult$.includes('import * as rawNamespace$'), "Raw/default/namespace and CSS named aliases survive regeneration")
    assert$(assetResult$.endsWith(customAssets$), "Custom raw/CSS imports and JSX remain verbatim")
    assert$(api$.normalizeManagedImports$(api$.replaceSourceBlocks$(assetResult$, ['', 'const value$ = 2;']), '', 'src/test/fixtures/source/forms/assets.tsx', 0, assetResult$) === assetResult$, "Raw and CSS import round trip is idempotent")
    const projectedEffects$ = api$.normalizeManagedImports$(api$.replaceSourceBlocks$(roundTripEffects$, [effectsImports$, "console.log(model);"]), effectsImports$, "src/test/fixtures/source/sites/member/form.tsx", 0, roundTripEffects$, false)
    assert$(!projectedEffects$.includes('import "./before"') && !projectedEffects$.includes('import "./after"'), "Site projection does not copy previous source-only bare imports")
    reject$(() => api$.normalizeManagedImports$(source$.replace('/*<<MD*/' + required$, '/*<<MD*/').replace('import type {model}', 'import "./barrier"; import {model}'), required$, "src/test/fixtures/source/forms/form.tsx"), "Unsafe move across side-effect import fails before write")
    reject$(() => api$.normalizeManagedImports$(source$.replace('from "../md"', 'from "src/wrong/md"'), required$, "src/test/fixtures/source/forms/form.tsx"), "Wrong-module metadata binding fails")
    reject$(() => api$.normalizeManagedImports$(source$.replace('{model} from "../md"', '{other as model} from "../md"'), required$, "src/test/fixtures/source/forms/form.tsx"), "Wrong export alias fails")
    const wrapperRequired$ = `import {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers";
        import type {attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
        import {md_catalog} from "src/platform/metadata/metadata";`
    const consumerWrapperSource$ = `/*<<MD*/import {md_catalog} from "typeser";
        import type {attr_table_wrapper, attr_type_list_wrapper} from "typeser/types";/*MD>>*/
        import type {attr_list_wrapper} from "typeser/types";
        /*<<MD*/export class sample extends md_catalog {
            declare lines$: attr_table_wrapper<object>;
            declare tree$: attr_tree_wrapper<object>;
            declare refs$: attr_list_wrapper<typeof md_catalog>;
            declare static readonly types$: attr_type_list_wrapper<typeof md_catalog>;
        }/*MD>>*/`
    const normalizedWrappers$ = api$.normalizeManagedImports$(
        api$.replaceSourceBlocks$(consumerWrapperSource$, [wrapperRequired$, api$.sourceMdBlockContents$(consumerWrapperSource$, 2)[1]]),
        wrapperRequired$, "src/test/fixtures/source/md.tsx", 0, consumerWrapperSource$,
    )
    assert$(normalizedWrappers$.includes('import {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "typeser/tree-wrappers";') &&
        normalizedWrappers$.includes('import type {attr_type_list_wrapper} from "typeser/tree-wrappers";') &&
        !normalizedWrappers$.includes('src/platform/metadata/tree-wrappers') &&
        !normalizedWrappers$.includes('from "typeser/types"'),
        "Consumer package mode normalizes tree-wrappers imports to typeser/tree-wrappers and reconciles type-only typeser/types aliases")
    reject$(() => api$.normalizeManagedImports$(
        consumerWrapperSource$.replace('import type {attr_list_wrapper} from "typeser/types";', 'import {attr_list_wrapper} from "typeser/types";'),
        wrapperRequired$, "src/test/fixtures/source/md.tsx", 0, consumerWrapperSource$,
    ), "Value import of tree wrapper from typeser/types is rejected")
    assert$(api$.replaceSourceBlocks$(source$, [required$, "changed"]).includes("/*<<MD*/\nchanged\n/*MD>>*/"), "Replace exact managed regions")
    const descriptor$ = (name$: string, code$: number, fieldCode$ = 0) => `export class ${name$} extends md_memory_object {
        static spec_$ = {staticFieldValues$: () => ({code$: ${code$}}), instanceFields$: () => ({field$: {role: attr_scalar, type: sys_integer, code$: ${fieldCode$}}})}
    }`
    const files$ = new Map([["src/test/fixtures/source/md.tsx", descriptor$("existing", 2200, 4)], ["src/test/fixtures/source/forms/form.tsx", descriptor$("draft", 0)]])
    const assigned$ = api$.completeSourceIdentities$(files$)
    assert$(assigned$.get("src/test/fixtures/source/md.tsx") === files$.get("src/test/fixtures/source/md.tsx"), "Preserve all positive identities")
    assert$(assigned$.get("src/test/fixtures/source/forms/form.tsx")?.includes("code$: 2201"), "Draft ID considers current source in another file")
    assert$(assigned$.get("src/test/fixtures/source/forms/form.tsx")?.includes("code$: 1}"), "Field ID uses declaring owner namespace")
    assert$([...api$.completeSourceIdentities$(assigned$)].every(([file$, text$]) => assigned$.get(file$) === text$), "Identity completion is idempotent")
    reject$(() => api$.completeSourceIdentities$(new Map([["one", descriptor$("first", 2200)], ["two", descriptor$("second", 2200)]])), "Reject positive identity collision across files")
    reject$(() => api$.completeSourceIdentities$(new Map([["one", descriptor$("first", 0).replace("code$: 0", "code$: computeCode()")]])), "Reject dynamic identity expression")
    reject$(() => api$.completeSourceIdentities$(new Map([["one", descriptor$("first", 0xFF00)]])), "Reject reserved type range")
    const apiTrigger$ = `import {md_api_operation as operation} from "src/platform/metadata/api-service";
        export class api_operations extends operation {static spec_$ = {staticFieldValues$: () => ({code$: 3100}),
            values$: () => ({arbitrary_endpoint$: {code$: 3101}})}}`
    const apiFiles$ = new Map([["src/fixture_a/md.tsx", apiTrigger$]])
    assert$(api$.completeSourceIdentities$(apiFiles$).get("src/fixture_a/md.tsx") === apiTrigger$, "Preserve arbitrary API operation name and positive identity")
    const nativeTrigger$ = `export class trigger extends md_trigger {static spec_$ = {staticFieldValues$: () => ({code$: 3102}), values$: () => ({native$: {code$: 3101}})}}`
    reject$(() => api$.completeSourceIdentities$(new Map([["api", apiTrigger$], ["native", nativeTrigger$]])), "Reject operation ID collision across API and native trigger containers")
    const draftApi$ = api$.completeSourceIdentities$(new Map([["api", apiTrigger$.replace("arbitrary_endpoint$: {code$: 3101}", "arbitrary_endpoint$: {code$: 0}")], ["native", nativeTrigger$]]))
    assert$(draftApi$.get("api")?.includes("arbitrary_endpoint$: {code$: 3102}"), "Allocate API operation ID from the shared native/API namespace")
    const transient$ = `import {registerType as retain} from "src/platform/metadata/metadata";
        export class transient extends md_memory_object {static spec_$ = retain(this, {
            staticFieldValues$: () => ({code$: 2300}), instanceFields$: opaqueSourceOnlyFields
        })}`
    const sharedDomain$ = transient$.replace("md_memory_object {", "md_scalars {static readonly shared_domain_$ = true; ").replace("code$: 2300", "code$: -2110")
    assert$(api$.completeSourceIdentities$(new Map([["external", sharedDomain$]])).get("external") === sharedDomain$, "Retain the negative ID of a registered shared database domain")
    reject$(() => api$.completeSourceIdentities$(new Map([["external", sharedDomain$], ["other", sharedDomain$.replace("class transient", "class other")]])), "Reject duplicate shared domain IDs")
    reject$(() => api$.completeSourceIdentities$(new Map([["external", sharedDomain$.replace("-2110", "-nextCode()")]])), "Require a literal shared domain ID")
    reject$(() => api$.completeSourceIdentities$(new Map([["configuration", descriptor$("ordinary", -2110)]])), "Reject negative application type IDs")
    const withTransient$ = api$.completeSourceIdentities$(new Map([["transient", transient$], ["draft", descriptor$("draft", 0)]]))
    assert$(withTransient$.get("transient") === transient$, "Preserve source-only registration and descriptors without allocating them")
    assert$(withTransient$.get("draft")?.includes("code$: 2301"), "Reserve retained source-only identity while allocating configuration drafts")
    const wrapper$ = transient$.replace("md_memory_object", "sys_ui_f_group_usual").replace("code$: 2300", 'description$: "Runtime wrapper"')
    assert$(api$.completeSourceIdentities$(new Map([["wrapper", wrapper$]])).get("wrapper") === wrapper$, "Preserve inherited runtime wrapper identity without allocating code")
    const decoration$ = wrapper$.replace('staticFieldValues$: () => ({description$: "Runtime wrapper"}), ', "")
    assert$(api$.completeSourceIdentities$(new Map([["decoration", decoration$]])).get("decoration") === decoration$, "Preserve registerType wrapper with no own static values")
    reject$(() => api$.completeSourceIdentities$(new Map([["transient", transient$], ["config", descriptor$("collision", 2300)]])), "Reject configuration collision with retained source-only identity")
    reject$(() => api$.completeSourceIdentities$(new Map([["transient", transient$.replace("code$: 2300", "code$: 0")]])), "Do not allocate source-only draft identity")
    reject$(() => api$.completeSourceIdentities$(new Map([["transient", transient$.replace("retain(this,", "retain(other,")]])), "Reject registration of another class")
    reject$(() => api$.completeSourceIdentities$(new Map([["transient", transient$.replace("retain(this, {", "retain(this, () => ({").replace("})}", "}))}")]])), "Reject runtime factory instead of literal registered spec")
    reject$(() => api$.completeSourceIdentities$(new Map([["transient", transient$.replace('src/platform/metadata/metadata', 'src/untrusted-helper')]])), "Reject opaque registration helper from another module")
    reject$(() => api$.completeSourceIdentities$(new Map([["transient", transient$.replace("staticFieldValues$:", "...opaque, staticFieldValues$:")]])), "Reject spread inside retained source-only spec")
    const catalog$ = (code$: number, values$: string) => `export class catalog extends md_catalog {static spec_$ = {staticFieldValues$: () => ({code$: ${code$}}), values$: () => ({${values$}})}}`
    assert$(api$.completeSourceIdentities$(new Map([["one", catalog$(0, "first$: {ref$: 0}")]])).get("one")?.includes("code$: 101"), "Compact predefined ref zero survives draft type completion")
    reject$(() => api$.completeSourceIdentities$(new Map([["one", catalog$(101, "first$: {ref$: 0}, second$: {ref$: 0}")]])), "Reject duplicate predefined identity")
    reject$(() => api$.completeSourceIdentities$(new Map([["one", catalog$(0, 'first$: {ref$: "00000000-0000-0000-0000-000000010000"}')]])), "Draft type requires compact predefined reference")
    reject$(() => api$.completeSourceIdentities$(new Map([["one", catalog$(101, 'first$: {ref$: "00000000-0000-0000-0000-000000010066"}')]])), "Reject typed GUID with another class suffix")
    return results$
}
