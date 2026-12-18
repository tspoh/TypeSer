import {ExtendedTooltipJSX, useExtendedTooltip$} from "src/platform/ui/common/ExtendedTooltipJSX"
import {mergeThemeClassNames$, useOverlayThemeScope$} from "src/platform/ui/common/overlay-theme-scope"
import {expandUnionMemberTypes$} from "src/platform/metadata/reference-family";
import {resolveFormHeight$} from "src/platform/ui/form/form-height-units"
import {resolveFormItemLayout$, itemTextAlign$} from "src/platform/ui/group/group-usual/group-layout"
import {ui_enum_item_height_control_variant as heightMode} from "src/platform/ui/model/ui-enums"
import {errorMessage$, listen$, isSubtype$, stopEvent$} from "src/platform/core/utils"
import {identifierCaption$} from "src/platform/metadata/metadata-representations"
import {fieldFolderScope$, hasReferenceObjectForm$, hierarchyChoiceWire$} from "src/platform/metadata/hierarchy"
import {useGroupCaption$} from "src/platform/ui/group/group-usual/group-layout";
import chevronDown from "@iconify-icons/mdi/chevron-down";
import close from "@iconify-icons/mdi/close";
import dotsHorizontal from "@iconify-icons/mdi/dots-horizontal";
import openInNew from "@iconify-icons/mdi/open-in-new";
import {Icon} from "@iconify/react/offline";
import type {IconifyIcon} from "@iconify/types";
import {type CSSProperties, type Dispatch, type FocusEvent, type KeyboardEvent, type SetStateAction, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from "react";
import {createPortal, flushSync} from "react-dom";
import {editWarning$, sys_ui_f_field_input, sys_ui_picture} from "src/platform/ui/model/ui-items";
import {Ref, isEmptyRef$, isRef$, sameRef$} from "src/platform/runtime/impl-ref";
import {Tree} from "src/platform/metadata/impl-tree";
import {RuntimeItem} from "src/platform/ui/form/runtime-form";
import styles from "src/platform/styles/ui-impl.module.css";
import alignmentStyles from "src/platform/styles/value-alignment.module.css";
import {NumberInput} from "src/platform/ui/field/field-input/number-input";
import {MaskedInput} from "src/platform/ui/field/field-input/masked-input";
import {lazy, Suspense} from "react";
const MarkdownEditor = lazy(async () => ({default: (await import("./MarkdownEditor")).MarkdownEditor}));
import {useReferencePresentation$} from "src/platform/ui/field/use-reference-presentation";
import {formatStringMask$, parseStringMask$, stringMaskSlots$} from "src/platform/ui/field/field-input/string-input-mask";
import {createScalarInputInteraction$} from "src/platform/ui/common/scalar-input-interaction";
import {createReferenceInputInteraction$} from "src/platform/ui/common/reference-input-interaction";
import {createFieldAuxiliaryInteraction$} from "src/platform/ui/common/field-auxiliary-interaction";
import {TemporalInput, temporalInputValue$} from "src/platform/ui/field/field-input/temporal-input";
import {numberFixedText$, parseNumberFormat$, formatTemporal$} from "src/platform/core/format";
import {STORE_PATH, STR_conf_mode_$} from "src/platform/core/constants";
import {characteristicTypeChoices$, isCharacteristicTypeField$, isReferenceUnionField$, metadataTypeRoot$} from "src/platform/metadata/impl-attr";
import {TypeCapability, typeAllows$} from "src/platform/runtime/live-capabilities"
import {matchesShortcut$, formatShortcut$, shortcutTooltip$} from "src/platform/ui/common/shortcut"
import {getReferenceChoices$} from "src/platform/runtime/reference-choice-runtime";
import {choiceParameterName$, choiceValueIsFilled$, choiceValueMatchesField$, matchesChoiceParameters$} from "src/platform/runtime/choice-parameters";
import {
    attr_memory,
    attr_memory_union,
    attr_memory_union_list,
    attr_persistent,
    attr_ref,
    attr_ref_list,
    attr_ref_union_list,
    attr_scalar,
    attr_scalar_list,
    attr_scalar_ref_union,
    attr_scalar_ref_union_list,
    attr_table,
    attr_tree,
    attr_type_list,
    md_boolean,
    md_enum, sys_event_log_entry,
    md_metadata,
    md_memory_object,
    md_number,
    md_object,
    attr_standard,
    md_catalog,
    sys_codes_series,
    md_persistent,
    type Md_root,
    md_root,
    md_string,
    md_temporal,
    sys_enum,
    sys_ui_characteristic_value_draft,
    sys_number_mode
} from "src/platform/metadata/metadata";
import type {Sys_ui_choice_data, Sys_ui_choice_data_get_parameters} from "src/platform/ui/contracts/types-ui-events";
import {ui_enum_choice_button_representation as choicePlacement, ui_enum_folders_and_items, ui_enum_form_item_title_location, ui_enum_incomplete_choice_mode, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode} from "src/platform/ui/model/ui-enums";
import {formFieldAxisStyle$, formFieldWidthPolicy$, isMarkdownInput$, resolveFormFieldWidth$} from "src/platform/ui/form/form-field-width";
import {effectiveFormScalePercent$} from "src/platform/ui/form/form-width-units";
import {effectiveFormItemFontContext$, formItemFontStyle$, tenWFontMetrics$} from "src/platform/ui/field/form-label/FormLabelJSX";


export type FieldCellHost$ = {
    direct$: boolean
    initial_text$?: string
    key_$(key$: string, shift$: boolean): Promise<void>
    contains_$(element$: HTMLElement): boolean
    current_$(editor$: RuntimeItem<any>): boolean
    leave_$(): boolean | Promise<boolean>
    changed_$(changed$: boolean): void
    flush_$?(): boolean | Promise<boolean>
    discard_draft_$?(): boolean
    focus_$?(): void
}

export function fieldCanClearValue$(union$: boolean, value$: unknown, filled$: boolean, boolean$: boolean) {
    return (union$ && value$ != null) || (boolean$ ? value$ === true : filled$)
}

export function clearCodeOnOwnerChange$(attribute$: unknown, occurrence$: unknown, before$: unknown, after$: unknown) {
    if (!(attribute$ instanceof attr_standard) || !(attribute$.name$ in {owner$: 1}) || !(occurrence$ instanceof md_catalog)) return
    const catalog$ = occurrence$.metadata_$ as typeof md_catalog
    if (!catalog$.clear_code_on_owner_change$ || catalog$.codes_series$ !== sys_codes_series.within_owner$) return
    if (before$ != null && !isRef$(before$) || after$ != null && !isRef$(after$)) return
    if (sameRef$(before$, after$) || isEmptyRef$(before$) && isEmptyRef$(after$)) return
    const record$ = occurrence$ as md_catalog & {code$: string | number}
    record$.code$ = typeof record$.code$ === "number" ? 0 : ""
}

export function FieldInputJSX(
    item$: sys_ui_f_field_input & RuntimeItem<any>,
    doUpdate__: Dispatch<SetStateAction<number>>,
    formScale$: number | undefined,
    fontContextVersion$: string,
    cell$?: FieldCellHost$,
) {
    const runtimeItem$ = item$
    const {version$} = item$
    const runtimeProps$ = item$ as typeof item$ & {
        state_edit_text$?: string
        state_lastVersion$?: number
        state_showChoiceButton$?: 1
        state_showDropListButton$?: 1
        state_showClearButton$?: 1
        state_showSpinButton$?: 1
        state_showOpenButton$?: 1
        state_drop_list_open$?: 1
        state_drop_list_active_index$?: number
        state_drop_list_id$?: string
        state_drop_list_mode$?: "type" | "value" | "validation"
        state_validation_error$?: string
        state_choice_processing$?: 1
        state_text_edit_end_processing$?: 1
        state_mask_rejected$?: 1
        state_choice_panel$?: 1
        state_confirming_discard$?: 1
    }
    const itemStore$ = item$[STORE_PATH]
    const inputProcessing$ = !!runtimeProps$.state_choice_processing$ ||
        !!runtimeProps$.state_text_edit_end_processing$
    const dataPathValue$ = item$.data_path$ as unknown
    const dataPathAttribute$ = runtimeItem$.attributes$?.data_path$
    const characteristicValue$ = dataPathAttribute$ === sys_ui_characteristic_value_draft.fields_$.value$
    const characteristicTypes$ = dataPathAttribute$ && isCharacteristicTypeField$(dataPathAttribute$)
        ? characteristicTypeChoices$(dataPathAttribute$) : undefined
    const tip$ = useExtendedTooltip$(item$)
    const [focused$, setFocused$] = useState(false)
    const password$ = item$.password_mode$ === true
    const listChoiceMode$ = !password$ && (item$.list_choice_mode$ || !!characteristicTypes$)
    const readOnly$ = item$.read_only$ === true ||
        item$.read_only$ == null && dataPathAttribute$?.frozen$ === true ||
        runtimeItem$.form$.item_read_only_$(runtimeItem$)
    const unionType$ = isReferenceUnionField$(dataPathAttribute$) ||
        dataPathAttribute$ instanceof attr_memory_union || dataPathAttribute$ instanceof attr_scalar_ref_union
        ? dataPathAttribute$.value_type$
        : undefined
    const restrictedType$ = unionType$ ? item$.type_restriction$ : undefined
    const unionEmpty$ = !!unionType$ && dataPathValue$ === null && !restrictedType$
    const committedValue$ = dataPathValue$
    const valueMetadata$ = committedValue$ && typeof committedValue$ === "object"
        ? (committedValue$ as {metadata_$?: Md_root}).metadata_$
        : undefined
    const selectedUnionType$ = !unionType$ || dataPathValue$ === null ? undefined
        : dataPathValue$ instanceof Ref ? valueMetadata$
            : typeof dataPathValue$ === "boolean" ? unionType$.type_boolean_$
                : typeof dataPathValue$ === "number" ? unionType$.type_number_$
                    : typeof dataPathValue$ === "string" ? unionType$.type_string_$
                        : dataPathValue$ instanceof Date ? unionType$.type_temporal_$
                            : valueMetadata$
    const dataPathValueType$ = dataPathAttribute$ && typeof dataPathAttribute$ === "object"
        ? dataPathAttribute$.value_type$ as Md_root | undefined
        : undefined
    const font$ = item$.font$
    const overlayThemeClass$ = useOverlayThemeScope$(runtimeItem$.form$.Form$.theme_class_name$)
    const fontStyle$ = useMemo(() => formItemFontStyle$(font$), [
        font$?.name$, font$?.size$, font$?.scale$, font$?.bold$, font$?.italic$, font$?.underline$, font$?.strikeout$,
    ])
    const [fontMetrics$, setFontMetrics$] = useState<(ReturnType<typeof effectiveFormItemFontContext$> & ReturnType<typeof tenWFontMetrics$> & {measurement_count$: number})>()
    const controlRef$ = useRef<HTMLElement>(null)
    const scalarMounted$ = useRef(false)
    const numericInteraction$ = useRef<{replace_$(text$: string): boolean}>(undefined)
    const scalarRegistration$ = useRef<ReturnType<typeof createScalarInputInteraction$>>(undefined)
    const scalarCallbacks$ = useRef<Parameters<typeof createScalarInputInteraction$>[0]>(undefined)
    const referenceRegistration$ = useRef<ReturnType<typeof createReferenceInputInteraction$>>(undefined)
    const referenceDialogRevision$ = useRef(0)
    const referenceDialogPending$ = useRef(false)
    const referenceCallbacks$ = useRef<Parameters<typeof createReferenceInputInteraction$>[0]>(undefined)
    const auxiliaryRegistration$ = useRef<ReturnType<typeof createFieldAuxiliaryInteraction$>>(undefined)
    const auxiliaryCallbacks$ = useRef<Parameters<typeof createFieldAuxiliaryInteraction$>[0]>(undefined)
    const clearButtonRef$ = useRef<HTMLButtonElement>(null)
    const [markdownSourceMode$, setMarkdownSourceMode$] = useState(false)
    const choiceButtonRef$ = useRef<HTMLButtonElement>(null)
    const typeButtonRef$ = useRef<HTMLButtonElement>(null)
    const labelRef$ = useRef<HTMLSpanElement>(null)
    const dropButtonRef$ = useRef<HTMLButtonElement>(null)
    const popupRef$ = useRef<HTMLDivElement>(null)
    const choiceFooterRef$ = useRef<HTMLDivElement>(null)
    const choiceDialogRef$ = useRef<HTMLDialogElement>(null)
    const searchInputRef$ = useRef<HTMLInputElement>(null)
    const optionRefs$ = useRef(new Map<number, HTMLDivElement>())
    const activeScrollRef$ = useRef<{list$: HTMLDivElement, row$: HTMLDivElement, value$: unknown, index$: number, height$: number, manual$?: boolean}>(undefined)
    const pointerGesture$ = useRef<{id$: number, x$: number, y$: number, moved$: boolean}>(undefined)
    const [viewport$, setViewport$] = useState(() => readViewport$())
    const generatedId$ = useId()
    const inputId$ = item$.html_id$ || generatedId$
    const labelId$ = `${generatedId$}-label`
    const layout$ = useContext(runtimeItem$.form$.group_layout_context_$)
    const authoredTitle$ = item$.title_location$
    const location$ = !authoredTitle$ || authoredTitle$ === ui_enum_form_item_title_location.empty_value_$ || authoredTitle$ === ui_enum_form_item_title_location.auto$
        ? layout$.titles$ : authoredTitle$
    const insideTitle$ = location$ === ui_enum_form_item_title_location.inside$
    const borderTitle$ = location$ === ui_enum_form_item_title_location.border$
    const frameTitle$ = insideTitle$ || borderTitle$
    const leftTitle$ = location$ === ui_enum_form_item_title_location.left$
    const rightTitle$ = location$ === ui_enum_form_item_title_location.right$
    useGroupCaption$(labelRef$, layout$, leftTitle$ || rightTitle$, item$.visible$ !== false)
    const disabled$ = item$.enabled$ === false
    const [buttonMeasurement$, setButtonMeasurement$] = useState<{signature$: string, css_pixels$: number}>()
    const choiceType$ = restrictedType$ ?? selectedUnionType$ ?? (!unionType$ ? dataPathValueType$ : undefined)
    const alignmentType$: Md_root | undefined = choiceType$ ?? unionType$
    const numberType$ = choiceType$ && isSubtype$(choiceType$, md_number)
        ? choiceType$ as typeof md_number
        : undefined
    const booleanType$ = choiceType$ && isSubtype$(choiceType$, md_boolean)
        ? choiceType$ as typeof md_boolean
        : undefined
    const temporalPickerAvailable$ = !!choiceType$ &&
        (isSubtype$(choiceType$, md_temporal))
    const memoryObjectChoiceAvailable$ = dataPathAttribute$ instanceof attr_memory && !!choiceType$ &&
        (isSubtype$(choiceType$, md_memory_object))
    const textEditingAllowed$ = !readOnly$ && item$.text_edit$ !== false &&
        (item$.text_edit$ === true || !memoryObjectChoiceAvailable$)
    const collectionAttributeForm$ = dataPathAttribute$ instanceof attr_tree ? "tree" :
        dataPathAttribute$ instanceof attr_table ? "table" :
        dataPathAttribute$ instanceof attr_scalar_list ||
        dataPathAttribute$ instanceof attr_ref_list ||
        dataPathAttribute$ instanceof attr_ref_union_list ||
        dataPathAttribute$ instanceof attr_memory_union_list ||
        dataPathAttribute$ instanceof attr_scalar_ref_union_list ||
        dataPathAttribute$ instanceof attr_type_list ? "list" : undefined
    const collectionChoiceAvailable$ = !!collectionAttributeForm$
    const objectChoiceAvailable$ = dataPathAttribute$ instanceof attr_persistent ||
        memoryObjectChoiceAvailable$
    const customChoiceAvailable$ = !!itemStore$.on_start_choice$
    function applicationReferenceType$(type$: Md_root | undefined) {
        return !!type$ && type$.prototype instanceof md_persistent && metadataTypeRoot$(type$).prototype instanceof md_metadata &&
            !(__IS_DEV__ && (type$ as unknown as {[STORE_PATH]: Record<string, unknown>})[STORE_PATH][STR_conf_mode_$])
    }
    const referenceChoiceAvailable$ = !listChoiceMode$ && applicationReferenceType$(choiceType$)
    const enumChoice$ = !!choiceType$ && isSubtype$(choiceType$, md_enum)
    const openRef$ = isRef$(dataPathValue$) && choiceValueIsFilled$(dataPathValue$) && applicationReferenceType$(dataPathValue$.metadata_$) &&
        hasReferenceObjectForm$(dataPathValue$.metadata_$) &&
        typeAllows$(runtimeItem$.form$, {type$: dataPathValue$.metadata_$.code$}) ? dataPathValue$ : undefined
    const referenceField$ = referenceChoiceAvailable$ && !objectChoiceAvailable$ && typeAllows$(runtimeItem$.form$, {type$: choiceType$!.code$})
    const selectShortcut$ = {key$: "F4"}, openShortcut$ = {key$: "F4", shift$: true}
    const choiceActionAvailable$ = customChoiceAvailable$ || referenceField$ && !enumChoice$ ||
        !listChoiceMode$ && !!choiceType$ && !unionEmpty$ &&
        (objectChoiceAvailable$ || collectionChoiceAvailable$)
    const referenceValue$ = !objectChoiceAvailable$ && !collectionChoiceAvailable$ && !!choiceType$ && choiceType$.prototype instanceof md_persistent
    initButtonStates$()
    const autoPlacement$ = referenceValue$ ? choicePlacement.show_in_drop_list$ : choicePlacement.show_in_input_field$
    const configuredPlacement$ = item$.choice_button_representation$
    const placement$ = !configuredPlacement$ || configuredPlacement$ === choicePlacement.empty_value_$ || configuredPlacement$ === choicePlacement.auto$
        ? autoPlacement$ : configuredPlacement$
    const choiceButtonEnabled$ = choiceActionAvailable$ && !!runtimeProps$.state_showChoiceButton$
    const fieldChoiceButton$ = choiceButtonEnabled$ && placement$ !== choicePlacement.show_in_drop_list$
    const listChoiceButton$ = choiceButtonEnabled$ && placement$ !== choicePlacement.show_in_input_field$
    const choiceKey$ = choiceButtonEnabled$ && !disabled$ && !readOnly$ ? formatShortcut$(selectShortcut$, true) : undefined
    if (runtimeProps$.state_lastVersion$ !== version$) initStates()
    const editText$ = textEditingAllowed$ || runtimeProps$.state_choice_panel$ ? runtimeProps$.state_edit_text$ : undefined
    const filledForClear$ = editText$ === undefined ? choiceValueIsFilled$(dataPathValue$, choiceType$) :
        numberType$ ? /[1-9]/.test(editText$) : !!editText$.trim()
    const clearDisabled$ = disabled$ || readOnly$ || inputProcessing$ ||
        !fieldCanClearValue$(characteristicValue$ || (!!unionType$ && !restrictedType$), dataPathValue$, filledForClear$, !!booleanType$)
    const fillCheckMessages$ = runtimeItem$.form$.fill_check_messages_for_item_$(runtimeItem$)
    const selectedFillCheckMessage$ = runtimeItem$.form$.selected_fill_check_message_for_item_$(runtimeItem$)
    const preliminaryIncomplete$ = editText$ === undefined && (item$.mark_incomplete$ === true ||
        (dataPathAttribute$?.required$ === true || item$.auto_mark_incomplete$ === true) &&
        typeof dataPathValue$ !== "boolean" && !choiceValueIsFilled$(dataPathValue$, choiceType$))
    const invalid$ = fillCheckMessages$.length > 0 || !!runtimeProps$.state_validation_error$
    const fillCheckMessageId$ = selectedFillCheckMessage$
        ? `form-${runtimeItem$.form$.open_id_$}-fill-check-${runtimeItem$.form$.fill_check_state_$.selected_index$}`
        : undefined

    const choiceSnapshot$ = runtimeItem$.form$.choice_parameters_$(runtimeItem$)
    const choiceOccurrence$ = runtimeItem$.form$.choice_binding_$(runtimeItem$)?.local$
    const folderScope$ = () => fieldFolderScope$(item$, dataPathAttribute$, choiceType$, choiceOccurrence$)
    const choiceSignature$ = JSON.stringify([choiceSnapshot$.wire$, hierarchyChoiceWire$(folderScope$())])
    const choiceLifetime$ = runtimeItem$.form$.lifetime_signal_$
    const referenceContext$ = useMemo(() => ({}), [choiceType$, choiceSignature$, choiceOccurrence$, choiceLifetime$])
    const choiceSnapshotCurrent$ = () => runtimeItem$.form$.choice_binding_$(runtimeItem$)?.local$ === choiceOccurrence$ &&
        JSON.stringify([runtimeItem$.form$.choice_parameters_$(runtimeItem$).wire$, hierarchyChoiceWire$(folderScope$())]) === choiceSignature$
    function notifyChange$(changed$: boolean, committed$ = changed$) {
        if (changed$) {
            runtimeItem$.form$.clear_fill_check_messages_for_item_$(runtimeItem$)
            clearCodeOnOwnerChange$(dataPathAttribute$, choiceOccurrence$, committedValue$, item$.data_path$)
        }
        if (!committed$) return
        if (cell$) { cell$.changed_$(changed$); return }
        runtimeItem$.form$.notify_interactive_change_$(runtimeItem$, changed$)
        itemStore$.on_change$?.({item$})
    }
    const dropListOpen$ = !password$ && !!runtimeProps$.state_drop_list_open$
    const visible$ = item$.visible$ !== false
    const choiceInput$ = !password$ && (!!listChoiceMode$ || unionEmpty$ || !!booleanType$ || !!choiceType$ &&
        (choiceType$.prototype instanceof md_persistent || isSubtype$(choiceType$, sys_enum)))
    const mobileChoiceAvailable$ = !readOnly$ && viewport$.compact$ && choiceInput$ && !numberType$ && !temporalPickerAvailable$
    const mobilePanelOpen$ = dropListOpen$ && !!runtimeProps$.state_choice_panel$
    function readViewport$() {
        const visual$ = window.visualViewport
        return {left$: visual$?.offsetLeft ?? 0, top$: visual$?.offsetTop ?? 0,
            width$: visual$?.width ?? window.innerWidth, height$: visual$?.height ?? window.innerHeight,
            compact$: window.matchMedia("(max-width: 760px)").matches}
    }
    useEffect(() => {
        const media$ = window.matchMedia("(max-width: 760px)")
        let frame$: number | undefined
        const update$ = (event$?: Event) => {
            if (event$?.type === "scroll" && event$.target instanceof Node && popupRef$.current?.contains(event$.target)) return
            if (frame$ !== undefined) return
            frame$ = requestAnimationFrame(() => {
                frame$ = undefined
                setViewport$(readViewport$())
            })
        }
        window.addEventListener("resize", update$)
        media$.addEventListener("change", update$)
        if (dropListOpen$) {
            window.addEventListener("scroll", update$, true)
            window.visualViewport?.addEventListener("resize", update$)
            window.visualViewport?.addEventListener("scroll", update$)
            update$()
        }
        return () => {
            if (frame$ !== undefined) cancelAnimationFrame(frame$)
            window.removeEventListener("resize", update$)
            window.removeEventListener("scroll", update$, true)
            media$.removeEventListener("change", update$)
            window.visualViewport?.removeEventListener("resize", update$)
            window.visualViewport?.removeEventListener("scroll", update$)
        }
    }, [dropListOpen$])
    useLayoutEffect(() => {
        const dialog$ = choiceDialogRef$.current
        if (!mobilePanelOpen$ || !dialog$) return
        if (!dialog$.open) dialog$.showModal()
        const bodyOverflow$ = document.body.style.overflow
        const rootOverflow$ = document.documentElement.style.overflow
        document.body.style.overflow = "hidden"
        document.documentElement.style.overflow = "hidden"
        let touchY$: number | undefined
        const rememberTouch$ = (event$: TouchEvent) => { touchY$ = event$.touches[0]?.clientY }
        const preventBackgroundTouch$ = (event$: TouchEvent) => {
            if (event$.touches.length > 1) return
            const y$ = event$.touches[0]?.clientY
            const delta$ = touchY$ === undefined || y$ === undefined ? 0 : touchY$ - y$
            touchY$ = y$
            if (event$.target instanceof Node && searchInputRef$.current?.contains(event$.target)) return
            const results$ = popupRef$.current
            if (event$.target instanceof Node && results$?.contains(event$.target) &&
                results$.scrollHeight > results$.clientHeight &&
                !(delta$ < 0 && results$.scrollTop <= 0) &&
                !(delta$ > 0 && results$.scrollTop + results$.clientHeight >= results$.scrollHeight - 1)) return
            event$.preventDefault()
        }
        const preventBackgroundWheel$ = (event$: WheelEvent) => {
            const results$ = popupRef$.current
            if (event$.target instanceof Node && results$?.contains(event$.target) &&
                results$.scrollHeight > results$.clientHeight &&
                !(event$.deltaY < 0 && results$.scrollTop <= 0) &&
                !(event$.deltaY > 0 && results$.scrollTop + results$.clientHeight >= results$.scrollHeight - 1)) return
            event$.preventDefault()
        }
        const stopTouchStart$ = listen$(dialog$, "touchstart", rememberTouch$, {passive: true})
        const stopTouchMove$ = listen$(dialog$, "touchmove", preventBackgroundTouch$, {passive: false})
        const stopWheel$ = listen$(dialog$, "wheel", preventBackgroundWheel$, {passive: false})
        return () => {
            stopTouchMove$()
            stopTouchStart$()
            stopWheel$()
            document.body.style.overflow = bodyOverflow$
            document.documentElement.style.overflow = rootOverflow$
            if (dialog$.open) dialog$.close()
        }
    }, [mobilePanelOpen$])
    const useCustomFontMetrics$ = !item$.class_name$ && fontStyle$ !== undefined
    useLayoutEffect(() => {
        if (!useCustomFontMetrics$) {
            if (fontMetrics$ !== undefined) setFontMetrics$(undefined)
            return
        }
        const element$ = runtimeItem$.elementRef$.current
        if (!element$) return
        const context$ = effectiveFormItemFontContext$(element$, runtimeItem$.coverRef$.current?.parentElement)
        if (fontMetrics$?.reference_font$ === context$.reference_font$ && fontMetrics$.effective_font$ === context$.effective_font$) return
        setFontMetrics$({...context$, ...tenWFontMetrics$(context$), measurement_count$: (fontMetrics$?.measurement_count$ ?? 0) + 1})
    }, [fontStyle$, fontMetrics$, fontContextVersion$, runtimeItem$, useCustomFontMetrics$, visible$])
    const serverChoice$ = !password$ && referenceChoiceAvailable$ && !enumChoice$
    const suggestions$ = useRef<{
        type$?: Md_root, text$?: string, quick$?: boolean, anchor$?: Ref<md_persistent>, values$?: readonly unknown[], more$?: boolean,
        loading$?: boolean, error$?: string, in_flight$?: Promise<void>, composing$?: boolean, choice_signature$?: string, occurrence$?: object,
    }>({})
    const suggestionText$ = editText$ ?? ""
    const quickChoice$ = editText$ === undefined
    const suggestionAnchor$ = serverChoice$ && quickChoice$ && isRef$(dataPathValue$) && dataPathValue$ !== choiceType$!.empty_value_$
        ? dataPathValue$ : undefined
    useEffect(() => {
        // Mobile keyboards may keep composition open until Go; preview searches must not wait for it.
        if (password$ || !visible$ || readOnly$ || !dropListOpen$ || runtimeProps$.state_drop_list_mode$ !== "value" ||
            !serverChoice$ && !itemStore$.auto_complete$) return
        let cancelled$ = false
        const current$ = () => !cancelled$ && !!runtimeProps$.state_drop_list_open$ && !runtimeProps$.state_confirming_discard$ &&
            (!cell$ || cell$.current_$(runtimeItem$))
        const state$ = suggestions$.current
        state$.type$ = choiceType$
        state$.text$ = suggestionText$
        state$.quick$ = quickChoice$
        state$.anchor$ = suggestionAnchor$
        state$.choice_signature$ = choiceSignature$
        state$.occurrence$ = choiceOccurrence$
        state$.values$ = undefined
        state$.error$ = undefined
        state$.more$ = false
        state$.loading$ = true
        delete runtimeProps$.state_drop_list_active_index$
        rerenderItem$()
        const timer$ = setTimeout(() => {
            const run$ = async () => {
                // One call per field at a time; only the latest waiting text proceeds.
                await state$.in_flight$
                if (!current$()) return
                const request$ = async () => {
                    try {
                        const event$ = {item$, text$: suggestionText$, choice_data$: undefined as Sys_ui_choice_data,
                            data_get_parameters$: Object.fromEntries(choiceSnapshot$.parameters$.map(parameter$ => [choiceParameterName$(parameter$.parameter$), parameter$.list$ ? parameter$.values$ : parameter$.values$[0]])) as Sys_ui_choice_data_get_parameters,
                            waiting$: editText$ === undefined ? 0 : 0.25, standard_processing$: true}
                        itemStore$.auto_complete$?.(event$)
                        if (!current$()) return
                        let values$: readonly unknown[] | undefined = event$.choice_data$
                        let more$ = false
                        if (event$.standard_processing$ && serverChoice$) {
                            const result$ = await getReferenceChoices$(choiceType$ as typeof md_persistent, suggestionText$, suggestionAnchor$, choiceSnapshot$.wire$, folderScope$())
                            if (!current$() || !choiceSnapshotCurrent$()) return
                            values$ = result$.apply$()
                            more$ = result$.more$
                        }
                        if (!current$() || !choiceSnapshotCurrent$()) return
                        if (serverChoice$ && values$ && !event$.standard_processing$) values$ = [...values$].sort((left$, right$) => String(left$).localeCompare(String(right$)))
                        state$.values$ = values$ ?? (event$.standard_processing$ ? undefined : [])
                        state$.more$ = more$
                        if (serverChoice$) {
                            const currentIndex$ = quickChoice$ ? values$?.findIndex(value$ => Object.is(value$, item$.data_path$)) ?? -1 : 0
                            runtimeProps$.state_drop_list_active_index$ = values$?.length && currentIndex$ >= 0 ? currentIndex$ : undefined
                        }
                    } catch (error$) {
                        if (current$()) {
                            state$.values$ = []
                            state$.error$ = errorMessage$(error$)
                        }
                    } finally {
                        if (current$()) {
                            state$.loading$ = false
                            rerenderItem$()
                        }
                    }
                }
                const pending$ = request$()
                state$.in_flight$ = pending$
                await pending$
                if (state$.in_flight$ === pending$) delete state$.in_flight$
            }
            void run$()
        }, editText$ === undefined ? 0 : 250)
        return () => { cancelled$ = true; clearTimeout(timer$) }
    }, [runtimeItem$, visible$, readOnly$, dropListOpen$, choiceType$, suggestionText$, quickChoice$, suggestionAnchor$, serverChoice$, choiceSignature$, choiceOccurrence$])
    const stringType$ = choiceType$ && isSubtype$(choiceType$, md_string)
        ? choiceType$ as typeof md_string
        : undefined
    const markdown$ = !choiceInput$ && isMarkdownInput$(stringType$, item$)
    const markdownEditor$ = markdown$ && !mobilePanelOpen$
    const widthPolicy$ = useMemo(() => !item$.class_name$ ? formFieldWidthPolicy$(dataPathValueType$, {
        width$: item$.width$,
        horizontal_stretch$: item$.horizontal_stretch$,
        auto_max_width$: item$.auto_max_width$,
        max_width$: item$.max_width$,
    }, markdownEditor$) : undefined, [markdownEditor$, item$.class_name$, dataPathValueType$, item$.width$, item$.horizontal_stretch$, item$.auto_max_width$, item$.max_width$])
    const multiLine$ = markdown$ || !password$ && !!stringType$ && (item$.multi_line$ ?? stringType$.multi_line$ ?? false)
    const stringMaxLength$ = stringType$ ? Math.abs(Number(stringType$.length$) || 0) : 0
    const mask$ = password$ ? "" : item$.mask$ || stringType$?.mask$ || ""
    if (mask$ && (!stringType$ || multiLine$ || listChoiceMode$ || choiceInput$)) throw new Error("Input masks require a single-line scalar string field.")
    if (mask$ && stringMaxLength$ && stringMaskSlots$(mask$) > stringMaxLength$) throw new Error("Input mask exceeds the string type length.")
    if (mask$) stringMaskSlots$(mask$)
    const temporalType$ = choiceType$ && isSubtype$(choiceType$, md_temporal)
        ? choiceType$ as typeof md_temporal
        : undefined
    const registeredValues$: readonly unknown[] = serverChoice$ || listChoiceMode$ || !choiceType$ || choiceType$ === md_persistent
        ? []
        : enumChoice$ || isSubtype$(choiceType$, sys_enum) ? Object.values(choiceType$.values_$ ?? {})
        : choiceType$.prototype instanceof md_persistent ? [...(choiceType$ as typeof md_persistent).instances_$.values()]
        : []
    const registeredChoiceSource$ = !listChoiceMode$ && !!choiceType$ && (
        choiceType$.prototype instanceof md_persistent ||
        (isSubtype$(choiceType$, sys_enum)) &&
        !!Object.keys(choiceType$.values_$ ?? {}).length
    )
    type ChoiceRow$ = {key$: string, value$: unknown, presentation$: string, icon$?: IconifyIcon | string}
    const explicitChoiceRows$: ChoiceRow$[] = password$ ? [] : characteristicTypes$ ? characteristicTypes$.map(type$ => ({
        key$: `type-${type$.code$}`, value$: type$, presentation$: type$.description$ || identifierCaption$(type$.name$ || type$.name),
    })) : [...item$.choice_list$].map((row$, index$) => {
        const icon$ = row$.picture$ instanceof sys_ui_picture ? row$.picture$.icon$ : undefined
        return {
            key$: `list-${row$.id ?? index$}`,
            value$: row$.value$,
            presentation$: row$.presentation$,
            icon$: typeof icon$ === "string" || icon$ && "body" in icon$ ? icon$ : icon$?.[0],
        }
    })
    const suggestionCurrent$ = suggestions$.current.type$ === choiceType$ && suggestions$.current.text$ === suggestionText$ && suggestions$.current.quick$ === quickChoice$ && suggestions$.current.anchor$ === suggestionAnchor$ && suggestions$.current.choice_signature$ === choiceSignature$ && suggestions$.current.occurrence$ === choiceOccurrence$
    const suggestionValues$ = suggestionCurrent$ ? suggestions$.current.values$ : undefined
    const suggestionLoading$ = serverChoice$ && (!suggestionCurrent$ || !!suggestions$.current.loading$)
    const suggestionError$ = suggestionCurrent$ ? suggestions$.current.error$ : undefined
    const valueChoiceRows$: ChoiceRow$[] = serverChoice$ || suggestionValues$ !== undefined
        ? Array.from(suggestionLoading$ ? [] : suggestionValues$ ?? [], (value$, index$) => ({key$: `suggestion-${index$}`, value$, presentation$: String(value$)}))
        : listChoiceMode$
        ? explicitChoiceRows$
        : booleanType$
        ? [
            {key$: "boolean-false", value$: false, presentation$: booleanType$.format_value_$(false)},
            {key$: "boolean-true", value$: true, presentation$: booleanType$.format_value_$(true)},
        ]
        : registeredChoiceSource$
            ? Array.from(registeredValues$).filter(value$ => matchesChoiceParameters$(value$, choiceType$!, choiceSnapshot$.parameters$)).map((value$, index$) => ({key$: `instance-${index$}`, value$, presentation$: String(value$)}))
            : explicitChoiceRows$
    if (!listChoiceMode$ && !serverChoice$ && !enumChoice$) valueChoiceRows$.sort((left$, right$) => left$.presentation$.localeCompare(right$.presentation$))
    const form$ = runtimeItem$.form$
    const choiceRoot$ = metadataTypeRoot$(form$.choice_context_$?.root$?.metadata_$ ?? form$.form_class_$)
    const typeChoiceRows$: ChoiceRow$[] = (unionType$ ? expandUnionMemberTypes$(unionType$, choiceRoot$) : []).map((type$, index$) => ({
        key$: `type-${index$}`,
        value$: type$,
        presentation$: type$.description$ || identifierCaption$(type$.name$ || type$.name),
    }))
    typeChoiceRows$.sort((left$, right$) => left$.presentation$.localeCompare(right$.presentation$))
    const typeListOpen$ = !listChoiceMode$ && runtimeProps$.state_drop_list_mode$ === "type"
    const validationOnly$ = runtimeProps$.state_drop_list_mode$ === "validation"
    const validationOpen$ = !!runtimeProps$.state_validation_error$
    const choiceRows$ = validationOnly$ ? [] : typeListOpen$ ? typeChoiceRows$ : valueChoiceRows$
    const dropListAvailable$ = !password$ && !readOnly$ && !disabled$ && (unionEmpty$ || choiceRows$.length > 0 || serverChoice$ || !!itemStore$.auto_complete$ || !!itemStore$.on_start_list_choice$)
    const selectionRequired$ = !password$ && (listChoiceMode$ || unionEmpty$ || !!booleanType$ || registeredChoiceSource$ || valueChoiceRows$.length > 0)
    const committedChoiceValue$ = listChoiceMode$ ? dataPathValue$ : committedValue$
    const committedChoice$ = valueChoiceRows$.find(row$ =>
        choiceValueMatchesField$(row$.value$, committedChoiceValue$, choiceType$ ?? unionType$))
    const referenceText$ = useReferencePresentation$(visible$ && !committedChoice$ && !listChoiceMode$ && isRef$(dataPathValue$) ? dataPathValue$ : undefined)
    const committedText$ = password$ ? String(dataPathValue$ ?? "") : committedChoice$
        ? committedChoice$.presentation$
        : characteristicTypes$ && committedChoiceValue$ == null ? ""
        : listChoiceMode$ ? "<wrong value>"
        : mask$ ? formatStringMask$(mask$, String(item$.data_path$ ?? "")) : referenceText$ ?? String(item$.data_path$ ?? "")
    const displayedText$ = editText$ ?? committedText$
    const filterText$ = editText$ ?? ""
    const normalizedFilter$ = filterText$.toLocaleLowerCase()
    const matchingRows$ = normalizedFilter$ && !serverChoice$
        ? choiceRows$.filter(row$ => row$.presentation$.toLocaleLowerCase().startsWith(normalizedFilter$))
        : choiceRows$
    const noMatches$ = !!normalizedFilter$ && matchingRows$.length === 0
    const notFound$ = !validationOpen$ && (noMatches$ || serverChoice$ && suggestionValues$?.length === 0) &&
        !suggestionLoading$ && !suggestionError$ && !(suggestionCurrent$ && suggestions$.current.more$)
    const visibleRows$ = noMatches$ ? choiceRows$ : matchingRows$
    const referenceOptionsContext$ = useMemo(() => ({}), [filterText$, typeListOpen$, suggestionValues$, choiceSignature$, dropListOpen$])
    const activeIndex$ = runtimeProps$.state_drop_list_active_index$ !== undefined && runtimeProps$.state_drop_list_active_index$ < visibleRows$.length
        ? runtimeProps$.state_drop_list_active_index$
        : undefined
    // After portal refs and the earlier showModal layout effect, not before the rows commit.
    useLayoutEffect(() => { syncActiveScroll$() })
    const buttonCount$ = Number(!password$ && !readOnly$ && !listChoiceMode$ && unionEmpty$)
        + Number(fieldChoiceButton$)
        + Number(!!temporalType$ && !readOnly$ && !inputProcessing$ && !!runtimeProps$.state_showChoiceButton$)
        + Number(!!runtimeProps$.state_showDropListButton$ && (listChoiceMode$ || !unionEmpty$))
        + Number(!!runtimeProps$.state_showSpinButton$)
        + Number(!markdownEditor$ && !!runtimeProps$.state_showClearButton$)
        + Number(!!runtimeProps$.state_showOpenButton$)
    const buttonSignature$ = [
        !password$ && !readOnly$ && !listChoiceMode$ && unionEmpty$,
        fieldChoiceButton$,
        !!temporalType$ && !readOnly$ && !inputProcessing$ && !!runtimeProps$.state_showChoiceButton$,
        !!runtimeProps$.state_showDropListButton$ && (listChoiceMode$ || !unionEmpty$),
        !!runtimeProps$.state_showSpinButton$,
        !markdownEditor$ && !!runtimeProps$.state_showClearButton$,
        !!runtimeProps$.state_showOpenButton$,
    ].map(Boolean).map(Number).join("")
    useLayoutEffect(() => {
        if (!visible$) return
        const control$ = controlRef$.current
        const input$ = runtimeItem$.elementRef$.current
        if (!control$ || !input$) return
        let buttonsCssPixels$ = 0
        for (const child$ of control$.children) {
            if (!child$.contains(input$) && child$ !== labelRef$.current && child$ instanceof HTMLElement && child$.tagName !== "INPUT" && child$.tagName !== "TEXTAREA") {
                buttonsCssPixels$ += child$.getBoundingClientRect().width
            }
        }
        if (buttonMeasurement$?.signature$ === buttonSignature$ && Math.abs(buttonMeasurement$.css_pixels$ - buttonsCssPixels$) < 0.01) return
        setButtonMeasurement$({signature$: buttonSignature$, css_pixels$: buttonsCssPixels$})
    }, [buttonMeasurement$, buttonSignature$, fontContextVersion$, fontStyle$, runtimeItem$, visible$, frameTitle$])
    const buttonsCssPixels$ = buttonCount$ === 0 ? 0
        : buttonMeasurement$?.signature$ === buttonSignature$ ? buttonMeasurement$.css_pixels$ : undefined
    const widthStages$ = widthPolicy$ && buttonsCssPixels$ !== undefined && (!useCustomFontMetrics$ || fontMetrics$) ? resolveFormFieldWidth$(widthPolicy$, {
        effective_form_scale_percent$: effectiveFormScalePercent$(formScale$),
        basis$: useCustomFontMetrics$ ? {
            kind$: "custom_font",
            effective_ten_w_css_pixels$: fontMetrics$!.effective_ten_w_css_pixels$,
            standard_ten_w_css_pixels$: fontMetrics$!.standard_ten_w_css_pixels$,
        } : {kind$: "standard_font"},
        buttons_count$: buttonCount$,
        buttons_css_pixels$: buttonsCssPixels$,
    }) : undefined
    const managed$ = !cell$ && !item$.class_name$
    const widthStyle$ = managed$ && widthStages$ && formFieldAxisStyle$(widthStages$, layout$.axis$)
    const stretchHeight$ = managed$ && (item$.vertical_stretch$ ?? multiLine$)
    const itemLayout$ = managed$ ? resolveFormItemLayout$(item$, layout$, formScale$, "input") : undefined
    const fieldStyle$: CSSProperties = managed$ ? {...fontStyle$, ...itemLayout$, ...widthStyle$, alignSelf: widthStyle$ && widthStyle$.alignSelf || itemLayout$?.alignSelf, height: undefined, maxHeight: undefined} : {}
    // Width describes the editor. A caption beside it occupies its own grid column.
    if (managed$ && widthStages$?.stretch$ && layout$.childWeights$?.has(item$)) {
        fieldStyle$.flexGrow = layout$.childWeights$.get(item$)
        fieldStyle$.flexBasis = 0
    }
    if (widthStyle$ && (leftTitle$ || rightTitle$)) {
        for (const key$ of ["width", "minWidth", "maxWidth", "flexBasis"] as const) {
            const pixels$ = widthStyle$[key$]
            if (typeof pixels$ === "number") fieldStyle$[key$] = `calc(${pixels$}px + var(--form-caption-width, 0px) + .5rem)`
        }
    }
    if (stretchHeight$ && layout$.axis$ === "vertical") {
        fieldStyle$.flexGrow = item$.height$ || 1
        fieldStyle$.flexShrink = 1
    }
    const ratio$ = font$?.size$ ? font$.size$ / 10 : (font$?.scale$ || 100) / 100
    // The Markdown control also contains a formatting bar, which can wrap on a phone.
    const defaultRows$ = markdownEditor$ ? 10 : multiLine$ ? 2 : 1
    const autoRows$ = markdownEditor$ && item$.auto_max_height$ === false && item$.max_height$ ? Math.min(defaultRows$, item$.max_height$) : defaultRows$
    const editorHeight$ = managed$ && item$.height_control_variant$ !== heightMode.use_content_height$
        ? resolveFormHeight$(item$.height$ || autoRows$, formScale$, "input", ratio$) : undefined
    const controlStyle$: CSSProperties | undefined = managed$ ? {
        boxSizing: "border-box", height: stretchHeight$ ? undefined : editorHeight$, minHeight: stretchHeight$ ? editorHeight$ : undefined,
        maxHeight: itemLayout$?.maxHeight, textAlign: itemTextAlign$(item$),
    } : undefined

    function logPendingStandardProcessing$(eventName$: string, event$: {standard_processing$: boolean}) {
        if (!readOnly$ && event$.standard_processing$) console.log(`Standard processing is not implemented for ${eventName$}`, event$)
    }

    function initButtonStates$() {
        const autoChoiceButton$ = customChoiceAvailable$ || !listChoiceMode$ &&
            (temporalPickerAvailable$ || referenceField$ || objectChoiceAvailable$ || collectionChoiceAvailable$)
        runtimeProps$.state_showChoiceButton$ = password$ || readOnly$ || item$.choice_button$ === false
            ? undefined
            : item$.choice_button$ === true || autoChoiceButton$ ? 1 : undefined
        const autoDropListButton$ = !!listChoiceMode$ || !!booleanType$ ||
            !collectionChoiceAvailable$ && !objectChoiceAvailable$ &&
            (referenceValue$ || dataPathAttribute$ instanceof attr_ref || isReferenceUnionField$(dataPathAttribute$) ||
                !!choiceType$ && isSubtype$(choiceType$, sys_enum))
        runtimeProps$.state_showDropListButton$ = password$ || readOnly$ || item$.drop_list_button$ === false
            ? undefined
            : item$.drop_list_button$ === true || autoDropListButton$ ? 1 : undefined
        runtimeProps$.state_showClearButton$ = !readOnly$ && item$.clear_button$ !== false ? 1 : undefined
        const autoSpinButton$ = !listChoiceMode$ && !!numberType$
        runtimeProps$.state_showSpinButton$ = password$ || readOnly$ || item$.spin_button$ === false
            ? undefined
            : item$.spin_button$ === true || autoSpinButton$ ? 1 : undefined
        runtimeProps$.state_showOpenButton$ = password$ || item$.open_button$ === false
            ? undefined
            : !!itemStore$.on_opening$ || openRef$ ? 1 : undefined
    }

    function clearEditText$() {
        delete runtimeProps$.state_edit_text$
        runtimeItem$.form$.track_input_departure_$(runtimeItem$, false)
    }

    function initStates() {
        runtimeProps$.state_drop_list_id$ ??= crypto.randomUUID()
        if (!textEditingAllowed$) {
            if (!runtimeProps$.state_choice_panel$) clearEditText$()
            delete runtimeProps$.state_mask_rejected$
            delete runtimeProps$.state_validation_error$
            if (runtimeProps$.state_drop_list_mode$ === "validation") {
                delete runtimeProps$.state_drop_list_open$
                delete runtimeProps$.state_drop_list_active_index$
                delete runtimeProps$.state_drop_list_mode$
            }
        }
        if (readOnly$ || password$ && runtimeProps$.state_drop_list_mode$ !== "validation") {
            delete runtimeProps$.state_drop_list_open$
            delete runtimeProps$.state_drop_list_active_index$
            delete runtimeProps$.state_drop_list_mode$
            delete runtimeProps$.state_choice_panel$
        }
        runtimeProps$.state_lastVersion$ = version$
    }

    function rerenderItem$() {
        doUpdate__(value$ => value$ + 1)
    }

    function selectInput$(input$: HTMLElement | null) {
        if (!(input$ instanceof HTMLInputElement || input$ instanceof HTMLTextAreaElement)) return
        const valueOnFocus$ = input$.value
        requestAnimationFrame(() => {
            if (document.activeElement === input$ && input$.value === valueOnFocus$) input$.select()
        })
    }

    function focusInput$(selectAll$ = false) {
        const input$ = runtimeProps$.state_choice_panel$ ? searchInputRef$.current
            : runtimeItem$.elementRef$.current
        input$?.focus({preventScroll: true})
        if (selectAll$) selectInput$(input$)
    }

    function closeDropList$() {
        const panel$ = !!runtimeProps$.state_choice_panel$
        delete runtimeProps$.state_drop_list_open$
        delete runtimeProps$.state_drop_list_active_index$
        delete runtimeProps$.state_drop_list_mode$
        delete runtimeProps$.state_validation_error$
        delete runtimeProps$.state_choice_panel$
        pointerGesture$.current = undefined
        activeScrollRef$.current = undefined
        suggestions$.current.composing$ = false
        rerenderItem$()
        if (panel$) runtimeItem$.elementRef$.current?.focus({preventScroll: true})
    }

    function cancelChoice$() {
        if (inputProcessing$) return
        clearEditText$()
        delete runtimeProps$.state_mask_rejected$
        closeDropList$()
    }

    const caption$ = item$.title$ || dataPathAttribute$?.description$ || identifierCaption$(dataPathAttribute$?.name$)
    const warning$ = editWarning$(item$)
    const approved$ = useRef(false)
    const pendingEdit$ = useRef<symbol | undefined>(undefined)
    const beforeSelection$ = useRef<[number, number] | undefined>(undefined)

    useLayoutEffect(() => {
        approved$.current = false
        beforeSelection$.current = undefined
        return () => { pendingEdit$.current = undefined }
    }, [runtimeItem$, dataPathAttribute$, warning$, disabled$, readOnly$, visible$, cell$])

    // React restores the controlled value while the dialog is open. Keep both
    // selections so replacement, paste and deletion resume at the right caret.
    useLayoutEffect(() => {
        const control$ = controlRef$.current
        if (!warning$ || !control$) return
        function remember$(event$: Event) {
            const input$ = nativeInputElement$()
            if (input$ && input$ === event$.target && !pendingEdit$.current && !approved$.current)
                beforeSelection$.current = [input$.selectionStart ?? 0, input$.selectionEnd ?? 0]
        }
        control$.addEventListener("beforeinput", remember$, true)
        return () => control$.removeEventListener("beforeinput", remember$, true)
    }, [warning$, visible$, markdown$])

    async function confirmEdit$() {
        if (!warning$ || approved$.current) return true
        if (disabled$ || readOnly$ || inputProcessing$ || pendingEdit$.current) return false
        const request$ = pendingEdit$.current = Symbol()
        const input$ = nativeInputElement$()
        const selection$ = beforeSelection$.current
        beforeSelection$.current = undefined
        try {
            const yes$ = await runtimeItem$.form$.confirm_edit_$(warning$, caption$ || "Confirm edit")
            if (pendingEdit$.current !== request$ || !fieldCurrent$() || !Object.is(item$.data_path$, dataPathValue$) ||
                runtimeItem$.form$.item_read_only_$(runtimeItem$) || item$.read_only$ === true ||
                runtimeProps$.state_choice_processing$ || runtimeProps$.state_text_edit_end_processing$ ||
                input$ !== nativeInputElement$()) return false
            focusInput$()
            if (!yes$ && selection$ && input$) input$.setSelectionRange(...selection$)
            approved$.current = yes$
            return yes$
        } finally {
            if (pendingEdit$.current === request$) pendingEdit$.current = undefined
        }
    }

    // Keep ordinary edits synchronous and resume only the first attempted action.
    function beginEdit$(resume$: () => void) {
        if (!warning$ || approved$.current) return true
        void confirmEdit$().then(yes$ => { if (yes$) resume$() })
            .catch(error$ => console.error("Edit confirmation failed", error$))
        return false
    }

    function clearValue$() {
        if (clearDisabled$ || !runtimeProps$.state_showClearButton$ || !beginEdit$(clearValue$)) return
        const event$ = {item$, standard_processing$: true}
        itemStore$.on_clearing$?.(event$)
        if (!event$.standard_processing$) return
        const previous$ = item$.data_path$
        runtimeItem$.form$.clear_fill_check_messages_for_item_$(runtimeItem$)
        item$.data_path$ = characteristicValue$ || (unionType$ && !restrictedType$) ? null : restrictedType$ ? emptyUnionValue$(restrictedType$) : dataPathAttribute$ instanceof attr_ref
            ? dataPathAttribute$.value_type$.empty_value_$ : undefined
        clearEditText$()
        delete runtimeProps$.state_mask_rejected$
        closeDropList$()
        notifyChange$(!Object.is(previous$, item$.data_path$))
        focusInput$(true)
    }

    function initialActiveIndex$(text$: string) {
        if (!text$) {
            if (!committedChoice$) return undefined
            const committedIndex$ = choiceRows$.indexOf(committedChoice$)
            return committedIndex$ < 0 ? undefined : committedIndex$
        }
        if (serverChoice$) return suggestionCurrent$ && suggestionValues$?.length && text$ === suggestionText$ ? 0 : undefined
        const normalized$ = text$.toLocaleLowerCase()
        return choiceRows$.some(row$ => row$.presentation$.toLocaleLowerCase().startsWith(normalized$)) ? 0 : undefined
    }

    function openDropList$(filterTextToUse$ = filterText$, selectAll$ = false) {
        if (inputProcessing$ || !dropListAvailable$ || !beginEdit$(() => openDropList$(filterTextToUse$, selectAll$))) return
        const event$ = {item$, standard_processing$: true}
        itemStore$.on_start_list_choice$?.(event$)
        if (readOnly$ || !event$.standard_processing$) {
            focusInput$(selectAll$)
            return
        }
        runtimeProps$.state_drop_list_mode$ = "value"
        runtimeProps$.state_drop_list_open$ = 1
        if (mobileChoiceAvailable$) runtimeProps$.state_choice_panel$ = 1
        runtimeProps$.state_drop_list_active_index$ = initialActiveIndex$(filterTextToUse$)
        if (runtimeProps$.state_choice_panel$) flushSync(() => rerenderItem$())
        else rerenderItem$()
        focusInput$(selectAll$)
    }

    function openTypeList$(filterTextToUse$ = filterText$, selectAll$ = false) {
        if (password$ || readOnly$ || inputProcessing$) {
            focusInput$(selectAll$)
            return
        }
        if (!beginEdit$(() => openTypeList$(filterTextToUse$, selectAll$))) return
        runtimeProps$.state_drop_list_mode$ = "type"
        runtimeProps$.state_drop_list_open$ = 1
        if (mobileChoiceAvailable$) runtimeProps$.state_choice_panel$ = 1
        const normalized$ = filterTextToUse$.toLocaleLowerCase()
        runtimeProps$.state_drop_list_active_index$ = !normalized$ || typeChoiceRows$.some(row$ => row$.presentation$.toLocaleLowerCase().startsWith(normalized$)) ? 0 : undefined
        if (runtimeProps$.state_choice_panel$) flushSync(() => rerenderItem$())
        else rerenderItem$()
        focusInput$(selectAll$)
    }

    function emptyUnionValue$(type$: Md_root): unknown {
        if (isSubtype$(type$, md_persistent)) return type$.empty_value_$
        return type$.adjust_value$()
    }

    function typeChoiceSymbol$(type$: Md_root) {
        if (isSubtype$(type$, md_boolean)) return "✓"
        if (isSubtype$(type$, md_number)) return "#"
        if (isSubtype$(type$, md_string)) return "Aa"
        if (isSubtype$(type$, md_temporal)) return "◷"
        if (isSubtype$(type$, md_enum)) return "≡"
        if (isSubtype$(type$, md_persistent)) return "▣"
        return "◇"
    }

    async function commitChoice$(index$: number, focusAfter$ = true) {
        if (readOnly$ || inputProcessing$) return
        if (!choiceSnapshotCurrent$()) { rerenderItem$(); return }
        const row$ = visibleRows$[index$]
        if (!row$) return
        return commitSelectedValue$(typeListOpen$ ? emptyUnionValue$(row$.value$ as Md_root) : row$.value$, focusAfter$)
    }

    async function commitSelectedValue$(value$: unknown, focusAfter$ = true, current$: () => boolean = () => true, byAdding$ = false) {
        if (!current$() || readOnly$ || runtimeProps$.state_choice_processing$ || runtimeProps$.state_text_edit_end_processing$) return false
        const previousValue$ = item$.data_path$
        let committed$ = false
        runtimeProps$.state_choice_processing$ = 1
        rerenderItem$()
        const event$ = {
            item$,
            selected_value$: value$,
            additional_data$: undefined,
            choice_by_adding$: byAdding$,
            standard_processing$: true,
        }
        try {
            await itemStore$.on_choice_processing$?.(event$)
            if (!event$.standard_processing$ || !current$()) return false
            if (!choiceSnapshotCurrent$() || !Object.is(previousValue$, item$.data_path$)) return false
            item$.data_path$ = event$.selected_value$
            committed$ = true
            clearEditText$()
            closeDropList$()
            delete runtimeProps$.state_validation_error$
            notifyChange$(!Object.is(previousValue$, item$.data_path$), true)
        } catch (error$) {
            runtimeProps$.state_validation_error$ = errorMessage$(error$)
        } finally {
            delete runtimeProps$.state_choice_processing$
            if (mobileChoiceAvailable$) flushSync(() => rerenderItem$())
            else rerenderItem$()
            if (focusAfter$ && committed$) focusInput$(true)
        }
        return committed$
    }

    function scrollActiveIntoView$() {
        const list$ = popupRef$.current
        const index$ = runtimeProps$.state_drop_list_active_index$
        const active$ = index$ === undefined ? undefined : optionRefs$.current.get(index$)
        if (!list$ || !active$) return
        const listRect$ = list$.getBoundingClientRect()
        const activeRect$ = active$.getBoundingClientRect()
        const nextRect$ = index$ === undefined ? undefined : optionRefs$.current.get(index$ + 1)?.getBoundingClientRect()
        const preview$ = nextRect$ ? Math.min((nextRect$.bottom - nextRect$.top) / 2,
            Math.max(0, listRect$.bottom - listRect$.top - (activeRect$.bottom - activeRect$.top))) : 0
        if (activeRect$.top < listRect$.top) list$.scrollTop -= listRect$.top - activeRect$.top
        else if (activeRect$.bottom + preview$ > listRect$.bottom) list$.scrollTop += activeRect$.bottom + preview$ - listRect$.bottom
    }

    function syncActiveScroll$() {
        const list$ = popupRef$.current
        const row$ = activeIndex$ === undefined ? undefined : optionRefs$.current.get(activeIndex$)
        if (!dropListOpen$ || !list$ || !row$ || activeIndex$ === undefined) {
            activeScrollRef$.current = undefined
            return
        }
        const height$ = list$.getBoundingClientRect().height
        if (height$ <= 0) return // Hidden/unlaid-out dialog: retain the need for a later layout.
        const value$ = visibleRows$[activeIndex$]?.value$
        const previous$ = activeScrollRef$.current
        const changed$ = !previous$ || previous$.list$ !== list$ || previous$.row$ !== row$ ||
            previous$.index$ !== activeIndex$ || !Object.is(previous$.value$, value$)
        if (changed$ || !previous$?.manual$ && previous$?.height$ !== height$) scrollActiveIntoView$()
        activeScrollRef$.current = {list$, row$, value$, index$: activeIndex$, height$, manual$: changed$ ? false : previous$?.manual$}
    }

    function moveActive$(shift$: number) {
        if (!visibleRows$.length) return
        const next$ = Math.max(0, Math.min(visibleRows$.length - 1, (activeIndex$ ?? (shift$ > 0 ? -1 : visibleRows$.length)) + shift$))
        runtimeProps$.state_drop_list_active_index$ = next$
        rerenderItem$()
    }

    function editTextChange$(text$: string) {
        if ((!textEditingAllowed$ && !runtimeProps$.state_choice_panel$) || inputProcessing$) return
        if (warning$ && !approved$.current) {
            const input$ = nativeInputElement$()
            const caret$ = input$?.selectionStart
            beginEdit$(() => {
                flushSync(() => editTextChange$(text$))
                if (input$ && caret$ != null && !numberType$ && !mask$) input$.setSelectionRange(caret$, caret$)
            })
            return
        }
        runtimeItem$.form$.clear_fill_check_messages_for_item_$(runtimeItem$)
        delete runtimeProps$.state_mask_rejected$
        if (runtimeProps$.state_validation_error$) {
            delete runtimeProps$.state_validation_error$
            if (runtimeProps$.state_drop_list_mode$ === "validation") {
                delete runtimeProps$.state_drop_list_open$
                delete runtimeProps$.state_drop_list_mode$
            }
        }
        const event$ = {item$, text$, standard_processing$: true};
        itemStore$.on_edit_text_change$?.(event$)
        if (!mask$ && stringMaxLength$ && event$.text$.length > stringMaxLength$) {
            event$.text$ = stringType$!.length$ < 0 ? event$.text$.slice(-stringMaxLength$) : event$.text$.slice(0, stringMaxLength$)
        }
        logPendingStandardProcessing$("on_edit_text_change$", event$)
        runtimeProps$.state_edit_text$ = event$.text$
        if (runtimeProps$.state_drop_list_open$) {
            runtimeProps$.state_drop_list_active_index$ = initialActiveIndex$(event$.text$)
            rerenderItem$()
        } else if (!listChoiceMode$ && unionEmpty$ && typeChoiceRows$.length) openTypeList$(event$.text$)
        else if (serverChoice$ || choiceRows$.length) openDropList$(event$.text$)
        else rerenderItem$()
    }

    function offerIncompleteChoice$(onEnter$: boolean) {
        if (!choiceInput$ || readOnly$ || disabled$ || inputProcessing$ || referenceDialogPending$.current ||
            runtimeProps$.state_drop_list_open$ || runtimeProps$.state_edit_text$ !== undefined || choiceValueIsFilled$(item$.data_path$, choiceType$) ||
            !(item$.auto_choice_incomplete$ ?? preliminaryIncomplete$) ||
            (item$.incomplete_choice_mode$ === ui_enum_incomplete_choice_mode.on_enter_pressed$) !== onEnter$) return false
        if (unionEmpty$) openTypeList$()
        else openDropList$()
        return true
    }
    function inputFocus$(event$: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) {
        if (cell$?.initial_text$ === undefined && !warning$) offerIncompleteChoice$(false)
        if (!cell$ && !pendingEdit$.current) selectInput$(event$.currentTarget)
    }

    function rejectMaskedEdit$() {
        runtimeProps$.state_mask_rejected$ = 1
        runtimeProps$.state_edit_text$ = displayedText$
        openValidationMessage$(`Input must match ${mask$}; invalid positions and excess characters are not accepted.`)
    }

    function openValidationMessage$(message$ = "The text is not valid.") {
        runtimeProps$.state_validation_error$ = message$
        runtimeProps$.state_drop_list_mode$ = "validation"
        runtimeProps$.state_drop_list_open$ = 1
        delete runtimeProps$.state_drop_list_active_index$
        rerenderItem$()
        focusInput$()
    }

    function finishDraftCommit$(
        event$: {
            readonly item$: sys_ui_f_field_input
            text$: string
            choice_data$: Sys_ui_choice_data
            data_get_parameters$: Sys_ui_choice_data_get_parameters
            validation_error$: string | undefined
            standard_processing$: boolean
        },
        current$: () => boolean,
    ) {
        if (!current$()) return false
        if (!event$.standard_processing$ || event$.validation_error$) {
            openValidationMessage$(event$.validation_error$)
            return false
        }
        const nextText$ = mask$ ? parseStringMask$(mask$, event$.text$) : event$.text$
        if (nextText$ === undefined) {
            openValidationMessage$(`Enter a complete value matching ${mask$}.`)
            return false
        }
        if (selectionRequired$) return false
        const regexp$ = item$.regexp$ ?? stringType$?.regexp$
        if (regexp$ && !new RegExp(regexp$).test(nextText$)) {
            openValidationMessage$()
            return false
        }
        const previousValue$ = item$.data_path$
        let nextValue$: unknown
        try {
            nextValue$ = characteristicValue$ && !nextText$.trim() && (numberType$ || temporalType$) ? null
                : temporalType$ ? temporalInputValue$(nextText$, temporalType$, dataPathValue$ as Date)
                : numberType$ ? numberType$.adjust_value$(nextText$)
                    : stringType$ ? stringType$.adjust_value$(nextText$)
                        : selectedUnionType$ ? selectedUnionType$.adjust_value$(nextText$)
                            : nextText$
            item$.data_path$ = nextValue$
        } catch (error$) {
            openValidationMessage$(errorMessage$(error$))
            return false
        }
        delete runtimeProps$.state_edit_text$
        delete runtimeProps$.state_drop_list_open$
        delete runtimeProps$.state_drop_list_active_index$
        delete runtimeProps$.state_drop_list_mode$
        delete runtimeProps$.state_validation_error$
        delete runtimeProps$.state_mask_rejected$
        notifyChange$(!Object.is(previousValue$, nextValue$))
        rerenderItem$()
        runtimeItem$.form$.track_input_departure_$(runtimeItem$, false)
        return true
    }

    function commitDraft$(occurrenceCurrent$: () => boolean = () => true): boolean | Promise<boolean> {
        if (suggestions$.current.composing$ && (mask$ || runtimeItem$.elementRef$.current?.isContentEditable)) {
            openValidationMessage$("Finish text composition before saving.")
            return false
        }
        const input$ = runtimeItem$.elementRef$.current
        const nextText$ = runtimeProps$.state_edit_text$
        const current$ = () => scalarMounted$.current && !runtimeItem$.form$.lifetime_signal_$.aborted &&
            runtimeItem$.elementRef$.current === input$ && !!input$?.isConnected &&
            runtimeProps$.state_edit_text$ === nextText$ && occurrenceCurrent$()
        if (!current$()) return false
        const pending$ = (runtimeItem$ as RuntimeItem<any> & {
            text_edit_end_promise_$?: Promise<boolean>
        }).text_edit_end_promise_$
        if (pending$) return pending$
        if (!textEditingAllowed$) {
            clearEditText$()
            return true
        }
        if (nextText$ === undefined) return true
        const event$ = {
            item$,
            text$: nextText$,
            choice_data$: undefined as Sys_ui_choice_data,
            data_get_parameters$: undefined as Sys_ui_choice_data_get_parameters,
            validation_error$: undefined as string | undefined,
            standard_processing$: true,
        }
        const handlerResult$ = itemStore$.on_text_edit_end$?.(event$)
        if (!handlerResult$ || typeof handlerResult$.then !== "function") {
            return finishDraftCommit$(event$, current$)
        }
        runtimeProps$.state_text_edit_end_processing$ = 1
        rerenderItem$()
        const itemWithPending$ = runtimeItem$ as RuntimeItem<any> & {
            text_edit_end_promise_$?: Promise<boolean>
        }
        const result$ = Promise.resolve(handlerResult$)
            .then(() => finishDraftCommit$(event$, current$))
            .finally(() => {
                if (itemWithPending$.text_edit_end_promise_$ === result$) {
                    delete runtimeProps$.state_text_edit_end_processing$
                    delete itemWithPending$.text_edit_end_promise_$
                    if (scalarMounted$.current) rerenderItem$()
                }
            })
        itemWithPending$.text_edit_end_promise_$ = result$
        return result$
    }

    function nativeInputElement$() {
        const element$ = runtimeItem$.elementRef$.current
        return element$ instanceof HTMLInputElement || element$ instanceof HTMLTextAreaElement ? element$ : null
    }

    scalarCallbacks$.current = {
        element_$: () => {
            const element$ = runtimeItem$.elementRef$.current
            return markdown$ && element$ instanceof HTMLDivElement ? element$ : nativeInputElement$()
        },
        allowed_$: pendingCommit$ => scalarMounted$.current && !!(stringType$ || numberType$ || temporalType$) && !listChoiceMode$ &&
            !choiceInput$ && item$.visible$ !== false && item$.enabled$ !== false && item$.text_edit$ !== false &&
            item$.read_only$ !== true && !(item$.read_only$ == null && dataPathAttribute$?.frozen$ === true) &&
            !runtimeItem$.form$.item_read_only_$(runtimeItem$) && !runtimeProps$.state_choice_processing$ &&
            (pendingCommit$ || !runtimeProps$.state_text_edit_end_processing$) && !runtimeItem$.form$.lifetime_signal_$.aborted &&
            !runtimeItem$.form$.layout_states_$.blocked$ &&
            !(runtimeItem$.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$,
        async enter_$(current$) {
            const entered$ = await runUiIntent$(runtimeItem$.form$, current$, () => {
                runtimeItem$.form$.set_active_item_$(runtimeItem$)
                return true
            }, undefined, scalarCallbacks$.current!.element_$() ?? undefined)
            return entered$ && current$() && await confirmEdit$()
        },
        edit_$(text$) {
            let edited$ = false
            flushSync(() => {
                if (numberType$) edited$ = numericInteraction$.current?.replace_$(text$) === true
                else {
                    const digits$ = mask$ ? parseStringMask$(mask$, text$, false) : undefined
                    if (mask$ && digits$ === undefined) rejectMaskedEdit$()
                    else { editTextChange$(digits$ === undefined ? text$ : formatStringMask$(mask$, digits$)); edited$ = true }
                }
            })
            return edited$
        },
        commit_$: current$ => commitDraft$(current$),
    }
    useLayoutEffect(() => {
        scalarMounted$.current = true
        const element$ = scalarCallbacks$.current!.element_$()
        const target$ = scalarRegistration$.current?.controller$.get_target_$()
        if (target$?.element$ === element$ && !!(stringType$ || numberType$ || temporalType$) && !choiceInput$ && !listChoiceMode$) return
        scalarRegistration$.current?.dispose_$()
        scalarRegistration$.current = undefined
        delete item$.interaction_$
        if (!element$ || !(stringType$ || numberType$ || temporalType$) || choiceInput$ || listChoiceMode$) return
        scalarRegistration$.current = createScalarInputInteraction$({
            element_$: () => scalarCallbacks$.current!.element_$(),
            allowed_$: pendingCommit$ => scalarCallbacks$.current!.allowed_$(pendingCommit$),
            enter_$: current$ => scalarCallbacks$.current!.enter_$(current$),
            edit_$: text$ => scalarCallbacks$.current!.edit_$(text$),
            commit_$: current$ => scalarCallbacks$.current!.commit_$(current$),
        })
        item$.interaction_$ = scalarRegistration$.current.controller$
    })
    useLayoutEffect(() => () => {
        scalarMounted$.current = false
        clearEditText$()
        scalarRegistration$.current?.dispose_$()
        if (item$.interaction_$ === scalarRegistration$.current?.controller$) delete item$.interaction_$
    }, [item$])

    referenceCallbacks$.current = {
        element_$: nativeInputElement$,
        context_$: () => referenceContext$,
        options_context_$: () => referenceOptionsContext$,
        allowed_$: pending$ => scalarMounted$.current && referenceChoiceAvailable$ && visible$ && !readOnly$ &&
            item$.visible$ !== false && item$.enabled$ !== false && item$.read_only$ !== true &&
            !runtimeItem$.form$.item_read_only_$(runtimeItem$) && !choiceLifetime$.aborted && !runtimeItem$.form$.layout_states_$.blocked$ &&
            !(runtimeItem$.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$ &&
            (pending$ || !runtimeProps$.state_choice_processing$ && !runtimeProps$.state_text_edit_end_processing$) && choiceSnapshotCurrent$(),
        enter_$: current$ => scalarCallbacks$.current!.enter_$(current$),
        open_$: () => {
            flushSync(() => openDropList$(""))
            return !!runtimeProps$.state_drop_list_open$
        },
        search_$: text$ => {
            if (!textEditingAllowed$ && !runtimeProps$.state_choice_panel$) return false
            flushSync(() => editTextChange$(text$))
            return runtimeProps$.state_edit_text$ === text$ && !!runtimeProps$.state_drop_list_open$
        },
        options_$: () => !dropListOpen$ || typeListOpen$ || suggestionLoading$ || suggestionError$ ? [] :
            visibleRows$.flatMap((row$, index$) => {
                const element$ = optionRefs$.current.get(index$)
                return element$ && isRef$(row$.value$) ? [{element$, value$: row$.value$}] : []
            }),
        choose_$: (value$, element$, current$) => {
            const index$ = visibleRows$.findIndex((row$, index$) => row$.value$ === value$ && optionRefs$.current.get(index$) === element$)
            return index$ < 0 ? Promise.resolve(false) : commitSelectedValue$(value$, true, current$)
        },
        cancel_$: () => { flushSync(() => cancelChoice$()); return !runtimeProps$.state_drop_list_open$ },
    }
    useLayoutEffect(() => {
        const element$ = referenceCallbacks$.current!.element_$()
        if (referenceRegistration$.current?.controller$.get_target_$()?.element$ === element$ && referenceChoiceAvailable$) return
        referenceRegistration$.current?.dispose_$()
        referenceRegistration$.current = undefined
        delete item$.reference_interaction_$
        if (!element$ || !referenceChoiceAvailable$) return
        referenceRegistration$.current = createReferenceInputInteraction$({
            element_$: () => referenceCallbacks$.current!.element_$(),
            context_$: () => referenceCallbacks$.current!.context_$(),
            options_context_$: () => referenceCallbacks$.current!.options_context_$(),
            allowed_$: pending$ => referenceCallbacks$.current!.allowed_$(pending$),
            enter_$: current$ => referenceCallbacks$.current!.enter_$(current$),
            open_$: () => referenceCallbacks$.current!.open_$(),
            search_$: text$ => referenceCallbacks$.current!.search_$(text$),
            options_$: () => referenceCallbacks$.current!.options_$(),
            choose_$: (value$, element$, current$) => referenceCallbacks$.current!.choose_$(value$, element$, current$),
            cancel_$: () => referenceCallbacks$.current!.cancel_$(),
        })
        item$.reference_interaction_$ = referenceRegistration$.current.controller$
        return () => {
            referenceRegistration$.current?.dispose_$()
            delete item$.reference_interaction_$
            referenceRegistration$.current = undefined
        }
    }, [item$, referenceContext$, referenceChoiceAvailable$, visible$])

    const auxiliaryAllowed$ = (pending$ = false) => scalarMounted$.current && !readOnly$ && !disabled$ && visible$ &&
            !runtimeItem$.form$.lifetime_signal_$.aborted && !runtimeItem$.form$.layout_states_$.blocked$ &&
            !(runtimeItem$.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$ &&
            (pending$ || !runtimeProps$.state_choice_processing$ && !runtimeProps$.state_text_edit_end_processing$)
    auxiliaryCallbacks$.current = {
        allowed_$: pending$ => auxiliaryAllowed$(pending$) && choiceSnapshotCurrent$(),
        // Clear addresses the live bound field; it consumes no cached choice result.
        clear_allowed_$: () => auxiliaryAllowed$(),
        clear_element_$: () => clearButtonRef$.current,
        choice_element_$: () => choiceButtonRef$.current,
        type_element_$: () => typeButtonRef$.current,
        clear_$: () => { flushSync(() => clearValue$()) },
        start_choice_$: () => { startChoice$() },
        open_types_$: () => { flushSync(() => openTypeList$("", true)) },
        options_context_$: () => referenceOptionsContext$,
        options_$: () => !typeListOpen$ || !dropListOpen$ ? [] : visibleRows$.flatMap((row$, index$) => {
            const element$ = optionRefs$.current.get(index$)
            return element$ ? [{element$, type$: row$.value$ as Md_root}] : []
        }),
        choose_$: (type$, element$, current$) => {
            const index$ = visibleRows$.findIndex((row$, index$) => row$.value$ === type$ && optionRefs$.current.get(index$) === element$)
            return index$ < 0 ? Promise.resolve(false) : commitSelectedValue$(emptyUnionValue$(type$), true, current$)
        },
    }
    useLayoutEffect(() => {
        auxiliaryRegistration$.current = createFieldAuxiliaryInteraction$({
            allowed_$: pending$ => auxiliaryCallbacks$.current!.allowed_$(pending$),
            clear_allowed_$: () => auxiliaryCallbacks$.current!.clear_allowed_$(),
            clear_element_$: () => auxiliaryCallbacks$.current!.clear_element_$(),
            choice_element_$: () => auxiliaryCallbacks$.current!.choice_element_$(),
            type_element_$: () => auxiliaryCallbacks$.current!.type_element_$(),
            clear_$: () => auxiliaryCallbacks$.current!.clear_$(),
            start_choice_$: () => auxiliaryCallbacks$.current!.start_choice_$(),
            open_types_$: () => auxiliaryCallbacks$.current!.open_types_$(),
            options_context_$: () => auxiliaryCallbacks$.current!.options_context_$(),
            options_$: () => auxiliaryCallbacks$.current!.options_$(),
            choose_$: (type$, element$, current$) => auxiliaryCallbacks$.current!.choose_$(type$, element$, current$),
        })
        item$.auxiliary_interaction_$ = auxiliaryRegistration$.current.controller$
        return () => {
            auxiliaryRegistration$.current?.dispose_$()
            delete item$.auxiliary_interaction_$
            auxiliaryRegistration$.current = undefined
        }
    }, [item$])

    function showChoiceValidation$() {
        if (!scalarMounted$.current || runtimeItem$.form$.lifetime_signal_$.aborted || runtimeProps$.state_confirming_discard$ ||
            cell$ && !cell$.current_$(runtimeItem$)) return
        const filter$ = runtimeProps$.state_edit_text$ ?? ""
        runtimeProps$.state_validation_error$ = filter$ ? `"${filter$}" is not found.` : ("Select "+ "from the list")
        if (!listChoiceMode$ && unionEmpty$) openTypeList$(filter$)
        else openDropList$(filter$)
    }

    runtimeItem$.contains_element_$ = element$ => {
        if (cell$?.contains_$(element$) || runtimeItem$.coverRef$.current?.contains(element$)) return true
        return !!popupRef$.current?.contains(element$) || !!choiceFooterRef$.current?.contains(element$) || !!choiceDialogRef$.current?.contains(element$)
    }
    runtimeItem$.choice_draft_$ = () => {
        const text$ = runtimeProps$.state_edit_text$
        const input$ = runtimeItem$.elementRef$.current
        if (!text$ || !selectionRequired$ || !(referenceField$ || listChoiceMode$ || enumChoice$) || !input$ ||
            !visible$ || disabled$ || readOnly$ || runtimeProps$.state_choice_panel$ || itemStore$.on_text_edit_end$ ||
            runtimeProps$.state_drop_list_mode$ === "validation" || referenceDialogPending$.current) return
        const current_$ = () => scalarMounted$.current && input$.isConnected && runtimeItem$.elementRef$.current === input$ &&
            (!cell$ || cell$.current_$(runtimeItem$)) && runtimeProps$.state_edit_text$ === text$ && Object.is(item$.data_path$, dataPathValue$) &&
            !pendingEdit$.current && !suggestions$.current.composing$ &&
            !runtimeProps$.state_choice_processing$ && !runtimeProps$.state_text_edit_end_processing$
        if (!current_$()) return
        return {
            caption$: caption$ || "this field", current_$,
            suspend_$: () => {
                runtimeProps$.state_confirming_discard$ = 1
                if (runtimeProps$.state_drop_list_open$) closeDropList$()
            },
            resume_$: () => {
                delete runtimeProps$.state_confirming_discard$
                if (current_$() && !runtimeItem$.form$.layout_states_$.blocked$) focusInput$()
            },
        }
    }
    runtimeItem$.try_deactivate_$ = () => {
        if (!scalarMounted$.current) return true
        if (runtimeProps$.state_choice_processing$) return false
        const pending$ = (runtimeItem$ as RuntimeItem<any> & {
            text_edit_end_promise_$?: Promise<boolean>
        }).text_edit_end_promise_$
        if (pending$) return pending$
        if (runtimeProps$.state_drop_list_open$ && runtimeProps$.state_drop_list_mode$ !== "validation") {
            closeDropList$()
            focusInput$()
            return false
        }
        if (runtimeProps$.state_edit_text$ === undefined) return true
        const committed$ = commitDraft$()
        if (committed$ instanceof Promise) return committed$.then(result$ => {
            if (!result$ && scalarMounted$.current && runtimeProps$.state_edit_text$ !== undefined &&
                !runtimeProps$.state_validation_error$) showChoiceValidation$()
            return result$
        })
        if (committed$) return true
        if (!runtimeProps$.state_validation_error$) showChoiceValidation$()
        return false
    }

    if (cell$) {
        cell$.focus_$ = () => focusInput$()
        cell$.discard_draft_$ = () => {
            if (runtimeProps$.state_edit_text$ === undefined && !runtimeProps$.state_drop_list_open$) return false
            cancelChoice$()
            return true
        }
        cell$.flush_$ = () => {
            if (runtimeProps$.state_choice_processing$) return false
            if (runtimeProps$.state_drop_list_mode$ === "value" && activeIndex$ !== undefined)
                return commitChoice$(activeIndex$, false).then(result$ => result$ === true)
            const accepted$ = commitDraft$()
            if (accepted$ === false && !runtimeProps$.state_validation_error$) showChoiceValidation$()
            return accepted$
        }
        runtimeItem$.try_deactivate_$ = cell$.leave_$
    }
    useLayoutEffect(() => {
        if (!cell$) return
        const el$ = runtimeItem$.elementRef$.current
        el$?.focus({preventScroll: true})
        const initial$ = cell$.initial_text$
        if (initial$ === undefined) return selectInput$(el$)
        const replace$ = () => {
            if (numberType$) numericInteraction$.current?.replace_$(initial$)
            else editTextChange$(initial$)
        }
        if (beginEdit$(replace$)) replace$()
    }, [cell$])
    if (!visible$) return null

    function inputBlur$(event$: FocusEvent<HTMLElement>) {
        if (pendingEdit$.current || runtimeProps$.state_confirming_discard$) return
        if (cell$) {
            // A modal child takes focus while the owning row is still being edited.
            if (runtimeItem$.form$.layout_states_$.blocked$) return
            if (runtimeProps$.state_edit_text$ !== undefined) runtimeItem$.form$.track_input_departure_$(runtimeItem$, true)
            const table$ = runtimeItem$.parent$ as {elementRef$?: {current: HTMLElement | null}}
            const next$ = event$.relatedTarget
            if (next$ instanceof HTMLElement && !runtimeItem$.contains_element_$?.(next$) && !table$?.elementRef$?.current?.contains(next$))
                void cell$.leave_$()
            return
        }
        if (runtimeProps$.state_choice_panel$) return
        const input$ = event$.currentTarget
        // A form command can run after focus moves and before the deferred blur callback.
        if (runtimeProps$.state_edit_text$ !== undefined) runtimeItem$.form$.track_input_departure_$(runtimeItem$, true)
        setTimeout(() => {
            if (!scalarMounted$.current || runtimeItem$.form$.lifetime_signal_$.aborted) return
            if (runtimeProps$.state_confirming_discard$ || runtimeProps$.state_choice_panel$ || pointerGesture$.current || choiceFooterRef$.current?.contains(document.activeElement)) return
            if (document.activeElement === input$ || input$.tagName === "DIV" && input$.contains(document.activeElement)) return
            if (runtimeProps$.state_edit_text$ !== undefined) {
                const committed$ = commitDraft$()
                if (committed$ instanceof Promise) {
                    void committed$.then(result$ => {
                        if (!result$ && scalarMounted$.current && runtimeProps$.state_edit_text$ !== undefined &&
                            !runtimeProps$.state_validation_error$) showChoiceValidation$()
                    })
                    return
                }
                if (!committed$) {
                    if (!runtimeProps$.state_validation_error$) showChoiceValidation$()
                    return
                }
            }
            if (runtimeProps$.state_drop_list_open$) closeDropList$()
        })
    }

    function continueStartChoice$() {
        if (!referenceField$ && runtimeProps$.state_drop_list_open$) closeDropList$()
        runtimeItem$.form$.set_active_item_$(runtimeItem$)
        focusInput$(true)
        const event$ = {item$, choice_data$: undefined, choice_by_adding$: undefined, standard_processing$: true}
        itemStore$.on_start_choice$?.(event$)
        if (!readOnly$ && event$.standard_processing$ && objectChoiceAvailable$ &&
            dataPathValue$ instanceof md_object) {
            const copy$ = dataPathValue$.copy_object_$()
            let editorModified$ = false
            const objectPropertiesForm$ = runtimeItem$.form$.layout_states_$?.manager$?.form_class_$?.standard_forms_$?.sys_ui_memory_object_properties
            if (!objectPropertiesForm$) throw new Error("Memory object properties form is unavailable")
            void objectPropertiesForm$.open_$({
                main$: copy$,
                embedded_object_$: true,
                owner$: runtimeItem$.form$,
                choice_context_$: runtimeItem$.form$.choice_editor_context_$(runtimeItem$, copy$, () => item$.data_path$ === dataPathValue$),
                title$: dataPathValue$.metadata_$.description$ || dataPathValue$.metadata_$.name,
                window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                view_mode$: ui_enum_form_view_mode.floating$,
                before_accept$: (_value$: md_object, editorForm$?: {readonly modified$: boolean}) => {
                    if (item$.data_path$ !== dataPathValue$) throw new Error("The edited embedded occurrence has been replaced")
                    editorModified$ = editorForm$?.modified$ === true
                    return true
                },
            }).then((result$: unknown) => {
                if (!(result$ instanceof md_object)) return
                item$.data_path$ = result$
                notifyChange$(editorModified$)
            })
        } else if (!readOnly$ && event$.standard_processing$ && collectionAttributeForm$ &&
            dataPathValue$ !== null && typeof dataPathValue$ === "object") {
            const collection$ = dataPathValue$ as Tree<any>
            const Collection$ = collection$.constructor as new (
                json$?: Iterable<unknown>,
                materializeRow$?: (json$?: unknown) => object,
            ) => Tree<any>
            const typeListChoice$ = dataPathAttribute$ instanceof attr_type_list
            const availableTypes$ = typeListChoice$
                ? [...item$.available_types$].map(row$ => row$.value$)
                : []
            const allowedType$ = (type$: unknown) => typeof type$ === "function" &&
                (isSubtype$(type$, md_root)) &&
                (!availableTypes$.length || availableTypes$.some(available$ =>
                    isSubtype$(type$, available$)))
            const selectedTypes$ = typeListChoice$
                ? new Set([...collection$].map(row$ => row$.value$))
                : undefined
            const source$ = typeListChoice$
                ? [...item$.choice_list$]
                    .map(row$ => row$.value$)
                    .filter(allowedType$)
                    .map(value$ => ({check$: selectedTypes$!.has(value$), value$}))
                : collection$.toJSON() as Iterable<unknown>
            // A restricted system value-list row must decode references in the selected configuration.
            const resolutionRoot$ = item$.type_restriction$ ? metadataTypeRoot$(item$.type_restriction$) : undefined
            const copy$ = new Collection$(source$, json$ =>
                (choiceType$!.adjust_value$ as (json$: unknown, root$?: Md_root) => object)(json$, resolutionRoot$))
            let editorModified$ = false
            const applyResult$ = (result$: unknown) => {
                if (result$ instanceof Tree) {
                    item$.data_path$ = typeListChoice$
                        ? [...result$].filter(row$ => row$.check$ === true).map(row$ => row$.value$)
                        : result$
                    notifyChange$(editorModified$)
                }
            }
            const standardForms$ = runtimeItem$.form$.layout_states_$?.manager$?.form_class_$?.standard_forms_$
            if (typeListChoice$) {
                const typeChoiceForm$ = standardForms$?.sys_ui_type_choice
                if (!typeChoiceForm$) throw new Error("Type choice form is unavailable")
                void typeChoiceForm$.open_$({
                    collection$: copy$,
                    row_type$: choiceType$!,
                    owner$: runtimeItem$.form$,
                    title$: dataPathAttribute$?.description$ || identifierCaption$(dataPathAttribute$?.name$) || "Types",
                    window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                    view_mode$: ui_enum_form_view_mode.floating$,
                    on_accept_state$: (state$: {readonly modified$: boolean}) => {editorModified$ = state$.modified$},
                }).then(applyResult$)
            } else {
                const collectionViewForm$ = standardForms$?.sys_ui_collection_view
                if (!collectionViewForm$) throw new Error("Collection view form is unavailable")
                void collectionViewForm$.open_$({
                    collection$: copy$,
                    choice_context_$: runtimeItem$.form$.choice_editor_context_$(runtimeItem$, runtimeItem$.form$, () => item$.data_path$ === dataPathValue$),
                    attribute_form$: collectionAttributeForm$,
                    row_type$: choiceType$!,
                    owner$: runtimeItem$.form$,
                    title$: dataPathAttribute$?.description$ || identifierCaption$(dataPathAttribute$?.name$) || "Collection",
                    choice_fields_$: item$.type_restriction$ || dataPathAttribute$ instanceof attr_ref_list || dataPathAttribute$ instanceof attr_ref_union_list || dataPathAttribute$ instanceof attr_scalar_ref_union_list ? new Map([[Object.keys({value$: 1})[0], {
                        choice_folders_and_items$: item$.choice_folders_and_items$?.id$ ? item$.choice_folders_and_items$ : dataPathAttribute$?.choice_folders_and_items$,
                        type_restriction$: item$.type_restriction$, choice_parameters$: item$.choice_parameters$, choice_parameter_links$: item$.choice_parameter_links$,
                    }]]) : undefined,
                    window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                    view_mode$: ui_enum_form_view_mode.floating$,
                    on_accept_state$: (state$: {readonly modified$: boolean}) => {editorModified$ = state$.modified$},
                }).then(applyResult$)
            }
        } else if (event$.standard_processing$ && referenceField$ && !readOnly$) {
            void referenceDialog$(false)
        } else logPendingStandardProcessing$("on_start_choice$", event$)
    }

    function fieldCurrent$() {
        return scalarMounted$.current && !choiceLifetime$.aborted && item$.visible$ !== false && item$.enabled$ !== false &&
            !runtimeItem$.form$.layout_states_$.blocked$
    }

    function editableReferenceCurrent$() {
        return scalarMounted$.current && !choiceLifetime$.aborted && item$.visible$ !== false && item$.enabled$ !== false &&
            item$.read_only$ !== true && !(item$.read_only$ == null && dataPathAttribute$?.frozen$) &&
            !runtimeItem$.form$.item_read_only_$(runtimeItem$) && choiceSnapshotCurrent$() &&
            (!unionType$ || item$.type_restriction$ === restrictedType$) && Object.is(item$.data_path$, dataPathValue$) &&
            referenceField$ && typeAllows$(runtimeItem$.form$, {type$: choiceType$!.code$})
    }

    function createChoiceAllowed$() {
        return !enumChoice$ && choiceType$ !== sys_event_log_entry && editableReferenceCurrent$() && item$.create_button$ !== false &&
            typeAllows$(runtimeItem$.form$, {type$: choiceType$!.code$, mask$: TypeCapability.create})
    }

    async function referenceDialog$(create$: boolean) {
        if (!editableReferenceCurrent$() || create$ && !createChoiceAllowed$()) return
        const form$ = runtimeItem$.form$, type$ = choiceType$ as typeof md_persistent
        const revision$ = ++referenceDialogRevision$.current
        const text$ = runtimeProps$.state_edit_text$?.trim() ?? ""
        // The search belongs to the chooser now. Blurring the owner must not commit it as a field value.
        clearEditText$()
        if (runtimeProps$.state_drop_list_open$) closeDropList$()
        const latest$ = () => revision$ === referenceDialogRevision$.current && runtimeProps$.state_edit_text$ === undefined
        const current$ = () => latest$() && !form$.layout_states_$.blocked$ && editableReferenceCurrent$()
        // Closing the chooser restores DOM focus before its result has necessarily reached the field.
        referenceDialogPending$.current = true
        try {
            const selected$ = await form$.choose_field_reference_$(type$, {...choiceSnapshot$, ...folderScope$(),
                row$: openRef$?.metadata_$ === type$ ? openRef$ : undefined, text$,
                can_create_$: () => latest$() && createChoiceAllowed$(), current_$: current$}, create$)
            if (selected$) await commitSelectedValue$(selected$.ref$, true, current$, selected$.by_adding$)
        } finally {
            if (revision$ === referenceDialogRevision$.current) referenceDialogPending$.current = false
        }
    }

    function startCreate$() {
        if (inputProcessing$ || !createChoiceAllowed$()) return
        void runUiIntent$(runtimeItem$.form$, createChoiceAllowed$, () => {
            if (!beginEdit$(startCreate$)) return false
            void referenceDialog$(true)
            return true
        }, choiceLifetime$, runtimeItem$.elementRef$.current ?? undefined)
    }

    function openField$() {
        const current$ = () => fieldCurrent$() && item$.open_button$ !== false && Object.is(item$.data_path$, dataPathValue$)
        void runUiIntent$(runtimeItem$.form$, current$, () => {
            const event$ = {item$, standard_processing$: true}
            itemStore$.on_opening$?.(event$)
            if (event$.standard_processing$ && openRef$)
                void runtimeItem$.form$.open_field_reference_$(openRef$, current$)
            return true
        }, choiceLifetime$, runtimeItem$.elementRef$.current ?? undefined)
    }

    function startChoice$() {
        if (password$ || !choiceActionAvailable$ || readOnly$ || inputProcessing$ || item$.choice_button$ === false) return
        void runUiIntent$(runtimeItem$.form$, () => fieldCurrent$() && item$.choice_button$ !== false && !runtimeItem$.form$.item_read_only_$(runtimeItem$) && item$.read_only$ !== true,
            () => {
                if (!beginEdit$(startChoice$)) return false
                continueStartChoice$()
                return true
            }, choiceLifetime$, runtimeItem$.elementRef$.current ?? undefined).catch(error$ => console.log("Choice departure failed", error$))
    }

    function tuneNumber$(direction$: 1 | -1) {
        if (!beginEdit$(() => tuneNumber$(direction$))) return
        const event$ = {item$, direction$, step$: 1, standard_processing$: true}
        itemStore$.on_tuning$?.(event$)
        if (!readOnly$ && event$.standard_processing$ && numberType$) {
            if (!Number.isFinite(event$.step$) || event$.step$ <= 0) throw new Error("Numeric tuning step must be positive and finite")
            const previousValue$ = item$.data_path$
            const sourceValue$ = runtimeProps$.state_edit_text$ === undefined
                ? previousValue$
                : numberType$.adjust_value$(runtimeProps$.state_edit_text$)
            const nextValue$ = numberType$.adjust_value$(Number(sourceValue$ ?? 0) + direction$ * event$.step$)
            clearEditText$()
            delete runtimeProps$.state_validation_error$
            item$.data_path$ = nextValue$
            notifyChange$(!Object.is(previousValue$, nextValue$))
            rerenderItem$()
        } else logPendingStandardProcessing$("on_tuning$", event$)
        focusInput$(true)
    }


    function inputKeyDown$(event: KeyboardEvent<HTMLElement>) {
        if (event.nativeEvent.isComposing || suggestions$.current.composing$ || event.keyCode === 229) return
        if (multiLine$ && event.key === "Enter" && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) return
        if (event.key === "Enter" && !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && offerIncompleteChoice$(true)) {
            stopEvent$(event)
            return
        }
        const directNavigation$ = cell$?.direct$ && !multiLine$ && !runtimeProps$.state_drop_list_open$
        const fieldEsc$ = runtimeProps$.state_choice_panel$ || runtimeProps$.state_drop_list_open$ || runtimeProps$.state_validation_error$
        const standardCellKey$ = !event.ctrlKey && !event.metaKey && !event.altKey &&
            (["Tab", "Enter", "Escape", "F2"].includes(event.key) && !(event.key === "Escape" && fieldEsc$) ||
                directNavigation$ && ["PageUp", "PageDown", "ArrowUp", "ArrowDown"].includes(event.key))
        const boundaryKey$ = directNavigation$ && (event.ctrlKey || event.metaKey) && !event.altKey && (event.key === "Home" || event.key === "End")
        const deleteRow$ = event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.key === "Delete"
        if (cell$ && !event.nativeEvent.isComposing && (standardCellKey$ || boundaryKey$ || deleteRow$)) {
            stopEvent$(event)
            void cell$.key_$(event.key, event.shiftKey)
            return
        }
        if (inputProcessing$) {
            stopEvent$(event)
            return
        }
        if (matchesShortcut$(event, {key$: "F8"}) && runtimeProps$.state_drop_list_mode$ === "value" && runtimeProps$.state_drop_list_open$ && createChoiceAllowed$()) {
            stopEvent$(event)
            startCreate$()
            return
        }
        if (password$ && event.key === "F4") {
            stopEvent$(event)
            return
        }
        if (matchesShortcut$(event, openShortcut$) && runtimeProps$.state_showOpenButton$) {
            stopEvent$(event)
            openField$()
            return
        }
        if (matchesShortcut$(event, selectShortcut$) && temporalType$ && (readOnly$ || !runtimeProps$.state_showChoiceButton$)) {
            stopEvent$(event)
            return
        }
        if (matchesShortcut$(event, selectShortcut$) && choiceActionAvailable$ && runtimeProps$.state_showChoiceButton$) {
            stopEvent$(event)
            startChoice$()
            return
        }
        if (event.key === "Escape") {
            if (runtimeProps$.state_choice_panel$) {
                stopEvent$(event)
                cancelChoice$()
                return
            }
            if (runtimeProps$.state_validation_error$) {
                delete runtimeProps$.state_validation_error$
                delete runtimeProps$.state_mask_rejected$
                if (runtimeProps$.state_drop_list_open$) closeDropList$()
                else rerenderItem$()
                stopEvent$(event)
                return
            }
            if (runtimeProps$.state_drop_list_open$) closeDropList$()
            else if (runtimeProps$.state_edit_text$ !== undefined) {
                clearEditText$()
                delete runtimeProps$.state_mask_rejected$
                rerenderItem$()
            } else return
            stopEvent$(event)
            return
        }
        // Closed memo lists leave vertical cursor movement and selection to the textarea.
        if (dropListAvailable$ && !runtimeProps$.state_drop_list_open$ && (!multiLine$ || event.altKey) && event.key in {ArrowDown: 1, ArrowUp: 1}) {
            event.preventDefault()
            if (!listChoiceMode$ && unionEmpty$) openTypeList$()
            else openDropList$()
            return
        }
        const pageKey$ = event.key in {PageDown: 1, PageUp: 1}
        if (runtimeProps$.state_drop_list_open$ && event.key in {ArrowDown: 1, ArrowUp: 1, PageDown: 1, PageUp: 1} &&
            (!pageKey$ || !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey)) {
            event.preventDefault()
            const page$ = item$.choice_list_height$ > 0 ? item$.choice_list_height$ : 10
            moveActive$(event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : event.key === "PageDown" ? page$ : -page$)
            return
        }
        if (runtimeProps$.state_drop_list_open$ && event.key === "Tab") {
            if (runtimeProps$.state_choice_panel$) return
            if (activeIndex$ !== undefined) setTimeout(() => void commitChoice$(activeIndex$, false))
            return
        }
        if (event.key !== "Enter" || event.ctrlKey || event.metaKey || event.altKey) return
        if (multiLine$ && event.shiftKey) return
        if (runtimeProps$.state_drop_list_open$ && (!mask$ || runtimeProps$.state_drop_list_mode$ !== "validation")) {
            event.preventDefault()
            if (activeIndex$ !== undefined) void commitChoice$(activeIndex$)
            return
        }
        event.preventDefault()
        const afterEnter$ = (ok$: boolean) => {
            if (!scalarMounted$.current || runtimeItem$.form$.lifetime_signal_$.aborted) return
            if (ok$) runtimeItem$.form$.field_enter_$(item$)
            else if (!runtimeProps$.state_validation_error$) showChoiceValidation$()
        }
        if (runtimeProps$.state_edit_text$ === undefined) afterEnter$(true)
        else {
            const committed$ = commitDraft$()
            if (committed$ instanceof Promise) void committed$.then(afterEnter$)
            else afterEnter$(committed$)
        }
    }

    // Keep field-owned overlays inside the native dialog's top layer and focus scope.
    function fieldPortalHost$(): HTMLElement {
        for (let host$ = runtimeItem$.coverRef$.current; host$; host$ = host$.parentElement) {
            if (host$ instanceof HTMLDialogElement && host$.open) return host$;
        }
        return document.body;
    }

    function dropList$() {
        if (!runtimeProps$.state_drop_list_open$ || password$ && runtimeProps$.state_drop_list_mode$ !== "validation") return null
        const input$ = runtimeItem$.elementRef$.current
        if (!input$) return null
        const inputRect$ = input$.getBoundingClientRect()
        const dropListButton$ = dropButtonRef$.current
        const dropListRight$ = dropListButton$?.getBoundingClientRect().right ??
            input$.parentElement?.getBoundingClientRect().right ??
            inputRect$.right
        const rowHeight$ = 30 * effectiveFormScalePercent$(formScale$) / 100
        const rowsLimit$ = listChoiceMode$ ? visibleRows$.length : item$.choice_list_height$ > 0 ? item$.choice_list_height$ : 10
        const showAll$ = listChoiceButton$ && !typeListOpen$ && !validationOpen$
        const showCreate$ = referenceField$ && !typeListOpen$ && !validationOpen$ && createChoiceAllowed$()
        const showUndo$ = referenceField$ && !mobilePanelOpen$ && !cell$ && runtimeProps$.state_edit_text$ !== undefined
        const emptyHint$ = notFound$ && referenceField$ && folderScope$().choice_folders_and_items$ !== ui_enum_folders_and_items.folders$ &&
            (choiceType$ as typeof md_persistent).choice_empty_hint_$
        const footer$ = (showAll$ || showCreate$ || showUndo$) && <div ref={choiceFooterRef$} className={styles.fieldChoiceFooter}
            onPointerDown={event$ => event$.preventDefault()}>
            {showAll$ && <button type="button" disabled={inputProcessing$} title={shortcutTooltip$(item$.choice_button_title$ || (referenceField$ ? "Show all…" : "Select…"), selectShortcut$)} aria-keyshortcuts="F4" onClick={startChoice$}>{item$.choice_button_title$ || (referenceField$ ? "Show all…" : "Select…")}</button>}
            {showCreate$ && <button type="button" disabled={inputProcessing$} title="Create (F8)" aria-keyshortcuts="F8" onClick={startCreate$}>+ Create</button>}
            {showUndo$ && <button type="button" disabled={inputProcessing$ || suggestions$.current.composing$}
                onClick={() => { if (!suggestions$.current.composing$) { cancelChoice$(); focusInput$() } }}>Undo input</button>}
        </div>
        // Error text can wrap; its natural height is not one option row.
        const desiredHeight$ = suggestionError$ || validationOpen$ || emptyHint$ ? viewport$.height$ : Math.min(visibleRows$.length, rowsLimit$) * rowHeight$ +
            (suggestionLoading$ || !footer$ && suggestionCurrent$ && suggestions$.current.more$ ? rowHeight$ : 0) +
            (footer$ ? rowHeight$ : 0) +
            (notFound$ ? rowHeight$ : 0) + (typeListOpen$ ? rowHeight$ : 0) + 2
        const viewportBottom$ = viewport$.top$ + viewport$.height$
        const spaceBelow$ = Math.max(0, viewportBottom$ - Math.max(inputRect$.bottom, viewport$.top$) - 4)
        const spaceAbove$ = Math.max(0, Math.min(inputRect$.top, viewportBottom$) - viewport$.top$ - 4)
        const openBelow$ = spaceBelow$ >= Math.min(desiredHeight$, rowHeight$ * 3) || spaceBelow$ >= spaceAbove$
        // Let short lists fit their content. Scaled row estimates can differ from the rendered line height and padding.
        const maxHeight$ = Math.max(0, Math.min(openBelow$ ? spaceBelow$ : spaceAbove$, viewport$.height$ - 8,
            visibleRows$.length > rowsLimit$ ? desiredHeight$ : Infinity))
        const messageWidth$ = validationOpen$ || suggestionError$ || emptyHint$ || showUndo$ && showAll$ ? 10 * rowHeight$ : 0
        const width$ = Math.min(Math.max(inputRect$.width, dropListRight$ - inputRect$.left, messageWidth$, item$.drop_list_width$ > 0 ? (item$.drop_list_width$ * 10 + 34) * effectiveFormScalePercent$(formScale$) / 100 : 0), Math.max(0, viewport$.width$ - 8))
        const style$: CSSProperties = {
            left: Math.max(viewport$.left$ + 4, Math.min(inputRect$.left, viewport$.left$ + viewport$.width$ - width$ - 4)),
            width: width$,
            ...{"--choice-row-height": String(rowHeight$) + "px"},
            maxHeight: maxHeight$,
            ...(openBelow$ ? {top: Math.max(viewport$.top$ + 4, inputRect$.bottom)}
                : {bottom: Math.max(window.innerHeight - viewportBottom$ + 4, window.innerHeight - inputRect$.top)}),
        }
        const choiceTitle$ = typeListOpen$ ? "Choose value type" : item$.title$ || dataPathAttribute$?.description$ || identifierCaption$(dataPathAttribute$?.name$) || "Choose value"
        const results$ = <div
            ref={popupRef$}
            className={styles.fieldChoiceResults}
            aria-busy={suggestionLoading$ || inputProcessing$}
            onWheel={() => { if (activeScrollRef$.current) activeScrollRef$.current.manual$ = true }}
            onPointerDown={event$ => {
                if (event$.pointerType === "mouse") event$.preventDefault()
                else pointerGesture$.current = {id$: event$.pointerId, x$: event$.clientX, y$: event$.clientY, moved$: false}
            }}
            onPointerMove={event$ => {
                const gesture$ = pointerGesture$.current
                if (gesture$?.id$ === event$.pointerId && Math.hypot(event$.clientX - gesture$.x$, event$.clientY - gesture$.y$) > 8) {
                    gesture$.moved$ = true
                    if (activeScrollRef$.current) activeScrollRef$.current.manual$ = true
                }
            }}
            onPointerCancel={() => {
                if (pointerGesture$.current && activeScrollRef$.current) activeScrollRef$.current.manual$ = true
                pointerGesture$.current = undefined
            }}
        >
            {typeListOpen$ && <div className={styles.fieldDropListTypeHeader} role="presentation">Choose value type</div>}
            {!typeListOpen$ && suggestionLoading$ && <div className={styles.fieldDropListStatus} role="status">Loading data...</div>}
            {!typeListOpen$ && suggestionError$ && <div className={styles.fieldDropListValidation} role="alert">{suggestionError$}</div>}
            {validationOpen$ && <div className={styles.fieldDropListValidation} role="alert">{runtimeProps$.state_validation_error$}</div>}
            {notFound$ && <div className={styles.fieldDropListNotFound}>{filterText$ ? `"${filterText$}" is not found.` : "No results"}
                {emptyHint$ && <div className={styles.fieldChoiceHint}>{emptyHint$}</div>}</div>}
            <div role="listbox" aria-label={choiceTitle$} id={runtimeProps$.state_drop_list_id$}>
            {visibleRows$.map((row$, index$) => <div
                key={row$.key$}
                ref={element$ => { if (element$) optionRefs$.current.set(index$, element$); else optionRefs$.current.delete(index$) }}
                id={`${runtimeProps$.state_drop_list_id$}-option-${index$}`}
                className={styles.fieldDropListRow}
                role="option"
                aria-disabled={inputProcessing$ || undefined}
                aria-selected={index$ === activeIndex$}
                data-active={index$ === activeIndex$ ? 1 : undefined}
                data-field-drop-list-active={index$ === activeIndex$ ? runtimeProps$.state_drop_list_id$ : undefined}
                onPointerMove={event => {
                    if (event.pointerType !== "mouse") return
                    if (!event.movementX && !event.movementY) return
                    if (runtimeProps$.state_drop_list_active_index$ === index$) return
                    runtimeProps$.state_drop_list_active_index$ = index$
                    rerenderItem$()
                }}
                onClick={() => {
                    const moved$ = pointerGesture$.current?.moved$
                    pointerGesture$.current = undefined
                    if (!moved$) void commitChoice$(index$)
                }}
            >
                {typeListOpen$ && <span className={styles.fieldDropListTypeSymbol} aria-hidden="true">
                    {typeChoiceSymbol$(row$.value$ as Md_root)}
                </span>}
                {row$.icon$ && <Icon aria-hidden="true" icon={row$.icon$}/>}
                <span className={styles.fieldDropListPresentation}>{row$.presentation$}</span>
                {typeListOpen$ && <span className={styles.fieldDropListTypeBadge} aria-hidden="true">TYPE</span>}
            </div>)}
            </div>
            {!footer$ && !typeListOpen$ && suggestionCurrent$ && !suggestionLoading$ && !suggestionError$ && suggestions$.current.more$ &&
                <div className={styles.fieldDropListStatus} role="status">+ more</div>}
            <div className={styles.fieldChoiceAnnouncement} role="status">
                {!suggestionLoading$ && !suggestionError$ ? `${visibleRows$.length} options${suggestions$.current.more$ ? ", more available" : ""}` : ""}
            </div>
        </div>
        if (!mobilePanelOpen$) return createPortal(<div className={mergeThemeClassNames$(styles.fieldDropList, overlayThemeClass$)}
            data-validation={validationOpen$ ? 1 : undefined} style={style$}>{results$}{footer$}</div>, fieldPortalHost$())
        return createPortal(<dialog ref={choiceDialogRef$} className={mergeThemeClassNames$(styles.fieldChoicePanel, overlayThemeClass$)}
            aria-labelledby={`${inputId$}-choice-title`}
            style={{left: viewport$.left$, top: viewport$.top$, width: viewport$.width$, height: viewport$.height$}}
            onCancel={event$ => {
                stopEvent$(event$)
                if (!suggestions$.current.composing$) cancelChoice$()
            }}
            onKeyDown={event$ => { if (event$.key === "Escape") event$.stopPropagation() }}>
            <header className={styles.fieldChoiceHeader}>
                <span className={styles.fieldChoiceActions}>
                    {runtimeProps$.state_showClearButton$ && <button ref={clearButtonRef$} type="button" aria-label="Clear value" disabled={clearDisabled$} onClick={clearValue$}>Clear</button>}
                    <button type="button" disabled={inputProcessing$} onClick={cancelChoice$}>Cancel</button>
                </span>
            </header>
            <div className={styles.fieldChoiceSearchFrame}>
                <label id={`${inputId$}-choice-title`} className={styles.fieldChoiceSearchLabel} htmlFor={`${inputId$}-search`}>{choiceTitle$}</label>
                <input ref={searchInputRef$} id={`${inputId$}-search`} className={styles.fieldChoiceSearch}
                    role="combobox" aria-autocomplete="list" aria-expanded="true" aria-invalid={validationOpen$}
                    aria-controls={runtimeProps$.state_drop_list_id$}
                    aria-activedescendant={activeIndex$ === undefined ? undefined : `${runtimeProps$.state_drop_list_id$}-option-${activeIndex$}`}
                    value={editText$ ?? ""} placeholder="Search options" readOnly={inputProcessing$} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
                    onChange={event$ => editTextChange$(event$.currentTarget.value)} onKeyDown={inputKeyDown$}
                    onCompositionStart={() => { suggestions$.current.composing$ = true; rerenderItem$() }}
                    onCompositionEnd={() => { suggestions$.current.composing$ = false; rerenderItem$() }}/>
            </div>
            {results$}
            {footer$}
            {inputProcessing$ && <span className={styles.fieldChoiceAnnouncement} role="status">Applying selection...</span>}
        </dialog>, fieldPortalHost$())
    }

    function fillCheckBalloon$() {
        if (!selectedFillCheckMessage$ || runtimeProps$.state_validation_error$ || runtimeProps$.state_drop_list_open$) return null
        const anchor$ = runtimeItem$.coverRef$.current
        if (!anchor$?.isConnected || !anchor$.getClientRects().length) return null
        const rect$ = anchor$.getBoundingClientRect()
        const width$ = Math.min(300, Math.max(220, window.innerWidth - 16))
        const left$ = Math.max(8, Math.min(window.innerWidth - width$ - 8, rect$.left + Math.min(rect$.width * 0.35, 80)))
        const style$: CSSProperties = rect$.bottom + 112 <= window.innerHeight
            ? {left: left$, top: rect$.bottom + 8, width: width$}
            : {left: left$, bottom: Math.max(8, window.innerHeight - rect$.top + 8), width: width$}
        const index$ = runtimeItem$.form$.fill_check_state_$.selected_index$
        const count$ = runtimeItem$.form$.fill_check_state_$.messages$.length
        const levelTitle$ = selectedFillCheckMessage$.level$ === "error" ? "Error"
            : selectedFillCheckMessage$.level$ === "warning" ? "Warning"
                : selectedFillCheckMessage$.level$ === "info" ? "Information"
                    : selectedFillCheckMessage$.level$ === "debug" ? "Developer message" : "Message"
        return createPortal(<aside className={mergeThemeClassNames$(styles.fieldValidationBalloon, overlayThemeClass$)} id={fillCheckMessageId$} style={style$}
            role="alert" aria-label={levelTitle$} onPointerDown={event$ => event$.preventDefault()}>
            <header>
                <strong>{levelTitle$}</strong>
                <span className={styles.fieldValidationBalloonActions}>
                    <button type="button" title="Previous message" aria-label="Previous message" disabled={index$ <= 0}
                        onClick={() => runtimeItem$.form$.select_fill_check_message_$(index$ - 1)}>‹</button>
                    <button type="button" title="Next message" aria-label="Next message" disabled={index$ >= count$ - 1}
                        onClick={() => runtimeItem$.form$.select_fill_check_message_$(index$ + 1)}>›</button>
                    <button type="button" title="Close message" aria-label="Close message"
                        onClick={runtimeItem$.form$.close_fill_check_balloon_$}>×</button>
                </span>
            </header>
            <div>{selectedFillCheckMessage$.text$}</div>
        </aside>, fieldPortalHost$())
    }

    // Use the rendered draft/presentation, not fill-check semantics (where zero is empty).
    const labelFilled$ = editText$ !== undefined ? editText$.length > 0
        : !listChoiceMode$ && numberType$ ? typeof dataPathValue$ === "number"
            : !listChoiceMode$ && temporalType$ ? formatTemporal$(dataPathValue$ as Date, temporalType$, true).length > 0
                : displayedText$.length > 0
    const hint$ = insideTitle$ && !focused$ && !labelFilled$ ? undefined : item$.input_hint$ || undefined
    const describedBy$ = [fillCheckMessageId$, tip$.id$].filter(Boolean).join(" ") || undefined
    const titleLabel$ = <span ref={labelRef$} id={labelId$} className={styles.fieldLabel}
        style={managed$ ? {minHeight: resolveFormHeight$(item$.title_height$, formScale$, "group", ratio$), textAlign: layout$.captionAlign$} : undefined}
        onClick={markdown$ && !disabled$ ? () => focusInput$() : undefined}>
        {caption$}
    </span>

    const FieldTag$ = markdown$ ? "div" : "label"
    const ControlTag$ = markdown$ ? "div" : "span"
    const alignmentClass$ = cell$ ? "" : alignmentStyles[itemTextAlign$(item$) ?? alignmentType$?.horizontal_align_value_$(dataPathValue$) ?? "left"]
    return <ExtendedTooltipJSX tip$={tip$}><FieldTag$ htmlFor={markdown$ ? undefined : inputId$} ref={runtimeItem$.set_cover_element_$} className={`${styles.field} ${alignmentClass$} ${item$.class_name$ || ""}`} style={fieldStyle$}
        data-grid-editor={cell$ ? true : undefined} data-content-height={managed$ && item$.height_control_variant$ === heightMode.use_content_height$ || undefined} data-editor-height={managed$ && editorHeight$ != null || undefined} data-markdown={markdown$ || undefined} data-stretch-height={stretchHeight$ || undefined}
        data-title-location={borderTitle$ ? "border" : insideTitle$ ? "inside" : leftTitle$ ? "left" : rightTitle$ ? "right" :
            location$ === ui_enum_form_item_title_location.bottom$ ? "bottom" : location$ === ui_enum_form_item_title_location.none$ ? "none" : undefined}
        data-width-mode={__IS_DEV__ ? widthStages$?.authored_mode$ : undefined}
        data-width-logical={__IS_DEV__ ? widthStages$?.preferred_logical_width$ : undefined}
        data-width-min-logical={__IS_DEV__ ? widthStages$?.min_logical_width$ : undefined}
        data-width-max-logical={__IS_DEV__ ? widthStages$?.max_logical_width$ ?? "unbounded" : undefined}
        data-width-buttons={__IS_DEV__ ? buttonCount$ : undefined}
        data-width-buttons-css={__IS_DEV__ ? buttonsCssPixels$ : undefined}
        data-font-measurement-count={__IS_DEV__ ? fontMetrics$?.measurement_count$ : undefined}
        onBlurCapture={event$ => {
            if (!event$.currentTarget.contains(event$.relatedTarget)) {
                approved$.current = false
                setFocused$(false)
            }
        }}
        onFocusCapture={() => {
        setFocused$(true)
        runtimeItem$.form$.set_active_item_$(runtimeItem$)
        runtimeItem$.form$.show_fill_check_message_for_item_$(runtimeItem$)
    }}>
        {!frameTitle$ && titleLabel$}
        <ControlTag$ ref={element$ => { controlRef$.current = element$ }} className={styles.fieldControl} style={controlStyle$} data-active={runtimeItem$.form$.layout_states_$.active_item$ === runtimeItem$ ? 1 : undefined}
            data-field-buttons={buttonCount$ > 0 ? 1 : undefined}
            data-incomplete={preliminaryIncomplete$ ? 1 : undefined}
            data-invalid={invalid$ ? 1 : undefined}
            data-label-filled={insideTitle$ && (labelFilled$ || markdown$ || mobileChoiceAvailable$ || mobilePanelOpen$) ? 1 : undefined}
            data-message-invalid={fillCheckMessages$.length ? 1 : undefined} data-multi-line={multiLine$ ? 1 : undefined}>
            {mobileChoiceAvailable$ || mobilePanelOpen$ ? <button
                id={inputId$} ref={runtimeItem$.set_element_$} type="button"
                className={`${styles.fieldInput} ${styles.fieldChoiceTrigger}`}
                aria-labelledby={labelId$} aria-keyshortcuts={choiceKey$} aria-haspopup="dialog" aria-expanded={mobilePanelOpen$}
                aria-invalid={invalid$} aria-describedby={describedBy$}
                disabled={disabled$ || readOnly$ || inputProcessing$}
                onKeyDown={event$ => { if (event$.key === "F4") inputKeyDown$(event$) }}
                onClick={() => { if (unionEmpty$) openTypeList$(); else openDropList$() }}>
                {displayedText$ || hint$ || "Choose value"}
            </button> : !listChoiceMode$ && numberType$ ? <NumberInput
                placeholder={hint$}
                mark_negatives$={item$.mark_negatives$ === true}
                interaction_ref_$={numericInteraction$}
                {...parseNumberFormat$(numberType$.edit_format$)}
                id={inputId$}
                aria-labelledby={labelId$}
                disabled={disabled$}
                input_ref$={runtimeItem$.set_element_$}
                className={styles.fieldInput}
                digit_count$={numberType$.digit_count$ || 10}
                precision$={numberType$.digit_count$ ? numberType$.precision$ : 0}
                unsigned$={numberType$.mode$ === sys_number_mode.unsigned$}
                allow_empty$={characteristicValue$}
                value$={editText$ ?? (characteristicValue$ && dataPathValue$ == null ? ""
                    : numberFixedText$(Number(dataPathValue$ ?? 0), numberType$.digit_count$ ? numberType$.precision$ : 0))}
                dirty$={editText$ !== undefined}
                readOnly={!textEditingAllowed$ || inputProcessing$}
                aria-invalid={invalid$}
                aria-describedby={describedBy$}
                aria-expanded={!!runtimeProps$.state_drop_list_open$}
                aria-controls={runtimeProps$.state_drop_list_open$ ? runtimeProps$.state_drop_list_id$ : undefined}
                on_focus$={inputFocus$}
                on_blur$={inputBlur$}
                on_key_down$={inputKeyDown$}
                on_change$={editTextChange$}
            /> : !listChoiceMode$ && temporalType$ ? <TemporalInput
                id={inputId$}
                aria-labelledby={labelId$}
                disabled={disabled$}
                input_ref$={runtimeItem$.set_element_$}
                className={styles.fieldInput}
                placeholder={hint$}
                type$={temporalType$}
                value$={dataPathValue$ as Date}
                before_edit_$={beginEdit$}
                edit_text$={editText$}
                show_picker$={!readOnly$ && !inputProcessing$ && !!runtimeProps$.state_showChoiceButton$}
                readOnly={!textEditingAllowed$ || inputProcessing$}
                aria-invalid={invalid$}
                aria-describedby={describedBy$}
                onFocus={inputFocus$}
                onBlur={inputBlur$}
                on_change$={editTextChange$}
                onKeyDown={inputKeyDown$}
            /> : mask$ ? <MaskedInput
                id={inputId$}
                aria-labelledby={labelId$}
                disabled={disabled$}
                input_ref$={runtimeItem$.set_element_$}
                className={styles.fieldInput}
                placeholder={hint$}
                mask$={mask$}
                text$={displayedText$}
                draft$={editText$ !== undefined}
                autoComplete={item$.auto_fill_hint$ || undefined}
                inputMode="tel"
                readOnly={!textEditingAllowed$ || inputProcessing$}
                aria-invalid={invalid$}
                aria-describedby={describedBy$}
                onFocus={inputFocus$}
                onBlur={inputBlur$}
                on_change$={editTextChange$}
                on_reject$={rejectMaskedEdit$}
                onCompositionStart={() => { suggestions$.current.composing$ = true }}
                onCompositionEnd={() => { suggestions$.current.composing$ = false }}
                onKeyDown={inputKeyDown$}
            /> : markdownEditor$ ? <Suspense fallback={<span role="status">Loading editor…</span>}><MarkdownEditor
                id={inputId$} input_ref$={runtimeItem$.set_element_$} className={styles.fieldInput}
                source_mode$={markdownSourceMode$} on_source_mode$={setMarkdownSourceMode$}
                on_clear$={runtimeProps$.state_showClearButton$ ? clearValue$ : undefined} clear_disabled$={clearDisabled$} clear_ref$={clearButtonRef$}
                aria-labelledby={labelId$} aria-invalid={invalid$} aria-describedby={describedBy$}
                aria-expanded={!!runtimeProps$.state_drop_list_open$}
                aria-controls={runtimeProps$.state_drop_list_open$ ? runtimeProps$.state_drop_list_id$ : undefined}
                disabled={disabled$} readOnly={!textEditingAllowed$ || inputProcessing$} text$={displayedText$}
                on_change$={editTextChange$} onKeyDown={inputKeyDown$} onBlur={inputBlur$}
                on_composition$={active$ => { suggestions$.current.composing$ = active$; rerenderItem$() }}
            /></Suspense> : multiLine$ ? <textarea
                id={inputId$}
                aria-labelledby={labelId$}
                placeholder={hint$}
                aria-keyshortcuts={choiceKey$}
                disabled={disabled$}
                ref={runtimeItem$.set_element_$}
                className={`${styles.fieldInput} ${styles.fieldTextArea}`}
                value={displayedText$}
                maxLength={stringMaxLength$ || undefined}
                autoComplete={choiceInput$ || !!unionType$ || explicitChoiceRows$.length > 0 || !!itemStore$.auto_complete$ ? "off" : item$.auto_fill_hint$ || undefined}
                rows={1}
                readOnly={!textEditingAllowed$ || inputProcessing$}
                aria-invalid={invalid$}
                aria-describedby={describedBy$}
                aria-expanded={!!runtimeProps$.state_drop_list_open$}
                aria-controls={runtimeProps$.state_drop_list_open$ ? runtimeProps$.state_drop_list_id$ : undefined}
                onFocus={inputFocus$}
                onBlur={inputBlur$}
                onChange={event$ => editTextChange$(event$.currentTarget.value)}
                onCompositionStart={() => { suggestions$.current.composing$ = true; rerenderItem$() }}
                onCompositionEnd={() => { suggestions$.current.composing$ = false; rerenderItem$() }}
                onKeyDown={inputKeyDown$}
            /> : <input
                type={password$ ? "password" : "text"}
                id={inputId$}
                aria-labelledby={labelId$}
                placeholder={hint$}
                aria-keyshortcuts={choiceKey$}
                disabled={disabled$}
                ref={runtimeItem$.set_element_$}
                className={styles.fieldInput}
                value={displayedText$}
                maxLength={stringMaxLength$ || undefined}
                autoComplete={password$ ? item$.auto_fill_hint$ || "current-password" : choiceInput$ || !!unionType$ || explicitChoiceRows$.length > 0 || !!itemStore$.auto_complete$ ? "off" : item$.auto_fill_hint$ || undefined}
                readOnly={!textEditingAllowed$ || inputProcessing$}
                aria-invalid={invalid$}
                aria-describedby={describedBy$}
                aria-expanded={!!runtimeProps$.state_drop_list_open$}
                aria-controls={runtimeProps$.state_drop_list_open$ ? runtimeProps$.state_drop_list_id$ : undefined}
                role={choiceInput$ ? "combobox" : undefined}
                aria-autocomplete={choiceInput$ ? "list" : undefined}
                aria-activedescendant={dropListOpen$ && activeIndex$ !== undefined ? `${runtimeProps$.state_drop_list_id$}-option-${activeIndex$}` : undefined}
                onFocus={inputFocus$}
                onBlur={inputBlur$}
                onChange={event$ => editTextChange$(event$.currentTarget.value)}
                onCompositionStart={() => { suggestions$.current.composing$ = true; rerenderItem$() }}
                onCompositionEnd={() => { suggestions$.current.composing$ = false; rerenderItem$() }}
                onKeyDown={inputKeyDown$}
            />}
            {!password$ && !readOnly$ && !listChoiceMode$ && unionEmpty$ && <button ref={typeButtonRef$} className={styles.fieldButton} type="button" tabIndex={-1} title="Choose type" disabled={disabled$ || readOnly$ || inputProcessing$} onPointerDown={event => event.preventDefault()} onClick={() => {
                if (typeListOpen$ && runtimeProps$.state_drop_list_open$) {
                    closeDropList$()
                    focusInput$(true)
                } else openTypeList$("", true)
            }}>T</button>}
            {fieldChoiceButton$ && <button ref={choiceButtonRef$} className={styles.fieldButton} type="button" tabIndex={-1} title={shortcutTooltip$(item$.choice_button_title$ || (referenceField$ ? "Show all" : "Select"), selectShortcut$)} aria-keyshortcuts={formatShortcut$(selectShortcut$, true)} disabled={disabled$ || inputProcessing$ || readOnly$} onPointerDown={event => event.preventDefault()} onClick={startChoice$}><Icon icon={dotsHorizontal}/></button>}
            {runtimeProps$.state_showDropListButton$ && (listChoiceMode$ || !unionEmpty$) && <button ref={dropButtonRef$} className={styles.fieldButton} type="button" tabIndex={-1} title="Open drop-down list" data-field-drop-list-button disabled={disabled$ || inputProcessing$ || readOnly$} onPointerDown={event => event.preventDefault()} onClick={() => {
                if (runtimeProps$.state_drop_list_open$) {
                    closeDropList$()
                    focusInput$(true)
                } else openDropList$(filterText$, true)
            }}><Icon icon={chevronDown}/></button>}
            {runtimeProps$.state_showSpinButton$ && <span className={styles.fieldSpinButtons}>
                <button className={styles.fieldSpinButton} type="button" tabIndex={-1} title="Increase" disabled={disabled$ || inputProcessing$ || readOnly$} onPointerDown={event => event.preventDefault()} onClick={() => tuneNumber$(1)}/>
                <button className={styles.fieldSpinButton} type="button" tabIndex={-1} title="Decrease" disabled={disabled$ || inputProcessing$ || readOnly$} onPointerDown={event => event.preventDefault()} onClick={() => tuneNumber$(-1)}/>
            </span>}
            {!markdownEditor$ && runtimeProps$.state_showClearButton$ && <button ref={clearButtonRef$} className={styles.fieldButton} type="button" tabIndex={-1} title="Clear" disabled={clearDisabled$} onPointerDown={event => event.preventDefault()} onClick={clearValue$}><span style={{pointerEvents: "none"}}><Icon icon={close}/></span></button>}
            {runtimeProps$.state_showOpenButton$ && <button className={styles.fieldButton} type="button" tabIndex={-1} title={shortcutTooltip$("Open", openShortcut$)} aria-keyshortcuts={formatShortcut$(openShortcut$, true)} disabled={disabled$ || inputProcessing$ || (!itemStore$.on_opening$ && !openRef$)} onPointerDown={event => event.preventDefault()} onClick={openField$}><Icon icon={openInNew}/></button>}
            {frameTitle$ && titleLabel$}
        </ControlTag$>
        {dropList$()}
        {fillCheckBalloon$()}
    </FieldTag$></ExtendedTooltipJSX>
}

class FieldInputState {
    declare doUpdate__: Dispatch<SetStateAction<number>>
}

export function MaterializedFieldInputJSX({item$, form_scale$, font_context_version$}: {item$: unknown, form_scale$: number | undefined, font_context_version$: string}) {
    const runtimeItem$ = item$ as sys_ui_f_field_input & RuntimeItem<any>
    const stateRef$ = useRef<FieldInputState>(undefined)
    const state$ = stateRef$.current ??= new FieldInputState()
    state$.doUpdate__ = useState(0)[1]
    return FieldInputJSX(runtimeItem$, state$.doUpdate__, form_scale$, font_context_version$)
}
import {runUiIntent$} from "src/platform/runtime/ui-intent"
