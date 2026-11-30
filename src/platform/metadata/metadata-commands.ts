import type {UiCommandRuntimeItem} from "src/platform/ui/contracts/types-ui";

type TreeCommandEvent$ = {command_source$: unknown, parameter$?: unknown}

export function addTreeRow$({command_source$, parameter$}: TreeCommandEvent$) {
    return (command_source$ as UiCommandRuntimeItem).add_row_$?.(parameter$)
}

export function copyTreeRow$({command_source$}: TreeCommandEvent$) {
    return (command_source$ as UiCommandRuntimeItem).add_row_$?.(undefined, true)
}

export function deleteTreeRow$({command_source$}: TreeCommandEvent$) {
    return (command_source$ as UiCommandRuntimeItem).delete_row_$?.()
}

export function editTreeRow$({command_source$}: TreeCommandEvent$) {
    return (command_source$ as UiCommandRuntimeItem).edit_row_$?.()
}

export function addTreeSubRow$({command_source$, parameter$}: TreeCommandEvent$) {
    return (command_source$ as UiCommandRuntimeItem).add_sub_row_$?.(parameter$)
}

export function closeForm$({command_source$}: {command_source$: unknown}) {
    return (command_source$ as UiCommandRuntimeItem).form$?.request_close_$()
}
