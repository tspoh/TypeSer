import {useEffect, useRef, type PointerEvent} from "react";
import type {MdModelClassSpec, SpecFields} from "src/platform/types/types";
import {attr_event, attr_scalar, registerType, sys_integer} from "src/platform/metadata/metadata";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import styles$ from "src/platform/styles/runtime-form.module.css";

/** Materialized shell control; width is ephemeral presentation state of its manager. */
export class NavigationResize extends Decoration {
    declare panel_$: () => HTMLElement | null | undefined
    declare panel_width_px_$: number
    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({panel_$: {role: attr_event, type: null, code$: 1}, panel_width_px_$: {role: attr_scalar, type: sys_integer, code$: 2}} as const satisfies SpecFields<typeof NavigationResize>),
    } as const satisfies MdModelClassSpec<typeof NavigationResize>)
    render$() { return <NavigationResizeHandle$ item$={this}/>; }
}

function NavigationResizeHandle$({item$}: {item$: NavigationResize}) {
    const handle$ = useRef<HTMLDivElement>(null);
    const gesture$ = useRef<{id$: number; startX$: number; width$: number; original$: number; panel$: HTMLElement} | undefined>(undefined);
    const apply$ = (width$: number, panel$ = item$.panel_$()) => {
        if (!panel$) return;
        const rem$ = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const compact$ = window.matchMedia("(max-width: 48rem)").matches;
        const maximum$ = compact$ ? window.innerWidth - 2 * rem$ : window.innerWidth * .45;
        const minimum$ = Math.min(14 * rem$, maximum$);
        item$.panel_width_px_$ = Math.round(Math.max(minimum$, Math.min(maximum$, width$)));
        panel$.style.setProperty("--app-manager-navigation-width", `${item$.panel_width_px_$}px`);
        handle$.current?.setAttribute("aria-valuenow", String(item$.panel_width_px_$));
        handle$.current?.setAttribute("aria-valuemin", String(Math.round(minimum$)));
        handle$.current?.setAttribute("aria-valuemax", String(Math.round(maximum$)));
    };
    const finish$ = (cancel$ = false) => {
        const current$ = gesture$.current;
        if (!current$) return;
        gesture$.current = undefined;
        if (cancel$) {
            item$.panel_width_px_$ = current$.original$;
            if (item$.panel_width_px_$) apply$(item$.panel_width_px_$, current$.panel$);
            else {
                current$.panel$.style.removeProperty("--app-manager-navigation-width");
                handle$.current?.setAttribute("aria-valuenow", String(Math.round(current$.panel$.getBoundingClientRect().width)));
            }
        }
        if (handle$.current?.hasPointerCapture(current$.id$)) handle$.current.releasePointerCapture(current$.id$);
    };
    useEffect(() => {
        if (item$.panel_width_px_$) apply$(item$.panel_width_px_$);
        else {
            const panel$ = item$.panel_$();
            if (panel$) handle$.current?.setAttribute("aria-valuenow", String(Math.round(panel$.getBoundingClientRect().width)));
            const rem$ = parseFloat(getComputedStyle(document.documentElement).fontSize);
            const maximum$ = window.matchMedia("(max-width: 48rem)").matches ? window.innerWidth - 2 * rem$ : window.innerWidth * .45;
            handle$.current?.setAttribute("aria-valuemin", String(Math.round(Math.min(14 * rem$, maximum$))));
            handle$.current?.setAttribute("aria-valuemax", String(Math.round(maximum$)));
        }
        const resize$ = () => { if (item$.panel_width_px_$) apply$(item$.panel_width_px_$); };
        const blur$ = () => finish$(true);
        window.addEventListener("resize", resize$);
        window.addEventListener("blur", blur$);
        return () => { finish$(true); window.removeEventListener("resize", resize$); window.removeEventListener("blur", blur$); };
    }, [item$]);
    const move$ = (event$: PointerEvent) => {
        const current$ = gesture$.current;
        if (!current$ || event$.pointerId !== current$.id$) return;
        event$.preventDefault(); event$.stopPropagation();
        apply$(current$.width$ + event$.clientX - current$.startX$, current$.panel$);
    };
    return <div ref={element$ => { handle$.current = element$; item$.set_cover_element_$?.(element$); }}
        className={styles$.navigationResize} role="separator" aria-label="Resize navigation panel"
        aria-orientation="vertical" tabIndex={0} title="Drag to resize navigation; use Left / Right, Escape to cancel"
        onPointerDown={event$ => {
            if (event$.button !== 0 || gesture$.current) return;
            const panel$ = item$.panel_$(); if (!panel$) return;
            event$.preventDefault(); event$.stopPropagation(); event$.currentTarget.focus({preventScroll: true});
            gesture$.current = {id$: event$.pointerId, startX$: event$.clientX, width$: panel$.getBoundingClientRect().width, original$: item$.panel_width_px_$, panel$};
            event$.currentTarget.setPointerCapture(event$.pointerId);
        }} onPointerMove={move$} onPointerUp={event$ => { if (gesture$.current?.id$ === event$.pointerId) { move$(event$); finish$(); } }}
        onPointerCancel={event$ => { if (gesture$.current?.id$ === event$.pointerId) finish$(true); }}
        onLostPointerCapture={event$ => { if (gesture$.current?.id$ === event$.pointerId) finish$(true); }}
        onKeyDown={event$ => {
            if (event$.key === "Escape") { event$.preventDefault(); event$.stopPropagation(); finish$(true); }
            else if (event$.key === "ArrowLeft" || event$.key === "ArrowRight") {
                event$.preventDefault(); event$.stopPropagation();
                const panel$ = item$.panel_$(); if (panel$) apply$(panel$.getBoundingClientRect().width + (event$.key === "ArrowRight" ? 20 : -20), panel$);
            }
        }}/>
}
