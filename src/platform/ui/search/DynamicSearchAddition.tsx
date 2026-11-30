import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import magnify from "@iconify-icons/mdi/magnify"
import {qFieldKey$, qFieldPathIds$} from "src/platform/query/dynamic-view-settings-context"
import {useEffect, useLayoutEffect, useId, useRef, useState} from "react"
import {createPortal} from "react-dom"
import type {sys_ui_addon} from "src/platform/ui/model/ui-items"
import {ui_enum_form_item_addition_type} from "src/platform/ui/model/ui-enums"
import {q_search_condition, q_search_method} from "src/platform/query/dynamic-view"
import {searchFieldTypes$, type DynamicSearchController$} from "src/platform/ui/search/search-contract"
import {md_number, md_persistent, md_boolean, md_temporal, sys_number_mode, sys_temporal_kind, type Md_persistent, type Md_root} from "src/platform/metadata/metadata"
import {isRef$} from "src/platform/runtime/impl-ref"
import {parseNumberFormat$} from "src/platform/core/format"
import {parseSearchValue$, searchValueText$} from "src/platform/ui/search/search-value"
import {TemporalInput} from "src/platform/ui/field/field-input/temporal-input"
import {NumberInput} from "src/platform/ui/field/field-input/number-input"
import styles from "src/platform/ui/search/search.module.css"
import buttonStyles from "src/platform/ui/common/buttons.module.css"
import {OperationMessages$} from "src/platform/ui/form/OperationMessage"
import {createScalarInputInteraction$} from "src/platform/ui/common/scalar-input-interaction"
import {searchPressTarget$} from "src/platform/ui/search/search-interaction"
import {CorpSubMenu} from "src/platform/ui/common/CorpSubMenu"
import {RegisteredMenuButton$} from "src/platform/ui/common/useCorpSubMenu"
import type {UiMenuInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction"
import type {UiSearchActionsInteraction$, UiSearchEditorInteraction$} from "src/platform/ui/contracts/ui-interaction"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"

function sameSearchField$(left$: readonly number[], right$: readonly number[]) {
    return left$.length === right$.length && left$.every((part$, index$) => part$ === right$[index$])
}

function SearchValueInput$({type$, text$, label$, disabled$, input_ref$, select_ref$, change$, key_down$, composition$}: {
    type$?: Md_root | null; text$: string; label$: string; disabled$?: boolean;
    input_ref$(element$: HTMLInputElement | null): void; select_ref$?(element$: HTMLSelectElement | null): void;
    change$(text$: string, apply$?: boolean): void; key_down$?: React.KeyboardEventHandler<HTMLElement>;
    composition$?: {start$(): void; end$(text$: string): void; active$: boolean};
}) {
    if (type$?.prototype instanceof md_boolean) return <select aria-label={label$} disabled={disabled$} ref={select_ref$} value={text$}
        onKeyDown={key_down$} onChange={event$ => change$(event$.target.value)}><option value="">No search value</option><option value="false">No</option><option value="true">Yes</option></select>
    if (type$?.prototype instanceof md_number) {
        const number$ = type$ as typeof md_number
        return <NumberInput placeholder="Search (Ctrl+F)" aria-label={label$} disabled={disabled$} input_ref$={input_ref$} value$={text$} dirty$ preserve_draft$
            digit_count$={number$.digit_count$ || 10} precision$={number$.digit_count$ ? number$.precision$ : 0} unsigned$={number$.mode$ === sys_number_mode.unsigned$}
            {...parseNumberFormat$(number$.edit_format$)} on_change$={text$=>change$(text$,!composition$?.active$)} on_key_down$={key_down$}
            onCompositionStart={composition$?.start$} onCompositionEnd={event$=>composition$?.end$(event$.currentTarget.value)}/>
    }
    if (type$?.prototype instanceof md_temporal) {
        const temporal$ = type$ as typeof md_temporal
        let value$ = temporal$.empty_value_$!
        try { const parsed$ = parseSearchValue$(text$,type$); if (parsed$ instanceof Date) value$ = temporal$.adjust_value$(parsed$) } catch { /* Keep the last draft visible. */ }
        return <TemporalInput type$={temporal$} value$={value$} edit_text$={text$} show_picker$ placeholder="Search (Ctrl+F)" aria-label={label$} disabled={disabled$}
            input_ref$={input_ref$} on_change$={text$=>change$(text$,!composition$?.active$)} onKeyDown={key_down$}
            onCompositionStart={composition$?.start$} onCompositionEnd={event$=>composition$?.end$(event$.currentTarget.value)}/>
    }
    return <input ref={input_ref$} type="search" autoComplete="off" aria-label={label$} placeholder="Search (Ctrl+F)" disabled={disabled$} value={text$}
        onCompositionStart={composition$?.start$} onCompositionEnd={event$ => composition$?.end$(event$.currentTarget.value)}
        onChange={event$ => change$(event$.target.value, !composition$?.active$ && !(event$.nativeEvent instanceof InputEvent && event$.nativeEvent.isComposing))}
        onKeyDown={key_down$}/>
}

export function DynamicSearchEditor$({controller$}: {controller$: DynamicSearchController$}) {
    const state$ = controller$.search_state_$
    const editor$ = state$.editor$
    const textRef$ = useRef<HTMLInputElement | HTMLSelectElement>(null)
    const methodGroup$ = useId()
    const fieldRef$ = useRef<HTMLSelectElement>(null), familyRef$ = useRef<HTMLSelectElement>(null), typeRef$ = useRef<HTMLSelectElement>(null), referenceRef$ = useRef<HTMLSelectElement>(null)
    const findRef$ = useRef<HTMLButtonElement>(null), cancelRef$ = useRef<HTMLButtonElement>(null), chooseRef$ = useRef<HTMLButtonElement>(null), emptyRef$ = useRef<HTMLButtonElement>(null)
    const methodsRef$ = useRef(new Map<q_search_method, HTMLInputElement>())
    useEffect(() => { textRef$.current?.focus() }, [state$.editor_family$,state$.editor_type$])
    const field$ = controller$.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(editor$.field$))
    const textMethods$ = state$.editor_family$ === "string"
    const families$ = [...new Set(field$?.families$.flatMap(family$ => family$ === "reference" ? ["reference", "string"] : [family$]))]
    const types$ = field$ ? searchFieldTypes$(field$) : []
    const concreteType$ = state$.editor_type$
    const familyTypes$ = types$.filter(type$ => state$.editor_family$ === "number" ? type$.prototype instanceof md_number : state$.editor_family$ === "date" ? type$.prototype instanceof md_temporal : state$.editor_family$ === "boolean" ? type$.prototype instanceof md_boolean : false)
    const referenceTypes$ = types$.filter((type$): type$ is Md_root & Md_persistent => type$.prototype instanceof md_persistent)
    const referenceType$ = referenceTypes$.find(type$ => isRef$(editor$.value$) && Object.is(type$, editor$.value$.metadata_$))
    function selectMethod$(method$: q_search_method) { state$.editor$ = q_search_condition.adjust_value$({...editor$.as_input_$(), method$: method$}) }
    useLayoutEffect(()=>{
        let live$=true
        let result$: ReturnType<UiSearchEditorInteraction$["get_result_$"]>
        const current$=()=>live$ && state$.editor_open$ && state$.editor$===editor$ && controller$.search_action_allowed_$()
        const target$=(element$:HTMLElement|null|undefined,action$:(signal$:AbortSignal)=>boolean|Promise<boolean>)=>searchPressTarget$(element$,current$,action$)
        const scalar$=textRef$.current instanceof HTMLInputElement && state$.editor_family$!=="reference" ? createScalarInputInteraction$({
            element_$:()=>textRef$.current instanceof HTMLInputElement?textRef$.current:null,allowed_$:current$,enter_$:current$=>current$(),
            edit_$:text$=>{state$.editor_text$=text$;return true},commit_$:current$=>current$()}) : undefined
        const registration$:UiSearchEditorInteraction$={
            get_field_$:path$=>controller$.search_fields_$.some(field$=>sameSearchField$(field$.path$,path$))?target$(fieldRef$.current,()=>{controller$.select_search_editor_field_$(path$);return true}):undefined,
            get_family_$:family$=>families$.includes(family$ as typeof families$[number])?target$(familyRef$.current,()=>{controller$.select_search_editor_family_$(family$);return true}):undefined,
            get_type_$:type$=>types$.includes(type$)?target$(type$.prototype instanceof md_persistent?referenceRef$.current:typeRef$.current,()=>{controller$.select_search_editor_type_$(type$);return true}):undefined,
            get_method_$:method$=>target$(methodsRef$.current.get(method$),()=>{selectMethod$(method$);return true}),
            get_boolean_$:value$=>textRef$.current instanceof HTMLSelectElement?target$(textRef$.current,()=>{state$.editor_text$=value$===undefined?"":String(value$);return true}):undefined,
            get_input_$:()=>current$()?scalar$?.controller$:undefined,
            get_choose_reference_$:()=>target$(chooseRef$.current,async signal$=>{await controller$.choose_search_reference_$(signal$);return !signal$.aborted}),
            get_empty_reference_$:()=>referenceType$?target$(emptyRef$.current,()=>{controller$.select_search_reference_type_$(referenceType$);return true}):undefined,
            get_find_$:()=>target$(findRef$.current,()=>{controller$.apply_search_editor_$();result$=state$.editor_open$?"validation":"applied";return result$==="applied"}),
            get_cancel_$:()=>target$(cancelRef$.current,()=>{controller$.close_search_editor_$();result$="cancelled";return true}),
            get_result_$:()=>result$ ?? (live$?undefined:"unavailable"),
        }
        controller$.search_editor_interaction_$=registration$
        return()=>{live$=false;scalar$?.dispose_$();if(controller$.search_editor_interaction_$===registration$)controller$.search_editor_interaction_$=undefined}
    },[controller$,editor$,state$.editor_family$,concreteType$])
    const host$=controller$.search_editor_host_$()
    return createPortal(<div role="dialog" aria-label="Advanced search" className={host$?`${styles.editor} ${styles.hostedEditor}`:styles.editor}
        onKeyDown={event$ => { if (event$.key === "Escape" && !event$.nativeEvent.isComposing) controller$.close_search_editor_$(); event$.stopPropagation() }}>
        <label>Search in<select ref={fieldRef$} aria-label="Advanced search column" value={qFieldKey$(editor$.field$)}
            onChange={event$ => {
                const selected$ = controller$.search_fields_$.find(field$ => qFieldKey$(field$.field$) === event$.target.value)!
                controller$.select_search_editor_field_$(selected$.field$)
            }}>
            {controller$.search_fields_$.map(field$ => <option key={qFieldKey$(field$.field$)} value={qFieldKey$(field$.field$)}>{field$.title$}</option>)}
        </select></label>
        {families$.length > 1 && <label>Value type<select ref={familyRef$} aria-label="Search value type" value={state$.editor_family$}
            onChange={event$ => controller$.select_search_editor_family_$(event$.target.value)}>{families$.map(family$ => <option key={family$} value={family$}>{family$ === "string" ? "Text" : family$ === "number" ? "Number" : family$ === "date" ? "Date" : family$ === "boolean" ? "Boolean" : "Reference"}</option>)}</select></label>}
        {state$.editor_family$ === "reference" && referenceTypes$.length > 1 && <label>Reference type
            <select ref={referenceRef$} aria-label="Search reference type" value={referenceType$?.code$}
                onChange={event$ => controller$.select_search_reference_type_$(referenceTypes$.find(type$ => String(type$.code$) === event$.target.value)!)}>
                {referenceTypes$.map(type$ => <option key={type$.code$} value={type$.code$}>{type$.description$}</option>)}
            </select></label>}
        {familyTypes$.length > 1 && <label>Concrete type<select ref={typeRef$} aria-label="Concrete search type" value={concreteType$?.code$ ?? ""}
            onChange={event$ => { const type$ = familyTypes$.find(type$ => String(type$.code$) === event$.target.value); if(type$)controller$.select_search_editor_type_$(type$) }}>
            <option value="">Choose a type</option>{familyTypes$.map(type$ => <option key={type$.code$} value={type$.code$}>{type$.description$}</option>)}</select></label>}
        <div className={styles.value} onKeyDown={event$ => {
            if (event$.key === "Enter" && event$.target instanceof HTMLInputElement && !event$.nativeEvent.isComposing) {
                event$.preventDefault(); controller$.apply_search_editor_$()
            }
        }}><label>Find{state$.editor_family$ === "reference" ? <input ref={element$ => { textRef$.current = element$ }}
            aria-label="Advanced search value" readOnly value={searchValueText$(editor$.value$)}/>
            : <SearchValueInput$ type$={state$.editor_family$ === "string" ? undefined : concreteType$} text$={state$.editor_text$} label$="Advanced search value"
                input_ref$={element$ => {textRef$.current = element$}} select_ref$={element$ => {textRef$.current = element$}}
                change$={text$ => {state$.editor_text$ = text$}}/>}</label>
            {state$.editor_family$ === "reference" && <div className={styles.actions}>
                <button ref={chooseRef$} type="button" onClick={() => void controller$.choose_search_reference_$()}>Choose from list…</button>
                <button ref={emptyRef$} type="button" onClick={() => referenceType$ && controller$.select_search_reference_type_$(referenceType$)}>Empty reference</button>
            </div>}
        </div>
        {state$.editor_family$ === "date" && <span>{(concreteType$ as typeof md_temporal | null)?.mode$ === sys_temporal_kind.time$ ? "Search the exact time (UTC)." : "Search the calendar day (UTC); the clock does not narrow the day."}</span>}
        <fieldset><legend>Match</legend>{[q_search_method.begins_with$, q_search_method.contains$, q_search_method.exact$]
            .filter(method$ => textMethods$ || method$ === q_search_method.exact$)
            .map(method$ => <label key={method$.ref$.ref_guid_$}>
                <input ref={element$=>{if(element$)methodsRef$.current.set(method$,element$);else methodsRef$.current.delete(method$)}} type="radio" name={methodGroup$} checked={editor$.method$.ref_guid_$ === method$.ref$.ref_guid_$}
                    onChange={() => selectMethod$(method$)}/>
                {method$.description$}
            </label>)}</fieldset>
        {!!controller$.search_messages_$.length && <div role="alert"><OperationMessages$ messages$={controller$.search_messages_$}/></div>}
        <div className={styles.actions}><button ref={findRef$} type="button" onClick={() => controller$.apply_search_editor_$()}>Find</button>
            <button ref={cancelRef$} type="button" onClick={() => controller$.close_search_editor_$()}>Cancel</button></div>
    </div>,host$ || document.body)
}

