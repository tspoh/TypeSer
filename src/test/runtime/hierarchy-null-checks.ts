import {PROXY_PATH, STORE_PATH} from "src/platform/core/constants"
import {validateRepresentationFields$} from "src/platform/configurator/save-validation"
import {attr_ref, attr_ref_list, attr_ref_union, attr_scalar_ref_union, attr_scalar, attr_standard, attr_table, md_blob, md_catalog, md_memory_object, md_metadata, md_ref_union, md_scalar_ref_union, registerType,
    sys_attribute_use, sys_bool, sys_integer, sys_string100} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"
import type {attr_table_wrapper, attr_list_wrapper} from "src/platform/metadata/tree-wrappers"
import {metadataPathFromParts$} from "src/platform/metadata/metadata-path"
import {materializeServerFieldValue$, materializeServerRoleValue$, materializeServerTypeValue$} from "src/platform/runtime/server-value-runtime"
import {effectiveChoicePolicy$, resolveChoiceParameters$} from "src/platform/runtime/choice-parameters"
import type {Ref} from "src/platform/runtime/impl-ref"
import type {BL, MdModelClassSpec, SpecFields, RU, U} from "src/platform/types/types"

export async function checkHierarchyNullValues$() {
    class line$ extends md_memory_object {
        declare amount$: number
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 31491}),
            instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}} satisfies SpecFields<typeof line$>)
        } satisfies MdModelClassSpec<typeof line$>)
    }
    class goods$ extends md_catalog {
        declare is_group$: boolean
        declare parent$: Ref<goods$>
        declare description$: string
        declare entries$: attr_table_wrapper<line$>
        declare active$: boolean
        declare link$: Ref<goods$>
        declare links$: attr_list_wrapper<typeof goods$>
        declare choice$: RU<typeof refs$>
        declare mixed$: U<typeof mixed$>
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 31492,
            presentation_template$: {description$: {}, active$: {prefix$: " ", optional$: 1}}}),
            instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}, is_group$: {role: attr_standard, type: sys_bool},
                parent$: {role: attr_standard, type: goods$}, entries$: {role: attr_table, type: line$, code$: 1},
                active$: {role: attr_scalar, type: sys_bool, code$: 2}, link$: {role:attr_ref,type:goods$,code$:3},
                links$: {role:attr_ref_list,type:goods$,code$:4}, choice$: {role:attr_ref_union,type:refs$,code$:5},
                mixed$: {role:attr_scalar_ref_union,type:mixed$,code$:6}} satisfies SpecFields<typeof goods$>)
        } satisfies MdModelClassSpec<typeof goods$>)
    }
    class photo$ extends md_blob {
        static spec_$ = registerType(this,{staticFieldValues$: () => ({code$:31493})} satisfies MdModelClassSpec<typeof photo$>)
    }
    class refs$ extends md_ref_union {
        declare static types$: typeof goods$
        static spec_$ = registerType(this,{staticFieldValues$: () => ({code$:31496}), types$: () => [goods$] as const} satisfies MdModelClassSpec<typeof refs$>)
    }
    class mixed$ extends md_scalar_ref_union {
        declare static types$: typeof goods$ | typeof sys_string100
        static spec_$ = registerType(this,{staticFieldValues$: () => ({code$:31497}), types$: () => [goods$,sys_string100] as const} satisfies MdModelClassSpec<typeof mixed$>)
    }
    class thumbnail$ extends md_blob {
        static spec_$ = registerType(this,{staticFieldValues$: () => ({code$:31494,image_source$:photo$})} satisfies MdModelClassSpec<typeof thumbnail$>)
    }
    class gallery$ extends md_catalog {
        declare description$: string
        declare is_group$: boolean
        declare photo$: BL
        declare thumbnail$: BL
        static spec_$ = registerType(this,{staticFieldValues$: () => ({code$:31495}),instanceFields$: () => ({
            description$: {role:attr_standard,type:sys_string100}, is_group$: {role:attr_standard,type:sys_bool},
            photo$: {role:attr_scalar,type:photo$,code$:1}, thumbnail$: {role:attr_scalar,type:thumbnail$,code$:2,use_for$:sys_attribute_use.for_folder$},
        } satisfies SpecFields<typeof gallery$>)} satisfies MdModelClassSpec<typeof gallery$>)
    }
    class fixture$ extends md_metadata {
        static spec_$ = registerType(this, {children$: () => [line$, goods$,photo$,thumbnail$,gallery$,refs$,mixed$], staticFieldValues$: () => ({code$: 31490})} satisfies MdModelClassSpec<typeof fixture$>)
    }
    initMetadata(fixture$)
    class requiredFlag$ extends goods$ {}
    Object.defineProperty(requiredFlag$, "presentation_template$", {value:{active$:{}}})
    for (const [owner$,expected$] of [[requiredFlag$,"must be optional"],[gallery$,"same field scope"]] as const) {
        let error$: unknown
        try {validateRepresentationFields$(owner$,Object.values(owner$.fields_$))}
        catch (caught$) {error$=caught$}
        if (!(error$ instanceof Error) || !error$.message.includes(expected$)) throw new Error("Expected authoring error: "+expected$)
    }
    const ref$ = goods$.getRef$("01000000-0000-7000-8000-000000007b04")
    const empty$ = goods$.getRef$(0)
    const guid$ = empty$.ref_guid_$
    const presentations$ = new Map([[ref$.ref_guid_$ as string,ref$]])
    for (const [type$,field$] of [[refs$,goods$.fields_$.choice$],[mixed$,goods$.fields_$.mixed$]] as const) {
        for (const input$ of [empty$,ref$]) {
            const wire$ = [0,input$.ref_guid_$]
            if (materializeServerTypeValue$(type$,wire$,presentations$,"union",fixture$) !== input$ ||
                materializeServerFieldValue$(field$,wire$,presentations$,"union field",fixture$) !== input$)
                throw new Error("A union lost its concrete reference identity")
        }
        for (const missing$ of [gallery$.getRef$(0).ref_guid_$, "01000000-0000-7000-8000-000000017b04"]) {
            let error$: unknown
            try {materializeServerTypeValue$(type$,[0,missing$],presentations$,"union",fixture$)} catch (e$) {error$=e$}
            if (!(error$ instanceof Error) || !error$.message.includes("absent presentation")) throw new Error("Invalid union reference accepted")
        }
    }
    for (const decoded$ of [materializeServerRoleValue$(attr_ref_list,goods$,[guid$,null,ref$.ref_guid_$],presentations$,"list",fixture$),
        materializeServerFieldValue$(goods$.fields_$.links$,[guid$,null,ref$.ref_guid_$],presentations$,"list field",fixture$)]) {
        if (!Array.isArray(decoded$) || decoded$[0] !== goods$.empty_value_$ || decoded$[1] !== null || decoded$[2] !== ref$)
            throw new Error("A reference list lost its empty, NULL or filled entry")
    }
    const stored$ = {"-1":ref$.ref_guid_$, "-2":"Folder", "-6":null, "-7":true, "-16":0, "1":null, "2":null}
    const oldFetch$ = window.fetch
    let saved$: Record<string, unknown> | undefined
    window.fetch = async (url$, options$) => {
        let row$ = stored$
        if (String(url$).endsWith("/save_obj")) {
            saved$ = JSON.parse(String(options$?.body))["2"]
            row$ = {...stored$, "-2":"Renamed", "-16":1}
        } else if (!String(url$).endsWith("/get_obj")) throw new Error("Unexpected hierarchy request")
        return new Response(JSON.stringify({ok:1,"1":row$,"2":[]}), {headers:{"Content-Type":"application/json"}})
    }
    try {
        const folder$ = await ref$.get_object_$()
        if (!folder$ || Object.hasOwn(folder$[STORE_PATH], "entries$") || folder$.active$ || [...folder$.entries$].length)
            throw new Error("Loading a NULL collection should give a lazy empty object value")
        if (folder$.toString() !== "Folder") throw new Error("A folder presentation included an item-only boolean")
        folder$.description$ = "Renamed"
        await folder$.write_$()
        if (!saved$ || saved$["-2"] !== "Renamed" || "1" in saved$ || "2" in saved$) throw new Error("Folder write sent an item-only field")
        folder$.entries$.addLast({amount$:1})
        if (!Object.hasOwn(folder$.toJSON("0") as object, "1")) throw new Error("An invalid nonempty collection was silently discarded")
        const parameter$ = {name$: "Filter.Name", value_type$: sys_string100}
        const link$ = {parameter$, source$: {[PROXY_PATH]: ["name$"]}}
        const occurrence$ = {local$:folder$, root$:folder$, form$:folder$, form_type$:goods$, read_runtime_source_$: () => null}
        if (resolveChoiceParameters$(effectiveChoicePolicy$({choice_parameter_links$:[link$]}),occurrence$).length)
            throw new Error("An unavailable source became a choice restriction")
        const policy$ = effectiveChoicePolicy$({choice_parameters$:[{parameter$,value$:"fallback"}], choice_parameter_links$:[link$]})
        if (resolveChoiceParameters$(policy$,occurrence$)[0]?.values$[0] !== "fallback") throw new Error("A NULL link overwrote the fixed filter")
        const item$ = goods$.adjust_value$({is_group$:false,active$:false,link$:ref$})
        for (const [name$,target$,fallback$,expected$] of [["active$",sys_bool,true,false],["link$",goods$,ref$,ref$]] as const) {
            const targetParam$ = {name$:"Filter.Value",value_type$:target$}
            const source$ = {root_type$:goods$,path$:metadataPathFromParts$([name$])}
            const links$ = [{parameter$:targetParam$,source$}]
            const linked$ = effectiveChoicePolicy$({choice_parameter_links$:links$})
            const fixed$ = effectiveChoicePolicy$({choice_parameter_links$:links$,choice_parameters$:[{parameter$:targetParam$,value$:fallback$}]})
            if (resolveChoiceParameters$(linked$,occurrence$).length || resolveChoiceParameters$(fixed$,occurrence$)[0]?.values$[0] !== fallback$ ||
                resolveChoiceParameters$(fixed$,{...occurrence$,local$:item$})[0]?.values$[0] !== expected$)
                throw new Error("Wrong effective choice source for "+name$)
        }
        return ["required scoped presentation rejected", "image source and variant scopes checked", "folder object defaults and presentation",
            "get, read empty collection, rename and write", "NULL choice link and fallback", "real folder and item choice paths",
            "reference list with NULL and typed empty", "reference and scalar/reference union identity and rejection"]
    } finally { window.fetch = oldFetch$ }
}
