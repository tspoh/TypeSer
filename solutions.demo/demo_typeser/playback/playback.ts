import type {UiPagesTarget$} from "src/platform/ui/contracts/ui-tabs-interaction";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";

export type ShowPlaybackTarget$ = Pick<UiPagesTarget$, "rect$" | "accessible$" | "activate_$"> & {readonly element$?: HTMLElement};
export type ShowPlaybackActor$ = {
    readonly signal$: AbortSignal;
    checked$(): void;
    wait$(milliseconds$: number): Promise<void>;
    read_$(milliseconds$: number): Promise<void>;
    paint$(): Promise<void>;
    park_$(): Promise<void>;
    hide_pointer_$(): void;
    perform_$<T>(operation$: () => Promise<T>): Promise<T>;
    move_$(target$: () => {x$: number; y$: number} | undefined): Promise<void>;
    press_$(target$: () => ShowPlaybackTarget$ | undefined, activate$?: (target$: ShowPlaybackTarget$) => Promise<boolean>): Promise<void>;
    native_disclosure_$(details$: HTMLDetailsElement, summary$: HTMLElement): Promise<boolean>;
    own_draft_$(current$: () => boolean): void;
    with_child_$<Result$>(select$: () => RuntimeForm<any> | undefined, operation$: () => Promise<Result$>): Promise<Result$>;
};

/** Each wait and driver belongs to one form lifetime and one playback run. */
export function waitShowPlayback$(milliseconds$: number, signal$: AbortSignal): Promise<void> {
    return new Promise((resolve$, reject$) => {
        if (signal$.aborted) { reject$(signal$.reason); return; }
        const aborted$ = () => { clearTimeout(timer$); signal$.removeEventListener("abort", aborted$); reject$(signal$.reason); };
        const timer$ = setTimeout(() => { signal$.removeEventListener("abort", aborted$); resolve$(); }, milliseconds$);
        signal$.addEventListener("abort", aborted$, {once: true});
    });
}

export async function driveShowPlayback$(nextStep$: () => Promise<boolean>, valid$: () => boolean, complete$: () => void | Promise<void>) {
    while (valid$()) {
        const more$ = await nextStep$();
        if (!valid$()) return false;
        if (!more$) { await complete$(); return true; }
    }
    return false;
}

export function paintShowPlayback$(signal$: AbortSignal): Promise<void> {
    return new Promise((resolve$, reject$) => {
        if (signal$.aborted) { reject$(signal$.reason); return; }
        let frame$ = 0;
        const aborted$ = () => { cancelAnimationFrame(frame$); signal$.removeEventListener("abort", aborted$); reject$(signal$.reason); };
        signal$.addEventListener("abort", aborted$, {once: true});
        frame$ = requestAnimationFrame(() => {
            frame$ = requestAnimationFrame(() => { signal$.removeEventListener("abort", aborted$); resolve$(); });
        });
    });
}

export type ShowPointer$ = {x$: number; y$: number; pressed$: boolean};

