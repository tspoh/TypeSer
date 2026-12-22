import {Fragment, useState, type ReactNode} from "react"
import filterIcon from "@iconify-icons/mdi/filter-variant"
import orderIcon from "@iconify-icons/mdi/sort-ascending"
import appearanceIcon from "@iconify-icons/mdi/format-paint"
import groupingIcon from "@iconify-icons/mdi/file-tree"
import {metadataPresentation$} from "src/platform/metadata/metadata-representations"
import {Tree, type Row} from "src/platform/metadata/impl-tree"
import {md_boolean, md_catalog, md_exchange_plan, md_document, md_enum, md_number, md_persistent, md_temporal, sys_any_scalar_ref_union, sys_temporal_kind, type Md_persistent, type Md_root} from "src/platform/metadata/metadata"
import {useReferencePresentation$} from "src/platform/ui/field/use-reference-presentation"
import {getRef$, isRef$, type Ref} from "src/platform/runtime/impl-ref"
import type {FForm, RuntimeTreeCell} from "src/platform/ui/contracts/types-ui"
import {Decoration} from "src/platform/ui/field/decoration/Decoration"
import {chooseReference$, referenceWindow$} from "src/platform/ui/form/reference-tools"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {ui_enum_folders_and_items, ui_enum_button_representation, ui_enum_row_actions_show_type, ui_enum_table_representation} from "src/platform/ui/model/ui-enums"
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_tree_view, sys_ui_f_list_view, sys_ui_form_command, sys_ui_picture} from "src/platform/ui/model/ui-items"
import type {MdJsonInstance} from "src/platform/types/types"
import {qFieldKey$} from "./dynamic-view-settings-context"
import {q_comparison, q_conditional_appearance_item, q_filter_items_group_type} from "./query-metadata"
import {comparisonShape$, compatibleRightFields$, defaultComparison$, fieldComparisons$, literalTypes$, nullableComparison$, optionsLiteral$, ListOptionsDraft$, type ListOptionsPage$, type OptionsChanges$, type OptionsEntry$, type OptionsField$, type OptionsLiteral$, type OptionsRow$} from "./list-options-model"
import {AppearancePanel, sys_ui_list_filter_values, sys_ui_list_options} from "./list-options"
import styles from "./list-options.module.css"

export {ListOptionsDraft$ as ListOptionsDraft}

function command$(title$: string, action$: () => unknown, only_in_all_actions$ = false) {
    return sys_ui_form_command.adjust_value$({title$, action$, only_in_all_actions$})
}

function selectOption$<T,>(label$: string, choices$: readonly T[], value$: T | undefined, title$: (choice$: T) => string, change$: (choice$: T) => void) {
    return <select aria-label={label$} value={value$ === undefined ? "" : choices$.indexOf(value$)} onChange={event$ => change$(choices$[Number(event$.currentTarget.value)])}>
        {value$ === undefined && <option value="" disabled>Choose…</option>}
        {choices$.map((choice$, index$) => <option key={index$} value={index$}>{title$(choice$)}</option>)}
    </select>
}

function typeTitle$(type$: Md_root | null) {
    if (!type$) return "Empty value"
    if (type$.prototype instanceof md_catalog || type$.prototype instanceof md_exchange_plan || type$.prototype instanceof md_document) {
        const title$ = (type$ as typeof md_catalog | typeof md_exchange_plan | typeof md_document).object_presentation$
        if (title$) return title$
    }
    return metadataPresentation$(type$)
}

function ReferenceCaption$({value$}: {value$: Ref<md_persistent>}) {
    return useReferencePresentation$(value$)
}

