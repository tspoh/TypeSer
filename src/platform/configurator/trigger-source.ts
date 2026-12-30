import {md_accounting_register, md_accumulation_register, md_info_register, md_independent_info_register, md_turnover_register, md_trigger, sys_trigger_type, type Md_root} from "src/platform/metadata/metadata";
import {md_api_operation} from "src/platform/metadata/api-service";

export function isRegisterMetadata$(type$: Md_root): boolean {
    return [md_independent_info_register, md_info_register, md_accumulation_register, md_turnover_register, md_accounting_register]
        .some(base$ => type$ === base$ || type$.prototype instanceof base$)
}

export function triggerRegisterContext$(sources$: readonly Md_root[]): boolean {
    const registerSources$ = sources$.filter(isRegisterMetadata$)
    if (registerSources$.length && registerSources$.length !== sources$.length) {
        throw new Error("A write trigger cannot mix object and register event sources")
    }
    return registerSources$.length > 0
}

export type TriggerKind$ = sys_trigger_type

export function triggerRlsOperation$(kind$: TriggerKind$): "SELECT" | "INSERT" | "UPDATE" | "DELETE" | undefined {
    if (kind$ === sys_trigger_type.rls_select_permissive$ || kind$ === sys_trigger_type.rls_select_restrictive$) return "SELECT"
    if (kind$ === sys_trigger_type.rls_insert_permissive$ || kind$ === sys_trigger_type.rls_insert_restrictive$) return "INSERT"
    if (kind$ === sys_trigger_type.rls_update_permissive$ || kind$ === sys_trigger_type.rls_update_restrictive$) return "UPDATE"
    if (kind$ === sys_trigger_type.rls_delete_permissive$ || kind$ === sys_trigger_type.rls_delete_restrictive$) return "DELETE"
}

export function triggerRlsPermissive$(kind$: TriggerKind$): boolean {
    return kind$ === sys_trigger_type.rls_select_permissive$ || kind$ === sys_trigger_type.rls_insert_permissive$ ||
        kind$ === sys_trigger_type.rls_update_permissive$ || kind$ === sys_trigger_type.rls_delete_permissive$
}

/** Keeps the canonical predefined enum identity until a filename or managed-SQL boundary is encoded. */
export function triggerKind$(trigger$: md_trigger | md_api_operation): TriggerKind$ {
    if (trigger$ instanceof md_api_operation) return sys_trigger_type.api$;
    const kind$ = trigger$.trigger_type$
    if (kind$ === sys_trigger_type.before_write$ || kind$ === sys_trigger_type.on_write$ ||
        kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$ ||
        kind$ === sys_trigger_type.posting$ || kind$ === sys_trigger_type.undo_posting$ ||
        kind$ === sys_trigger_type.on_client_application_start$ || kind$ === sys_trigger_type.on_user_request$ ||
        kind$ === sys_trigger_type.on_configuration_saved$ || kind$ === sys_trigger_type.on_configuration_pre_policies$ || kind$ === sys_trigger_type.custom_trigger$ || kind$ === sys_trigger_type.api$ || kind$ === sys_trigger_type.before_view$ ||
        triggerRlsOperation$(kind$)) return kind$
    throw new Error(`Trigger ${trigger$.predefined_name$} has unsupported trigger_type$`)
}

export function triggerKindFromManagedSql$(source$: string | null | undefined): TriggerKind$ | undefined {
    const kind$ = /^--<<MD\r?\n-- Trigger type: ([a-z_]+)\r?$/m.exec(source$ ?? "")?.[1]
    if (kind$ === "before_write") return sys_trigger_type.before_write$
    if (kind$ === "on_write") return sys_trigger_type.on_write$
    if (kind$ === "before_delete") return sys_trigger_type.before_delete$
    if (kind$ === "on_delete") return sys_trigger_type.on_delete$
    if (kind$ === "posting") return sys_trigger_type.posting$
    if (kind$ === "undo_posting") return sys_trigger_type.undo_posting$
    if (kind$ === "on_client_application_start") return sys_trigger_type.on_client_application_start$
    if (kind$ === "on_user_request") return sys_trigger_type.on_user_request$
    if (kind$ === "on_configuration_saved") return sys_trigger_type.on_configuration_saved$
    if (kind$ === "on_configuration_pre_policies") return sys_trigger_type.on_configuration_pre_policies$
    if (kind$ === "custom_trigger") return sys_trigger_type.custom_trigger$
    if (kind$ === "api") return sys_trigger_type.api$
    if (kind$ === "before_view") return sys_trigger_type.before_view$
    if (kind$ === "rls_select_permissive") return sys_trigger_type.rls_select_permissive$
    if (kind$ === "rls_select_restrictive") return sys_trigger_type.rls_select_restrictive$
    if (kind$ === "rls_insert_permissive") return sys_trigger_type.rls_insert_permissive$
    if (kind$ === "rls_insert_restrictive") return sys_trigger_type.rls_insert_restrictive$
    if (kind$ === "rls_update_permissive") return sys_trigger_type.rls_update_permissive$
    if (kind$ === "rls_update_restrictive") return sys_trigger_type.rls_update_restrictive$
    if (kind$ === "rls_delete_permissive") return sys_trigger_type.rls_delete_permissive$
    if (kind$ === "rls_delete_restrictive") return sys_trigger_type.rls_delete_restrictive$
    return undefined
}

