import type {Row, Tree} from "src/platform/metadata/impl-tree"

/** Visible rows of one in-memory tree while a search is active. The source rows retain their identity. */
export class TreeSearchRows$<R extends object> {
    readonly matches$ = new Set<number>()
    private readonly ancestors$ = new Set<number>()
    readonly rows$: Row<R>[] = []
    readonly indices$ = new Map<number, number>()

    constructor(
        readonly tree$: Tree<R>,
        readonly query$: string,
        readonly text_$: (row$: Row<R>) => string,
        readonly expansion$ = new Map<number, boolean>(),
    ) {
        const tokens$ = query$.trim().toLocaleLowerCase().split(/\s+/)
        const visit$ = (row$: Row<R>): boolean => {
            const text$ = text_$(row$).toLocaleLowerCase()
            const match$ = tokens$.every(token$ => text$.includes(token$))
            if (match$) this.matches$.add(row$.id)
            let hasMatchBelow$ = false
            for (const child$ of row$.children) {
                if (visit$(child$)) hasMatchBelow$ = true
            }
            if (hasMatchBelow$) this.ancestors$.add(row$.id)
            return match$ || hasMatchBelow$
        }
        for (const row$ of tree$) visit$(row$)
        this.collectVisible$()
    }

    isOpen$(row$: Row<R>) {
        return this.expansion$.get(row$.id) ?? this.ancestors$.has(row$.id)
    }

    toggle$(row$: Row<R>) {
        this.expansion$.set(row$.id, !this.isOpen$(row$))
        this.collectVisible$()
    }

    private collectVisible$() {
        this.rows$.length = 0
        this.indices$.clear()
        const append$ = (row$: Row<R>, showContents$: boolean) => {
            const matched$ = this.matches$.has(row$.id)
            if (!showContents$ && !matched$ && !this.ancestors$.has(row$.id)) return
            this.indices$.set(row$.id, this.rows$.length)
            this.rows$.push(row$)
            if (!this.isOpen$(row$)) return
            const showChildren$ = showContents$ || matched$ && this.expansion$.get(row$.id) === true
            for (const child$ of row$.children) append$(child$, showChildren$)
        }
        for (const row$ of this.tree$) append$(row$, false)
    }
}