function literalEditor$(owner$: RuntimeForm<any>, label$: string, types$: readonly Md_root[], literal$: OptionsLiteral$, change$: (value$: OptionsLiteral$) => void, nullable$ = false, hierarchy$ = false) {
    const {type$, text$, ref$} = literal$
    let editor$: ReactNode
    if (type$.prototype instanceof md_boolean) {
        editor$ = selectOption$(label$, [false, true], text$ === "true", b$ => b$ ? "Yes" : "No", b$ => change$(optionsLiteral$(type$, b$)))
    } else if (type$.prototype instanceof md_enum) {
        const choices$ = Object.values((type$ as typeof md_enum).values_$).filter((v$): v$ is md_persistent => v$ instanceof md_persistent)
        const value$ = choices$.find(v$ => isRef$(ref$) && ref$.ref_guid_$ === v$.ref_guid_$)
        editor$ = selectOption$(label$, choices$, value$, v$ => String(v$), v$ => change$(optionsLiteral$(type$, sys_any_scalar_ref_union.adjust_value$(getRef$(type$ as Md_persistent, v$.ref_guid_$)))))
    } else if (type$.prototype instanceof md_persistent) {
        editor$ = <button className={styles.reference} type="button" aria-label={label$ + " — choose reference"} onClick={async () => {
            const result$ = await chooseReference$(owner$, type$ as Md_persistent, hierarchy$ ? {choice_folders_and_items$: ui_enum_folders_and_items.folders_and_items$} : undefined)
            if (isRef$(result$) && !owner$.lifetime_signal_$.aborted) change$(optionsLiteral$(type$, sys_any_scalar_ref_union.adjust_value$(result$)))
        }}>{isRef$(ref$) ? <ReferenceCaption$ value$={ref$}/> : "Choose…"} <span aria-hidden>…</span></button>
    } else {
        const mode$ = type$.prototype instanceof md_temporal ? (type$ as typeof md_temporal).mode$ : undefined
        const input$ = mode$ === sys_temporal_kind.time$ ? "time" : mode$ === sys_temporal_kind.date$ ? "date" : mode$ ? "datetime-local" : "text"
        editor$ = <input aria-label={label$} type={input$} step={mode$ ? "0.001" : undefined}
            inputMode={type$.prototype instanceof md_number ? "decimal" : undefined} value={text$}
            onChange={event$ => change$({...literal$, text$: event$.currentTarget.value})}/>
    }
    return <span className={styles.editor}>
        {(types$.length > 1 || nullable$ || literal$.empty$) && selectOption$(label$ + " type", nullable$ || literal$.empty$ ? [...types$, null] : types$, literal$.empty$ ? null : type$,
            typeTitle$, t$ => change$(t$ ? optionsLiteral$(t$) : optionsLiteral$(type$, null)))}
        {!literal$.empty$ && editor$}
    </span>
}

export function renderValues(form$: FForm<typeof sys_ui_list_filter_values>) {
    const {Form$, createMaterializedItems_$, parameters$: {types$, values$, nullable$}} = form$
    const rows$ = new Tree(values$.map(literal$ => ({literal$: {...literal$}})))
    const {Values$} = createMaterializedItems_$(sys_ui_f_list_view<typeof rows$>)
    const {Column$} = createMaterializedItems_$(sys_ui_f_field)
    const {Bar$, Footer$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Add$, Delete$, Ok$, Cancel$} = createMaterializedItems_$(sys_ui_f_button)
    const syncDelete$ = () => { Delete$.enabled$ = !!Values$.current_data$ }
    form$.use$(Values$.path$.current_row$)(syncDelete$)
    const cell$: RuntimeTreeCell<{literal$: OptionsLiteral$}> = (use$, path$) => {
        const [data$, value$] = use$(path$, path$.literal$)
        const row$ = rows$.getById(data$.id)!
        return literalEditor$(form$, "List value", types$, value$, next$ => {
            row$.set(Object.keys({literal$: 1})[0], next$)
            Values$.update_$()
        }, nullable$)
    }
    return <Form$>
        <Bar$ hide_all_actions$><Add$ command$={command$("Add", () => {Values$.current_row$ = rows$.addLast({literal$: optionsLiteral$(types$[0])}); Values$.update_$(); syncDelete$()})}/>
            <Delete$ enabled$={!!rows$.firstRow} command$={command$("Delete", () => {const row$ = Values$.current_data$; if (row$) {const next$ = row$.nextRow ?? row$.prevRow; row$.delete(); Values$.current_row$ = next$; Values$.update_$(); syncDelete$()}})}/></Bar$>
        <Values$ class_name$={styles.values} data_path$={rows$} read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}>
            <Column$ title$="Value" custom_table_cell$={cell$}/></Values$>
        <Footer$ hide_all_actions$ class_name$={styles.footer}><Ok$ default_button$ command$={command$("OK", () => form$.close$([...rows$].map(r$ => r$.literal$)))}/>
            <Cancel$ command$={command$("Cancel", () => form$.close$())}/></Footer$>
    </Form$>
}

