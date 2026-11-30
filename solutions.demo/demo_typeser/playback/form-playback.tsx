import {paintShowPlayback$, ShowPointerTargetUnavailable$, type ShowPlaybackActor$, type ShowPlaybackTarget$} from "./playback";
import type {UiCommandBarInteraction$, UiScalarInputInteraction$, UiTreeInteraction$, UiFieldAuxiliaryInteraction$, UiReferenceInputInteraction$} from "src/platform/ui/contracts/ui-interaction";
import {sys_ui_f_tree, sys_ui_f_group_command_bar, type sys_ui_f_group_page, type sys_ui_f_item, type sys_ui_f_button} from "src/platform/ui/model/ui-items";

import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import type {RuntimeItem, RuntimeForm} from "src/platform/ui/form/runtime-form";
import type {Md_root, md_form} from "src/platform/metadata/metadata";
import styles$ from "./tour-header.module.css";

import type {UiPagesInteraction$} from "src/platform/ui/contracts/ui-tabs-interaction";
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction";

import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {UiQueryInteraction$} from "src/platform/ui/contracts/ui-query-interaction";
import type {ui_enum_dialog_return_code} from "src/platform/ui/model/ui-enums";

import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import type {ShowPlaybackCallback$} from "./tour-runtime";

export type ShowPlaybackParameters$ = Sys_ui_form_parameters & {playback_callback$?: ShowPlaybackCallback$; manual_replay$?: boolean};

import type {MdModelClassSpec, SpecStaticValues} from "src/platform/types/types";
import {registerType} from "src/platform/metadata/metadata";
import {ShowPlaybackCover$} from "./playback-cover";

export class show_ui_playback_status extends Decoration {
    declare cover_props_$: Parameters<typeof ShowPlaybackCover$>[0]
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: 2085, description$: "Form playback status"} as const satisfies SpecStaticValues<typeof show_ui_playback_status>),
    } as const satisfies MdModelClassSpec<typeof show_ui_playback_status>)
    render$() {
        return <div style={{display: "flex", alignItems: "center", minWidth: 0, minHeight: 40}}>
            <span style={{flex: 1, minWidth: 0}}>{super.render$()}</span>
            <ShowPlaybackCover$ {...this.cover_props_$}/>
        </div>;
    }
}

export async function revealShowTarget$(element$: HTMLElement, signal$: AbortSignal) {
    const scrollers$: HTMLElement[] = [];
    let top$ = 0, bottom$ = window.innerHeight, left$ = 0, right$ = window.innerWidth;
    for (let parent$ = element$.parentElement; parent$; parent$ = parent$.parentElement) {
        const style$ = getComputedStyle(parent$), overflow$ = style$.overflowY, horizontal$ = style$.overflowX;
        if (overflow$ === "visible" && horizontal$ === "visible" || !parent$.getClientRects().length) continue;
        const rect$ = parent$.getBoundingClientRect();
        if (!rect$.height || !rect$.width) continue;
        const scrolls$ = overflow$ !== "clip" && parent$.scrollHeight > parent$.clientHeight + 1;
        const scrollsX$ = horizontal$ !== "clip" && parent$.scrollWidth > parent$.clientWidth + 1;
        // Parent clipping is its real rectangle. An invented inset makes the
        // already visible toolbar at a scroller's top trigger outer-page scrolling.
        if(overflow$!=="visible"){top$ = Math.max(top$, rect$.top); bottom$ = Math.min(bottom$, rect$.bottom);}
        if(horizontal$!=="visible"){left$ = Math.max(left$, rect$.left); right$ = Math.min(right$, rect$.right);}
        if (scrolls$ || scrollsX$) scrollers$.push(parent$);
    }
    const rect$ = element$.getBoundingClientRect();
    if (rect$.top >= top$ && rect$.bottom <= bottom$ && rect$.left >= left$ && rect$.right <= right$) return;
    element$.scrollIntoView({block: "nearest", inline: "nearest", behavior: "smooth"});
    let previous$ = scrollers$.map(parent$ => [parent$.scrollTop,parent$.scrollLeft]);
    let stable$ = 0;
    const started$ = performance.now();
    while (stable$ < 4 && performance.now() - started$ < 1500) {
        await paintShowPlayback$(signal$);
        const current$ = scrollers$.map(parent$ => [parent$.scrollTop,parent$.scrollLeft]);
        stable$ = current$.every((value$, index$) => value$[0] === previous$[index$][0] && value$[1] === previous$[index$][1]) ? stable$ + 1 : 0;
        previous$ = current$;
    }
    if (signal$.aborted) throw signal$.reason;
}

