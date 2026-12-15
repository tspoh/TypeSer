import {attr_standard, sys_codes_series, sys_integer, attr_memory, attr_memory_union, attr_ref, attr_ref_union, attr_scalar_ref_union, attr_scalar_ref_union_list, attr_table, attr_tree, md_catalog, md_document, md_form, md_memory_object, md_memory_union, md_metadata, md_ref_union, sys_any_catalog_ref, sys_any_document_ref, sys_any_scalar_ref_union, sys_string} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {metadataPathFromParts$} from "src/platform/metadata/metadata-path"
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import type {Ref} from "src/platform/runtime/impl-ref"
import {choiceParametersToWire$, choiceTypeAssignable$, effectiveChoicePolicy$, matchesChoiceParameters$, resolveChoiceParameters$, rowEditorChoiceLink$, validateChoicePolicy$} from "src/platform/runtime/choice-parameters"
import {clearCodeOnOwnerChange$} from "src/platform/ui/field/field-input/FieldInputJSX"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {sys_ui_f_field_input, sys_ui_f_tree} from "src/platform/ui/model/ui-items"
import {gAllOpenForms} from "src/platform/runtime/globals"

export function checkChoicePolicies$() {
    const passed$: string[] = []
    function check$(condition$: unknown, label$: string) {
        if (!condition$) throw Error(label$)
        passed$.push(label$)
    }
    function source$(root_type$: typeof md_memory_object | typeof md_form | typeof md_catalog | typeof md_document, name$: string) {
        return {root_type$, path$: metadataPathFromParts$([name$])}
    }
    class owner extends md_catalog {static spec_$ = {staticFieldValues$: () => ({code$: 711})}}
    class order_a extends md_document {
        declare owner$: Ref<owner>
        static spec_$ = {staticFieldValues$: () => ({code$: 712}), instanceFields$: () => ({owner$: {role: attr_ref, type: owner, code$: 1}})}
    }
    class order_b extends md_document {
        static spec_$ = {staticFieldValues$: () => ({code$: 713}), instanceFields$: () => ({owner$: {role: attr_ref_union, type: sys_any_catalog_ref, code$: 1}})}
    }
    class orders extends md_ref_union {static spec_$ = {types$: () => [order_a, order_b]}}
    class ticket extends md_catalog {
        declare code$: number
        declare owner$: Ref<owner>
        static spec_$ = {
            staticFieldValues$: () => ({code$: 714, codes_series$: sys_codes_series.within_owner$, clear_code_on_owner_change$: true}),
            instanceFields$: () => ({
                owner$: {role: attr_standard, type: owner},
                code$: {role: attr_standard, type: sys_integer},
            }),
        }
    }
    class keep_ticket extends ticket {
        static spec_$ = {...ticket.spec_$, staticFieldValues$: () => ({code$: 715, codes_series$: sys_codes_series.within_owner$, clear_code_on_owner_change$: false})}
    }
    class shared_ticket extends ticket {
        static spec_$ = {...ticket.spec_$, staticFieldValues$: () => ({code$: 716, codes_series$: sys_codes_series.whole_catalog$, clear_code_on_owner_change$: true})}
    }
    const parameter$ = {field$: source$(order_a, "owner$")}
    class line extends md_memory_object {
        declare location$: Ref<owner>
        declare bin$: Ref<owner>
        declare keep$: Ref<owner>
        static spec_$ = {instanceFields$: () => ({
            location$: {role: attr_ref, type: owner, code$: 1, choice_parameter_links$: [{parameter$, scope$: "Root", source$: source$(header, "owner$")}, {parameter$: {name$: "LocalBin", value_type$: owner}, source$: source$(line, "bin$")}]},
            bin$: {role: attr_ref, type: owner, code$: 2, choice_parameter_links$: [{parameter$, source$: source$(line, "location$")}]},
            keep$: {role: attr_ref, type: owner, code$: 3, choice_parameter_links$: [{parameter$, scope$: "Root", change_mode$: "DontChange", source$: source$(header, "owner$")}]},
        })}
    }
    class embedded extends md_memory_union {static spec_$ = {types$: () => [line]}}
    class header extends md_memory_object {
        declare owner$: Ref<owner>
        declare source$: Ref<owner> | Ref<order_a> | null
        declare sources$: attr_list_wrapper<typeof sys_any_scalar_ref_union>
        declare rows$: attr_table_wrapper<line>
        declare tree$: attr_tree_wrapper<line>
        declare nested$: line
        declare variant$: line
        declare order$: Ref<order_a> | Ref<order_b> | null
        static spec_$ = {instanceFields$: () => ({
            owner$: {role: attr_ref, type: owner, code$: 1},
            order$: {role: attr_ref_union, type: orders, code$: 2, choice_parameter_links$: [{parameter$, source$: source$(header, "owner$")}]},
            rows$: {role: attr_table, type: line, code$: 3}, tree$: {role: attr_tree, type: line, code$: 4},
            nested$: {role: attr_memory, type: line, code$: 5}, variant$: {role: attr_memory_union, type: embedded, code$: 6},
            source$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 7},
            sources$: {role: attr_scalar_ref_union_list, type: sys_any_scalar_ref_union, code$: 8},
        })}
    }
    class editor extends md_form {
        declare form_owner$: Ref<owner>
        static render_form_$() { return null }
        static spec_$ = {instanceFields$: () => ({form_owner$: {role: attr_ref, type: owner, code$: 1}})}
    }
    class row_editor extends md_form {
        static render_form_$() { return null }
        static spec_$ = {}
    }
    class config extends md_metadata {static spec_$ = {children$: () => [owner, ticket, keep_ticket, shared_ticket, order_a, order_b, orders, line, embedded, header, editor, row_editor]}}
    initMetadata(config)
    const ref$ = owner.getRef$("019afe10-0000-7000-8000-0000000002c7")
    const doc$ = order_a.getRef$("019afe10-0000-7000-8000-0000000002c8")
    const next$ = owner.getRef$(2)
    const codeAfter$ = (before$: Ref<owner> | null, after$: Ref<owner> | null, type$ = ticket, field$ = type$.fields_$.owner$) => {
        const record$ = type$.adjust_value$({code$: 99})
        clearCodeOnOwnerChange$(field$, record$, before$, after$)
        return record$.code$
    }
    check$(codeAfter$(null, ref$) === 0 && codeAfter$(ref$, next$) === 0, "Selecting or replacing the owner resets a numeric code")
    check$(codeAfter$(ref$, null) === 0 && codeAfter$(ref$, owner.getRef$()) === 0, "Null and typed empty owners clear the code")
    check$(codeAfter$(ref$, ref$) === 99 && codeAfter$(null, owner.getRef$()) === 99, "An unchanged owner preserves the code")
    check$(codeAfter$(ref$, next$, keep_ticket) === 99 && codeAfter$(ref$, next$, shared_ticket) === 99, "Reset requires opt-in and a per-owner series")
    check$(codeAfter$(ref$, next$, ticket, header.fields_$.owner$) === 99, "A custom owner field never resets the catalog code")
    const row$ = {location$: ref$, bin$: ref$, keep$: ref$}
    const main$ = header.adjust_value$({owner$: ref$, order$: doc$, source$: doc$, nested$: line.adjust_value$(row$), variant$: line.adjust_value$(row$)})
    main$.rows$.addLast(row$)
    main$.rows$.addLast(row$)
    main$.tree$.addLast(row$)
    main$.tree$.firstRow!.addChild(row$)
    const setting$ = {parameter$, source$: source$(header, "source$")}
    const byB$ = {field$: source$(order_b, "owner$")}
    const policy$ = {choice_parameters$: [{parameter$, value$: ref$}, {parameter$: byB$, value$: ref$}], choice_parameter_links$: [setting$]}
    validateChoicePolicy$(policy$, header)
    const occurrence$ = {local$: main$, root$: main$, form$: main$, form_type$: editor}
    const resolved$ = resolveChoiceParameters$(effectiveChoicePolicy$(policy$), occurrence$)
    check$(resolved$.length === 2 && resolved$[0].values$[0] === ref$, "Incompatible source branch retains its fixed fallback")
    check$(matchesChoiceParameters$(order_a.adjust_value$({owner$: ref$}), order_a, resolved$) &&
        !matchesChoiceParameters$(order_b.adjust_value$({}), order_b, resolved$), "Local filters are qualified by branch")
    const wire$ = choiceParametersToWire$(resolved$)
    check$(wire$[0].target === 712 && wire$[1].target === 713 && wire$.every(p$ => p$.path?.[0] === 1), "Wire keeps same-name paths of both branches")
    const linked$ = effectiveChoicePolicy$({choice_parameter_links$: [setting$]})
    check$(resolveChoiceParameters$(linked$, occurrence$).length === 0, "Incompatible link with no fallback is omitted")
    Reflect.set(main$, "source$", ref$)
    check$(resolveChoiceParameters$(linked$, occurrence$)[0].values$[0] === ref$, "Compatible source branch supplies its value")
    main$.sources$.addLast({value$: sys_any_scalar_ref_union.adjust_value$(doc$)})
    main$.sources$.addLast({value$: sys_any_scalar_ref_union.adjust_value$(ref$)})
    const listPolicy$ = {choice_parameter_links$: [{parameter$, source$: source$(header, "sources$")}]}
    validateChoicePolicy$(listPolicy$, header)
    const listResult$ = resolveChoiceParameters$(effectiveChoicePolicy$(listPolicy$), occurrence$)
    check$(listResult$[0].list$ && listResult$[0].values$.length === 1 && listResult$[0].values$[0] === ref$, "Metadata union list filters each materialized row")
    const form$ = new RuntimeForm(editor, {main$: main$})
    try {
        const path$ = (form$.path_$ as typeof form$ & editor).form_owner$
        const list$ = effectiveChoicePolicy$({choice_parameter_links$: [{parameter$, source$: path$}]})
        const values$ = (entries$: unknown[]) => resolveChoiceParameters$(list$, {...occurrence$, read_runtime_source_$: () => entries$, runtime_source_type_$: () => sys_any_scalar_ref_union})
        check$(values$([doc$, ref$])[0].values$.length === 1 && values$([doc$]).length === 0, "Mixed lists retain only compatible references")
        const field$ = (name$: string, links$?: sys_ui_f_field_input["choice_parameter_links$"]): sys_ui_f_field_input =>
            Object.create(sys_ui_f_field_input.adjust_value$({choice_parameter_links$: links$}), {bound_path_$: {value: () => [name$]}})
        const column$ = {metadata_$: sys_ui_f_field_input, bound_path_$: () => ["row$", "keep$"],
            parent$: {metadata_$: sys_ui_f_tree, data_path$: main$.rows$}, choice_parameter_links$: [{parameter$, source$: path$}]}
        form$.items$.column$ = column$
        const draft$ = line.adjust_value$(row$)
        const modal$ = new RuntimeForm(row_editor, {main$: draft$, owner$: form$, choice_context_$: {root$: () => main$, valid$: () => true}})
        try {
            const snapshot$ = (link$: Parameters<typeof rowEditorChoiceLink$>[0]) => {
                const choice$ = field$("keep$", [rowEditorChoiceLink$(link$, line)])
                return modal$.choice_parameters_$(choice$).parameters$[0]?.values$[0]
            }
            Object.assign(form$, {form_owner$: ref$})
            check$(snapshot$({parameter$, source$: path$}) === ref$, "Row modal keeps the owner's JSX source path")
            check$(snapshot$({parameter$, scope$: "Form", source$: source$(editor, "form_owner$")}) === ref$, "Row modal reads metadata Form scope from its owner")
            check$(snapshot$({parameter$, scope$: "Root", source$: source$(header, "owner$")}) === ref$, "Row modal reads the original header")
            const localProxy$ = (form$.path_$ as unknown as {row$: line}).row$.location$
            check$(snapshot$({parameter$, source$: localProxy$}) === ref$, "Row modal reads its own draft for row paths")
        } finally { gAllOpenForms.delete(modal$) }
        form$.notify_interactive_change_$(field$("owner$"), false)
        check$(!form$.modified$ && main$.order$ === doc$ && [...main$.rows$].every(row$ => row$.location$ === ref$ && row$.bin$ === ref$),
            "Confirming the current header value preserves dependent rows and the clean form")
        form$.notify_interactive_change_$(field$("owner$"))
        check$(main$.order$ === null && form$.modified$, "A stored root edit clears its reference union and marks the form modified")
        for (const [index$, value$] of [...main$.rows$, ...main$.tree$.iterate(true), main$.nested$, main$.variant$].entries()) {
            check$(value$.location$ === owner.empty_value_$ && value$.bin$ === owner.empty_value_$ && value$.keep$ === ref$, "Root and Local cascade in occurrence " + index$)
        }
        form$.modified$ = false
        form$.notify_interactive_change_$(field$("form_owner$"))
        check$([...main$.rows$].every(row$ => row$.keep$ === owner.empty_value_$) && main$.tree$.firstRow!.keep$ === ref$ && form$.modified$,
            "A runtime Form link overrides DontChange only in its bound stored table")
    } finally { gAllOpenForms.delete(form$) }
    check$(choiceTypeAssignable$(sys_any_document_ref, orders, config) && choiceTypeAssignable$(order_a, sys_any_document_ref, config) &&
        !choiceTypeAssignable$(owner, sys_any_document_ref, config) && !choiceTypeAssignable$(embedded, embedded, config) &&
        choiceTypeAssignable$(sys_any_scalar_ref_union, sys_string, config), "Family expansion, scalar branches and disjoint union domains")
    return passed$
}
