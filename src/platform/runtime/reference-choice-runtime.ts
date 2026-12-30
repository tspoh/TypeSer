import {hierarchyChoiceWire$, type FolderChoiceScope$} from "src/platform/metadata/hierarchy"
import {fetchPost} from "src/platform/core/helpers"
import {STORE_PATH, standardAttributeIds} from "src/platform/core/constants"
import type {LiveCapabilities$} from "src/platform/runtime/live-capabilities"
import {md_catalog, md_characteristic_type_plan, md_chart_of_accounts, type attr_field, type Md_metadata, type Md_persistent, type md_persistent} from "src/platform/metadata/metadata"
import {type Ref, hydrateRefTargetFields$, notifyRefPresentation$, refPresentationLoaded$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref"
import {keyNames$} from "src/platform/core/key-names"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {applyPreparedReferencePresentations$, defaultCharacteristicCaptionField$, prepareReferencePresentations$, referencePresentationFields$} from "src/platform/runtime/reference-presentation-runtime"
import type {ChoiceWireParameter$} from "src/platform/runtime/choice-parameters"
import {operationResponseError$} from "src/platform/runtime/operation-messages"

/** A bounded suggestion result is independent of the persistent identity map. */
export async function getReferenceChoices$(type$: Md_persistent, text$: string, anchor$?: Ref<md_persistent>, parameters$: readonly ChoiceWireParameter$[] = [], scope$: FolderChoiceScope$ = {}, displayField$?: attr_field) {
    if (anchor$ && (anchor$.metadata_$ !== type$ || text$.trim())) throw new Error("Invalid reference choice anchor")
    const response$ = await fetchPost<Record<string, unknown>>("runtime/choice", {
        type: (type$.code$ & 0xffff).toString(16).padStart(4, "0"), text: text$,
        ...hierarchyChoiceWire$(scope$),
        ...type$.word_search_$ && text$.trim() ? {word_search: true} : {},
        ...displayField$ ? {predefined_description: true} : {},
        ...anchor$ ? {anchor: strictPersistentGuidForType$(type$, anchor$.ref_guid_$, "Reference choice anchor")} : {},
        ...parameters$.length ? {parameters: parameters$} : {},
    }, configurationRequestContext$(type$))
    if (response$.ok !== 1) throw operationResponseError$(response$, "Reference choice request failed")
    if (!Array.isArray(response$.rows) || response$.rows.length > 50 || typeof response$.more !== "boolean") {
        throw new Error("Invalid reference choice response")
    }
    const prepared$ = prepareReferencePresentations$(response$.rows, type$, "Reference choice", displayField$)
    const values$ = [...prepared$.refs_by_guid$.values()]
    if (values$.some(ref$ => ref$.metadata_$ !== type$)) throw new Error("Unexpected reference choice type")
    return {more$: response$.more, values$, apply$: () => {
        applyPreparedReferencePresentations$(prepared$)
        return values$
    }}
}

/** One bounded, RLS-filtered read per type and render turn. Missing rows stay undisclosed for this access epoch. */
export function connectPredefinedPresentations$(configuration$: Md_metadata, access$: LiveCapabilities$, identity$: () => string,
    repaint$: () => void, reportError$: (error$: unknown) => void) {
    type NamedRef$ = Ref<md_persistent>
    const state$ = configuration$[STORE_PATH].configuration_runtime_$
    const requested$ = new Set<NamedRef$>()
    state$.predefined_presentations_$?.dispose$()
    const queued$ = new Map<Md_persistent, NamedRef$[]>()
    let generation$ = 0
    let owner$ = identity$()
    const reset$ = () => {
        generation$++
        owner$ = identity$()
        queued$.clear()
        const marked$ = new Set(requested$)
        for (const type$ of Object.values(configuration$.children)) {
            if (!(type$.prototype instanceof md_catalog || type$.prototype instanceof md_characteristic_type_plan || type$.prototype instanceof md_chart_of_accounts)) continue
            for (const ref$ of Object.values((type$ as typeof md_catalog).values_$ ?? {}) as NamedRef$[]) {
                if (refPresentationLoaded$(ref$) || ref$.version$ > 0) marked$.add(ref$)
            }
        }
        requested$.clear()
        for (const ref$ of marked$) {
            const type$ = ref$.metadata_$ as Md_persistent
            const fields$ = referencePresentationFields$(type$, defaultCharacteristicCaptionField$(type$))
            hydrateRefTargetFields$(ref$, [...fields$.map(field$ => ({name$: field$.name$, delete$: true as const})),
                {name$: keyNames$.version$, value$: 0}, {name$: "presentation_version", delete$: true}])
        }
        marked$.forEach(notifyRefPresentation$)
    }
    const read$ = async (type$: Md_persistent, refs$: NamedRef$[], generation: number) => {
        const current$ = () => generation === generation$ && owner$ === identity$() && access$.allows$({type$: type$.code$})
        if (!current$()) return
        try {
            const result$ = await getReferenceChoices$(type$, "", undefined, [{name: "Filter.ref$", target: type$.code$,
                type: type$.code$, path: [standardAttributeIds.ref$], list: true, values: refs$.map(ref$ => [0, ref$.ref_guid_$])}], {}, defaultCharacteristicCaptionField$(type$))
            if (!current$()) return
            if (result$.more$ || result$.values$.some(ref$ => !refs$.includes(ref$))) throw new Error("Unexpected predefined reference presentation")
            result$.apply$()
            if (result$.values$.length) repaint$()
        } catch (error$) {
            if (current$()) {
                for (const ref$ of refs$) requested$.delete(ref$)
                reportError$(error$)
            }
        }
    }
    const flush$ = () => {
        for (const [type$, refs$] of queued$) {
            for (let start$ = 0; start$ < refs$.length; start$ += 50) void read$(type$, refs$.slice(start$, start$ + 50), generation$)
        }
        queued$.clear()
    }
    const observe$ = (ref$: NamedRef$) => {
        if (owner$ !== identity$()) {
            queueMicrotask(() => {
                if (state$.predefined_presentations_$?.observe$ === observe$ && owner$ !== identity$()) {
                    reset$()
                    repaint$()
                }
            })
            return false
        }
        if (requested$.has(ref$)) return refPresentationLoaded$(ref$)
        const type$ = ref$.metadata_$ as Md_persistent
        if (!access$.allows$({type$: type$.code$})) return false
        requested$.add(ref$)
        const loaded$ = refPresentationLoaded$(ref$)
        if (loaded$ && !defaultCharacteristicCaptionField$(type$)) return true
        if (!queued$.size) queueMicrotask(flush$)
        const batch$ = queued$.get(type$) ?? []
        batch$.push(ref$)
        queued$.set(type$, batch$)
        return loaded$
    }
    const unsubscribe$ = access$.subscribe$(reset$)
    const dispose$ = () => {
        if (state$.predefined_presentations_$?.observe$ !== observe$) return
        unsubscribe$()
        delete state$.predefined_presentations_$
        reset$()
    }
    state$.predefined_presentations_$ = {observe$, dispose$}
    return dispose$
}
