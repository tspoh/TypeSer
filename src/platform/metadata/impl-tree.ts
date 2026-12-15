import {attr_field, md_root} from "src/platform/metadata/metadata";
import {assign, createNullObjectIfUndefined, createObject, defineProperty, getOwnPropertyDescriptor, getPrototypeOf, hasOwn, Object_prototype, setPrototypeOf, type CanonicalValueGuard$} from "src/platform/core/helpers";
import {STORE_PATH} from "src/platform/core/constants";
import {assertMdJsonModeAvailable$, isMdTsSourceMode$, requireMdTsSourceContext$, type MdTsSourceContext$, type MdJsonMode} from "src/platform/types/types";

export type Row<R extends object> = BaseRow<R> & R
export type TreeDataPathRow<DataPath$> =
    DataPath$ extends Tree<infer Row$ extends object> ? Row$ :
        DataPath$ extends {readonly result_row_type_$?: infer Row$ extends object} ? Row$ : any
export type TreeDataPathRuntimeRow<DataPath$> = Row<TreeDataPathRow<DataPath$>>
export interface CollectionSource<CurrentRow, CurrentData> {
    resolve_current_data$(currentRow$: CurrentRow): CurrentData | undefined
    get_current_row$(currentData$: CurrentData): CurrentRow
    contains_current_row$(currentRow$: CurrentRow): boolean
    same_current_row$(left$: CurrentRow, right$: CurrentRow): boolean
}
const objectFieldValues = Symbol.for("md.object.fieldValues")

type UnionBranchJson<R extends object> =
    R extends { readonly if?: infer IfMap extends object }
        ? {
            [K in keyof IfMap]?: IfMap[K] extends infer Branch | undefined ? Partial<Extract<Branch, object>> : never
        }
        : never
export type RowInput<R extends object> = Partial<R> | UnionBranchJson<R>

export type RowMaterializer<R extends object> = ((json?: Partial<R>) => object) & {
    fields_$?: Record<PropertyKey, RowFieldMaterializer>
}

type RowFieldMaterializer = {
    fromJson_$(value: unknown): unknown
}

export interface BaseRow<R extends object> {
    readonly id: number
    readonly depth: number
    readonly children: Rows<R>
    readonly nextRow: Row<R> | undefined
    readonly prevRow: Row<R> | undefined
    readonly rootRows: Tree<R>
    parentRow: Row<R> | undefined

    addChild(json?: RowInput<R>): Row<R>

    /** Internal reconciliation of one descriptor/projected field; never a path resolver. */
    set(key: string, value: unknown): void

    delete(): 1 | 0

    getIndex(): number

    move(shift: number): number

    toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown
}

type RowJson<R extends object> = RowInput<R> & { _r?: RowInput<R>[] }

type RowNode<R extends object> = {
    publicRow_$?: Row<R>
    publicRows_$?: Rows<R>
    parentRow_$?: RowNode<R>
    rootRow_$: RootNode<R>
    deleted_$?: 1
    prevSiblingRow_$?: RowNode<R>
    nextSiblingRow_$?: RowNode<R>
    firstChildRow_$?: RowNode<R>
    lastChildRow_$?: RowNode<R>
    id: number
    depth: number
}

type RootNode<R extends object> = RowNode<R> & {
    maxId_$: number
    version_$: number
    versionRows_$: number
    rowListeners_$?: Set<() => void>
    materializeRow_$?: RowMaterializer<R>
    rowFields_$?: () => readonly string[]
    rowPrototypes_$?: Map<object | null, object>
    canonical_value_guard_$?: CanonicalValueGuard$
}

function assertRowsEditable$<R extends object>(root$: RootNode<R>): void {
    if (root$.canonical_value_guard_$?.()) throw new Error("Collection cannot modify a canonical reference target")
}

function markRowsChanged<R extends object>(root: RootNode<R>): void {
    root.version_$++
    root.versionRows_$++
    root.rowListeners_$?.forEach(notify$ => notify$())
}

