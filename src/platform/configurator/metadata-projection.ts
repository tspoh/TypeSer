import type {AnyStringRecord} from "src/platform/core/constants";
import {
    attr_collection_list,
    attr_field,
    md_memory_object,
    md_memory_union,
    md_persistent,
    md_ref_union,
    type Attr_collection_list,
    type Md_root,
    md_scalar_ref_union,
    md_union,
    value_list_item_any,
} from "src/platform/metadata/metadata";
import {STORE_PATH} from "src/platform/core/constants";
import {createListRowClass$, init4, init5, init6, initPredefinedValues$} from "src/platform/metadata/metadata-init";
import {ScalarTypeMap} from "src/platform/metadata/maps-impl";

type DeactivatedField = {
    owner: Md_root
    conf: unknown
}

const deactivatedFields = new WeakMap<attr_field, DeactivatedField>()
const configuratorChildOrder = new WeakMap<Md_root, Map<Md_root, number>>()

function configuratorChildren(owner: Md_root): Md_root[] {
    const children = owner.children as unknown
    if (!Array.isArray(children)) throw new Error(`Configurator children are not an ordered list for ${owner.name}`)
    if (Object.isFrozen(children)) throw new Error(`Configurator children are frozen for ${owner.name}`)
    return children
}

function childOrder(owner: Md_root) {
    let order = configuratorChildOrder.get(owner)
    if (!order) {
        order = new Map(configuratorChildren(owner).map((child, index) => [child, index]))
        configuratorChildOrder.set(owner, order)
    }
    return order
}

function sortConfiguratorChildren(owner: Md_root) {
    const children = configuratorChildren(owner)
    const order = childOrder(owner)
    children.sort((left, right) => order.get(left)! - order.get(right)!)
}

export function projectConfiguratorChild(owner: Md_root, child: Md_root) {
    if (!__IS_DEV__) throw new Error("Configurator child projection requires DBA mode")
    const children = configuratorChildren(owner)
    const order = childOrder(owner)
    if (order.has(child) || children.includes(child)) {
        throw new Error(`Duplicate configurator child ${owner.name}.${child.name}`)
    }
    order.set(child, order.size)
    children.push(child)
}

export function projectConfiguratorUnionTypes(owner: Md_root, orderedTypes: readonly Md_root[]) {
    if (!__IS_DEV__) throw new Error("Configurator union projection requires DBA mode")
    if (owner !== md_union && !(owner.prototype instanceof md_union)) {
        throw new Error(`Metadata class ${owner.name} is not a union`)
    }
    const allowedBase$ = owner === md_ref_union || owner.prototype instanceof md_ref_union
        ? md_persistent
        : owner === md_memory_union || owner.prototype instanceof md_memory_union
            ? md_memory_object
            : undefined
    const scalarRefOnly$ = owner === md_scalar_ref_union || owner.prototype instanceof md_scalar_ref_union
    const unionValues$: AnyStringRecord = {types_$: [...orderedTypes]}
    for (const key$ in ScalarTypeMap) {
        unionValues$[key$] = (ScalarTypeMap as AnyStringRecord)[key$].array ? [] : undefined
    }
    const uniqueTypes$ = new Set<Md_root>()
    for (const type$ of orderedTypes) {
        if (typeof type$ !== "function" || !type$.prototype) {
            throw new Error(`Invalid union member ${String(type$)}: ${owner.name}`)
        }
        if (uniqueTypes$.has(type$)) throw new Error(`Duplicate union member ${type$.name}: ${owner.name}`)
        uniqueTypes$.add(type$)
        if (allowedBase$ && type$ !== allowedBase$ && !(type$.prototype instanceof allowedBase$)) {
            throw new Error(`Union member ${type$.name} is not allowed for ${owner.name}`)
        }
        let found$ = false
        for (const key$ in ScalarTypeMap) {
            const {class: baseType$, array: array$} = (ScalarTypeMap as AnyStringRecord)[key$]
            if (type$ !== baseType$ && !(type$.prototype instanceof baseType$)) continue
            if (scalarRefOnly$ && baseType$ === md_memory_object) {
                throw new Error(`Union member ${type$.name} is not allowed for ${owner.name}`)
            }
            if (array$) unionValues$[key$].push(type$)
            else {
                if (unionValues$[key$]) throw new Error(`Duplicate union scalar category ${key$}: ${owner.name}`)
                unionValues$[key$] = type$
            }
            found$ = true
            break
        }
        if (!found$) throw new Error(`Unsupported union member ${type$.name}: ${owner.name}`)
    }
    for (const key$ in unionValues$) (owner as unknown as AnyStringRecord)[key$] = unionValues$[key$]
}