type Condition$ = Extract<OptionsEntry$, {kind$: "condition"}>
function valueCell$(owner$: RuntimeForm<any>, entry$: Condition$, fields$: readonly OptionsField$[], update$: (entry$: Condition$) => void) {
    const shape$ = comparisonShape$(entry$.comparison$), types$ = literalTypes$(entry$.field$, entry$.comparison$)
    if (shape$ === "none") return null
    const values$ = entry$.values$
    if (shape$ === "list") return <button type="button" aria-label="Edit value list" className={styles.reference} onClick={async () => {
        const result$ = await sys_ui_list_filter_values.open_$({...referenceWindow$(owner$), title$: "Value list", types$, values$, nullable$: entry$.field$.nullable$})
        if (Array.isArray(result$) && !owner$.lifetime_signal_$.aborted) update$({...entry$, values$: result$})
    }}>{values$.length ? values$.map((v$, i$) => <Fragment key={i$}>{i$ > 0 && ", "}
        {v$.empty$ ? "Empty value" : isRef$(v$.ref$) ? <ReferenceCaption$ value$={v$.ref$}/> : v$.text$}</Fragment>) : "Value list"} <span aria-hidden>…</span></button>
    const hierarchy$ = entry$.comparison$ === q_comparison.in_hierarchy$ || entry$.comparison$ === q_comparison.not_in_hierarchy$
    const editor$ = (index$: number, label$: string) => literalEditor$(owner$, label$, shape$ === "range" && index$ === 1 ? [values$[0].type$] : types$,
        values$[index$], next$ => {
            const updated$ = [...values$]
            updated$[index$] = next$
            if (shape$ === "range" && next$.type$ !== values$[0].type$) updated$[1] = optionsLiteral$(next$.type$)
            update$({...entry$, values$: updated$})
        }, entry$.field$.nullable$ && nullableComparison$(entry$.comparison$), hierarchy$)
    if (shape$ === "range") return <span className={styles.range}>{editor$(0, "Lower bound")}<span aria-hidden>–</span>{editor$(1, "Upper bound")}</span>
    if (hierarchy$) return editor$(0,"Parent")
    const compatible$ = fields$.filter(f$ => compatibleRightFields$(entry$.field$, f$, entry$.comparison$))
    return <span className={styles.operand}>
        {entry$.operand$ === "field" ? selectOption$("Right field", compatible$, entry$.right$, f$ => f$.title$, right$ => update$({...entry$, right$})) : editor$(0, "Value")}
        {compatible$.length > 0 && <button type="button" className={styles.operandMode} aria-label="Compare with another field" aria-pressed={entry$.operand$ === "field"}
            title={entry$.operand$ === "field" ? "Use a value" : "Compare with another field"} onClick={() => update$({...entry$,operand$: entry$.operand$ === "value" ? "field" : "value"})}>ƒ</button>}
    </span>
}

function RuleFormat$({draft$, rule$}: {draft$: ListOptionsDraft$; rule$: q_conditional_appearance_item}) {
    const [styleCode$, select$] = useState(rule$.appearance$.named_style$?.code$)
    const legacy$ = !!(rule$.appearance$.css_text$ || rule$.appearance$.class_name$ || rule$.appearance$.items$.length)
    return <div className={styles.ruleDetails}>
        <label>Description<input defaultValue={rule$.presentation$} onChange={e$ => {rule$.presentation$ = e$.currentTarget.value}}/></label>
        <label>Style<select aria-label="Style" value={styleCode$ ?? ""} onChange={e$ => {
            const next$ = draft$.styles$.find(s$ => s$.code$ === Number(e$.currentTarget.value))
            if (!next$) return
            rule$.appearance$.set_style$(next$); select$(next$.code$)
        }}><option value="" disabled>{legacy$ ? "Custom appearance from code" : "Choose a style…"}</option>
            {draft$.styles$.map(s$ => <option key={s$.code$} value={s$.code$} className={s$.class_name$}>{metadataPresentation$(s$)}</option>)}</select></label>
        {styleCode$ && <span aria-label="Style sample" className={rule$.appearance$.named_style$?.class_name$}>42.00</span>}
        {!draft$.styles$.length && <p>Define a style in the configurator to select it here.</p>}
    </div>
}

