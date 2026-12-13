import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {parse} from "@babel/parser";

/** Execute the actual lifecycle members and manager operation with isolated host boundaries. */
async function check$() {
    const runtime$ = readFileSync(new URL("../../../platform/ui/form/runtime-form.tsx", import.meta.url), "utf8");
    const manager$ = readFileSync(new URL("../../../platform/runtime/app-manager.tsx", import.meta.url), "utf8");
    const parse$ = source$ => parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
        .map(node$ => node$.type === "ExportNamedDeclaration" ? node$.declaration : node$);
    const formClass$ = parse$(runtime$).find(node$ => node$?.type === "ClassDeclaration" && node$.id.name === "RuntimeForm");
    const names$ = ["lifetime_$", "lifetime_signal_$", "pending_input_departures_$", "track_input_departure_$", "finish_input_validation_$",
        "on_dispose_$", "wait_for_initialization_$", "when_initialized_$", "reinitialize_$",
        "before_close_event_$", "before_close_$", "request_close_$", "request_close_tree_$", "close$"];
    const members$ = formClass$.body.body.filter(node$ => names$.includes(node$.key?.name));
    assert.equal(members$.length, names$.length, "Load actual RuntimeForm lifecycle members.");
    const collect$ = parse$(runtime$).find(node$ => node$?.type === "FunctionDeclaration" && node$.id.name === "collectClosingForms$");
    const operation$ = parse$(manager$).find(node$ => node$?.type === "FunctionDeclaration" && node$.id.name === "reinitializeForm$");
    assert.ok(operation$, "Load the actual manager reset implementation.");
    const scalar$ = readFileSync(new URL("../../../platform/ui/common/scalar-input-interaction.ts", import.meta.url), "utf8");
    const wait$ = parse$(scalar$).find(node$ => node$?.id?.name === "awaitUiInteraction$");
    const factory$ = new Function(`return ${stripTypeScriptTypes(`(function(dependencies$) {
        const {gAllOpenForms, doQueryBox$, RuntimeAttrTable, ui_enum_question_dialog_mode, ui_enum_dialog_return_code,
            ui_enum_form_window_open_lock_mode, ui_enum_form_view_mode, invalidateUI, flushSync, openForm, isNonBlockingForm} = dependencies$;
        ${scalar$.slice(wait$.start, wait$.end)}
        ${runtime$.slice(collect$.start, collect$.end)}
        class Subject$ {${members$.map(node$ => runtime$.slice(node$.start, node$.end)).join("\n")}}
        ${manager$.slice(operation$.start, operation$.end)}
        return {Subject$, reset$: reinitializeForm$};})`)};`)();
    let checks$ = 0;
    const frame$ = () => {
        const forms$ = new Set(), events$ = [];
        let next$ = 0, answer$ = "cancel", nextFailure$, pendingInit$;
        const deps$ = {
            RuntimeAttrTable: class { constructor(rows) { this.rows = rows } },
            gAllOpenForms: forms$, doQueryBox$: async (text, buttons, timeout, selected, title, onTimeout, options) => {
                events$.push("prompt")
                if (buttons.rows) {
                    assert.match(text, /Item folder/)
                    assert.deepEqual(buttons.rows.map(row => [row.presentation$, row.value$]), [["Keep editing", "cancel"], ["Discard changes", "no"]])
                    assert.equal(selected, "cancel")
                    assert.equal(options.close_operation_$.owner$, options.owner$)
                }
                return answer$
            },
            ui_enum_question_dialog_mode: {yes_no_cancel$: 1, ok$: 2}, ui_enum_dialog_return_code: {yes$: "yes", no$: "no", cancel$: "cancel"},
            ui_enum_form_window_open_lock_mode: {lock_owner$: 1}, ui_enum_form_view_mode: {floating$: 1},
            invalidateUI() {}, flushSync: action$ => { events$.push("flush"); action$(); },
            isNonBlockingForm: form$ => form$.parameters$.window_opening_mode$ !== 1,
            openForm(manager$, metadata$, params$, history$, fresh$) {
                assert.equal(history$, false); assert.equal(fresh$, true);
                events$.push("initialize");
                const form$ = create$(manager$, params$);
                if (nextFailure$) { form$.lifetime_$.initialization_failed$ = true; form$.lifetime_$.error$ = nextFailure$; }
                if (pendingInit$) form$.wait_for_initialization_$(pendingInit$);
                return form$;
            },
        };
        const {Subject$, reset$} = factory$(deps$);
        const create$ = (owner$, parameters$ = {}) => {
            const form$ = new Subject$();
            form$.id$ = ++next$; form$.parameters$ = parameters$; form$.form_class_$ = function Metadata$() {};
            form$.owner_form_$ = form$.parent_form_$ = owner$;
            form$.layout_states_$ = {active$: parameters$.window_opening_mode$ !== 1, visible$: true, element$: {}, manager$: owner$}; form$.fill_check_state_$ = {}; form$.row_state_$ = {};
            form$.Form$ = {}; form$.items$ = {}; form$.map_resources_$ = {}; form$.modified$ = false;
            form$.resolveClose_$ = () => {}; form$.notify_modified_tree_$ = () => {}; form$.forms_removed$ = () => {};
            form$.doRender_$ = () => {}; form$.accept_$ = async () => { events$.push("save"); return form$.close$(undefined, {skip_before_close$: true}); };
            forms$.add(form$); return form$;
        };
        const manager$ = create$();
        return {manager$, create$: params$ => create$(manager$, params$), createChild$: (parent$, params$ = {}) => create$(parent$, params$),
            reset$: (form$, params$ = {}, options$ = {}, current$ = () => true) => reset$(manager$, form$, params$, options$, current$), forms$, events$,
            answer$: value$ => answer$ = value$, failure$: value$ => nextFailure$ = value$, init$: value$ => pendingInit$ = value$};
    };
    {
        const world$ = frame$(), parent$ = world$.create$(), child$ = world$.createChild$(parent$);
        child$.modified$ = true;
        assert.equal(await parent$.request_close_tree_$(), false);
        assert.ok(world$.forms$.has(parent$) && world$.forms$.has(child$), "Cancel preserves the tab and edited child");
        world$.answer$("no");
        assert.equal(await parent$.request_close_tree_$(), true);
        assert.ok(!world$.forms$.has(parent$) && !world$.forms$.has(child$), "Discard closes the child before its tab");
        checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(), unrelated$ = world$.create$(); unrelated$.modified$ = true;
        const child$ = world$.createChild$(old$); old$.modified$ = child$.modified$ = true;
        old$.on_dispose_$(() => world$.events$.push("dispose-parent")); child$.on_dispose_$(() => world$.events$.push("dispose-child"));
        const next$ = await world$.reset$(old$, {mode$: 7}, {ask_save$: false});
        assert.ok(next$ && next$ !== old$); assert.equal(next$.parameters$.mode$, 7);
        assert.ok(old$.lifetime_signal_$.aborted && child$.lifetime_signal_$.aborted);
        assert.ok(world$.forms$.has(unrelated$) && unrelated$.modified$);
        assert.ok(!world$.events$.includes("prompt") && !world$.events$.includes("save"));
        assert.ok(world$.events$.indexOf("dispose-child") < world$.events$.indexOf("initialize"));
        assert.equal(await world$.reset$(old$, {}, {ask_save$: false}), undefined);
        let disposed$ = 0; old$.on_dispose_$(() => disposed$++); assert.equal(disposed$, 1); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); old$.modified$ = true;
        assert.equal(await world$.reset$(old$), undefined);
        assert.ok(world$.forms$.has(old$) && !old$.lifetime_signal_$.aborted);
        assert.deepEqual(world$.events$, ["prompt"]);
        world$.answer$("no"); const next$ = await world$.reset$(old$); assert.ok(next$);
        assert.ok(!world$.events$.includes("save")); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(), child$ = world$.createChild$(old$); child$.modified$ = true;
        assert.equal(await world$.reset$(old$), undefined);
        assert.ok(world$.forms$.has(old$) && world$.forms$.has(child$)); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); old$.Form$.on_before_close$ = event$ => event$.cancel$ = true;
        assert.equal(await world$.reset$(old$, {}, {ask_save$: false}), undefined);
        assert.ok(world$.forms$.has(old$)); assert.deepEqual(world$.events$, []); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); old$.fill_check_state_$.accept_request$ = Promise.resolve();
        assert.equal(await world$.reset$(old$, {}, {ask_save$: false}), undefined); assert.ok(world$.forms$.has(old$));
        delete old$.fill_check_state_$.accept_request$; world$.manager$.long_operation_active$ = true;
        assert.equal(await world$.reset$(old$, {}, {ask_save$: false}), undefined); assert.deepEqual(world$.events$, []); checks$++;
    }
    {
        const world$ = frame$(), main$ = {}, old$ = world$.create$({main$}); old$.modified$ = true;
        await assert.rejects(world$.reset$(old$, {main$}, {ask_save$: false}), /fresh explicitly selected draft/);
        assert.ok(world$.forms$.has(old$)); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); world$.failure$(new Error("init failure"));
        await assert.rejects(world$.reset$(old$, {}, {ask_save$: false}), /init failure/); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); let finish$;
        world$.init$(new Promise(resolve$ => finish$ = resolve$)); let completed$ = false;
        const reset$ = world$.reset$(old$, {}, {ask_save$: false}).then(value$ => { completed$ = true; return value$; });
        await Promise.resolve(); assert.equal(completed$, false); finish$(); assert.ok(await reset$); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); world$.init$(new Promise(() => {}));
        const reset$ = world$.reset$(old$, {}, {ask_save$: false}); await Promise.resolve();
        const fresh$ = [...world$.forms$].find(form$ => form$ !== world$.manager$); fresh$.close$(undefined, {skip_before_close$: true});
        assert.equal(await reset$, undefined); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); let finish$; const result$ = new Promise(resolve$ => finish$ = resolve$);
        old$.layout_states_$.reinitialize_$ = () => result$;
        const first$ = old$.reinitialize_$({mode$: 1}), second$ = old$.reinitialize_$({mode$: 2});
        assert.equal(first$, second$); finish$(world$.create$()); assert.ok(await first$); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); let complete$, nextCalls$ = 0;
        const request$ = new Promise(resolve$ => complete$ = resolve$).then(() => { if (!old$.lifetime_signal_$.aborted) nextCalls$++; });
        assert.ok(await world$.reset$(old$, {}, {ask_save$: false})); complete$(); await request$; assert.equal(nextCalls$, 0); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$(); let current$ = true;
        old$.layout_states_$.active_item$ = {try_deactivate_$: async () => { current$ = false; return true; }};
        assert.equal(await world$.reset$(old$, {}, {}, () => current$), undefined);
        assert.ok(!world$.events$.includes("initialize"), "Superseding history must not initialize a stale replacement"); checks$++;
    }
    {
        const world$ = frame$(), old$ = world$.create$({window_opening_mode$: 1});
        const fresh$ = await world$.reset$(old$, {}, {ask_save$: false});
        assert.ok(fresh$ && !fresh$.layout_states_$.active$ && fresh$.layout_states_$.visible$,
            "Mounted blocking forms retain owner activation and still return a successful new handle"); checks$++;
    }
    for (const modified of [false, true]) {
        const world = frame$(), owner = world.create$(), options = {confirm_choice_draft$: true}
        owner.modified$ = modified
        let suspended = false, allowed = true, veto = false
        const editor = {
            try_deactivate_$: () => false,
            choice_draft_$: () => ({caption$: "Item folder", current_$: () => allowed,
                suspend_$() { assert.equal(suspended, false); suspended = true },
                resume_$() { suspended = false }})
        }
        owner.layout_states_$.active_item$ = editor
        owner.track_input_departure_$(editor, true)
        const other = {try_deactivate_$: () => false}
        owner.track_input_departure_$(other, true)
        assert.equal(await owner.request_close_$(undefined, options), false)
        assert.deepEqual(world.events$, [], "a different editor can veto")
        owner.track_input_departure_$(other, false)
        assert.equal(await owner.request_close_$(), false, "ordinary navigation stays strict")
        owner.Form$.on_before_close$ = event => { event.cancel$ = veto }
        veto = true
        assert.equal(await owner.request_close_$(undefined, options), false)
        assert.deepEqual(world.events$, [])
        veto = false
        for (const answer of ["cancel", undefined, "yes"]) {
            world.answer$(answer)
            const request = owner.request_close_$(undefined, options)
            assert.equal(owner.request_close_$(undefined, options), request)
            assert.equal(await request, false)
            assert.equal(suspended, false)
            assert.ok(world.forms$.has(owner))
            assert.equal(owner.modified$, modified)
        }
        assert.deepEqual(world.events$, ["prompt", "prompt", "prompt"])
        world.answer$("no")
        owner.parameters$.before_discard_$ = () => false
        assert.equal(await owner.request_close_$(undefined, options), false)
        assert.equal(suspended, false)
        owner.parameters$.before_discard_$ = () => true
        const stale = owner.request_close_$(undefined, options)
        allowed = false
        assert.equal(await stale, false)
        allowed = true
        assert.equal(await (modified ? owner.request_close_$(undefined, options) : owner.request_close_tree_$()), true)
        assert.ok(!world.forms$.has(owner))
        assert.ok(!world.events$.includes("save"))
        checks$++
    }
    console.log(`PASS ${checks$} actual-source form reset/lifetime and reference discard scenarios`);
}

await check$();
