import {md_metadata} from "src/platform/metadata/metadata"
import {initMetadata} from "src/platform/metadata/metadata-init"

class editor_model extends md_metadata {
    static spec_$ = {
        staticFieldValues$: () => ({code$: 101, description$: "Editor test"}),
        children$: () => [],
    }
}
initMetadata(editor_model, true, [])

export {AccountingDesign$} from "src/platform/configurator/accounting-design"
export {md_chart_of_accounts, md_document, md_accounting_register, sys_any_number, sys_bool}
    from "src/platform/metadata/metadata"