export function setConfiguratorChildActive(owner: Md_root, child: Md_root, active: boolean) {
    const children = configuratorChildren(owner)
    const order = childOrder(owner)
    const index = children.indexOf(child)
    if (!order.has(child)) throw new Error(`Unknown configurator child ${owner.name}.${child.name}`)
    if (active) {
        if (index >= 0) return
        children.push(child)
        sortConfiguratorChildren(owner)
        return
    }
    if (index < 0) return
    children.splice(index, 1)
}

export function discardConfiguratorChild(owner: Md_root, child: Md_root) {
    const children = configuratorChildren(owner)
    const order = childOrder(owner)
    const index = children.indexOf(child)
    if (!order.has(child) || index < 0) {
        throw new Error(`Unknown configurator child ${owner.name}.${child.name}`)
    }
    children.splice(index, 1)
    order.delete(child)
}

export function projectConfiguratorInstanceField(owner: Md_root, field: attr_field) {
    if (!__IS_DEV__) throw new Error("Configurator field projection requires DBA mode")
    const key = field.name$
    if (!key) throw new Error(`Missing configurator field name for ${owner.name}`)
    const fields = owner.fields_$ as AnyStringRecord
    if (Object.hasOwn(fields, key) || Object.hasOwn(owner.prototype, key)) {
        throw new Error(`Duplicate configurator field ${owner.name}.${key}`)
    }
    const storedValueType$ = field.value_type$
    if (field instanceof attr_collection_list && storedValueType$) {
        const valueType$ = storedValueType$.prototype instanceof value_list_item_any
            ? storedValueType$.fields_$.value$?.value_type$ ?? storedValueType$
            : storedValueType$
        const initializedTypes$: Md_root[] = []
        ;(field as any)[STORE_PATH].value_type$ = createListRowClass$(
            field.metadata_$ as Attr_collection_list,
            valueType$,
            true,
            initializedTypes$,
            field.choice_folders_and_items$,
        )
        for (const type$ of initializedTypes$) init4(type$, true)
        for (const type$ of initializedTypes$) init5(type$, true)
        for (const type$ of initializedTypes$) initPredefinedValues$(type$, true)
        for (const type$ of initializedTypes$) init6(type$, true)
    }
    Object.defineProperty(fields, key, {value: field, enumerable: true, configurable: true})
    Object.defineProperty(owner.prototype, key, {...field.getDescriptor$(), configurable: true})
    ;(owner.spec_$.instanceFields_conf$ as AnyStringRecord)[key] = field
    owner.invalidate_type_default_width_$()
}

export function renameConfiguratorInstanceField(
    owner: Md_root,
    field: attr_field,
    previousKey: string,
) {
    const key = field.name$
    if (!key) throw new Error(`Missing configurator field name for ${owner.name}`)
    if (key === previousKey) return
    const deactivated = deactivatedFields.get(field)
    if (deactivated) {
        if (deactivated.owner !== owner) throw new Error(`Invalid configurator field owner ${owner.name}.${key}`)
        return
    }
    const fields = owner.fields_$ as AnyStringRecord
    const confFields = owner.spec_$.instanceFields_conf$ as AnyStringRecord
    const prototype = owner.prototype as AnyStringRecord
    if (fields[previousKey] !== field ||
        !Object.hasOwn(confFields, previousKey) ||
        !Object.hasOwn(prototype, previousKey)) {
        throw new Error(`Unknown configurator field ${owner.name}.${previousKey}`)
    }
    if (Object.hasOwn(fields, key) ||
        Object.hasOwn(confFields, key) ||
        Object.hasOwn(prototype, key)) {
        throw new Error(`Duplicate configurator field ${owner.name}.${key}`)
    }
    const orderedFields = Object.entries(fields)
        .map(([fieldKey, value]) => [fieldKey === previousKey ? key : fieldKey, value] as const)
    const orderedConf = Object.entries(confFields)
        .map(([fieldKey, value]) => [fieldKey === previousKey ? key : fieldKey, value] as const)
    // Projection descriptors are created configurable; rollback is intentionally not attempted here.
    for (const fieldKey of Object.keys(fields)) {
        if (!delete fields[fieldKey]) throw new Error(`Cannot rename configurator field descriptor ${owner.name}.${fieldKey}`)
    }
    for (const fieldKey of Object.keys(confFields)) delete confFields[fieldKey]
    for (const [fieldKey, value] of orderedFields) {
        Object.defineProperty(fields, fieldKey, {value, enumerable: true, configurable: true})
    }
    for (const [fieldKey, value] of orderedConf) confFields[fieldKey] = value
    if (!delete prototype[previousKey]) {
        throw new Error(`Cannot rename configurator field accessor ${owner.name}.${previousKey}`)
    }
    Object.defineProperty(prototype, key, {...field.getDescriptor$(), configurable: true})
}

