/** Provider-neutral coordinates. A representative point is never an address. */
export interface MapCoordinates$ {
    readonly latitude$: number;
    readonly longitude$: number;
}

export interface MapPoint$<Key$> extends MapCoordinates$ {
    readonly key$: Key$;
    readonly title$: string;
}

/** SDK resources only. Business rows and selection remain in the owning runtime paths. */
export interface MapHandle$<Key$> {
    replacePoints_$(points$: readonly MapPoint$<Key$>[], selected$: Key$ | undefined): void;
    dispose_$(): void;
}

export interface MapProvider$<Key$> {
    mount_$(container$: HTMLDivElement, source$: Pick<MapSource$<Key$>, "select_$" | "selected_$">, unavailable_$: () => void): MapHandle$<Key$>;
}

export interface MapSource$<Key$> {
    points_$(): readonly MapPoint$<Key$>[];
    selected_$(): Key$ | undefined;
    select_$(key$: Key$): void;
    readonly total_$: number | undefined;
    readonly loaded_$: number;
}