/** The renderer registers content refs; ancestry identifies their actual containing viewport. */
export function scrollShowReading$(article$: HTMLElement, target$: () => HTMLElement, tail$: HTMLElement, signal$: AbortSignal, tallTop$ = false, cursorClearance$ = 0): Promise<void> {
    return new Promise((resolve$, reject$) => {
        if (signal$.aborted) { reject$(signal$.reason); return; }
        let viewport$: HTMLElement | null = null;
        let fallback$: HTMLElement | null = null;
        for (let parent$ = article$.parentElement; parent$; parent$ = parent$.parentElement) {
            if (!/^(auto|scroll)$/.test(getComputedStyle(parent$).overflowY)) continue;
            fallback$ ??= parent$;
            if (parent$.scrollHeight > parent$.clientHeight + 1) { viewport$ = parent$; break; }
        }
        viewport$ ??= fallback$;
        if (!viewport$) { reject$(new Error("Playback reading viewport is unavailable")); return; }
        const scroll$ = viewport$;
        let frame$ = 0;
        const start$ = scroll$.scrollTop;
        const started$ = performance.now();
        const finish$ = () => signal$.removeEventListener("abort", aborted$);
        const aborted$ = () => { cancelAnimationFrame(frame$); finish$(); reject$(signal$.reason); };
        const tick$ = () => {
            if (signal$.aborted) { aborted$(); return; }
            const evidence$ = target$();
            if (!article$.isConnected || !evidence$?.isConnected || !tail$.isConnected) { finish$(); reject$(new Error("Playback reading target was disposed")); return; }
            const bounds$ = scroll$.getBoundingClientRect();
            let top$ = Math.max(0, bounds$.top + scroll$.clientTop);
            let bottom$ = Math.min(window.innerHeight - cursorClearance$, bounds$.top + scroll$.clientTop + scroll$.clientHeight);
            for (let parent$ = scroll$.parentElement; parent$; parent$ = parent$.parentElement) {
                if (/^(auto|scroll|hidden|clip)$/.test(getComputedStyle(parent$).overflowY)) {
                    const rect$ = parent$.getBoundingClientRect();
                    top$ = Math.max(top$, rect$.top + parent$.clientTop);
                    bottom$ = Math.min(bottom$, rect$.top + parent$.clientTop + parent$.clientHeight);
                }
            }
            if (bottom$ <= top$) { finish$(); reject$(new Error("Playback reading area is hidden")); return; }
            // Bounded form-local space lets the final evidence region be revealed without changing other forms.
            tail$.style.height = `${Math.ceil(bottom$ - top$)}px`;
            const rect$ = evidence$.getBoundingClientRect();
            const contentTop$ = scroll$.scrollTop + rect$.top;
            const contentBottom$ = scroll$.scrollTop + rect$.bottom;
            // Preserve an already visible target. Otherwise choose the smallest necessary movement.
            // Content taller than the reading area starts at its upper edge and remains normally scrollable.
            const destination$ = Math.max(0, rect$.height <= bottom$ - top$
                ? Math.min(contentTop$ - top$, Math.max(start$, contentBottom$ - bottom$))
                : tallTop$ ? contentTop$ - top$
                : start$ > contentTop$ - bottom$ && start$ < contentBottom$ - top$ ? start$ : contentTop$ - top$);
            const elapsed$ = Math.min(1, (performance.now() - started$) / 600);
            scroll$.scrollTop = start$ + (destination$ - start$) * elapsed$ * (2 - elapsed$);
            if (elapsed$ < 1) { frame$ = requestAnimationFrame(tick$); return; }
            const visible$ = evidence$.getBoundingClientRect();
            if (visible$.bottom <= top$ || visible$.top >= bottom$) { finish$(); reject$(new Error("Playback evidence could not be revealed in the reading area")); return; }
            finish$(); resolve$();
        };
        signal$.addEventListener("abort", aborted$, {once: true});
        frame$ = requestAnimationFrame(tick$);
    });
}

/** A live target changed layout while the pointer was travelling; re-resolve its normal route. */
export class ShowPointerTargetUnavailable$ extends Error {}

export function moveShowPointer$(from$: ShowPointer$, target$: () => {x$: number; y$: number} | undefined,
    render$: (point$: ShowPointer$) => void, signal$: AbortSignal): Promise<void> {
    return new Promise((resolve$, reject$) => {
        if (signal$.aborted) { reject$(signal$.reason); return; }
        let frame$ = 0;
        const started$ = performance.now();
        const finish$ = () => signal$.removeEventListener("abort", aborted$);
        const aborted$ = () => { cancelAnimationFrame(frame$); finish$(); reject$(signal$.reason); };
        const tick$ = () => {
            if (signal$.aborted) { aborted$(); return; }
            const destination$ = target$();
            if (!destination$) { finish$(); reject$(new ShowPointerTargetUnavailable$("The registered pointer target is unavailable")); return; }
            const elapsed$ = Math.min(1, (performance.now() - started$) / 440);
            const fraction$ = elapsed$ * (2 - elapsed$);
            render$({x$: from$.x$ + (destination$.x$ - from$.x$) * fraction$, y$: from$.y$ + (destination$.y$ - from$.y$) * fraction$, pressed$: false});
            if (elapsed$ >= 1) { finish$(); resolve$(); }
            else frame$ = requestAnimationFrame(tick$);
        };
        signal$.addEventListener("abort", aborted$, {once: true});
        frame$ = requestAnimationFrame(tick$);
    });
}
