import {saveConfigurationToTs, saveSitesToTs} from "src/platform/configurator/save-to-ts"
import {metadataFieldSaveError$, showRequiredSetting$} from "src/platform/configurator/root-layout"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {md_metadata, md_memory_object, md_catalog, md_command, md_command_group, md_form, md_root, type Md_root, attr_scalar, attr_standard, registerType, sys_command_group_category, sys_string, sys_string100} from "src/platform/metadata/metadata"
import type {MdModelClassSpec, SpecStaticValues, SpecFields} from "src/platform/types/types"

/** Actual Save to TS with isolated metadata; only local file transport is replaced. */
export async function checkSourceAuthoringSave$() {
    const passed$: string[] = []
    const assert$ = (value$: unknown, label$: string) => { if (!value$) throw new Error(label$); passed$.push(label$) }
    class source_authoring_object extends md_memory_object {
        declare text$: string
        ownMethod$() { return "kept" }
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63621} satisfies SpecStaticValues<typeof source_authoring_object>),
            instanceFields$: () => ({text$: {role: attr_scalar, type: sys_string, code$: 1, required$: true}} satisfies SpecFields<typeof source_authoring_object>)} satisfies MdModelClassSpec<typeof source_authoring_object>)
    }
    class source_authoring_catalog extends md_catalog {
        declare description$: string
        declare code$: string
        declare memo$: string
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63626} satisfies SpecStaticValues<typeof source_authoring_catalog>),
            instanceFields$: () => ({
                description$: {role: attr_standard, type: sys_string100, required$: false},
                code$: {role: attr_standard, type: sys_string100},
                memo$: {role: attr_scalar, type: sys_string, code$: 1, required$: false},
            } satisfies SpecFields<typeof source_authoring_catalog>)} satisfies MdModelClassSpec<typeof source_authoring_catalog>)
    }
    class source_authoring_form extends md_form {
        declare local$: string
        declare tracked$: string
        static readonly render_form_$ = () => null
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63622} satisfies SpecStaticValues<typeof source_authoring_form>),
            instanceFields$: () => ({
                local$: {role: attr_scalar, type: sys_string, code$: 1, stored_data$: false},
                tracked$: {role: attr_scalar, type: sys_string, code$: 2, stored_data$: true},
            } satisfies SpecFields<typeof source_authoring_form>),
        } satisfies MdModelClassSpec<typeof source_authoring_form>)
    }
    class source_authoring_groups extends md_command_group {
        static folder_$ = "Warehouse"
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 0} satisfies SpecStaticValues<typeof source_authoring_groups>)} satisfies MdModelClassSpec<typeof source_authoring_groups>)
    }
    class source_authoring_command extends md_command {
        static execute$() {}
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63624} satisfies SpecStaticValues<typeof source_authoring_command>)} satisfies MdModelClassSpec<typeof source_authoring_command>)
    }
    class source_other_groups extends md_command_group {
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63625} satisfies SpecStaticValues<typeof source_other_groups>)} satisfies MdModelClassSpec<typeof source_other_groups>)
    }
    class source_authoring_configuration extends md_metadata {
        static spec_$ = registerType(this, {children$: () => [source_authoring_object, source_authoring_catalog, source_authoring_form, source_authoring_groups, source_authoring_command, source_other_groups],
            staticFieldValues$: () => ({code$: 63620, schema_name$: "fixture_local"} satisfies SpecStaticValues<typeof source_authoring_configuration>)} satisfies MdModelClassSpec<typeof source_authoring_configuration>)
    }
    initMetadata(source_authoring_configuration, true)
    const description$ = source_authoring_catalog.fields_$.description$
    assert$(description$.required$ === false, "The configurator keeps an explicit opt-out on a standard field")
    description$.required$ = null
    assert$(description$.required$ === null, "Clearing a requirement selects Auto")
    description$.required$ = true
    assert$(description$.required$ === true, "A property edit selects Yes")
    description$.required$ = false
    assert$(description$.required$ === false, "Selecting No survives the property setter")
    type Row$ = {md$: Md_root | md_root, marked_deleted$: boolean, is_new$: boolean, children: Row$[], parentRow?: Row$}
    const row$ = (md$: Md_root | md_root, parentRow?: Row$): Row$ => ({md$, parentRow, children: [], marked_deleted$: false, is_new$: false})
    const root$ = row$(source_authoring_configuration), object$ = row$(source_authoring_object, root$), form$ = row$(source_authoring_form, root$)
    object$.children.push(row$(source_authoring_object.fields_$.text$, object$)); root$.children.push(object$, form$)
    form$.children.push(row$(source_authoring_form.fields_$.local$, form$), row$(source_authoring_form.fields_$.tracked$, form$))
    const catalog$ = row$(source_authoring_catalog, root$)
    root$.children.push(catalog$)
    catalog$.children.push(row$(source_authoring_catalog.fields_$.description$, catalog$), row$(source_authoring_catalog.fields_$.memo$, catalog$))
    const code$ = source_authoring_catalog.fields_$.code$
    const codeRow$ = row$(code$, catalog$)
    catalog$.children.push(codeRow$)
    const groups$ = row$(md_command_group, root$)
    root$.children.push(groups$, row$(source_authoring_command, root$))
    const groupValue$ = () => source_authoring_groups.adjust_value$({predefined_name$: "value1$", description$: "Group", category$: sys_command_group_category.navigation$})
    const first$ = groupValue$(), second$ = groupValue$()
    const secondRow$ = row$(second$, groups$)
    const other$ = source_other_groups.adjust_value$({predefined_name$: "value1$", description$: "Other group", category$: sys_command_group_category.navigation$})
    groups$.children.push(row$(first$, groups$), secondRow$, row$(other$, groups$))
    Object.assign(source_authoring_command, {group$: second$})
    const files$ = new Map<string, string>()
    const nativeFetch$ = window.fetch
    let mainPath$ = "", wrote$ = 0
    window.fetch = async (url$, options$) => {
        const request$ = JSON.parse(String(options$?.body)), endpoint$ = String(url$).split("/").pop()
        if (endpoint$ === "get-md") {
            if (!files$.has(request$.filePath)) {
                if (request$.filePath.endsWith("source_authoring_form.tsx")) files$.set(request$.filePath,
                    `/*<<MD*/export class source_authoring_form extends md_form { ownForm$() { return "form-kept" } static spec_$ = {static$: () => ({custom$: "hook-kept"}), staticFieldValues$: () => ({code$: 63622})} }/*MD>>*/\nfunction FormJSX() { return null }`)
                else if (request$.filePath.endsWith("md-forms.tsx")) files$.set(request$.filePath, '/*<<MD*//*MD>>*/\n// retained forms index comment')
                else {
                    mainPath$ = request$.filePath
                    files$.set(mainPath$, `/*<<MD*/export class source_authoring_configuration extends md_metadata {static spec_$ = {staticFieldValues$: () => ({code$: 63620})}}
                        export class source_authoring_object extends md_memory_object { declare text$: string; ownMethod$() { return outsideHelper$() }
                        static spec_$ = {staticFieldValues$: () => ({code$: 63621}), instanceFields$: () => ({text$: {role: attr_scalar, type: sys_string, code$: 1}}), instance$: () => ({own$: "instance-kept"})} }/*MD>>*/
                        function outsideHelper$() { return "kept" }`)
                }
            }
            return new Response(JSON.stringify({ok: 1, source_protocol: 2, content: files$.get(request$.filePath)}))
        }
        if (endpoint$ === "save-files") {
            wrote$++
            for (const operation$ of request$) {
                if (operation$.wholeFile) {
                    assert$(operation$.expectedContent === files$.get(operation$.filePath), "Save to TS submits exact source baseline")
                    files$.set(operation$.filePath, operation$.replacement)
                } else throw new Error("Unexpected file operation")
            }
            return new Response(JSON.stringify({ok: 1, save_id: "fixture", written: request$.length, created: 0, renamed: 0}))
        }
        if (endpoint$ === "complete-save-files") return new Response(JSON.stringify({ok: 1}))
        throw new Error("Unexpected source transport: " + endpoint$)
    }
    try {
        for (const save$ of [saveConfigurationToTs, saveSitesToTs]) {
            let errorMessage$ = ""
            try { await save$(source_authoring_configuration, [root$]) }
            catch (error$) { errorMessage$ = error$ instanceof Error ? error$.message : String(error$) }
            assert$(errorMessage$.includes('source_authoring_groups: duplicate command group name "value1$"') && wrote$ === 0,
                "Source validation rejects duplicate command group names before writing files")
        }
        second$.predefined_name$ = "value2$"
        second$.comment$ = "Review the warehouse"
        secondRow$.marked_deleted$ = true
        let deletedGroupError$ = ""
        try { await saveConfigurationToTs(source_authoring_configuration, [root$]) }
        catch (error$) { deletedGroupError$ = String(error$) }
        assert$(deletedGroupError$.includes('source_authoring_command: command group "value2$" is unavailable') && wrote$ === 0,
            "A command cannot be saved with a deleted group")
        secondRow$.marked_deleted$ = false
        for (let attempt$ = 0; attempt$ < 2; attempt$++) {
            const saved$ = await saveConfigurationToTs(source_authoring_configuration, [root$]); await saved$.complete$()
            assert$(wrote$ === attempt$ + 1, "Actual Save to TS reaches controlled file batch")
            const main$ = files$.get(mainPath$)!, formSource$ = [...files$].find(([path$]) => path$.endsWith("source_authoring_form.tsx"))![1]
            assert$(main$.includes("required$: true"), "Save to TS keeps a required field on the type")
            assert$(/tracked\$:\s*\{[^}]*stored_data\$: true/.test(formSource$) && !/local\$:\s*\{[^}]*stored_data\$:/.test(formSource$),
                "Form fields keep stored_data$ Yes and omit No when it is the default")
            assert$(/description\$:\s*\{[^}]*required\$: false/.test(main$) && !/memo\$:\s*\{[^}]*required\$:/.test(main$),
                "Save to TS preserves an explicit standard-field opt-out and omits the custom field default")
            assert$(["value1$", "value2$"].every(name$ => main$.includes("static readonly " + name$ + ": source_authoring_groups") &&
                main$.includes(name$ + ': {')), "Save to TS retains both typed group members from the flat tree")
            assert$(main$.includes("group$: source_authoring_groups.value2$"), "The command source references the renamed group")
            assert$(main$.includes("static readonly value1$: source_other_groups"), "A second source namespace may keep the same member name")
            assert$(main$.includes('comment$: "Review the warehouse"'), "The group comment survives saving")
            assert$(main$.includes('static folder_$ = "Warehouse"'), "The existing group namespace keeps its source folder")
            assert$(main$.includes("ownMethod$() { return outsideHelper$() }") && main$.includes('own$: "instance-kept"'), "Full Save to TS retains model method and instance hook")
            assert$(main$.includes('function outsideHelper$() { return "kept" }'), "Full Save to TS retains outside helper verbatim")
            assert$(formSource$.includes('ownForm$() { return "form-kept" }') && formSource$.includes('custom$: "hook-kept"') && formSource$.includes("render_form_$: FormJSX"), "Full Save to TS retains form method/static hook and generated render")
            assert$([...files$].find(([path$]) => path$.endsWith("md-forms.tsx"))![1].endsWith('// retained forms index comment'), "Full Save to TS preserves custom md-forms source through the controlled AST batch")
        }
        for (const choice$ of [true, null]) {
            Object.assign(source_authoring_catalog, {auto_numbering$: false})
            code$.required$ = true
            const error$ = () => metadataFieldSaveError$(source_authoring_configuration, codeRow$, source_authoring_catalog)
            assert$(!error$() && showRequiredSetting$(code$, source_authoring_catalog), "Manual codes can be required")
            Object.assign(source_authoring_catalog, {auto_numbering$: choice$})
            assert$(error$() && showRequiredSetting$(code$, source_authoring_catalog), "Automatic codes expose a conflicting requirement until reset")
            code$.required$ = null
            assert$(!error$() && !showRequiredSetting$(code$, source_authoring_catalog), "Auto resolves the conflict before saving")
            description$.required$ = choice$
            const saved$ = await saveConfigurationToTs(source_authoring_configuration, [root$])
            await saved$.complete$()
            const source$ = files$.get(mainPath$)!
            assert$(/description\$:\s*\{role: attr_standard/.test(source$) && !/description\$:\s*\{[^}]*required\$:/.test(source$),
                "Both Yes and Auto omit a matching standard default after an explicit No")
        }
        return passed$
    } finally { window.fetch = nativeFetch$ }
}