function unlinkNode<R extends object>(node: RowNode<R>): void {
    const parent = node.parentRow_$
    if (!parent) return

    if (node.prevSiblingRow_$) node.prevSiblingRow_$.nextSiblingRow_$ = node.nextSiblingRow_$
    if (node.nextSiblingRow_$) node.nextSiblingRow_$.prevSiblingRow_$ = node.prevSiblingRow_$
    if (parent.firstChildRow_$ === node) parent.firstChildRow_$ = node.nextSiblingRow_$
    if (parent.lastChildRow_$ === node) parent.lastChildRow_$ = node.prevSiblingRow_$

    delete node.parentRow_$
    delete node.prevSiblingRow_$
    delete node.nextSiblingRow_$
}

function updateNodeDepth<R extends object>(node: RowNode<R>, depth: number): void {
    node.depth = depth
    let child = node.firstChildRow_$
    while (child) {
        updateNodeDepth(child, depth + 1)
        child = child.nextSiblingRow_$
    }
}

function appendNode<R extends object>(parent: RowNode<R>, node: RowNode<R>): void {
    node.parentRow_$ = parent
    updateNodeDepth(node, parent.depth + 1)
    delete node.nextSiblingRow_$

    const last = parent.lastChildRow_$
    if (!last) {
        parent.firstChildRow_$ = node
        parent.lastChildRow_$ = node
        delete node.prevSiblingRow_$
        return
    }

    last.nextSiblingRow_$ = node
    node.prevSiblingRow_$ = last
    parent.lastChildRow_$ = node
}

function prependNode<R extends object>(parent: RowNode<R>, node: RowNode<R>): void {
    node.parentRow_$ = parent
    updateNodeDepth(node, parent.depth + 1)
    delete node.prevSiblingRow_$

    const first = parent.firstChildRow_$
    if (!first) {
        parent.firstChildRow_$ = node
        parent.lastChildRow_$ = node
        delete node.nextSiblingRow_$
        return
    }

    first.prevSiblingRow_$ = node
    node.nextSiblingRow_$ = first
    parent.firstChildRow_$ = node
}

function insertBeforeNode<R extends object>(parent: RowNode<R>, before: RowNode<R>, node: RowNode<R>): void {
    node.parentRow_$ = parent
    updateNodeDepth(node, parent.depth + 1)
    node.nextSiblingRow_$ = before
    node.prevSiblingRow_$ = before.prevSiblingRow_$
    if (before.prevSiblingRow_$) before.prevSiblingRow_$.nextSiblingRow_$ = node
    before.prevSiblingRow_$ = node
    if (parent.firstChildRow_$ === before) parent.firstChildRow_$ = node
}

function insertNode<R extends object>(parent: RowNode<R>, node: RowNode<R>, index: number): void {
    if (index <= 0) {
        prependNode(parent, node)
        return
    }

    let cursor = parent.firstChildRow_$
    while (cursor && index--) cursor = cursor.nextSiblingRow_$
    if (cursor) insertBeforeNode(parent, cursor, node)
    else appendNode(parent, node)
}

function markDeleted<R extends object>(node: RowNode<R>): void {
    node.deleted_$ = 1
    let child = node.firstChildRow_$
    while (child) {
        markDeleted(child)
        child = child.nextSiblingRow_$
    }
}

function* iterateNodes<R extends object>(parent: RowNode<R>, withChildren: boolean): IterableIterator<RowNode<R>> {
    let cursor = parent.firstChildRow_$
    while (cursor) {
        yield cursor
        if (withChildren) yield* iterateNodes(cursor, true)
        cursor = cursor.nextSiblingRow_$
    }
}

function nodeAt<R extends object>(parent: RowNode<R>, index: number): RowNode<R> | undefined {
    let cursor = parent.firstChildRow_$
    while (cursor && index--) cursor = cursor.nextSiblingRow_$
    return cursor
}

function isParentOf<R extends object>(parent: RowNode<R>, child: RowNode<R>): boolean {
    let cursor: RowNode<R> | undefined = parent
    while (cursor) {
        if (cursor === child) return true
        cursor = cursor.parentRow_$
    }
    return false
}

