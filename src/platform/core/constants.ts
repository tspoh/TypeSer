export type Guid = string

export const MAX_PREDEFINED_REF$ = 0xFFFFF

export const standardAttributeIds = {
    ref$: -1,
    description$: -2,
    code$: -3,
    date$: -4,
    type$: -5,
    parent$: -6,
    is_group$: -7,
    owner$: -8,
    is_deleted$: -9,
    posted$: -10,
    is_logged$: -10, // Earlier document configurations keep their physical column name.
    is_debit$: -11,
    rn$: -12,
    period$: -13,
    recorder$: -14,
    predefined_name$: -15,
    version$: -16,
    parent_id$: -17,
    presentation: -18,
    active$: -19,
    sent_no$: -20,
    received_no$: -21,
    exchange_date$: -22,
    period_adjustment$: -23,
    account_dr$: -24,
    account_cr$: -25,
    account$: -26,
    record_type$: -27,
    order$: -28,
    account_type$: -29,
    off_balance$: -30,
} as const

/** The wire id belongs to the descriptor on this owner, including legacy posting fields. */
export function standardAttributeName$(id$: number, fields$: Readonly<Record<string, {readonly code$?: number}>>) {
    if (id$ === standardAttributeIds.posted$ && fields$.is_logged$ && (!fields$.posted$ || Number(fields$.posted$.code$) > 0))
        return Object.keys({is_logged$: 1})[0]
    for (const name$ in standardAttributeIds)
        if (standardAttributeIds[name$ as keyof typeof standardAttributeIds] === id$) return name$
}

export const [
    STR_children$,
    STR_objectStorage_$,
    STR_pathStorage_$,
    STR_empty_value_$,
    STR_impl_$,
    STR_spec_$,
    STR_ref_$,
    STR_ref_guid_$,
    STR_ref_target_$,
    STR_conf_mode_$,
] = Object.keys({
    children$:1,
    objectStorage_$:1,
    pathStorage_$:1,
    empty_value_$: 1,
    impl_$: 1,
    spec_$: 1,
    ref$: 1,
    ref_guid_$: 1,
    ref_target_$: 1,
    conf_mode_$: 1,
}) as [
    "children$",
    "objectStorage_$",
    "pathStorage_$",
    "empty_value_$",
    "impl_$",
    "spec_$",
    "ref$",
    "ref_guid_$",
    "ref_target_$",
    "conf_mode_$",
]

export const PROXY_PATH = Symbol.for(STR_pathStorage_$);
export const META_PATH = Symbol()
export const STORE_PATH = Symbol.for(STR_objectStorage_$)
export const DEV_JSX_MODULE_LOCATION_$ = Symbol()

export type DollarKey = `${string}$`
export type Mutable<T> = {-readonly [Key in keyof T]: T[Key]}
export type MutableClass<T extends new (...args: any[]) => any, Instance = Mutable<InstanceType<T>>> = (new (...args: ConstructorParameters<T>) => Instance) & Omit<Mutable<T>, "prototype"> & {prototype: Instance}
export type IfEquals<X, Y, A, B> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? A : B
export type ReadonlyKeys<T> = {readonly [Key in keyof T]-?: IfEquals<{[Q in Key]: T[Key]}, {-readonly [Q in Key]: T[Key]}, never, Key>}[keyof T]
export type AnyStringRecord = Record<string, any>
