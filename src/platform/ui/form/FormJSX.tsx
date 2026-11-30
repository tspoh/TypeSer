import type {sys_ui_form} from "src/platform/ui/model/ui-forms";
import {groupContentStyle$, useGroupContext$} from "src/platform/ui/group/group-usual/group-layout";
import {type CSSProperties} from "react";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import type {MaterializedUiItem} from "src/platform/ui/contracts/types-ui";
import {getItemsJSX$} from "src/platform/ui/form/getItemChildren";
import {OperationMessageIcon$} from "src/platform/ui/form/OperationMessage";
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
    const write$ = form$.write_capability_$()
    const readOnly$ = write$ && (item$.read_only$ || form$.capability_read_only_$())
    const rowAccess$ = write$?.object$?.object_capabilities_$
    const reason$ = rowAccess$ && write$?.mask$ && (rowAccess$.mask & write$.mask$) !== write$.mask$ ? rowAccess$.reason : undefined
    return <div className={item$.class_name$ ? `${styles.formViewport} ${item$.class_name$}` : styles.formViewport} data-form-host={independent$ ? rootForm$ ? "root" : "child" : undefined} style={style$}>
        {readOnly$ && <div className={styles.readOnlyNotice} role="status"><strong>Read only</strong>{reason$ && <span>{reason$}</span>}</div>}
        <Context$.Provider value={item$.class_name$ ? {axis$: "vertical"} : layout$}>{getItemsJSX$(item$)}</Context$.Provider>
        {!!fillCheck$.messages$.length && fillCheck$.pane_visible$ && <section className={styles.formValidationMessages}
            aria-label="Messages" role="region">
            <header className={styles.formValidationMessagesHeader}>
                <strong>Messages</strong>
                <button type="button" title="Close messages" aria-label="Close messages"
                    onClick={form$.close_fill_check_pane_$}>×</button>
            </header>
            <div className={styles.formValidationMessagesList} role="list">
                {fillCheck$.messages$.map((message$, index$) => <div role="listitem"
                    key={`${message$.path$?.join(".") ?? "unaddressed"}:${index$}`}>
                    <button
                        type="button"
                        className={styles.formValidationMessage}
                        data-selected={index$ === fillCheck$.selected_index$ ? 1 : undefined}
                        data-addressed={message$.item$ ? 1 : undefined}
                        onClick={() => form$.select_fill_check_message_$(index$)}
                    >
                        <OperationMessageIcon$ level$={message$.level$}/>
                        <span>{message$.text$}</span>
                    </button>
                </div>)}
            </div>
        </section>}
    </div>
}

export function AbstractMoJSX(props: any) {
    return <div>========Abstract todo(MO)=======</div>
}