type RowSortPlan<R extends object> = {
    parent: RowNode<R>
    sorted: RowNode<R>[]
}

function collectSortPlans<R extends object>(
    parent: RowNode<R>,
    compare: (left: Row<R>, right: Row<R>) => number,
    withChildren: boolean,
    plans: RowSortPlan<R>[],
): void {
    const nodes: RowNode<R>[] = []
    for (let cursor = parent.firstChildRow_$; cursor; cursor = cursor.nextSiblingRow_$) nodes.push(cursor)
    if (nodes.length > 1) {
        const sorted = [...nodes].sort((left, right) => compare(left.publicRow_$!, right.publicRow_$!))
        if (sorted.some((node, index) => node !== nodes[index])) {
            plans.push({parent, sorted})
        }
    }
    if (withChildren) {
        for (const node of nodes) {
            if (node.firstChildRow_$) collectSortPlans(node, compare, true, plans)
        }
    }
}

function applySortPlans<R extends object>(plans: readonly RowSortPlan<R>[]): void {
    for (const {parent, sorted} of plans) {
        parent.firstChildRow_$ = sorted[0]
        parent.lastChildRow_$ = sorted[sorted.length - 1]
        for (let index = 0; index < sorted.length; index++) {
            const node = sorted[index]
            if (index === 0) delete node.prevSiblingRow_$
            else node.prevSiblingRow_$ = sorted[index - 1]
            if (index === sorted.length - 1) delete node.nextSiblingRow_$
            else node.nextSiblingRow_$ = sorted[index + 1]
        }
    }
}

export class Rows<R extends object> extends attr_field implements Iterable<Row<R>> {
    readonly #parentRow: RowNode<R>

    constructor(parentRow: RowNode<R>) {
        super();
        this.#parentRow = parentRow
        parentRow.publicRows_$ = this
    }

    protected get parentNode$(): RowNode<R> {
        return this.#parentRow
    }

    get rootRows(): Tree<R> {
        return this.#parentRow.rootRow_$.publicRows_$ as Tree<R>
    }

    get parentRow(): Row<R> | undefined {
        return this.#parentRow.publicRow_$
    }

    get firstRow(): Row<R> | undefined {
        return this.#parentRow.firstChildRow_$?.publicRow_$
    }

    get lastRow(): Row<R> | undefined {
        return this.#parentRow.lastChildRow_$?.publicRow_$
    }

    get length(): number {
        let result = 0
        let cursor = this.#parentRow.firstChildRow_$
        while (cursor) {
            result++
            cursor = cursor.nextSiblingRow_$
        }
        return result
    }

    isEmpty(): boolean {
        return !this.#parentRow.firstChildRow_$
    }

