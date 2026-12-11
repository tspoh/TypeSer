import assert from "node:assert/strict";
import {readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync, lstatSync, realpathSync, unlinkSync, rmdirSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {parse} from "@babel/parser";
import {createElement} from "react";
import {spawnSync} from "node:child_process";
import {resolve, dirname, relative, isAbsolute} from "node:path";

async function main$() {
    const compile$ = (path$, dependencies$, includeClasses$ = false, declarationNames$) => {
        const source$ = readFileSync(path$, "utf8");
        const declarations$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
            .flatMap(node$ => node$.type === "ExportNamedDeclaration" ? [node$.declaration] : node$.type === "FunctionDeclaration" && node$.id?.name === "visitShowDecoration$" ? [node$] : [])
            .filter(node$ => node$?.type === "FunctionDeclaration" || includeClasses$ && node$?.type === "ClassDeclaration")
            .filter(node$ => !declarationNames$ || declarationNames$.includes(node$.id.name));
        return new Function(...Object.keys(dependencies$), stripTypeScriptTypes(declarations$.map(node$ => source$.slice(node$.start, node$.end)).join("\n")) + `\nreturn {${declarations$.filter(node$ => node$.id.name !== "visitShowDecoration$").map(node$ => node$.id.name).join(",")}};`)(...Object.values(dependencies$));
    };
    let time$ = 0;
    let nextId$ = 0;
    const pending$ = new Map();
    const settle$ = async () => { for (let count$ = 0; count$ < 30; count$++) await Promise.resolve(); };
    const host$ = {
        setTimeout: (action$, delay$) => { const id$ = ++nextId$; pending$.set(id$, {action$, at$: time$ + delay$}); return id$; },
        clearTimeout: id$ => pending$.delete(id$),
        requestAnimationFrame: action$ => { const id$ = ++nextId$; pending$.set(id$, {action$, at$: time$ + 16}); return id$; },
        cancelAnimationFrame: id$ => pending$.delete(id$), performance: {now: () => time$},
    };
    const advance$ = async delay$ => { time$ += delay$; for (const [id$, entry$] of [...pending$]) if (entry$.at$ <= time$) { pending$.delete(id$); entry$.action$(); } await settle$(); };
    const runtime$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/playback.ts", host$, true);
    const window$ = new EventTarget(); window$.innerWidth = 1000; window$.innerHeight = 800;
    window$.location = {href: "http://localhost/test"};
    class FixtureTree$ {} class FixtureCommandBar$ {}
    const {awaitUiInteraction$} = compile$('src/platform/ui/common/scalar-input-interaction.ts', {});
    const {pressShowButton$, revealShowTarget$, editShowScalar$, typeShowSearch$, pressShowRegistered$, selectShowRow$, selectShowMemoryRow$, readShowDecoration$, pointShowDecoration$, clearShowInput$, readShowFigureNode$, chooseShowValueType$, chooseShowReference$, typeShowReferenceSearch$, selectShowPage$, settleShowView$, resetShowListSettings$, pressShowQueryCommand$, showOwnedChild$, pressShowChildCommand$, pressShowChildChoice$} = compile$("solutions.demo/demo_typeser/shared-ui/playback/form-playback.tsx", {...host$, ...runtime$, awaitUiInteraction$, sys_ui_f_tree: FixtureTree$, sys_ui_f_group_command_bar: FixtureCommandBar$, window: window$, styles$: {playbackFocus: 'fixture-focus'}});
    // Header-only playback hints must not create an invisible bottom exclusion zone.
    // Revealing a fully visible low-screen target must leave the outer form still.
    await revealShowTarget$({parentElement: null,
        getBoundingClientRect: () => ({left: 0, right: window$.innerWidth, top: window$.innerHeight - 45, bottom: window$.innerHeight}),
        scrollIntoView: () => assert.fail('A visible target must not scroll the form')}, new AbortController().signal);
    // A mounted strip occurrence below a tall visual must be revealed before activation.
    // Overflow must activate the returned menu occurrence, never the hidden strip occurrence.
    const actionSignal$ = new AbortController().signal;
    const actionActor$ = {signal$: actionSignal$, paint$: async () => {}, press_$: async (resolve$, activate$) => {
        const target$ = resolve$(); assert.ok(target$?.accessible$);
        assert.equal(await (activate$ ? activate$(target$) : target$.activate_$(actionSignal$)), true);
    }};
    let stripVisible$ = false, stripPressed$ = 0, entryPressed$ = 0, closed$ = 0;
    const element$ = (rect$, scroll$ = () => {}) => {
        const attributes$ = new Map();
        return {parentElement: null, getBoundingClientRect: rect$, scrollIntoView: scroll$,
            getAttribute: key$ => attributes$.get(key$) ?? null,
            setAttribute: (key$, value$) => attributes$.set(key$, value$),
            removeAttribute: key$ => attributes$.delete(key$)};
    };
    const visibleRect$ = () => ({left: 100, right: 140, top: 100, bottom: 130, width: 40, height: 30});
    const strip$ = {element$: element$(() => stripVisible$ ? visibleRect$() :
        {left: 100, right: 140, top: 900, bottom: 930, width: 40, height: 30},
        options$ => { assert.equal(options$.block, "nearest"); assert.equal(options$.behavior, "smooth"); stripVisible$ = true; }),
        get accessible$() { return stripVisible$; }, activate_$: async () => { stripPressed$++; return true; }};
    const entry$ = {accessible$: true, activate_$: async () => { entryPressed$++; return true; }};
    const overflow$ = {accessible$: true, element$: element$(visibleRect$), activate_$: async () => true};
    const actionBar$ = {get_button_$: () => strip$, get_all_actions_$: () => overflow$, open_all_actions_$: async () => true,
        reveal_button_$: async () => entry$, close_all_actions_$: () => { closed$++; }};
    let revealed$ = false;
    const reveal$ = pressShowButton$(actionActor$, actionBar$, {}).then(() => { revealed$ = true; });
    await settle$(); assert.equal(stripVisible$, true); assert.equal(stripPressed$, 0, "Wait for smooth reveal before activation");
    for (let frame$ = 0; frame$ < 10 && !revealed$; frame$++) await advance$(16);
    assert.equal(revealed$, true, "Reveal must settle before the remaining scenarios"); await reveal$;
    assert.equal(stripPressed$, 1); assert.equal(entryPressed$, 0);
    actionBar$.get_button_$ = () => undefined;
    await pressShowButton$(actionActor$, actionBar$, {}); assert.equal(stripPressed$, 1); assert.equal(entryPressed$, 1); assert.equal(closed$, 2);
    // An ordinary successful OK destroys its bar after dispatch. Its own registered
    // occurrence retains completion; the bar wrapper would report disposal instead.
    let selfClosed$ = false, ownPressed$ = 0, wrapperPressed$ = 0;
    const closingElement$ = element$(visibleRect$);
    const closingWrapper$ = {accessible$: true, element$: closingElement$, activate_$: async () => { wrapperPressed$++; return false; }};
    const closingTarget$ = {accessible$: true, element$: closingElement$, activate_$: async () => { ownPressed$++; selfClosed$ = true; return true; }};
    const closingBar$ = {...actionBar$, get_button_$: () => closingWrapper$};
    await pressShowButton$(actionActor$, closingBar$, {interaction_$: {get_targets_$: () => [closingTarget$]}});
    assert.equal(selfClosed$, true); assert.equal(ownPressed$, 1); assert.equal(wrapperPressed$, 0);
    // A resize during travel may hide the strip. Reacquire overflow before
    // dispatch, but never retry a refused/already dispatched command.
    let travelling$ = 0, movedToOverflow$ = false, dispatched$ = 0;
    const movingBar$ = {...actionBar$, get_button_$: () => movedToOverflow$ ? undefined : strip$,
        reveal_button_$: async () => ({accessible$: true, activate_$: async () => {dispatched$++; return true;}})};
    const movingActor$ = {...actionActor$, press_$: async (resolve$, activate$) => {
        if (travelling$++ === 0) {movedToOverflow$ = true; throw new runtime$.ShowPointerTargetUnavailable$('resize before dispatch');}
        return actionActor$.press_$(resolve$, activate$);
    }};
    await pressShowButton$(movingActor$,movingBar$,{});
    assert.equal(dispatched$,1); assert.equal(travelling$,3);
    let refusedDispatches$ = 0;
    await assert.rejects(pressShowButton$({...actionActor$,press_$:async()=>{refusedDispatches$++;throw new Error('refused at dispatch');}},actionBar$,{}),/refused at dispatch/);
    assert.equal(refusedDispatches$,1);
    // These local actors model helper boundaries; they do not implement the real pointer/editor.
    const helperActor$ = (hooks$ = {}) => {
        const controller$ = new AbortController(), events$ = [];
        const checked$ = () => {if (controller$.signal.aborted) throw controller$.signal.reason;};
        const actor$ = {
            signal$: controller$.signal, checked$,
            paint$: async () => {checked$(); time$ += 100; events$.push(['paint']); await hooks$.paint$?.(); checked$();},
            wait$: async delay$ => {checked$(); events$.push(['wait', delay$]); time$ += delay$; await hooks$.wait$?.(); checked$();},
            perform_$: async operation$ => {checked$(); const result$ = await operation$(); checked$(); return result$;},
            press_$: async (resolve$, activate$) => {
                checked$(); await hooks$.beforePress$?.(); checked$();
                const target$ = resolve$();
                if (!target$?.accessible$) throw new runtime$.ShowPointerTargetUnavailable$('Registered target unavailable');
                events$.push(['press', target$.label$]);
                const accepted$ = await (activate$ ? activate$(target$) : target$.activate_$(controller$.signal));
                checked$();
                if (accepted$ !== true) throw new Error('Registered activation refused');
            },
        };
        return {actor$, controller$, events$};
    };
    const editorElement$ = () => Object.freeze({...element$(visibleRect$), isConnected: true});
    const editorTarget$ = (label$, edit_$, commit_$) => ({
        label$, element$: editorElement$(), accessible$: true, edit_$, commit_$,
    });
    // Both acquisition and dispatch must resolve the renderer's current occurrence.
    {
        let current$, paints$ = 0;
        const edits$ = [], commits$ = [];
        const stale$ = editorTarget$('stale', async () => assert.fail('Stale editor draft'), async () => assert.fail('Stale editor commit'));
        const intermediate$ = editorTarget$('intermediate', async () => assert.fail('Pre-dispatch editor draft'), async () => assert.fail('Pre-dispatch editor commit'));
        const committed$ = editorTarget$('commit', async () => assert.fail('Commit-only occurrence'), async signal$ => {commits$.push(signal$); return true;});
        const live$ = editorTarget$('live', async (text$, signal$) => {edits$.push([text$, signal$]); current$ = committed$; return true;}, async () => assert.fail('Old occurrence commit'));
        current$ = stale$;
        const fixture$ = helperActor$({paint$: () => {if (++paints$ === 1) current$ = intermediate$;}, beforePress$: () => {current$ = live$;}});
        await editShowScalar$(fixture$.actor$, () => ({get_target_$: () => current$}), 'new draft');
        assert.deepEqual(edits$, [['new draft', fixture$.actor$.signal$]]);
        assert.deepEqual(commits$, [fixture$.actor$.signal$]);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'press'), [['press', 'live']]);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'wait'), [['wait', 800]]);
    }
    // A missing/inaccessible control has a deadline and never reaches dispatch.
    for (const missing$ of [true, false]) {
        const fixture$ = helperActor$(), started$ = time$;
        await assert.rejects(pressShowRegistered$(fixture$.actor$, () => missing$ ? undefined : {accessible$: false}), /The current search or menu control is unavailable/);
        assert.ok(time$ - started$ >= 3000 && time$ - started$ <= 3100);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'press').length, 0);
    }
    {
        let current$, paints$ = 0, activated$ = 0;
        const fixture$ = helperActor$({paint$: () => {if (++paints$ === 3) current$ = {accessible$: true, activate_$: async () => {activated$++; return true;}};}});
        await pressShowRegistered$(fixture$.actor$, () => current$);
        assert.equal(paints$, 3); assert.equal(activated$, 1);
    }
    {
        const fixture$ = helperActor$();
        await assert.rejects(editShowScalar$(fixture$.actor$, undefined, 'draft'), /This editor has no registered scalar target/);
        assert.equal(fixture$.events$.length, 0);
    }
    // False and rejected activation stay failures, including the initial scalar edit.
    for (const mode$ of ['false', 'reject']) {
        const fixture$ = helperActor$(), failure$ = new Error('activation rejection');
        await assert.rejects(pressShowRegistered$(fixture$.actor$, () => ({accessible$: true, activate_$: async () => {if (mode$ === 'reject') throw failure$; return false;}})),
            error$ => mode$ === 'reject' ? error$ === failure$ : error$.message === 'Registered activation refused');
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'press').length, 1);
    }
    for (const mode$ of ['edit-false', 'edit-reject', 'commit-false', 'commit-reject', 'abort-edit', 'abort-wait', 'abort-commit']) {
        const failure$ = new Error(mode$), drafts$ = [], commits$ = [];
        const fixture$ = helperActor$({wait$: () => {if (mode$ === 'abort-wait') fixture$.controller$.abort(failure$);}});
        const target$ = editorTarget$(mode$, async (text$, signal$) => {
            drafts$.push([text$, signal$]);
            if (mode$ === 'edit-reject') throw failure$;
            if (mode$ === 'abort-edit') fixture$.controller$.abort(failure$);
            return mode$ !== 'edit-false';
        }, async signal$ => {
            commits$.push(signal$);
            if (mode$ === 'commit-reject') throw failure$;
            if (mode$ === 'abort-commit') fixture$.controller$.abort(failure$);
            return mode$ !== 'commit-false';
        });
        await assert.rejects(editShowScalar$(fixture$.actor$, {get_target_$: () => target$}, 'draft'), error$ => {
            if (mode$.startsWith('abort-') || mode$ === 'commit-reject') return error$ === failure$;
            if (mode$ === 'edit-reject') return error$.cause === failure$ && error$.message.startsWith('Scalar draft target:');
            return error$.message === (mode$ === 'edit-false' ? 'Scalar draft target: Error: Registered activation refused' : 'The scalar edit was not accepted');
        });
        assert.deepEqual(drafts$, [['draft', fixture$.actor$.signal$]]);
        assert.equal(commits$.length, ['commit-false', 'commit-reject', 'abort-commit'].includes(mode$) ? 1 : 0);
    }
    // Search clears once, writes cumulative word prefixes, waits, then commits the live occurrence.
    for (const early$ of [false, true]) {
        const trace$ = [], fixture$ = helperActor$({wait$: () => {trace$.push(['wait', 1000]);}});
        let current$, generation$ = 0, doneCalls$ = 0;
        const next$ = () => editorTarget$(`search-${generation$++}`, async (text$, signal$) => {
            assert.equal(signal$, fixture$.actor$.signal$); trace$.push(['edit', text$]); current$ = next$(); return true;
        }, async signal$ => {assert.equal(signal$, fixture$.actor$.signal$); trace$.push(['commit']); return true;});
        current$ = next$();
        await typeShowSearch$(fixture$.actor$, () => ({get_target_$: () => current$}), '  alpha beta   gamma', async () => {trace$.push(['done', ++doneCalls$]); return early$;});
        assert.deepEqual(trace$, early$ ? [['edit', ''], ['edit', '  alpha'], ['done', 1], ['wait', 1000], ['commit']] :
            [['edit', ''], ['edit', '  alpha'], ['done', 1], ['wait', 1000], ['edit', '  alpha beta'], ['done', 2], ['wait', 1000], ['edit', '  alpha beta   gamma'], ['done', 3], ['wait', 1000], ['commit']]);
        assert.equal(generation$, early$ ? 3 : 5);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'press').length, 1);
    }
    {
        const edits$ = [], fixture$ = helperActor$(); let commits$ = 0;
        const target$ = editorTarget$('blank', async text$ => {edits$.push(text$); return true;}, async () => {commits$++; return true;});
        await typeShowSearch$(fixture$.actor$, {get_target_$: () => target$}, '   ');
        assert.deepEqual(edits$, ['']); assert.equal(commits$, 1);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'wait').length, 0);
    }
    for (const mode$ of ['clear-false', 'clear-reject', 'word-false', 'word-reject', 'commit-false', 'commit-reject', 'abort-clear', 'abort-word', 'abort-wait', 'abort-commit', 'done-reject']) {
        const failure$ = new Error(mode$), edits$ = []; let commits$ = 0, doneCalls$ = 0;
        const fixture$ = helperActor$({wait$: () => {if (mode$ === 'abort-wait') fixture$.controller$.abort(failure$);}});
        const target$ = editorTarget$(mode$, async text$ => {
            edits$.push(text$); const stage$ = text$ === '' ? 'clear' : 'word';
            if (mode$ === stage$ + '-reject') throw failure$;
            if (mode$ === 'abort-' + stage$) fixture$.controller$.abort(failure$);
            return mode$ !== stage$ + '-false';
        }, async () => {
            commits$++;
            if (mode$ === 'commit-reject') throw failure$;
            if (mode$ === 'abort-commit') fixture$.controller$.abort(failure$);
            return mode$ !== 'commit-false';
        });
        await assert.rejects(typeShowSearch$(fixture$.actor$, {get_target_$: () => target$}, 'one two', async () => {
            doneCalls$++; if (mode$ === 'done-reject') throw failure$; return false;
        }), error$ => mode$.startsWith('abort-') || mode$.endsWith('-reject') ? error$ === failure$ :
            error$.message === ({'clear-false': 'Registered activation refused', 'word-false': 'The search word was not accepted.', 'commit-false': 'The search draft was not accepted.'}[mode$]));
        const full$ = ['commit-false', 'commit-reject', 'abort-commit'].includes(mode$);
        assert.deepEqual(edits$, mode$.startsWith('clear-') || mode$ === 'abort-clear' ? [''] : full$ ? ['', 'one', 'one two'] : ['', 'one']);
        assert.equal(commits$, full$ ? 1 : 0);
        assert.equal(doneCalls$, full$ ? 2 : ['abort-wait', 'done-reject'].includes(mode$) ? 1 : 0);
    }
    {
        const fixture$ = helperActor$(), failure$ = new Error('already cancelled'); fixture$.controller$.abort(failure$);
        await assert.rejects(pressShowRegistered$(fixture$.actor$, () => assert.fail('Cancelled acquisition')), error$ => error$ === failure$);
        await assert.rejects(typeShowSearch$(fixture$.actor$, () => assert.fail('Cancelled search'), 'text'), error$ => error$ === failure$);
        assert.equal(fixture$.events$.length, 0);
    }
    assert.equal(pending$.size, 0, 'Helper fixtures leave no scheduled timer');
    // Row helpers retain current-order positions and exact memory-row identities.
    const selectRow$ = (memory$, actor$, tree$, row$, index$) => memory$ ? selectShowMemoryRow$(actor$, tree$, row$) : selectShowRow$(actor$, tree$, index$);
    for (const memory$ of [false, true]) {
        const row$ = {id$: 9001}, index$ = 3, trace$ = [];
        let release$, current$, visible$ = false, stalePresses$ = 0, livePresses$ = 0, complete$ = false;
        const revealed$ = new Promise(resolve$ => {release$ = resolve$;});
        const fixture$ = helperActor$({
            paint$: () => {trace$.push('paint'); if (visible$) current$ = painted$;},
            beforePress$: () => {trace$.push('dispatch-layout'); current$ = live$;},
        });
        const rowElement$ = element$(() => visible$ ? visibleRect$() : {left: 100, right: 140, top: 900, bottom: 930}, () => {visible$ = true; trace$.push('scroll');});
        const stale$ = {row$, element$: rowElement$, accessible$: true, label$: 'stale-row', activate_$: async () => {stalePresses$++; return true;}};
        const painted$ = {...stale$, label$: 'painted-row'};
        const live$ = {...stale$, label$: 'live-row', activate_$: async signal$ => {assert.equal(signal$, fixture$.actor$.signal$); livePresses$++; trace$.push('activate-live'); return true;}};
        current$ = stale$;
        const tree$ = {
            reveal_index_$: async (position$, signal$) => {
                assert.equal(position$, index$); assert.notEqual(position$, row$.id$); assert.equal(signal$, fixture$.actor$.signal$);
                trace$.push('reveal-index'); await revealed$; trace$.push('reveal-complete'); return stale$;
            },
            reveal_row_$: async (requested$, signal$) => {
                assert.equal(requested$, row$); assert.equal(signal$, fixture$.actor$.signal$);
                trace$.push('reveal-memory'); await revealed$; trace$.push('reveal-complete'); return stale$;
            },
            get_row_$: requested$ => {assert.equal(requested$, row$); trace$.push('get-row'); return current$;},
        };
        const selection$ = selectRow$(memory$, fixture$.actor$, tree$, row$, index$).then(result$ => {complete$ = true; return result$;});
        await settle$();
        assert.deepEqual(trace$, ['paint', memory$ ? 'reveal-memory' : 'reveal-index']);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'press').length, 0);
        release$(); await settle$();
        assert.equal(visible$, true); assert.equal(complete$, false);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'press').length, 0, 'Smooth reveal must settle before row dispatch');
        for (let frame$ = 0; frame$ < 20 && !complete$; frame$++) await advance$(16);
        assert.equal(complete$, true);
        const result$ = await selection$;
        assert.equal(result$, memory$ ? undefined : row$);
        assert.deepEqual(trace$, ['paint', memory$ ? 'reveal-memory' : 'reveal-index', 'reveal-complete', 'scroll', 'paint', 'dispatch-layout', 'get-row', 'activate-live']);
        assert.equal(stalePresses$, 0); assert.equal(livePresses$, 1);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'press'), [['press', 'live-row']]);
    }
    // Failures never redispatch; index selection adds context only to ordinary press errors.
    for (const memory$ of [false, true]) for (const mode$ of ['missing-interaction', 'missing-target', 'reveal-reject', 'missing-current', 'activation-false', 'activation-reject', 'abort-press']) {
        const row$ = {id$: 7100}, index$ = 2, failure$ = new Error(mode$);
        let reveals$ = 0, gets$ = 0, attempts$ = 0, activations$ = 0;
        const fixture$ = helperActor$(), press$ = fixture$.actor$.press_$;
        fixture$.actor$.press_$ = async (...args$) => {attempts$++; return press$(...args$);};
        const target$ = {row$, element$: editorElement$(), accessible$: true, label$: mode$, activate_$: async () => {
            activations$++;
            if (mode$ === 'activation-reject') throw failure$;
            if (mode$ === 'abort-press') {fixture$.controller$.abort(failure$); throw failure$;}
            return mode$ !== 'activation-false';
        }};
        const reveal$ = async () => {reveals$++; if (mode$ === 'reveal-reject') throw failure$; return mode$ === 'missing-target' ? undefined : target$;};
        const tree$ = mode$ === 'missing-interaction' ? undefined : {
            reveal_index_$: reveal$, reveal_row_$: reveal$,
            get_row_$: () => {gets$++; return mode$ === 'missing-current' ? undefined : target$;},
        };
        await assert.rejects(selectRow$(memory$, fixture$.actor$, tree$, row$, index$), error$ => {
            if (mode$ === 'missing-interaction') return error$.message === 'Registered row interactions are unavailable';
            if (mode$ === 'missing-target') return error$.message === (memory$ ? 'The requested memory row could not be revealed' : `No rendered row at current order index ${index$}`);
            if (mode$ === 'reveal-reject' || mode$ === 'abort-press') return error$ === failure$;
            const pressError$ = memory$ ? error$ : error$.cause;
            if (!memory$ && error$.message !== `Row index ${index$}: ${String(pressError$)}`) return false;
            if (mode$ === 'activation-reject') return pressError$ === failure$;
            if (mode$ === 'missing-current') return pressError$ instanceof runtime$.ShowPointerTargetUnavailable$;
            return pressError$?.message === 'Registered activation refused';
        });
        const dispatched$ = !['missing-interaction', 'missing-target', 'reveal-reject'].includes(mode$);
        assert.equal(reveals$, mode$ === 'missing-interaction' ? 0 : 1);
        assert.equal(attempts$, dispatched$ ? 1 : 0);
        assert.equal(gets$, dispatched$ ? 1 : 0);
        assert.equal(activations$, dispatched$ && mode$ !== 'missing-current' ? 1 : 0);
    }
    assert.equal(pending$.size, 0, 'Row helper fixtures leave no scheduled timer');
    // Visual fixtures preserve actor refusal/cancellation semantics and observe the real private visitor.
    const visualActor$ = (hooks$ = {}) => {
        const fixture$ = helperActor$(hooks$), actor$ = fixture$.actor$;
        actor$.read_$ = async delay$ => {actor$.checked$(); fixture$.events$.push(['read', delay$]); await hooks$.read$?.(); actor$.checked$();};
        actor$.move_$ = async resolve$ => {actor$.checked$(); await hooks$.beforeMove$?.(); const point$ = resolve$(); if (!point$) throw new runtime$.ShowPointerTargetUnavailable$('Reading point unavailable'); fixture$.events$.push(['move', point$]); actor$.checked$();};
        return fixture$;
    };
    for (const kind$ of ['decoration', 'point', 'figure']) for (const mode$ of ['success', 'error', 'cancel', 'disconnect', 'replace', 'unset-style']) {
        const failure$ = new Error(`${kind$}:${mode$}`), original$ = {...element$(visibleRect$), isConnected: true, className: 'old-figure'};
        const replacement$ = {...element$(() => ({left: 500, right: 560, top: 200, bottom: 240, width: 60, height: 40})), isConnected: true};
        let current$ = original$;
        const previous$ = mode$ === 'unset-style' ? undefined : 'old-decoration';
        const item$ = {class_name$: previous$, coverRef$: {current: original$}};
        if (previous$ !== undefined) original$.setAttribute('data-playback-focus', previous$);
        const dwell$ = () => {
            assert.equal(original$.getAttribute('data-playback-focus'), '');
            assert.equal(replacement$.getAttribute('data-playback-focus'), null);
            if (mode$ === 'error') throw failure$;
            if (mode$ === 'cancel') fixture$.controller$.abort(failure$);
            if (mode$ === 'disconnect') original$.isConnected = false;
        };
        const fixture$ = visualActor$({read$: dwell$, wait$: dwell$, beforeMove$: () => {
            if (mode$ === 'replace') {original$.isConnected = false; current$ = replacement$; item$.coverRef$.current = replacement$;}
        }});
        const operation$ = kind$ === 'figure' ? readShowFigureNode$(fixture$.actor$, () => current$) : kind$ === 'point' ?
            pointShowDecoration$(fixture$.actor$, item$, 456) : readShowDecoration$(fixture$.actor$, item$, 123);
        if (mode$ === 'error' || mode$ === 'cancel') await assert.rejects(operation$, error$ => error$ === failure$); else await operation$;
        assert.equal(original$.getAttribute('data-playback-focus'), previous$ ?? null);
        assert.equal(replacement$.getAttribute('data-playback-focus'), null);
        assert.equal(original$.className, 'old-figure');
        assert.equal(item$.class_name$, previous$);
        assert.deepEqual(fixture$.events$.filter(event$ => ['read', 'wait'].includes(event$[0])), [[kind$ === 'point' ? 'wait' : 'read', kind$ === 'figure' ? 3500 : kind$ === 'point' ? 456 : 123]]);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'move'), [['move', mode$ === 'replace' ? {x$: 530, y$: 220} : {x$: 120, y$: 115}]]);
    }
    for (const kind$ of ['decoration', 'point', 'figure']) for (const absent$ of [true, false]) {
        const fixture$ = visualActor$(), node$ = absent$ ? undefined : {...element$(visibleRect$), isConnected: false};
        const operation$ = kind$ === 'figure' ? readShowFigureNode$(fixture$.actor$, () => node$, 7) : kind$ === 'point' ?
            pointShowDecoration$(fixture$.actor$, {coverRef$: {current: node$}}, 7) : readShowDecoration$(fixture$.actor$, {coverRef$: {current: node$}}, 7);
        await assert.rejects(operation$, error$ => kind$ === 'figure' ? error$.message === 'The registered figure node is unavailable' : error$ instanceof runtime$.ShowPointerTargetUnavailable$);
        assert.equal(fixture$.events$.length, 0);
    }
    // Clear reacquires after both paint and pointer travel instead of retaining the initial target.
    {
        let current$, stale$ = 0, live$ = 0;
        const original$ = {accessible$: true, element$: editorElement$(), activate_$: async () => {stale$++; return true;}};
        const latest$ = {...original$, activate_$: async () => {live$++; return true;}};
        current$ = original$;
        const fixture$ = visualActor$({paint$: () => {current$ = {...original$};}, beforePress$: () => {current$ = latest$;}});
        await clearShowInput$(fixture$.actor$, {get_clear_$: () => current$});
        assert.equal(stale$, 0); assert.equal(live$, 1);
    }
    // Matching uses class-token identity and ref_guid_$; options and editors can rerender during reading.
    for (const reference$ of [false, true]) for (const searched$ of reference$ ? [false, true] : [false]) {
        class WantedType$ {} class OtherType$ {}
        const wantedGuid$ = 'wanted-ref', trace$ = []; let current$, initialPresses$ = 0, staleOptions$ = 0, liveOptions$ = 0, paints$ = 0, opened$ = false;
        const wrong$ = {accessible$: true, element$: editorElement$(), type$: OtherType$, value$: {ref_guid_$: 'other-ref'}, activate_$: async () => assert.fail('Wrong type/ref option')};
        const oldOption$ = {accessible$: true, element$: editorElement$(), type$: WantedType$, value$: {ref_guid_$: wantedGuid$}, activate_$: async () => {staleOptions$++; return true;}};
        const liveOption$ = {...oldOption$, activate_$: async () => {liveOptions$++; trace$.push(['choose']); return true;}};
        let options$ = [];
        const makeEditor$ = label$ => ({label$, accessible$: true, element$: editorElement$(),
            open_$: async signal$ => {assert.equal(signal$, fixture$.actor$.signal$); opened$ = true; trace$.push(['open', label$]); return true;},
            search_$: async (text$, signal$) => {assert.equal(signal$, fixture$.actor$.signal$); trace$.push(['search', text$]); current$ = makeEditor$('search-live'); return true;}, get_options_$: () => options$,
            activate_$: async () => {initialPresses$++; return true;}});
        const fixture$ = visualActor$({
            paint$: () => {if (++paints$ >= 3) options$ = [wrong$, oldOption$]; current$ = makeEditor$('paint-live');},
            beforePress$: () => {if (!opened$ && reference$) current$ = makeEditor$('dispatch-live');},
            read$: () => {options$ = [wrong$, liveOption$];},
            wait$: () => {trace$.push(['wait', 700]);},
        });
        current$ = makeEditor$('stale');
        const input$ = reference$ ? {get_target_$: () => current$} : {
            get_choose_type_$: () => ({...current$, activate_$: async () => {trace$.push(['open-type', current$.label$]); opened$ = true; return true;}}), get_type_options_$: () => options$,
        };
        if (reference$) await chooseShowReference$(fixture$.actor$, input$, wantedGuid$, searched$ ? '  first second' : '');
        else await chooseShowValueType$(fixture$.actor$, input$, WantedType$);
        assert.equal(opened$, true); assert.equal(initialPresses$, 0); assert.equal(staleOptions$, 0); assert.equal(liveOptions$, 1);
        assert.deepEqual(trace$.filter(event$ => event$[0] === 'search'), searched$ ? [['search', '  first'], ['search', '  first second']] : []);
        assert.deepEqual(trace$.filter(event$ => event$[0] === 'wait'), searched$ ? [['wait', 700], ['wait', 700]] : []);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'read'), [['read', 1800]]);
        assert.equal(trace$[0][0], reference$ ? 'open' : 'open-type');
        assert.equal(trace$[0][1], reference$ ? 'dispatch-live' : 'paint-live');
        assert.deepEqual(trace$.at(-1), ['choose']);
    }
    // Waiting for options retains the source's strict > deadline boundary and checks cancellation through paint.
    for (const reference$ of [false, true]) for (const mode$ of ['deadline', 'cancel']) {
        class WantedType$ {}
        let optionStart$, activations$ = 0;
        const failure$ = new Error('cancel options'), fixture$ = visualActor$({paint$: () => {if (mode$ === 'cancel' && optionStart$ !== undefined) fixture$.controller$.abort(failure$);}});
        const getOptions$ = () => {optionStart$ ??= time$; return [];};
        const target$ = {accessible$: true, element$: editorElement$(), activate_$: async () => {activations$++; return true;}, open_$: async () => {activations$++; return true;}, get_options_$: getOptions$};
        const input$ = reference$ ? {get_target_$: () => target$} : {get_choose_type_$: () => target$, get_type_options_$: getOptions$};
        await assert.rejects(reference$ ? chooseShowReference$(fixture$.actor$, input$, 'absent') : chooseShowValueType$(fixture$.actor$, input$, WantedType$),
            error$ => mode$ === 'cancel' ? error$ === failure$ : error$.message === (reference$ ? 'The requested reference did not appear' : 'The requested value type did not appear'));
        assert.equal(time$ - optionStart$, mode$ === 'cancel' ? 100 : 10100);
        assert.equal(activations$, 1);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'press').length, 1);
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'read').length, 0);
    }
    // No missing target, activation refusal/error or cancellation is converted to success or retried.
    for (const kind$ of ['clear', 'type', 'reference']) for (const mode$ of ['missing', 'missing-live', 'false', 'reject', 'cancel', 'option-false', 'option-reject']) {
        if (kind$ === 'clear' && mode$.startsWith('option-')) continue;
        class WantedType$ {}
        const failure$ = new Error(`${kind$}:${mode$}`); let attempts$ = 0, activations$ = 0, current$;
        const fixture$ = visualActor$({beforePress$: () => {if (mode$ === 'missing-live') current$ = undefined;}}), press$ = fixture$.actor$.press_$;
        fixture$.actor$.press_$ = async (...args$) => {attempts$++; return press$(...args$);};
        const activate$ = async option$ => {
            activations$++;
            if (mode$ === 'cancel') {fixture$.controller$.abort(failure$); throw failure$;}
            if (mode$ === (option$ ? 'option-reject' : 'reject')) throw failure$;
            return mode$ !== (option$ ? 'option-false' : 'false');
        };
        const option$ = {accessible$: true, element$: editorElement$(), type$: WantedType$, value$: {ref_guid_$: 'ref'}, activate_$: () => activate$(true)};
        current$ = mode$ === 'missing' ? undefined : {accessible$: true, element$: editorElement$(), activate_$: () => activate$(false), open_$: () => activate$(false), get_options_$: () => [option$]};
        const input$ = kind$ === 'clear' ? {get_clear_$: () => current$} : kind$ === 'type' ? {get_choose_type_$: () => current$, get_type_options_$: () => [option$]} : {get_target_$: () => current$};
        const operation$ = kind$ === 'clear' ? clearShowInput$(fixture$.actor$, input$) : kind$ === 'type' ? chooseShowValueType$(fixture$.actor$, input$, WantedType$, 5) : chooseShowReference$(fixture$.actor$, input$, 'ref', '', 5);
        await assert.rejects(operation$, error$ => {
            if (mode$ === 'missing') return error$.message === ({clear: 'The registered Clear button is unavailable', type: 'The registered Choose type button is unavailable', reference: 'The registered reference editor is unavailable'}[kind$]);
            if (mode$ === 'missing-live') return error$ instanceof runtime$.ShowPointerTargetUnavailable$;
            return mode$.includes('reject') || mode$ === 'cancel' ? error$ === failure$ : error$.message === 'Registered activation refused';
        });
        assert.equal(attempts$, mode$ === 'missing' ? 0 : mode$.startsWith('option-') ? 2 : 1);
        assert.equal(activations$, ['missing', 'missing-live'].includes(mode$) ? 0 : mode$.startsWith('option-') ? 2 : 1);
    }
    // Standalone reference search reacquires each prefix; false/error/cancel reaches its caller.
    for (const mode$ of ['success', 'false', 'reject', 'cancel', 'missing', 'blank']) {
        const failure$ = new Error(mode$), edits$ = []; let current$, calls$ = 0;
        const fixture$ = visualActor$();
        const next$ = () => {
            const handle$ = {search_$: async (text$, signal$) => {
                assert.equal(current$, handle$, 'Each reference prefix uses the current editor occurrence');
                assert.equal(signal$, fixture$.actor$.signal$); edits$.push(text$); calls$++;
                if (mode$ === 'reject') throw failure$;
                if (mode$ === 'cancel') fixture$.controller$.abort(failure$);
                current$ = next$(); return mode$ !== 'false';
            }};
            return handle$;
        };
        current$ = mode$ === 'missing' ? undefined : next$();
        const operation$ = typeShowReferenceSearch$(fixture$.actor$, {get_target_$: () => current$}, mode$ === 'blank' ? '   ' : '  one two   three');
        if (['success', 'blank'].includes(mode$)) await operation$;
        else await assert.rejects(operation$, error$ => ['reject', 'cancel'].includes(mode$) ? error$ === failure$ : error$.message === 'The reference search word was not accepted.');
        assert.deepEqual(edits$, mode$ === 'success' ? ['  one', '  one two', '  one two   three'] : ['blank', 'missing'].includes(mode$) ? [] : ['  one']);
        assert.equal(calls$, mode$ === 'success' ? 3 : ['blank', 'missing'].includes(mode$) ? 0 : 1);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'wait'), mode$ === 'success' ? [['wait', 700], ['wait', 700], ['wait', 700]] : []);
    }
    assert.equal(pending$.size, 0, 'Visual helper fixtures leave no scheduled timer');
    // Local class tokens model identity/prototype inheritance, not real materialization or a renderer.
    const resetFixture$ = ({derived$ = false, overflow$ = false, mode$ = 'success'} = {}) => {
        class DerivedTree$ extends FixtureTree$ {} class DerivedBar$ extends FixtureCommandBar$ {}
        const trace$ = [], failure$ = new Error(mode$), form$ = {items$: {}, Form$: {}}, scope$ = {name$: 'selected'}, otherPage$ = {name$: 'other'};
        let resets$ = 0, stale$ = 0, commands$ = 0, closes$ = 0, current$;
        scope$.parent$ = form$.Form$; otherPage$.parent$ = form$.Form$;
        const command$ = {action$: async source$ => {trace$.push('reset'); assert.equal(source$, tree$); resets$++; return true;}};
        const tree$ = {metadata_$: derived$ ? DerivedTree$ : FixtureTree$, parent$: {parent$: scope$},
            elementRef$: {current: {getClientRects: () => [{}]}},
            get_list_settings_auto_commands_$: () => {commands$++; return {reset_settings$: mode$ === 'missing-command' ? undefined : mode$ === 'no-action' ? {} : command$};},
            refresh_$: () => {throw new Error('Reset must not directly refresh a tree');}};
        const fixture$ = helperActor$({beforePress$: () => {current$ = live$;}});
        const activate$ = async () => {
            if (mode$ === 'refuse') return false;
            if (mode$ === 'reject') throw failure$;
            if (mode$ === 'cancel') {fixture$.controller$.abort(failure$); throw failure$;}
            return command$.action$(tree$);
        };
        const live$ = {accessible$: !overflow$, element$: editorElement$(), label$: 'reset-live', activate_$: activate$};
        current$ = {...live$, activate_$: async () => {stale$++; return true;}};
        const menu$ = {accessible$: true, element$: editorElement$(), label$: 'reset-menu'};
        const entry$ = {...live$, accessible$: true, label$: 'reset-entry'};
        const interaction$ = {
            get_buttons_$: () => [{resolve_activation_$: () => ({command$: {...command$}})}, {resolve_activation_$: () => ({command$: mode$ === 'missing-bar' ? {...command$} : command$})}],
            get_command_$: (requested$, source$) => {assert.equal(requested$, command$); assert.equal(source$, tree$); return current$;},
            get_all_actions_$: () => menu$,
            open_all_actions_$: async signal$ => {assert.equal(signal$, fixture$.actor$.signal$); trace$.push('open-reset'); return true;},
            reveal_command_$: async (requested$, signal$, source$) => {
                assert.equal(requested$, command$); assert.equal(signal$, fixture$.actor$.signal$); assert.equal(source$, tree$); trace$.push('reveal-reset');
                return mode$ === 'missing-entry' ? undefined : entry$;
            },
            close_all_actions_$: () => {closes$++; trace$.push('close-reset');},
        };
        const excluded$ = (parent$, ref$ = {getClientRects: () => [{}]}) => ({metadata_$: FixtureTree$, parent$, elementRef$: {current: ref$}, get_list_settings_auto_commands_$: () => {throw new Error('Excluded tree was inspected');}});
        form$.items$ = {tree$, bar$: {metadata_$: derived$ ? DerivedBar$ : FixtureCommandBar$, interaction_$: interaction$},
            wrongBar$: {metadata_$: class OtherBar$ {}, interaction_$: {get_buttons_$: () => {throw new Error('Wrong bar token');}}},
            otherPage$: excluded$(otherPage$), outside$: excluded$(form$.Form$), unmounted$: excluded$(scope$, null), hidden$: excluded$(scope$, {getClientRects: () => []}),
            otherItem$: {metadata_$: class OtherItem$ {}}};
        return {fixture$, form$, scope$, tree$, command$, interaction$, trace$, failure$, counts$: () => ({resets$, stale$, commands$, closes$})};
    };
    for (const derived$ of [false, true]) for (const overflow$ of [false, true]) {
        const setup$ = resetFixture$({derived$, overflow$});
        await resetShowListSettings$(setup$.fixture$.actor$, setup$.form$, setup$.scope$);
        assert.deepEqual(setup$.counts$(), {resets$: 1, stale$: 0, commands$: 1, closes$: 1});
        assert.deepEqual(setup$.trace$, overflow$ ? ['open-reset', 'reveal-reset', 'reset', 'close-reset'] : ['reset', 'close-reset']);
        assert.deepEqual(setup$.fixture$.events$.filter(event$ => event$[0] === 'press').map(event$ => event$[1]), overflow$ ? ['reset-menu', 'reset-entry'] : ['reset-live']);
    }
    for (const mode$ of ['missing-command', 'no-action']) {
        const setup$ = resetFixture$({mode$});
        await resetShowListSettings$(setup$.fixture$.actor$, setup$.form$, setup$.scope$);
        assert.deepEqual(setup$.counts$(), {resets$: 0, stale$: 0, commands$: 1, closes$: 0});
        assert.equal(setup$.fixture$.events$.filter(event$ => event$[0] === 'press').length, 0);
    }
    {
        const setup$ = resetFixture$();
        setup$.form$.items$ = {tree$: setup$.tree$, bar$: {metadata_$: FixtureCommandBar$, interaction_$: setup$.interaction$}};
        await resetShowListSettings$(setup$.fixture$.actor$, setup$.form$);
        assert.equal(setup$.counts$().resets$, 1);
    }
    for (const mode$ of ['missing-bar', 'missing-entry', 'refuse', 'reject', 'cancel']) for (const overflow$ of mode$ === 'missing-entry' ? [true] : [false, true]) {
        const setup$ = resetFixture$({mode$, overflow$});
        await assert.rejects(resetShowListSettings$(setup$.fixture$.actor$, setup$.form$, setup$.scope$), error$ =>
            ['reject', 'cancel'].includes(mode$) ? error$ === setup$.failure$ : error$.message === ({'missing-bar': 'The list Reset settings command is unavailable.', 'missing-entry': 'The list Reset settings command could not be revealed.', refuse: 'Registered activation refused'}[mode$]));
        assert.equal(setup$.counts$().resets$, 0); assert.equal(setup$.counts$().closes$, 0);
        assert.equal(setup$.fixture$.events$.filter(event$ => event$[0] === 'press').length, mode$ === 'missing-bar' ? 0 : overflow$ && mode$ !== 'missing-entry' ? 2 : 1);
    }
    // Both page paths execute the actual scoped Reset helper after closing the page menu.
    for (const overflow$ of [false, true]) {
        const setup$ = resetFixture$({derived$: true, overflow$: true}), page$ = setup$.scope$, trace$ = setup$.trace$;
        page$.form$ = setup$.form$;
        let stale$ = 0, selected$ = 0, current$;
        const tab$ = {accessible$: !overflow$, element$: editorElement$(), label$: 'old-tab', activate_$: async () => {stale$++; return true;}};
        const live$ = {...tab$, label$: 'live-tab', activate_$: async () => {selected$++; trace$.push('page'); return true;}};
        current$ = tab$;
        const menu$ = {accessible$: true, element$: editorElement$(), label$: 'tabs-menu'};
        const entry$ = {...live$, accessible$: true, label$: 'page-entry'};
        const actor$ = setup$.fixture$.actor$, press$ = actor$.press_$;
        actor$.press_$ = async (...args$) => {current$ = live$; return press$(...args$);};
        const pages$ = {
            get_tab_$: requested$ => {assert.equal(requested$, page$); return current$;},
            get_all_tabs_$: () => menu$,
            open_all_tabs_$: async signal$ => {assert.equal(signal$, actor$.signal$); trace$.push('open-tabs'); return true;},
            reveal_entry_$: async (requested$, signal$) => {assert.equal(requested$, page$); assert.equal(signal$, actor$.signal$); trace$.push('reveal-page'); return entry$;},
            close_all_tabs_$: () => trace$.push('close-tabs'),
        };
        await selectShowPage$(actor$, pages$, page$);
        assert.equal(stale$, 0); assert.equal(selected$, 1); assert.equal(setup$.counts$().resets$, 1);
        assert.deepEqual(trace$, overflow$ ? ['open-tabs', 'reveal-page', 'page', 'close-tabs', 'open-reset', 'reveal-reset', 'reset', 'close-reset'] : ['page', 'close-tabs', 'open-reset', 'reveal-reset', 'reset', 'close-reset']);
    }
    for (const mode$ of ['missing-pages', 'missing-entry', 'retry', 'deadline', 'refuse', 'reject', 'cancel', 'menu-refuse', 'entry-refuse', 'entry-reject', 'entry-cancel']) {
        const fixture$ = helperActor$(), failure$ = new Error(mode$), page$ = {form$: {items$: {}, Form$: {}}};
        let attempts$ = 0, closes$ = 0, activations$ = 0, overflow$ = mode$ === 'missing-entry' || mode$.startsWith('menu-') || mode$.startsWith('entry-');
        const target$ = {accessible$: !overflow$, element$: editorElement$(), activate_$: async () => {
            activations$++; if (mode$ === 'reject') throw failure$;
            if (mode$ === 'cancel') {fixture$.controller$.abort(failure$); throw failure$;}
            return mode$ !== 'refuse';
        }};
        const press$ = fixture$.actor$.press_$, started$ = time$;
        fixture$.actor$.press_$ = async (...args$) => {
            attempts$++;
            if (mode$ === 'deadline' || mode$ === 'retry' && attempts$ === 1) throw new runtime$.ShowPointerTargetUnavailable$('layout');
            return press$(...args$);
        };
        const pages$ = mode$ === 'missing-pages' ? undefined : {get_tab_$: () => target$, get_all_tabs_$: () => ({accessible$: true, element$: editorElement$()}),
            open_all_tabs_$: async () => mode$ !== 'menu-refuse', reveal_entry_$: async () => mode$ === 'missing-entry' ? undefined : ({accessible$: true, activate_$: async () => {
                activations$++; if (mode$ === 'entry-reject') throw failure$;
                if (mode$ === 'entry-cancel') {fixture$.controller$.abort(failure$); throw failure$;}
                return mode$ !== 'entry-refuse';
            }}), close_all_tabs_$: () => {closes$++;}};
        const operation$ = selectShowPage$(fixture$.actor$, pages$, page$);
        if (mode$ === 'retry') await operation$;
        else await assert.rejects(operation$, error$ => ['reject', 'cancel', 'entry-reject', 'entry-cancel'].includes(mode$) ? error$ === failure$ : mode$ === 'deadline' ? error$ instanceof runtime$.ShowPointerTargetUnavailable$ :
            error$.message === ({'missing-pages': 'Registered page interactions are unavailable', 'missing-entry': 'The requested page could not be revealed', refuse: 'Registered activation refused', 'menu-refuse': 'Registered activation refused', 'entry-refuse': 'Registered activation refused'}[mode$]));
        assert.equal(closes$, mode$ === 'retry' ? 1 : 0);
        assert.equal(activations$, ['retry', 'refuse', 'reject', 'cancel', 'entry-refuse', 'entry-reject', 'entry-cancel'].includes(mode$) ? 1 : 0);
        if (mode$ === 'deadline') {assert.equal(time$ - started$, 3100); assert.equal(attempts$, 16);}
        else assert.equal(attempts$, mode$ === 'missing-pages' ? 0 : mode$ === 'retry' || mode$.startsWith('entry-') ? 2 : 1);
    }
    // Execute real awaitUiInteraction$: 15 seconds bounds polling, not a promise already being awaited.
    {
        const fixture$ = helperActor$();
        await settleShowView$(fixture$.actor$, {search_loading_$: false});
        assert.equal(fixture$.events$.length, 1);
    }
    {
        let first$, second$, finished$ = false;
        const pendingFirst$ = new Promise(resolve$ => {first$ = resolve$;}), pendingSecond$ = new Promise(resolve$ => {second$ = resolve$;});
        const view$ = {load_promise_$: pendingFirst$, search_loading_$: false};
        pendingFirst$.then(() => {view$.load_promise_$ = pendingSecond$;}); pendingSecond$.then(() => {view$.load_promise_$ = undefined;});
        const fixture$ = helperActor$(), result$ = settleShowView$(fixture$.actor$, view$).then(() => {finished$ = true;});
        await settle$(); assert.equal(finished$, false); first$(); await settle$();
        assert.equal(finished$, false); assert.equal(fixture$.events$.filter(event$ => event$[0] === 'paint').length, 2);
        second$(); await result$; assert.equal(finished$, true);
    }
    {
        let release$, finished$ = false;
        const pendingLoad$ = new Promise(resolve$ => {release$ = resolve$;}), view$ = {load_promise_$: pendingLoad$, search_loading_$: false};
        pendingLoad$.then(() => {view$.load_promise_$ = undefined;});
        const fixture$ = helperActor$(), started$ = time$, result$ = settleShowView$(fixture$.actor$, view$).then(() => {finished$ = true;});
        await settle$(); await advance$(20000);
        assert.equal(finished$, false, 'The polling deadline does not time out an in-flight load promise');
        assert.equal(fixture$.events$.filter(event$ => event$[0] === 'paint').length, 1);
        release$(); await result$; assert.equal(finished$, true); assert.ok(time$ - started$ > 15000);
    }
    for (const mode$ of ['loading', 'deadline', 'load-error', 'reject', 'cancel', 'already-cancelled']) {
        const failure$ = new Error(mode$); let reject$, release$, paints$ = 0;
        const view$ = {search_loading_$: ['loading', 'deadline'].includes(mode$), load_error_$: mode$ === 'load-error' ? failure$ : undefined};
        if (['reject', 'cancel'].includes(mode$)) view$.load_promise_$ = new Promise((resolve$, fail$) => {release$ = resolve$; reject$ = fail$;});
        const fixture$ = helperActor$({paint$: () => {if (++paints$ === 3 && mode$ === 'loading') view$.search_loading_$ = false;}}), started$ = time$;
        if (mode$ === 'already-cancelled') fixture$.controller$.abort(failure$);
        const operation$ = settleShowView$(fixture$.actor$, view$);
        const checked$ = mode$ === 'loading' ? operation$ : assert.rejects(operation$, error$ => mode$ === 'deadline' ? error$.message === 'The list search response did not finish.' : error$ === failure$);
        await settle$();
        if (mode$ === 'reject') reject$(failure$);
        if (mode$ === 'cancel') fixture$.controller$.abort(failure$);
        await checked$; release$?.(); await settle$();
        assert.equal(paints$, mode$ === 'loading' ? 3 : mode$ === 'deadline' ? 150 : mode$ === 'already-cancelled' ? 0 : 1);
        if (mode$ === 'deadline') assert.equal(time$ - started$, 15000);
    }
    assert.equal(pending$.size, 0, 'Page/reset/view fixtures leave no scheduled timer');
    // This scope fixture records helper ordering only; it does not implement FORM_RUNTIME ownership/pinning.
    const deferred$ = () => {let resolve$, reject$; const promise$ = new Promise((resolve, reject) => {resolve$ = resolve; reject$ = reject;}); return {promise$, resolve$, reject$};};
    const childActor$ = (hooks$ = {}) => {
        const fixture$ = visualActor$(hooks$);
        fixture$.scopeActive$ = false;
        fixture$.actor$.with_child_$ = async (select$, operation$) => {
            fixture$.actor$.checked$(); fixture$.select$ = select$; fixture$.scopeActive$ = true; fixture$.events$.push(['scope-enter']);
            try {return await operation$();} finally {fixture$.scopeActive$ = false; fixture$.events$.push(['scope-exit']);}
        };
        return fixture$;
    };
    const childButton$ = (fixture$, activate$) => {
        const target$ = {accessible$: true, element$: editorElement$(), label$: 'owned-command', activate_$: async signal$ => {
            assert.equal(fixture$.scopeActive$, true, 'Command activation belongs to with_child_$');
            assert.equal(signal$, fixture$.actor$.signal$); return activate$();
        }};
        return {name$: 'OwnedCommand', interaction_$: {get_targets_$: () => [target$]}};
    };
    {
        class WantedForm$ {} class OtherForm$ extends WantedForm$ {}
        const owner$ = {}, otherOwner$ = {}, lifetime$ = new AbortController();
        const child$ = {owner_form_$: owner$, form_class_$: WantedForm$, lifetime_signal_$: lifetime$.signal};
        assert.equal(showOwnedChild$(owner$, WantedForm$), undefined);
        owner$.visible_child_$ = child$; assert.equal(showOwnedChild$(owner$, WantedForm$), child$);
        child$.owner_form_$ = otherOwner$; assert.equal(showOwnedChild$(owner$, WantedForm$), undefined);
        child$.owner_form_$ = owner$; child$.form_class_$ = OtherForm$; assert.equal(showOwnedChild$(owner$, WantedForm$), undefined);
        child$.form_class_$ = WantedForm$; lifetime$.abort(); assert.equal(showOwnedChild$(owner$, WantedForm$), undefined);
        const replacement$ = {...child$, lifetime_signal_$: new AbortController().signal};
        owner$.visible_child_$ = replacement$;
        assert.equal(showOwnedChild$(owner$, WantedForm$), replacement$, 'The selector helper itself does not pin the previous instance');
    }
    for (const override$ of [false, true]) {
        const gate$ = deferred$(), trace$ = [], answer$ = {}, queryForm$ = {};
        let query$, current$, stale$ = 0, answered$ = 0, commands$ = 0, finished$ = false;
        const fixture$ = childActor$({read$: () => {current$ = {...old$, label$: 'after-reading'};}, beforePress$: () => {if (query$) current$ = live$;}});
        const old$ = {accessible$: true, element$: editorElement$(), label$: 'stale-answer', activate_$: async () => {stale$++; return true;}};
        const live$ = {...old$, label$: 'live-answer', activate_$: async () => {
            assert.equal(fixture$.select$(), queryForm$); answered$++; trace$.push('answer'); return true;
        }};
        const button$ = childButton$(fixture$, async () => {
            commands$++; trace$.push('command-start'); current$ = old$;
            query$ = {form$: queryForm$, get_target_$: requested$ => {assert.equal(requested$, answer$); return current$;}};
            await gate$.promise$; trace$.push('command-end'); return true;
        });
        const result$ = (override$ ? pressShowQueryCommand$(fixture$.actor$, undefined, button$, () => query$, answer$, 900) :
            pressShowQueryCommand$(fixture$.actor$, undefined, button$, () => query$, answer$)).then(() => {finished$ = true;});
        await settle$(); await settle$();
        assert.equal(answered$, 1, 'The query is serviced while the ordinary command promise remains pending');
        assert.equal(finished$, false); assert.equal(commands$, 1); assert.equal(stale$, 0);
        assert.deepEqual(trace$, ['command-start', 'answer']);
        assert.deepEqual(fixture$.events$.filter(event$ => event$[0] === 'read'), [['read', override$ ? 900 : 3500]]);
        gate$.resolve$(); await result$;
        assert.deepEqual(trace$, ['command-start', 'answer', 'command-end']);
        assert.equal(fixture$.scopeActive$, false); assert.deepEqual(fixture$.events$.at(-1), ['scope-exit']);
    }
    for (const mode$ of ['no-query', 'command-reject', 'command-refuse', 'answer-refuse', 'answer-reject', 'cancel', 'read-reject', 'missing-live']) {
        const failure$ = new Error(mode$), gate$ = deferred$(), answer$ = {}; let query$, current$, commands$ = 0, answers$ = 0;
        const fixture$ = childActor$({read$: () => {if (mode$ === 'read-reject') throw failure$; if (mode$ === 'missing-live') current$ = undefined;}});
        const target$ = {accessible$: true, element$: editorElement$(), activate_$: async () => {
            answers$++; if (mode$ === 'answer-reject') throw failure$;
            if (mode$ === 'cancel') {fixture$.controller$.abort(failure$); throw failure$;}
            return mode$ !== 'answer-refuse';
        }};
        const button$ = childButton$(fixture$, async () => {
            commands$++;
            if (mode$ === 'command-reject') throw failure$;
            if (['no-query', 'command-refuse'].includes(mode$)) return mode$ !== 'command-refuse';
            current$ = target$; query$ = {form$: {}, get_target_$: requested$ => {assert.equal(requested$, answer$); return current$;}};
            await gate$.promise$; return true;
        });
        const checked$ = assert.rejects(pressShowQueryCommand$(fixture$.actor$, undefined, button$, () => query$, answer$), error$ => {
            if (mode$ === 'no-query') return error$.message === 'The expected owned query did not open';
            if (mode$ === 'command-reject') return error$.cause === failure$;
            if (mode$ === 'command-refuse') return error$.cause?.message === 'Registered activation refused';
            if (mode$ === 'missing-live') return error$ instanceof runtime$.ShowPointerTargetUnavailable$;
            return mode$ === 'answer-refuse' ? error$.message === 'Registered activation refused' : error$ === failure$;
        });
        await checked$; gate$.resolve$(); await settle$();
        assert.equal(commands$, 1);
        assert.equal(answers$, ['answer-refuse', 'answer-reject', 'cancel'].includes(mode$) ? 1 : 0);
        assert.equal(fixture$.scopeActive$, false);
    }
    // The allowed child is used before the command completes, and completion is still awaited after act$.
    {
        const open$ = deferred$(), command$ = deferred$(), acted$ = deferred$(), selected$ = {}, trace$ = [];
        let child$, commands$ = 0, acts$ = 0, finished$ = false;
        const fixture$ = childActor$(), select$ = () => child$;
        const button$ = childButton$(fixture$, async () => {commands$++; trace$.push('command-start'); await open$.promise$; child$ = selected$; await command$.promise$; trace$.push('command-end'); return true;});
        const result$ = pressShowChildCommand$(fixture$.actor$, undefined, button$, select$, async received$ => {
            assert.equal(received$, selected$); assert.equal(fixture$.select$, select$); acts$++; trace$.push('act'); await acted$.promise$; trace$.push('act-end');
        }).then(() => {finished$ = true;});
        await settle$(); assert.equal(commands$, 1); assert.equal(acts$, 0); assert.equal(finished$, false);
        open$.resolve$(); await settle$(); assert.equal(acts$, 1); assert.equal(finished$, false);
        acted$.resolve$(); await settle$(); assert.equal(finished$, false);
        command$.resolve$(); await result$;
        assert.deepEqual(trace$, ['command-start', 'act', 'act-end', 'command-end']);
        assert.equal(commands$, 1); assert.equal(acts$, 1); assert.equal(fixture$.scopeActive$, false);
    }
    for (const mode$ of ['no-child', 'command-reject', 'command-refuse', 'act-reject', 'command-after-act', 'cancel-wait', 'cancel-act']) {
        const failure$ = new Error(mode$), gate$ = deferred$(); let child$, commands$ = 0, acts$ = 0;
        const fixture$ = childActor$({paint$: () => {if (mode$ === 'cancel-wait' && commands$) fixture$.controller$.abort(failure$);}});
        const button$ = childButton$(fixture$, async () => {
            commands$++; if (mode$ === 'command-reject') throw failure$;
            if (['no-child', 'command-refuse'].includes(mode$)) return mode$ !== 'command-refuse';
            if (mode$ !== 'cancel-wait') child$ = {};
            await gate$.promise$; if (mode$ === 'command-after-act') throw failure$; return true;
        });
        const checked$ = assert.rejects(pressShowChildCommand$(fixture$.actor$, undefined, button$, () => child$, async received$ => {
            assert.equal(received$, child$); acts$++;
            if (mode$ === 'act-reject') throw failure$;
            if (mode$ === 'cancel-act') {fixture$.controller$.abort(failure$); throw failure$;}
            gate$.resolve$();
        }), error$ => {
            if (mode$ === 'no-child') return error$.message === 'The expected owned child did not open';
            if (['command-reject', 'command-after-act'].includes(mode$)) return error$.cause === failure$;
            if (mode$ === 'command-refuse') return error$.cause?.message === 'Registered activation refused';
            return error$ === failure$;
        });
        await checked$; gate$.resolve$(); await settle$();
        assert.equal(commands$, 1); assert.equal(acts$, ['act-reject', 'command-after-act', 'cancel-act'].includes(mode$) ? 1 : 0);
        assert.equal(fixture$.scopeActive$, false);
    }
    // Choice may finish editor deactivation before publishing the selected child.
    {
        const deactivated$ = deferred$(), selected$ = {}, trace$ = []; let child$, current$, visible$ = false, opened$ = false, waiting$ = 0, old$ = 0, acts$ = 0, finished$ = false;
        const fixture$ = childActor$({paint$: () => {if (opened$ && ++waiting$ === 3) child$ = selected$;}, beforePress$: () => {current$ = live$;}});
        const node$ = element$(() => visible$ ? visibleRect$() : {left: 100, right: 140, top: 900, bottom: 930}, () => {visible$ = true; trace$.push('reveal');});
        current$ = {accessible$: true, element$: node$, activate_$: async () => {old$++; return true;}};
        const live$ = {...current$, activate_$: async () => {assert.equal(fixture$.scopeActive$, true); trace$.push('choose'); await deactivated$.promise$; trace$.push('deactivated'); opened$ = true; return true;}};
        const result$ = pressShowChildChoice$(fixture$.actor$, {get_choose_$: () => current$}, () => child$, async received$ => {assert.equal(received$, selected$); acts$++; trace$.push('act');}).then(() => {finished$ = true;});
        await settle$(); assert.equal(visible$, true); assert.equal(acts$, 0);
        for (let frame$ = 0; frame$ < 20 && !trace$.includes('choose'); frame$++) await advance$(16);
        assert.deepEqual(trace$, ['reveal', 'choose']); assert.equal(finished$, false); assert.equal(waiting$, 0);
        deactivated$.resolve$(); await result$;
        assert.deepEqual(trace$, ['reveal', 'choose', 'deactivated', 'act']);
        assert.equal(waiting$, 3); assert.equal(acts$, 1); assert.equal(old$, 0); assert.equal(fixture$.scopeActive$, false);
    }
    for (const mode$ of ['missing', 'missing-live', 'refuse', 'reject', 'cancel', 'deadline', 'cancel-wait', 'act-reject']) {
        const failure$ = new Error(mode$); let child$, current$, openedAt$, opens$ = 0, attempts$ = 0, acts$ = 0;
        const fixture$ = childActor$({beforePress$: () => {if (mode$ === 'missing-live') current$ = undefined;}, paint$: () => {if (mode$ === 'cancel-wait' && opens$) fixture$.controller$.abort(failure$);}});
        const press$ = fixture$.actor$.press_$; fixture$.actor$.press_$ = async (...args$) => {attempts$++; return press$(...args$);};
        current$ = mode$ === 'missing' ? undefined : {accessible$: true, element$: editorElement$(), activate_$: async () => {
            opens$++; openedAt$ = time$;
            if (mode$ === 'reject') throw failure$;
            if (mode$ === 'cancel') {fixture$.controller$.abort(failure$); throw failure$;}
            if (mode$ === 'act-reject') child$ = {};
            return mode$ !== 'refuse';
        }};
        await assert.rejects(pressShowChildChoice$(fixture$.actor$, {get_choose_$: () => current$}, () => child$, async received$ => {
            assert.equal(received$, child$); acts$++; throw failure$;
        }), error$ => mode$ === 'missing' ? error$.message === 'The registered Choose button is unavailable' : mode$ === 'missing-live' ? error$ instanceof runtime$.ShowPointerTargetUnavailable$ :
            mode$ === 'refuse' ? error$.message === 'Registered activation refused' : mode$ === 'deadline' ? error$.message === 'The expected choice child did not open' : error$ === failure$);
        assert.equal(attempts$, mode$ === 'missing' ? 0 : 1); assert.equal(opens$, ['missing', 'missing-live'].includes(mode$) ? 0 : 1);
        assert.equal(acts$, mode$ === 'act-reject' ? 1 : 0); assert.equal(fixture$.scopeActive$, false);
        if (mode$ === 'deadline') assert.equal(time$ - openedAt$, 10100);
    }
    assert.equal(pending$.size, 0, 'Query/child helper fixtures leave no scheduled timer');
    // Execute the actual registered enum declaration with a recording metadata fixture.
    {
        class FixtureEnum$ {}
        const registrations$ = [];
        const {show_playback_signal} = compile$('solutions.demo/demo_typeser/shared-ui/playback/tour-runtime.tsx', {
            sys_enum: FixtureEnum$, registerType: (type$, spec$) => {registrations$.push({type$, spec$}); return spec$;},
        }, true, ['show_playback_signal']);
        assert.equal(registrations$.length, 1); assert.equal(registrations$[0].type$, show_playback_signal);
        assert.equal(show_playback_signal.prototype instanceof FixtureEnum$, true);
        assert.equal(show_playback_signal.spec_$, registrations$[0].spec$);
        assert.deepEqual(show_playback_signal.spec_$.staticFieldValues$(), {code$: 2084, description$: 'Form playback control'});
        assert.deepEqual(show_playback_signal.spec_$.values$(), {
            started$: {id$: 1, description$: 'Form owns playback'}, next$: {id$: 2, description$: 'Continue tour'},
            reading$: {id$: 3, description$: 'Reading pause'}, resumed$: {id$: 4, description$: 'Technical action'}, stopped$: {id$: 5, description$: 'Playback stopped'},
        });
    }
    {
        // Only this local EventTarget records listeners; no global browser/runtime replacement.
        class AutostartWindow$ extends EventTarget {
            listeners$ = new Map();
            addEventListener(type$, callback$, options$) {
                if (options$?.signal?.aborted) return;
                super.addEventListener(type$, callback$, options$);
                if (!this.listeners$.has(type$)) this.listeners$.set(type$, new Set());
                this.listeners$.get(type$).add(callback$);
                options$?.signal?.addEventListener('abort', () => this.listeners$.get(type$)?.delete(callback$), {once: true});
            }
            removeEventListener(type$, callback$, options$) {super.removeEventListener(type$, callback$, options$); this.listeners$.get(type$)?.delete(callback$);}
            count$() {return [...this.listeners$.values()].reduce((sum$, values$) => sum$ + values$.size, 0);}
        }
        const window$ = new AutostartWindow$();
        const {installShowAutostart$} = compile$('solutions.demo/demo_typeser/shared-ui/playback/form-playback.tsx', {...host$, window: window$});
    // Actual Home scheduling yields to input even while its data initialization
    // is pending, including accessibility/semantic events without isTrusted.
    for (const scenario$ of ['idle', 'pointerdown', 'keydown', 'input', 'wheel', 'before-ready', 'disposed', 'manual-replay', 'already-started', 'programmatic']) {
        let ready$, starts$ = 0, cancelled$ = 0;
        const countdown$ = [];
        const lifetime$ = new AbortController(), disposals$ = new Set();
        const initialized$ = new Promise(resolve$ => {ready$ = resolve$;});
        const form$ = {parameters$: {manual_replay$: scenario$ === 'manual-replay'}, lifetime_signal_$: lifetime$.signal,
            when_initialized_$: () => initialized$, on_dispose_$: callback$ => {disposals$.add(callback$); return () => disposals$.delete(callback$);},
            show_operation_messages_$: () => assert.fail('An ordinary scheduling transition must not fail')};
        installShowAutostart$(form$, {has_started_$: () => scenario$ === 'already-started', start_$: async () => {starts$++;}}, {countdown_$: seconds$ => countdown$.push(seconds$), cancelled_$: () => {cancelled$++;}});
        const input$ = type$ => {const event$ = new Event(type$); Object.defineProperty(event$, 'isTrusted', {value: true}); window$.dispatchEvent(event$);};
        if (scenario$ === 'before-ready') input$('pointerdown');
        ready$(); await settle$();
        if (scenario$ === 'idle') {
            for (let second$ = 0; second$ < 4; second$++) await advance$(1000);
            assert.deepEqual(countdown$, [5,4,3,2,1]);
            await advance$(999);
        } else await advance$(4999);
        assert.equal(starts$, 0);
        if (['pointerdown','keydown','input','wheel'].includes(scenario$)) input$(scenario$);
        if (scenario$ === 'programmatic') window$.dispatchEvent(new Event('input'));
        if (scenario$ === 'disposed') {lifetime$.abort(); for (const dispose$ of disposals$) dispose$();}
        await advance$(1);
        assert.equal(starts$, scenario$ === 'idle' ? 1 : 0, scenario$);
        if (scenario$ === 'idle') assert.deepEqual(countdown$, [5,4,3,2,1,0]);
        if (['pointerdown','keydown','input','wheel','programmatic','before-ready'].includes(scenario$)) assert.equal(cancelled$, 1, 'Input publishes paused exactly once');
        assert.equal(pending$.size, 0, 'Cancelled starts leave no pending timer');
        assert.equal(disposals$.size, 0, 'A completed/cancelled schedule releases its disposal callback');
    }
        assert.equal(window$.count$(), 0, 'All original autostart scenarios release their input listeners');
        // Initialization owns the start of the five-second clock, even if readiness is delayed.
        {
            const initialized$ = deferred$(), started$ = deferred$(), lifetime$ = new AbortController(), disposals$ = new Set(), countdown$ = [];
            let starts$ = 0, cancelled$ = 0;
            const form$ = {parameters$: {}, lifetime_signal_$: lifetime$.signal, when_initialized_$: () => initialized$.promise$,
                on_dispose_$: callback$ => {disposals$.add(callback$); return () => disposals$.delete(callback$);}, show_operation_messages_$: () => assert.fail('Successful start must not report an error')};
            installShowAutostart$(form$, {has_started_$: () => false, start_$: async () => {
                assert.equal(window$.count$(), 0, 'Input listeners are removed before controller start'); starts$++; await started$.promise$;
            }}, {countdown_$: seconds$ => countdown$.push(seconds$), cancelled_$: () => {cancelled$++;}});
            assert.equal(window$.count$(), 4); await advance$(20000);
            assert.deepEqual(countdown$, []); assert.equal(starts$, 0); assert.equal(pending$.size, 0);
            initialized$.resolve$(); await settle$(); assert.deepEqual(countdown$, [5]);
            await advance$(4999); assert.equal(starts$, 0); await advance$(1); assert.equal(starts$, 1);
            for (const type$ of ['pointerdown', 'keydown', 'input', 'wheel']) window$.dispatchEvent(new Event(type$));
            await advance$(10000); assert.equal(starts$, 1); assert.equal(cancelled$, 0);
            started$.resolve$(); await settle$();
            assert.equal(disposals$.size, 0); assert.equal(window$.count$(), 0); assert.equal(pending$.size, 0);
        }
        for (const mode$ of ['initialization', 'start', 'disposed-initialization', 'disposed-start']) {
            const failure$ = new Error(mode$), initialized$ = deferred$(), started$ = deferred$(), lifetime$ = new AbortController(), disposals$ = new Set(), messages$ = [];
            let starts$ = 0;
            const form$ = {parameters$: {}, lifetime_signal_$: lifetime$.signal, when_initialized_$: () => initialized$.promise$,
                on_dispose_$: callback$ => {disposals$.add(callback$); return () => disposals$.delete(callback$);}, show_operation_messages_$: items$ => messages$.push(items$)};
            installShowAutostart$(form$, {has_started_$: () => false, start_$: async () => {starts$++; assert.equal(window$.count$(), 0); await started$.promise$;}});
            if (mode$.endsWith('start')) {initialized$.resolve$(); await settle$(); await advance$(5000); assert.equal(starts$, 1);}
            if (mode$.startsWith('disposed-')) {lifetime$.abort(); for (const callback$ of [...disposals$]) callback$();}
            if (mode$.endsWith('initialization')) initialized$.reject$(failure$); else started$.reject$(failure$);
            await settle$();
            assert.deepEqual(messages$, mode$.startsWith('disposed-') ? [] : [[{text$: String(failure$), level$: 'error'}]]);
            assert.equal(starts$, mode$.endsWith('start') ? 1 : 0);
            assert.equal(window$.count$(), 0); assert.equal(disposals$.size, 0); assert.equal(pending$.size, 0);
        }
        for (const type$ of ['pointerdown', 'keydown', 'input', 'wheel']) {
            const initialized$ = deferred$(), lifetime$ = new AbortController(), disposals$ = new Set(); let starts$ = 0, cancelled$ = 0;
            const form$ = {parameters$: {}, lifetime_signal_$: lifetime$.signal, when_initialized_$: () => initialized$.promise$,
                on_dispose_$: callback$ => {disposals$.add(callback$); return () => disposals$.delete(callback$);}, show_operation_messages_$: () => assert.fail('Input cancellation must not report an error')};
            installShowAutostart$(form$, {has_started_$: () => false, start_$: async () => {starts$++;}}, {cancelled_$: () => {cancelled$++;}});
            initialized$.resolve$(); await settle$(); window$.dispatchEvent(new Event(type$)); window$.dispatchEvent(new Event(type$)); await advance$(5000);
            assert.equal(starts$, 0); assert.equal(cancelled$, 1); assert.equal(window$.count$(), 0); assert.equal(disposals$.size, 0); assert.equal(pending$.size, 0);
        }
    }
    assert.equal(pending$.size, 0, 'Autostart fixtures leave no scheduled timer');
    // Real source declarations execute with recording metadata bases, without full materialization.
    {
        class FixtureEnum$ {}
        const registrations$ = [];
        const {show_tour_play_state, show_playback_signal} = compile$('solutions.demo/demo_typeser/shared-ui/playback/tour-runtime.tsx', {
            sys_enum: FixtureEnum$, registerType: (type$, spec$) => {registrations$.push({type$, spec$}); return spec$;},
        }, true, ['show_tour_play_state', 'show_playback_signal']);
        assert.deepEqual(registrations$.map(value$ => value$.type$), [show_tour_play_state, show_playback_signal]);
        assert.notEqual(show_tour_play_state, show_playback_signal);
        assert.equal(show_tour_play_state.prototype instanceof FixtureEnum$, true);
        assert.equal(show_tour_play_state.spec_$, registrations$[0].spec$);
        assert.deepEqual(show_tour_play_state.spec_$.staticFieldValues$(), {code$: 2081, description$: 'Tour playback'});
        assert.deepEqual(show_tour_play_state.spec_$.values$(), {
            paused$: {id$: 1, description$: 'Paused'}, playing$: {id$: 2, description$: 'Playing'}, stopped$: {id$: 3, description$: 'Stopped'},
        });
    }
    // Transpile actual TSX declarations and use React's createElement; no copied render implementation.
    const compileJsxDeclaration$ = (path$, name$, dependencies$ = {}) => {
        const source$ = readFileSync(path$, 'utf8');
        const declaration$ = parse(source$, {sourceType: 'module', plugins: ['typescript', 'jsx']}).program.body
            .find(node$ => node$.type === 'ExportNamedDeclaration' && node$.declaration?.id?.name === name$)?.declaration;
        assert.ok(declaration$, 'The requested real declaration must exist');
        // TypeScript 7 exposes no transpileModule. Emit this isolated declaration through its CLI.
        // The real project receives a separate full --noEmit check; noCheck here only erases fixture types.
        const root$ = realpathSync(process.cwd()), local$ = resolve(root$, '.local');
        if (!existsSync(local$)) mkdirSync(local$);
        const confined$ = path$ => {
            const rel$ = relative(root$, path$);
            assert.ok(rel$ && !rel$.startsWith('..') && !isAbsolute(rel$));
            for (let current$ = existsSync(path$) ? path$ : dirname(path$);; current$ = dirname(current$)) {
                assert.equal(lstatSync(current$).isSymbolicLink(), false);
                assert.equal(realpathSync(current$).toLowerCase(), current$.toLowerCase());
                if (current$ === root$) break;
            }
            return path$;
        };
        confined$(local$);
        const temporary$ = confined$(mkdtempSync(resolve(local$, 'check-demo-form-playback-')));
        const fragment$ = resolve(temporary$, 'declaration.tsx'), config$ = resolve(temporary$, 'tsconfig.json');
        const outputDirectory$ = resolve(temporary$, 'out'), output$ = resolve(outputDirectory$, 'declaration.js');
        try {
            writeFileSync(confined$(fragment$), source$.slice(declaration$.start, declaration$.end), {flag: 'wx'});
            writeFileSync(confined$(config$), JSON.stringify({files: ['declaration.tsx'], compilerOptions: {
                target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', moduleDetection: 'legacy',
                jsx: 'react', jsxFactory: 'createElement', lib: ['ES2022', 'DOM'], noCheck: true, types: [],
                incremental: false, declaration: false, sourceMap: false, outDir: './out',
            }}), {flag: 'wx'});
            const compiled$ = spawnSync(process.execPath, [resolve(root$, 'node_modules/typescript/bin/tsc'), '--project', config$], {
                cwd: root$, encoding: 'utf8', windowsHide: true,
            });
            assert.equal(compiled$.status, 0, compiled$.error?.message ?? compiled$.stdout + compiled$.stderr);
            const emitted$ = readFileSync(confined$(output$), 'utf8'), bindings$ = {createElement, ...dependencies$};
            return new Function(...Object.keys(bindings$), emitted$ + `\nreturn ${name$};`)(...Object.values(bindings$));
        } finally {
            // Delete only these known, newly created fixture files and empty directories.
            for (const path$ of [output$, fragment$, config$]) if (existsSync(path$)) unlinkSync(confined$(path$));
            if (existsSync(outputDirectory$)) rmdirSync(confined$(outputDirectory$));
            rmdirSync(confined$(temporary$));
        }
    };
    {
        const registrations$ = [], baseContent$ = createElement('em', {title: 'base'}, 'status text'); let baseRenders$ = 0;
        class FixtureDecoration$ {render$() {baseRenders$++; return baseContent$;}}
        const actualCover$ = compileJsxDeclaration$('solutions.demo/demo_typeser/shared-ui/playback/playback-cover.tsx', 'ShowPlaybackCover$');
        const Status$ = compileJsxDeclaration$('solutions.demo/demo_typeser/shared-ui/playback/form-playback.tsx', 'show_ui_playback_status', {
            Decoration: FixtureDecoration$, ShowPlaybackCover$: actualCover$,
            registerType: (type$, spec$) => {registrations$.push({type$, spec$}); return spec$;},
        });
        assert.equal(actualCover$.name, 'ShowPlaybackCover$');
        assert.equal(registrations$.length, 1); assert.equal(registrations$[0].type$, Status$);
        assert.equal(Status$.spec_$, registrations$[0].spec$);
        assert.deepEqual(Status$.spec_$.staticFieldValues$(), {code$: 2085, description$: 'Form playback status'});
        const status$ = new Status$();
        assert.equal(status$ instanceof FixtureDecoration$, true);
        const props$ = Object.freeze({
            subscribe$: () => () => {}, active$: () => true, owned_event_$: () => false, allowed_event_$: () => false,
            stop$: () => {}, stop_context_$: () => 'fixture', next_action_$: () => {}, begin_space_$: () => {}, space_tail_$: () => false,
            mounted$: () => {}, capture_focus_$: () => () => {}, subscribe_pointer_$: () => () => {}, preserve_cursor_$: true,
        });
        status$.cover_props_$ = props$;
        const element$ = status$.render$(), [label$, cover$] = element$.props.children;
        assert.equal(element$.type, 'div');
        assert.deepEqual(element$.props.style, {display: 'flex', alignItems: 'center', minWidth: 0, minHeight: 40});
        assert.equal(label$.type, 'span'); assert.deepEqual(label$.props.style, {flex: 1, minWidth: 0});
        assert.equal(label$.props.children, baseContent$); assert.equal(baseRenders$, 1);
        assert.equal(cover$.type, actualCover$);
        assert.deepEqual(Object.keys(cover$.props), Object.keys(props$));
        for (const [name$, value$] of Object.entries(props$)) assert.equal(cover$.props[name$], value$);
        assert.equal(status$.cover_props_$, props$);
        const nextProps$ = {...props$, active$: () => false, preserve_cursor_$: false}; status$.cover_props_$ = nextProps$;
        const nextCover$ = status$.render$().props.children[1];
        assert.equal(nextCover$.type, actualCover$); assert.equal(nextCover$.props.active$, nextProps$.active$);
        assert.equal(nextCover$.props.preserve_cursor_$, false); assert.equal(baseRenders$, 2);
    }
    // Actual track metadata remains standalone; retired ID 1 is readable and never reused.
    {
        class FixtureEnum$ {}
        const registrations$ = [];
        const {show_tour_track, show_tour_play_state, show_playback_signal} = compile$('solutions.demo/demo_typeser/shared-ui/playback/tour-runtime.tsx', {
            sys_enum: FixtureEnum$, registerType: (type$, spec$) => {registrations$.push({type$, spec$}); return spec$;},
        }, true, ['show_tour_track', 'show_tour_play_state', 'show_playback_signal']);
        assert.deepEqual(registrations$.map(value$ => value$.type$), [show_tour_track, show_tour_play_state, show_playback_signal]);
        assert.equal(show_tour_track.prototype instanceof FixtureEnum$, true);
        assert.equal(show_tour_track.spec_$, registrations$[0].spec$);
        assert.notEqual(show_tour_track, show_tour_play_state); assert.notEqual(show_tour_track, show_playback_signal);
        assert.deepEqual(show_tour_track.spec_$.staticFieldValues$(), {code$: 2080, description$: 'Tour track'});
        const values$ = show_tour_track.spec_$.values$();
        assert.deepEqual(values$, {
            quick$: {id$: 1, description$: 'Quick tour'}, product$: {id$: 2, description$: 'Design & Usability'},
            engineering$: {id$: 3, description$: 'Engineering tour'}, modernization$: {id$: 4, description$: 'Modernization story'},
            free$: {id$: 5, description$: 'Explore freely'}, solutions$: {id$: 6, description$: 'Problems & Solutions'},
            ai_integration$: {id$: 7, description$: 'AI Integration'},
        });
        assert.equal(values$.quick$.id$, 1, 'The retired Quick tour identity remains readable');
        assert.equal(Object.entries(values$).filter(([name$, value$]) => name$ !== 'quick$' && value$.id$ === 1).length, 0);
        assert.equal(new Set(Object.values(values$).map(value$ => value$.id$)).size, 7);
        const source$ = readFileSync('solutions.demo/demo_typeser/shared-ui/playback/tour-runtime.tsx', 'utf8');
        const declaration$ = parse(source$, {sourceType: 'module', plugins: ['typescript', 'jsx']}).program.body
            .find(node$ => node$.type === 'ExportNamedDeclaration' && node$.declaration?.id?.name === 'show_tour_track');
        assert.ok(source$.slice(declaration$.start, declaration$.end).includes('/** Retired ID 1 remains readable; route boundaries map it to solutions$. Never reuse it. */'));
    }
    console.log("PASS isolated playback: prior helper/autostart/status checks and exact standalone track registration/values/retired ID/source order; no materialization or routing");
}

main$().catch(error$ => { console.error(error$); process.exitCode = 1; });