export async function pressShowButton$(actor$: ShowPlaybackActor$, bar$: UiCommandBarInteraction$ | undefined, button$: sys_ui_f_button) {
    const deadline$ = performance.now() + 3000;
    for (;;) {
        try {
            if (!bar$) {
                const target$ = () => button$.interaction_$?.get_targets_$().find(value$ => value$.accessible$);
                const element$ = button$.interaction_$?.get_targets_$()[0]?.element$;
                if (!element$) throw new Error("Registered command interactions are unavailable");
                await revealShowTarget$(element$,actor$.signal$);await actor$.paint$();await actor$.press_$(target$);return;
            }
            const strip$ = bar$.get_button_$(button$);
            if (strip$) await revealShowTarget$(strip$.element$, actor$.signal$);
            await actor$.paint$();
            if (!bar$.get_button_$(button$)?.accessible$) {
                const menu$ = bar$.get_all_actions_$();
                if (menu$) await revealShowTarget$(menu$.element$, actor$.signal$);
                await actor$.paint$();
                await actor$.press_$(() => bar$.get_all_actions_$(), () => bar$.open_all_actions_$(actor$.signal$));
                const entry$ = await bar$.reveal_button_$(button$, actor$.signal$);
                if (!entry$) throw new Error("The requested command could not be revealed");
                await actor$.press_$(() => entry$);
            } else await actor$.press_$(() => {
                const strip$ = bar$.get_button_$(button$);
                // The ordinary button preserves completion when its own successful OK
                // closes the form. The containing bar is then already disposed.
                return strip$?.accessible$ ? button$.interaction_$?.get_targets_$().find(target$ => target$.element$ === strip$.element$) ?? strip$ : strip$;
            });
            bar$.close_all_actions_$();
            return;
        } catch (error$) {
            // Layout may move a command into overflow while the pointer travels.
            // This error occurs before dispatch; reacquire through the same owner.
            if (!(error$ instanceof ShowPointerTargetUnavailable$) || actor$.signal$.aborted || performance.now() >= deadline$) throw new Error(`Command ${button$.name$}: ${String(error$)}`, {cause: error$});
            await actor$.paint$();
        }
    }
}

export async function editShowScalar$(actor$: ShowPlaybackActor$, input$: UiScalarInputInteraction$ | undefined | (()=>UiScalarInputInteraction$|undefined), text$: string) {
    const liveInput$=()=>typeof input$==='function'?input$():input$;
    const target$ = liveInput$()?.get_target_$();
    if (!target$) throw new Error("This editor has no registered scalar target");
    await revealShowTarget$(target$.element$, actor$.signal$);
    await actor$.paint$();
    try {await pressShowRegistered$(actor$,() => { const live$ = liveInput$()?.get_target_$(); return live$ && {...live$, activate_$: () => live$.edit_$(text$, actor$.signal$)}; });}
    catch(error$){if(actor$.signal$.aborted)throw error$;throw new Error(`Scalar draft target: ${String(error$)}`,{cause:error$});}
    await actor$.wait$(800);
    if (!await actor$.perform_$(async () => liveInput$()?.get_target_$()?.commit_$(actor$.signal$))) throw new Error("The scalar edit was not accepted");
    actor$.checked$();
}

export async function typeShowSearch$(actor$: ShowPlaybackActor$, input$: UiScalarInputInteraction$ | undefined | (() => UiScalarInputInteraction$ | undefined), text$: string, done_$?: () => Promise<boolean>) {
    const live$ = () => typeof input$ === 'function' ? input$() : input$;
    await pressShowRegistered$(actor$, () => {const target$ = live$()?.get_target_$(); return target$ && {...target$, activate_$: () => target$.edit_$('', actor$.signal$)};});
    let typed$ = '';
    for (const word$ of text$.match(/\s*\S+/gu) ?? []) {
        actor$.checked$(); typed$ += word$;
        if (!await actor$.perform_$(async () => live$()?.get_target_$()?.edit_$(typed$, actor$.signal$))) throw new Error('The search word was not accepted.');
        const finished$ = done_$ && await done_$();
        await actor$.wait$(1000);
        if (finished$) break;
    }
    if (!await actor$.perform_$(async () => live$()?.get_target_$()?.commit_$(actor$.signal$))) throw new Error('The search draft was not accepted.');
    actor$.checked$();
}

