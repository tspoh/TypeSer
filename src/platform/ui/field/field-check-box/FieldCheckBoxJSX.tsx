import {ExtendedTooltipJSX, useExtendedTooltip$} from "src/platform/ui/common/ExtendedTooltipJSX"
import {formItemLayout$, itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import {resolveFormHeight$} from "src/platform/ui/form/form-height-units"
import {formItemFontStyle$} from "src/platform/ui/field/form-label/FormLabelJSX"
import {ui_enum_check_box_variant as variant, ui_enum_form_item_title_location as location} from "src/platform/ui/model/ui-enums"
import {useEffect, useRef} from "react";
import {sys_ui_f_field_check_box} from "src/platform/ui/model/ui-items";
import {md_number, sys_number_mode} from "src/platform/metadata/metadata";
import {RuntimeItem} from "src/platform/ui/form/runtime-form";
import styles from "src/platform/styles/ui-impl.module.css";
import alignmentStyles from "src/platform/styles/value-alignment.module.css";

export function MaterializedFieldCheckBoxJSX({item$}: {item$: unknown}) {
    const runtimeItem$ = item$ as sys_ui_f_field_check_box & RuntimeItem<any>
    const tip$ = useExtendedTooltip$(runtimeItem$)
    const inputRef$ = useRef<HTMLInputElement>(null)
    const value$ = runtimeItem$.data_path$ as unknown
    const valueType$ = runtimeItem$.attributes$?.data_path$?.value_type$
    const numberMode$ = valueType$ && (valueType$ === md_number || valueType$.prototype instanceof md_number)
        ? (valueType$ as typeof md_number).mode$
        : undefined
    const threeState$ = runtimeItem$.three_state$ === true || numberMode$ === sys_number_mode.checkbox$
    const numeric$ = numberMode$ === sys_number_mode.checkbox$
    const numericValue$ = value$ === 1 ? 1 : value$ === 2 ? 2 : 0
    const indeterminate$ = threeState$ && (numeric$ ? numericValue$ === 2 : value$ == null)
    const readOnly$ = runtimeItem$.read_only$ === true ||
        runtimeItem$.read_only$ == null && runtimeItem$.attributes$?.data_path$?.frozen$ === true ||
        runtimeItem$.form$.item_read_only_$(runtimeItem$)

    useEffect(() => {
        if (inputRef$.current) inputRef$.current.indeterminate = indeterminate$
    }, [indeterminate$])
    if (runtimeItem$.visible$ === false) return null

    const titleLocation$ = runtimeItem$.title_location$
    const scale$ = (runtimeItem$.form$.Form$.scale$ || 100) / 100
    const mode$ = runtimeItem$.check_box_variant$
    const width$ = mode$ === variant.switch$ ? 37 : mode$ === variant.tumbler$ ? 3 + 20 * (runtimeItem$.item_width$ || 6) : 16
    const height$ = mode$ === variant.switch$ ? 21 : mode$ === variant.tumbler$ ? 25 * (runtimeItem$.item_height$ || 2) : 16
    return <ExtendedTooltipJSX tip$={tip$}><label
        ref={runtimeItem$.set_cover_element_$}
        style={runtimeItem$.class_name$ ? undefined : {...formItemLayout$(runtimeItem$), ...formItemFontStyle$(runtimeItem$.font$),
            flexDirection: titleLocation$ === location.left$ ? "row-reverse" : titleLocation$ === location.top$ ? "column-reverse" : titleLocation$ === location.bottom$ ? "column" : undefined}}
        className={`${styles.fieldCheckBox} ${alignmentStyles[itemTextAlign$(runtimeItem$) ?? valueType$?.horizontal_align_value_$(value$) ?? "left"]} ${runtimeItem$.class_name$ || ""}`}
        onFocusCapture={() => runtimeItem$.form$.set_active_item_$(runtimeItem$)}
    >
        <input
            ref={element$ => {
                inputRef$.current = element$
                runtimeItem$.set_element_$(element$)
            }}
            id={runtimeItem$.html_id$ || undefined}
            aria-describedby={tip$.id$} type="checkbox" data-variant={mode$ === variant.switch$ ? "switch" : mode$ === variant.tumbler$ ? "tumbler" : undefined}
            style={runtimeItem$.class_name$ ? undefined : {inlineSize: Math.round(width$ * scale$), blockSize: Math.round(height$ * scale$)}}
            checked={numeric$ ? numericValue$ === 1 : value$ === true}
            disabled={runtimeItem$.enabled$ === false || readOnly$}
            onChange={() => {
                const previousValue$ = runtimeItem$.data_path$
                runtimeItem$.data_path$ = numeric$
                    ? numericValue$ === 0 ? 1 : numericValue$ === 1 ? 2 : 0
                    : threeState$ ? value$ == null ? true : value$ === true ? false : null
                        : value$ !== true
                const changed$ = !Object.is(previousValue$, runtimeItem$.data_path$)
                runtimeItem$.form$.notify_interactive_change_$(runtimeItem$, changed$)
                if (changed$) runtimeItem$.on_change$?.({item$: runtimeItem$})
            }}
        />
        {titleLocation$ !== location.none$ && <span style={runtimeItem$.class_name$ ? undefined : {minHeight: resolveFormHeight$(runtimeItem$.title_height$, runtimeItem$.form$.Form$.scale$)}}>{runtimeItem$.title$ || runtimeItem$.attributes$?.data_path$?.description$ || runtimeItem$.attributes$?.data_path$?.name$}</span>}
    </label></ExtendedTooltipJSX>
}