    clear(): void {
        assertRowsEditable$(this.#parentRow.rootRow_$)
        if (this.#parentRow.deleted_$) throw new Error("Cannot modify children of a deleted tree row")
        const parentRow = this.#parentRow
        let child = parentRow.firstChildRow_$
        if (!child) return
        while (child) {
            markDeleted(child)
            child = child.nextSiblingRow_$
        }
        delete parentRow.firstChildRow_$
        delete parentRow.lastChildRow_$
        markRowsChanged(parentRow.rootRow_$)
    }

    addFirst(json?: RowInput<R>): Row<R> {
        return this.insert(0, json)
    }

    addLast(json?: RowInput<R>): Row<R> {
        assertRowsEditable$(this.#parentRow.rootRow_$)
        if (this.#parentRow.deleted_$) throw new Error("Cannot modify children of a deleted tree row")
        const parentRow = this.#parentRow
        const row = new RuntimeRow(parentRow, json as RowJson<R>)
        appendNode(parentRow, RuntimeRow.nodeOf$<R>(row))
        row.initChildren(json as RowJson<R>)
        markRowsChanged(parentRow.rootRow_$)
        return row as unknown as Row<R>
    }

    insert(index: number, json?: RowInput<R>): Row<R> {
        assertRowsEditable$(this.#parentRow.rootRow_$)
        if (this.#parentRow.deleted_$) throw new Error("Cannot modify children of a deleted tree row")
        const parentRow = this.#parentRow
        const row = new RuntimeRow(parentRow, json as RowJson<R>)
        insertNode(parentRow, RuntimeRow.nodeOf$<R>(row), index)
        row.initChildren(json as RowJson<R>)
        markRowsChanged(parentRow.rootRow_$)
        return row as unknown as Row<R>
    }

    find(predicate: (row: Row<R>, index: number) => boolean): Row<R> | undefined {
        let index = 0
        for (const row of this) {
            if (predicate(row, index++)) return row
        }
        return undefined
    }

    filter(predicate: (row: Row<R>, index: number) => boolean): Row<R>[] {
        const result: Row<R>[] = []
        let index = 0
        for (const row of this) {
            if (predicate(row, index)) result.push(row)
            index++
        }
        return result
    }

    toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        assertMdJsonModeAvailable$(mode)
        if ((__IS_DEV__ && isMdTsSourceMode$(mode))) requireMdTsSourceContext$(context$)
        const result: unknown[] = []
        for (const row of this) result.push(row.toJSON(mode, context$))
        return (__IS_DEV__ && isMdTsSourceMode$(mode)) ? `[${result.join(", ")}]` : result
    }

    toArray(): Row<R>[] {
        return [...this]
    }

    * iterate(withChildren = true): IterableIterator<Row<R>> {
        for (const node of iterateNodes(this.#parentRow, withChildren)) {
            if (node.publicRow_$) yield node.publicRow_$
        }
    }

    getById(id: number): Row<R> | undefined {
        for (const node of iterateNodes(this.#parentRow, true)) {
            if (node.id === id) return node.publicRow_$
        }
        return undefined
    }

    [Symbol.iterator](): IterableIterator<Row<R>> {
        return this.iterate(false)
    }

    deleteNode(node: RowNode<R>): 1 | 0 {
        assertRowsEditable$(this.#parentRow.rootRow_$)
        assertRowsEditable$(node.rootRow_$)
        const parentRow = this.#parentRow
        if (node.deleted_$ || node.parentRow_$ !== parentRow) return 0
        unlinkNode(node)
        markDeleted(node)
        markRowsChanged(parentRow.rootRow_$)
        return 1
    }

    moveNode(node: RowNode<R>, shift: number): number {
        assertRowsEditable$(this.#parentRow.rootRow_$)
        assertRowsEditable$(node.rootRow_$)
        const parentRow = this.#parentRow
        if (node.deleted_$ || node.parentRow_$ !== parentRow || !shift) return 0

        let moved = 0
        while (moved !== shift) {
            if (shift > 0) {
                const next = node.nextSiblingRow_$
                if (!next) break
                unlinkNode(next)
                insertBeforeNode(parentRow, node, next)
                moved++
            } else {
                const prev = node.prevSiblingRow_$
                if (!prev) break
                unlinkNode(node)
                insertBeforeNode(parentRow, prev, node)
                moved--
            }
        }

        if (moved) markRowsChanged(parentRow.rootRow_$)
        return moved
    }

    sort(compare: (left: Row<R>, right: Row<R>) => number, withChildren = true): boolean {
        assertRowsEditable$(this.#parentRow.rootRow_$)
        if (this.#parentRow.deleted_$) throw new Error("Cannot sort children of a deleted tree row")
        const plans: RowSortPlan<R>[] = []
        collectSortPlans(this.#parentRow, compare, withChildren, plans)
        if (!plans.length) return false
        applySortPlans(plans)
        markRowsChanged(this.#parentRow.rootRow_$)
        return true
    }

    indexOfNode(node: RowNode<R>): number {
        let index = 0
        let cursor = this.#parentRow.firstChildRow_$
        while (cursor) {
            if (cursor === node) return index
            index++
            cursor = cursor.nextSiblingRow_$
        }
        return -1
    }

    protected rowAt(index: number): Row<R> | undefined {
        return nodeAt(this.#parentRow, index)?.publicRow_$
    }
}

function copyMaterializedProperties(target: object, materialized: object): void {
    for (const key of Reflect.ownKeys(materialized)) {
        const descriptor = getOwnPropertyDescriptor(materialized, key)
        if (!descriptor) continue
        if (key === objectFieldValues && "value" in descriptor && descriptor.value && typeof descriptor.value === "object") {
            defineProperty(target, key, {...descriptor, value: assign(createNullObjectIfUndefined(), descriptor.value)})
            continue
        }
        defineProperty(target, key, descriptor)
    }
}

function copyPrototypeProperties(target: object, source: object): void {
    let sourcePrototype: object | null = source
    while (sourcePrototype && sourcePrototype !== Object_prototype) {
        for (const key of Reflect.ownKeys(sourcePrototype)) {
            if (hasOwn(target, key)) continue
            const descriptor = getOwnPropertyDescriptor(sourcePrototype, key)
            if (descriptor) defineProperty(target, key, descriptor)
        }
        sourcePrototype = getPrototypeOf(sourcePrototype)
    }
}

function getRowPrototype<R extends object>(root: RootNode<R>, materializedPrototype: object | null): object {
    let cache = root.rowPrototypes_$
    if (!cache) {
        cache = new Map<object | null, object>()
        root.rowPrototypes_$ = cache
    }

    const rowPrototype = cache.get(materializedPrototype)
    if (rowPrototype) return rowPrototype

    const createdPrototype = createObject(RuntimeRow.prototype)
    const rowToJSON$ = getOwnPropertyDescriptor(RuntimeRow.prototype, "toJSON")
    if (rowToJSON$) defineProperty(createdPrototype, "toJSON", rowToJSON$)
    if (materializedPrototype && materializedPrototype !== Object_prototype) {
        copyPrototypeProperties(createdPrototype, materializedPrototype)
    }
    cache.set(materializedPrototype, createdPrototype)
    return createdPrototype
}

function applyMaterializedObject<R extends object>(target: object, root: RootNode<R>, materialized: object): void {
    setPrototypeOf(target, getRowPrototype(root, getPrototypeOf(materialized)))
    copyMaterializedProperties(target, materialized)
    // Accessors keep their mutable, hidden storage; the public metadata shape is fixed.
    if (Object.isFrozen(materialized) || root.materializeRow_$?.fields_$) Object.freeze(target)
}

function materializeRow<R extends object>(target: object, root: RootNode<R>, data: Partial<R>): void {
    const materializer = root.materializeRow_$
    const materialized = materializer ? materializer(data) : data
    if (!materialized || typeof materialized !== "object") throw new Error("Tree row materializer must return object")
    applyMaterializedObject(target, root, materialized)
}

class RuntimeRow<R extends object> implements BaseRow<R> {
    static nodeOf$<R extends object>(row$: RuntimeRow<R>): RowNode<R> {
        if (!(#node in row$)) throw new Error("Tree row is not a runtime row")
        return row$.#node
    }

    readonly #node: RowNode<R>

    constructor(parent: RowNode<R>, json?: RowJson<R>, ownedMaterialized$?: object) {
        if (json === null) throw new Error("Tree row cannot be null")

        const root = parent.rootRow_$
        this.#node = {
            publicRow_$: this as unknown as Row<R>,
            parentRow_$: parent,
            rootRow_$: root,
            id: ++root.maxId_$,
            depth: parent.depth + 1,
        }

        const {_r, ...data} = (json ?? {}) as RowJson<R>
        if (ownedMaterialized$) applyMaterializedObject(this, root, ownedMaterialized$)
        else materializeRow(this, root, data as Partial<R>)
    }

    initChildren(json?: RowJson<R>): void {
        if (json?._r?.length) {
            const rows = this.children
            for (const child of json._r) rows.addLast(child)
        }
    }

    get id(): number {
        return this.#node.id
    }

    get depth(): number {
        return this.#node.depth
    }

    get children(): Rows<R> {
        return this.#node.publicRows_$ ?? new Rows(this.#node)
    }

    get nextRow(): Row<R> | undefined {
        return this.#node.nextSiblingRow_$?.publicRow_$
    }

    get prevRow(): Row<R> | undefined {
        return this.#node.prevSiblingRow_$?.publicRow_$
    }

    get rootRows(): Tree<R> {
        return this.#node.rootRow_$.publicRows_$ as Tree<R>
    }

    get parentRow(): Row<R> | undefined {
        return this.#node.parentRow_$?.publicRow_$
    }

    set parentRow(parent: Row<R> | undefined) {
        assertRowsEditable$(this.#node.rootRow_$)
        if (this.#node.deleted_$) throw new Error("Cannot reparent a deleted tree row")
        if (!parent) return
        const parentNode = RuntimeRow.nodeOf$<R>(parent as unknown as RuntimeRow<R>)
        if (parentNode.deleted_$) throw new Error("Cannot reparent to a deleted tree row")
        if (!parentNode || parentNode.rootRow_$ !== this.#node.rootRow_$ || isParentOf(parentNode, this.#node)) return
        unlinkNode(this.#node)
        prependNode(parentNode, this.#node)
        markRowsChanged(this.#node.rootRow_$)
    }

    addChild(json?: RowInput<R>): Row<R> {
        return this.children.addLast(json)
    }

    set(key: string, value: unknown): void {
        const root$ = this.#node.rootRow_$
        assertRowsEditable$(root$)
        const fields$ = root$.materializeRow_$?.fields_$
            ?? (this as unknown as md_root).metadata_$?.fields_$
        const allowed$ = fields$ ? key in fields$ && !(key in Object_prototype)
            : root$.rowFields_$ ? root$.rowFields_$().includes(key) : hasOwn(this, key)
        if (!key || key.includes('.') || !allowed$) throw new Error(`Unknown tree row field: ${key}`)
        ;(this as unknown as Record<string, unknown>)[key] = value
        root$.version_$++
    }

    delete(): 1 | 0 {
        assertRowsEditable$(this.#node.rootRow_$)
        const rows = this.#node.parentRow_$?.publicRows_$
        return rows instanceof Rows ? rows.deleteNode(this.#node) : 0
    }

    getIndex(): number {
        const rows = this.#node.parentRow_$?.publicRows_$
        return rows instanceof Rows ? rows.indexOfNode(this.#node) : -1
    }

    move(shift: number): number {
        assertRowsEditable$(this.#node.rootRow_$)
        const rows = this.#node.parentRow_$?.publicRows_$
        return rows instanceof Rows ? rows.moveNode(this.#node, shift) : 0
    }

    toString(): string {
        return String((this as any).description$ ?? '<..>')
    }

    toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        assertMdJsonModeAvailable$(mode)
        if ((__IS_DEV__ && isMdTsSourceMode$(mode))) requireMdTsSourceContext$(context$)
        const storage$ = (this as any)[STORE_PATH]
        let result$: unknown
        if (storage$ && (this as any).metadata_$) {
            result$ = md_root.prototype.toJSON.call(this, mode, context$)
        } else {
            const result: Record<string, unknown> = {}
            const values = (this as any)[objectFieldValues]
            if (values && typeof values === "object") {
                for (const key in values) result[key] = values[key]
            } else {
                for (const key in this) {
                    result[key] = (this as any)[key]
                }
            }
            result$ = result
        }
        if (this.children.isEmpty()) return result$

        const children$ = this.children.toJSON(mode, context$)
        if ((__IS_DEV__ && isMdTsSourceMode$(mode))) {
            const source$ = result$ as string
            return source$ === "{}" ? `{_r: ${children$}}` : `${source$.slice(0, -1)}, _r: ${children$}}`
        }
        const resultObject$ = result$ as Record<string, unknown>
        resultObject$._r = children$
        return result$
    }
}

export class Tree<R extends object> extends Rows<R> {
    constructor(json?: Iterable<RowInput<R>> | RowInput<R>[], materializeRow?: RowMaterializer<R>, rowFields$?: () => readonly string[]) {
        const root = createRootNode(materializeRow)
        root.rowFields_$ = rowFields$
        super(root)
        root.publicRows_$ = this
        if (json) {
            for (const row of json) this.addLast(row)
        }
    }

    /** Isolate owned row storage without encoding refs, class tokens or frozen fields. */
    copy_owned_collection_$(
        copyValue$: (value$: unknown) => unknown,
        guard$?: CanonicalValueGuard$,
        register$?: (copy$: unknown) => void,
    ): this {
        const sourceRoot$ = this.parentNode$.rootRow_$
        const Constructor$ = this.constructor as new(json$?: undefined, materializer$?: RowMaterializer<R>, rowFields$?: () => readonly string[]) => this
        const copy$ = new Constructor$(undefined, sourceRoot$.materializeRow_$, sourceRoot$.rowFields_$)
        register$?.(copy$)
        const root$ = copy$.parentNode$.rootRow_$
        const copyChildren$ = (sourceParent$: RowNode<R>, parent$: RowNode<R>) => {
            for (let source$ = sourceParent$.firstChildRow_$; source$; source$ = source$.nextSiblingRow_$) {
                const sourceRow$ = source$.publicRow_$!
                const materialized$ = createObject(getPrototypeOf(sourceRow$))
                for (const key$ of Reflect.ownKeys(sourceRow$)) {
                    defineProperty(materialized$, key$, getOwnPropertyDescriptor(sourceRow$, key$)!)
                }
                const row$ = new RuntimeRow(parent$, undefined, copyValue$(materialized$) as object)
                RuntimeRow.nodeOf$<R>(row$).id = source$.id
                appendNode(parent$, RuntimeRow.nodeOf$<R>(row$))
                copyChildren$(source$, RuntimeRow.nodeOf$<R>(row$))
            }
        }
        copyChildren$(sourceRoot$, root$)
        root$.maxId_$ = sourceRoot$.maxId_$
        root$.version_$ = sourceRoot$.version_$
        root$.versionRows_$ = sourceRoot$.versionRows_$
        root$.canonical_value_guard_$ = guard$
        return copy$
    }

    get ver(): number {
        return this.parentNode$.rootRow_$.version_$
    }

    get rVer(): number {
        return this.parentNode$.rootRow_$.versionRows_$
    }

    subscribeRows_$(notify$: () => void) {
        const listeners$ = this.parentNode$.rootRow_$.rowListeners_$ ??= new Set()
        listeners$.add(notify$)
        return () => { listeners$.delete(notify$) }
    }

    get editable_$(): boolean {
        return !this.parentNode$.rootRow_$.canonical_value_guard_$?.()
    }

    getById(idOrRow: number | Row<R>): Row<R> | undefined {
        if (typeof idOrRow === 'number') return super.getById(idOrRow)
        if (idOrRow.rootRows !== this) return undefined
        let row: Row<R> | undefined = idOrRow
        while (row && RuntimeRow.nodeOf$<R>(row as unknown as RuntimeRow<R>).deleted_$) {
            row = row.nextRow ?? row.parentRow
        }
        return row
    }

    resolve_current_data$(currentRow$: Row<R>): Row<R> | undefined {
        return this.getById(currentRow$)
    }

    get_current_row$(currentData$: Row<R>): Row<R> {
        return currentData$
    }

    contains_current_row$(currentRow$: Row<R>): boolean {
        return !!this.getById(currentRow$)
    }

    same_current_row$(left$: Row<R>, right$: Row<R>): boolean {
        return left$ === right$
    }

    toString(): string {
        const result: string[] = []
        for (const row of this) {
            if (result.length > 5) {
                result.push('...')
                break
            }
            result.push(String(row))
        }
        return result.join(', ')
    }
}

function createRootNode<R extends object>(materializeRow?: RowMaterializer<R>): RootNode<R> {
    const root = {
        maxId_$: 0,
        version_$: 1,
        versionRows_$: 1,
        materializeRow_$: materializeRow,
        id: 0,
        depth: -1,
    } as RootNode<R>
    root.rootRow_$ = root
    return root
}