export async function pressShowRegistered$(actor$: ShowPlaybackActor$, target$:()=>ShowPlaybackTarget$|undefined) {
    const deadline$=performance.now()+3000;
    let current$:ShowPlaybackTarget$|undefined;
    do {
        actor$.checked$();await actor$.paint$();current$=target$();
        if(current$?.accessible$)break;
        if(current$?.element$?.isConnected){await revealShowTarget$(current$.element$,actor$.signal$);await actor$.paint$();current$=target$();}
        if(current$?.accessible$)break;
    } while(performance.now()<deadline$);
    if(!current$?.accessible$)throw new Error("The current search or menu control is unavailable.");
    await actor$.press_$(target$);
}

export async function selectShowRow$<Row$>(actor$: ShowPlaybackActor$, tree$: UiTreeInteraction$<Row$> | undefined, index$: number) {
    if (!tree$) throw new Error("Registered row interactions are unavailable");
    await actor$.paint$();
    const target$ = await tree$.reveal_index_$(index$, actor$.signal$);
    if (!target$) throw new Error(`No rendered row at current order index ${index$}`);
    await revealShowTarget$(target$.element$,actor$.signal$);
    await actor$.paint$();
    try {await actor$.press_$(() => tree$.get_row_$(target$.row$));}
    catch(error$){if(actor$.signal$.aborted)throw error$;throw new Error(`Row index ${index$}: ${String(error$)}`,{cause:error$});}
    return target$.row$;
}

export async function selectShowMemoryRow$<Row$>(actor$: ShowPlaybackActor$, tree$: UiTreeInteraction$<Row$> | undefined, row$: Row$) {
    if (!tree$) throw new Error("Registered row interactions are unavailable");
    await actor$.paint$();
    const target$=await tree$.reveal_row_$(row$, actor$.signal$);
    if (!target$) throw new Error("The requested memory row could not be revealed");
    await revealShowTarget$(target$.element$,actor$.signal$);
    await actor$.paint$();
    await actor$.press_$(() => tree$.get_row_$(row$));
}

async function visitShowDecoration$(actor$: ShowPlaybackActor$, item$: Decoration, dwell$: () => Promise<void>) {
    const cover$ = (item$ as Decoration & RuntimeItem<Decoration>).coverRef$;
    if (!cover$?.current?.isConnected) throw new ShowPointerTargetUnavailable$("The registered reading target is unavailable");
    await revealShowTarget$(cover$.current,actor$.signal$);
    const element$ = cover$.current;
    if (!element$) throw new ShowPointerTargetUnavailable$("The registered reading target is unavailable");
    const previous$ = element$.getAttribute("data-playback-focus");
    element$.setAttribute("data-playback-focus", "");
    try {
        await actor$.paint$();
        await actor$.move_$(() => {const rect$ = cover$.current?.getBoundingClientRect();return rect$ && {x$:rect$.left+rect$.width/2,y$:rect$.top+rect$.height/2};});
        await dwell$();
    } finally {
        if (previous$ === null) element$.removeAttribute("data-playback-focus");
        else element$.setAttribute("data-playback-focus", previous$);
    }
}

export async function readShowDecoration$(actor$: ShowPlaybackActor$, item$: Decoration, milliseconds$: number) {
    await visitShowDecoration$(actor$, item$, () => actor$.read_$(milliseconds$));
}

export async function pointShowDecoration$(actor$: ShowPlaybackActor$, item$: Decoration, milliseconds$: number) {
    await visitShowDecoration$(actor$, item$, () => actor$.wait$(milliseconds$));
}

export async function clearShowInput$(actor$: ShowPlaybackActor$, input$: UiFieldAuxiliaryInteraction$ | undefined) {
    const target$ = input$?.get_clear_$();
    if (!target$) throw new Error("The registered Clear button is unavailable");
    await revealShowTarget$(target$.element$,actor$.signal$);
    await actor$.paint$();await actor$.press_$(() => input$?.get_clear_$());
}

