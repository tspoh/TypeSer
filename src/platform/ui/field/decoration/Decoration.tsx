import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import {formItemFontStyle$} from "src/platform/ui/field/form-label/FormLabelJSX"
import {itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import type {MdModelClassSpec, SpecFields} from "src/platform/types/types";
import {attr_unknown, attr_event, registerType} from "src/platform/metadata/metadata";
import {Sys_ui_f_decoration, sys_ui_f_decoration} from "src/platform/ui/model/ui-items";
import {STORE_PATH} from "src/platform/core/constants";
import {DecorationJSX, type DecorationLinkProps$} from "src/platform/ui/field/decoration/DecorationJSX";

export {formattedString$, formattedStringText$, type FormattedStringPart$, type FormattedString$} from "./formatted-string"
import type {FormattedString$, UrlProcessing$} from "./formatted-string"

export class Decoration extends sys_ui_f_decoration {
    declare static readonly materializedSuper: Sys_ui_f_decoration
    declare formatted_title$?: FormattedString$
    declare on_url_processing$?: UrlProcessing$
    declare onNavigate$?: DecorationLinkProps$["onNavigate$"]
    declare target$?: DecorationLinkProps$["target$"]
    declare rel$?: DecorationLinkProps$["rel$"]
    declare download$?: DecorationLinkProps$["download$"]
    /** Installed by the materialized RuntimeItem wrapper. */
    declare set_cover_element_$?: (element$: HTMLElement | null) => void

    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({formatted_title$: {role: attr_unknown, type: null}, on_url_processing$: {role: attr_event, type: null}, onNavigate$: {role: attr_event, type: null, code$: 1}} as const satisfies SpecFields<typeof Decoration>),
    } as const satisfies MdModelClassSpec<typeof Decoration>)

    render$() {
        const store$ = this[STORE_PATH] as typeof this[typeof STORE_PATH] & DecorationLinkProps$ & {class_name$?: string}
        return <DecorationJSX
            cover_ref_$={this.set_cover_element_$}
            item$={this} formatted_title$={this.formatted_title$} on_url_processing$={this.on_url_processing$}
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
