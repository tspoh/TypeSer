import assert from 'node:assert/strict';
import {readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {compileFunction} from 'node:vm';
import {releasedFiles} from './released.mjs';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../../tooling/vite-dev-class-source.ts';

// Use the authoring compiler and real configurator tree. Only the get/save-files
// transport is in memory. Nothing is served and no registered source is modified.
export async function materialize(directory, {files = new Map(), schema = 'fixture_exchange', project = false, release = false, newPlan = false} = {}) {
    const root = realpathSync(process.cwd());
    const rel = file => path.relative(root, file).replaceAll('\\', '/');
    const resolve = file => {
        const absolute = path.resolve(root, file);
        assert(absolute.startsWith(path.join(root, directory) + path.sep), 'Unexpected source ' + file);
        return absolute;
    };
    const read = file => {
        if (files.has(file)) return files.get(file);
        const absolute = resolve(file);
        assert.equal(realpathSync(absolute), absolute);
        return readFileSync(absolute, 'utf8');
    };
    const entry = 'virtual:exchange-test';
    const sources = devClassSourcePlugin({sourceRoot:root, ideaProject:'fixture'});
    const result = await build({root, configFile:false, envDir:false, publicDir:false, logLevel:'error',
        css:{modules:{generateScopedName:sources.generateScopedName}},
        plugins:[{
            name:'model-round-trip', enforce:'pre',
            resolveId(id,importer) {
                if (id === entry) return '\0' + entry;
                if (importer && id.startsWith('./triggers/') && id.endsWith('.sql?raw')) {
                    const file=path.resolve(path.dirname(importer),id.slice(0,-4));
                    if(files.has(rel(file)))return file+'?raw';
                }
            },
            load(id) {
                if (id === '\0' + entry) return `
import * as model from 'exchange-config';
import {forms} from 'exchange-forms';
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {createConfigurationSaveState$, dba_root_layout, metadataFieldSaveError$} from 'src/platform/configurator/root-layout';
import {triggerManagedSql$, triggerRegisterContext$} from 'src/platform/configurator/trigger-source';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {buildConfigurationMarkdown$} from 'src/platform/configurator/save-to-md';
import {sys_auto_change_record} from 'src/platform/metadata/metadata';
import {saveConfigurationToTs, saveSitesToTs} from 'src/platform/configurator/save-to-ts';
export {exchangeStorage$ as storage} from 'src/platform/configurator/save-to-pg';
import {md_trigger} from 'src/platform/metadata/metadata';
export {standardObjectType$,createGroupSupported$,copyPersistentDraft$,changeObjectStatus$} from 'src/platform/runtime/persistent-standard-commands';
export {referencePresentationFields$} from 'src/platform/runtime/reference-presentation-runtime';
export {buildSiteNavigationPreview$} from 'src/platform/configurator/site-navigation-preview';
${newPlan?"export {createPlan} from 'src/platform/configurator/root-layout';":""}
export function init(projection) {
    if (!projection) initMetadata(dba_root_layout, false);
    initMetadata(model.configuration, !projection, forms);
    return model;
}
export function markdown() {
    const {tree$}=createConfigurationSaveState$(model.configuration);
    const groups=new Set([...tree$.iterate(true)].map(r=>r.md$).filter(m=>typeof m==='function'&&m.code$<0));
    return buildConfigurationMarkdown$(model.configuration,tree$,groups);
}
export async function generate(sites,edit) {
    const root = model.configuration;
    const {tree$, addedStandardFields$} = createConfigurationSaveState$(root);
    if (tree$.firstRow.changed$) throw new Error("Unclean source model " + JSON.stringify(addedStandardFields$));
    if(edit)edit([...tree$.iterate(true)],model,sys_auto_change_record);
    if (sites) return saveSitesToTs(root, tree$);
    const result = await saveConfigurationToTs(root, tree$, (row, owner) => metadataFieldSaveError$(root, row, owner));
    await result.complete$();
}
export function headers() {
    const result = {};
    for (const type of Object.values(model.configuration.children)) {
        if (!(type.prototype instanceof md_trigger)) continue;
        for (const [name,t] of Object.entries(type.values_$)) {
            const sources = [...t.event_source$].map(row => row.value$);
            const owner = sources.find(s => name.startsWith(s.name$ + '$'));
            result[name.slice(0, -1)] = triggerManagedSql$(name, t.trigger_type$, t.in_type$?.name$, t.out_type$?.name$,
                owner?.name$, t.code$, triggerRegisterContext$(sources));
        }
    }
    return result;
}
export function payload(schema) {
    return buildPostgresConfigurationPayload$(model.configuration, schema, []).payload$;
}
`;
                const [file, raw] = id.split('?');
                if (!path.isAbsolute(file)) return;
                if(newPlan && rel(file)==='src/platform/configurator/root-layout.tsx') {
                    const source=release?releasedFiles(release).get(rel(file)):readFileSync(file,'utf8');
                    return source+`
export function createPlan(rows,model,modes) {
    const root=model.configuration;
    const groups=configurationMetadataGroups$(root);
    const group=groups.find(r=>r.md===md_exchange_plan);
    const plan=createDynamicMetadataClass(md_exchange_plan,'added_nodes',root);
    projectConfiguratorChild(root,plan);
    const row=addMetadataElement(rows.find(r=>r.md$===md_exchange_plan).children,
        plan,group.childAutoGroups,group.standardAttributes,new Map(),groups,true);
    plan.description$='Added nodes';
    row.exchange_content$.set$(model.test_partner,modes.allow$);
}
`;
                }
                if(release && (rel(file).startsWith('src/platform/') || rel(file).startsWith(directory+'/')) &&
                    /\.(tsx?|sql|css)$/.test(file) && !files.has(rel(file))) {
                    const source=releasedFiles(release).get(rel(file));
                    assert(source!==undefined,rel(file));
                    return raw==='raw'?'export default '+JSON.stringify(source):source;
                }
                if (!files.has(rel(file))) return;
                const source = files.get(rel(file));
                if (raw === 'raw') return 'export default ' + JSON.stringify(source);
                return source;
            },
        }, sources.plugin],
        resolve:{dedupe:['react','react-dom'], alias:{
            src:path.join(root, 'src'), 'exchange-config':resolve(directory + '/md.tsx'),
            'exchange-forms':resolve(directory + '/md-forms.tsx'),
            'typeser-apps.json':process.env.TYPESER_APPS_FILE,
        }},
        define:{__IS_DEV__:'1','import.meta.env.DEV':'true','import.meta.env.PROD':'false',
            'process.env.NODE_ENV':'"development"','import.meta.env.TYPESER_ENVIRONMENT':'"dev"'},
        build:{write:false,minify:false,target:'esnext',modulePreload:false,
            rolldownOptions:{input:entry,preserveEntrySignatures:'strict',
                output:{format:'cjs',exports:'named',keepNames:true,codeSplitting:false}}},
    });
    const chunks = [result].flat().flatMap(bundle => bundle.output).filter(item => item.type === 'chunk');
    assert.equal(chunks.length, 1);
    const generated = new Map();
    async function transport(uri, options) {
        const body = JSON.parse(options.body);
        const ok = extra => Response.json({ok:1,...extra});
        if (uri === '/api/dev/get-md') return ok({content:read(body.filePath), source_protocol:2});
        if (uri === '/api/dev/save-files') {
            for (const file of body) {
                const dest = file.newFilePath ?? file.filePath;
                resolve(dest);
                assert(!generated.has(dest));
                const original = read(file.filePath);
                if (file.wholeFile) {
                    assert.equal(original, file.expectedContent);
                    generated.set(dest, file.replacement);
                } else {
                    const start = original.indexOf(file.blockStart);
                    const end = original.indexOf(file.blockEnd);
                    assert(start >= 0 && end > start);
                    generated.set(dest, original.slice(0, start + file.blockStart.length) + '\n' +
                        file.replacement + '\n' + original.slice(end));
                }
            }
            return ok({save_id:'in-memory',written:generated.size,created:0,renamed:0});
        }
        if (uri === '/api/dev/complete-save-files' || uri === '/api/dev/clear-site-forms') return ok({removed_files:0});
        if (uri === '/api/dev/recreate-from-md') {
            resolve(body.targetFilePath);
            let output=body.replacementContent;
            if (output===undefined) {
                assert(body.sourceFilePath.endsWith('/md-forms.tsx') && body.replacements.length===1);
                output=read(body.sourceFilePath).replace(/\/\*<<MD\*\/[\s\S]*?\/\*MD>>\*\//,
                    ()=>'/*<<MD*/\n'+body.replacements[0]+'\n/*MD>>*/');
            }
            assert.equal(typeof output,'string');
            generated.set(body.targetFilePath,output);
            return ok({});
        }
        throw new Error('No remote access during generation: ' + uri);
    }
    const module = {exports:{}};
    compileFunction(chunks[0].code,['module','exports','fetch','__DEV_TOKEN__','console'],
        {filename:'exchange-model.cjs'})(module, module.exports, transport, 'offline', console);
    const api = module.exports;
    const model = api.init(project);
    return {model, client:api, markdown:api.markdown, storage:api.storage, headers:api.headers, payload:(name=schema) => api.payload(name), async generate(sites=false,edit) {
        generated.clear();
        await api.generate(sites,edit);
        return new Map(generated);
    }};
}