export async function readShowFigureNode$(actor$: ShowPlaybackActor$, node$: () => HTMLElement | undefined, milliseconds$ = 3500) {
    const element$ = node$();
    if (!element$?.isConnected) throw new Error("The registered figure node is unavailable");
    await revealShowTarget$(element$,actor$.signal$);
    const previous$ = element$.getAttribute("data-playback-focus");
    try {
        element$.setAttribute("data-playback-focus", "");
        await actor$.paint$();
        await actor$.move_$(()=>{const rect$=node$()?.getBoundingClientRect();return rect$&&{x$:rect$.left+rect$.width/2,y$:rect$.top+rect$.height/2};});
        await actor$.read_$(milliseconds$);
    } finally {
        if (previous$ === null) element$.removeAttribute("data-playback-focus");
        else element$.setAttribute("data-playback-focus", previous$);
    }
}

export async function chooseShowValueType$(actor$: ShowPlaybackActor$, input$: UiFieldAuxiliaryInteraction$ | undefined, type$: Md_root, milliseconds$ = 1800) {
    const target$ = input$?.get_choose_type_$();
    if (!target$) throw new Error("The registered Choose type button is unavailable");
    await revealShowTarget$(target$.element$,actor$.signal$);
    await actor$.paint$();await actor$.press_$(() => input$?.get_choose_type_$());
    const option$ = () => input$?.get_type_options_$().find(value$ => value$.type$ === type$);
    const deadline$ = performance.now()+10000;
    while (!option$()?.accessible$) {if(performance.now()>deadline$)throw new Error("The requested value type did not appear");await actor$.paint$();}
    await actor$.read_$(milliseconds$);await actor$.press_$(option$);
}

export async function chooseShowReference$(actor$: ShowPlaybackActor$, input$: UiReferenceInputInteraction$ | undefined, guid$: string, search$: string = '', milliseconds$ = 1800) {
    const element$ = input$?.get_target_$()?.element$;
    if (!element$) throw new Error("The registered reference editor is unavailable");
    await revealShowTarget$(element$,actor$.signal$);
    await actor$.press_$(() => {const target$=input$?.get_target_$();return target$ && {...target$,activate_$:()=>target$.open_$(actor$.signal$)};});
    if (search$) await typeShowReferenceSearch$(actor$, input$, search$);
    const option$ = () => input$?.get_target_$()?.get_options_$().find(value$=>value$.value$.ref_guid_$===guid$);
    const deadline$ = performance.now()+10000;
    while (!option$()?.accessible$) {if(performance.now()>deadline$)throw new Error("The requested reference did not appear");await actor$.paint$();}
    await actor$.read_$(milliseconds$);await actor$.press_$(option$);
}

export async function typeShowReferenceSearch$(actor$: ShowPlaybackActor$, input$: UiReferenceInputInteraction$ | undefined, text$: string) {
    let typed$ = '';
    for (const word$ of text$.match(/\s*\S+/gu) ?? []) {
        actor$.checked$(); typed$ += word$;
        if (!await actor$.perform_$(async () => input$?.get_target_$()?.search_$(typed$, actor$.signal$))) throw new Error('The reference search word was not accepted.');
        await actor$.wait$(700);
    }
}

export async function selectShowPage$(actor$: ShowPlaybackActor$, pages$: UiPagesInteraction$ | undefined, page$: sys_ui_f_group_page) {
    if (!pages$) throw new Error("Registered page interactions are unavailable");
    const deadline$ = performance.now() + 3000;
    for (;;) {
        try {
            const tab$ = pages$.get_tab_$(page$);
            if (tab$) await revealShowTarget$(tab$.element$, actor$.signal$);
            await actor$.paint$();
            if (!pages$.get_tab_$(page$)?.accessible$) {
                const menu$ = pages$.get_all_tabs_$();
                if (menu$) await revealShowTarget$(menu$.element$, actor$.signal$);
                await actor$.paint$();
                await actor$.press_$(() => pages$.get_all_tabs_$(), () => pages$.open_all_tabs_$(actor$.signal$));
                const entry$ = await pages$.reveal_entry_$(page$, actor$.signal$);
                if (!entry$) throw new Error("The requested page could not be revealed");
                await actor$.press_$(() => entry$);
            } else await actor$.press_$(() => pages$.get_tab_$(page$));
            pages$.close_all_tabs_$();
            break;
        } catch (error$) {
            if (!(error$ instanceof ShowPointerTargetUnavailable$) || actor$.signal$.aborted || performance.now() >= deadline$) throw error$;
            await actor$.paint$();
        }
    }
    await resetShowListSettings$(actor$,(page$ as sys_ui_f_group_page & RuntimeItem<any>).form$,page$);
}

