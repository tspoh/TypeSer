// The first member in each list is the Designer default for a new document.
export const deletionModes$ = ["AutoDeleteOnUnpost", "AutoDelete", "AutoDeleteOff"] as const
export const writingModes$ = ["WriteSelected", "WriteModified"] as const
export type RegisterRecordsDeletion$ = typeof deletionModes$[number]
export type RegisterRecordsWritingOnPost$ = typeof writingModes$[number]

function mode$<T extends string>(modes$: readonly T[], value$: string | undefined, name$: string): T {
    if (value$ === undefined || value$ === "") return modes$[0]
    const valueInList$ = modes$.find(item$ => item$ === value$)
    if (!valueInList$) throw new Error(`Invalid ${name$} '${value$}', expected ${modes$.join(", ")}`)
    return valueInList$
}

export function documentRecordModes$(document$: {
    readonly register_records_deletion$?: string
    readonly register_records_writing_on_post$?: string
}) {
    return {
        deletion: mode$(deletionModes$, document$.register_records_deletion$, "RegisterRecordsDeletion"),
        writing: mode$(writingModes$, document$.register_records_writing_on_post$, "RegisterRecordsWritingOnPost"),
    }
}
