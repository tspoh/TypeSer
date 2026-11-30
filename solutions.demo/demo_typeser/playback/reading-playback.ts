import type {ShowPlaybackActor$} from "./playback";
import {scrollShowReading$} from "./playback";

export type ShowReadingRefs$ = {start$: HTMLElement; article$: HTMLElement; details$: HTMLDetailsElement; summary$: HTMLElement; visual$?: HTMLElement; tail$: HTMLElement; sections$?: readonly HTMLElement[]};
export type ShowReadingFrame$ = {reading_$(): ShowReadingRefs$; wait_ready_$(signal$: AbortSignal): Promise<void>};

export function waitShowImages$(images$: Iterable<HTMLImageElement>, signal$: AbortSignal): Promise<void> {
    return Promise.all([...images$].map(image$ => new Promise<void>((resolve$, reject$) => {
        if (signal$.aborted) { reject$(signal$.reason); return; }
        if (image$.complete) { image$.naturalWidth ? resolve$() : reject$(new Error("Evidence image did not load")); return; }
        const cleanup$ = () => { image$.removeEventListener("load", loaded$); image$.removeEventListener("error", failed$); signal$.removeEventListener("abort", aborted$); };
        const loaded$ = () => { cleanup$(); resolve$(); };
        const failed$ = () => { cleanup$(); reject$(new Error("Evidence image did not load")); };
        const aborted$ = () => { cleanup$(); reject$(signal$.reason); };
        image$.addEventListener("load", loaded$, {once: true}); image$.addEventListener("error", failed$, {once: true}); signal$.addEventListener("abort", aborted$, {once: true});
    }))).then(() => {});
}

/** A content step composes the same actor; it creates neither a driver nor a second input boundary. */
export async function readShowEvidenceStep$(actor$: ShowPlaybackActor$, frame$: ShowReadingFrame$,
    timing$: {intro$: number; expanded$: number; visual$: number; expanded_sections$?: readonly number[]}, phase$: (message$: string) => void) {
    const reading$ = frame$.reading_$();
    const signal$ = actor$.signal$;
    actor$.checked$(); phase$("Read introduction");
    await scrollShowReading$(reading$.article$, () => reading$.start$, reading$.tail$, signal$);
    await actor$.read_$(timing$.intro$);
    phase$("Open explanation");
    await scrollShowReading$(reading$.article$, () => reading$.summary$, reading$.tail$, signal$, false, 42);
    actor$.checked$();
    if (!reading$.details$.open) {
        const target$ = {
            get rect$() { return reading$.summary$.getBoundingClientRect(); },
            get accessible$() { const rect$ = this.rect$; return reading$.summary$.isConnected && rect$.width > 0 && rect$.top >= 0 && rect$.bottom <= window.innerHeight; },
            activate_$: () => actor$.native_disclosure_$(reading$.details$, reading$.summary$),
        };
        await actor$.press_$(() => target$);
    }
    await frame$.wait_ready_$(signal$);
    await actor$.paint$();
    await scrollShowReading$(reading$.article$, () => reading$.details$, reading$.tail$, signal$);
    await actor$.park_$();
    if (reading$.sections$?.length) {
        for (const [index$, section$] of reading$.sections$.entries()) {
            actor$.checked$();
            phase$(`Read inventory group ${index$ + 1}/${reading$.sections$.length}`);
            await scrollShowReading$(reading$.article$, () => section$, reading$.tail$, signal$);
            await actor$.park_$();
            await actor$.read_$(timing$.expanded_sections$?.[index$] ?? timing$.expanded$);
        }
    } else {
        phase$("Read expanded explanation"); await actor$.read_$(timing$.expanded$);
    }
    if (reading$.visual$) {
        phase$("View main evidence");
        await scrollShowReading$(reading$.article$, () => reading$.visual$!, reading$.tail$, signal$, true);
        await actor$.read_$(timing$.visual$);
    }
    actor$.checked$();
}
