// C01/M4: isolated production cache workload; no application/runtime instrumentation.
async function measureRuntimeCaches() {
    const assert = require('node:assert/strict');
    const million = process.argv.includes('--million');
    if (!process.argv.includes('--trial')) {
        const {spawnSync} = require('node:child_process');
        const trials = [];
        for (let trial = 1; trial <= 3; trial++) {
            for (const mode of million ? ['ref-empty', 'ref-number-ascii32', 'ref-two-ascii32', 'ref-two-utf16-32', 'date_time'] : [undefined]) {
                const args = ['--expose-gc', '--max-old-space-size=6144', __filename, '--trial'];
                if (million) args.push('--million', `--mode=${mode}`);
                const child = spawnSync(process.execPath, args, {encoding: 'utf8'});
                assert.equal(child.status, 0, child.stderr || String(child.error));
                const result = JSON.parse(child.stdout);
                trials.push({trial, ...result});
                if (million) console.error(`Trial ${trial}: ${mode}: load ${(result.measurement.loadedHeapDeltaBytes / 1048576).toFixed(1)} MiB; replay ${(result.measurement.retainedHeapDeltaBytes / 1048576).toFixed(1)} MiB`);
            }
        }
        console.log(JSON.stringify({trials}, null, 2));
        return;
    }
    assert.equal(typeof global.gc, 'function', 'Run the trial with --expose-gc');
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');
    const parser = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    function extract(file, names) {
        const text = fs.readFileSync(path.resolve(__dirname, '../../../' + file), 'utf8');
        const parsed = parser.parse(text, {sourceType: 'module', plugins: ['typescript']});
        return names.map(name => {
            for (const node of parsed.program.body) {
                const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
                if (declaration?.type === 'FunctionDeclaration' && declaration.id.name === name) {
                    return text.slice(declaration.start, declaration.end);
                }
                const variable = declaration?.type === 'VariableDeclaration' && declaration.declarations.find(item => item.id.name === name);
                if (variable) return `const ${text.slice(variable.start, variable.end)};`;
            }
            throw new Error(`Production declaration ${name} missing in ${file}`);
        }).join('\n');
    }
    const production = extract('src/platform/runtime/impl-ref.ts', ['isRef$', 'persistentReferenceTypeCode$', 'getRef$']) + '\n' +
        extract('src/platform/metadata/impl-metadata.ts', ['allImmutableDates', 'emptyImmutableDateTime', 'getImmutableDateInstance', 'mdNewTemporal']) + '\n' +
        extract('src/platform/core/helpers.ts', ['freezeAll']) + '\n' +
        extract('src/platform/core/constants.ts', ['MAX_PREDEFINED_REF$']);
    // Declarations below are fixture-local bindings in a factory, never runtime globals.
    // adjust_value$ models md_root's storage allocation and early freeze, without full metadata/UI init.
    // The optional scalar payload models retained hydration state, not transport parsing.
    const executable = (await transformWithOxc(`(function createCacheFixture() {
        const STORE_PATH = Symbol('STORE_PATH'), STR_conf_mode_$ = 'conf_mode_$', STR_impl_$ = 'impl_$';
        const STR_ref_guid_$ = 'ref_guid_$', STR_ref_$ = 'ref$', __IS_DEV__ = false;
        const createObject = Object.create, defineProperty = Object.defineProperty, hasOwn = Object.hasOwn, freeze = Object.freeze;
        const isString = value => typeof value === 'string';
        class md_persistent {}
        class base extends md_persistent {}
        class concrete extends base {}
        for (const type of [md_persistent, base, concrete]) {
            Object.defineProperty(type, 'instances_$', {value: new Map()});
        }
        Object.assign(concrete, {code$: 42, empty_value_$: {}, adjust_value$() {
            const target = new concrete();
            Object.defineProperty(target, STORE_PATH, {value: Object.create(null)});
            // md_root.constructor freezes before getRef$ uses the target as a prototype.
            // Reversing that order changes V8's per-object shape/storage overhead.
            Object.freeze(target);
            return target;
        }});
        Object.assign(base, {code$: 41, empty_value_$: {}});
        const values = {timestamp$: {}, date_time$: {}};
        for (const kind of Object.values(values)) kind.metadata_$ = {values_$: values};
        const timestampType = {[STORE_PATH]: {[STR_impl_$]: {state_$: {kind$: values.timestamp$}}}};
        const dateTimeType = {[STORE_PATH]: {[STR_impl_$]: {state_$: {kind$: values.date_time$}}}};
        ${production}
        return {
            value(mode, index, payload) {
                if (mode === 'ref') {
                    const ref = getRef$(concrete, '01900000-0000-7000-8000-' + index.toString(16).padStart(8, '0') + '002a');
                    const storage = Object.getPrototypeOf(ref)[STORE_PATH];
                    if (payload && !Object.hasOwn(storage, 'presentation_version')) {
                        // Model final normalized scalar hydration in the canonical target store.
                        // JSON.parse yields independent flat strings, avoiding shared suffix/rope accounting.
                        const suffix = index.toString().padStart(7, '0');
                        storage.field_one$ = payload === 'number-ascii32' ? index :
                            JSON.parse(JSON.stringify((payload === 'two-utf16-32' ? 'Ж' : 'A').repeat(25) + suffix));
                        storage.field_two$ = JSON.parse(JSON.stringify((payload === 'two-utf16-32' ? 'Я' : 'B').repeat(25) + suffix));
                        storage.presentation_version = 1;
                    }
                    return ref;
                }
                return mdNewTemporal.call(mode === 'timestamp' ? timestampType : dateTimeType,
                    1767225600000 + index * (mode === 'timestamp' ? 1 : 1000));
            },
            counts() {return {concrete: concrete.instances_$.size, base: base.instances_$.size,
                md_persistent: md_persistent.instances_$.size, dates: allImmutableDates.size};},
            checkRefMaps() {
                for (const [guid, ref] of concrete.instances_$) {
                    if (base.instances_$.get(guid) !== ref || md_persistent.instances_$.get(guid) !== ref ||
                        getRef$(base, guid) !== ref || !Object.isFrozen(ref) || !Object.isFrozen(Object.getPrototypeOf(ref))) {
                        throw new Error('Canonical Ref/ancestor/freeze mismatch');
                    }
                }
            },
            cache(mode) {return mode === 'ref' ? concrete.instances_$ : allImmutableDates;},
            checkPayload(index, payload) {
                const ref = this.value('ref', index, payload);
                const storage = Object.getPrototypeOf(ref)[STORE_PATH];
                if (!payload) return;
                if (storage.presentation_version !== 1 || storage.field_two$.length !== 32 ||
                    (payload === 'number-ascii32' ? storage.field_one$ !== index : storage.field_one$.length !== 32)) {
                    throw new Error('Presentation payload mismatch');
                }
            },
        };
    })`, 'cache-fixture.ts')).code;
    function createFixture() {return vm.runInNewContext(executable, {Date, Map, Symbol, Object})();}
    async function collect() {
        // A new job releases WeakRef's keep-during-job protection before explicit GC.
        await new Promise(resolve => setImmediate(resolve));
        for (let cycle = 0; cycle < 3; cycle++) global.gc();
        return process.memoryUsage().heapUsed;
    }
    function workload(fixture, mode, offset, distinct) {
        for (let index = 0; index < 10000; index++) fixture.value(mode, distinct ? offset + index : index % 100);
    }
    function sentinels(fixture, mode, index = 0) {
        const value = fixture.value(mode, index);
        return {value: new WeakRef(value), cache: new WeakRef(fixture.cache(mode)),
            target: mode === 'ref' ? new WeakRef(Object.getPrototypeOf(value)) : undefined};
    }
    function retained(weak) {
        return {value: !!weak.value.deref(), cache: !!weak.cache.deref(),
            ...(weak.target ? {target: !!weak.target.deref()} : {})};
    }
    function assertCanonicalRepeat(fixture, mode, weak, index = 0) {assert.equal(fixture.value(mode, index), weak.value.deref());}
    if (million) {
        const scenario = process.argv.find(arg => arg.startsWith('--mode='))?.slice('--mode='.length);
        assert(['ref-empty', 'ref-number-ascii32', 'ref-two-ascii32', 'ref-two-utf16-32', 'date_time'].includes(scenario));
        const mode = scenario.startsWith('ref-') ? 'ref' : 'date_time';
        const payload = mode === 'ref' && scenario !== 'ref-empty' ? scenario.slice(4) : undefined;
        const count = 1000000;
        let fixture = createFixture();
        // Warm 100 existing values. The total final count remains exactly one million.
        for (let index = 0; index < 10000; index++) fixture.value(mode, index % 100, payload);
        const weak = sentinels(fixture, mode);
        const baselineHeapBytes = await collect();
        const baselineMemory = process.memoryUsage();
        const checkpoints = [];
        for (let index = 100; index < count; index++) {
            fixture.value(mode, index, payload);
            if ([100000, 500000, count].includes(index + 1)) {
                const heapBytes = await collect();
                checkpoints.push({distinct: index + 1, heapDeltaBytes: heapBytes - baselineHeapBytes,
                    bytesPerAdditionalValue: (heapBytes - baselineHeapBytes) / (index + 1 - 100),
                    counts: {...fixture.counts()}, memory: process.memoryUsage()});
            }
        }
        const distinctWeak = sentinels(fixture, mode, count - 1);
        const loadedIdleHeapDeltaBytes = [];
        for (let idle = 0; idle < 3; idle++) loadedIdleHeapDeltaBytes.push(await collect() - baselineHeapBytes);
        const loadedHeapDeltaBytes = loadedIdleHeapDeltaBytes.at(-1);
        for (let index = 0; index < count; index++) fixture.value(mode, index, payload);
        const replayHeapDeltaBytes = await collect() - baselineHeapBytes;
        assertCanonicalRepeat(fixture, mode, weak);
        assertCanonicalRepeat(fixture, mode, distinctWeak, count - 1);
        if (mode === 'ref') {
            fixture.checkRefMaps();
            fixture.checkPayload(count - 1, payload);
        }
        assert.deepEqual({...fixture.counts()}, mode === 'ref' ?
            {concrete: count, base: count, md_persistent: count, dates: 0} :
            {concrete: 0, base: 0, md_persistent: 0, dates: count});
        const retainedHeapDeltaBytes = await collect() - baselineHeapBytes;
        const afterIdle = {first: retained(weak), last: retained(distinctWeak)};
        assert(Object.values(afterIdle.first).every(Boolean) && Object.values(afterIdle.last).every(Boolean));
        fixture = null;
        const releasedHeapDeltaBytes = await collect() - baselineHeapBytes;
        const afterRelease = {first: retained(weak), last: retained(distinctWeak)};
        assert(Object.values(afterRelease.first).every(value => !value) && Object.values(afterRelease.last).every(value => !value));
        console.log(JSON.stringify({node: process.version, v8: process.versions.v8, arch: process.arch,
            host: require('node:os').hostname(), pointerCompression: process.config.variables.v8_enable_pointer_compression,
            scenario, count, baselineDistinct: 100, baselineMemory,
            measurement: {checkpoints, loadedIdleHeapDeltaBytes, loadedHeapDeltaBytes, replayHeapDeltaBytes, retainedHeapDeltaBytes,
                bytesPerAdditionalValue: retainedHeapDeltaBytes / (count - 100), afterIdle,
                releasedHeapDeltaBytes, afterRelease}}));
        return;
    }
    async function runMode(mode) {
        let fixture = createFixture();
        workload(fixture, mode, 0, false); // Warm production paths and seed 100 canonical values.
        const weak = sentinels(fixture, mode);
        let distinctWeak;
        const baselineBytes = await collect();
        const samples = [];
        async function sample(phase, expectedEntries = 100100) {
            const heapBytes = await collect();
            const counts = fixture.counts();
            assert.deepEqual({...counts}, mode === 'ref' ?
                {concrete: expectedEntries, base: expectedEntries, md_persistent: expectedEntries, dates: 0} :
                {concrete: 0, base: 0, md_persistent: 0, dates: expectedEntries});
            samples.push({phase, counts, heapDeltaBytes: heapBytes - baselineBytes, retained: retained(weak),
                ...(distinctWeak ? {distinctRetained: retained(distinctWeak)} : {})});
        }
        await sample('baseline', 100);
        for (let batch = 0; batch < 10; batch++) workload(fixture, mode, 0, false);
        await sample('repeated-100000', 100);
        for (let batch = 0; batch < 10; batch++) {
            workload(fixture, mode, 100 + batch * 10000, true);
            await sample(`distinct-${(batch + 1) * 10000}`, 100 + (batch + 1) * 10000);
        }
        distinctWeak = sentinels(fixture, mode, 100099);
        for (let batch = 0; batch < 10; batch++) workload(fixture, mode, 100 + batch * 10000, true);
        await sample('replay-distinct-100000');
        assertCanonicalRepeat(fixture, mode, distinctWeak, 100099);
        if (mode === 'ref') fixture.checkRefMaps();
        assertCanonicalRepeat(fixture, mode, weak);
        for (let batch = 0; batch < 10; batch++) workload(fixture, mode, 0, false);
        await sample('repeated-after-distinct-100000');
        for (let idle = 1; idle <= 3; idle++) await sample(`idle-gc-${idle}`);
        const finalCounts = {...fixture.counts()}; // Compare numeric fields across the VM realm boundary.
        assert.deepEqual(finalCounts, mode === 'ref' ? {concrete: 100100, base: 100100, md_persistent: 100100, dates: 0} :
            {concrete: 0, base: 0, md_persistent: 0, dates: 100100});
        assert(samples.every(sample => Object.values(sample.retained).every(Boolean)), 'Cache roots must retain values/targets');
        assert(samples.filter(sample => sample.distinctRetained).every(sample => Object.values(sample.distinctRetained).every(Boolean)),
            'Cache roots must retain the final distinct value/target');
        // Drop the complete fixture universe, never evict/delete/clear its cache entries.
        fixture = null;
        const releasedHeapBytes = await collect();
        const afterRelease = retained(weak);
        const distinctAfterRelease = retained(distinctWeak);
        assert(Object.values(afterRelease).every(value => !value), 'Fixture/value/cache/target must be collectible after release');
        assert(Object.values(distinctAfterRelease).every(value => !value), 'Distinct value/target must be collectible after release');
        return {mode, baselineHeapBytes: baselineBytes, samples,
            afterRelease: {heapDeltaBytes: releasedHeapBytes - baselineBytes, retained: afterRelease, distinctRetained: distinctAfterRelease}};
    }
    const results = [];
    for (const mode of ['ref', 'timestamp', 'date_time']) results.push(await runMode(mode));
    console.log(JSON.stringify({node: process.version, v8: process.versions.v8, host: require('node:os').hostname(),
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone, workloadCallsPerMode: 410000, results}));
}

measureRuntimeCaches().catch(error => {console.error(error); process.exitCode = 1;});
