import type {MapProvider$} from "src/platform/ui/map/map-provider";
import styles from "./link-map.module.css";

/** Place workshop sites in a local equirectangular grid; no external map tiles are requested. */
export function gridProvider$(): MapProvider$<string> {
    return {mount_$(container$, source$) {
        const grid$ = document.createElement("div");
        grid$.className = styles.grid;
        grid$.ariaLabel = "Regional coordinate grid";
        container$.append(grid$);
        return {replacePoints_$(points$, selected$) {
            const markers$ = points$.map(point$ => {
                const marker$ = document.createElement("button");
                marker$.type = "button";
                marker$.className = styles.marker;
                marker$.textContent = point$.title$;
                marker$.setAttribute("aria-pressed", String(point$.key$ === selected$));
                marker$.style.left = (10 + 80 * ((point$.longitude$ + 1) / 15)) + "%";
                marker$.style.top = (10 + 80 * ((54 - point$.latitude$) / 7)) + "%";
                marker$.onclick = () => source$.select_$(point$.key$);
                return marker$;
            });
            grid$.replaceChildren(...markers$);
        }, dispose_$() {grid$.remove();}};
    }};
}
