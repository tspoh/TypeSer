import type {Md_root} from "src/platform/metadata/metadata";

/** Paths keep the existing proxy. The consumer resolves cross-level context at runtime. */
export type ChoicePathInput$ = {readonly root_type$: Md_root, readonly path$: unknown}
export type ChoiceTargetInput$ = {
    readonly name$?: string
    readonly field$?: ChoicePathInput$
    readonly value_type$?: Md_root | null
}
export type ChoiceFixedInput$<Value$ = unknown> = {readonly parameter$: ChoiceTargetInput$} & (
    {readonly value$: Value$, readonly list$?: false, readonly values$?: never} |
    {readonly values$: readonly Value$[], readonly list$: true, readonly value$?: never}
)
export type ChoiceLinkInput$ = {
    readonly parameter$: ChoiceTargetInput$
    /** Metadata declarations pass ChoicePathInput$; form props pass their actual form path proxy. */
    readonly source$: unknown
    readonly scope$?: "Local" | "Root" | "Form"
    readonly change_mode$?: "Clear" | "DontChange"
}