function triggerKindName$(kind$: TriggerKind$) {
    if (kind$ === sys_trigger_type.before_write$) return "before_write"
    if (kind$ === sys_trigger_type.on_write$) return "on_write"
    if (kind$ === sys_trigger_type.before_delete$) return "before_delete"
    if (kind$ === sys_trigger_type.on_delete$) return "on_delete"
    if (kind$ === sys_trigger_type.posting$) return "posting"
    if (kind$ === sys_trigger_type.undo_posting$) return "undo_posting"
    if (kind$ === sys_trigger_type.on_client_application_start$) return "on_client_application_start"
    if (kind$ === sys_trigger_type.on_user_request$) return "on_user_request"
    if (kind$ === sys_trigger_type.on_configuration_saved$) return "on_configuration_saved"
    if (kind$ === sys_trigger_type.on_configuration_pre_policies$) return "on_configuration_pre_policies"
    if (kind$ === sys_trigger_type.custom_trigger$) return "custom_trigger"
    if (kind$ === sys_trigger_type.api$) return "api"
    if (kind$ === sys_trigger_type.before_view$) return "before_view"
    if (kind$ === sys_trigger_type.rls_select_permissive$) return "rls_select_permissive"
    if (kind$ === sys_trigger_type.rls_select_restrictive$) return "rls_select_restrictive"
    if (kind$ === sys_trigger_type.rls_insert_permissive$) return "rls_insert_permissive"
    if (kind$ === sys_trigger_type.rls_insert_restrictive$) return "rls_insert_restrictive"
    if (kind$ === sys_trigger_type.rls_update_permissive$) return "rls_update_permissive"
    if (kind$ === sys_trigger_type.rls_update_restrictive$) return "rls_update_restrictive"
    if (kind$ === sys_trigger_type.rls_delete_permissive$) return "rls_delete_permissive"
    if (kind$ === sys_trigger_type.rls_delete_restrictive$) return "rls_delete_restrictive"
    throw new Error("Unsupported trigger kind")
}

export function triggerSqlFileName$(sourceName$: string, kind$: TriggerKind$) {
    const name$ = sourceName$.endsWith("$") ? sourceName$.slice(0, -1) : sourceName$
    if (!name$ || !/^[a-z][a-z0-9_$]*$/.test(name$)) {
        throw new Error(`Invalid trigger source name: ${sourceName$}`)
    }
    return `${name$}-${triggerKindName$(kind$)}.sql`
}

export function triggerHandlerBindingName$(sourceName$: string) {
    const name$ = sourceName$.endsWith("$") ? sourceName$.slice(0, -1) : sourceName$
    if (!name$ || !/^[a-z][a-z0-9_$]*$/.test(name$)) {
        throw new Error(`Invalid trigger source name: ${sourceName$}`)
    }
    return `${name$}_handler$`
}

export function triggerProcedureName$(sourceName$: string) {
    const name$ = sourceName$.endsWith("$") ? sourceName$.slice(0, -1) : sourceName$
    if (!name$ || !/^[a-z][a-z0-9_$]*$/.test(name$)) {
        throw new Error(`Invalid trigger source name: ${sourceName$}`)
    }
    const procedureName$ = `event_${name$}`
    if (procedureName$.length > 63) {
        throw new Error(`Trigger procedure name ${procedureName$} exceeds 63 bytes`)
    }
    return procedureName$
}

function triggerPostgresTypeName$(typeName$: string | undefined, source$: string) {
    if (!typeName$ || !/^[a-z][a-z0-9_$]*$/.test(typeName$) || typeName$.length > 63) {
        throw new Error(`Invalid ${source$} PostgreSQL type name: ${typeName$}`)
    }
    return typeName$
}

