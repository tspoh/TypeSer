import type {MapHandle$, MapPoint$, MapProvider$, MapSource$} from "src/platform/ui/map/map-provider";

/** Narrow external SDK boundary; native Google names deliberately retain their spelling. */
export interface GoogleMapsApi$ {
    Map: new (element$: HTMLElement, options$: {center: {lat: number; lng: number}; zoom: number; streetViewControl: boolean; mapTypeControl: boolean; gestureHandling: string}) => GoogleMap$;
    Data: {Point: new (position$: {lat: number; lng: number}) => object};
    LatLngBounds: new () => {extend(position$: {lat: number; lng: number}): void};
    SymbolPath: {CIRCLE: number};
    event: {clearInstanceListeners(instance$: object): void};
}

interface GoogleFeature$ {
    getId(): string | number | undefined;
    setProperty(name$: string, value$: unknown): void;
}
interface GoogleMap$ {
    data: {
        add(feature$: {id: string; geometry: object}): GoogleFeature$;
        remove(feature$: GoogleFeature$): void;
        setStyle(style_$: (feature$: GoogleFeature$) => {title: string; icon: {path: number; scale: number; fillColor: string; fillOpacity: number; strokeColor: string; strokeWeight: number}; zIndex: number}): void;
        addListener(name$: "click", listener_$: (event$: {feature: GoogleFeature$}) => void): {remove(): void};
    };
    fitBounds(bounds$: object, padding$: number): void;
    setCenter(position$: {lat: number; lng: number}): void;
    setZoom(zoom$: number): void;
    unbindAll(): void;
}

/** Uses the ordinary Data layer: no Map ID, Places, Geocoding or deprecated Marker constructor.
 * SDK overlays keep only their render data; they never acquire or own application records.
 */
export class GoogleMapsProvider$ implements MapProvider$<string> {
    constructor(private readonly api$: GoogleMapsApi$) {}
    mount_$(container$: HTMLDivElement, source$: Pick<MapSource$<string>, "select_$" | "selected_$">): MapHandle$<string> {
        const api$ = this.api$;
        // Center is assigned from the first real public point before displaying the map.
        const map$ = new api$.Map(container$, {center: {lat: 39.9526, lng: -75.1652}, zoom: 11,
            streetViewControl: false, mapTypeControl: false, gestureHandling: "cooperative"});
        const features$ = new Map<string, GoogleFeature$>();
        let geometrySignature$: string | undefined;
        let disposed$ = false;
        let groups$ = new Map<string, readonly MapPoint$<string>[]>();
        const click$ = map$.data.addListener("click", event$ => {
            const group$ = groups$.get(String(event$.feature.getId()));
            if (!group$?.length) return;
            const index$ = group$.findIndex(point$ => point$.key$ === source$.selected_$());
            source$.select_$(group$[(index$ + 1) % group$.length].key$);
        });
        return {
            replacePoints_$(points$, selected$) {
                if (disposed$) return;
                const nextGroups$ = new Map<string, MapPoint$<string>[]>();
                for (const point$ of points$) {
                    const location$ = `${point$.latitude$}/${point$.longitude$}`;
                    const group$ = nextGroups$.get(location$) ?? [];
                    group$.push(point$);
                    nextGroups$.set(location$, group$);
                }
                groups$ = nextGroups$;
                for (const [location$, feature$] of features$) {
                    if (!groups$.has(location$)) { map$.data.remove(feature$); features$.delete(location$); }
                }
                for (const [location$, group$] of groups$) {
                    const first$ = group$[0];
                    if (!features$.has(location$)) features$.set(location$, map$.data.add({id: location$,
                        geometry: new api$.Data.Point({lat: first$.latitude$, lng: first$.longitude$})}));
                }
                map$.data.setStyle(feature$ => {
                    const group$ = groups$.get(String(feature$.getId())) ?? [];
                    const active$ = group$.some(point$ => point$.key$ === selected$);
                    return {title: group$.length > 1 ? `${group$.length} results here. Click to cycle.` : group$[0]?.title$ ?? "Public area",
                        icon: {path: api$.SymbolPath.CIRCLE, scale: active$ ? 11 : 8, fillColor: active$ ? "#a83d00" : "#1557a0", fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 2}, zIndex: active$ ? 2 : 1};
                });
                const signature$ = [...groups$.keys()].sort().join(";");
                if (signature$ !== geometrySignature$ && points$.length) {
                    if (groups$.size === 1) { map$.setCenter({lat: points$[0].latitude$, lng: points$[0].longitude$}); map$.setZoom(12); }
                    else {
                        const bounds$ = new api$.LatLngBounds();
                        for (const group$ of groups$.values()) bounds$.extend({lat: group$[0].latitude$, lng: group$[0].longitude$});
                        map$.fitBounds(bounds$, 40);
                    }
                }
                geometrySignature$ = signature$;
            },
            dispose_$() {
                if (disposed$) return;
                disposed$ = true;
                click$.remove();
                for (const feature$ of features$.values()) map$.data.remove(feature$);
                features$.clear(); groups$.clear();
                api$.event.clearInstanceListeners(map$.data);
                api$.event.clearInstanceListeners(map$);
                map$.unbindAll();
                container$.replaceChildren();
            },
        };
    }
}
