import type {MdModelClassSpec, SpecFields, SpecStaticValues} from "src/platform/types/types"
import {STORE_PATH} from "src/platform/core/constants"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_scalar, md_memory_object, registerType, sys_string} from "src/platform/metadata/metadata"
import {persistentRepresentation$, presentationTemplateRepresentation$} from "src/platform/metadata/metadata-representations"
import {createMdTsSourceContext$} from "src/platform/configurator/class-source"

/** Real materialization/accessors; isolated local classes, no database writes. */
export function checkReactiveScan$(): string[] {
    const passed$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} A01 checks`)
        passed$.push(name$)
    }
    for (const confMode$ of [false, true]) {
        class represented$ extends md_memory_object {
            declare first$: string
            declare second$: string
            static spec_$ = registerType(this, {
                staticFieldValues$: () => ({code$: confMode$ ? 63502 : 63501,
                    presentation_template$: {first$: {prefix$: "[", suffix$: "]"}, second$: {prefix$: "/", optional$: 1}},
                } satisfies SpecStaticValues<typeof represented$>),
                instanceFields$: () => ({first$: {role: attr_scalar, type: sys_string, code$: 1},
                    second$: {role: attr_scalar, type: sys_string, code$: 2},
                } satisfies SpecFields<typeof represented$>),
            } satisfies MdModelClassSpec<typeof represented$>)
        }
        initMetadata(represented$, confMode$)
        const holder$ = represented$[STORE_PATH].presentation_runtime_$!
        assert$(Object.hasOwn(represented$[STORE_PATH], "presentation_runtime_$"), "Presentation plan holder belongs to this materialized class")
        assert$(confMode$ ? holder$.plan_$ === undefined : Object.isFrozen(holder$.plan_$) && holder$.plan_$!.length === 2,
            confMode$ ? "Configurator does not retain a stale plan" : "Committed init6 prepares a frozen ordered plan")
        const value$ = represented$.adjust_value$({first$: "First", second$: "Second"})
        assert$(String(value$) === "[First]/Second", "Real materialized template presentation")
        value$.first$ = "Unsaved"
        assert$(String(value$) === "[Unsaved]/Second", "Same identity unsaved assignment changes presentation")
        value$.second$ = ""
        assert$(String(value$) === "[Unsaved]", "Empty optional part is skipped")
        value$.first$ = ""
        assert$(String(value$) === "", "Empty required part suppresses presentation")
        value$.first$ = "Restored"
        assert$(presentationTemplateRepresentation$(value$, {first$: {suffix$: "!"}}) === "Restored!", "Ad hoc template does not reuse the class plan")
        const copy$ = value$.copy_object_$()
        copy$.first$ = "Copy"
        assert$(String(copy$) === "[Copy]" && String(value$) === "[Restored]", "Editable copies read their own live values")
        assert$(String(represented$.adjust_value$(JSON.parse(JSON.stringify(copy$.toJSON("0"))))) === "[Copy]", "Name-key JSON round trip preserves presentation")
        const serialized$ = JSON.stringify([represented$.toJSON(), represented$.toJSON("TS", createMdTsSourceContext$())])
        assert$(!serialized$.includes("presentation_runtime") && !serialized$.includes("plan_"), "Transient representation plan is not metadata JSON/TS payload")
        if (confMode$) {
            const template$ = represented$.presentation_template$!
            // The configurator may mutate nested draft settings without replacing their identity.
            Object.assign(template$.first$!, {prefix$: "(", suffix$: ")"})
            assert$(String(value$) === "(Restored)", "Nested draft template changes are observed immediately")
        } else {
            assert$(represented$[STORE_PATH].presentation_runtime_$ === holder$, "Repeated values keep the same prepared plan holder")
        }
    }
    class implicit$ extends md_memory_object {
        declare description$: string
        declare ignored$: string
        static to_string$ = persistentRepresentation$
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63503} satisfies SpecStaticValues<typeof implicit$>),
            instanceFields$: () => ({description$: {role: attr_scalar, type: sys_string, code$: 1},
                ignored$: {role: attr_scalar, type: sys_string, code$: 2},
            } satisfies SpecFields<typeof implicit$>),
        } satisfies MdModelClassSpec<typeof implicit$>)
    }
    initMetadata(implicit$)
    assert$(implicit$[STORE_PATH].presentation_runtime_$?.plan_$?.length === 1, "Standard persistent renderer prepares its implicit plan during init6")
    const implicitValue$ = implicit$.adjust_value$({description$: "Description", ignored$: "Ignored"})
    assert$(persistentRepresentation$(implicitValue$) === "Description", "Implicit persistent plan preserves description selection")
    implicitValue$.description$ = "Changed"
    assert$(persistentRepresentation$(implicitValue$) === "Changed", "Implicit persistent representation reads unsaved data")
    return passed$
}
