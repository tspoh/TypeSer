import {GoogleMapsProvider$, type GoogleMapsApi$} from "src/platform/ui/map/google-maps-provider";

/** SDK-boundary checks using an injected resource fixture, without Google requests or keys. */
export function checkMapProvider$(container$: HTMLDivElement): string[] {
    const passed$: string[] = [];
    const assert$ = (condition$: boolean, name$: string) => { if (!condition$) throw new Error(name$); passed$.push(name$); };
    type MapContract$ = InstanceType<GoogleMapsApi$["Map"]>;
    type Feature$ = Parameters<MapContract$["data"]["remove"]>[0];
    const features$ = new Map<string, Feature$>();
    let click_$: ((event$: {feature: Feature$}) => void) | undefined;
    let style_$: Parameters<MapContract$["data"]["setStyle"]>[0] | undefined;
    let fits$ = 0;
    let listenerRemovals$ = 0;
    let selected$: string | undefined;
    class FixtureMap$ implements MapContract$ {
        readonly data: MapContract$["data"] = {
            add: value$ => {
                const feature$ = {getId: () => value$.id, setProperty: () => {}};
                features$.set(value$.id, feature$);
                return feature$;
            },
            remove: feature$ => { features$.delete(String(feature$.getId())); },
            setStyle: style$ => { style_$ = style$; },
            addListener: (_name$, listener$) => { click_$ = listener$; return {remove: () => { listenerRemovals$++; click_$ = undefined; }}; },
        };
        fitBounds() { fits$++; }
        setCenter() { fits$++; }
        setZoom() {}
        unbindAll() {}
    }
    const api$: GoogleMapsApi$ = {Map: FixtureMap$, Data: {Point: class {constructor(readonly position$: {lat: number; lng: number}) {}}},
        LatLngBounds: class {extend() {}}, SymbolPath: {CIRCLE: 0}, event: {clearInstanceListeners() {}}};
    const handle$ = new GoogleMapsProvider$(api$).mount_$(container$, {selected_$: () => selected$, select_$: key$ => { selected$ = key$; }});
    const a$ = {key$: "a", title$: "A", latitude$: 40, longitude$: -75};
    const b$ = {key$: "b", title$: "B", latitude$: 40, longitude$: -75};
    const c$ = {key$: "c", title$: "C", latitude$: 41, longitude$: -76};
    handle$.replacePoints_$([a$, b$, c$], selected$);
    assert$(features$.size === 2, "coincident records share one feature, distinct places remain separate");
    const coincident$ = features$.get("40/-75");
    if (!coincident$ || !click_$) throw new Error("Fixture has no coincident feature/listener");
    click_$({feature: coincident$});
    assert$(selected$ === "a", "first marker click selects first stable key");
    click_$({feature: coincident$});
    assert$(selected$ === "b", "second marker click reaches coincident record");
    handle$.replacePoints_$([a$, b$, c$], selected$);
    assert$(fits$ === 1, "selection change preserves viewport");
    assert$(style_$?.(coincident$).zIndex === 2, "selected coincident group has active styling");
    selected$ = "a"; // Another producer changed the canonical selection after the last paint.
    click_$({feature: coincident$});
    assert$(selected$ === "b", "marker reads current canonical selection instead of last painted value");
    handle$.replacePoints_$([c$], selected$);
    assert$(features$.size === 1 && !features$.has("40/-75"), "filter/window replacement removes stale features");
    handle$.replacePoints_$([], undefined);
    assert$(features$.size === 0, "empty results remove every feature");
    handle$.dispose_$(); handle$.dispose_$();
    assert$(listenerRemovals$ === 1, "listener disposal is idempotent");
    handle$.replacePoints_$([a$], "a");
    assert$(features$.size === 0, "disposed handle cannot recreate features");
    return passed$;
}
