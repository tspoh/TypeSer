import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {parse} from "@babel/parser";

async function main$() {
    const compile$ = (path$, imports$ = {}, bindings$ = {}) => {
        const source$ = readFileSync(path$, "utf8");
        const functions$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
            .filter(node$ => node$.type === "ExportNamedDeclaration" && node$.declaration?.type === "FunctionDeclaration")
            .map(node$ => node$.declaration);
        const classes$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
            .filter(node$ => node$.type === "ExportNamedDeclaration" && node$.declaration?.type === "ClassDeclaration").map(node$ => node$.declaration);
        const bodies$ = functions$.map(node$ => {
            // The cover's JSX is visual only. Execute its actual lifecycle/input handlers.
            const hasJsx$ = node$ => node$ && typeof node$ === "object" && (
                node$.type === "JSXElement" || node$.type === "JSXFragment" ||
                Object.values(node$).some(value$ => Array.isArray(value$) ? value$.some(hasJsx$) : hasJsx$(value$))
            );
            const return$ = node$.body.body.find(statement$ => statement$.type === "ReturnStatement" && statement$.argument?.type === "ConditionalExpression" && hasJsx$(statement$.argument));
            return return$ ? source$.slice(node$.start, return$.start) + "return null; }" : source$.slice(node$.start, node$.end);
        });
        const dependencies$ = {...Object.assign({}, ...Object.values(imports$)), ...bindings$};
        return new Function(...Object.keys(dependencies$), stripTypeScriptTypes(classes$.map(node$ => source$.slice(node$.start, node$.end)).join("\n") + "\n" + bodies$.join("\n")) + `\nreturn {${[...functions$, ...classes$].map(node$ => node$.id.name).join(",")}};`)(...Object.values(dependencies$));
    };
    let tick$ = 0;
    let nextTimer$ = 0;
    const timers$ = new Map();
    const advance$ = async milliseconds$ => {
        tick$ += milliseconds$;
        for (const [id$, timer$] of [...timers$]) if (timer$.at$ <= tick$) { timers$.delete(id$); timer$.action$(); }
        await Promise.resolve(); await Promise.resolve();
    };
    const runtime$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/playback.ts", {}, {
        setTimeout: (action$, milliseconds$) => { const id$ = ++nextTimer$; timers$.set(id$, {action$, at$: tick$ + milliseconds$}); return id$; },
        clearTimeout: id$ => timers$.delete(id$),
        requestAnimationFrame: action$ => { const id$ = ++nextTimer$; timers$.set(id$, {action$, at$: tick$ + 16}); return id$; },
        cancelAnimationFrame: id$ => timers$.delete(id$),
        performance: {now: () => tick$},
    });
    const controller$ = new AbortController();
    let waited$ = false;
    const wait$ = runtime$.waitShowPlayback$(9000, controller$.signal).then(() => { waited$ = true; });
    await advance$(8999); assert.equal(waited$, false);
    await advance$(1); await wait$; assert.equal(waited$, true);
    const aborted$ = new AbortController();
    const cancelled$ = runtime$.waitShowPlayback$(9000, aborted$.signal);
    aborted$.abort(new DOMException("Stopped", "AbortError"));
    await assert.rejects(cancelled$, {name: "AbortError"}); assert.equal(timers$.size, 0);
    await assert.rejects(runtime$.waitShowPlayback$(1, aborted$.signal), {name: "AbortError"});
    let painted$ = false;
    const paint$ = runtime$.paintShowPlayback$(controller$.signal).then(() => { painted$ = true; });
    await advance$(16); assert.equal(painted$, false);
    await advance$(16); await paint$; assert.equal(painted$, true);
    const paintAbort$ = new AbortController();
    const cancelledPaint$ = runtime$.paintShowPlayback$(paintAbort$.signal);
    paintAbort$.abort(new DOMException("Closed", "AbortError"));
    await assert.rejects(cancelledPaint$, {name: "AbortError"}); assert.equal(timers$.size, 0);
    for (const count$ of [5, 14]) {
        let page$ = 0;
        let completed$ = 0;
        const driver$ = runtime$.driveShowPlayback$(async () => {
            await runtime$.waitShowPlayback$(9000, controller$.signal);
            if (page$ === count$ - 1) return false;
            page$++; return true;
        }, () => true, () => { completed$++; });
        for (let index$ = 0; index$ < count$; index$++) {
            await advance$(8999); assert.equal(page$, index$); assert.equal(completed$, 0);
            await advance$(1);
        }
        assert.equal(await driver$, true); assert.equal(completed$, 1); assert.equal(page$, count$ - 1);
    }
    let valid$ = true;
    let finish$;
    let lateNext$ = 0;
    const late$ = runtime$.driveShowPlayback$(() => new Promise(resolve$ => { finish$ = resolve$; }), () => valid$, () => { lateNext$++; });
    valid$ = false; finish$(false);
    assert.equal(await late$, false); assert.equal(lateNext$, 0);
    await assert.rejects(runtime$.driveShowPlayback$(async () => { throw new Error("Image failed"); }, () => true, () => { lateNext$++; }), /Image failed/);
    assert.equal(lateNext$, 0);
    let point$ = {x$: 0, y$: 0, pressed$: false};
    let destination$ = {x$: 100, y$: 60};
    const moving$ = runtime$.moveShowPointer$(point$, () => destination$, value$ => { point$ = value$; }, controller$.signal);
    await advance$(220); assert.ok(point$.x$ > 0 && point$.x$ < 100);
    destination$ = {x$: 180, y$: 80};
    await advance$(220); await moving$; assert.equal(point$.x$, 180); assert.equal(point$.y$, 80);
    const travelAbort$ = new AbortController();
    const travel$ = runtime$.moveShowPointer$(point$, () => ({x$: 300, y$: 200}), value$ => { point$ = value$; }, travelAbort$.signal);
    await advance$(50); const cancelledPoint$ = {...point$};
    travelAbort$.abort(new DOMException("Stopped during travel", "AbortError"));
    await assert.rejects(travel$, {name: "AbortError"}); await advance$(1000);
    assert.deepEqual(point$, cancelledPoint$); assert.equal(timers$.size, 0);
    const missing$ = runtime$.moveShowPointer$(point$, () => undefined, () => { throw new Error("Unavailable target must not render"); }, controller$.signal);
    await advance$(16); await assert.rejects(missing$, runtime$.ShowPointerTargetUnavailable$); assert.equal(timers$.size, 0);

    // Execute the real scroll animation against measured boundaries, including a mid-scroll resize.
    const viewport$ = {parentElement: null, clientTop: 1, clientHeight: 400, scrollHeight: 2000, scrollTop: 0,
        getBoundingClientRect: () => ({top: 120})};
    const article$ = {parentElement: viewport$, isConnected: true};
    const tail$ = {isConnected: true, style: {}};
    let visualOffset$ = 600;
    let visualHeight$ = 80;
    const visual$ = {isConnected: true, getBoundingClientRect: () => ({top: 121 + visualOffset$ - viewport$.scrollTop, bottom: 121 + visualOffset$ + visualHeight$ - viewport$.scrollTop, height: visualHeight$})};
    const readingWindow$ = {innerHeight: 900};
    const reading$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/playback.ts", {}, {
        getComputedStyle: () => ({overflowY: "auto"}), window: readingWindow$,
        requestAnimationFrame: action$ => { const id$ = ++nextTimer$; timers$.set(id$, {action$, at$: tick$ + 16}); return id$; },
        cancelAnimationFrame: id$ => timers$.delete(id$), performance: {now: () => tick$},
    });
    const scrolling$ = reading$.scrollShowReading$(article$, () => visual$, tail$, controller$.signal);
    await advance$(300); assert.ok(viewport$.scrollTop > 0 && viewport$.scrollTop < 600);
    viewport$.clientHeight = 260; visualOffset$ = 720;
    await advance$(300); await scrolling$;
    assert.equal(viewport$.scrollTop, 540); assert.equal(tail$.style.height, "260px");
    const alreadyVisible$ = reading$.scrollShowReading$(article$, () => visual$, tail$, controller$.signal);
    await advance$(600); await alreadyVisible$; assert.equal(viewport$.scrollTop, 540);
    const growingGroup$ = {parentElement: viewport$, clientHeight: 1600, scrollHeight: 1600};
    article$.parentElement = growingGroup$;
    const outerViewport$ = reading$.scrollShowReading$(article$, () => visual$, tail$, controller$.signal);
    await advance$(600); await outerViewport$; assert.equal(viewport$.scrollTop, 540);
    article$.parentElement = viewport$;
    visualHeight$ = 500;
    const tallImage$ = reading$.scrollShowReading$(article$, () => visual$, tail$, controller$.signal, true);
    await advance$(600); await tallImage$; assert.equal(viewport$.scrollTop, 720);
    readingWindow$.innerHeight = 350; viewport$.scrollTop = 0; visualOffset$ = 350; visualHeight$ = 20;
    const summaryClearance$ = reading$.scrollShowReading$(article$, () => visual$, tail$, controller$.signal, false, 42);
    await advance$(600); await summaryClearance$;
    assert.equal(visual$.getBoundingClientRect().bottom, 308);
    readingWindow$.innerHeight = 900;
    const scrollAbort$ = new AbortController(); visualOffset$ = 1000;
    const cancelledScroll$ = reading$.scrollShowReading$(article$, () => visual$, tail$, scrollAbort$.signal);
    await advance$(100); const stoppedScroll$ = viewport$.scrollTop;
    scrollAbort$.abort(new DOMException("Stopped during scroll", "AbortError"));
    await assert.rejects(cancelledScroll$, {name: "AbortError"}); await advance$(1000);
    assert.equal(viewport$.scrollTop, stoppedScroll$); assert.equal(timers$.size, 0);
    visual$.isConnected = false;
    const disposedScroll$ = reading$.scrollShowReading$(article$, () => visual$, tail$, controller$.signal);
    await advance$(16); await assert.rejects(disposedScroll$, /disposed/); assert.equal(timers$.size, 0);

    // Execute the real cover handlers with isolated page boundaries, including gesture tails.
    const window$ = new EventTarget();
    const document$ = new EventTarget();
    document$.activeElement = null;
    let cleanup$;
    const effects$ = [];
    const diagnostics$ = [];
    let pointerSubscriptions$ = 0;
    let activeSubscriptions$ = 0;
    let running$ = false;
    let stopped$ = 0;
    let mounted$ = 0;
    let ownedClick$ = false;
    let allowedInput$ = false;
    let continued$ = 0;
    let headerSpaceHeld$ = false;
    class Element$ extends EventTarget { tagName = "BUTTON"; parentElement = null; isContentEditable = false; getAttribute() { return null; } }
    class MouseEvent$ extends Event {
        constructor(type$, init$ = {}) {
            super(type$, init$);
            this.clientX = init$.clientX ?? 0; this.clientY = init$.clientY ?? 0;
            this.button = init$.button ?? 0; this.detail = init$.detail ?? 0;
        }
    }
    class WheelEvent$ extends MouseEvent$ {
        constructor(type$, init$ = {}) {
            super(type$, init$);
            this.deltaX = init$.deltaX ?? 0; this.deltaY = init$.deltaY ?? 0; this.deltaMode = init$.deltaMode ?? 0;
        }
    }
    class KeyboardEvent$ extends Event {
        constructor(type$, init$ = {}) {
            super(type$, init$);
            Object.assign(this, {code: init$.code ?? "", repeat: init$.repeat ?? false,
                altKey: init$.altKey ?? false, ctrlKey: init$.ctrlKey ?? false, metaKey: init$.metaKey ?? false,
                shiftKey: init$.shiftKey ?? false, isComposing: init$.isComposing ?? false});
        }
    }
    Object.setPrototypeOf(window$, Element$.prototype);
    window$.tagName = "BUTTON";
    const cover$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/playback-cover.tsx", {
        react: {useEffect: effect$ => {
            effects$.push(effect$());
            cleanup$ = () => { for (const effectCleanup$ of effects$.splice(0)) effectCleanup$?.(); };
        }, useState: () => [false, () => {}]},
        "react-dom": {createPortal: value$ => value$},
        "react/jsx-runtime": {jsx: () => null, jsxs: () => null},
    }, {window: window$, document: document$, Element: Element$, HTMLElement: Element$,
        MouseEvent: MouseEvent$, WheelEvent: WheelEvent$, KeyboardEvent: KeyboardEvent$, Date: {now: () => tick$},
        console: {...console, warn: (message$, diagnostic$) => { diagnostics$.push({message$, detail$: JSON.parse(diagnostic$)}); console.warn(message$, diagnostic$); }}});
    const coverProps$ = {active$: () => running$, next_action_$: () => { continued$++; }, begin_space_$: () => { headerSpaceHeld$ = true; }, space_tail_$: event$ => { if (!headerSpaceHeld$ || event$.code !== "Space") return false; if (event$.type === "keyup") headerSpaceHeld$ = false; return true; }, allowed_event_$: () => allowedInput$, owned_event_$: event$ => ownedClick$ && event$.type === "click" && event$.target === window$ && !event$.isTrusted, stop$: () => { if (running$) { running$ = false; stopped$++; } }, mounted$: () => { mounted$++; }, subscribe$: changed$ => { activeSubscriptions$++; changed$(false); return () => { activeSubscriptions$--; }; }, subscribe_pointer_$: changed$ => { pointerSubscriptions$++; changed$(undefined); return () => { pointerSubscriptions$--; }; }};
    cover$.ShowPlaybackCover$(coverProps$);
    assert.equal(mounted$, 1);
    assert.equal(pointerSubscriptions$, 1); assert.equal(activeSubscriptions$, 1);
    const event$ = name$ => {
        const EventType$ = name$ === "wheel" ? WheelEvent$ : name$.startsWith("key") ? KeyboardEvent$
            : ["pointerdown", "pointerup", "click", "contextmenu"].includes(name$) ? MouseEvent$ : Event;
        const result$ = new EventType$(name$, {cancelable: true, clientX: 12, clientY: 34, detail: 1, deltaY: 9, code: "KeyA"});
        window$.dispatchEvent(result$); return result$.defaultPrevented;
    };
    const space$ = (type$, fields$ = {}) => { const result$ = new KeyboardEvent$(type$, {cancelable: true, code: "Space", ...fields$}); window$.dispatchEvent(result$); return result$.defaultPrevented; };
    running$ = true;
    assert.equal(space$("keydown"), true); assert.equal(continued$, 1); assert.equal(running$, true);
    assert.equal(space$("keydown", {repeat: true}), true); assert.equal(continued$, 1);
    assert.equal(space$("keyup"), true); assert.equal(running$, true);
    allowedInput$ = true;
    assert.equal(space$("keydown"), true); assert.equal(continued$, 2); // Header button never activates twice.
    assert.equal(space$("keyup"), true);
    window$.tagName = "INPUT";
    assert.equal(space$("keydown"), false); assert.equal(space$("keyup"), false); assert.equal(continued$, 2);
    allowedInput$ = false; // Scenario-focused editor is outside the permitted control surface.
    assert.equal(space$("keydown"), true); assert.equal(continued$, 3); assert.equal(space$("keyup"), true);
    running$ = false;
    assert.equal(space$("keydown"), false); assert.equal(space$("keyup"), false); assert.equal(continued$, 3);
    window$.tagName = "BUTTON";
    running$ = true;
    assert.equal(space$("keydown"), true); const dispatchedBeforeHandoff$ = continued$;
    cleanup$(); cover$.ShowPlaybackCover$(coverProps$); // The last dwell opened a fresh successor before keyup.
    assert.equal(space$("keydown", {repeat: true}), true); assert.equal(continued$, dispatchedBeforeHandoff$);
    assert.equal(space$("keyup"), true); assert.equal(running$, true);
    for (const name$ of ["pointerdown", "keydown", "wheel"]) {
        running$ = true; const before$ = stopped$;
        assert.equal(event$(name$), true); assert.equal(stopped$, before$ + 1); assert.equal(running$, false);
        if (name$ !== "wheel") { assert.equal(event$("click"), true); assert.equal(event$("contextmenu"), true); }
        assert.equal(event$("pointerdown"), false); assert.equal(event$("click"), false);
    }
    running$ = true; ownedClick$ = true;
    assert.equal(event$("click"), false); assert.equal(running$, true);
    assert.equal(event$("pointerdown"), true); assert.equal(running$, false);
    running$ = true; allowedInput$ = true;
    assert.equal(event$("keydown"), false);
    allowedInput$ = false; // Enter closed the permitted portal before keyup.
    assert.equal(event$("click"), false); // Native Enter click precedes its keyup.
    assert.equal(event$("keyup"), false); assert.equal(running$, true);
    assert.equal(event$("keydown"), true); assert.equal(running$, false);
    running$ = true; allowedInput$ = true;
    assert.equal(event$("pointerdown"), false);
    allowedInput$ = false; // The header action disposed its own occurrence.
    assert.equal(event$("pointerup"), false); assert.equal(event$("click"), false); assert.equal(running$, true);
    assert.equal(event$("pointerdown"), true); assert.equal(running$, false);
    ownedClick$ = false; running$ = true;
    assert.equal(event$("pointerdown"), true); assert.equal(running$, false);
    running$ = true; assert.equal(event$("pointermove"), false); assert.equal(event$("resize"), false); assert.equal(running$, true);
    window$.dispatchEvent(new Event("blur")); assert.equal(running$, false);
    running$ = true; document$.hidden = true; document$.dispatchEvent(new Event("visibilitychange")); assert.equal(running$, false);
    cleanup$(); running$ = true; assert.equal(event$("keydown"), false); assert.equal(running$, true);
    assert.equal(pointerSubscriptions$, 0); assert.equal(activeSubscriptions$, 0); assert.equal(effects$.length, 0);
    const stoppedBeforeCleanupChecks$ = stopped$;
    for (const name$ of ["pointerdown", "pointerup", "click", "contextmenu", "keyup", "wheel", "touchmove"]) assert.equal(event$(name$), false);
    window$.dispatchEvent(new Event("blur")); document$.dispatchEvent(new Event("visibilitychange"));
    assert.equal(stopped$, stoppedBeforeCleanupChecks$); assert.equal(running$, true); assert.equal(timers$.size, 0);
    assert.ok(diagnostics$.every(value$ => value$.message$ === "Demo playback interrupted"));
    assert.ok(diagnostics$.some(value$ => value$.detail$.target?.tag === "BUTTON" && value$.detail$.pointer?.x === 12));
    assert.ok(diagnostics$.some(value$ => value$.detail$.wheel?.y === 9));
    assert.ok(diagnostics$.some(value$ => value$.detail$.keyboard?.code === "KeyA"));

    // Presentation preference uses only this local storage fixture, never user settings.
    const preferenceKey$ = "typeser:hide-navigation-guide:v1";
    const stored$ = new Map([["unrelated-fixture", "keep"]]);
    const storageCalls$ = [];
    let storageAccessError$;
    let storageReadError$;
    let storageWriteError$;
    let storageRemoveError$;
    const storage$ = {
        getItem(key$) { storageCalls$.push(["get", key$]); if (storageReadError$) throw storageReadError$; return stored$.get(key$) ?? null; },
        setItem(key$, value$) { storageCalls$.push(["set", key$, value$]); if (storageWriteError$) throw storageWriteError$; stored$.set(key$, value$); },
        removeItem(key$) { storageCalls$.push(["remove", key$]); if (storageRemoveError$) throw storageRemoveError$; stored$.delete(key$); },
    };
    const preferenceWindow$ = {get localStorage() { if (storageAccessError$) throw storageAccessError$; return storage$; }};
    const preference$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/guide-preference.ts", {}, {window: preferenceWindow$});
    assert.equal(preference$.readGuideSkipped$(), false);
    assert.deepEqual(storageCalls$.at(-1), ["get", preferenceKey$]);
    preference$.writeGuideSkipped$(true);
    assert.deepEqual(storageCalls$.at(-1), ["set", preferenceKey$, "1"]);
    assert.equal(stored$.get(preferenceKey$), "1");
    assert.equal(preference$.readGuideSkipped$(), true);
    preference$.writeGuideSkipped$(false);
    assert.deepEqual(storageCalls$.at(-1), ["remove", preferenceKey$]);
    assert.equal(stored$.has(preferenceKey$), false);
    assert.equal(preference$.readGuideSkipped$(), false);
    assert.equal(stored$.get("unrelated-fixture"), "keep");
    for (const value$ of ["true", "0", "", "01"]) {
        stored$.set(preferenceKey$, value$);
        assert.equal(preference$.readGuideSkipped$(), false);
    }
    stored$.set(preferenceKey$, "1");
    assert.equal(preference$.readGuideSkipped$(), true);
    stored$.delete(preferenceKey$);
    assert.equal(preference$.readGuideSkipped$(), false);
    storageAccessError$ = new Error("Storage unavailable in fixture");
    assert.equal(preference$.readGuideSkipped$(), false);
    assert.throws(() => preference$.writeGuideSkipped$(true), error$ => error$ === storageAccessError$);
    assert.throws(() => preference$.writeGuideSkipped$(false), error$ => error$ === storageAccessError$);
    storageAccessError$ = undefined;
    storageReadError$ = new Error("Storage read refused in fixture");
    assert.equal(preference$.readGuideSkipped$(), false);
    storageReadError$ = undefined;
    storageWriteError$ = new Error("Storage write refused in fixture");
    assert.throws(() => preference$.writeGuideSkipped$(true), error$ => error$ === storageWriteError$);
    assert.equal(stored$.has(preferenceKey$), false);
    storageWriteError$ = undefined;
    preference$.writeGuideSkipped$(true);
    storageRemoveError$ = new Error("Storage remove refused in fixture");
    assert.throws(() => preference$.writeGuideSkipped$(false), error$ => error$ === storageRemoveError$);
    assert.equal(stored$.get(preferenceKey$), "1");

    // URL parsing is bound explicitly; changing href must affect the next default read.
    const readingLocation$ = {href: "https://playback.invalid/"};
    const pause$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/reading-pause.ts", {}, {window: {location: readingLocation$}, URL});
    assert.equal(pause$.readShowReadingPauseOverride$(), undefined);
    const pauseCases$ = [
        ["0", 0], ["-0", -0], ["0012", 12], ["-5", -5], ["1e3", 1000], ["1e+3", 1000],
        ["1000e-3", 1], ["0e-400", 0], ["-1E2", -100], ["1e20", 1e20],
        ["", undefined], ["+5", undefined], [" 5 ", undefined], ["1.0", undefined], ["0.5", undefined],
        ["1e-3", undefined], ["1e309", undefined], ["-1e309", undefined], ["Infinity", undefined],
        ["NaN", undefined], ["0x10", undefined], ["5ms", undefined], ["--1", undefined],
        ["1e", undefined], ["1e1.0", undefined], ["1_000", undefined],
    ];
    for (const [wire$, expected$] of pauseCases$) {
        const url$ = new URL("https://playback.invalid/");
        url$.searchParams.set("reading_pause_ms", wire$);
        assert.equal(pause$.readShowReadingPauseOverride$(url$.href), expected$, `reading_pause_ms=${wire$}`);
    }
    assert.equal(pause$.readShowReadingPauseOverride$("https://playback.invalid/?reading_pause_ms=14&reading_pause_ms=bad"), 14);
    assert.equal(pause$.readShowReadingPauseOverride$("https://playback.invalid/?reading_pause_ms=bad&reading_pause_ms=14"), undefined);
    readingLocation$.href = "https://playback.invalid/?reading_pause_ms=42";
    assert.equal(pause$.readShowReadingPauseOverride$(), 42);
    readingLocation$.href = "https://playback.invalid/?reading_pause_ms=-11";
    assert.equal(pause$.readShowReadingPauseOverride$(), -11);
    assert.equal(pause$.readShowReadingPauseOverride$("https://playback.invalid/?reading_pause_ms=7"), 7);
    assert.equal(pause$.readShowReadingPauseOverride$(), -11);
    readingLocation$.href = "https://playback.invalid/?unrelated=9";
    assert.equal(pause$.readShowReadingPauseOverride$(), undefined);
    assert.throws(() => pause$.readShowReadingPauseOverride$("not an absolute URL"), TypeError);

    // Image events and abort listeners belong only to these local fixtures.
    class ReadingImage$ extends EventTarget {
        listeners$ = new Map();
        constructor(complete$ = false, width$ = 0) { super(); this.complete = complete$; this.naturalWidth = width$; }
        addEventListener(type$, listener$, options$) {
            if (!this.listeners$.has(type$)) this.listeners$.set(type$, new Set());
            this.listeners$.get(type$).add(listener$); super.addEventListener(type$, listener$, options$);
        }
        removeEventListener(type$, listener$, options$) {
            this.listeners$.get(type$)?.delete(listener$); super.removeEventListener(type$, listener$, options$);
        }
        count_$() { return [...this.listeners$.values()].reduce((total$, listeners$) => total$ + listeners$.size, 0); }
    }
    const imageSignal$ = () => {
        const controller$ = new AbortController(), signal$ = controller$.signal, listeners$ = new Set();
        const add$ = signal$.addEventListener.bind(signal$), remove$ = signal$.removeEventListener.bind(signal$);
        signal$.addEventListener = (type$, listener$, options$) => { if (type$ === "abort") listeners$.add(listener$); add$(type$, listener$, options$); };
        signal$.removeEventListener = (type$, listener$, options$) => { if (type$ === "abort") listeners$.delete(listener$); remove$(type$, listener$, options$); };
        return {controller$, signal$, listeners$};
    };
    const images$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/reading-playback.ts", {playback: {scrollShowReading$: reading$.scrollShowReading$}}, {window: {innerHeight: 800}});
    const completeSignal$ = imageSignal$();
    await images$.waitShowImages$([], completeSignal$.signal$);
    assert.equal(completeSignal$.listeners$.size, 0);
    const loadedImage$ = new ReadingImage$(true, 32);
    await images$.waitShowImages$([loadedImage$], completeSignal$.signal$);
    assert.equal(loadedImage$.count_$(), 0); assert.equal(completeSignal$.listeners$.size, 0);
    const brokenComplete$ = new ReadingImage$(true, 0);
    await assert.rejects(images$.waitShowImages$([brokenComplete$], completeSignal$.signal$), /Evidence image did not load/);
    assert.equal(brokenComplete$.count_$(), 0); assert.equal(completeSignal$.listeners$.size, 0);
    const preAbortedImages$ = imageSignal$(), earlyImage$ = new ReadingImage$();
    const earlyReason$ = new DOMException("Image lifetime ended", "AbortError");
    preAbortedImages$.controller$.abort(earlyReason$);
    await assert.rejects(images$.waitShowImages$([earlyImage$], preAbortedImages$.signal$), error$ => error$ === earlyReason$);
    assert.equal(earlyImage$.count_$(), 0); assert.equal(preAbortedImages$.listeners$.size, 0);
    const loadingSignal$ = imageSignal$(), firstImage$ = new ReadingImage$(), secondImage$ = new ReadingImage$();
    let allImagesReady$ = false;
    const imageLoad$ = images$.waitShowImages$([firstImage$, secondImage$], loadingSignal$.signal$).then(() => { allImagesReady$ = true; });
    assert.equal(firstImage$.count_$(), 2); assert.equal(secondImage$.count_$(), 2); assert.equal(loadingSignal$.listeners$.size, 2);
    firstImage$.complete = true; firstImage$.naturalWidth = 32; firstImage$.dispatchEvent(new Event("load"));
    await Promise.resolve(); await Promise.resolve();
    assert.equal(allImagesReady$, false); assert.equal(firstImage$.count_$(), 0); assert.equal(loadingSignal$.listeners$.size, 1);
    secondImage$.complete = true; secondImage$.naturalWidth = 64; secondImage$.dispatchEvent(new Event("load"));
    await imageLoad$;
    assert.equal(allImagesReady$, true); assert.equal(secondImage$.count_$(), 0); assert.equal(loadingSignal$.listeners$.size, 0);
    const errorSignal$ = imageSignal$(), errorImage$ = new ReadingImage$();
    const imageFailure$ = images$.waitShowImages$([errorImage$], errorSignal$.signal$);
    errorImage$.dispatchEvent(new Event("error"));
    await assert.rejects(imageFailure$, /Evidence image did not load/);
    assert.equal(errorImage$.count_$(), 0); assert.equal(errorSignal$.listeners$.size, 0);
    errorImage$.dispatchEvent(new Event("load")); errorImage$.dispatchEvent(new Event("error"));
    assert.equal(errorImage$.count_$(), 0);
    const cancelImages$ = imageSignal$(), cancelFirst$ = new ReadingImage$(), cancelSecond$ = new ReadingImage$();
    const imageCancellation$ = images$.waitShowImages$([cancelFirst$, cancelSecond$], cancelImages$.signal$);
    const imageCancelReason$ = new DOMException("Cancel image wait", "AbortError");
    cancelImages$.controller$.abort(imageCancelReason$);
    await assert.rejects(imageCancellation$, error$ => error$ === imageCancelReason$);
    assert.equal(cancelFirst$.count_$(), 0); assert.equal(cancelSecond$.count_$(), 0); assert.equal(cancelImages$.listeners$.size, 0);

    // Exercise the reading orchestration with the real scroll/wait/paint primitives.
    // Actor callbacks record the boundary; no RuntimeForm or business owner is created.
    const readingCase$ = (options$ = {}) => {
        const trace$ = [], control$ = new AbortController();
        const viewport$ = {parentElement: null, clientTop: 0, clientHeight: 240, scrollHeight: 2400, scrollTop: 0,
            getBoundingClientRect: () => ({top: 20})};
        const window$ = {innerHeight: 800};
        const node$ = (name$, offset$, height$) => ({name$, isConnected: true,
            getBoundingClientRect: () => ({top: 20 + offset$ - viewport$.scrollTop, bottom: 20 + offset$ + height$ - viewport$.scrollTop, width: 140, height: height$})});
        const refs$ = {start$: node$("start", 0, 20), article$: {parentElement: viewport$, isConnected: true},
            details$: {...node$("details", 430, 900), open: options$.open$ ?? false}, summary$: node$("summary", 400, 30),
            tail$: {isConnected: true, style: {}}};
        if (options$.visual$ !== false) refs$.visual$ = node$("visual", 1500, 500);
        if (options$.sections$ !== undefined) refs$.sections$ = Array.from({length: options$.sections$}, (_, index$) => node$("section" + (index$ + 1), 480 + index$ * 280, 50));
        if (options$.disposedSummary$) refs$.summary$.isConnected = false;
        const record$ = value$ => { trace$.push(value$); if (value$[0] === options$.failAt$) throw options$.error$; };
        const primitives$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/playback.ts", {}, {
            getComputedStyle: () => ({overflowY: "auto"}), window: window$,
            requestAnimationFrame: action$ => { const id$ = ++nextTimer$; timers$.set(id$, {action$, at$: tick$ + 16}); return id$; },
            cancelAnimationFrame: id$ => timers$.delete(id$), performance: {now: () => tick$},
        });
        const functions$ = compile$("solutions.demo/demo_typeser/shared-ui/playback/reading-playback.ts", {playback: {
            scrollShowReading$: (article$, target$, tail$, signal$, tallTop$ = false, clearance$ = 0) => {
                record$(["scroll", target$().name$, tallTop$, clearance$]);
                return primitives$.scrollShowReading$(article$, target$, tail$, signal$, tallTop$, clearance$);
            },
        }}, {window: window$});
        const actor$ = {signal$: control$.signal,
            checked$: () => { record$(["checked"]); if (control$.signal.aborted) throw control$.signal.reason; },
            read_$: async milliseconds$ => { record$(["read", milliseconds$]); await runtime$.waitShowPlayback$(milliseconds$, control$.signal); },
            paint$: async () => { record$(["paint"]); await runtime$.paintShowPlayback$(control$.signal); },
            park_$: async () => { record$(["park"]); },
            press_$: async target$ => {
                record$(["press"]); const resolved$ = target$();
                assert.equal(resolved$.accessible$, true); assert.deepEqual(resolved$.rect$, refs$.summary$.getBoundingClientRect());
                return resolved$.activate_$(control$.signal);
            },
            native_disclosure_$: async (details$, summary$) => {
                record$(["disclose"]); assert.equal(details$, refs$.details$); assert.equal(summary$, refs$.summary$);
                details$.open = true; return true;
            },
        };
        const frame$ = {reading_$: () => { record$(["frame"]); return refs$; }, wait_ready_$: async signal$ => {
            record$(["ready"]); assert.equal(signal$, control$.signal);
            await functions$.waitShowImages$([new ReadingImage$(true, options$.badReadyImage$ ? 0 : 32)], signal$);
        }};
        const timing$ = {intro$: 5, expanded$: 7, visual$: 11, expanded_sections$: options$.sectionTiming$};
        return {trace$, refs$, control$, run$: () => functions$.readShowEvidenceStep$(actor$, frame$, timing$, message$ => record$(["phase", message$]))};
    };
    const finishReading$ = async promise$ => {
        let done$ = false, error$, result$;
        promise$.then(value$ => { result$ = value$; done$ = true; }, failure$ => { error$ = failure$; done$ = true; });
        for (let index$ = 0; !done$ && index$ < 120; index$++) await advance$(600);
        assert.equal(done$, true, "Reading fixture must settle under bounded virtual time");
        assert.equal(timers$.size, 0, "Reading completion/error must leave no animation/wait timers");
        if (error$) throw error$;
        return result$;
    };
    const evidence$ = readingCase$();
    await finishReading$(evidence$.run$());
    assert.equal(evidence$.refs$.details$.open, true);
    assert.deepEqual(evidence$.trace$, [
        ["frame"], ["checked"], ["phase", "Read introduction"], ["scroll", "start", false, 0], ["read", 5],
        ["phase", "Open explanation"], ["scroll", "summary", false, 42], ["checked"], ["press"], ["disclose"],
        ["ready"], ["paint"], ["scroll", "details", false, 0], ["park"], ["phase", "Read expanded explanation"], ["read", 7],
        ["phase", "View main evidence"], ["scroll", "visual", true, 0], ["read", 11], ["checked"],
    ]);
    const sections$ = readingCase$({open$: true, sections$: 3, visual$: false, sectionTiming$: [0, 13]});
    await finishReading$(sections$.run$());
    assert.deepEqual(sections$.trace$, [
        ["frame"], ["checked"], ["phase", "Read introduction"], ["scroll", "start", false, 0], ["read", 5],
        ["phase", "Open explanation"], ["scroll", "summary", false, 42], ["checked"], ["ready"], ["paint"], ["scroll", "details", false, 0], ["park"],
        ["checked"], ["phase", "Read inventory group 1/3"], ["scroll", "section1", false, 0], ["park"], ["read", 0],
        ["checked"], ["phase", "Read inventory group 2/3"], ["scroll", "section2", false, 0], ["park"], ["read", 13],
        ["checked"], ["phase", "Read inventory group 3/3"], ["scroll", "section3", false, 0], ["park"], ["read", 7], ["checked"],
    ]);
    const emptySections$ = readingCase$({open$: true, sections$: 0, visual$: false});
    await finishReading$(emptySections$.run$());
    assert.deepEqual(emptySections$.trace$.filter(value$ => value$[0] === "read"), [["read", 5], ["read", 7]]);
    assert.equal(emptySections$.trace$.some(value$ => value$[0] === "press" || value$[1] === "View main evidence"), false);
    for (const failAt$ of ["read", "disclose", "ready"]) {
        const error$ = new Error("Reading collaborator rejected at " + failAt$);
        const failedReading$ = readingCase$({failAt$, error$});
        await assert.rejects(finishReading$(failedReading$.run$()), failure$ => failure$ === error$);
        assert.equal(failedReading$.trace$.some(value$ => value$[1] === "View main evidence"), false);
    }
    const badReady$ = readingCase$({badReadyImage$: true});
    await assert.rejects(finishReading$(badReady$.run$()), /Evidence image did not load/);
    assert.equal(badReady$.trace$.some(value$ => value$[0] === "paint"), false);
    const disposedReading$ = readingCase$({disposedSummary$: true});
    await assert.rejects(finishReading$(disposedReading$.run$()), /disposed/);
    assert.equal(disposedReading$.trace$.some(value$ => value$[0] === "press"), false);
    const cancelledReading$ = readingCase$(), cancelledReadingReason$ = new DOMException("Reading cancelled", "AbortError");
    cancelledReading$.control$.abort(cancelledReadingReason$);
    await assert.rejects(finishReading$(cancelledReading$.run$()), failure$ => failure$ === cancelledReadingReason$);
    assert.deepEqual(cancelledReading$.trace$, [["frame"], ["checked"]]);
    console.log("PASS: standalone extracted playback (not integrated): core/cover, preference/URL, image completion/error/abort cleanup, reading order/disclosure/sections/optional visual and error propagation; actor callbacks only, no form owner/browser");
}
await main$();
