import type {sys_ui_form} from "src/platform/ui/model/ui-forms";
import {groupContentStyle$, useGroupContext$} from "src/platform/ui/group/group-usual/group-layout";
import {type CSSProperties} from "react";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import type {MaterializedUiItem} from "src/platform/ui/contracts/types-ui";
import {getItemsJSX$} from "src/platform/ui/form/getItemChildren";
import {OperationMessageIcon$} from "src/platform/ui/form/OperationMessage";
import {OverlayThemeScope$, mergeThemeClassNames$} from "src/platform/ui/common/overlay-theme-scope";
import styles from "src/platform/styles/ui-impl.module.css";

type MaterializedFormItem$ = Omit<MaterializedUiItem<sys_ui_form>, "on_before_close$" | "on_close$"> & {
    readonly form$: {
        readonly layout_states_$: {manager$?: unknown, active_item$?: unknown}
        set_active_item_$(item$: unknown): void
    }
}

export function FormRender({form$}: {form$: RuntimeForm<any>}) {
    form$.hooks_$.forEach(hook$ => hook$[1] = hook$[0]())
    const item$ = form$.Form$ as unknown as MaterializedFormItem$
    const manager$ = item$.form$.layout_states_$.manager$
    const independent$ = !!manager$
    const rootForm$ = manager$ === item$.form$
    const Context$ = form$.group_layout_context_$
    const layout$ = useGroupContext$(item$, {axis$: "vertical"})
    const style$: CSSProperties | undefined = item$.class_name$ ? undefined : {
        ...groupContentStyle$(item$, layout$.axis$, "stretch", item$.scale$), padding: ".5rem",
    }
    const fillCheck$ = form$.fill_check_state_$
    const visibleMessages$ = fillCheck$.pane_visible$
        ? fillCheck$.messages$
            .map((message$, index$) => ({message$, index$}))
            .filter(({message$}) => form$.is_fill_check_message_valid_$(message$))
        : []
    const rowNumbersByTree$ = visibleMessages$.length
        ? form$.fill_check_table_row_numbers_$(visibleMessages$.map(entry$ => entry$.message$))
        : undefined
    const write$ = form$.write_capability_$()
    const readOnly$ = write$ && (item$.read_only$ || form$.capability_read_only_$())
    const rowAccess$ = write$?.object$?.object_capabilities_$
    const reason$ = rowAccess$ && write$?.mask$ && (rowAccess$.mask & write$.mask$) !== write$.mask$ ? rowAccess$.reason : undefined
    return <OverlayThemeScope$ class_name$={item$.theme_class_name$}>
        <div className={mergeThemeClassNames$(styles.formViewport, item$.theme_class_name$, item$.class_name$)} data-form-host={independent$ ? rootForm$ ? "root" : "child" : undefined} style={style$}>
            {readOnly$ && <div className={styles.readOnlyNotice} role="status"><strong>Read only</strong>{reason$ && <span>{reason$}</span>}</div>}
            <Context$.Provider value={item$.class_name$ ? {axis$: "vertical"} : layout$}>{getItemsJSX$(item$)}</Context$.Provider>
            {!!visibleMessages$.length && <section className={styles.formValidationMessages}
                aria-label="Messages" role="region">
                <header className={styles.formValidationMessagesHeader}>
                    <strong>Messages</strong>
                    <button type="button" title="Close messages" aria-label="Close messages"
                        onClick={form$.close_fill_check_pane_$}>×</button>
                </header>
                <div className={styles.formValidationMessagesList} role="list">
                    {visibleMessages$.map(({message$, index$}) => <div role="listitem"
                        key={`${message$.path$?.join(".") ?? message$.table_cell_$?.field_name$ ?? "unaddressed"}:${index$}`}>
                        <button
                            type="button"
                            className={styles.formValidationMessage}
                            data-selected={index$ === fillCheck$.selected_index$ ? 1 : undefined}
                            data-addressed={message$.item$ || message$.table_cell_$ || message$.table_item_$ ? 1 : undefined}
                            onClick={() => form$.select_fill_check_message_$(index$)}
                        >
                            <OperationMessageIcon$ level$={message$.level$}/>
                            <span>{form$.fill_check_message_display_text_$(message$, rowNumbersByTree$)}</span>
                        </button>
                    </div>)}
                </div>
            </section>}
        </div>
    </OverlayThemeScope$>
}

export function AbstractMoJSX(props: any) {
    return <div>========Abstract todo(MO)=======</div>
}
