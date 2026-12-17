/** Runs the same pure authoring functions in Node and the browser. */
export function checkSourceAuthoring$(api$: {
    preserveClassExtensions$: (old$: string, generated$: string) => string,
    normalizeManagedImports$: (source$: string, imports$: string, file$: string, blockIndex$?: number, previous$?: string, preservePreviousSideEffects$?: boolean) => string,
    normalizeFormImports$: (source$: string, imports$: string, file$: string, obsolete$?: string) => string,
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
    projectSiteFormImports$: (source$: string, file$: string, mainFile$: string, siteModule$: string, siteClasses$: readonly string[], forms$: [], omitted$: ReadonlySet<string>) => {source$: string, imports$: string, obsoleteImports$: string},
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
    const marked$ = fakeMarkers$ + '\n/*<<MD*/\r\nconst value$ = 1;\r\n/*MD>>*/'
    assert$(api$.sourceMdBlockContents$(marked$, 1)[0] === "const value$ = 1;", "MD regions come from AST comments with CRLF preserved outside content")
    assert$(api$.sourceOutsideMdBlocks$(marked$) === fakeMarkers$ + '\n', "Message, SQL and JSX marker text never delimits managed source")
    assert$(api$.replaceSourceBlocks$(marked$, ['const value$ = 2;']).startsWith(fakeMarkers$), "Block replacement retains literal marker text verbatim")
    reject$(() => api$.replaceSourceBlocks$('/*<<MD*//*<<MD*//*MD>>*//*MD>>*/', ['', '']), "Nested managed comments fail before writing")
    reject$(() => api$.sourceMdBlockContents$('/*MD>>*/'), "Unmatched managed end fails before writing")
    reject$(() => api$.sourceMdBlockContents$('/*<<MD*/'), "Unmatched managed start fails before writing")
    reject$(() => api$.sourceMdBlockContents$(fakeMarkers$, 1), "Marker-looking literals do not supply a missing form block")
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
    const siteSource$ = `import {app_site, fixture_form_request as request$, fixture_entity} from "src/site_configuration/md";
        import {md_form} from "src/platform/metadata/metadata";
        import type {FForm} from "src/platform/ui/contracts/types-ui";
        import {sys_ui_f_button} from "src/platform/ui/model/ui-items";
        import {doQueryBox$} from "src/platform/ui/form/system-forms";
        /*<<MD*/class fixture_form extends md_form {static spec_$ = {sites$: [app_site.fixture_site$]}}/*MD>>*/
        function FormJSX(form: FForm<typeof fixture_form>) {
            form.createMaterializedItems_$(sys_ui_f_button);
            return doQueryBox$("Return started. The fixture_entity must confirm physical receipt.", request$);
        }`
    const project$ = (source$: string, classes$: readonly string[] = ["fixture_form_request", "fixture_form_result", "site_configuration"]) => {
        const imports$ = api$.projectSiteFormImports$(source$, "src/site_configuration/forms/fixture_form.tsx", "src/site_configuration/md.tsx", "../md", classes$, [], new Set(["app_site", "fixture_entity"]))
        return api$.normalizeFormImports$(api$.replaceSourceBlocks$(imports$.source$, ["class fixture_form extends md_form {static spec_$ = {}}"]),
            imports$.imports$, "src/site_configuration/sites/fixture_site$/forms/fixture_form.tsx", imports$.obsoleteImports$)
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
    const formFile$ = "src/test/fixtures/source/forms/form.tsx"
    const source$ = `import type {model} from "../md";
        import {Ref, untouched} from "src/platform/runtime/impl-ref";
        import "./side-effect";
        import {model} from "../md";
        /*<<MD*/class Form {x: Ref<model> = model.first$}/*MD>>*/
        function FormJSX() { return "custom" }`
    const normalize$ = (source$: string, requiredImports$ = required$, old$ = "") => api$.normalizeFormImports$(source$, requiredImports$, formFile$, old$)
    const normalized$ = normalize$(source$)
    assert$((normalized$.match(/import.*\{model\}/g) ?? []).length === 1, "A duplicate type binding yields to the existing value binding")
    assert$(normalized$.includes('import {Ref, untouched}') && normalized$.includes('function FormJSX() { return "custom" }'), "Preserve mixed authored imports and JSX verbatim")
    assert$(normalized$.indexOf('import "./side-effect"') < normalized$.indexOf('import {model}'), "Deduplication preserves the value import's evaluation position")
    assert$(normalize$(normalized$) === normalized$, "Form import normalization is byte-stable")
    reject$(() => normalize$(source$.replace('import {model} from "../md"', 'import {model} from "./other"')), "Wrong-module metadata binding fails")
    reject$(() => normalize$(source$.replace('import {model}', 'import {other as model}')), "Wrong export bound to a managed local fails")
    const modelImport$ = 'import {model} from "../md";'
    const customAlias$ = 'import {read as model} from "./helpers";\n/*<<MD*/class Form {}/*MD>>*/\nexport function view() { return model() }'
    assert$(normalize$(customAlias$, modelImport$) === customAlias$, "A site class cannot claim an authored import alias used by the renderer")
    for (const local$ of ["const model = 1;", "type model = string;", "export interface model {}"]) {
        const localSource$ = '/*<<MD*/class Form {}/*MD>>*/\n' + local$
        assert$(normalize$(localSource$, modelImport$) === localSource$, "An optional site class preserves the authored declaration " + local$)
    }
    reject$(() => normalize$('/*<<MD*//*MD>>*/' + source$), "Reject the retired import-block layout")
    reject$(() => normalize$(source$.replace('/*<<MD*/class', '/*<<MD*/import "./inside"; class')), "A form import inside the metadata block fails before writing")
    reject$(() => normalize$(source$ + '\nimport "./late";'), "A second import section below the form fails before writing")
    const lateExport$ = 'import "./setup";\n/*<<MD*/class Form { get() { return model } }/*MD>>*/\nexport {other} from "../md";'
    assert$(normalize$(lateExport$, modelImport$) === lateExport$.replace('/*<<MD*/', modelImport$ + '\n/*<<MD*/'), "A re-export below the form keeps generated imports in the header")

    const mixed$ = `// license
import './first.css';
import type {model, /* keep */ Helper} from "../md";
import {type Model as Other, unused} from "./helpers";
import './last.css';
/*<<MD*/class Form { run(x: Helper) { return model.make(x) } }/*MD>>*/`
    const promoted$ = normalize$(mixed$)
    assert$(promoted$.includes('import {model, /* keep */ type Helper} from "../md"') && promoted$.includes('import {type Model as Other, unused} from "./helpers"'), "Promote only the needed runtime binding in a commented type clause")
    assert$(promoted$.indexOf("first.css") < promoted$.indexOf('from "../md"') && promoted$.indexOf("last.css") > promoted$.indexOf('from "../md"'), "Type promotion stays between the original side effects")
    const withoutModel$ = normalize$(api$.replaceSourceBlocks$(promoted$, ["class Form { field!: Helper }"]), "", required$)
    assert$(!withoutModel$.includes("{model") && withoutModel$.includes("/* keep */ type Helper") && withoutModel$.includes("Other, unused"), "Only a formerly managed import without surviving uses is retired")
    assert$(normalize$(withoutModel$, "", required$) === withoutModel$, "Removing obsolete bindings is idempotent")
    const laterValue$ = 'import {type model, type Label} from "../md";\nimport "./setup";\nimport {helper} from "../md";\n/*<<MD*/class Form { run() { return [helper, model] } }/*MD>>*/'
    const later$ = normalize$(laterValue$, 'import {model} from "../md";')
    assert$(later$.indexOf('import "./setup"') < later$.indexOf('import {helper, model}') && later$.includes('{type Label}'), "Promoting a type cannot move evaluation ahead of an intervening side effect")
    const changedToken$ = 'import "./before";\nimport {oldToken} from "../md";\nimport "./after";\n/*<<MD*/class Form { get() {return model} }/*MD>>*/'
    const reused$ = normalize$(changedToken$, 'import {model} from "../md";', 'import {oldToken} from "../md";')
    assert$(reused$ === changedToken$.replace("{oldToken}", "{model}"), "A replacement token uses the original module evaluation position")
    const defaultBinding$ = 'import {default as model} from "../md";\n/*<<MD*/class Form { run() { return model } }/*MD>>*/'
    assert$(normalize$(defaultBinding$, 'import model from "../md";') === defaultBinding$, "A named default alias and a default import identify the same export")
    reject$(() => normalize$(defaultBinding$, 'import * as model from "../md";'), "A namespace binding cannot satisfy a default import")
    const withAttributes$ = 'import {} from "./setup";\nimport model from "../data.json" with {type: "json"};\n/*<<MD*/class Form { run() { return model } }/*MD>>*/'
    assert$(normalize$(withAttributes$, 'import model from "../data.json";') === withAttributes$, "An empty import clause and authored import attributes retain their source and position")

    const assets$ = `import "./before.css";
import query$ from './query.sql?raw';
import styles$, {panel as panel$} from "./form.module.css";
import * as rawNamespace$ from "./notes.txt?raw";
import "./after.css";
import {default as customSql$} from "./custom.sql?raw";
import "./custom.css";`
    const assetSource$ = assets$ + '\n/*<<MD*/class Form {}/*MD>>*/\nfunction FormJSX() { return <div className={styles$.panel}>{[query$, panel$, rawNamespace$.default, customSql$]}</div> }'
    const regenerated$ = normalize$(api$.replaceSourceBlocks$(assetSource$, ["class Form { value = 2 }"]), "")
    assert$(regenerated$.startsWith(assets$) && regenerated$.endsWith(assetSource$.slice(assetSource$.indexOf("function FormJSX"))), "Raw, default, namespace, aliased, bare and CSS imports survive regeneration verbatim")
    assert$(normalize$(regenerated$, "") === regenerated$, "Repeated form saves preserve asset order and bytes")

    // Canonical md.tsx also contains server-only imports in its metadata block.
    const main$ = '/*<<MD*/import "./server-only"; class Model {}/*MD>>*/\nimport "./outside";'
    const replaced$ = api$.replaceSourceBlocks$(main$, ["class Model {}"])
    assert$(api$.normalizeManagedImports$(replaced$, "", "src/test/fixtures/source/md.tsx", 0, main$).includes("./server-only"), "Canonical model saves retain their managed side effects")
    const siteModel$ = api$.normalizeManagedImports$(replaced$, "", "src/test/fixtures/source/sites/member/md.tsx", 0, main$, false)
    assert$(!siteModel$.includes("./server-only") && siteModel$.includes("./outside"), "Source-only md.tsx imports stay outside the site's model")

    const wrapperRequired$ = 'import {attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers";'
    const wrapperSource$ = 'import type {attr_table_wrapper, attr_type_list_wrapper} from "typeser/types";\n/*<<MD*/class Form { run() { return attr_table_wrapper } }/*MD>>*/'
    const wrappers$ = normalize$(wrapperSource$, wrapperRequired$)
    assert$(wrappers$.includes('import {attr_table_wrapper, attr_tree_wrapper} from "typeser/tree-wrappers";') &&
        wrappers$.includes('import type {attr_type_list_wrapper} from "typeser/types";'), "A wrapper that becomes a value uses its runtime package export; other types stay in place")
    reject$(() => normalize$(wrapperSource$.replace("import type", "import"), wrapperRequired$), "Reject a runtime wrapper from the type-only re-export")
    const rejectWith$ = (run$: () => unknown, expected$: string, label$: string) => {
        let message$ = ""
        try { run$() } catch (error$) { message$ = error$ instanceof Error ? error$.message : String(error$) }
        assert$(message$.includes(expected$), label$)
    }
    const publicPairs$ = [
        ["sys_ui_f_button", "src/platform/ui/model/ui-items", "typeser/ui-items"],
        ["ui_enum_row_actions_show_type", "src/platform/ui/model/ui-enums", "typeser/ui-enums"],
        ["app_manager", "src/platform/runtime/app-manager", "typeser/app-manager"],
    ] as const
    const forcePackageStyle$ = (import.meta as {env?: {TYPESER_PACKAGE_IMPORTS?: string}}).env?.TYPESER_PACKAGE_IMPORTS === "true"
    for (const [symbol$, internal$, public$] of publicPairs$) {
        for (const authorModule$ of [internal$, public$]) for (const requiredModule$ of [internal$, public$]) {
            const formSrc$ = `import {${symbol$}} from "${authorModule$}";\n/*<<MD*/class Form { field = ${symbol$} }/*MD>>*/\n`
            api$.validateSourceSyntax$(formSrc$)
            const reqSrc$ = `import {${symbol$}} from "${requiredModule$}";`
            const once$ = normalize$(formSrc$, reqSrc$)
            assert$(once$ === formSrc$ && normalize$(once$, reqSrc$) === formSrc$,
                `Preserve authored import path across equivalent modules (${symbol$}: ${authorModule$} vs ${requiredModule$})`)
        }
        const internalReq$ = `import {${symbol$}} from "${internal$}";`
        const publicStyled$ = `import {md_form} from "typeser";\n/*<<MD*/class Form extends md_form { field = ${symbol$} }/*MD>>*/\n`
        const addedPublic$ = normalize$(publicStyled$, internalReq$)
        const publicHeader$ = addedPublic$.slice(0, addedPublic$.indexOf("/*<<MD*/"))
        assert$(publicHeader$.includes(`import {${symbol$}} from "${public$}";`) &&
            !publicHeader$.includes(internal$) &&
            (publicHeader$.match(new RegExp(`\\b${symbol$}\\b`, "g")) ?? []).length === 1 &&
            normalize$(addedPublic$, internalReq$) === addedPublic$,
            `Inserted missing binding follows public import style (${symbol$})`)
        const internalStyled$ = `import {md_form} from "src/platform/metadata/metadata";\n/*<<MD*/class Form extends md_form { field = ${symbol$} }/*MD>>*/\n`
        const addedInternal$ = normalize$(internalStyled$, internalReq$)
        const internalHeader$ = addedInternal$.slice(0, addedInternal$.indexOf("/*<<MD*/"))
        const expectedModule$ = forcePackageStyle$ ? public$ : internal$
        assert$(internalHeader$.includes(`import {${symbol$}} from "${expectedModule$}";`) &&
            (internalHeader$.match(new RegExp(`\\b${symbol$}\\b`, "g")) ?? []).length === 1 &&
            normalize$(addedInternal$, internalReq$) === addedInternal$,
            `Inserted missing binding follows file import style (${symbol$})`)
    }
    const managedPublic$ = `/*<<MD*/\nimport "./boot.css";\nimport {sys_ui_f_button} from "typeser/ui-items";\nimport {ui_enum_row_actions_show_type} from "typeser/ui-enums";\nimport {app_manager} from "typeser/app-manager";\nimport "./after.css";\n\nclass Model { use() { return [sys_ui_f_button, ui_enum_row_actions_show_type, app_manager] } }\n/*MD>>*/\nexport const outsideModel$ = 1;\n`
    const managedInternalReq$ = `import {sys_ui_f_button} from "src/platform/ui/model/ui-items";\nimport {ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums";\nimport {app_manager} from "src/platform/runtime/app-manager";`
    const managedExpectedModules$ = ["./boot.css", "typeser/ui-items", "typeser/ui-enums", "typeser/app-manager", "./after.css"]
    const managedOnce$ = api$.normalizeManagedImports$(managedPublic$, managedInternalReq$, "src/test/fixtures/source/md.tsx")
    const managedModules$ = api$.sourceModulePaths$(api$.sourceMdBlockContents$(managedOnce$, 1)[0])
    const managedTwice$ = api$.normalizeManagedImports$(managedOnce$, managedInternalReq$, "src/test/fixtures/source/md.tsx")
    assert$(managedOnce$ === managedPublic$ &&
        managedTwice$ === managedOnce$ &&
        managedModules$.length === managedExpectedModules$.length &&
        managedModules$.every((module$, index$) => module$ === managedExpectedModules$[index$]) &&
        managedOnce$.endsWith("export const outsideModel$ = 1;\n"),
        "Managed model block reconciles public imports against internal requirements and preserves side-effect order")
    const typeOnlyManager$ = `// manager type comment\nimport "./first.css";\nimport type {app_manager} from "typeser/app-manager";\nimport "./second.css";\n/*<<MD*/class Form { owner?: app_manager }/*MD>>*/\n`
    const typeOnlyNorm$ = normalize$(typeOnlyManager$, 'import {app_manager} from "src/platform/runtime/app-manager";')
    assert$(typeOnlyNorm$ === typeOnlyManager$ && !typeOnlyNorm$.includes("import {app_manager}"),
        "Type-only app_manager import avoids creating an unnecessary runtime import")
    const mixedUiItems$ = `// mixed import comment\nimport "./first.css";\nimport {sys_ui_f_button, /* inline */ type sys_ui_f_item} from "typeser/ui-items";\nimport "./second.css";\n/*<<MD*/class Form { button = sys_ui_f_button; item?: sys_ui_f_item }/*MD>>*/\n`
    const mixedUiReq$ = 'import {sys_ui_f_button} from "src/platform/ui/model/ui-items"; import type {sys_ui_f_item} from "src/platform/ui/model/ui-items";'
    const mixedUiNorm$ = normalize$(mixedUiItems$, mixedUiReq$)
    assert$(mixedUiNorm$ === mixedUiItems$ &&
        mixedUiNorm$.indexOf("./first.css") < mixedUiNorm$.indexOf("typeser/ui-items") &&
        mixedUiNorm$.indexOf("typeser/ui-items") < mixedUiNorm$.indexOf("./second.css"),
        "Mixed value and type ui-items import preserves comments, CSS and evaluation order")
    const aliasedEnum$ = `// alias comment\nimport "./first.css";\nimport {ui_enum_row_actions_show_type as rowActions$} from "typeser/ui-enums";\nimport "./second.css";\n/*<<MD*/class Form { mode = rowActions$ }/*MD>>*/\n`
    const aliasedEnumReq$ = 'import {ui_enum_row_actions_show_type as rowActions$} from "src/platform/ui/model/ui-enums";'
    const aliasedEnumNorm$ = normalize$(aliasedEnum$, aliasedEnumReq$)
    assert$(aliasedEnumNorm$ === aliasedEnum$ &&
        aliasedEnumNorm$.indexOf("./first.css") < aliasedEnumNorm$.indexOf("rowActions$") &&
        aliasedEnumNorm$.indexOf("rowActions$") < aliasedEnumNorm$.indexOf("./second.css"),
        "Aliased public ui-enums import preserves local alias, comments, CSS and evaluation order")
    const conflictControl$ = 'import {sys_ui_f_button} from "typeser/ui-items";\n/*<<MD*/class Form { field = sys_ui_f_button }/*MD>>*/\n'
    api$.validateSourceSyntax$(conflictControl$)
    assert$(normalize$(conflictControl$, 'import {sys_ui_f_button} from "src/platform/ui/model/ui-items";') === conflictControl$,
        "Control case accepts matching export and equivalent public module")
    const wrongExportSrc$ = 'import {sys_ui_f_field as sys_ui_f_button} from "typeser/ui-items";\n/*<<MD*/class Form { field = sys_ui_f_button }/*MD>>*/\n'
    api$.validateSourceSyntax$(wrongExportSrc$)
    rejectWith$(() => normalize$(wrongExportSrc$, 'import {sys_ui_f_button} from "src/platform/ui/model/ui-items";'),
        "imports sys_ui_f_field from typeser/ui-items; expected sys_ui_f_button from src/platform/ui/model/ui-items",
        "Reject conflicting export name under the same local identifier")
    const wrongModuleSrc$ = 'import {app_manager} from "src/platform/runtime/other";\n/*<<MD*/class Form { field = app_manager }/*MD>>*/\n'
    api$.validateSourceSyntax$(wrongModuleSrc$)
    rejectWith$(() => normalize$(wrongModuleSrc$, 'import {app_manager} from "src/platform/runtime/app-manager";'),
        "imports app_manager from src/platform/runtime/other; expected app_manager from src/platform/runtime/app-manager",
        "Reject unrelated module bound to a managed metadata identifier")
    const suffixPublicSrc$ = 'import {sys_ui_f_button} from "typeser/ui-items-extra";\n/*<<MD*/class Form { field = sys_ui_f_button }/*MD>>*/\n'
    api$.validateSourceSyntax$(suffixPublicSrc$)
    rejectWith$(() => normalize$(suffixPublicSrc$, 'import {sys_ui_f_button} from "src/platform/ui/model/ui-items";'),
        "imports sys_ui_f_button from typeser/ui-items-extra; expected sys_ui_f_button from src/platform/ui/model/ui-items",
        "Reject suffixed public path that only shares a module prefix")
    const suffixInternalSrc$ = 'import {sys_ui_f_button} from "src/platform/ui/model/ui-items-extra";\n/*<<MD*/class Form { field = sys_ui_f_button }/*MD>>*/\n'
    api$.validateSourceSyntax$(suffixInternalSrc$)
    rejectWith$(() => normalize$(suffixInternalSrc$, 'import {sys_ui_f_button} from "typeser/ui-items";'),
        "imports sys_ui_f_button from src/platform/ui/model/ui-items-extra; expected sys_ui_f_button from typeser/ui-items",
        "Reject suffixed internal path that only shares a module prefix")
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
