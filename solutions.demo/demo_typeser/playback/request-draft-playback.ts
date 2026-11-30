import type {UiScalarInputInteraction$, UiReferenceInputInteraction$} from "src/platform/ui/contracts/ui-interaction";
import type {ShowPlaybackCover$} from "./playback-cover";
import {moveShowPointer$, paintShowPlayback$, type ShowPointer$} from "./playback";
import {revealShowTarget$} from "./form-playback";

export type RequestDraftPlaybackOptions$ = {
    lifetime$: AbortSignal;
    editable_new_$(): boolean;
    title_input_$(): UiScalarInputInteraction$ | undefined;
    status_input_$(): UiReferenceInputInteraction$ | undefined;
    title_$(): string;
    status_guid_$(): string;
    example_title$: string;
    example_status_guid$: string;
    example_status_text$: string;
    report_$(message$: string, busy$: boolean, active$: boolean): void;
    allowed_event_$(event$: Event): boolean;
};

/** One form-owned run. Domain edits go exclusively through the registered editors. */
export function createRequestDraftPlayback$(options$: RequestDraftPlaybackOptions$) {
    const activeListeners$ = new Set<(active$: boolean) => void>();
    const pointerListeners$ = new Set<(point$: ShowPointer$ | undefined) => void>();
    let run$: AbortController | undefined;
    let pending$: Promise<boolean> | undefined;
    let active$ = false;
    let mounted$ = false;
    let performing$ = 0;
    let pointer$: ShowPointer$ | undefined;
    let advance$: (() => void) | undefined;
    let message$ = "Fill an example in a new unsaved request, then review it before Save.";
    const report$ = (text$: string) => {
        message$ = text$;
        if (!options$.lifetime$.aborted) options$.report_$(text$, !!pending$, active$);
    };
    const setActive$ = (value$: boolean) => {
        active$ = value$;
        for (const listener$ of activeListeners$) listener$(value$);
    };
    const setPointer$ = (value$: ShowPointer$ | undefined) => {
        pointer$ = value$;
        for (const listener$ of pointerListeners$) listener$(value$);
    };
    const stop_$ = (reason$ = "Stopped by user") => {
        if (!run$ || run$.signal.aborted) return;
        run$.abort(new DOMException(reason$, "AbortError"));
        setActive$(false);
        setPointer$(undefined);
        report$(`${reason$}. Any edits remain in the unsaved draft.`);
    };
    options$.lifetime$.addEventListener("abort", () => stop_$("Form closed"), {once: true});

    const read$ = (signal$: AbortSignal) => new Promise<void>((resolve$, reject$) => {
        signal$.throwIfAborted();
        const cleanup$ = () => {clearTimeout(timer$); signal$.removeEventListener("abort", aborted$); advance$ = undefined;};
        const done$ = () => {cleanup$(); resolve$();};
        const aborted$ = () => {cleanup$(); reject$(signal$.reason);};
        const timer$ = setTimeout(done$, 1200);
        advance$ = done$;
        signal$.addEventListener("abort", aborted$, {once: true});
    });

    const execute$ = async (signal$: AbortSignal) => {
        const check$ = () => {signal$.throwIfAborted(); options$.lifetime$.throwIfAborted();};
        const ready$ = async <T extends {readonly accessible$: boolean; readonly element$: HTMLElement}>(select$: () => T | undefined, name$: string) => {
            const deadline$ = performance.now() + 10000;
            for (;;) {
                check$();
                const target$ = select$();
                if (target$) {
                    await revealShowTarget$(target$.element$, signal$);
                    check$();
                    const current$ = select$();
                    if (current$?.accessible$) return current$;
                }
                if (performance.now() >= deadline$) throw new Error(`Registered ${name$} is unavailable.`);
                await paintShowPlayback$(signal$);
            }
        };
        const perform$ = async (operation$: () => Promise<boolean>, name$: string) => {
            check$(); performing$++;
            try {
                const accepted$ = await operation$();
                check$();
                if (!accepted$) throw new Error(`${name$} was not accepted.`);
            } finally {performing$--;}
        };
        const point$ = async (select$: () => {readonly accessible$: boolean; readonly rect$: DOMRect} | undefined) => {
            check$();
            await moveShowPointer$(pointer$ ?? {x$: 16, y$: 16, pressed$: false}, () => {
                const target$ = select$();
                return target$?.accessible$ ? {x$: target$.rect$.left + target$.rect$.width / 2, y$: target$.rect$.top + target$.rect$.height / 2} : undefined;
            }, setPointer$, signal$);
            check$();
            if (pointer$) setPointer$({...pointer$, pressed$: true});
        };
        const mountDeadline$ = performance.now() + 10000;
        while (!mounted$) {
            check$();
            if (performance.now() >= mountDeadline$) throw new Error("Playback controls have not mounted.");
            await paintShowPlayback$(signal$);
        }
        await paintShowPlayback$(signal$);
        check$();
        report$("1/2 — Replace the title through its ordinary editor.");
        const title$ = () => options$.title_input_$()?.get_target_$();
        await ready$(title$, "title editor");
        await point$(title$);
        await perform$(() => title$()!.edit_$(options$.example_title$, signal$), "Title input");
        if (pointer$) setPointer$({...pointer$, pressed$: false});
        await read$(signal$);
        await perform$(() => title$()!.commit_$(signal$), "Title commit");
        if (options$.title_$() !== options$.example_title$) throw new Error("The form did not retain the edited title.");

        report$("2/2 — Choose a status through the registered reference editor.");
        const status$ = () => options$.status_input_$()?.get_target_$();
        await ready$(status$, "status editor");
        await point$(status$);
        await perform$(() => status$()!.open_$(signal$), "Status editor");
        await perform$(() => status$()!.search_$(options$.example_status_text$, signal$), "Status search");
        const option$ = () => status$()?.get_options_$().find(value$ => value$.value$.ref_guid_$ === options$.example_status_guid$);
        await ready$(option$, "status option");
        if (pointer$) setPointer$({...pointer$, pressed$: false});
        await read$(signal$);
        await point$(option$);
        await perform$(() => option$()!.activate_$(signal$), "Status selection");
        if (options$.status_guid_$() !== options$.example_status_guid$) throw new Error("The form did not retain the selected status.");
    };

    const start_$ = (): Promise<boolean> => {
        if (pending$) return pending$;
        if (options$.lifetime$.aborted) return Promise.resolve(false);
        if (!options$.editable_new_$()) {
            report$("Open a new editable request to fill an example. Saved requests are not changed by this guide.");
            return Promise.resolve(false);
        }
        const current$ = new AbortController();
        run$ = current$;
        pending$ = Promise.resolve().then(() => execute$(current$.signal)).then(() => {
            if (current$.signal.aborted || options$.lifetime$.aborted) return false;
            report$("Example filled. Review the unsaved draft, then use the ordinary Save command.");
            return true;
        }, error$ => {
            if (!current$.signal.aborted && !options$.lifetime$.aborted) report$(`Playback failed: ${String(error$)} Any edits remain in the draft.`);
            return false;
        }).finally(() => {
            setActive$(false); setPointer$(undefined);
            pending$ = undefined; run$ = undefined; advance$ = undefined;
            report$(message$);
        });
        setActive$(true);
        report$("Preparing the example. Click Stop or interact with the page to stop.");
        return pending$;
    };
    const cover_props_$: Parameters<typeof ShowPlaybackCover$>[0] = {
        active$: () => active$,
        subscribe$: listener$ => {activeListeners$.add(listener$); listener$(active$); return () => {activeListeners$.delete(listener$);};},
        subscribe_pointer_$: listener$ => {pointerListeners$.add(listener$); listener$(pointer$); return () => {pointerListeners$.delete(listener$);};},
        owned_event_$: event$ => performing$ > 0 && !event$.isTrusted,
        allowed_event_$: options$.allowed_event_$,
        stop$: stop_$,
        next_action_$: () => advance$?.(),
        mounted$: () => {mounted$ = true;},
    };
    return {start_$, stop_$, cover_props_$};
}
