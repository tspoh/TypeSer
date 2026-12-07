import {useId, useRef} from "react"
import {isSubtype$} from "src/platform/core/utils"
import {choiceValueMatchesField$} from "src/platform/runtime/choice-parameters"
import {md_boolean, md_enum, sys_enum} from "src/platform/metadata/metadata"
import type {RuntimeItem} from "src/platform/ui/form/runtime-form"
import type {sys_ui_f_field_radio} from "src/platform/ui/model/ui-items"
import {ui_enum_form_item_title_location as location, ui_enum_radio_button_variant, ui_enum_orientation} from "src/platform/ui/model/ui-enums"
import {formItemLayout$, itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import {formItemFontStyle$} from "src/platform/ui/form/form-item-font"
import {ExtendedTooltipJSX, useExtendedTooltip$} from "src/platform/ui/common/ExtendedTooltipJSX"
import styles from "src/platform/styles/ui-impl.module.css"

export function MaterializedFieldRadioJSX({item$}: {item$: unknown}) {
    const item = item$ as sys_ui_f_field_radio & RuntimeItem<any>
    const groupId$ = useId(), inputs$ = useRef<(HTMLInputElement | null)[]>([])
    const tip$ = useExtendedTooltip$(item)
    if (item.visible$ === false) return null
    const attr$ = item.attributes$?.data_path$, type$ = item.type_restriction$ ?? attr$?.value_type$
    const options$ = [...item.choice_list$].map(row$ => ({value$: row$.value$ as unknown, text$: row$.presentation$ || String(row$.value$)}))
    if (!options$.length && (isSubtype$(type$, md_enum) || isSubtype$(type$, sys_enum))) {
        for (const value$ of Object.values(type$.values_$)) options$.push({value$, text$: String(value$)})
    } else if (!options$.length && isSubtype$(type$, md_boolean)) {
        options$.push({value$: false, text$: type$.false_text$}, {value$: true, text$: type$.true_text$})
    }
    const selected$ = options$.findIndex(option$ => choiceValueMatchesField$(option$.value$, item.data_path$, type$))
    const disabled$ = item.enabled$ === false || item.read_only$ === true ||
        item.read_only$ == null && attr$?.frozen$ === true || item.form$.item_read_only_$(item)
    const choose$ = (index$: number) => {
        if (disabled$ || selected$ === index$) return
        const previous$ = item.data_path$
        item.data_path$ = options$[index$].value$ as typeof item.data_path$
        const changed$ = !Object.is(previous$, item.data_path$)
        item.form$.notify_interactive_change_$(item, changed$)
        if (changed$) item.on_change$?.({item$: item})
    }
    const title$ = item.title$ || attr$?.description$ || attr$?.name$
    const loc$ = item.title_location$, scale$ = (item.form$.Form$.scale$ || 100) / 100
    const vertical$ = item.orientation$ === ui_enum_orientation.vertical$
    const columns$ = Math.min(options$.length || 1, item.columns_count$ > 1 ? item.columns_count$ : vertical$ ? 1 : options$.length || 1)
    const tumbler$ = item.radio_button_variant$ === ui_enum_radio_button_variant.tumbler$
    return <ExtendedTooltipJSX tip$={tip$}><div ref={item.set_cover_element_$} className={styles.erpField + " " + (item.class_name$ || "")}
        style={{...formItemLayout$(item), ...formItemFontStyle$(item.font$), textAlign: itemTextAlign$(item)}}
        data-caption={loc$ === location.top$ ? "top" : loc$ === location.right$ ? "right" : loc$ === location.bottom$ ? "bottom" : "left"}
        onFocusCapture={() => item.form$.set_active_item_$(item)}>
        {loc$ !== location.none$ && <span>{title$}</span>}
        <div id={item.html_id$ || undefined} role="radiogroup" aria-label={title$} aria-describedby={tip$.id$} aria-orientation={vertical$ ? "vertical" : "horizontal"}
            className={styles.radioOptions} data-variant={tumbler$ ? "tumbler" : "radio"}
            style={{gridTemplateColumns: "repeat(" + columns$ + ", " + (item.equal_columns_width$ ? "1fr" : "auto") + ")"}}>
            {options$.map(({text$}, index$) => <label key={index$} data-checked={index$ === selected$ || undefined}
                style={{minInlineSize: item.item_width$ ? item.item_width$ * 8 * scale$ : undefined, minBlockSize: item.item_height$ ? item.item_height$ * 20 * scale$ : undefined}}>
                <input type="radio" name={groupId$} checked={index$ === selected$} disabled={disabled$}
                    ref={el$ => { inputs$.current[index$] = el$; if (index$ === Math.max(0, selected$)) item.set_element_$(el$) }}
                    tabIndex={index$ === Math.max(0, selected$) ? 0 : -1} onChange={() => choose$(index$)}
                    onKeyDown={event$ => {
                        const shift$ = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns$, ArrowDown: columns$}[event$.key]
                        if (shift$ == null && event$.key !== "Enter" && event$.key !== " ") return
                        event$.preventDefault()
                        event$.stopPropagation()
                        const stride$ = shift$ && Math.abs(shift$) === options$.length ? Math.sign(shift$) : shift$ ?? 0
                        const next$ = (index$ + stride$ + options$.length) % options$.length
                        inputs$.current[next$]?.focus()
                        choose$(next$)
                    }}/>
                {text$}
            </label>)}
        </div>
    </div></ExtendedTooltipJSX>
}
