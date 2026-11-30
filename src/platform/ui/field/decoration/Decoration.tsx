import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import {formItemFontStyle$} from "src/platform/ui/field/form-label/FormLabelJSX"
import {itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import type {MdModelClassSpec, SpecFields} from "src/platform/types/types";
import {attr_event, registerType} from "src/platform/metadata/metadata";
import {Sys_ui_f_decoration, sys_ui_f_decoration} from "src/platform/ui/model/ui-items";
import {STORE_PATH} from "src/platform/core/constants";
import {DecorationJSX, type DecorationLinkProps$} from "src/platform/ui/field/decoration/DecorationJSX";

export class Decoration extends sys_ui_f_decoration {
    declare static readonly materializedSuper: Sys_ui_f_decoration
    declare onNavigate$?: DecorationLinkProps$["onNavigate$"]
    declare target$?: DecorationLinkProps$["target$"]
    declare rel$?: DecorationLinkProps$["rel$"]
    declare download$?: DecorationLinkProps$["download$"]
    /** Installed by the materialized RuntimeItem wrapper. */
    declare set_cover_element_$?: (element$: HTMLElement | null) => void

    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({onNavigate$: {role: attr_event, type: null, code$: 1}} as const satisfies SpecFields<typeof Decoration>),
    } as const satisfies MdModelClassSpec<typeof Decoration>)

    render$() {
        const store$ = this[STORE_PATH] as typeof this[typeof STORE_PATH] & DecorationLinkProps$ & {class_name$?: string}
        return <DecorationJSX
            cover_ref_$={this.set_cover_element_$}
            visible$={this.visible$}
            title$={this.title$}
            tooltip$={this.tooltip$}
            link$={store$.link$}
            onClick$={store$.onClick$}
            onNavigate$={store$.onNavigate$}
            target$={store$.target$}
            rel$={store$.rel$}
            download$={store$.download$}
            className={this.class_name$}
            style={this.class_name$ ? undefined : {...formItemLayout$(this, "label"), ...formItemFontStyle$(this.font$), textAlign: itemTextAlign$(this)}}
        />
    }
}