export function refreshConfiguratorInstanceFieldDescriptor(owner: Md_root, field: attr_field) {
    if (deactivatedFields.has(field)) return
    const key = field.name$
    const fields = owner.fields_$ as AnyStringRecord
    const prototype = owner.prototype as AnyStringRecord
    if (fields[key] !== field || !Object.hasOwn(prototype, key)) {
        throw new Error(`Unknown configurator field ${owner.name}.${key}`)
    }
    const storedValueType$ = field.value_type$
    if (field instanceof attr_collection_list && storedValueType$) {
        const valueType$ = storedValueType$.prototype instanceof value_list_item_any
            ? storedValueType$.fields_$.value$?.value_type$ ?? storedValueType$
            : storedValueType$
        const initializedTypes$: Md_root[] = []
        ;(field as any)[STORE_PATH].value_type$ = createListRowClass$(
            field.metadata_$ as Attr_collection_list,
            valueType$,
            true,
            initializedTypes$,
            field.choice_folders_and_items$,
        )
        for (const type$ of initializedTypes$) init4(type$, true)
        for (const type$ of initializedTypes$) init5(type$, true)
        for (const type$ of initializedTypes$) initPredefinedValues$(type$, true)
        for (const type$ of initializedTypes$) init6(type$, true)
    }
    Object.defineProperty(prototype, key, {...field.getDescriptor$(), configurable: true})
    owner.invalidate_type_default_width_$()
}

export function setConfiguratorInstanceFieldActive(owner: Md_root, field: attr_field, active: boolean) {
    const key = field.name$
    const fields = owner.fields_$ as AnyStringRecord
    const confFields = owner.spec_$.instanceFields_conf$ as AnyStringRecord
    const prototype = owner.prototype as AnyStringRecord
    const deactivated = deactivatedFields.get(field)
    if (active) {
        if (!deactivated) {
            if (fields[key] === field && Object.hasOwn(prototype, key)) return
            projectConfiguratorInstanceField(owner, field)
            return
        }
        if (deactivated.owner !== owner) throw new Error(`Invalid configurator field owner ${owner.name}.${key}`)
        Object.defineProperty(fields, key, {value: field, enumerable: true, configurable: true})
        Object.defineProperty(prototype, key, {...field.getDescriptor$(), configurable: true})
        confFields[key] = deactivated.conf
        deactivatedFields.delete(field)
        owner.invalidate_type_default_width_$()
        return
    }
    if (deactivated) return
    if (!Object.hasOwn(fields, key) &&
        !Object.hasOwn(confFields, key) &&
        !Object.hasOwn(prototype, key)) {
        return
    }
    if (fields[key] !== field || !Object.hasOwn(confFields, key)) {
        throw new Error(`Unknown configurator field ${owner.name}.${key}`)
    }
    deactivatedFields.set(field, {owner, conf: confFields[key]})
    if (Object.hasOwn(prototype, key) && !delete prototype[key]) {
        throw new Error(`Cannot deactivate configurator field accessor ${owner.name}.${key}`)
    }
    if (!delete fields[key]) throw new Error(`Cannot deactivate configurator field descriptor ${owner.name}.${key}`)
    delete confFields[key]
    owner.invalidate_type_default_width_$()
}

export function syncConfiguratorInstanceFields(owner: Md_root, orderedFields: readonly attr_field[]) {
    const fields = owner.fields_$ as AnyStringRecord
    const confFields = owner.spec_$.instanceFields_conf$ as AnyStringRecord
    const fieldByKey = new Map(orderedFields.map(field => [field.name$, field]))
    const confByKey = new Map(orderedFields.map(field => [field.name$, confFields[field.name$]]))
    const ownKeys = Object.keys(fields)
    if (ownKeys.length !== orderedFields.length || ownKeys.some(key => fields[key] !== fieldByKey.get(key))) {
        throw new Error(`Configurator field order projection mismatch for ${owner.name}`)
    }
    for (const key of ownKeys) {
        if (!delete fields[key]) throw new Error(`Cannot reorder configurator field descriptor ${owner.name}.${key}`)
        delete confFields[key]
    }
    for (const field of orderedFields) {
        const key = field.name$
        Object.defineProperty(fields, key, {value: field, enumerable: true, configurable: true})
        confFields[key] = confByKey.get(key)
    }
}

export function discardConfiguratorInstanceField(owner: Md_root, field: attr_field) {
    const key = field.name$
    const fields = owner.fields_$ as AnyStringRecord
    const prototype = owner.prototype as AnyStringRecord
    if (fields[key] !== field) throw new Error(`Unknown configurator field ${owner.name}.${key}`)
    if (Object.hasOwn(prototype, key) && !delete prototype[key]) {
        throw new Error(`Cannot discard configurator field accessor ${owner.name}.${key}`)
    }
    if (!delete fields[key]) throw new Error(`Cannot discard configurator field descriptor ${owner.name}.${key}`)
    delete (owner.spec_$.instanceFields_conf$ as AnyStringRecord)[key]
    owner.invalidate_type_default_width_$()
}
