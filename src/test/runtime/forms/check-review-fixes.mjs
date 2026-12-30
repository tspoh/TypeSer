import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {parse} from '@babel/parser';
import {transformWithOxc} from 'vite';
import {getFormDataByPath} from '../../../platform/ui/form/form-data-path.ts';

async function check$() {
    assert.equal(process.argv.length, 2, 'check-review-fixes takes no arguments');
    function source$(file$) {
        const text$ = fs.readFileSync(file$, 'utf8');
        const body$ = parse(text$, {sourceType: 'module', plugins: file$.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript']}).program.body
            .map(node$ => node$.type === 'ExportNamedDeclaration' ? node$.declaration : node$);
        return {text$, body$, code$: node$ => text$.slice(node$.start, node$.end)};
    }
    const helpers$ = source$('src/platform/core/helpers.ts');
    const form$ = source$('src/platform/ui/form/runtime-form.tsx');
    const metadata$ = source$('src/platform/metadata/metadata.ts');
    const items$ = source$('src/platform/ui/model/ui-items.tsx');
    const temporal$ = source$('src/platform/metadata/impl-metadata.ts');
    const view$ = source$('src/platform/query/dynamic-view-ui.tsx');
    const bindingStart$ = form$.text$.indexOf('        const mainFieldKey$ =');
    const bindingEndText$ = '        setPrototypeOf(this, main$ ?? new md_root());';
    const bindingEnd$ = form$.text$.indexOf(bindingEndText$, bindingStart$);
    assert.ok(bindingStart$ >= 0 && bindingEnd$ > bindingStart$, 'RuntimeForm prototype binding boundary');
    const prototypeBinding$ = form$.text$.slice(bindingStart$, bindingEnd$ + bindingEndText$.length)
        .replaceAll('RuntimeForm.prototype', 'Form$.prototype');
    const members$ = (source$, class$, names$) => source$.body$.find(node$ =>
        node$?.type === 'ClassDeclaration' && node$.id.name === class$).body.body
        .filter(node$ => names$.includes(node$.key?.name)).map(source$.code$).join('\n');
    const host$ = {exports: {}, AbortController, Date, getFormDataByPath, attr_standard: class {}, md_document: class {},
        md_catalog: class {}, md_characteristic_type_plan: class {}, md_chart_of_accounts: class {},
        sys_account_type: {active_passive$: {}, active$: {}},
        ui_enum_warning_on_edit_representation: {auto$: {}, show$: {}, dont_show$: {}}, folderCatalog$: () => false, STORE_PATH: Symbol('store'), PROXY_PATH: Symbol('path'),
        setPrototypeOf: Object.setPrototypeOf, md_root: class {}, listSettingLocked$: mode$ => mode$ === 'locked',
        invalidateUI() {}, choiceValueIsFilled$: value$ => value$?.filled === true,
        mdNewInstance(json$) {return json$},
    };
    const code$ = helpers$.body$.filter(node$ => ['valuesIncludingInherited','entriesIncludingInherited'].includes(node$?.id?.name))
        .map(helpers$.code$).join('\n') + '\n' +
        metadata$.code$(metadata$.body$.find(node$ => node$?.id?.name === "documentDay$")) + "\n" +
        items$.body$.filter(node$ => ["editWarning$", "skipOnDataEntry$"].includes(node$?.id?.name)).map(items$.code$).join("\n") + "\n" +
        `exports.Report$ = class {${members$(view$, 'sys_ui_f_dynamic_view', ['active_filter_rows_$', 'report_caption_$'])}}\n` +
        `class Factory$ {${members$(metadata$, 'md_persistent', ['create_new_$'])}}\n` +
        `class Form$ {${members$(form$, 'RuntimeForm', ['modified$', 'modified_revision_$', 'lifetime_$', 'lifetime_signal_$',
            'main_field_$', 'visible_child_$', 'embedded_object_$', 'path_stored_data_$', 'item_stored_data_$', 'item_applies_to_object_$', 'item_read_only_$'])}
            rebind_$() {const main$ = undefined; ${prototypeBinding$}}
        }\n` +
        temporal$.code$(temporal$.body$.find(node$ => node$?.id?.name === 'mdNewTemporalFormat$')) +
        '\nObject.assign(exports, {Factory$, Form$, mdNewTemporalFormat$, documentDay$, editWarning$, skipOnDataEntry$});';
    vm.runInNewContext(stripTypeScriptTypes(code$), host$);

    const fields$ = Object.assign(Object.create({
        inherited$: {name$: 'inherited$', default_value$: 7},
        overridden$: {name$: 'overridden$', default_value$: 8},
        absent$: {name$: 'absent$', default_value$: null},
    }), {overridden$: {name$: 'overridden$', default_value$: 0}, own$: {name$: 'own$', default_value$: false}});
    host$.exports.Factory$.fields_$ = fields$;
    host$.exports.Factory$.adjust_value$ = () => ({});
    assert.deepEqual(host$.exports.Factory$.create_new_$(), {overridden$: 0, own$: false, inherited$: 7});

    const {documentDay$, Factory$, editWarning$, skipOnDataEntry$} = host$.exports;
    Factory$.fields_$ = {account_type$: {name$: 'account_type$'}};
    Factory$.adjust_value$ = () => new host$.md_chart_of_accounts();
    assert.equal(Factory$.create_new_$().account_type$, host$.sys_account_type.active_passive$);
    Factory$.fields_$.account_type$.default_value$ = host$.sys_account_type.active$;
    assert.equal(Factory$.create_new_$().account_type$, host$.sys_account_type.active$);
    for (const stamp$ of ['2026-01-01T00:30:15Z', '2026-06-30T23:30:00Z']) {
        const now$ = new Date(stamp$);
        assert.equal(documentDay$(now$).getTime(), Date.UTC(now$.getFullYear(), now$.getMonth(), now$.getDate()));
    }
    const empty$ = new Date('0001-01-01T00:00:00Z');
    const date$ = Object.assign(new host$.attr_standard(), {name$: 'date$', value_type$: {empty_value_$: empty$}});
    Factory$.fields_$ = {date$};
    Factory$.adjust_value$ = () => Object.assign(new host$.md_document(), {date$: new Date(empty$)});
    assert.equal(Factory$.create_new_$().date$.getTime(), documentDay$().getTime());
    date$.default_value$ = new Date('2024-03-03T10:11:12.123Z');
    assert.equal(Factory$.create_new_$().date$, date$.default_value$);
    delete date$.default_value$;
    Factory$.adjust_value$ = () => ({date$: empty$});
    assert.equal(Factory$.create_new_$().date$, empty$);
    const modes$ = host$.ui_enum_warning_on_edit_representation;
    for (const type$ of [host$.md_document, host$.md_catalog, host$.md_characteristic_type_plan]) for (const initial$ of ['', 0, 'A-0001', 42]) {
        const code$ = new host$.attr_standard();
        const metadata_$ = {fields_$: {code$}};
        const main$ = Object.assign(new type$(), {metadata_$, code$: initial$});
        const field$ = {attributes$: {data_path$: code$}, form$: {parameters$: {main$}}};
        const message$ = type$ === host$.md_document ? 'Document numbers are assigned automatically.\nContinue editing?'
            : 'Codes are assigned automatically.\nContinue editing?';
        assert.equal(editWarning$(field$), message$);
        assert.equal(skipOnDataEntry$(field$), true);
        assert.equal(skipOnDataEntry$({...field$, skip_on_input$: false}), false);
        field$.warning_on_edit_representation$ = modes$.dont_show$;
        assert.equal(editWarning$(field$), undefined);
        field$.warning_on_edit_representation$ = modes$.auto$;
        metadata_$.auto_numbering$ = null;
        assert.equal(editWarning$(field$), message$);
        metadata_$.auto_numbering$ = false;
        assert.equal(editWarning$(field$), undefined);
        metadata_$.auto_numbering$ = true;
        assert.equal(editWarning$(field$), message$);
        field$.attributes$.data_path$ = new host$.attr_standard();
        assert.equal(editWarning$(field$), undefined);
        field$.warning_on_edit_representation$ = modes$.show$;
        assert.equal(editWarning$(field$), 'Continue editing?');
        field$.warning_on_edit$ = 'Replace?';
        assert.equal(editWarning$(field$), 'Replace?');
    }

    const report$ = new host$.exports.Report$();
    const group$ = {use$: false};
    const row$ = presentation$ => ({[host$.STORE_PATH]: {filter_item$: {use$: true, presentation$}}});
    const child$ = row$('Nested condition');
    const branch$ = {[host$.STORE_PATH]: {filter_item_group$: group$}, children: [child$]};
    const rows$ = [row$('Warehouse = West'), branch$];
    const filter$ = {items$: rows$};
    report$.automatic_group_columns_$ = () => [];
    report$.search_state_$ = {applied$: {text$: 'tea', conditions$: []}};
    report$.data_path$ = {settings$: {firstRow: {filter$}}};
    assert.equal(report$.report_caption_$(), 'Warehouse = West · Search: tea');
    group$.use$ = true;
    assert.equal(report$.report_caption_$(), 'List filter group · Search: tea');
    group$.view_mode$ = 'locked';
    assert.equal(report$.report_caption_$(), 'Warehouse = West · Search: tea');
    group$.view_mode$ = undefined;
    filter$.view_mode$ = 'locked';
    assert.equal(report$.report_caption_$(), 'Search: tea', 'A locked root hides both conditions and groups');
    report$.search_state_$.applied$.text$ = '';
    assert.equal(report$.report_caption_$(), '');
    filter$.view_mode$ = undefined;
    child$[host$.STORE_PATH].filter_item$.view_mode$ = 'locked';
    assert.equal(report$.report_caption_$(), 'Warehouse = West');
    child$[host$.STORE_PATH].filter_item$.view_mode$ = undefined;
    child$[host$.STORE_PATH].filter_item$.use$ = false;
    assert.equal(report$.report_caption_$(), 'Warehouse = West');
    branch$.children.length = 0;
    assert.equal(report$.report_caption_$(), 'Warehouse = West', 'An empty group must not obscure an active condition');
    rows$.shift();
    assert.equal(report$.report_caption_$(), '');
    branch$.children.push({[host$.STORE_PATH]: {filter_item_group$: {use$: true}}, children: [row$('Deep')]});
    assert.equal(report$.report_caption_$(), 'List filter group');

    // Exercise the actual edit entry points without mounting a browser or opening a native picker.
    const input$ = source$('src/platform/ui/field/field-input/FieldInputJSX.tsx');
    const body$ = input$.body$.find(node$ => node$?.id?.name === 'FieldInputJSX').body.body;
    const actions$ = ['openDropList$', 'openTypeList$', 'startChoice$', 'startCreate$'];
    const handlers$ = body$.filter(node$ => node$.type === 'FunctionDeclaration' &&
        [...actions$, 'beginEdit$', 'confirmEdit$'].includes(node$.id.name)).map(input$.code$);
    const initial$ = body$.find(node$ => node$.expression?.callee?.name === 'useLayoutEffect' &&
        input$.code$(node$).includes('cell$.initial_text$'));
    let prompts$ = 0, accept$ = false;
    const edits$ = [];
    const editHost$ = {
        warning$: 'Replace?', approved$: {current: false}, caption$: 'Document number',
        beforeSelection$: {}, pendingEdit$: {}, dataPathValue$: undefined,
        nativeInputElement$: () => null, fieldCurrent$: () => true,
        disabled$: false, readOnly$: false, inputProcessing$: false, password$: false, filterText$: '',
        dropListAvailable$: true, choiceActionAvailable$: true, choiceLifetime$: {}, item$: {}, itemStore$: {},
        runtimeProps$: {}, runtimeItem$: {form$: {
            item_read_only_$: () => false,
            async confirm_edit_$(text, caption) {
                assert.equal(text, 'Replace?');
                assert.equal(caption, 'Document number');
                prompts$++;
                return accept$;
            },
        }, elementRef$: {current: null}},
        mobileChoiceAvailable$: false, typeChoiceRows$: [], initialActiveIndex$() {}, rerenderItem$() {},
        focusInput$() {}, selectInput$() {}, createChoiceAllowed$: () => true,
        runUiIntent$(_, check$, act$) {act$(); return Promise.resolve();},
        continueStartChoice$: () => edits$.push('select'), referenceDialog$: () => edits$.push('create'),
        cell$: {initial_text$: '7'}, useLayoutEffect: run$ => run$(), numberType$: false,
        editTextChange$: t$ => edits$.push(t$), numericInteraction$: {current: {replace_$: t$ => edits$.push(Number(t$))}},
    };
    vm.runInNewContext(stripTypeScriptTypes(handlers$.join('\n') +
        '\nfunction initial$(){' + input$.code$(initial$) + '}'), editHost$);
    const settle$ = () => new Promise(resolve => setImmediate(resolve));
    for (const name$ of [...actions$, 'initial$']) { editHost$[name$](); await settle$(); }
    editHost$.numberType$ = true;
    editHost$.initial$();
    await settle$();
    assert.equal(prompts$, 6);
    assert.deepEqual(edits$, []);
    assert.deepEqual(editHost$.runtimeProps$, {});
    accept$ = true;
    for (const name$ of [...actions$, 'initial$']) { editHost$[name$](); await settle$(); }
    assert.equal(prompts$, 7, 'Approval is reused until focus leaves the field');
    assert.equal(editHost$.runtimeProps$.state_drop_list_open$, 1);
    assert.deepEqual(edits$, ['select', 'create', 7]);

    const picker$ = source$('src/platform/ui/field/field-input/temporal-input.tsx');
    const render$ = picker$.code$(picker$.body$.find(node$ => node$?.id?.name === 'TemporalInput'));
    const calendar$ = {React: {createElement: (type, props, ...children) => ({type, props, children})},
        useRef: current => ({current}), styles: {}, temporalKind$: () => undefined, formatTemporal$: value => value};
    vm.runInNewContext((await transformWithOxc(render$, 'picker.tsx', {jsx: {runtime: 'classic'}})).code, calendar$);
    accept$ = editHost$.approved$.current = false;
    const pickerView$ = calendar$.TemporalInput({type$: {empty_value_$: new Date(0), adjust_value$: value => value},
        value$: new Date('2026-01-01T00:00:00Z'), show_picker$: true, before_edit_$: editHost$.beginEdit$,
        on_change$: value => edits$.push(value)});
    const [native$, button$] = pickerView$.children[1].children;
    native$.props.ref.current = {showPicker: () => edits$.push('picker')};
    const target$ = {value: '2026-01-02T00:00'};
    button$.props.onClick();
    await settle$();
    native$.props.onChange({currentTarget: target$});
    await settle$();
    assert.equal(target$.value, '2026-01-01T00:00:00.000');
    assert.deepEqual(edits$, ['select', 'create', 7]);
    accept$ = true;
    button$.props.onClick();
    await settle$();
    native$.props.onChange({currentTarget: {value: '2026-01-02T00:00'}});
    assert.deepEqual(edits$.slice(-2), ['picker', '2026-01-02T00:00Z']);
    assert.equal(prompts$, 10);
    editHost$.approved$.current = false;
    const replayed$ = [];
    editHost$.beginEdit$(() => replayed$.push('first'));
    editHost$.beginEdit$(() => replayed$.push('second'));
    assert.deepEqual(replayed$, []);
    await settle$();
    assert.equal(prompts$, 11);
    assert.deepEqual(replayed$, ['first']);
    editHost$.approved$.current = false;
    editHost$.beginEdit$(() => replayed$.push('stale'));
    editHost$.item$.data_path$ = 'other';
    await settle$();
    assert.equal(editHost$.approved$.current, false);
    assert.deepEqual(replayed$, ['first']);
    console.log('PASS report caption, React edit confirmation, choices, cell entry, native picker, duplicate and stale edits');

    function makeForm$() {
        const instance$ = new host$.exports.Form$();
        Object.assign(instance$, {layout_states_$: {modified$: false}, notify_modified_tree_$() {}, parameters$: {},
            Form$: {read_only$: true}, items$: {},
        });
        instance$.rebind_$();
        assert.equal(instance$.modified_revision_$, 0, 'Dirty revision must survive the actual RuntimeForm prototype binding');
        return instance$;
    }
    const inheritedForm$ = makeForm$();
    const inheritedFields$ = Object.create({draft$: {name$: 'draft$', main_field$: true, stored_data$: true}});
    inheritedForm$.metadata_$ = inheritedForm$.form_class_$ = {fields_$: inheritedFields$};
    inheritedForm$.draft$ = {};
    const item$ = {data_path$: inheritedForm$.draft$,
        [host$.STORE_PATH]: {data_path$: {[host$.PROXY_PATH]: ['draft$']}}};
    inheritedForm$.items$ = {draft: item$};
    assert.equal(inheritedForm$.main_field_$, item$);
    assert.equal(inheritedForm$.item_stored_data_$(item$), true);
    assert.equal(inheritedForm$.item_read_only_$(item$), true);
    assert.equal(inheritedForm$.item_stored_data_$({bound_path_$: () => ['draft$','value$']}), true);
    inheritedFields$.draft$ = {name$: 'draft$', main_field$: false, stored_data$: false};
    assert.equal(inheritedForm$.main_field_$, undefined);
    assert.equal(inheritedForm$.item_read_only_$(item$), false, 'Own descriptor shadows the inherited descriptor');

    class Format$ {}
    const canonical$ = {id$: 2};
    Format$.fields_$ = Object.create({month$: {name$: 'month$', code$: 42, value_type$: {values_$: {short$: canonical$}}}});
    assert.equal(host$.exports.mdNewTemporalFormat$.call(Format$, {42: {id$: 2}})[42], canonical$);
    console.log('PASS inherited defaults/overrides, main item, direct/path stored data/read-only and temporal enum ID decoding');
}
await check$();
