import type {DollarKey, ReadonlyKeys} from "src/platform/core/constants";
import type {
    CommandTypes$,
    Attr_data_path,
    Attr_dynamic_view,
    Attr_event,
    Attr_memory,
    Attr_table,
    Attr_tree,
    Attr_memory_union,
    Attr_memory_union_list,
    Attr_persistent,
    Attr_ref,
    Attr_ref_list,
    Attr_ref_union,
    Attr_ref_union_list,
    Attr_scalar,
    Attr_scalar_list,
    Attr_standard,
    Attr_type,
    Attr_type_list,
    Attr_scalar_ref_union,
    Attr_scalar_ref_union_list,
    Attr_unknown,
    Md_blob,
    Md_boolean,
    Md_memory_object,
    Md_memory_union,
    Md_number,
    Md_ref_union,
    Md_root,
    Md_settings,
    Md_string,
    Md_temporal,
    Md_scalar_ref_union,
    Md_union
} from "src/platform/metadata/metadata";
import type {Ref} from "src/platform/runtime/impl-ref";
import type {BlobValue$} from "src/platform/runtime/impl-blob";
import type {Tree} from "src/platform/metadata/impl-tree";
import {standardAttributeIds} from "src/platform/core/constants";
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper, Attr_list_item} from "src/platform/metadata/tree-wrappers";
import type {sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {ChoiceFixedInput$, ChoiceLinkInput$} from "src/platform/types/choice-parameters";

export type MdAttributeRoleKey = "s" | "m" | "p" | "r" | "t" | "dp" | "u" | "ru" | "mu" | "ct" | "cs" | "cm" | "cr" | "cru" | "cmu" | "cu" | "tm"
/** Per-operation source renderer supplied by development authoring tools. */
export type MdTsSourceContext$ = {
    readonly metadataClassSourceName$: (class$: Md_root) => string
    readonly valueToTs$: (value$: unknown) => string
}
export function requireMdTsSourceContext$(context$: MdTsSourceContext$ | undefined): MdTsSourceContext$ {
    if (!context$) throw new Error("Active TypeScript metadata serialization requires MdTsSourceContext$")
    return context$
}
export type MdJsonMode = "0" | "TS" | "TS_demo"
export function assertMdJsonModeAvailable$(mode$: MdJsonMode | undefined) {
    if (mode$ === "TS_demo" && !__IS_DEV__) throw new Error("TS_demo metadata serialization is available only in development")
}
export function isMdTsJsonMode$(mode$: MdJsonMode | undefined) {
    assertMdJsonModeAvailable$(mode$)
    return isMdTsSourceMode$(mode$)
}

/** Serialization entry points validate the requested mode before selecting a renderer. */
export function isMdTsSourceMode$(mode$: MdJsonMode | undefined) {
    return !!__IS_DEV__ && (mode$ === "TS" || mode$ === "TS_demo")
}
export type MdAttributeRole = {
    s:   {desc: "scalar",               form: "scalar", class: Attr_scalar}
    m:   {desc: "memory object",        form: "object", class: Attr_memory}
    p:   {desc: "persistent object",    form: "object", class: Attr_persistent}
    r:   {desc: "reference",            form: "ref",    class: Attr_ref}
    t:   {desc: "type",                 form: "type",   class: Attr_type}
    dp:  {desc: "data path",            form: "path",   class: Attr_data_path}
    ru:  {desc: "reference union",      form: "union",  class: Attr_ref_union}
    mu:  {desc: "memory union",         form: "union",  class: Attr_memory_union}
    u:   {desc: "union",                form: "union",  class: Attr_scalar_ref_union}
    ct:  {desc: "type list",            form: "list",   class: Attr_type_list}
    cs:  {desc: "scalar list",          form: "list",   class: Attr_scalar_list}
    cm:  {desc: "memory object table",  form: "table",  class: Attr_table}
    cr:  {desc: "reference list",       form: "list",   class: Attr_ref_list}
    cru: {desc: "reference union list", form: "list",   class: Attr_ref_union_list}
    cmu: {desc: "memory union list",    form: "list",   class: Attr_memory_union_list}
    cu:  {desc: "union list",           form: "list",   class: Attr_scalar_ref_union_list}
    tm:  {desc: "memory object tree",   form: "tree",   class: Attr_tree}
}
export type MdNewResult<Class extends Md_root> = Class extends Md_root ? MdNewResultOne<Class> : never
type MdNewResultOne<Class extends Md_root> =
    Class extends {readonly shared_domain_$: true} ? ReturnType<Class["adjust_value$"]> :
    [MdScalarNewResult<Class>] extends [never] ? (
        Class extends Md_ref_union ? RU<Class> :
        Class extends Md_memory_union ? MU<Class> :
        Class extends Md_scalar_ref_union ? U<Class> :
        InstanceType<Class>
    ) : MdScalarNewResult<Class>

export type MdAttributeForm = MdAttributeRole[MdAttributeRoleKey]["form"]

export type B<Type extends Md_boolean = Md_boolean> = MdScalarAddon<"B", Type>
export type N<Type extends Md_number = Md_number> = MdScalarAddon<"N", Type>
export type S<Type extends Md_string = Md_string> = MdScalarAddon<"S", Type>
export type T<Type extends Md_temporal = Md_temporal> = MdScalarAddon<"T", Type>
export type BL<Type extends Md_blob = Md_blob> = MdScalarAddon<"BL", Type>

export type M<Type extends Md_memory_object = Md_memory_object> = object & DomainAddon<Type>
export type F<Type extends Md_memory_object = Md_memory_object> = object & DomainAddon<Type>

export type RU<Type extends Md_ref_union = Md_ref_union> = MdUnionNewResult<Type>
export type MU<Type extends Md_memory_union = Md_memory_union> = MdUnionNewResult<Type>
export type U<Type extends Md_scalar_ref_union = Md_scalar_ref_union> = MdUnionNewResult<Type>
export type MdScalarRefUnionJson =
    readonly [0, string] |
    readonly [1, 0 | 1] |
    readonly [2, number] |
    readonly [3, string] |
    readonly [4, string]

type MdScalarKey = "B" | "N" | "S" | "T" | "BL"
type MdScalarPrimitive<Key extends MdScalarKey> = {B: boolean, N: number, S: string, T: Date, BL: BlobValue$}[Key]
type MdScalarClass<Key extends MdScalarKey> = {B: Md_boolean, N: Md_number, S: Md_string, T: Md_temporal, BL: Md_blob}[Key]
type MdScalarAddon<Key extends MdScalarKey, Type extends MdScalarClass<Key> = MdScalarClass<Key>> = MdScalarPrimitive<Key> & DomainAddon<Type>
type MdUnionNewResult<Type extends Md_union> = null | (MdNewResult<MdUnionMemberClass<Type>> & DomainAddon<Type>)
type MdUnionMemberClass<Type extends Md_union> = Type extends {readonly types$: infer Member} ? MdTypeClass<Member> : never

type MdScalarNewResult<Class extends Md_root> = {[Key in MdScalarKey]: Class extends MdScalarClass<Key> ? MdScalarPrimitive<Key> & DomainAddon<Class> : never}[MdScalarKey]

type DomainAddon<Type extends Md_root = Md_root> = { readonly metadata_$?: Type }

/////////////////////////////////////
// SPECIFICATION
/////////////////////////////////////
export type MdModelClassSpec<Class extends Md_root> = {
    readonly static$?: () => SpecStatic<Class> // static own values
    readonly staticFields$?: () => SpecStaticFields<Class> // static own descriptors
    readonly staticFieldValues$?: () => SpecStaticValues<Class>// static input values applied to staticFields$ descriptors on frozen class
    readonly values$?: () => SpecValues<Class>// instance exemplars with values applied to instanceFields$ descriptors on frozen class

    readonly instance$?: () => SpecFixedFields<Class>// prototype instance own values (fixed)
    readonly instanceFields$?: () => SpecFields<Class>// instance own descriptors
    readonly commands$?: () => SpecCommands // own named sys_ui_form_command JSON values
    readonly types$?: () => SpecTypes<Class> // used only for unions - types included in union(except null)

    readonly children$?: () => SpecChildren<Class> // for initialization and visual appearance in md-tree
}

export type SpecStatic<Class extends Md_root> = {readonly [Field in MdStaticModelFieldKey<Class>]?: Class[Field]}
export type SpecStaticValues<Class extends Md_root> = {readonly [Field in MdStaticModelFieldKey<Class>]?: SpecInputValue<Class[Field]>}
export type SpecStaticFields<Class extends Md_root> = {readonly [Field in MdStaticModelFieldKey<Class>]?: MdStaticFieldSpecFor<Class[Field]>}
export type SpecFields<Class extends Md_root> = {readonly [Field in MdInstanceModelFieldKey<Class>]?: MdStaticFieldSpecFor<InstanceType<Class>[Field]> & {
    readonly choice_parameters$?: readonly ChoiceFixedInput$[]
    readonly choice_parameter_links$?: readonly ChoiceLinkInput$[]
}}
export type SpecCommands = Partial<Record<DollarKey, SpecObjectValue<sys_ui_form_command>>>
export type SpecFixedFields<Class extends Md_root> = {readonly [Field in Extract<ReadonlyKeys<InstanceType<Class>>, MdInstanceModelFieldKey<Class>>]?: InstanceType<Class>[Field]}
export type SpecTypes<Class extends Md_root> = Class extends {readonly types$: infer Type} ? readonly MdTypeClass<Type>[] : never
export type SpecChildren<Class extends Md_root> = Md_root[]
export type SpecValues<Class extends Md_root> = Pick<Class, MdStaticModelFieldKey<Class>> extends infer Values ? {readonly [Field in keyof Values as Values[Field] extends InstanceType<Class> ? Field : never]?: SpecValue<Class>} : never

type MdTypeClass<Type> = Type extends Md_root ? Type : never
type MdInternalStaticKey = "spec_$" | "parent_$" | "full_name$" | "empty_value_$" | "values_$" | "fields_$" | "static_fields_$" | "commands_$" | "src_path_$"
type MdInternalInstanceKey = "metadata_$" | "ref_guid_$" | "ref_target_$"
type MdStaticModelFieldKey<Class extends Md_root> = {[Field in keyof Class]: Field extends DollarKey ? Field extends MdInternalStaticKey ? never : Field : never}[keyof Class]
type MdInstanceModelFieldKey<Class extends Md_root> = {[Field in keyof InstanceType<Class>]: Field extends DollarKey ? Field extends MdInternalInstanceKey ? never : Field : never}[keyof InstanceType<Class>]
type SpecInputValue<Value> =
    Value extends SharedScalarValue<Md_root> ? Value | string :
    Value extends Date ? Value | string :
    Value extends attr_list_wrapper<infer Type, infer ItemValue> ? readonly (SpecInputValue<ItemValue> | SpecTreeRow<Attr_list_item<Type, ItemValue>>)[] :
    Value extends CommandTypes$<infer Type$> ? readonly (Type$ | {readonly value$: Type$})[] :
    Value extends attr_tree_wrapper<infer Row> ? readonly SpecTreeRow<Row>[] :
    Value extends attr_table_wrapper<infer Row> ? readonly SpecRow<Row>[] :
    Value extends Tree<infer Row> ? readonly SpecTreeRow<Row>[] :
    Value extends Ref<infer Target> ? Value | Target | string | number :
    Value extends InstanceType<Md_root> ? Value | SpecObjectValue<Value> :
    // RU and U runtime values overlap structurally; the materialized descriptor validates the selected JSON wire shape.
    [Value] extends [RU<infer Type>] ? Value | InstanceType<MdUnionMemberClass<Type>> | string | MdScalarRefUnionJson :
    [Value] extends [U<infer Type>] ? Value | MdScalarRefUnionJson :
    Value
type SpecRow<Row extends object> = Row extends InstanceType<Md_root>
    ? SpecObjectValue<Row>
    : {readonly [Field in keyof Row]?: SpecInputValue<Row[Field]>}
type SpecTreeRow<Row extends object> = SpecRow<Row> & {
    readonly _r?: readonly SpecTreeRow<Row>[]
}
type MdJsonValue<Value> =
    Value extends SharedScalarValue<Md_root> ? Value | string :
    Value extends Date ? Value | string :
    Value extends Md_root ? Value | number | null :
    Value extends attr_list_wrapper<infer Type, infer ItemValue> ? readonly (MdJsonValue<ItemValue> | MdJsonRow<Attr_list_item<Type, ItemValue>>)[] :
    Value extends attr_tree_wrapper<infer Row> ? readonly MdJsonTreeRow<Row>[] :
    Value extends attr_table_wrapper<infer Row> ? readonly MdJsonRow<Row>[] :
    Value extends Tree<infer Row> ? readonly MdJsonTreeRow<Row>[] :
    Value extends Ref<infer Target> ? Value | Target | string | number :
    Value extends InstanceType<Md_root> ? MdJsonInstance<Value> :
    [Value] extends [RU<infer Type>] ? Value | InstanceType<MdUnionMemberClass<Type>> | string | MdScalarRefUnionJson :
    [Value] extends [U<infer Type>] ? Value | MdScalarRefUnionJson :
    Value
type MdJsonRow<Row extends object> = Row extends InstanceType<Md_root>
    ? MdJsonInstance<Row>
    : {readonly [Field in keyof Row]?: MdJsonValue<Row[Field]>}
type MdJsonTreeRow<Row extends object> = MdJsonRow<Row> & {
    readonly [standardAttributeIds.parent_id$]?: number
}
export type MdJsonInstance<Value extends InstanceType<Md_root>> = {
    readonly [Field in keyof Value as Field extends DollarKey
        ? Field extends MdInternalInstanceKey ? never : Field
        : never]?: Field extends "ref$" ? string | number : MdJsonValue<Value[Field]>
}
type SpecObjectValue<Value extends InstanceType<Md_root>> = {
    readonly [Field in keyof Value as Field extends DollarKey
        ? Field extends MdInternalInstanceKey ? never : Field
        : never]?: Field extends "ref$" ? string | number : SpecInputValue<Value[Field]>
}
type SpecValue<Class extends Md_root> = SpecObjectValue<InstanceType<Class>> & (Class extends Md_settings ? {readonly ref$?: 1} : {})
type MdClassForInstance<Instance> = Md_root & {readonly prototype: Instance}

type MdObjectFieldSpec<Field> = Field extends object ? {readonly role: Attr_memory | Attr_persistent, readonly type: MdClassForInstance<Field>} : never
type MdRefFieldSpec<Field> = Field extends Ref<infer Data> ? {readonly role: Attr_ref, readonly type: MdClassForInstance<Data>} : never
type MdTypeFieldSpec<Field> = Field extends Md_root ? {readonly role: Attr_type, readonly type: Field} : never
type MdFieldSpecWithRoleValues<Spec> = Spec extends {readonly role: infer Role extends Md_root}
    ? Spec & Partial<Pick<InstanceType<Role>, Exclude<MdInstanceModelFieldKey<Role>, "choice_parameters$" | "choice_parameter_links$">>>
    : Spec
type MdStaticFieldSpecFor<Field> = MdFieldSpecWithRoleValues<MdScalarFieldSpec<Field> | MdStandardFieldSpec | MdDataPathFieldSpec<Field> | MdDynamicViewFieldSpec<Field> | MdEventFieldSpec<Field> | MdObjectFieldSpec<Field> | MdRefFieldSpec<Field> | MdTypeFieldSpec<Field> | MdUnionFieldSpec<Field> | MdListFieldSpec<Field> | MdTableFieldSpec<Field> | MdTreeFieldSpec<Field> | MdNullFieldSpec<Field> | MdUnknownFieldSpec<Field> | MdAnyUnknownFieldSpec>

/** Erased type association between a solution value wrapper and its metadata token. */
export interface SharedScalarValue<Type extends Md_root> {readonly sharedScalarType: Type}
type MdScalarFieldSpec<Field> = Field extends SharedScalarValue<infer Type> ? {readonly role: Attr_scalar, readonly type: Type}
    : {[Key in MdScalarKey]: Field extends MdScalarPrimitive<Key> ? {readonly role: Attr_scalar, readonly type: MdScalarClass<Key>} : never}[MdScalarKey]
type MdStandardFieldSpec = {readonly role: Attr_standard, readonly type: Md_root}
type MdDataPathFieldSpec<Field> = Field extends string ? {readonly role: Attr_data_path, readonly type: Md_root} : never
type MdDynamicViewFieldSpec<Field> = Field extends object ? {readonly role: Attr_dynamic_view, readonly type: () => unknown} : never
type MdEventFieldSpec<Field> = Field extends (...args: any[]) => unknown ? {readonly role: Attr_event, readonly type: null} : never
type MdNullFieldSpec<Field> = [Field] extends [null] ? {readonly role: Attr_type, readonly type: null} : never
type MdAnyUnknownFieldSpec = {readonly role: Attr_unknown, readonly type: null}
type MdUnknownFieldSpec<Field> = [unknown] extends [Field] ? {readonly role: Attr_unknown, readonly type: null} : never

type MdUnionFieldSpec<Field> =
    Field extends U<infer Type> ? {readonly role: Attr_scalar_ref_union, readonly type: Type} :
    Field extends RU<infer Type> ? {readonly role: Attr_ref_union, readonly type: Type} :
    Field extends MU<infer Type> ? {readonly role: Attr_memory_union, readonly type: Type} :
    never
type MdListFieldSpec<Field> = Field extends object ? {readonly role: Attr_type_list | Attr_scalar_list | Attr_ref_list | Attr_ref_union_list | Attr_memory_union_list | Attr_scalar_ref_union_list, readonly type: Md_root} : never
type MdTableFieldSpec<Field> = Field extends object ? {readonly role: Attr_table, readonly type: Md_root} : never
type MdTreeFieldSpec<Field> = Field extends object ? {readonly role: Attr_tree, readonly type: Md_root} : never

export type {
    attr_list_wrapper,
    attr_table_wrapper,
    attr_tree_wrapper,
    attr_type_list_wrapper,
    Attr_list_item,
    Attr_list_value,
    Attr_list_wrapper,
    Attr_table_wrapper,
    Attr_tree_wrapper,
} from "src/platform/metadata/tree-wrappers"
