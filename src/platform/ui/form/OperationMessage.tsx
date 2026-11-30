import {Icon} from "@iconify/react/offline"
import alertCircle from "@iconify-icons/mdi/alert-circle"
import alert from "@iconify-icons/mdi/alert"
import information from "@iconify-icons/mdi/information"
import messageTextOutline from "@iconify-icons/mdi/message-text-outline"
import consoleLine from "@iconify-icons/mdi/console-line"
import type {Sys_ui_operation_message, Sys_ui_operation_message_level} from "src/platform/ui/contracts/types-ui-events"
import styles from "src/platform/styles/ui-impl.module.css"

export function OperationMessageIcon$({level$}: {level$: Sys_ui_operation_message_level}) {
    return <span className={styles.formValidationMessageIcon} data-level={level$} aria-hidden="true">
        <Icon icon={level$ === "error" ? alertCircle
            : level$ === "warning" ? alert
                : level$ === "info" ? information
                    : level$ === "debug" ? consoleLine : messageTextOutline}/>
    </span>
}

export function OperationMessages$({messages$}: {messages$: readonly Sys_ui_operation_message[]}) {
    if (!messages$.length) return null
    return <div className={styles.operationMessages}>
        {messages$.map((message$, index$) => <div className={styles.operationMessageLine}
            data-level={message$.level$} key={`${message$.level$}:${index$}:${message$.text$}`}>
            <OperationMessageIcon$ level$={message$.level$}/>
            <span>{message$.text$}</span>
        </div>)}
    </div>
}
