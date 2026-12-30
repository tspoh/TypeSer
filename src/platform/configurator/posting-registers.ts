import {compactPredefinedRef$} from "src/platform/core/guid"
import {isSubtype$} from "src/platform/core/utils"
import {md_accounting_register, md_document, type Md_document, type Md_root, type PostingRegister$} from "src/platform/metadata/metadata"
import {isRecorderRegister$, recorderDocumentMembers$} from "src/platform/metadata/recorder-register"
import {sameRef$} from "src/platform/runtime/impl-ref"
import {postingField$} from "src/platform/runtime/persistent-standard-commands"

export class PostingDraft$ {
    readonly original$?: readonly PostingRegister$[]
    registers$?: readonly PostingRegister$[]
    constructor(readonly document$: Md_document) {
        this.original$ = this.registers$ = declaredRegisters$(document$)
    }
}

function declaredRegisters$(document$: Md_document) {
    if (document$.posting_registers_$ === undefined) return
    const list$ = document$.posting_registers_$()
    if (!Array.isArray(list$)) throw new Error(`${document$.name}.posting_registers_$ must return a register list`)
    return list$
}

export function acceptsRecorder$(register$: PostingRegister$, document$: Md_document) {
    return recorderDocumentMembers$(register$.fields_$?.recorder$?.value_type$).includes(document$)
}

export function defaultPostingRegisters$(eligible$: readonly PostingRegister$[]) {
    return eligible$.filter(type$ => isSubtype$(type$, md_accounting_register))
}

/** Use the active class tokens, including unsaved renames and removals in the designer. */
export function postingBindings$(types$: readonly Md_root[], drafts$?: ReadonlyMap<Md_root, PostingDraft$>) {
    const available$ = types$.filter(isRecorderRegister$)
    const result$ = new Map<Md_document,{explicit$: boolean, registers$: readonly PostingRegister$[]}>()
    for (const document$ of types$) {
        if (!isSubtype$(document$, md_document) || document$ === md_document) continue
        const draft$ = drafts$?.get(document$)
        const declared$ = draft$ ? draft$.registers$ : declaredRegisters$(document$)
        const name$ = `${document$.name$ || document$.name}.posting_registers_$`
        if (!postingField$(document$)) {
            if (declared$ !== undefined) throw new Error(name$ + " requires a posting field")
            continue
        }
        const registers$ = declared$ ?? defaultPostingRegisters$(available$).filter(r$ => acceptsRecorder$(r$, document$))
        if (declared$ === undefined && !registers$.length) continue
        if (new Set(registers$).size !== registers$.length) throw new Error(name$ + " contains a duplicate register")
        for (const register$ of registers$) {
            if (!available$.includes(register$)) throw new Error(name$ + " requires an available recorder register")
            if (!acceptsRecorder$(register$,document$)) throw new Error(`${name$}: incompatible recorder for ${register$.name}`)
            if (declared$ !== undefined) for (const {value$: site$} of register$.sites$) {
                if (compactPredefinedRef$(site$.ref_guid_$) !== 1 &&
                    ![...document$.sites$].some(row$ => sameRef$(row$.value$, site$)))
                    throw new Error(`${name$}: ${register$.name} exposes the recorder on an incompatible site`)
            }
        }
        result$.set(document$, {explicit$: declared$ !== undefined, registers$})
    }
    return result$
}