function RuleTargets$({draft$, rule$}: {draft$: ListOptionsDraft$; rule$: q_conditional_appearance_item}) {
    const fields$ = rule$.fields$.items$
    const [, refresh$] = useState(0)
    return <fieldset className={styles.ruleDetails}><legend>Formatted fields</legend>
        <p>Leave the list unchecked to format the entire row.</p>
        {draft$.targetFields$.map(f$ => {
            const target$ = [...fields$].find(t$ => qFieldKey$(t$.field$) === f$.key$)
            return <label key={f$.key$}><input type="checkbox" checked={!!target$?.use$} onChange={e$ => {
                if (e$.currentTarget.checked) {
                    if (target$) target$.use$ = true
                    else fields$.addLast({use$: true, field$: f$.path$})
                } else target$?.delete()
                refresh$(v$ => v$ + 1)
            }}/>{f$.title$}</label>
        })}
    </fieldset>
}

function appearanceRules$(form$: FForm<typeof sys_ui_list_options>, draft$: ListOptionsDraft$) {
    const rows$ = draft$.appearance$.items$
    const {RulesGrid$} = form$.createMaterializedItems_$(sys_ui_f_tree_view<typeof rows$>)
    const {RulesBar$} = form$.createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {AddRule$, EditRule$, DeleteRule$, RuleUp$, RuleDown$} = form$.createMaterializedItems_$(sys_ui_f_button)
    const {RuleUse$, RuleDescription$, RuleStyle$, RuleFields$} = form$.createMaterializedItems_$(sys_ui_f_field)
    const sync$ = () => {
        const row$ = RulesGrid$.current_data$
        const editable$ = !!row$ && !draft$.appearanceLocked$ && !draft$.ruleLocked$(row$.item$)
        EditRule$.enabled$ = DeleteRule$.enabled$ = editable$
        RuleUp$.enabled$ = editable$ && !!row$?.prevRow
        RuleDown$.enabled$ = editable$ && !!row$?.nextRow
    }
    const focus$ = (row$?: typeof rows$.firstRow) => {
        RulesGrid$.current_row$ = row$
        RulesGrid$.update_$()
        sync$()
    }
    const edit$ = async (row$?: typeof rows$.firstRow) => {
        if (draft$.appearanceLocked$ || row$ && draft$.ruleLocked$(row$.item$)) return
        const rule$ = q_conditional_appearance_item.adjust_value$(row$ ? row$.item$.toJSON("0") as MdJsonInstance<q_conditional_appearance_item> : {use$: true}, draft$.root$)
        const child$ = new ListOptionsDraft$(draft$.view$, draft$.titles$, rule$.filter$, draft$.root$)
        const result$ = await sys_ui_list_options.open_$({...referenceWindow$(form$), title$: "Conditional appearance rule",
            draft$: child$, rule$, apply$: async (changes$: OptionsChanges$) => {if (changes$.filter$) rule$.filter$ = changes$.filter$}})
        if (!result$ || form$.lifetime_signal_$.aborted) return
        if (row$) row$.item$ = rule$
        else row$ = rows$.addLast({item$: rule$})
        draft$.appearanceChanged$ = true
        focus$(row$)
    }
    const move$ = (step$: number) => {
        const row$ = RulesGrid$.current_data$
        if (!row$ || draft$.ruleLocked$(row$.item$)) return
        row$.move(step$)
        draft$.appearanceChanged$ = true
        focus$(row$)
    }
    const remove$ = () => {
        const row$ = RulesGrid$.current_data$
        if (!row$ || draft$.ruleLocked$(row$.item$)) return
        const next$ = row$.nextRow ?? row$.prevRow
        row$.delete()
        draft$.appearanceChanged$ = true
        focus$(next$)
    }
    const cell$ = (render$: (rule$: q_conditional_appearance_item) => ReactNode): RuntimeTreeCell<{item$: q_conditional_appearance_item}> =>
        (use$, path$) => render$(use$(path$.item$)[0])
    RulesGrid$.select_on_enter_$ = true
    form$.use$(RulesGrid$.path$.current_row$)(sync$)
    sync$()
    return <><RulesBar$ visible$={!draft$.appearanceLocked$} hide_all_actions$ auto_fill$={false}>
        <AddRule$ enabled$={!draft$.appearanceLocked$} command$={command$("Add rule", () => edit$())}/>
        <EditRule$ command$={command$("Edit rule", () => edit$(RulesGrid$.current_data$))}/>
        <DeleteRule$ command$={command$("Delete rule", remove$)}/>
        <RuleUp$ tooltip$="Move rule up" command$={command$("Move rule up", () => move$(-1))}/>
        <RuleDown$ tooltip$="Move rule down" command$={command$("Move rule down", () => move$(1))}/>
    </RulesBar$><RulesGrid$ class_name$={styles.grid} title$="Conditional appearance rules" data_path$={rows$} read_only$ current_row$={rows$.firstRow}
        row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} representation$={ui_enum_table_representation.list$}
        on_selection$={event$ => {event$.standard_processing$ = false; void edit$(RulesGrid$.current_data$)}}>
        <RuleUse$ title$="Use" width$={4} custom_table_cell$={cell$(rule$ => <input type="checkbox" aria-label="Enable rule"
            disabled={draft$.ruleLocked$(rule$)} checked={rule$.use$} onDoubleClick={e$ => e$.stopPropagation()}
            onChange={e$ => {rule$.use$ = e$.currentTarget.checked; draft$.appearanceChanged$ = true; RulesGrid$.update_$()}}/>)}/>
        <RuleDescription$ title$="Description" width$={20} horizontal_stretch$ custom_table_cell$={cell$(rule$ => rule$.presentation$ || "Appearance rule")}/>
        <RuleStyle$ title$="Style" width$={12} custom_table_cell$={cell$(rule$ => rule$.appearance$.named_style$ ? metadataPresentation$(rule$.appearance$.named_style$) : "Custom")}/>
        <RuleFields$ title$="Formatted fields" width$={15} horizontal_stretch$ custom_table_cell$={cell$(rule$ => {
            const fields$ = [...rule$.fields$.items$].filter(target$ => target$.use$)
            return fields$.length ? fields$.map(target$ => draft$.targetFields$.find(field$ => field$.key$ === qFieldKey$(target$.field$))?.title$ || qFieldKey$(target$.field$)).join(", ") : "Entire row"
        })}/>
    </RulesGrid$></>
}