export function DynamicSearchAddition$({item$}: {item$: sys_ui_addon}) {
    const inputRef$ = useRef<HTMLInputElement>(null)
    const booleanRef$=useRef<HTMLSelectElement>(null), quickTypeRef$=useRef<HTMLSelectElement>(null), clearQuickRef$=useRef<HTMLButtonElement>(null)
    const columnRef$ = useRef<HTMLSelectElement>(null)
    const menuRef$ = useRef<UiMenuInteraction$|null>(null)
    const advancedRef$=useRef<HTMLButtonElement>(null), cancelAllRef$=useRef<HTMLButtonElement>(null), currentValueRef$=useRef<HTMLButtonElement>(null)
    const conditionsRef$=useRef(new Map<q_search_condition,HTMLButtonElement>()), removeRef$=useRef(new Map<q_search_condition,HTMLButtonElement>()), historyRef$=useRef(new Map<q_search_condition,HTMLButtonElement>())
    const [composing$, setComposing$] = useState(false)
    const owner$ = item$.owner$
    const controller$ = owner$?.search_controller_$
    useEffect(()=>{
        if(!controller$)return;
        const allowed$=()=>item$.enabled$!==false&&item$.visible$!==false&&controller$.search_action_allowed_$();
        const occurrence$=inputRef$.current?createScalarInputInteraction$({element_$:()=>inputRef$.current,allowed_$:allowed$,enter_$:current$=>current$(),edit_$:text$=>{controller$.set_search_text_$(text$);return true;},commit_$:current$=>current$()}):undefined;
        item$.search_interaction_$=occurrence$?.controller$;
        let live$=true;
        const field$={async select_$(path$:readonly number[],signal$:AbortSignal){const element$=columnRef$.current;if(!live$||signal$.aborted||!allowed$()||!element$||!uiElementAccessible$(element$))return false;element$.focus({preventScroll:true});controller$.select_search_field_$(path$);return !signal$.aborted;}};
        item$.search_field_interaction_$=field$;
        return ()=>{live$=false;occurrence$?.dispose_$();if(item$.search_interaction_$===occurrence$?.controller$)item$.search_interaction_$=undefined;if(item$.search_field_interaction_$===field$)item$.search_field_interaction_$=undefined;};
    },[item$,controller$,controller$?.search_state_$.quick_type$,controller$&&qFieldPathIds$(controller$.search_state_$.selected$).join('/')]);
    useLayoutEffect(()=>{
        if(!controller$)return
        let live$=true
        const allowed$=()=>live$&&item$.enabled$!==false&&item$.visible$!==false&&controller$.search_action_allowed_$()
        const target$=(element$:HTMLElement|null|undefined,action$:()=>void,guard$:()=>boolean=()=>true)=>searchPressTarget$(element$,()=>allowed$()&&guard$(),()=>{action$();return true})
        const applied$=(path$:readonly number[])=>[...controller$.search_state_$.applied$.conditions$.iterate()].find(condition$=>sameSearchField$(qFieldPathIds$(condition$.field$),path$))
        const registration$:UiSearchActionsInteraction$={
            get_type_$:type$=>target$(quickTypeRef$.current,()=>controller$.select_search_type_$(type$),()=>{const field$=controller$.search_fields_$.find(field$=>sameSearchField$(field$.path$,qFieldPathIds$(controller$.search_state_$.selected$)));return !!field$&&searchFieldTypes$(field$).includes(type$)}),
            get_boolean_$:value$=>target$(booleanRef$.current,()=>controller$.set_search_text_$(value$===undefined?"":String(value$)),()=>controller$.search_state_$.quick_type$?.prototype instanceof md_boolean),
            get_clear_quick_$:()=>target$(clearQuickRef$.current,()=>controller$.set_search_text_$("")),
            get_menu_$:()=>target$(menuRef$.current?.trigger$,()=>menuRef$.current?.open_$()),
            get_advanced_$:()=>target$(advancedRef$.current,()=>{closeMenu$();controller$.open_search_editor_$()}),
            get_cancel_all_$:()=>target$(cancelAllRef$.current,()=>{closeMenu$();controller$.cancel_search_$()}),
            get_current_value_$:()=>target$(currentValueRef$.current,()=>{closeMenu$();controller$.search_current_value_$()}),
            get_condition_$:path$=>{const condition$=applied$(path$);return condition$?target$(conditionsRef$.current.get(condition$),()=>controller$.open_search_editor_$(condition$),()=>applied$(path$)===condition$):undefined},
            get_remove_$:path$=>{const condition$=applied$(path$);return condition$?target$(removeRef$.current.get(condition$),()=>controller$.remove_search_condition_$(condition$),()=>applied$(path$)===condition$):undefined},
            get_history_$:condition$=>target$(historyRef$.current.get(condition$),()=>{closeMenu$();controller$.apply_search_condition_$(condition$)},()=>historyRef$.current.has(condition$)),
        }
        item$.search_actions_interaction_$=registration$
        return()=>{live$=false;if(item$.search_actions_interaction_$===registration$)item$.search_actions_interaction_$=undefined}
    },[item$,controller$,controller$?.search_state_$.quick_type$,controller$&&qFieldKey$(controller$.search_state_$.selected$)])
    if (!controller$) throw new Error("Search addition requires a Dynamic View owner")
    const state$ = controller$.search_state_$
    if (item$.visible$ === false || !controller$.search_fields_$.length) return null
    const enabled$ = item$.enabled$ !== false
    const closeMenu$ = () => menuRef$.current?.close_$()
    if (item$.type$ === ui_enum_form_item_addition_type.search_string_representation$) {
        return <div className={[`${styles.quick}${item$.parent$ === owner$ ? ` ${styles.standalone}` : ""}`, item$.class_name$].filter(Boolean).join(" ")} style={formItemLayout$(item$)} aria-label="List search">
            <select ref={columnRef$} aria-label="Search column" disabled={!enabled$} value={qFieldKey$(state$.selected$)}
                onChange={event$ => {
                    const field$ = controller$.search_fields_$.find(field$ => qFieldKey$(field$.field$) === event$.target.value)
                    if (field$) controller$.select_search_field_$(field$.field$)
                }}>{controller$.search_fields_$.map(field$ => <option key={qFieldKey$(field$.field$)} value={qFieldKey$(field$.field$)}>{field$.title$}</option>)}</select>
            {(() => { const field$=controller$.search_fields_$.find(field$=>qFieldKey$(field$.field$)===qFieldKey$(state$.selected$));const types$=field$?searchFieldTypes$(field$):[];
                return types$.length>1 && <select ref={quickTypeRef$} aria-label="Quick search value type" disabled={!enabled$} value={state$.quick_type$?.code$ ?? ""}
                    onChange={event$=>{const type$=types$.find(type$=>String(type$.code$)===event$.target.value);if(type$)controller$.select_search_type_$(type$)}}>
                    <option value="">Choose a type</option>{types$.map(type$=><option key={type$.code$} value={type$.code$}>{type$.description$}</option>)}</select> })()}
            <SearchValueInput$ type$={state$.quick_type$} text$={state$.text$} label$="Search list" disabled$={!enabled$}
                select_ref$={element$=>{booleanRef$.current=element$;if(element$)item$.set_element_$(element$)}}
                input_ref$={element$=>{inputRef$.current=element$;if(element$)item$.set_element_$(element$)}}
                composition$={{active$:composing$,start$:()=>setComposing$(true),end$:text$=>{setComposing$(false);controller$.set_search_text_$(text$)}}}
                change$={(text$,apply$)=>controller$.set_search_text_$(text$,apply$)} key_down$={event$=>{
                    if(event$.key==="Enter"&&!event$.nativeEvent.isComposing)controller$.set_search_text_$(state$.text$)
                    if(event$.key==="Escape"&&!event$.nativeEvent.isComposing){controller$.set_search_text_$("");event$.preventDefault()}
                    if(event$.ctrlKey||event$.metaKey||event$.altKey)controller$.search_key_down_$(event$)
                    event$.stopPropagation()
                }}/>
            {state$.text$ && <button ref={clearQuickRef$} type="button" aria-label="Clear search text" onClick={() => { controller$.set_search_text_$(""); (inputRef$.current||booleanRef$.current)?.focus() }}>×</button>}
        </div>
    }
    if (item$.type$ === ui_enum_form_item_addition_type.search_control$) {
        const history$ = [...state$.history$.iterate()].filter(condition$ => qFieldKey$(condition$.field$) === qFieldKey$(state$.selected$))
        return <div className={[styles.control, buttonStyles.compactGroup, item$.class_name$].filter(Boolean).join(" ")} style={formItemLayout$(item$)}>
            <CorpSubMenu interaction_ref_$={menuRef$} aria-label="Search commands" tooltip$="Search commands" picture$={magnify} disabled={!enabled$}
                onKeyDown={event$ => { if (event$.key === "Escape") closeMenu$(); else controller$.search_key_down_$(event$) }}><div className={styles.menu}>
                <RegisteredMenuButton$ ref={advancedRef$} type="button" disabled={!enabled$} onClick={() => { closeMenu$(); controller$.open_search_editor_$() }}>Advanced search… (Alt+F)</RegisteredMenuButton$>
                <RegisteredMenuButton$ ref={currentValueRef$} type="button" disabled={!enabled$ || !controller$.can_search_current_value_$} onClick={() => { closeMenu$(); controller$.search_current_value_$() }}>Find current value (Ctrl+Alt+F)</RegisteredMenuButton$>
                {history$.map((condition$, index$) => <RegisteredMenuButton$ ref={element$=>{if(element$)historyRef$.current.set(condition$,element$);else historyRef$.current.delete(condition$)}} type="button" disabled={!enabled$} key={index$} onClick={() => { closeMenu$(); controller$.apply_search_condition_$(condition$) }}>{searchValueText$(condition$.value$, condition$.value_type$ || undefined)}</RegisteredMenuButton$>)}
                <RegisteredMenuButton$ ref={cancelAllRef$} type="button" disabled={!enabled$ || !state$.applied$.conditions$.length && !state$.text$} onClick={() => { closeMenu$(); controller$.cancel_search_$() }}>Cancel search (Ctrl+Q)</RegisteredMenuButton$>
            </div></CorpSubMenu>
        </div>
    }
    if (item$.type$ !== ui_enum_form_item_addition_type.view_status_representation$) throw new Error("Unknown search addition role")
    return <div className={[styles.status, item$.class_name$].filter(Boolean).join(" ")} style={formItemLayout$(item$)} aria-label="Applied searches" aria-live="polite">
        {[...state$.applied$.conditions$.iterate()].map(condition$ => {
            const field$ = controller$.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(condition$.field$))
            return <span className={styles.condition} key={qFieldKey$(condition$.field$)}
                onAuxClick={event$ => { if (enabled$ && event$.button === 1) { event$.preventDefault(); controller$.remove_search_condition_$(condition$) } }}>
                <button ref={element$=>{if(element$)conditionsRef$.current.set(condition$,element$);else conditionsRef$.current.delete(condition$)}} type="button" disabled={!enabled$} onClick={() => controller$.open_search_editor_$(condition$)}>{field$?.title$ || "Unavailable field"} ({String(condition$.method$)}): {searchValueText$(condition$.value$, condition$.value_type$ || undefined)}</button>
                <button ref={element$=>{if(element$)removeRef$.current.set(condition$,element$);else removeRef$.current.delete(condition$)}} type="button" disabled={!enabled$} aria-label={`Remove search ${field$?.title$ || "condition"}`} onClick={() => controller$.remove_search_condition_$(condition$)}>×</button>
            </span>
        })}
        {!!controller$.search_messages_$.length && !state$.editor_open$ &&
            <div role="alert"><OperationMessages$ messages$={controller$.search_messages_$}/></div>}
    </div>
}