export async function settleShowView$(actor$:ShowPlaybackActor$,view$:{load_promise_$?:Promise<void>;load_error_$?:unknown;search_loading_$:boolean}) {
    const deadline$=performance.now()+15000;
    do {
        await actor$.paint$();actor$.checked$();
        if(view$.load_promise_$)await actor$.perform_$(async()=>{await awaitUiInteraction$(view$.load_promise_$!,actor$.signal$)});
        actor$.checked$();if(view$.load_error_$)throw view$.load_error_$;
        if(!view$.load_promise_$&&!view$.search_loading_$)return;
    } while(performance.now()<deadline$);
    throw new Error("The list search response did not finish.");
}

export async function resetShowListSettings$(actor$:ShowPlaybackActor$,form$:RuntimeForm<any>,scope$?:sys_ui_f_group_page) {
    await actor$.paint$();
    const items$=Object.values(form$.items$) as sys_ui_f_item[];
    const bars$=items$.filter((item$):item$ is sys_ui_f_group_command_bar=>item$.metadata_$===sys_ui_f_group_command_bar||item$.metadata_$?.prototype instanceof sys_ui_f_group_command_bar);
    for(const item$ of items$){
        if(item$.metadata_$!==sys_ui_f_tree&&!(item$.metadata_$?.prototype instanceof sys_ui_f_tree))continue;
        if(scope$){let parent$=item$.parent$;while(parent$&&parent$!==scope$){if(parent$===form$.Form$){parent$=undefined;break;}parent$=(parent$ as sys_ui_f_item).parent$;}if(!parent$)continue;}
        if(!(item$ as sys_ui_f_item & RuntimeItem<any>).elementRef$.current?.getClientRects().length)continue;
        const tree$=item$ as sys_ui_f_tree,command$=tree$.get_list_settings_auto_commands_$?.().reset_settings$;
        if(!command$?.action$)continue;
        const bar$=bars$.map(bar$=>bar$.interaction_$).find(bar$=>bar$?.get_buttons_$().some(button$=>button$.resolve_activation_$()?.command$===command$));
        if(!bar$)throw new Error('The list Reset settings command is unavailable.');
        const target$=()=>bar$.get_command_$(command$,tree$);
        const current$=target$();if(current$?.accessible$)await revealShowTarget$(current$.element$,actor$.signal$);
        if(!target$()?.accessible$){
            const menu$=bar$.get_all_actions_$();if(menu$)await revealShowTarget$(menu$.element$,actor$.signal$);
            await actor$.press_$(()=>bar$.get_all_actions_$(),()=>bar$.open_all_actions_$(actor$.signal$));
            const entry$=await bar$.reveal_command_$(command$,actor$.signal$,tree$);
            if(!entry$)throw new Error('The list Reset settings command could not be revealed.');
            await actor$.press_$(()=>entry$);
        }else await actor$.press_$(target$);
        bar$.close_all_actions_$();await actor$.paint$();actor$.checked$();
    }
}

export async function pressShowQueryCommand$(actor$: ShowPlaybackActor$, bar$: UiCommandBarInteraction$ | undefined, button$: sys_ui_f_button,
    query$: () => UiQueryInteraction$ | undefined, answer$: ui_enum_dialog_return_code, milliseconds$ = 3500) {
    await actor$.with_child_$(() => query$()?.form$, async () => {
        let settled$ = false;
        const command$ = pressShowButton$(actor$, bar$, button$);
        void command$.then(() => { settled$ = true; }, () => { settled$ = true; });
        try {
            while (!query$()?.get_target_$(answer$)?.accessible$) {
                if (settled$) { await command$; throw new Error("The expected owned query did not open"); }
                await actor$.paint$();
            }
            await actor$.read_$(milliseconds$);
            await actor$.press_$(() => query$()?.get_target_$(answer$));
            await command$;
        } catch (error$) {
            void command$.catch(() => {});
            throw error$;
        }
    });
}

