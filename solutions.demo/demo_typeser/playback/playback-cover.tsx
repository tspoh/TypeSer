import {useEffect, useState} from "react";
import {createPortal} from "react-dom";
import type {ShowPointer$} from "./playback";
import styles$ from "./tour-header.module.css";

/** Demo-owned input intent boundary. Domain state and form discovery stay in runtime paths. */
export function ShowPlaybackCover$(props$: {
    subscribe$(changed$: (active$: boolean) => void): () => void;
    active$(): boolean;
    owned_event_$?(event$: Event): boolean;
    allowed_event_$?(event$: Event): boolean;
    stop$(reason$: string): void;
    stop_context_$?(): string;
    next_action_$(): void;
    begin_space_$?(): void;
    space_tail_$?(event$: Event): boolean;
    mounted$(): void;
    capture_focus_$?(element$: HTMLElement): (() => void) | undefined;
    subscribe_pointer_$(changed$: (point$: ShowPointer$ | undefined) => void): () => void;
    preserve_cursor_$?: boolean;
}) {
    const {subscribe$, active$: isActive$, stop$, next_action_$, begin_space_$, space_tail_$, mounted$, subscribe_pointer_$, owned_event_$, allowed_event_$, capture_focus_$} = props$;
    const [active$, setActive$] = useState(false);
    const [pointer$, setPointer$] = useState<ShowPointer$>();
    useEffect(() => subscribe_pointer_$(setPointer$), [subscribe_pointer_$]);
    useEffect(() => {
        let followup$ = false;
        let allowedFollowup$ = false;
        let allowedKeyboard$ = false;
        let spaceHeld$ = false;
        let wheelUntil$ = 0;
        const focus$ = document.activeElement;
        const restoreFocus$ = focus$ instanceof HTMLElement ? capture_focus_$?.(focus$) : undefined;
        const consume$ = (event$: Event) => { if (event$.cancelable) event$.preventDefault(); event$.stopImmediatePropagation(); };
        const interrupt$ = (event$: Event) => {
            if (owned_event_$?.(event$) || allowed_event_$?.(event$) || !isActive$()) return false;
            const target$ = event$.target instanceof Element ? event$.target : undefined;
            const diagnostic$ = JSON.stringify({
                type: event$.type, isTrusted: event$.isTrusted, timeStamp: event$.timeStamp,
                target: target$ ? {tag: target$.tagName, id: target$.id, role: target$.getAttribute("role"), className: target$.getAttribute("class")} : String(event$.target),
                pointer: event$ instanceof MouseEvent ? {x: event$.clientX, y: event$.clientY, button: event$.button, detail: event$.detail} : undefined,
                wheel: event$ instanceof WheelEvent ? {x: event$.deltaX, y: event$.deltaY, mode: event$.deltaMode} : undefined,
                keyboard: event$ instanceof KeyboardEvent ? {code: event$.code, repeat: event$.repeat} : undefined,
                followup: followup$, allowedFollowup: allowedFollowup$, allowedKeyboard: allowedKeyboard$, spaceHeld: spaceHeld$,
                context: props$.stop_context_$?.(),
            });
            console.warn("Demo playback interrupted", diagnostic$);
            consume$(event$);
            stop$("Stopped by user input");
            return true;
        };
        const pointer$ = (event$: Event) => {
            allowedKeyboard$ = false;
            allowedFollowup$ = !!allowed_event_$?.(event$);
            if (allowedFollowup$) { followup$ = false; return; }
            // A fresh activation ends the previous gesture's suppressed click/contextmenu tail.
            followup$ = false;
            if (interrupt$(event$)) followup$ = true;
        };
        const tail$ = (event$: Event) => {
            if (space_tail_$?.(event$)) { if (event$.type === "keyup") spaceHeld$ = false; consume$(event$); return; }
            if (event$.type === "keyup" && (event$ as KeyboardEvent).code === "Space" && spaceHeld$) { spaceHeld$ = false; consume$(event$); return; }
            if (allowedFollowup$) {
                if (event$.type === "keyup" || !allowedKeyboard$ && (event$.type === "click" || event$.type === "contextmenu")) allowedFollowup$ = false;
                return;
            }
            if (allowed_event_$?.(event$)) return;
            if (followup$) consume$(event$); else interrupt$(event$);
        };
        const key$ = (event$: Event) => {
            const keyboard$ = event$ as KeyboardEvent;
            if (space_tail_$?.(event$)) { consume$(event$); return; }
            if (keyboard$.code === "Space" && spaceHeld$) { consume$(event$); return; }
            allowedKeyboard$ = true;
            allowedFollowup$ = !!allowed_event_$?.(event$);
            let permittedEditor$ = false;
            if (allowedFollowup$ && event$.target instanceof HTMLElement) {
                for (let element$: HTMLElement | null = event$.target; element$; element$ = element$.parentElement) {
                    if (element$.isContentEditable || element$.tagName === "INPUT" || element$.tagName === "TEXTAREA" || element$.getAttribute("role") === "dialog" || element$.getAttribute("aria-modal") === "true") { permittedEditor$ = true; break; }
                }
            }
            if (isActive$() && keyboard$.code === "Space" && !keyboard$.altKey && !keyboard$.ctrlKey && !keyboard$.metaKey && !keyboard$.shiftKey && !keyboard$.isComposing && !permittedEditor$) {
                consume$(event$); spaceHeld$ = true; begin_space_$?.(); allowedFollowup$ = false; followup$ = false;
                if (!keyboard$.repeat) next_action_$();
                return;
            }
            if (allowedFollowup$) { followup$ = false; return; }
            if (followup$ && (event$ as KeyboardEvent).repeat) { consume$(event$); return; }
            followup$ = false;
            if (interrupt$(event$)) followup$ = true;
        };
        const wheel$ = (event$: Event) => {
            if (allowed_event_$?.(event$)) return;
            if (interrupt$(event$) || Date.now() < wheelUntil$) { consume$(event$); wheelUntil$ = Date.now() + 180; }
        };
        const hidden$ = () => { if (document.hidden) stop$("Stopped while the page is hidden"); };
        const blur$ = () => stop$("Stopped when the window lost focus");
        const events$: readonly [string, (event$: Event) => void][] = [
            ["pointerdown", pointer$], ["pointerup", tail$], ["click", tail$], ["contextmenu", tail$],
            ["keydown", key$], ["keyup", tail$], ["wheel", wheel$], ["touchmove", tail$],
        ];
        for (const [name$, listener$] of events$) window.addEventListener(name$, listener$, {capture: true, passive: false});
        document.addEventListener("visibilitychange", hidden$);
        window.addEventListener("blur", blur$);
        const unsubscribe$ = subscribe$(value$ => {
            setActive$(value$);
            if (!value$) restoreFocus$?.();
        });
        mounted$();
        return () => {
            unsubscribe$();
            for (const [name$, listener$] of events$) window.removeEventListener(name$, listener$, {capture: true});
            document.removeEventListener("visibilitychange", hidden$);
            window.removeEventListener("blur", blur$);
        };
    }, [subscribe$, isActive$, stop$, next_action_$, begin_space_$, space_tail_$, mounted$, owned_event_$, allowed_event_$, capture_focus_$, props$.stop_context_$]);
    return active$ ? createPortal(<div role="status" className={props$.preserve_cursor_$ ? undefined : styles$.playbackActive} aria-live="polite" style={{position: "fixed", inset: 0, zIndex: 2147483646, pointerEvents: "none", touchAction: "none"}}>
        <div className={styles$.playbackNotice}>
            Playing automatically. Space to continue; click, scroll or press another key to stop. Header controls remain available.
        </div>
        {pointer$ && <div aria-hidden="true" style={{position: "fixed", left: pointer$.x$, top: pointer$.y$, pointerEvents: "none", zIndex: 2147483647, filter: "drop-shadow(0 2px 3px #0007)"}}>
            <svg width="30" height="38" viewBox="0 0 30 38"><path d="M2 2 L2 29 L9 23 L15 35 L21 32 L15 20 L26 20 Z" fill={pointer$.pressed$ ? "#f5a623" : "#fff"} stroke="#152536" strokeWidth="2"/>
                {pointer$.pressed$ && <circle cx="3" cy="3" r="10" fill="none" stroke="#f5a623" strokeWidth="3"/>}</svg>
        </div>}
    </div>, document.body) : null;
}