export function triggerManagedSql$(
    sourceName$: string,
    kind$: TriggerKind$,
    inTypeName$?: string,
    outTypeName$?: string,
    eventSourceName$?: string,
    triggerCode$?: number,
    registerContext$ = false,
) {
    triggerSqlFileName$(sourceName$, kind$);
    const kindMarker$ = `-- Trigger type: ${triggerKindName$(kind$)}`
    const rlsOperation$ = triggerRlsOperation$(kind$)
    if (rlsOperation$) {
        const tableName$ = triggerPostgresTypeName$(eventSourceName$, "RLS policy table")
        if (!Number.isInteger(triggerCode$) || triggerCode$! <= 0 || triggerCode$! > 0x7FFFFFFF) {
            throw new Error(`Invalid RLS policy trigger code: ${triggerCode$}`)
        }
        const policyName$ = `a_rls_${triggerCode$}`
        const policyMode$ = triggerRlsPermissive$(kind$) ? "PERMISSIVE" : "RESTRICTIVE"
        return `${kindMarker$}
DROP POLICY IF EXISTS ${policyName$} ON ${tableName$};
CREATE POLICY ${policyName$}
ON ${tableName$}
AS ${policyMode$}
FOR ${rlsOperation$}
TO r1_runtime`
    }
    if (kind$ === sys_trigger_type.on_configuration_saved$) {
        const name$ = sourceName$.endsWith("$") ? sourceName$.slice(0, -1) : sourceName$
        return `${kindMarker$}
-- Trigger OnConfigurationSaved: ${name$}`
    }
    if (kind$ === sys_trigger_type.on_configuration_pre_policies$) {
        const name$ = sourceName$.endsWith("$") ? sourceName$.slice(0, -1) : sourceName$
        return `${kindMarker$}\n-- Trigger OnConfigurationPrePolicies: ${name$}`
    }
    const procedureName$ = triggerProcedureName$(sourceName$)
    if (kind$ === sys_trigger_type.on_client_application_start$ || kind$ === sys_trigger_type.on_user_request$) {
        return `${kindMarker$}
DROP PROCEDURE IF EXISTS ${procedureName$} CASCADE;
CREATE PROCEDURE ${procedureName$}(
    IN ctx a_ctx,
    INOUT result a_result
) AS`
    }
    if (kind$ === sys_trigger_type.before_view$) {
        return `${kindMarker$}
DROP PROCEDURE IF EXISTS ${procedureName$} CASCADE;
CREATE PROCEDURE ${procedureName$}(
    IN ctx a_ctx,
    INOUT result a_result,
    INOUT view_ctx a_before_view_ctx
) AS`
    }
    if (kind$ === sys_trigger_type.custom_trigger$ || kind$ === sys_trigger_type.api$) {
        const inputType$ = triggerPostgresTypeName$(inTypeName$, "CustomTrigger input")
        const outputType$ = triggerPostgresTypeName$(outTypeName$, "CustomTrigger output")
        return `${kindMarker$}
DROP PROCEDURE IF EXISTS ${procedureName$} CASCADE;
CREATE PROCEDURE ${procedureName$}(
    IN ctx a_ctx,
    IN input_value ${inputType$},
    INOUT result a_result,
    OUT output_value ${outputType$}
) AS`
    }
    if (registerContext$ && (kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$)) {
        throw new Error("Object deletion triggers cannot target a register")
    }
    const contextType$ = kind$ === sys_trigger_type.posting$ || kind$ === sys_trigger_type.undo_posting$
        ? "a_document_post_ctx"
        : kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$
        ? "a_delete_ctx" : registerContext$
        ? kind$ === sys_trigger_type.before_write$ ? "a_register_before_write_ctx" : "a_register_on_write_ctx"
        : kind$ === sys_trigger_type.before_write$ ? "a_before_write_ctx" : "a_on_write_ctx"
    const rowParameters$ = contextType$ === "a_register_before_write_ctx" ? ",\n    IN old_rows anyarray,\n    INOUT new_rows anyarray"
        : contextType$ === "a_register_on_write_ctx" ? ",\n    IN old_rows anyarray,\n    IN stored_rows anyarray,\n    INOUT memory_rows anyarray"
        : contextType$ === "a_delete_ctx" ? ""
        : `,\n    ${contextType$ === "a_before_write_ctx" ? "INOUT" : "IN"} object_row anyelement`
    return `${kindMarker$}
DROP PROCEDURE IF EXISTS ${procedureName$} CASCADE;
CREATE PROCEDURE ${procedureName$}(
    IN ctx a_ctx,
    INOUT result a_result,
    ${contextType$ === "a_delete_ctx" ? "IN" : "INOUT"} write_ctx ${contextType$}${rowParameters$}
) AS`
}

export function triggerHandlerSourcePath$(metadataSourcePath$: string, sourceName$: string, kind$: TriggerKind$) {
    const match$ = /(?:^|&)project=([^&]+).*?(?:^|&)path=([^&]+):\d+$/.exec(metadataSourcePath$)
    if (!match$) throw new Error(`Invalid trigger metadata source path: ${metadataSourcePath$}`)
    const metadataPath$ = decodeURIComponent(match$[2])
    const sourcePrefix$ = metadataPath$.slice(0, metadataPath$.lastIndexOf("/") + 1)
    const handlerPath$ = `${sourcePrefix$}triggers/${triggerSqlFileName$(sourceName$, kind$)}`
    return `project=${match$[1]}&path=${encodeURIComponent(handlerPath$)}:1`
}
