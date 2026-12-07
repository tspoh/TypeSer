import {attr_scalar, attr_standard, md_catalog, md_document, md_scalar_ref_union, sys_field_indexing, sys_string100, sys_uuid, type Md_memory_object} from "src/platform/metadata/metadata"
import {choiceValueIsFilled$, choiceValueMatchesField$} from "src/platform/runtime/choice-parameters"
import {fieldIndexBytes$} from "src/platform/configurator/field-indexing"
import {validateRepresentationFields$, validateRequiredStandardFields$} from "src/platform/configurator/save-validation"
import {apiMemoryObjectContract$} from "src/platform/configurator/api-source"

export function checkUuidScalar$(expect$: (condition$: unknown, message$: string) => void) {
    const upper$ = "550E8400-E29B-41D4-A716-446655440000"
    const zero$ = "00000000-0000-0000-0000-000000000000"
    expect$(sys_uuid.code$ === -69 && sys_uuid.length$ === 36 && sys_uuid.empty_value_$ === zero$, "UUID metadata identity and qualifiers")
    for (const empty$ of [null, undefined, ""]) expect$(sys_uuid.adjust_value$(empty$) === zero$, "Empty UUID is canonical")
    expect$(sys_uuid.adjust_value$(upper$) === upper$.toLowerCase(), "UUID normalizes uppercase")
    for (const bad$ of [upper$ + "0", upper$.replaceAll("-", ""), "not-a-uuid", 42]) {
        let rejected$ = false
        try { sys_uuid.adjust_value$(bad$) } catch { rejected$ = true }
        expect$(rejected$, "UUID rejects malformed input before string truncation")
    }
    const field$ = attr_scalar.adjust_value$({name$: "external_id$", value_type$: sys_uuid})
    expect$(fieldIndexBytes$(field$) === 24, "UUID index key uses 24 bytes")
    expect$(!choiceValueIsFilled$(zero$, sys_uuid) && choiceValueIsFilled$(zero$, sys_string100), "Only UUID treats its zero spelling as empty")
    class UuidUnion extends md_scalar_ref_union { static readonly type_string_$ = sys_uuid }
    expect$(choiceValueMatchesField$(upper$, upper$.toLowerCase(), sys_uuid) &&
        choiceValueMatchesField$(upper$, upper$.toLowerCase(), UuidUnion), "UUID choices match the stored scalar and union member")
    expect$(!choiceValueMatchesField$(upper$, upper$.toLowerCase(), sys_string100) &&
        !choiceValueMatchesField$("invalid", upper$.toLowerCase(), sys_uuid), "Ordinary strings remain case-sensitive and invalid UUID choices stay unmatched")
    expect$(UuidUnion.adjust_value$([3, upper$]) === upper$.toLowerCase() && !choiceValueIsFilled$(zero$, UuidUnion),
        "A selected UUID union branch normalizes input and preserves empty semantics")
    const keys$ = Array.from({length: 12}, (_, index$) => attr_scalar.adjust_value$({name$: `uuid_${index$}$`,
        value_type$: sys_uuid, included_in_representation$: true, indexing$: sys_field_indexing.with_additional_ordering$}))
    validateRepresentationFields$(class extends md_catalog {}, keys$)
    const api$ = apiMemoryObjectContract$({fields_$: {external_id$: field$}} as unknown as Md_memory_object, [{id: 1, new_name: "external_id$"}])
    expect$(api$.schema.properties.external_id.pattern === sys_uuid.regexp$, "API publishes the UUID string contract")
    for (const [name$, owner$] of [["description$", class extends md_catalog {}], ["code$", class extends md_document {}]] as const) {
        const standard$ = attr_standard.adjust_value$({name$: name$, value_type$: sys_uuid})
        let message$ = ""
        try { validateRequiredStandardFields$(owner$, [standard$]) } catch (error$) { message$ = String(error$) }
        expect$(message$.includes("sys_uuid") && message$.includes(name$), "UUID standard field rejected before publication")
    }
}
