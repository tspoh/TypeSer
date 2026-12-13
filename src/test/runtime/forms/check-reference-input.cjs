// Executes the actual field handlers with isolated host/provider boundaries.
// This is a controller regression check, not a browser or Safari simulation.
async function checkReferenceInput() {
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const vm = require('node:vm');
    const parser = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    const path = require('node:path');
    const {errorMessage$, listen$, stopEvent$} = await import('../../../platform/core/utils.ts');
    const {effectiveFormScalePercent$} = await import('../../../platform/ui/form/form-width-units.ts');
    const source = fs.readFileSync(path.resolve(__dirname, '../../../platform/ui/field/field-input/FieldInputJSX.tsx'), 'utf8');
    const parsed = parser.parse(source, {sourceType: 'module', plugins: ['typescript', 'jsx']});
    const component = parsed.program.body.find(node => node.type === 'ExportNamedDeclaration' && node.declaration?.id?.name === 'FieldInputJSX')?.declaration;
    assert.ok(component?.body, 'Production field component must exist');
    const names = ['editableReferenceCurrent$', 'createChoiceAllowed$', 'referenceDialog$', 'commitSelectedValue$', 'commitChoice$', 'showChoiceValidation$', 'clearEditText$', 'closeDropList$', 'cancelChoice$', 'inputKeyDown$', 'inputBlur$', 'dropList$', 'scrollActiveIntoView$', 'syncActiveScroll$', 'readViewport$'];
    const functions = names.map(name => {
        const declaration = component.body.body.find(node => node.type === 'FunctionDeclaration' && node.id?.name === name);
        assert.ok(declaration, `Production handler ${name} must exist`);
        return source.slice(declaration.start, declaration.end);
    }).join('\n');
    const draftHandler = component.body.body.find(node => node.type === 'ExpressionStatement' &&
        node.expression.left?.object?.name === 'runtimeItem$' && node.expression.left.property.name === 'choice_draft_$');
    assert.ok(draftHandler, 'Production close-draft handler must exist');
    const panelEffect = component.body.body.find(node => node.type === 'ExpressionStatement' && node.expression.callee?.name === 'useLayoutEffect' &&
        node.expression.arguments[1]?.elements?.some(element => element?.name === 'mobilePanelOpen$'))?.expression.arguments[0];
    assert.ok(panelEffect, 'Production modal lifecycle must exist');
    const setup = `function setupPanel$() { return (${source.slice(panelEffect.start, panelEffect.end)})(); }`;
    const suggestionsEffect = component.body.body.find(node => node.type === 'ExpressionStatement' && node.expression.callee?.name === 'useEffect' &&
        node.expression.arguments[1]?.elements?.some(element => element?.name === 'suggestionText$'))?.expression.arguments[0];
    assert.ok(suggestionsEffect, 'Production suggestion acquisition must exist');
    const acquisition = `function setupSuggestions$() { return (${source.slice(suggestionsEffect.start, suggestionsEffect.end)})(); }`;
    const scrollEffect = component.body.body.find(node => node.type === 'ExpressionStatement' && node.expression.callee?.name === 'useLayoutEffect' &&
        source.slice(node.expression.arguments[0].start, node.expression.arguments[0].end).includes('syncActiveScroll$()'))?.expression.arguments[0];
    assert.ok(scrollEffect && scrollEffect.start > panelEffect.start, 'Reveal must run after native dialog showModal layout effect');
    const scrollLayout = `function commitScrollLayout$() { return (${source.slice(scrollEffect.start, scrollEffect.end)})(); }`;
    const shortcuts = fs.readFileSync(path.resolve(__dirname, '../../../platform/ui/common/shortcut.ts'), 'utf8').replace(/^export /gm, '');
    const executable = (await transformWithOxc(shortcuts + '\n' + functions + '\n' + source.slice(draftHandler.start, draftHandler.end) + '\n' + setup + '\n' + acquisition + '\n' + scrollLayout, 'handlers.tsx', {jsx: {runtime: 'classic'}})).code;
    function host(overrides = {}) {
        const state = {state_edit_text$: 'mouse', state_drop_list_open$: 1, state_drop_list_mode$: 'value', state_drop_list_id$: 'choices', state_drop_list_active_index$: 0};
        const previous = {ref_guid_$: 'previous'};
        const next = {ref_guid_$: 'next'};
        const calls = {changes: 0, focused: 0, selected: 0, prevented: 0, timers: [], departures: []};
        const anchor = {isConnected: true, getBoundingClientRect: () => ({left: 370, right: 450, top: 460, bottom: 500, width: 80}), focus: () => calls.focused++};
        const context = {
            errorMessage$, listen$, stopEvent$,
            effectiveFormScalePercent$, formScale$: undefined,
            overlayThemeClass$: undefined, mergeThemeClassNames$: (...names) => names.filter(Boolean).join(' '),
            pendingEdit$: {current: undefined}, mask$: '',
            enumChoice$: false, sys_event_log_entry: class {}, referenceDialogPending$: {current: false},
            cell$: undefined, referenceDialogRevision$: {current: 0}, referenceField$: false, listChoiceButton$: overrides.referenceField$ === true, choiceFooterRef$: {current: null}, selectShortcut$: {key$: "F4"}, openShortcut$: {key$: "F4", shift$: true}, offerIncompleteChoice$: () => false,
            caption$: 'Service', dataPathValue$: previous, selectionRequired$: true, disabled$: false,
            runtimeProps$: state, item$: {data_path$: previous}, password$: false, readOnly$: false, inputProcessing$: false, Error,
            choiceSnapshotCurrent$: () => true,
            notifyChange$: () => calls.changes++, rerenderItem$: () => {}, focusInput$: () => calls.focused++,
            suggestions$: {current: {}}, pointerGesture$: {current: undefined}, popupRef$: {current: null}, optionRefs$: {current: new Map()}, activeScrollRef$: {current: undefined},
            scalarMounted$: {current: true},
            runtimeItem$: {elementRef$: {current: anchor}, coverRef$: {current: anchor}, form$: {layout_states_$: {},
                lifetime_signal_$: new AbortController().signal,
                field_enter_$() {}, track_input_departure_$: (_item, pending) => calls.departures.push(pending),
            }},
            flushSync: callback => callback(), requestAnimationFrame: callback => { callback(); return 1; },
            setTimeout: callback => { calls.timers.push(callback); return 1; }, clearTimeout: () => {},
            visible$: true, dropListAvailable$: true, dropListOpen$: true, serverChoice$: true, choiceType$: {}, suggestionText$: 'mouse', quickChoice$: false,
            suggestionAnchor$: undefined, folderScope$: () => ({}), choiceSignature$: 'context', choiceOccurrence$: {}, choiceSnapshot$: {parameters$: [], wire$: {}},
            getReferenceChoices$: async () => ({apply$: () => [next], more$: false}),
            mobileChoiceAvailable$: false, mobilePanelOpen$: false,
            listChoiceMode$: false, unionEmpty$: false, temporalType$: undefined, choiceActionAvailable$: false,
            activeIndex$: 0, multiLine$: false, committedText$: 'Previous', editText$: 'mouse',
            itemStore$: {}, commitDraft$: () => false, showChoiceValidation$: () => {},
            moveActive$: () => {}, openDropList$: () => {}, openTypeList$: () => {}, moveFocusByTab$: () => {},
            document: {activeElement: anchor, body: {}},
            window: {innerHeight: 800, innerWidth: 450, visualViewport: {offsetTop: 120, offsetLeft: 10, width: 390, height: 420}, matchMedia: () => ({matches: true})},
            viewport$: {left$: 10, top$: 120, width$: 390, height$: 420},
            dropButtonRef$: {current: null}, choiceDialogRef$: {current: null}, searchInputRef$: {current: null},
            dataPathAttribute$: {description$: 'Service'}, inputId$: 'service', typeListOpen$: false, validationOpen$: false,
            suggestionLoading$: false, suggestionError$: undefined, suggestionCurrent$: false, notFound$: false, filterText$: 'mouse',
            visibleRows$: [{key$: 'next', value$: next, presentation$: 'Mouse'}],
            styles: new Proxy({}, {get: (_, key) => String(key)}),
            React: {createElement: (type, props, ...children) => ({type, props: {...props, children}})},
            createPortal: child => child, fieldPortalHost$: () => ({}),
            ...overrides,
        };
        vm.createContext(context);
        vm.runInContext(executable, context);
        return {context, state, previous, next, calls};
    }
    function nodes(tree) {
        if (Array.isArray(tree)) return tree.flatMap(nodes);
        if (!tree || typeof tree !== 'object' || !tree.props) return [];
        return [tree, ...nodes(tree.props.children)];
    }
    let passed = 0;
    async function check(name, run) { await run(); passed++; console.log(`PASS ${name}`); }
    await check('item hints stay out of folder-only choices', () => {
        const folders$ = {};
        const h = host({referenceField$: true, notFound$: true, visibleRows$: [], startChoice$: () => {},
            choiceType$: {choice_empty_hint_$: 'Try a SKU'}, ui_enum_folders_and_items: {folders$},
            choiceLifetime$: new AbortController().signal, unionType$: undefined,
            TypeCapability: {create: 2}, typeAllows$: (_, request) => !request.mask$});
        h.context.runtimeItem$.form$.item_read_only_$ = () => false;
        h.context.dataPathValue$ = h.previous;
        const hints = () => nodes(h.context.dropList$()).filter(node => node.props.children.includes('Try a SKU'));
        assert.equal(hints().length, 1);
        h.context.folderScope$ = () => ({choice_folders_and_items$: folders$});
        assert.equal(hints().length, 0);
        assert.ok(nodes(h.context.dropList$()).some(node => node.props.children.includes('"mouse" is not found.')));
    });
    await check('predictive keyboard composition searches without Go and never commits', async () => {
        const h = host();
        h.context.suggestions$.current.composing$ = true;
        const queries = [];
        h.context.getReferenceChoices$ = async (_, text) => { queries.push(text); return {apply$: () => [h.next], more$: false}; };
        const cleanup = h.context.setupSuggestions$();
        assert.equal(h.calls.timers.length, 1);
        h.calls.timers[0]();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(queries, ['mouse']);
        assert.equal(h.context.suggestions$.current.loading$, false);
        assert.equal(h.context.suggestions$.current.values$[0], h.next);
        assert.equal(h.context.item$.data_path$, h.previous);
        assert.equal(h.calls.changes, 0);
        cleanup();
    });
    await check('composition text replacement suppresses obsolete preview response', async () => {
        const h = host();
        h.context.suggestions$.current.composing$ = true;
        let finish;
        const queries = [];
        h.context.getReferenceChoices$ = async (_, text) => {
            queries.push(text);
            if (text === 'mouse') await new Promise(resolve => { finish = resolve; });
            return {apply$: () => [text], more$: false};
        };
        const cleanup = h.context.setupSuggestions$();
        h.calls.timers[0]();
        await new Promise(resolve => setImmediate(resolve));
        cleanup();
        h.context.suggestionText$ = 'm';
        const cleanupLatest = h.context.setupSuggestions$();
        h.calls.timers[1]();
        finish();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(queries, ['mouse', 'm']);
        assert.deepEqual(Array.from(h.context.suggestions$.current.values$), ['m']);
        assert.equal(h.context.item$.data_path$, h.previous);
        cleanupLatest();
    });
    await check('rejected choice retains draft, popup and committed reference', async () => {
        const h = host();
        h.context.itemStore$.on_choice_processing$ = event => { event.standard_processing$ = false; };
        await h.context.commitSelectedValue$(h.next);
        assert.equal(h.context.item$.data_path$, h.previous);
        assert.equal(h.state.state_edit_text$, 'mouse');
        assert.equal(h.state.state_drop_list_open$, 1);
        assert.equal(h.state.state_choice_processing$, undefined);
        assert.equal(h.calls.changes, 0);
    });
    await check('throwing handler exposes error and retains draft', async () => {
        const h = host();
        h.context.itemStore$.on_choice_processing$ = () => { throw new Error('Denied'); };
        await h.context.commitSelectedValue$(h.next);
        assert.equal(h.state.state_edit_text$, 'mouse');
        assert.equal(h.state.state_validation_error$, 'Denied');
        assert.equal(h.context.item$.data_path$, h.previous);
    });
    await check('successful choice commits once, clears draft and closes', async () => {
        const h = host();
        await h.context.commitSelectedValue$(h.next);
        assert.equal(h.context.item$.data_path$, h.next);
        assert.equal(h.state.state_edit_text$, undefined);
        assert.deepEqual(h.calls.departures, [false]);
        assert.equal(h.state.state_drop_list_open$, undefined);
        assert.equal(h.calls.changes, 1);
    });
    await check('Create follows the field setting, concrete type, current occurrence and live permissions', () => {
        const h = host({referenceField$: true, choiceLifetime$: new AbortController().signal, unionType$: undefined,
            TypeCapability: {create: 2}, typeAllows$: () => true});
        h.context.runtimeItem$.form$.item_read_only_$ = () => false;
        h.context.dataPathValue$ = h.previous;
        for (const setting of [null, true, false]) {
            h.context.item$.create_button$ = setting;
            assert.equal(h.context.createChoiceAllowed$(), setting !== false);
        }
        h.context.item$.create_button$ = true;
        h.context.typeAllows$ = (_form, requirement) => requirement.mask$ !== 2;
        assert.equal(h.context.createChoiceAllowed$(), false);
        h.context.typeAllows$ = () => true;
        h.context.item$.read_only$ = true;
        assert.equal(h.context.createChoiceAllowed$(), false);
        delete h.context.item$.read_only$;
        h.context.runtimeItem$.form$.item_read_only_$ = () => true;
        assert.equal(h.context.createChoiceAllowed$(), false);
        h.context.runtimeItem$.form$.item_read_only_$ = () => false;
        h.context.referenceField$ = false;
        assert.equal(h.context.createChoiceAllowed$(), false);
        h.context.referenceField$ = true;
        h.context.unionType$ = {};
        h.context.restrictedType$ = {};
        h.context.item$.type_restriction$ = {};
        assert.equal(h.context.createChoiceAllowed$(), false);
        h.context.item$.type_restriction$ = h.context.restrictedType$;
        assert.equal(h.context.createChoiceAllowed$(), true);
        h.context.choiceSnapshotCurrent$ = () => false;
        assert.equal(h.context.createChoiceAllowed$(), false);
    });
    await check('creating by entry reports choice_by_adding$ and consumes the search draft once', async () => {
        const h = host({referenceField$: true, openRef$: undefined, unionType$: undefined, choiceLifetime$: new AbortController().signal,
            TypeCapability: {create: 2}, typeAllows$: () => true});
        const form = h.context.runtimeItem$.form$;
        h.context.dataPathValue$ = h.previous;
        form.item_read_only_$ = () => false;
        form.layout_states_$ = {};
        form.choose_field_reference_$ = async (_, field, create) => {
            assert.equal(create, true);
            assert.equal(field.text$, 'mouse');
            assert.equal(field.can_create_$(), true);
            assert.equal(h.state.state_edit_text$, undefined);
            return {ref$: h.next, by_adding$: true};
        };
        let byAdding;
        h.context.itemStore$.on_choice_processing$ = event => { byAdding = event.choice_by_adding$; };
        await h.context.referenceDialog$(true);
        assert.equal(byAdding, true);
        assert.equal(h.context.item$.data_path$, h.next);
        assert.equal(h.calls.changes, 1);
    });
    await check('inline editor keeps its row when a modal takes focus and leaves on ordinary blur', () => {
        class Element {}
        const outside = new Element();
        let departures = 0;
        const h = host({HTMLElement: Element, cell$: {leave_$: () => { departures++; }}});
        const form = h.context.runtimeItem$.form$;
        form.layout_states_$ = {blocked$: true};
        h.context.runtimeItem$.parent$ = {elementRef$: {current: null}};
        h.context.inputBlur$({relatedTarget: outside});
        assert.equal(departures, 0);
        form.layout_states_$.blocked$ = false;
        h.context.inputBlur$({relatedTarget: outside});
        assert.equal(departures, 1);
    });
    await check('a second picker or a newer search supersedes a pending field selection', async () => {
        const h = host({referenceField$: true, openRef$: undefined, unionType$: undefined, choiceLifetime$: new AbortController().signal,
            TypeCapability: {create: 2}, typeAllows$: () => true});
        const form = h.context.runtimeItem$.form$;
        h.context.dataPathValue$ = h.previous;
        form.item_read_only_$ = () => false;
        form.layout_states_$ = {};
        const pending = [];
        form.choose_field_reference_$ = () => new Promise(resolve => pending.push(resolve));
        const first = h.context.referenceDialog$(false), second = h.context.referenceDialog$(false);
        pending[0]({ref$: h.next, by_adding$: false});
        await first;
        assert.equal(h.context.item$.data_path$, h.previous);
        h.state.state_edit_text$ = 'new search';
        pending[1]({ref$: h.next, by_adding$: false});
        await second;
        assert.equal(h.state.state_edit_text$, 'new search');
        assert.equal(h.calls.changes, 0);
    });
    await check('changed choice context rejects asynchronous commit', async () => {
        const h = host();
        let finish;
        h.context.itemStore$.on_choice_processing$ = () => new Promise(resolve => { finish = resolve; });
        const pending = h.context.commitSelectedValue$(h.next);
        h.context.choiceSnapshotCurrent$ = () => false;
        finish(); await pending;
        assert.equal(h.context.item$.data_path$, h.previous);
        assert.equal(h.state.state_edit_text$, 'mouse');
    });
    await check('programmatic value change during pending choice is preserved', async () => {
        const h = host();
        let finish;
        h.context.itemStore$.on_choice_processing$ = () => new Promise(resolve => { finish = resolve; });
        const pending = h.context.commitSelectedValue$(h.next);
        const external = {ref_guid_$: 'external'};
        h.context.item$.data_path$ = external;
        finish(); await pending;
        assert.equal(h.context.item$.data_path$, external);
    });
    await check('duplicate clicks while handler is pending invoke it only once', async () => {
        const h = host();
        let finish, count = 0;
        h.context.itemStore$.on_choice_processing$ = () => { count++; return new Promise(resolve => { finish = resolve; }); };
        const pending = h.context.commitSelectedValue$(h.next);
        await h.context.commitSelectedValue$(h.next);
        assert.equal(count, 1);
        finish(); await pending;
    });
    await check('IME Enter, Escape and arrows do not select or intercept', () => {
        const h = host();
        for (const key of ['Enter', 'Escape', 'ArrowDown']) h.context.inputKeyDown$({key, nativeEvent: {isComposing: true}, preventDefault: () => h.calls.prevented++});
        h.context.suggestions$.current.composing$ = true;
        h.context.inputKeyDown$({key: 'Enter', nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        assert.equal(h.calls.prevented, 0);
        assert.equal(h.state.state_drop_list_open$, 1);
        assert.equal(h.calls.changes, 0);
    });
    await check('memo arrows and Shift+Enter retain native editing; Enter commits the draft', () => {
        let opened = 0, committed = 0;
        const h = host({multiLine$: true, openDropList$: () => opened++, commitDraft$: () => { committed++; return true; }});
        delete h.state.state_drop_list_open$;
        for (const key of ['ArrowUp', 'ArrowDown']) for (const shiftKey of [false, true]) {
            h.context.inputKeyDown$({key, shiftKey, nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        }
        h.context.inputKeyDown$({key: 'Enter', shiftKey: true, nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        assert.equal(h.calls.prevented, 0);
        assert.equal(opened, 0);
        assert.equal(committed, 0);
        h.context.inputKeyDown$({key: 'Enter', nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        assert.equal(h.calls.prevented, 1);
        assert.equal(committed, 1);
    });
    await check('single-line and Alt+memo arrows open choices; open memo choices navigate', () => {
        let opened = 0;
        const moves = [];
        const h = host({openDropList$: () => opened++, moveActive$: direction => moves.push(direction)});
        delete h.state.state_drop_list_open$;
        h.context.inputKeyDown$({key: 'ArrowDown', nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        h.context.multiLine$ = true;
        h.context.inputKeyDown$({key: 'ArrowUp', altKey: true, nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        assert.equal(opened, 2);
        h.state.state_drop_list_open$ = 1;
        for (const key of ['ArrowDown', 'ArrowUp']) h.context.inputKeyDown$({key, nativeEvent: {}, preventDefault: () => h.calls.prevented++});
        assert.deepEqual(moves, [1, -1]);
        assert.equal(h.calls.prevented, 4);
    });
    await check('mobile Tab and blur do not commit; desktop Tab retains selection', async () => {
        const h = host();
        h.state.state_choice_panel$ = 1;
        h.context.inputKeyDown$({key: 'Tab', nativeEvent: {}});
        h.context.inputBlur$({currentTarget: {}});
        assert.equal(h.calls.timers.length, 0);
        delete h.state.state_choice_panel$;
        h.context.inputKeyDown$({key: 'Tab', nativeEvent: {}});
        assert.equal(h.calls.timers.length, 1);
        await h.calls.timers[0]();
        assert.equal(h.context.item$.data_path$, h.next);
    });
    await check('closing the owner suspends a pending blur without committing a choice', () => {
        const h = host({referenceField$: true, commitDraft$: () => assert.fail('Unexpected commit')})
        const item = h.context.runtimeItem$
        h.context.document.activeElement = {}
        h.context.inputBlur$({currentTarget: item.elementRef$.current})
        const draft = item.choice_draft_$()
        assert.equal(draft.caption$, 'Service')
        draft.suspend_$()
        h.calls.timers[0]()
        h.context.inputBlur$({currentTarget: item.elementRef$.current})
        assert.equal(h.calls.timers.length, 1)
        assert.equal(h.state.state_drop_list_open$, undefined)
        assert.equal(h.calls.focused, 0)
        assert.equal(h.context.item$.data_path$, h.previous)
        assert.equal(h.state.state_edit_text$, 'mouse')
        draft.resume_$()
        assert.equal(h.calls.focused, 1)
        const hidden = item.choice_draft_$()
        assert.ok(hidden.current_$())
        h.context.item$.data_path$ = h.next
        assert.equal(hidden.current_$(), false)
        hidden.resume_$()
        assert.equal(h.calls.focused, 1)
    })
    await check('list and enum drafts use the same discard question as references', () => {
        for (const flags of [{listChoiceMode$: true}, {enumChoice$: true}]) {
            const h = host(flags)
            const draft = h.context.runtimeItem$.choice_draft_$()
            draft.suspend_$()
            h.context.showChoiceValidation$()
            assert.equal(h.state.state_drop_list_open$, undefined)
            assert.equal(h.state.state_validation_error$, undefined)
            draft.resume_$()
            assert.equal(h.state.state_edit_text$, 'mouse')
            assert.equal(h.calls.focused, 1)
            assert.equal(h.calls.changes, 0)
        }
        assert.equal(host().context.runtimeItem$.choice_draft_$(), undefined)
    })
    await check('a row draft belongs only to its active form, session, editor, column and attached row', () => {
        const rowSource = fs.readFileSync(path.resolve(__dirname, '../../../platform/ui/tree/table-row-edit.tsx'), 'utf8')
        const predicate = rowSource.match(/current_\$: (editor\$ => [\s\S]*?),\s*key_\$:/)?.[1]
        assert.ok(predicate, 'Inline editor must check ownership')
        const cell$ = {}, column$ = {}, row$ = {id: 8}
        const h = host({referenceField$: true, cell$})
        const item$ = h.context.runtimeItem$
        const session$ = {control$: cell$, row$, field$: {item$: column$}}
        const edit$ = {session$}
        const t$ = {form$: item$.form$, item$: {current_item$: column$}, currentRow$: row$,
            data_path$: {getById: id => id === row$.id ? row$ : undefined}}
        cell$.current_$ = vm.runInNewContext(predicate, {item$, column$, row$, cell$, session$, edit$, t$})
        const draft = item$.choice_draft_$()
        assert.ok(draft.current_$())
        assert.equal(cell$.current_$({...item$}), false)
        for (const [part, key, replacement] of [[t$, 'form$', {}], [edit$, 'session$', {...session$}],
            [session$, 'control$', {}], [session$, 'row$', {...row$}], [session$.field$, 'item$', {}],
            [t$.item$, 'current_item$', {}], [t$, 'currentRow$', {...row$}], [t$.data_path$, 'getById', () => ({...row$})]]) {
            const old = part[key]
            part[key] = replacement
            assert.equal(draft.current_$(), false, key)
            assert.equal(item$.choice_draft_$(), undefined, key)
            draft.resume_$()
            h.context.showChoiceValidation$()
            assert.equal(h.state.state_validation_error$, undefined)
            assert.equal(h.calls.focused, 0)
            part[key] = old
        }
        assert.ok(draft.current_$())
    })
    await check('a delayed SKU result cannot apply after close or row replacement', async () => {
        for (const close of [true, false]) {
            let current = true, resolve, applied = 0
            const h = host({referenceField$: true, cell$: {current_$: () => current},
                getReferenceChoices$: () => new Promise(done => { resolve = done })})
            const cleanup = h.context.setupSuggestions$()
            h.calls.timers[0]()
            await new Promise(done => setImmediate(done))
            const draft = h.context.runtimeItem$.choice_draft_$()
            if (close) draft.suspend_$()
            else current = false
            resolve({apply$: () => { applied++; return [h.next] }, more$: false})
            await new Promise(done => setImmediate(done))
            assert.equal(applied, 0)
            assert.equal(h.context.item$.data_path$, h.previous)
            assert.equal(h.state.state_edit_text$, 'mouse')
            if (close) assert.equal(h.state.state_drop_list_open$, undefined)
            cleanup()
        }
    })
    await check('draft handling excludes stale rows, custom validation, composition, pending edits and read-only fields', () => {
        for (const overrides of [{cell$: {current_$: () => false}}, {readOnly$: true}, {selectionRequired$: false},
            {suggestions$: {current: {composing$: true}}}, {pendingEdit$: {current: Symbol()}},
            {itemStore$: {on_text_edit_end$: () => false}}, {referenceDialogPending$: {current: true}}]) {
            assert.equal(host({referenceField$: true, ...overrides}).context.runtimeItem$.choice_draft_$(), undefined)
        }
        const h = host({referenceField$: true})
        for (const key of ['state_choice_processing$', 'state_text_edit_end_processing$', 'state_choice_panel$']) {
            h.state[key] = 1
            assert.equal(h.context.runtimeItem$.choice_draft_$(), undefined)
            delete h.state[key]
        }
        h.state.state_edit_text$ = ''
        assert.equal(h.context.runtimeItem$.choice_draft_$(), undefined)
    })
    await check('Undo input restores the existing reference without changing the model', () => {
        const h = host({referenceField$: true, validationOpen$: true})
        const undo = nodes(h.context.dropList$()).find(node => node.props.children.includes('Undo input'))
        assert.ok(undo)
        undo.props.onClick()
        assert.equal(h.context.item$.data_path$, h.previous)
        assert.equal(h.state.state_edit_text$, undefined)
        assert.equal(h.state.state_drop_list_open$, undefined)
        assert.equal(h.calls.changes, 0)
        assert.equal(h.calls.focused, 1)
    })
    await check('Cancel discards only draft, retaining committed reference', () => {
        const h = host();
        h.state.state_choice_panel$ = 1;
        h.context.cancelChoice$();
        assert.equal(h.context.item$.data_path$, h.previous);
        assert.equal(h.state.state_edit_text$, undefined);
        assert.equal(h.state.state_choice_panel$, undefined);
        assert.equal(h.calls.changes, 0);
        assert.equal(h.calls.focused, 1);
    });
    await check('visual viewport offsets and visible bounds constrain dropdown', () => {
        const h = host();
        assert.equal(h.context.readViewport$().top$, 120);
        const tree = h.context.dropList$();
        const style = tree.props.style;
        assert.ok(style.left >= 14);
        assert.ok(style.left + style.width <= 396);
        const bounds = style => style.top === undefined
            ? {top: h.context.window.innerHeight - style.bottom - style.maxHeight, bottom: h.context.window.innerHeight - style.bottom}
            : {top: style.top, bottom: style.top + style.maxHeight};
        assert.ok(bounds(style).top >= 124);
        assert.ok(bounds(style).bottom <= 536);
        for (const top of [-200, 1000]) {
            h.context.runtimeItem$.elementRef$.current.getBoundingClientRect = () => ({left: 370, right: 450, top, bottom: top + 40, width: 80});
            const scrolled = h.context.dropList$().props.style;
            assert.ok(bounds(scrolled).top >= 124);
            assert.ok(bounds(scrolled).bottom <= 536);
        }
    });
    await check('wrapped choice error uses available space above the field without Retry', () => {
        const h = host({suggestionError$: 'The requested reference is unavailable for the current site.', visibleRows$: []});
        const style = h.context.dropList$().props.style;
        assert.ok(style.maxHeight > 44);
        assert.equal(h.context.window.innerHeight - style.bottom, 460);
        assert.ok(h.context.window.innerHeight - style.bottom - style.maxHeight >= 124);
        assert.equal(nodes(h.context.dropList$()).some(node => node.type === 'button'), false);
    });
    await check('touch scrolling cannot select, a separate tap can', async () => {
        const h = host();
        let elements = nodes(h.context.dropList$());
        const results = elements.find(node => node.props.className === 'fieldChoiceResults');
        const option = elements.find(node => node.props.role === 'option');
        results.props.onPointerDown({pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 0});
        results.props.onPointerMove({pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 30});
        option.props.onClick();
        assert.equal(h.context.item$.data_path$, h.previous);
        results.props.onPointerDown({pointerType: 'touch', pointerId: 2, clientX: 0, clientY: 0});
        option.props.onClick();
        await Promise.resolve();
        assert.equal(h.context.item$.data_path$, h.next);
    });
    await check('active row scroll changes only results scrollTop', () => {
        const h = host();
        const list = {scrollTop: 0, getBoundingClientRect: () => ({top: 100, bottom: 200})};
        h.context.popupRef$.current = list;
        h.context.optionRefs$.current.set(0, {getBoundingClientRect: () => ({top: 220, bottom: 250})});
        h.context.scrollActiveIntoView$();
        assert.equal(list.scrollTop, 50);
    });
    function mountEndRow(h, height = 100) {
        const list = {scrollTop: 0, getBoundingClientRect: () => ({top: 100, bottom: 100 + height, height})};
        const row = {getBoundingClientRect: () => ({top: 420 - list.scrollTop, bottom: 450 - list.scrollTop})};
        h.context.popupRef$.current = list;
        h.context.optionRefs$.current.set(9, row);
        return {list, row};
    }
    function endRowHost() {
        const h = host();
        h.context.activeIndex$ = h.state.state_drop_list_active_index$ = 9;
        h.context.visibleRows$ = Array.from({length: 10}, (_, index) => ({value$: index}));
        return h;
    }
    await check('repeated reopen with identical cached options reveals the end row every time', () => {
        for (const mobile of [false, true]) {
            const h = endRowHost();
            h.context.mobilePanelOpen$ = mobile;
            for (let attempt = 0; attempt < 6; attempt++) {
                h.context.dropListOpen$ = true;
                if (mobile) h.state.state_choice_panel$ = 1;
                h.state.state_drop_list_active_index$ = 9;
                const {list} = mountEndRow(h);
                h.context.commitScrollLayout$();
                assert.equal(list.scrollTop, 250);
                h.context.closeDropList$();
                h.context.dropListOpen$ = false;
                h.context.commitScrollLayout$();
                h.context.optionRefs$.current.clear();
                h.context.popupRef$.current = null;
            }
        }
    });
    await check('async quick choices reveal committed reference after actual row mount', async () => {
        const h = host();
        h.context.quickChoice$ = true;
        h.context.editText$ = undefined;
        h.context.suggestionText$ = '';
        let finish;
        h.context.getReferenceChoices$ = () => new Promise(resolve => { finish = resolve; });
        const cleanup = h.context.setupSuggestions$();
        h.context.activeIndex$ = undefined;
        h.context.commitScrollLayout$();
        h.calls.timers[0]();
        await new Promise(resolve => setImmediate(resolve));
        const values = Array.from({length: 9}, (_, index) => index).concat([h.previous]);
        finish({apply$: () => values, more$: false});
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(h.state.state_drop_list_active_index$, 9);
        h.context.activeIndex$ = 9;
        h.context.visibleRows$ = values.map(value$ => ({value$}));
        // A frame before React commit sees no option; the later layout must still reveal it.
        h.context.commitScrollLayout$();
        assert.equal(h.context.activeScrollRef$.current, undefined);
        const {list} = mountEndRow(h);
        h.context.commitScrollLayout$();
        assert.equal(list.scrollTop, 250);
        cleanup();
    });
    await check('hidden modal does not consume reveal before showModal layout', () => {
        const h = endRowHost();
        mountEndRow(h, 0);
        h.context.commitScrollLayout$();
        assert.equal(h.context.activeScrollRef$.current, undefined);
        const {list} = mountEndRow(h);
        h.context.commitScrollLayout$();
        assert.equal(list.scrollTop, 250);
    });
    await check('ordinary renders and manual scrolling do not snap back to the active row', () => {
        const h = endRowHost();
        const {list} = mountEndRow(h);
        h.context.commitScrollLayout$();
        list.scrollTop = 0;
        // A render alone cannot scroll, even if the user moved away from the active row.
        h.context.commitScrollLayout$();
        assert.equal(list.scrollTop, 0);
        h.context.dropList$().props.children[0].props.onWheel();
        list.getBoundingClientRect = () => ({top: 100, bottom: 180, height: 80});
        h.context.commitScrollLayout$();
        assert.equal(list.scrollTop, 0);
    });
    await check('keyboard viewport shrink reveals active row unless user scrolled manually', () => {
        const h = endRowHost();
        const {list} = mountEndRow(h);
        h.context.commitScrollLayout$();
        list.getBoundingClientRect = () => ({top: 100, bottom: 160, height: 60});
        h.context.commitScrollLayout$();
        assert.equal(list.scrollTop, 290);
    });
    await check('new committed identity at the same index and reused DOM requests a new reveal', () => {
        const h = endRowHost();
        const {list} = mountEndRow(h);
        h.context.commitScrollLayout$();
        list.scrollTop = 0;
        h.context.visibleRows$[9] = {value$: 'new committed reference'};
        h.context.commitScrollLayout$();
        assert.equal(list.scrollTop, 250);
    });
    await check('lower reveal previews half the next row without clipping active row in a short viewport', () => {
        for (const [height, expected] of [[100, 272], [40, 320]]) {
            const h = endRowHost();
            const {list} = mountEndRow(h, height);
            h.context.visibleRows$.push({value$: 10});
            h.context.optionRefs$.current.set(10, {getBoundingClientRect: () => ({top: 450 - list.scrollTop, bottom: 494 - list.scrollTop})});
            h.context.commitScrollLayout$();
            assert.equal(list.scrollTop, expected);
            const active = h.context.optionRefs$.current.get(9).getBoundingClientRect();
            assert.ok(active.top >= 100);
            assert.ok(active.bottom <= 100 + height);
        }
    });
    await check('mobile panel has one search input and a labelled dialog', () => {
        const h = host({mobilePanelOpen$: true});
        const tree = h.context.dropList$();
        const elements = nodes(tree);
        assert.equal(tree.type, 'dialog');
        const inputs = elements.filter(node => node.type === 'input');
        assert.equal(inputs.length, 1);
        assert.equal(inputs[0].props['aria-activedescendant'], 'choices-option-0');
        assert.equal(tree.props.style.height, 420);
        assert.ok(elements.some(node => node.props.children.includes('Cancel')));
    });
    await check('native dialog cancellation also respects active composition', () => {
        const h = host({mobilePanelOpen$: true});
        h.state.state_choice_panel$ = 1;
        const dialog = h.context.dropList$();
        h.context.suggestions$.current.composing$ = true;
        const event = {preventDefault() {}, stopPropagation() {}};
        dialog.props.onCancel(event);
        assert.equal(h.state.state_choice_panel$, 1);
        assert.equal(h.state.state_edit_text$, 'mouse');
        h.context.suggestions$.current.composing$ = false;
        dialog.props.onCancel(event);
        assert.equal(h.state.state_choice_panel$, undefined);
        assert.equal(h.context.item$.data_path$, h.previous);
    });
    await check('modal locks root/body, contains boundary scrolling and restores the owner', () => {
        class TestNode {}
        const target = new TestNode();
        const listeners = new Map();
        const results = {scrollTop: 0, scrollHeight: 300, clientHeight: 100, contains: value => value === target};
        const dialog = {open: false, showModal() { this.open = true; }, close() { this.open = false; },
            addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: name => listeners.delete(name)};
        const document = {body: {style: {overflow: 'visible'}}, documentElement: {style: {overflow: 'auto'}}};
        const h = host({Node: TestNode, document, mobilePanelOpen$: true, choiceDialogRef$: {current: dialog},
            popupRef$: {current: results}, searchInputRef$: {current: null}});
        const cleanup = h.context.setupPanel$();
        assert.equal(dialog.open, true);
        assert.equal(document.body.style.overflow, 'hidden');
        assert.equal(document.documentElement.style.overflow, 'hidden');
        let prevented = 0;
        const wheel = deltaY => listeners.get('wheel')({target, deltaY, preventDefault: () => prevented++});
        wheel(-20); assert.equal(prevented, 1);
        wheel(20); assert.equal(prevented, 1);
        results.scrollTop = 200;
        wheel(20); assert.equal(prevented, 2);
        wheel(-20); assert.equal(prevented, 2);
        listeners.get('touchstart')({touches: [{clientY: 100}]});
        listeners.get('touchmove')({target, touches: [{clientY: 80}], preventDefault: () => prevented++});
        assert.equal(prevented, 3);
        results.scrollTop = 100;
        listeners.get('touchmove')({target, touches: [{clientY: 60}], preventDefault: () => prevented++});
        assert.equal(prevented, 3);
        cleanup();
        assert.equal(document.body.style.overflow, 'visible');
        assert.equal(document.documentElement.style.overflow, 'auto');
        assert.equal(dialog.open, false);
        assert.equal(listeners.size, 0);
    });
    console.log(`${passed} reference input controller checks passed. Browser/Safari coverage is not implied.`);
}
checkReferenceInput().catch(error => { console.error(error); process.exitCode = 1; });
