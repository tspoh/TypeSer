// Executes production private get/save codec functions. Host metadata/transport are isolated;
// real descriptor materialization and canonical Ref identity are covered by the browser fixture.
async function checkPersistentCodec() {
    if (!process.env.TYPESER_CODEC_ZONE_CHILD) {
        const {spawnSync} = require('node:child_process');
        for (const zone of ['UTC', 'America/New_York']) {
            const result = spawnSync(process.execPath, [__filename], {env: {...process.env, TZ: zone, TYPESER_CODEC_ZONE_CHILD: '1'}, stdio: 'inherit'});
            if (result.status !== 0) throw new Error(`Codec matrix failed in ${zone}: ${result.error || result.status}`);
        }
        return;
    }
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');
    const parser = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    function extract(file, names) {
        const source = fs.readFileSync(path.resolve(__dirname, '../../../../' + file), 'utf8');
        const parsed = parser.parse(source, {sourceType: 'module', plugins: ['typescript']});
        return names.map(name => {
            const declaration = parsed.program.body.map(node => node.type === 'ExportNamedDeclaration' ? node.declaration : node)
                .find(node => node?.type === 'FunctionDeclaration' && node.id?.name === name);
            assert.ok(declaration, `Production function ${name} must exist`);
            return source.slice(declaration.start, declaration.end);
        }).join('\n');
    }
    const source = extract('src/platform/core/constants.ts', ['standardAttributeName$']) + '\n' +
        extract('src/platform/core/helpers.ts', ['storeOf$']) + '\n' +
        extract('src/platform/metadata/metadata.ts', ['metadataFieldId$']) + '\n' +
        extract('src/platform/metadata/impl-attr.ts', ['isCharacteristicTypeField$', 'isAccountingEnumType$', 'decodeAccountingEnum$']) + '\n' +
        extract('src/platform/metadata/reference-family.ts', ['isReferenceFamilyBase$', 'expandReferenceMembers$', 'expandUnionMemberTypes$']) + '\n' +
        extract('src/platform/metadata/impl-metadata.ts', ['serverTemporalText$', 'getImmutableDateInstance', 'unionReferenceTypeByCode$']) + '\n' +
        extract('src/platform/runtime/live-capabilities.ts', ['validMask$', 'objectCapabilities$']) + '\n' +
        extract('src/platform/runtime/server-temporal-wire.ts', ['normalizeServerTemporalJson$', 'normalizeServerFieldTemporalJson$']) + '\n' +
        extract('src/platform/runtime/custom-trigger-runtime.ts', ['customTriggerMessages$', 'callCustomTrigger$']) + '\n' +
        extract('src/platform/runtime/independent-info-register-runtime.ts', ['registerFields$', 'decodeRegisterRow$']) + '\n' +
        extract('src/platform/runtime/server-value-runtime.ts', ['serverReferenceValue$', 'isScalarType$', 'isObjectType$', 'isTypeOrDescendant$', 'serverFieldId$', 'materializeServerObjectJson$', 'materializeServerObjectValue$', 'materializeServerMetadataType$', 'materializeServerTypeValue$', 'materializeServerFieldValue$']) + '\n' +
        extract('src/platform/runtime/impl-ref.ts', ['isReadonlyPersistentReceiver$', 'persistentReferenceTypeCode$', 'strictReferenceGuidForType$', 'strictPersistentGuidForType$', 'getRef$']) + '\n' +
        extract('src/platform/runtime/persistent-runtime-api.ts', ['wireFieldId$', 'fieldByWireId$', 'strictUnionReference$', 'strictWireValue$', 'strictObjectJson$', 'strictResponseData$', 'strictPersistentData$', 'strictGetObjectResponse$', 'strictSaveObjectResponse$', 'persistentReferenceGetObject$', 'persistentObjectDelete$']);
    const executable = (await transformWithOxc(source, 'persistent-codec.ts')).code;
    class md_object {}
    class md_persistent extends md_object {}
    class sys_account_type extends md_object {}
    class sys_accounting_record_type extends md_object {}
    Object.assign(sys_account_type, {fields_$: {}, values_$: [{id$: 0}, {id$: 1}, {id$: 2}]});
    Object.assign(sys_accounting_record_type, {fields_$: {}, values_$: [{id$: 0}, {id$: 1}]});
    class md_scalar_ref_union {}
    class md_temporal {}
    class md_memory_object extends md_object {}
    class md_trigger {}
    class md_ref_union {}
    class attr_collection_list {}
    class attr_table {}
    class attr_tree {}
    class reference extends md_persistent {}
    class another_reference extends md_persistent {}
    Object.assign(reference, {code$: 42});
    Object.assign(another_reference, {code$: 43});
    class union extends md_scalar_ref_union {}
    Object.assign(union, {types_$: [reference, another_reference]});
    const scalar = {code$: 1, value_type$: {}};
    const ref = {code$: 2, value_type$: reference};
    const flexible = {code$: 3, value_type$: union};
    class row extends md_object {}
    Object.assign(row, {fields_$: {amount$: scalar, reference$: ref, flexible$: flexible}});
    const nested = {code$: 4, value_type$: row};
    const list = Object.assign(new attr_collection_list(), {code$: 5, value_type$: {fields_$: {value$: flexible}}});
    const table = Object.assign(new attr_table(), {code$: 6, value_type$: row});
    const tree = Object.assign(new attr_tree(), {code$: 7, value_type$: row});
    const standardAttributeIds = {ref$: -1, version$: -16, parent_id$: -17, posted$: -10, is_logged$: -10};
    Object.assign(reference, {name$: 'reference', empty_value_$: {ref_guid_$: '00000000-0000-0000-0000-00000000002a'},
        fields_$: {ref$: {...ref, name$: 'ref$', code$: -1}, version$: {name$: 'version$', code$: -16, value_type$: {}}, amount$: scalar, reference$: ref, flexible$: flexible, nested$: nested, values$: list, rows$: table, tree$: tree},
        adjust_value$: value => value});
    const context = {
        Error, Date, Map, sys_account_type, sys_accounting_record_type, standardAttributeIds, md_object, md_memory_object, md_trigger, md_ref_union, md_persistent, md_scalar_ref_union, md_temporal, attr_collection_list, attr_table, attr_tree,
        md_catalog: class {}, md_document: class {}, md_enum: class {}, md_characteristic_type_plan: class {},
        md_exchange_plan: class {}, md_chart_of_accounts: class {},
        allImmutableDates: new Map(), emptyImmutableDateTime: new Date('0001-01-01T00:00:00Z').getTime(), isString: value => typeof value === 'string',
        valuesIncludingInherited: fields => Object.values(fields), configurationRequestContext$: () => ({}), decodeOperationMessages$: () => [],
        sys_trigger_type: {custom_trigger$: {}},
        prepareReferencePresentations$: value => value, applyPreparedReferencePresentations$: () => {}, metadataTypeRoot$: type => type, decodedServerMessages$: () => [],
        failedSaveResponse$: () => {throw new Error('Save failed');}, operationResponseError$: () => new Error('Operation failed'),
        q_persistent_get_api_res: {fields_$: {data$: {code$: 1}, refs$: {code$: 2}, object_capabilities_$: {code$: 4}}},
        q_persistent_save_api_res: {fields_$: {data$: {code$: 1}, views$: {code$: 2}, object_capabilities_$: {code$: 4}}},
        isRef$: value => !!value?.ref_guid_$, fetchPost: () => {throw new Error('Unexpected transport request');},
        __IS_DEV__: true, STORE_PATH: Symbol('STORE_PATH'), STR_conf_mode_$: 'conf_mode_$', STR_ref_$: 'ref$', STR_ref_guid_$: 'ref_guid_$', MAX_PREDEFINED_REF$: 0xfffff,
        createObject: Object.create, defineProperty: Object.defineProperty, freezeAll: (...values) => values.forEach(Object.freeze),
        refTarget$: Object.getPrototypeOf,
    };
    vm.createContext(context);
    for (const name of ['attr_type', 'attr_type_list', 'attr_ref', 'attr_ref_list', 'attr_ref_union', 'attr_scalar_ref_union', 'attr_standard', 'md_boolean', 'md_number', 'md_string']) context[name] = class {};
    vm.runInContext(executable, context);
    const standardPost = Object.assign(new context.attr_standard(), {name$: 'posted$', code$: 0})
    const legacyPost = Object.assign(new context.attr_standard(), {name$: 'is_logged$', code$: 0})
    const oldDemoPost = {name$: 'posted$', code$: 4}
    for (const [field, id] of [[standardPost, -10], [legacyPost, -10], [oldDemoPost, 4]]) {
        const owner = {fields_$: {[field.name$]: field}}
        assert.equal(context.metadataFieldId$(field), id)
        assert.equal(context.fieldByWireId$(owner, id, 'Document').field$, field)
    }
    assert.throws(() => context.fieldByWireId$({fields_$: {posted$: oldDemoPost}}, -10, 'Document'), /unknown field/)
    let passed = 0;
    async function check(name, run) {await run(); passed++; console.log(`PASS ${name}`);}
    const empty = reference.empty_value_$.ref_guid_$;
    const otherEmpty = '00000000-0000-0000-0000-00000000002b';
    const ordinary = '01900000-0000-7000-8000-00000000002a';
    const predefined = '00000000-0000-0000-0000-00000001002a';
    for (const value of [null, [0, empty], [0, otherEmpty], [0, ordinary], [0, predefined], [2, 12], [2, 0], [3, ''], [1, 0]]) {
        await check(`scalar/ref/union/list/nested/table/tree wire ${JSON.stringify(value)}`, () => {
            const rowJson = {'1': 12, '2': ordinary, '3': value};
            let json = {'-1': ordinary, '-16': 1, ...rowJson, '4': rowJson, '5': [null, value, value], '6': [rowJson], '7': [rowJson, {...rowJson, '-17': 1}]};
            for (let repeat = 0; repeat < 5; repeat++) {
                const expected = JSON.stringify(json);
                assert.equal(JSON.stringify(context.strictWireValue$(flexible, value, 'union', reference)), JSON.stringify(value));
                const get = context.strictGetObjectResponse$(reference, {ok: 1, '1': json, '2': []});
                const save = context.strictSaveObjectResponse$(reference, {ok: 1, '1': json, '2': []});
                assert.equal(JSON.stringify(get.decoded$.value$), expected);
                assert.equal(JSON.stringify(save.decoded$.value$), expected);
                json = JSON.parse(JSON.stringify(save.decoded$.value$));
            }
        });
    }
    await check('account kinds and accounting sides use only their declared numeric IDs', () => {
        for (const type of [sys_account_type, sys_accounting_record_type]) {
            const read = value => context.strictWireValue$({value_type$: type}, value, 'accounting', reference);
            const view = value => context.materializeServerTypeValue$(type, value, new Map(), 'view', reference);
            for (const member of type.values_$) {
                assert.equal(read(member.id$), member.id$);
                assert.equal(view(member.id$), member);
            }
            assert.equal(view(null), null);
            for (const bad of [type.values_$.length, -1, 0.5, '1', true, [], {id$: 1}]) {
                assert.throws(() => read(bad), /unknown accounting enumeration ID/);
                assert.throws(() => view(bad), /unknown accounting enumeration ID/);
            }
        }
    });
    await check('ordinary objects still require a field-ID map in a view', () => {
        assert.throws(() => context.materializeServerTypeValue$(row, 0, new Map(), 'view', reference), /field-ID object/);
    });
    await check('optional object capabilities on get and save are validated independently from stored fields', () => {
        const data = {'-1': ordinary, '-16': 1};
        for (const decode of [context.strictGetObjectResponse$,context.strictSaveObjectResponse$]) {
            const plain = {ok:1,'1':data,'2':[]};
            const decision = {mask:3,reason:'Closed period',epoch:'v1'};
            assert.equal(decode(reference,plain).decoded$.value$.object_capabilities_$,undefined);
            assert.equal(JSON.stringify(decode(reference,{...plain,'4':decision}).decoded$.value$.object_capabilities_$),JSON.stringify(decision));
            assert.throws(() => decode(reference,{...plain,'4':{mask:128,epoch:'v1'}}),/capability response/);
            assert.throws(() => decode(reference,{...plain,'4':decision,'5':{}}),/unknown or missing/);
        }
    });
    for (const bad of [empty.toUpperCase(), empty.replaceAll('-', ''), ' ' + empty, empty + ' ', empty.slice(0, -1), empty.slice(0, -1) + 'g', '00000000-0000-0000-0000-00000000002c', '00000000-0000-0000-0000-000000000000']) {
        await check(`reject malformed/unknown reference payload ${JSON.stringify(bad)}`, () => {
            const invalid = /must be a canonical UUID|unknown or ambiguous type suffix/;
            assert.throws(() => context.strictWireValue$(flexible, [0, bad], 'union', reference), invalid);
            for (const field of [nested, list, table, tree]) {
                const value = field === nested ? {'3': [0, bad]} : field === list ? [[0, bad]] : [{'3': [0, bad]}];
                assert.throws(() => context.strictWireValue$(field, value, 'nested', reference), invalid);
            }
        });
    }
    await check('reject ambiguous allowed suffix through actual union/wire functions', () => {
        class duplicate extends md_persistent {}
        Object.assign(duplicate, {code$: 42});
        class ambiguous extends md_scalar_ref_union {}
        ambiguous.types_$ = [reference, duplicate];
        for (const guid of [empty, ordinary]) {
            assert.throws(() => context.strictWireValue$({value_type$: ambiguous}, [0, guid], 'union', reference), /Ambiguous reference type code/);
        }
    });
    await check('value UUID validation preserves canonical/suffix/type code constraints', () => {
        assert.equal(context.strictReferenceGuidForType$(reference, empty), empty);
        for (const bad of [null, 42, {}, empty.toUpperCase(), ordinary.replaceAll('-', ''), otherEmpty]) {
            assert.throws(() => context.strictReferenceGuidForType$(reference, bad));
        }
        for (const code of [Infinity, 0.5, -32769, 65536]) {
            assert.throws(() => context.strictReferenceGuidForType$({code$: code}, empty), /16-bit code/);
        }
        assert.equal(context.strictReferenceGuidForType$({code$: -1}, '00000000-0000-0000-0000-00000000ffff'), '00000000-0000-0000-0000-00000000ffff');
    });
    await check('invalid raw metadata codes fail before fallback or GUID soft rejection', () => {
        const zero = '00000000-0000-0000-0000-000000000000';
        const nonemptyZeroSuffix = '01900000-0000-7000-8000-000000000000';
        for (const code of [NaN, Infinity, -Infinity, 0.5, -32769, 65536, null, false, '', '42', [], {}, 42n, Symbol('code')]) {
            let sourceCalls = 0;
            const type = {code$: code, spec_$: {staticFieldValues$: () => {sourceCalls++; return {code$: 42};}}};
            assert.throws(() => context.persistentReferenceTypeCode$(type), /16-bit code/);
            assert.throws(() => context.strictReferenceGuidForType$(type, zero), /16-bit code/);
            assert.throws(() => context.strictPersistentGuidForType$(type, nonemptyZeroSuffix), /16-bit code/);
            for (const input of [undefined, null, '', 0, 1, 'invalid', nonemptyZeroSuffix]) {
                assert.throws(() => context.getRef$(type, input), /16-bit code/);
            }
            assert.equal(sourceCalls, 0, 'Invalid runtime code must not evaluate a valid fallback');
        }
    });
    await check('invalid selected source metadata codes fail before bitwise coercion', () => {
        const zero = '00000000-0000-0000-0000-000000000000';
        for (const runtimeCode of [undefined, 0]) for (const sourceCode of [NaN, Infinity, -Infinity, 0.5, -32769, 65536, null, false, '', '42', [], {}, 42n, Symbol('code')]) {
            const type = {code$: runtimeCode, spec_$: {staticFieldValues$: () => ({code$: sourceCode})}};
            assert.throws(() => context.persistentReferenceTypeCode$(type), /16-bit code/);
            assert.throws(() => context.strictReferenceGuidForType$(type, zero), /16-bit code/);
            assert.throws(() => context.strictPersistentGuidForType$(type, ordinary), /16-bit code/);
            assert.throws(() => context.getRef$(type, 1), /16-bit code/);
            assert.throws(() => context.getRef$(type), /16-bit code/);
        }
    });
    await check('selected valid runtime/source codes retain bootstrap and signed boundaries', () => {
        function fixture(runtimeCode, sourceCode, selectedCode, sourceProcessed = false) {
            class typedReference extends md_persistent {}
            let sourceCalls = 0;
            Object.assign(typedReference, {code$: runtimeCode, instances_$: new Map(),
                spec_$: {staticFieldValues$: sourceProcessed ? 1 : () => {sourceCalls++; return {code$: sourceCode};}},
                empty_value_$: {}, adjust_value$: () => Object.assign(new typedReference(), {[context.STORE_PATH]: {}})});
            const suffix = (selectedCode & 0xffff).toString(16).padStart(4, '0');
            const zero = '00000000-0000-0000-0000-00000000' + suffix;
            const compact = '00000000-0000-0000-0000-00000001' + suffix;
            const guid = '01900000-0000-7000-8000-00000000' + suffix;
            assert.equal(context.persistentReferenceTypeCode$(typedReference), selectedCode);
            assert.equal(context.strictReferenceGuidForType$(typedReference, zero), zero);
            assert.equal(context.strictPersistentGuidForType$(typedReference, guid), guid);
            assert.throws(() => context.strictPersistentGuidForType$(typedReference, zero), /must not be an empty reference/);
            assert.equal(context.getRef$(typedReference, 1).ref_guid_$, compact);
            const ref = context.getRef$(typedReference, guid);
            assert.equal(ref.ref_guid_$, guid);
            assert.equal(context.getRef$(typedReference, guid), ref, 'Production getRef$ must retain class-local canonical identity');
            assert.equal(context.getRef$(typedReference, ref), ref);
            for (const input of [undefined, null, '', 0, zero, NaN, Infinity, -1, 0.5, 0x100000, 'invalid', '01900000-0000-7000-8000-000000001234']) {
                assert.equal(context.getRef$(typedReference, input), typedReference.empty_value_$, 'GUID/value soft invalid behavior must remain');
            }
            assert.equal(sourceCalls > 0, !sourceProcessed && (runtimeCode === undefined || runtimeCode === 0), 'Only an available bootstrap source must be evaluated');
        }
        md_persistent.instances_$ = new Map();
        for (const code of [-32768, -1, 1, 42, 65535]) {
            fixture(code, NaN, code); // Unselected stale/invalid spec is deliberately ignored.
            fixture(0, code, code);
            fixture(undefined, code, code);
        }
        for (const runtimeCode of [undefined, 0]) for (const sourceCode of [undefined, 0]) fixture(runtimeCode, sourceCode, 0);
        fixture(0, undefined, 0, true);
        for (const type of [{}, {code$: 0}, {code$: undefined, spec_$: {}}, {code$: 0, spec_$: {}}, {code$: 0, spec_$: {staticFieldValues$: 1}}]) {
            assert.equal(context.persistentReferenceTypeCode$(type), 0, 'Absent source/spec must retain bootstrap zero');
            assert.equal(context.strictReferenceGuidForType$(type, '00000000-0000-0000-0000-000000000000'), '00000000-0000-0000-0000-000000000000');
        }
    });
    await check('identity helper and ordinary/root ref retain nonempty constraint', () => {
        assert.equal(context.strictPersistentGuidForType$(reference, ordinary), ordinary);
        assert.equal(context.strictPersistentGuidForType$(reference, predefined), predefined);
        assert.throws(() => context.strictPersistentGuidForType$(reference, empty), /must not be an empty reference/);
        assert.throws(() => context.strictWireValue$(ref, empty, 'ordinary ref'), /must not be an empty reference/);
        assert.equal(context.strictWireValue$(ref, null, 'ordinary ref'), null);
        for (const operation of ['strictGetObjectResponse$', 'strictSaveObjectResponse$']) {
            assert.throws(() => context[operation](reference, {ok: 1, '1': {'-1': empty, '-16': 1, '3': [0, empty]}, '2': []}), /must not be an empty reference/);
        }
    });
    await check('get/delete empty identities fail before transport', async () => {
        await assert.rejects(() => context.persistentReferenceGetObject$.call({metadata_$: reference, ref_guid_$: empty}), /must not be an empty reference/);
        await assert.rejects(() => context.persistentObjectDelete$.call({metadata_$: reference, ref$: {ref_guid_$: empty}}), /loaded persistent object/);
    });
    await check('recursive object/collection/tree validation remains strict', () => {
        for (const json of [{'0': 1}, {'03': [0, empty]}, {'99': 1}, {'4': {'99': 1}}, {'5': {}}, {'6': [[0, empty]]}, {'7': [{'-17': 1, '3': [0, empty]}]}]) {
            assert.throws(() => context.strictObjectJson$(reference, json, 'object'));
        }
    });
    class temporal extends md_temporal {}
    const timestampKind = {metadata_$: {values_$: {}}};
    timestampKind.metadata_$.values_$.timestamp$ = timestampKind;
    temporal.adjust_value$ = value => context.getImmutableDateInstance(value, timestampKind);
    const instant = {name$: 'instant$', code$: 8, value_type$: temporal};
    flexible.name$ = 'flexible$';
    union.adjust_value$ = value => value === null ? null : value[0] === 4 ? temporal.adjust_value$(value[1]) : value;
    class temporalRow extends md_memory_object {}
    temporalRow.fields_$ = {instant$: instant, flexible$: flexible};
    temporalRow.adjust_value$ = value => value;
    const temporalList = Object.assign(new attr_collection_list(), {name$: 'instants$', code$: 9, value_type$: {fields_$: {value$: instant}}});
    const unionList = {...list}; Object.setPrototypeOf(unionList, attr_collection_list.prototype); unionList.name$ = 'values$';
    const temporalNested = {name$: 'nested$', code$: 4, value_type$: temporalRow};
    const temporalTable = Object.assign(new attr_table(), {name$: 'rows$', code$: 6, value_type$: temporalRow});
    const temporalTree = Object.assign(new attr_tree(), {name$: 'tree$', code$: 7, value_type$: temporalRow});
    class temporalOutput extends md_memory_object {}
    temporalOutput.fields_$ = {instant$: instant, flexible$: flexible, instants$: temporalList, values$: unionList, nested$: temporalNested, rows$: temporalTable, tree$: temporalTree};
    // Host adjustment is isolated; actual immutable Date conversion and all operation decoders execute above.
    temporalOutput.adjust_value$ = value => Object.assign(new temporalOutput(), {json: value});
    const trigger = Object.assign(new md_trigger(), {code$: 88, predefined_name$: 'temporal_probe$', trigger_type$: context.sys_trigger_type.custom_trigger$, in_type$: temporalOutput, out_type$: temporalOutput});
    const triggerInput = Object.assign(new temporalOutput(), {toJSON: () => ({})});
    const previousFields = reference.fields_$;
    reference.fields_$ = {...previousFields, ...temporalOutput.fields_$};
    for (const [text, expected] of [
        ['2026-01-02T12:00:00', '2026-01-02T12:00:00.000Z'], ['2026-07-02 12:00:00', '2026-07-02T12:00:00.000Z'],
        ['0001-01-01T00:00:00', '0001-01-01T00:00:00.000Z'], ['2026-07-02T12:00:00Z', '2026-07-02T12:00:00.000Z'],
        ['2026-07-02T12:00:00.123', '2026-07-02T12:00:00.123Z'], ['2024-02-29T23:59:59.999Z', '2024-02-29T23:59:59.999Z'],
        ['2026-01-02T12:00:00-05:00', '2026-01-02T17:00:00.000Z'], ['2026-07-02T12:00:00-04:00', '2026-07-02T16:00:00.000Z'],
    ]) await check(`all server temporal channels ${process.env.TZ} ${text}`, async () => {
        const rowJson = {'8': text, '3': [4, text]};
        const json = {...rowJson, '9': [text, null, text], '5': [[4, text], null], '4': rowJson, '6': [rowJson], '7': [rowJson, {...rowJson, '-17': 1}]};
        const before = JSON.stringify(json);
        const normalize = context.normalizeServerTemporalJson$(temporalOutput, json, 'output');
        assert.equal(JSON.stringify(json), before, 'Shared traversal must preserve input');
        assert.equal(JSON.stringify(context.normalizeServerTemporalJson$(temporalOutput, normalize, 'repeated')), JSON.stringify(normalize));
        const expectedText = context.serverTemporalText$(text, 'temporal');
        assert.equal(normalize['8'], expectedText); assert.equal(normalize['3'][1], expectedText);
        assert.equal(normalize['9'][0], expectedText); assert.equal(normalize['9'][1], null);
        assert.equal(normalize['5'][0][1], expectedText); assert.equal(normalize['5'][1], null);
        for (const item of [normalize['4'], ...normalize['6'], ...normalize['7']]) {assert.equal(item['8'], expectedText); assert.equal(item['3'][1], expectedText);}
        assert.equal(context.materializeServerTypeValue$(temporal, text, new Map(), 'scalar', temporalOutput).toISOString(), expected);
        assert.equal(context.materializeServerTypeValue$(union, [4, text], new Map(), 'union', temporalOutput).toISOString(), expected);
        for (const field of Object.values(temporalOutput.fields_$)) {
            const result = context.materializeServerFieldValue$(field, json[String(field.code$)], new Map(), field.name$, temporalOutput);
            function assertDates(item) {
                if (item instanceof Date) assert.equal(item.toISOString(), expected);
                else if (Array.isArray(item)) item.forEach(assertDates);
                else if (item && typeof item === 'object') Object.values(item).forEach(assertDates);
            }
            assertDates(result);
        }
        assert.equal(JSON.stringify(json), before, 'Server-value must preserve input');
        context.fetchPost = async () => ({ok: 1, data: json});
        assert.equal(JSON.stringify((await context.callCustomTrigger$(trigger, triggerInput)).data.json), JSON.stringify(normalize));
        assert.equal(JSON.stringify(context.decodeRegisterRow$(temporalOutput, json).json), JSON.stringify(normalize));
        const persistentJson = {'-1': ordinary, '-16': 1, ...json};
        const persistentBefore = JSON.stringify(persistentJson);
        for (const operation of ['strictGetObjectResponse$', 'strictSaveObjectResponse$']) {
            let roundTrip = persistentJson;
            for (let repeat = 0; repeat < 5; repeat++) {
                const decoded = context[operation](reference, {ok: 1, '1': roundTrip, '2': []}).decoded$.value$;
                for (const [id, item] of Object.entries(normalize)) assert.equal(JSON.stringify(decoded[id]), JSON.stringify(item));
                assert.equal(temporal.adjust_value$(decoded['8']).toISOString(), expected);
                assert.equal(union.adjust_value$(decoded['3']).toISOString(), expected);
                roundTrip = JSON.parse(JSON.stringify(decoded));
            }
            assert.equal(JSON.stringify(persistentJson), persistentBefore, 'Persistent decoder must preserve input');
        }
        assert.equal(JSON.stringify(json), before, 'CustomTrigger/register must preserve input');
        assert.equal(temporal.adjust_value$(normalize['8']).toISOString(), expected);
        assert.equal(union.adjust_value$(normalize['3']).toISOString(), expected);
    });
    reference.fields_$ = previousFields;
    await check('CustomTrigger hydrates bundled reference presentations only after successful materialization', async () => {
        const refs = [{'-1':ordinary,'-16':1}];
        const events = [];
        const prepare = context.prepareReferencePresentations$, apply = context.applyPreparedReferencePresentations$;
        const adjust = temporalOutput.adjust_value$;
        context.prepareReferencePresentations$ = (received, root) => {assert.equal(received,refs);assert.equal(root,temporalOutput);events.push('prepare');return received;};
        context.applyPreparedReferencePresentations$ = value => {assert.equal(value,refs);events.push('apply');};
        temporalOutput.adjust_value$ = value => {events.push('materialize');return adjust(value);};
        context.fetchPost = async () => ({ok:1,data:{},refs});
        assert.equal((await context.callCustomTrigger$(trigger,triggerInput)).ok,1);
        assert.deepEqual(events,['prepare','materialize','apply']);
        events.length=0;
        temporalOutput.adjust_value$=()=>{events.push('materialize');throw new Error('Invalid nested persistent object');};
        assert.equal((await context.callCustomTrigger$(trigger,triggerInput)).ok,0);
        assert.deepEqual(events,['prepare','materialize']);
        events.length=0;
        context.fetchPost=async()=>({ok:0,data:null,refs});
        assert.equal((await context.callCustomTrigger$(trigger,triggerInput)).ok,0);
        assert.deepEqual(events,[]);
        context.prepareReferencePresentations$=prepare;context.applyPreparedReferencePresentations$=apply;temporalOutput.adjust_value$=adjust;
    });
    await check('CustomTrigger admits only exact numeric success before materialization and refs', async () => {
        const events = [];
        const prepare = context.prepareReferencePresentations$, apply = context.applyPreparedReferencePresentations$;
        const adjust = temporalOutput.adjust_value$;
        context.prepareReferencePresentations$ = value => {events.push('prepare');return value;};
        context.applyPreparedReferencePresentations$ = () => events.push('apply');
        temporalOutput.adjust_value$ = value => {events.push('materialize');return adjust(value);};
        for (const ok of [0, 1.9, -1, '0', 'false', '1', true, null, undefined, {}, []]) {
            context.fetchPost = async () => ({ok, data:{}, refs:[]});
            const response = await context.callCustomTrigger$(trigger, triggerInput);
            assert.equal(response.ok, 0, `Reject malformed status ${JSON.stringify(ok)}`);
            assert.equal(response.data, null);
            assert.deepEqual(events, [], 'Refused status must not materialize or hydrate references');
        }
        context.fetchPost = async () => ({ok:1, data:{}, refs:[]});
        assert.equal((await context.callCustomTrigger$(trigger, triggerInput)).ok, 1);
        assert.deepEqual(events, ['prepare','materialize','apply']);
        context.prepareReferencePresentations$=prepare;context.applyPreparedReferencePresentations$=apply;temporalOutput.adjust_value$=adjust;
    });
    await check('local direct temporal adjustment remains local and explicit zones remain authoritative', () => {
        const local = temporal.adjust_value$('2026-07-02T12:00:00').toISOString();
        assert.equal(local, process.env.TZ === 'UTC' ? '2026-07-02T12:00:00.000Z' : '2026-07-02T16:00:00.000Z');
        assert.throws(() => context.normalizeServerTemporalJson$(temporal, 12, 'temporal'), /temporal string/);
        assert.throws(() => context.decodeRegisterRow$(temporalOutput, {'999': 1}), /unknown or missing/);
        const materializedReference = Object.assign(new reference(), {ref_guid_$: ordinary});
        assert.equal(context.normalizeServerTemporalJson$(reference, materializedReference, 'ref'), materializedReference);
        assert.equal(context.normalizeServerTemporalJson$(reference, reference, 'class token'), reference);
    });
    console.log(`PASS: ${passed} persistent/server codec groups in ${process.env.TZ} (five get/save cycles per accepted reference vector)`);
}

checkPersistentCodec().catch(error => {console.error(error); process.exitCode = 1;});
