import {formItemLayout$} from "src/platform/ui/group/group-usual/group-layout"
import {useEffect, useRef} from "react";
import type {MdModelClassSpec, SpecFields, SpecStatic, SpecValues, U} from "src/platform/types/types";
import {attr_memory, attr_scalar, attr_scalar_ref_union, registerType, sys_bool, type Sys_bool_null, sys_bool_null, sys_enum} from "src/platform/metadata/metadata";
import {sys_ui_f_decoration, type sys_ui_f_item} from "src/platform/ui/model/ui-items";
import type {RuntimeItem} from "src/platform/ui/form/runtime-form";
import type {MapHandle$, MapProvider$, MapSource$} from "src/platform/ui/map/map-provider";
import styles from "src/platform/ui/map/Map.module.css";

export class ui_map_load_state extends sys_enum {
    declare static readonly idle$: ui_map_load_state;
    declare static readonly loading$: ui_map_load_state;
    declare static readonly ready$: ui_map_load_state;
    declare static readonly unavailable$: ui_map_load_state;
    static spec_$ = registerType(this, {
        staticFieldValues$: () => ({description$: "Map Load State"} satisfies SpecStatic<typeof ui_map_load_state>),
        values$: () => ({idle$: {id$: 0, description$: "Idle"}, loading$: {id$: 1, description$: "Loading"}, ready$: {id$: 2, description$: "Ready"}, unavailable$: {id$: 3, description$: "Unavailable"}} satisfies SpecValues<typeof ui_map_load_state>),
    } satisfies MdModelClassSpec<typeof ui_map_load_state>);
}

/** Ready materialized wrapper. Opening/status are published paths, SDK handles are ephemeral. */
export class sys_ui_f_map<Key$ = string> extends sys_ui_f_decoration {
    declare map_open$: boolean;
    declare load_state$: ui_map_load_state;
    declare selected_result_only$: U<Sys_bool_null>;
    declare source_$: MapSource$<Key$>;
    declare dependencies_$: readonly sys_ui_f_item[];
    /** A selection can change independently of the version of the editor displaying it. */
    declare selection_path_$?: unknown;
    /** Optional derived visibility owned by a materialized page selector. */
    declare open_$?: () => boolean;
    /** Invoked only when the visitor actually opens the map. No key in initial JSX/bundle. */
    declare provider_$?: () => Promise<MapProvider$<Key$>>;
    static spec_$ = registerType(this, {
        staticFieldValues$: () => ({description$: "Map"} satisfies SpecStatic<typeof sys_ui_f_map>),
        instanceFields$: () => ({map_open$: {role: attr_scalar, type: sys_bool}, load_state$: {role: attr_memory, type: ui_map_load_state}, selected_result_only$: {role: attr_scalar_ref_union, type: sys_bool_null}} satisfies SpecFields<typeof sys_ui_f_map>),
    } satisfies MdModelClassSpec<typeof sys_ui_f_map>);
    render$() {
        if (this.visible$ === false) return <></>;
        (this as this & RuntimeItem<any>).depend_on_item_version_$(...((this.dependencies_$ ?? []) as readonly (sys_ui_f_item & RuntimeItem<any>)[]));
        if (this.selection_path_$ !== undefined) (this as this & RuntimeItem<any>).depend_on_paths_$(this.selection_path_$);
        return <MapView$ item$={this}/>;
    }
}

function MapView$<Key$>({item$}: {item$: sys_ui_f_map<Key$>}) {
    const container$ = useRef<HTMLDivElement>(null);
    const handle$ = useRef<MapHandle$<Key$> | undefined>(undefined);
    const source$ = item$.source_$;
    const open$ = item$.open_$?.() ?? item$.map_open$;
    const hasPoints$ = source$.points_$().length > 0;
    // Keep an existing SDK instance while the View temporarily clears its loading window.
    const canMount$ = hasPoints$ || !!handle$.current;
    useEffect(() => {
        if (!open$ || !container$.current || !canMount$) return;
        let active$ = true;
        const element$ = container$.current;
        item$.load_state$ = ui_map_load_state.loading$;
        const initialize$ = async () => {
            if (!item$.provider_$) throw new Error("Map provider is not configured");
            const provider$ = await item$.provider_$();
            if (!active$) return;
            handle$.current = provider$.mount_$(element$, source$, () => {
                if (active$) item$.load_state$ = ui_map_load_state.unavailable$;
            });
            handle$.current.replacePoints_$(source$.points_$(), source$.selected_$());
            item$.load_state$ = ui_map_load_state.ready$;
        };
        void initialize$().catch(() => {
            if (active$) {
                handle$.current?.dispose_$();
                handle$.current = undefined;
                item$.load_state$ = ui_map_load_state.unavailable$;
            }
        });
        return () => { active$ = false; handle$.current?.dispose_$(); handle$.current = undefined; };
    }, [item$, open$, source$, canMount$]);
    useEffect(() => { handle$.current?.replacePoints_$(source$.points_$(), source$.selected_$()); });
    const points$ = source$.points_$();
    const selectedPoint$ = points$.find(point$ => Object.is(source$.selected_$(), point$.key$));
    return <section className={[styles.map, item$.class_name$].filter(Boolean).join(" ")} style={formItemLayout$(item$)} aria-label={item$.title$ || "Results map"}>
        <div className={styles.toolbar}><button data-map-toggle aria-expanded={item$.map_open$} onClick={() => { item$.map_open$ = !item$.map_open$; }}>
            {item$.map_open$ ? "Hide map" : "Show map"}</button>
            <span className={styles.status}>Approximate public areas. Map covers loaded results only.</span></div>
        {open$ && <>
            <p role="status" className={styles.status}>{item$.load_state$ === ui_map_load_state.unavailable$ ? "Map unavailable. You can still browse all results in the list." : item$.load_state$ === ui_map_load_state.loading$ ? "Loading map…" :
                `${points$.length} mapped of ${source$.loaded_$} loaded results${source$.total_$ === undefined ? "" : ` (${source$.total_$} total)`}.`}</p>
            <div ref={container$} className={styles.canvas} data-map-canvas/>
            {!points$.length && <p>No public points in the loaded results. Browse the list or change your filters.</p>}
            {item$.selected_result_only$ ? selectedPoint$ && <p className={styles.status} aria-label="Selected result">{selectedPoint$.title$}</p> : <div className={styles.choices} aria-label="Mapped results">{points$.map((point$, index$) => <button key={index$}
                aria-pressed={Object.is(source$.selected_$(), point$.key$)} onClick={() => source$.select_$(point$.key$)}>{point$.title$}</button>)}</div>
            }
        </>}
    </section>;
}