export function renderOptions(form$: FForm<typeof sys_ui_list_options>) {
    const {Form$, createMaterializedItems_$, parameters$: {draft$, apply$, rule$}} = form$
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const pages$ = createMaterializedItems_$(sys_ui_f_group_page), groups$ = createMaterializedItems_$(sys_ui_f_group_usual)
    const bars$ = createMaterializedItems_$(sys_ui_f_group_command_bar), buttons$ = createMaterializedItems_$(sys_ui_f_button)
    const columns$ = createMaterializedItems_$(sys_ui_f_field)
    const {Message$} = createMaterializedItems_$(Decoration)
    const {Appearance$} = pages$, {Footer$} = bars$, {Finish$, Cancel$} = buttons$
    const {Hierarchy$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    form$.use_source_hierarchy$ = draft$.sourceHierarchy$ === true
    const report$ = (error$?: unknown) => {Message$.title$ = error$ instanceof Error ? error$.message : String(error$ ?? ""); Message$.visible$ = !!error$}
    const page$ = (page$: ListOptionsPage$, title$: string) => {
        const fields$ = draft$.fields$[page$], rows$ = draft$.rows$[page$], locked$ = draft$.readOnly$[page$]
        const available$ = new Tree(fields$.map(field$ => ({title$: field$.title$, field$})))
        const Available$ = createMaterializedItems_$(sys_ui_f_tree_view<typeof available$>)[page$+"Fields$"]
        const Grid$ = createMaterializedItems_$(sys_ui_f_tree_view<typeof rows$>)[page$+"Grid$"]
        const Page$ = pages$[page$+"Page$"], Split$ = groups$[page$+"Split$"], Left$ = groups$[page$+"Left$"], Right$ = groups$[page$+"Right$"]
        const LeftBar$ = bars$[page$+"LeftBar$"], RightBar$ = bars$[page$+"RightBar$"]
        const Select$ = buttons$[page$+"Select$"], Add$ = buttons$[page$+"Add$"], Delete$ = buttons$[page$+"Delete$"], Group$ = buttons$[page$+"Group$"]
        const Up$ = buttons$[page$+"MoveUp$"], Down$ = buttons$[page$+"MoveDown$"]
        const Name$ = columns$[page$+"Name$"], Field$ = columns$[page$+"Field$"]
        const Enabled$ = createMaterializedItems_$(sys_ui_f_field_label)[page$+"Enabled$"]
        const Comparison$ = columns$[page$+"Comparison$"], Value$ = columns$[page$+"Value$"]
        const selection$ = new Set<Row<OptionsRow$>>()
        let anchor$: Row<OptionsRow$> | undefined
        const selected$ = () => selection$.size > 1 ? [...selection$].filter(r$ => rows$.getById(r$.id)) : Grid$.current_data$ ? [Grid$.current_data$] : []
        const blocked$ = () => locked$ || (page$ === "group" && (form$.use_source_hierarchy$ || !fields$.length))
        const editableRow$ = () => !blocked$() && !!Grid$.current_data$ && Grid$.current_data$.entry$.kind$ !== "root"
        const Ungroup$ = buttons$[page$+"Ungroup$"]
        const syncCommands$ = () => {
            const row$ = Grid$.current_data$
            if (page$ === "group") {
                Available$.enabled$ = Grid$.enabled$ = !blocked$()
                Select$.enabled$ = Add$.enabled$ = !blocked$()
            }
            Delete$.enabled$ = editableRow$()
            Up$.enabled$ = editableRow$() && !!row$?.prevRow
            Down$.enabled$ = editableRow$() && !!row$?.nextRow
            if (page$ === "filter") Ungroup$.enabled$ = !locked$ && row$?.entry$.kind$ === "logical"
        }
        const detailed$ = () => page$ !== "filter" || !!rows$.firstRow?.children.length
        const syncColumns$ = () => {
            if (page$ !== "filter") return
            Field$.title$ = detailed$() ? "Left value" : "Presentation"
            Comparison$.visible$ = Value$.visible$ = detailed$()
        }
        const focus$ = (row$?: Row<OptionsRow$>) => {
            selection$.clear()
            if (row$) {selection$.add(row$); Grid$.current_row$ = row$}
            syncColumns$()
            syncCommands$()
            Grid$.update_$()
        }
        const add$ = () => {
            if (blocked$()) return
            const field$ = Available$.current_data$?.field$ ?? fields$[0]
            if (field$) focus$(draft$.add$(page$, field$, Grid$.current_data$))
        }
        const move$ = (distance$: number) => {
            const row$ = Grid$.current_data$
            if (!row$ || blocked$() || row$.entry$.kind$ === "root") return
            row$.move(distance$); draft$.changed$.add(page$); focus$(row$)
        }
        type Cell$ = (entry$: OptionsEntry$, update$: (entry$: OptionsEntry$) => void) => ReactNode
        const cell$ = (render$: Cell$): RuntimeTreeCell<OptionsRow$> => (use$, path$) => {
            const [data$, entry$] = use$(path$, path$.entry$)
            if (page$ === "group") use$(form$.path_$.use_source_hierarchy$)
            return <fieldset className={styles.cell} disabled={blocked$()}>{render$(entry$, next$ => {
                const row$ = rows$.getById(data$.id)
                if (!row$ || blocked$()) return
                row$.set(Object.keys({entry$: 1})[0], next$)
                draft$.changed$.add(page$); report$(); Grid$.update_$()
            })}</fieldset>
        }
        const fieldCell$: Cell$ = (e$, change$) => {
            if (e$.kind$ === "root") return "Filter"
            if (e$.kind$ === "logical") {
                const {and_group$, or_group$, not_group$} = q_filter_items_group_type
                return selectOption$("Logical operator", [and_group$,or_group$,not_group$], e$.logical$, v$ => v$ === or_group$ ? "OR group" : v$ === not_group$ ? "NOT group" : "AND group",
                    logical$ => change$({...e$, logical$}))
            }
            const choices$ = page$ === "filter" ? fields$ : fields$.filter(f$ => e$.field$ === f$ || !rows$.find(r$ => (r$.entry$.kind$ === "order" || r$.entry$.kind$ === "group") && r$.entry$.field$ === f$))
            return selectOption$("Field", choices$, e$.field$, f$ => f$.title$, field$ => change$(e$.kind$ === "condition" ?
                {kind$: "condition", enabled$: e$.enabled$, field$, operand$: "value", comparison$: defaultComparison$(field$), values$: [optionsLiteral$(field$.types$[0])]} : {...e$,field$}))
        }
        const comparisonCell$: Cell$ = (e$, change$) => {
            if (e$.kind$ === "order") return selectOption$("Sort direction", [false,true], e$.descending$, v$ => v$ ? "Descending" : "Ascending", descending$ => change$({...e$,descending$}))
            if (e$.kind$ !== "condition") return null
            return selectOption$("Comparison", fieldComparisons$(e$.field$).filter(c$ => !rule$ || (c$ !== q_comparison.in_hierarchy$ && c$ !== q_comparison.not_in_hierarchy$)), e$.comparison$, c$ => c$ === "between" ? "Between" : String(c$), comparison$ => {
                const allowed$ = literalTypes$(e$.field$, comparison$)
                const first$ = e$.values$.find(v$ => allowed$.includes(v$.type$) && (!v$.empty$ || nullableComparison$(comparison$))) ?? optionsLiteral$(allowed$[0])
                const shape$ = comparisonShape$(comparison$)
                const values$ = shape$ === "range" ? [first$, e$.values$[1]?.type$ === first$.type$ ? e$.values$[1] : {...first$}] :
                    shape$ === "list" ? e$.values$.filter(v$ => allowed$.includes(v$.type$) && (v$.empty$ || v$.text$ !== "" || v$.ref$)) : [first$]
                change$({...e$, comparison$, operand$: shape$ === "single" && comparison$ !== q_comparison.in_hierarchy$ && comparison$ !== q_comparison.not_in_hierarchy$ ? e$.operand$ : "value", values$})
            })
        }
        Available$.select_on_enter_$ = true
        form$.use$(Grid$.path$.current_row$)(syncCommands$)
        return <Page$ key={page$} title$={title$} class_name$={styles.page} representation$={ui_enum_button_representation.picture_and_text$}
            picture$={sys_ui_picture.adjust_value$({icon$: page$ === "filter" ? filterIcon : page$ === "order" ? orderIcon : groupingIcon})}>
            {page$ === "group" && <Hierarchy$ title$="Use source hierarchy" data_path$={form$.path_$.use_source_hierarchy$}
                enabled$={draft$.sourceHierarchy$ !== undefined && !locked$} on_change$={syncCommands$}/>}
            <Split$ class_name$={styles.split}>
            <Left$ class_name$={styles.pane}><LeftBar$ visible$={!locked$} hide_all_actions$ auto_fill$={false}><Select$ enabled$={!blocked$() && !!fields$.length} command$={command$("Select", add$)}/></LeftBar$>
                <Available$ class_name$={styles.available} enabled$={page$ !== "group" || !blocked$()} data_path$={available$} read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}
                    on_selection$={event$ => {event$.standard_processing$ = false; add$()}}>
                    <Name$ title$="Available fields" data_path$={Available$.rowPath_$.title$}/>
                </Available$></Left$>
            <Right$ class_name$={styles.pane}><RightBar$ visible$={!locked$} hide_all_actions$={page$ !== "filter"} all_actions_text$="More actions" auto_fill$={false}>
                <Add$ enabled$={!blocked$() && !!fields$.length} command$={command$(page$ === "filter" ? "Add new item" : page$ === "order" ? "Add new order item" : "Add", add$)}/>
                {page$ === "filter" && <Group$ enabled$={!locked$} command$={command$("Group conditions", () => {
                    try {focus$(draft$.group$(selected$()))} catch (e$) {report$(e$)}
                })}/>}
                <Delete$ enabled$={editableRow$()} command$={command$("Delete", () => {
                    if (blocked$()) return
                    const rowsToDelete$ = selected$().filter(r$ => r$.entry$.kind$ !== "root")
                    if (!rowsToDelete$.length) return
                    const next$ = rowsToDelete$[0].prevRow ?? rowsToDelete$[0].parentRow
                    for (const row$ of rowsToDelete$) row$.delete()
                    draft$.changed$.add(page$); focus$(next$ && rows$.getById(next$.id))
                })}/>
                <Up$ enabled$={editableRow$() && !!Grid$.current_data$?.prevRow} tooltip$="Move up" command$={command$("↑", () => move$(-1))}/>
                <Down$ enabled$={editableRow$() && !!Grid$.current_data$?.nextRow} tooltip$="Move down" command$={command$("↓", () => move$(1))}/>
                {page$ === "filter" && <Ungroup$ enabled$={!locked$ && Grid$.current_data$?.entry$.kind$ === "logical"} command$={command$("Ungroup conditions", () => {
                    const row$ = Grid$.current_data$
                    if (row$?.entry$.kind$ === "logical") focus$(draft$.ungroup$(row$))
                }, true)}/>}
            </RightBar$>
            <Grid$ class_name$={styles.grid} enabled$={page$ !== "group" || !blocked$()} data_path$={rows$} initial_tree_view_level$={-1} representation$={page$ === "filter" ? ui_enum_table_representation.tree$ : ui_enum_table_representation.list$}
                read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} tr_props$={(use$, path$) => {
                    const [current$] = use$(path$), row$ = rows$.getById(current$.id)!
                    return {"aria-selected": selection$.has(row$) || Grid$.current_data$ === row$, onPointerDownCapture: event$ => {
                        if (!event$.ctrlKey && !event$.metaKey) selection$.clear()
                        if (event$.shiftKey && anchor$ && anchor$.parentRow === row$.parentRow) {
                            const lo$ = Math.min(anchor$.getIndex(), row$.getIndex()), hi$ = Math.max(anchor$.getIndex(), row$.getIndex())
                            for (const sibling$ of row$.parentRow?.children ?? rows$) if (sibling$.getIndex() >= lo$ && sibling$.getIndex() <= hi$) selection$.add(sibling$)
                        } else {
                            if (selection$.has(row$)) selection$.delete(row$); else selection$.add(row$)
                            anchor$ = row$
                        }
                        Grid$.current_row$ = row$
                    }, onClick: () => {
                        if (!form$.lifetime_signal_$.aborted) Grid$.update_$()
                    }}
                }}>
                <Enabled$ title$="✓" width$={2} auto_max_width$={false} max_width$={2} horizontal_stretch$={false} custom_table_cell$={cell$((e$, change$) => e$.kind$ !== "root" &&
                    <input type="checkbox" aria-label="Enabled" checked={e$.enabled$} onChange={event$ => change$({...e$,enabled$: event$.currentTarget.checked})}/>)}/>
                <Field$ title$={page$ === "group" ? "Grouped fields" : page$ === "order" ? "Field" : detailed$() ? "Left value" : "Presentation"} width$={13} horizontal_stretch$ custom_table_cell$={cell$(fieldCell$)}/>
                {page$ !== "group" && <Comparison$ title$={page$ === "order" ? "Sort direction" : "Comparison type"} visible$={detailed$()} width$={12} custom_table_cell$={cell$(comparisonCell$)}/>}
                {page$ === "filter" && <Value$ title$="Value" visible$={detailed$()} width$={20} horizontal_stretch$ custom_table_cell$={cell$((e$, change$) => e$.kind$ === "condition" && valueCell$(form$, e$, fields$, change$))}/>}
            </Grid$></Right$>
        </Split$></Page$>
    }
    const {FormatContent$, TargetsContent$} = createMaterializedItems_$(AppearancePanel)
    const {Format$, Targets$} = pages$
    let applying$ = false
    const finish$ = async () => {
        if (applying$ || await form$.finish_input_validation_$() === false) return
        applying$ = true; Finish$.enabled$ = false
        try {
            if (rule$ && !rule$.appearance$.named_style$ && !rule$.appearance$.css_text$ && !rule$.appearance$.class_name$ && !rule$.appearance$.items$.length)
                throw new Error("Choose a style.")
            const changes$ = draft$.build$(form$.use_source_hierarchy$)
            if (Object.keys(changes$).length) await apply$(changes$)
            form$.close$(true, {skip_before_close$: true})
        } catch (error$) {report$(error$)} finally {applying$ = false; Finish$.enabled$ = true}
    }
    return <Form$><Pages$ class_name$={styles.pages} show_titles$>
        {rule$ ? <Format$ title$="Format"><FormatContent$ content$={() => <RuleFormat$ draft$={draft$} rule$={rule$}/>}/></Format$> : undefined}
        {page$("filter", rule$ ? "Condition" : "Filter")}
        {rule$ ? <Targets$ title$="Formatted fields"><TargetsContent$ content$={() => <RuleTargets$ draft$={draft$} rule$={rule$}/>}/></Targets$> : page$("order", "Order")}
        {!rule$ && <Appearance$ title$="Conditional appearance" class_name$={styles.page} representation$={ui_enum_button_representation.picture_and_text$}
            picture$={sys_ui_picture.adjust_value$({icon$: appearanceIcon})}>{appearanceRules$(form$, draft$)}</Appearance$>}
        {!rule$ && page$("group", "Grouping")}
    </Pages$><Message$ visible$={false}/><Footer$ hide_all_actions$ class_name$={styles.footer}>
        <Finish$ default_button$ command$={command$(rule$ ? "OK" : "Finish editing", finish$)}/>
        <Cancel$ command$={command$("Cancel", () => form$.close$(undefined, {skip_before_close$: true}))}/>
    </Footer$></Form$>
}
