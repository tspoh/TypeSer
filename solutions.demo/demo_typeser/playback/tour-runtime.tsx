import type {ShowPlaybackActor$} from "./playback";
import type {MdModelClassSpec, SpecStaticValues, SpecValues} from "src/platform/types/types";
import {registerType, sys_enum} from "src/platform/metadata/metadata";

export class show_tour_track extends sys_enum {
    /** Retired ID 1 remains readable; route boundaries map it to solutions$. Never reuse it. */
    declare static readonly quick$: show_tour_track
    declare static readonly product$: show_tour_track
    declare static readonly engineering$: show_tour_track
    declare static readonly modernization$: show_tour_track
    declare static readonly free$: show_tour_track
    declare static readonly solutions$: show_tour_track
    declare static readonly ai_integration$: show_tour_track
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: 2080, description$: "Tour track"} as const satisfies SpecStaticValues<typeof show_tour_track>),
        values$: () => ({quick$: {id$: 1, description$: "Quick tour"}, product$: {id$: 2, description$: "Design & Usability"}, engineering$: {id$: 3, description$: "Engineering tour"}, modernization$: {id$: 4, description$: "Modernization story"}, free$: {id$: 5, description$: "Explore freely"}, solutions$: {id$: 6, description$: "Problems & Solutions"}, ai_integration$: {id$: 7, description$: "AI Integration"}} as const satisfies SpecValues<typeof show_tour_track>),
    } as const satisfies MdModelClassSpec<typeof show_tour_track>)
}

export class show_tour_play_state extends sys_enum {
    declare static readonly paused$: show_tour_play_state
    declare static readonly playing$: show_tour_play_state
    declare static readonly stopped$: show_tour_play_state
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: 2081, description$: "Tour playback"} as const satisfies SpecStaticValues<typeof show_tour_play_state>),
        values$: () => ({paused$: {id$: 1, description$: "Paused"}, playing$: {id$: 2, description$: "Playing"}, stopped$: {id$: 3, description$: "Stopped"}} as const satisfies SpecValues<typeof show_tour_play_state>),
    } as const satisfies MdModelClassSpec<typeof show_tour_play_state>)
}

export class show_playback_signal extends sys_enum {
    declare static readonly started$: show_playback_signal
    declare static readonly next$: show_playback_signal
    declare static readonly reading$: show_playback_signal
    declare static readonly resumed$: show_playback_signal
    declare static readonly stopped$: show_playback_signal
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: 2084, description$: "Form playback control"} as const satisfies SpecStaticValues<typeof show_playback_signal>),
        values$: () => ({started$: {id$: 1, description$: "Form owns playback"}, next$: {id$: 2, description$: "Continue tour"}, reading$: {id$: 3, description$: "Reading pause"}, resumed$: {id$: 4, description$: "Technical action"}, stopped$: {id$: 5, description$: "Playback stopped"}} as const satisfies SpecValues<typeof show_playback_signal>),
    } as const satisfies MdModelClassSpec<typeof show_playback_signal>)
}

export type ShowPlaybackCallback$ = (signal$: show_playback_signal, detail$?: {reason$?: string; actor$?: ShowPlaybackActor$}) => void | Promise<void>;
export type ShowDeparture$ = <T>(operation$: () => Promise<T>) => Promise<T | undefined>;
export type ShowPlaybackParticipant$ = {playback_controller_$: {reset_$(callback$?: ShowPlaybackCallback$, allowed$?: () => boolean, manualReplay$?: boolean): Promise<ShowPlaybackParticipant$ | undefined>; play_$(): Promise<void>; start_$(): Promise<void>; stop_$(reason$: string): void; when_stopped_$(): Promise<void>; pause_at_boundary_$(reason$: string): Promise<boolean>; prepare_departure_$(): ShowDeparture$; running_$(): boolean; has_started_$(): boolean; next_action_$(): void; next_slide_$(): boolean}};