export function showOwnedChild$<T extends typeof md_form>(owner$: RuntimeForm<any>, type$: T): FForm<T> | undefined {
    const child$ = owner$.visible_child_$;
    return child$?.owner_form_$ === owner$ && child$.form_class_$ === type$ && !child$.lifetime_signal_$.aborted ? child$ as FForm<T> : undefined;
}

export async function pressShowChildCommand$<T extends typeof md_form>(actor$: ShowPlaybackActor$, bar$: UiCommandBarInteraction$ | undefined,
    button$: sys_ui_f_button, child$: () => FForm<T> | undefined, act$: (child$: FForm<T>) => Promise<void>) {
    await actor$.with_child_$(child$, async () => {
        let settled$ = false;
        const command$ = pressShowButton$(actor$, bar$, button$);
        void command$.then(() => { settled$ = true; }, () => { settled$ = true; });
        try {
            while (!child$()) {
                if (settled$) {await command$; throw new Error("The expected owned child did not open");}
                await actor$.paint$();
            }
            await act$(child$()!);
            await command$;
        } catch (error$) {void command$.catch(() => {}); throw error$;}
    });
}

export async function pressShowChildChoice$<T extends typeof md_form>(actor$: ShowPlaybackActor$, input$: UiFieldAuxiliaryInteraction$ | undefined,
    child$: () => FForm<T> | undefined, act$: (child$: FForm<T>) => Promise<void>) {
    await actor$.with_child_$(child$, async () => {
        const target$ = input$?.get_choose_$();
        if (!target$) throw new Error("The registered Choose button is unavailable");
        await revealShowTarget$(target$.element$, actor$.signal$);
        await actor$.paint$();
        await actor$.press_$(() => input$?.get_choose_$());
        const deadline$ = performance.now() + 10000;
        while (!child$()) {
            if (performance.now() > deadline$) throw new Error("The expected choice child did not open");
            await actor$.paint$();
        }
        await act$(child$()!);
    });
}

export function installShowAutostart$<T extends typeof md_form>(form$: FForm<T>, controller$: {has_started_$(): boolean; start_$(): Promise<void>}, options$: {countdown_$?(seconds$: number): void; cancelled_$?(): void} = {}) {
    if ((form$.parameters$ as ShowPlaybackParameters$).manual_replay$) return;
    const input$ = new AbortController();
    let cancelled$ = false;
    let timer$: ReturnType<typeof setTimeout> | undefined;
    let release$: (() => void) | undefined;
    const cancel$ = () => {
        cancelled$ = true; clearTimeout(timer$); input$.abort(); release$?.();
        if (!form$.lifetime_signal_$.aborted) options$.cancelled_$?.();
    };
    // Before playback starts, any input owns the form, including accessibility
    // and semantic browser actions. Playback removes these listeners first.
    const manual$ = () => cancel$();
    for (const type$ of ['pointerdown', 'keydown', 'input', 'wheel']) window.addEventListener(type$, manual$, {capture: true, passive: true, signal: input$.signal});
    const removeDispose$ = form$.on_dispose_$(cancel$);
    void form$.when_initialized_$().then(async () => {
        if (cancelled$ || form$.lifetime_signal_$.aborted) return;
        await new Promise<void>(resolve$ => {
            release$ = resolve$;
            const started$ = performance.now();
            const tick$ = () => {
                const remaining$ = Math.max(0, 5000 - (performance.now() - started$));
                options$.countdown_$?.(Math.ceil(remaining$ / 1000));
                if (remaining$ === 0) resolve$();
                else timer$ = setTimeout(tick$, Math.min(1000, remaining$));
            };
            tick$();
        });
        if (cancelled$ || form$.lifetime_signal_$.aborted || controller$.has_started_$()) return;
        input$.abort();
        await controller$.start_$();
    }).catch(error$ => { if (!form$.lifetime_signal_$.aborted) form$.show_operation_messages_$([{text$: String(error$), level$: 'error'}]); })
        .finally(() => { clearTimeout(timer$); input$.abort(); removeDispose$(); });
}
