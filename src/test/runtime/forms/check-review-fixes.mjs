import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {parse} from '@babel/parser';

function check$() {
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
    const temporal$ = source$('src/platform/metadata/impl-metadata.ts');
    const bindingStart$ = form$.text$.indexOf('        const mainFieldKey$ =');
    const bindingEndText$ = '        setPrototypeOf(this, main$ ?? new md_root());';
    const bindingEnd$ = form$.text$.indexOf(bindingEndText$, bindingStart$);
    assert.ok(bindingStart$ >= 0 && bindingEnd$ > bindingStart$, 'RuntimeForm prototype binding boundary');
    const prototypeBinding$ = form$.text$.slice(bindingStart$, bindingEnd$ + bindingEndText$.length)
        .replaceAll('RuntimeForm.prototype', 'Form$.prototype');
    const members$ = (source$, class$, names$) => source$.body$.find(node$ =>
        node$?.type === 'ClassDeclaration' && node$.id.name === class$).body.body
        .filter(node$ => names$.includes(node$.key?.name)).map(source$.code$).join('\n');
    const host$ = {exports: {}, AbortController, folderCatalog$: () => false, STORE_PATH: Symbol('store'), PROXY_PATH: Symbol('path'),
        setPrototypeOf: Object.setPrototypeOf, md_root: class {},
        invalidateUI() {}, choiceValueIsFilled$: value$ => value$?.filled === true,
        mdNewInstance(json$) {return json$},
    };
    const code$ = helpers$.body$.filter(node$ => ['valuesIncludingInherited','entriesIncludingInherited'].includes(node$?.id?.name))
        .map(helpers$.code$).join('\n') + '\n' +
        `class Factory$ {${members$(metadata$, 'md_persistent', ['create_new_$'])}}\n` +
        `class Form$ {${members$(form$, 'RuntimeForm', ['modified$', 'modified_revision_$', 'lifetime_$', 'lifetime_signal_$',
            'main_field_$', 'visible_child_$', 'embedded_object_$', 'path_stored_data_$', 'item_stored_data_$', 'item_applies_to_object_$', 'item_read_only_$'])}
            rebind_$() {const main$ = undefined; ${prototypeBinding$}}
        }\n` +
        temporal$.code$(temporal$.body$.find(node$ => node$?.id?.name === 'mdNewTemporalFormat$')) +
        '\nObject.assign(exports, {Factory$, Form$, mdNewTemporalFormat$});';
    vm.runInNewContext(stripTypeScriptTypes(code$, {mode: 'transform'}), host$);

    const fields$ = Object.assign(Object.create({
        inherited$: {name$: 'inherited$', default_value$: 7},
        overridden$: {name$: 'overridden$', default_value$: 8},
        absent$: {name$: 'absent$', default_value$: null},
    }), {overridden$: {name$: 'overridden$', default_value$: 0}, own$: {name$: 'own$', default_value$: false}});
    host$.exports.Factory$.fields_$ = fields$;
    host$.exports.Factory$.adjust_value$ = () => ({});
    assert.deepEqual(host$.exports.Factory$.create_new_$(), {overridden$: 0, own$: false, inherited$: 7});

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
check$();
