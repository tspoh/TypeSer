import * as path from 'node:path';
import {readFileSync, lstatSync, readdirSync, realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {isDeepStrictEqual} from 'node:util';
import {parse} from '../../node_modules/@babel/parser/lib/index.js';
import list from '../../node_modules/postcss/lib/list.js';
import type {Plugin as PostcssPlugin, Root} from '../../node_modules/postcss/lib/postcss.js';
import type {UserConfig, InlineConfig, Plugin, ViteDevServer, DepOptimizationMetadata} from '../../node_modules/vite/dist/node/index.js';
import {LauncherPaths} from './launcher-paths.ts';
import {AppCatalog, solutionInputs} from './app-catalog.ts';
import {resolveApplication} from './app-registry.ts';
import {projectClientSql$} from './client-sql-boundary.ts';

export function selectedViteCapabilities(mcp=false): {include:string[];needsInterop:string[]} {
    return {include:[
        '@babel/parser','@iconify-icons/bi/bell-fill','@iconify-icons/bi/info-circle',
        '@iconify-icons/mdi/account-circle','@iconify-icons/mdi/account-group-outline','@iconify-icons/mdi/alert',
        '@iconify-icons/mdi/alert-circle','@iconify-icons/mdi/alert-octagon-outline','@iconify-icons/mdi/alphabetical',
        '@iconify-icons/mdi/api','@iconify-icons/mdi/arrow-down','@iconify-icons/mdi/arrow-up',
        '@iconify-icons/mdi/bank-outline','@iconify-icons/mdi/book-open-outline','@iconify-icons/mdi/bookmark-minus-outline',
        '@iconify-icons/mdi/calendar-month-outline','@iconify-icons/mdi/cart-outline','@iconify-icons/mdi/cash-register',
        '@iconify-icons/mdi/chart-line','@iconify-icons/mdi/chart-pie','@iconify-icons/mdi/check',
        '@iconify-icons/mdi/chef-hat','@iconify-icons/mdi/chevron-down','@iconify-icons/mdi/chevron-right',
        '@iconify-icons/mdi/chevron-up','@iconify-icons/mdi/circle-small','@iconify-icons/mdi/clipboard-check-outline',
        '@iconify-icons/mdi/clipboard-list-outline','@iconify-icons/mdi/clock-time-four-outline','@iconify-icons/mdi/close',
        '@iconify-icons/mdi/code-json','@iconify-icons/mdi/code-tags','@iconify-icons/mdi/cog',
        '@iconify-icons/mdi/cog-outline','@iconify-icons/mdi/console-line','@iconify-icons/mdi/content-copy',
        '@iconify-icons/mdi/database-arrow-down','@iconify-icons/mdi/database-arrow-down-outline','@iconify-icons/mdi/database-outline',
        '@iconify-icons/mdi/database-sync','@iconify-icons/mdi/delete-clock','@iconify-icons/mdi/delete-outline',
        '@iconify-icons/mdi/delete-restore','@iconify-icons/mdi/dots-horizontal','@iconify-icons/mdi/eye-outline',
        '@iconify-icons/mdi/factory','@iconify-icons/mdi/file-document','@iconify-icons/mdi/file-document-outline',
        '@iconify-icons/mdi/file-outline','@iconify-icons/mdi/file-table-outline','@iconify-icons/mdi/file-tree',
        '@iconify-icons/mdi/file-tree-outline','@iconify-icons/mdi/filter-variant','@iconify-icons/mdi/flag-outline',
        '@iconify-icons/mdi/flask-outline','@iconify-icons/mdi/folder-multiple','@iconify-icons/mdi/folder-open-outline',
        '@iconify-icons/mdi/folder-outline','@iconify-icons/mdi/folder-play-outline','@iconify-icons/mdi/folder-plus-outline',
        '@iconify-icons/mdi/folder-table-outline','@iconify-icons/mdi/form-select','@iconify-icons/mdi/form-textbox',
        '@iconify-icons/mdi/format-bold','@iconify-icons/mdi/format-header-2','@iconify-icons/mdi/format-italic',
        '@iconify-icons/mdi/format-list-bulleted','@iconify-icons/mdi/format-list-checks','@iconify-icons/mdi/format-list-numbered',
        '@iconify-icons/mdi/format-paint','@iconify-icons/mdi/format-quote-close','@iconify-icons/mdi/format-strikethrough',
        '@iconify-icons/mdi/function-variant','@iconify-icons/mdi/information','@iconify-icons/mdi/language-typescript',
        '@iconify-icons/mdi/lightning-bolt-outline','@iconify-icons/mdi/link-variant','@iconify-icons/mdi/login',
        '@iconify-icons/mdi/magnify','@iconify-icons/mdi/memory','@iconify-icons/mdi/message-text-outline',
        '@iconify-icons/mdi/minus','@iconify-icons/mdi/monitor-lock','@iconify-icons/mdi/numeric',
        '@iconify-icons/mdi/office-building-outline','@iconify-icons/mdi/open-in-new','@iconify-icons/mdi/palette-outline',
        '@iconify-icons/mdi/pencil','@iconify-icons/mdi/pencil-outline','@iconify-icons/mdi/play-circle-outline',
        '@iconify-icons/mdi/play-outline','@iconify-icons/mdi/plus','@iconify-icons/mdi/question-mark',
        '@iconify-icons/mdi/refresh','@iconify-icons/mdi/restore','@iconify-icons/mdi/shape-outline',
        '@iconify-icons/mdi/sort-alphabetical-ascending','@iconify-icons/mdi/sort-alphabetical-descending','@iconify-icons/mdi/sort-ascending',
        '@iconify-icons/mdi/source-merge','@iconify-icons/mdi/storefront-outline','@iconify-icons/mdi/table',
        '@iconify-icons/mdi/table-search','@iconify-icons/mdi/tag-multiple-outline','@iconify-icons/mdi/toggle-switch-outline',
        '@iconify-icons/mdi/truck-outline','@iconify-icons/mdi/undo','@iconify-icons/mdi/variable-box',
        '@iconify-icons/mdi/vector-union','@iconify-icons/mdi/view-grid-outline','@iconify-icons/mdi/wallet-outline',
        '@iconify-icons/mdi/warehouse','@iconify-icons/mdi/web','@iconify-icons/mdi/web-sync',
        '@iconify/react','@iconify/react/offline','react',
        'react-dom','react-dom/client','react/jsx-dev-runtime',
        'react/jsx-runtime','qrcode/lib/core/qrcode.js',
        ...(mcp?['@modelcontextprotocol/ext-apps/app-with-deps']:[]),
    ],needsInterop:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']};
}
export interface SelectedVitePolicyOptions {
    root:string;application:string;fullInputs:Record<string,string>;authoringRoots:readonly string[];
    cacheDirectory:string;onRefusal?:(code:string)=>void;
    predecessor?:SelectedVitePolicy;
}
type Captured = {bytes:Buffer;sha256:string};
type MapData = {version:number;sources:string[];sourcesContent:(string|null)[];names:string[];mappings:string;sourceRoot?:string};
type NativeDeclaration = {fileName:string;code:string} & (
    {kind:'mapped';mapFileName:string;map:MapData}|{kind:'native-unmapped'});
type Optimized = {declaration:NativeDeclaration;browserHash:string};
export class SelectedVitePolicy {
    readonly paths:LauncherPaths;
    readonly application:string;
    readonly cacheDirectory:string;
    private readonly app:ReturnType<typeof resolveApplication>;
    private readonly schemaPath:string;
    private readonly documentImports=new Map<string,{hash:string;imports:{source:string;defaultOnly:boolean;configuration:boolean}[]}>();
    readonly registryFile:string;
    private readonly manifestFiles: ReadonlySet<string>;
    private readonly extraInputs:string[];
    private readonly inputs:Record<string,string>;
    private readonly authoring:readonly string[];
    private readonly onRefusal:(code:string)=>void;
    private readonly immutableDependencies=new Map<string,Captured>();
    private readonly fontImports=['400','500','700'].map(weight=>'@fontsource/roboto/'+weight+'.css');
    private readonly fontCss=new Map<string,Captured>();
    private readonly fonts=new Map<string,Captured>();
    private readonly optimized=new Map<string,Optimized>();
    private readonly optimizedMaps=new Map<string,{bytes:Buffer;browserHash:string}>();
    private readonly declarations=new Map<string,NativeDeclaration>();
    private declarationState:'none'|'cold-generated'|'warm-inherited'='none';
    private startupComplete=false;
    private originalCloseComplete=false;
    private originalClosePromise:Promise<void>|null=null;
    private server:ViteDevServer|null=null;
    private returnedServer:ViteDevServer|null=null;
    private serverParts:{http:NonNullable<ViteDevServer['httpServer']>;middlewares:ViteDevServer['middlewares'];client:ViteDevServer['environments'][string]}|null=null;
    private admitted=false;
    private failure:string|null=null;
    private totalBytes=0;
    constructor(options:SelectedVitePolicyOptions) {
        this.paths=new LauncherPaths(options.root);this.application=options.application;
        const catalog = new AppCatalog(this.paths);
        const source = catalog.applications.get(options.application);
        if(!source)throw new Error('selected_vite_scope_invalid');
        this.registryFile=source.file;
        this.manifestFiles = new Set(catalog.combined.manifests);
        this.app=catalog.resolve(source,'dev',options.application);
        this.schemaPath=source.registry.schemas[this.app.app.schema].sourcePath;
        const schemas=Object.keys(catalog.combined.registry.schemas).filter(name=>options.authoringRoots.includes(catalog.combined.registry.schemas[name].sourcePath));
        this.extraInputs=solutionInputs(catalog.combined,schemas);
        const declared=schemas.map(name=>catalog.combined.registry.schemas[name].sourcePath);
        this.inputs={...options.fullInputs};this.authoring=[...options.authoringRoots];
        this.onRefusal=options.onRefusal??(()=>{});
        if(!this.authoring.length||this.authoring.some(name=>!declared.includes(name)||!/^solutions(?:\.demo)?\/[a-z0-9][a-z0-9_-]*$/.test(name))
            ||!options.cacheDirectory.startsWith('.local/')||options.cacheDirectory.split('/').some(p=>!p||p==='.'||p==='..'))
            this.refuse('selected_vite_scope_invalid');
        this.cacheDirectory=this.paths.file(options.cacheDirectory);
        if(options.predecessor){
            const previous=options.predecessor;
            if(!(previous instanceof SelectedVitePolicy)||!previous.startupComplete||!previous.originalCloseComplete
                ||previous.failure!==null||previous.declarationState!=='cold-generated'||previous.admitted
                ||previous.paths.root!==this.paths.root||previous.application!==this.application||previous.cacheDirectory!==this.cacheDirectory
                ||!isDeepStrictEqual(previous.inputs,this.inputs)||!isDeepStrictEqual(previous.authoring,this.authoring))
                this.refuse('selected_vite_warm_predecessor_invalid');
            previous.assertCurrent();
            for(const [file,value] of previous.immutableDependencies)this.remember(file,Buffer.from(value.bytes));
            for(const [name,value] of previous.declarations)this.declarations.set(name,structuredClone(value));
            this.declarationState='warm-inherited';
        }
        this.assertCurrent();
        const lock=JSON.parse(this.readBytes(this.paths.file('package-lock.json')).toString('utf8')) as {packages:Record<string,{version:string}>};
        if(lock.packages['node_modules/vite']?.version!=='8.4.4'||lock.packages['node_modules/postcss']?.version!=='8.5.35'
            ||lock.packages['node_modules/rolldown']?.version!=='1.5.1')this.refuse('selected_vite_pin_mismatch');
        const require=createRequire(this.paths.file('node_modules/vite/package.json'));
        if(path.resolve(require.resolve('postcss')).toLowerCase()!==this.paths.file('node_modules/postcss/lib/postcss.js').toLowerCase())
            this.refuse('selected_postcss_copy_mismatch');
        for(const name of ['vite','rolldown','postcss','react','react-dom','scheduler','@babel/parser','@iconify/react',
            '@iconify/types','@iconify-icons/mdi','@iconify-icons/bi','@fontsource/roboto','qrcode','dijkstrajs',
            ...(this.app.app.mcp?['@modelcontextprotocol/ext-apps']:[])])
            this.dependency(this.paths.file('node_modules/'+name+'/package.json'));
        for(const name of ['client','env'])this.dependency(this.paths.file('node_modules/vite/dist/client/'+name+'.mjs'));
        for(const fontImport of this.fontImports){
            const name=this.paths.file('node_modules/'+fontImport),captured=this.dependency(name);
            this.fontCss.set(name,captured);
            const text=captured.bytes.toString('utf8');
            if(/@import|@value|composes|compose-with|:import|:export|sourceMappingURL|\\/i.test(text))this.refuse('selected_font_input_unsupported');
            const urls=[...text.matchAll(/url\((\.\/files\/[a-zA-Z0-9-]+\.woff2?)\)/g)];
            if(!urls.length)this.refuse('selected_font_input_unsupported');
            for(const match of urls){
                const file=this.paths.physical(path.resolve(path.dirname(name),match[1]));
                this.fonts.set(file,this.dependency(file));
            }
        }
    }
    private refuse(code:string,cause?:unknown):never {
        if(this.failure===null){this.failure=code;this.admitted=false;this.onRefusal(code);}
        throw new Error(this.failure,cause===undefined?undefined:{cause});
    }
    private digest(bytes:Buffer|string):string{return createHash('sha256').update(bytes).digest('hex');}
    private readBytes(file:string,physical:(file:string)=>string=file=>this.paths.physical(file)):Buffer {
        try{
            physical(file);
            const stat=lstatSync(file);
            if(!stat.isFile()||stat.size>33554432)this.refuse('selected_vite_input_size');
            const bytes=readFileSync(file);physical(file);
            const after=lstatSync(file);
            if(!after.isFile()||after.size!==stat.size||bytes.length!==stat.size)this.refuse('selected_vite_input_changed');
            return bytes;
        }catch(error){if(this.failure)throw error;this.refuse('selected_vite_input_unavailable',error);}
    }
    private active():void {if(this.failure)throw new Error(this.failure);}
    private sourceBytes(file:string):Buffer {
        this.sourceFile(file);
        const relative=path.relative(this.paths.root,file).replaceAll(path.sep,'/');
        const mutable=!this.manifestFiles.has(relative)&&this.authoring.some(prefix=>relative.startsWith(prefix+'/'));
        if(!mutable&&!Object.hasOwn(this.inputs,relative))this.refuse('selected_vite_immutable_changed');
        const bytes=this.readBytes(file);
        if(!mutable&&this.digest(bytes)!==this.inputs[relative])this.refuse('selected_vite_immutable_changed');
        return bytes;
    }
    private remember(file:string,bytes:Buffer):Captured {
        const value={bytes,sha256:this.digest(bytes)};
        this.totalBytes+=bytes.length;
        if(this.totalBytes>268435456)this.refuse('selected_vite_capture_limit');
        this.immutableDependencies.set(file,value);return value;
    }
    private dependency(file:string):Captured {
        const known=this.immutableDependencies.get(file),bytes=this.readBytes(file);
        if(known){if(this.digest(bytes)!==known.sha256)this.refuse('selected_vite_dependency_changed');return known;}
        return this.remember(file,bytes);
    }
    private sourceInventory():Record<string,string> {
        this.paths.physical(this.paths.root);
        const result:Record<string,string>={};
        const walk=(relative:string):void=>{
            const file=path.join(this.paths.root,...relative.split('/')),item=lstatSync(file);
            if(item.isSymbolicLink()||realpathSync.native(file).toLowerCase()!==file.toLowerCase())throw new Error('linked_path');
            if(item.isDirectory()){
                for(const name of readdirSync(file).sort()){
                    // Match the original build inventory; exclude before inspecting an entry.
                    if(['.local','.git','.planning','secrets','target','node_modules','dist'].includes(name))continue;
                    if(relative==='src/java-resources'&&name.startsWith('application-')&&name.endsWith('.yml')&&name!=='application-dev.yml')continue;
                    if(!name||name==='.'||name==='..'||/[\\:\x00-\x1f]/.test(name))throw new Error('invalid_relative_path');
                    walk(relative+'/'+name);
                }
            }else if(item.isFile()){
                const bytes=readFileSync(file),after=lstatSync(file);
                if(!after.isFile()||after.isSymbolicLink()||bytes.length!==item.size||after.size!==item.size
                    ||realpathSync.native(file).toLowerCase()!==file.toLowerCase())throw new Error('source_entry_changed');
                result[relative]=this.digest(bytes);
            }else throw new Error('unsupported_source_entry');
        };
        for(const name of this.paths.inputRoots(this.extraInputs))walk(name);
        this.paths.physical(this.paths.root);return result;
    }
    private capturedPhysical(file:string,directories:Set<string>):string {
        const full=path.resolve(file);
        if(full!==file||!full.startsWith(this.paths.root+path.sep))throw new Error('path_outside_checkout');
        const directory=(name:string):void=>{
            if(directories.has(name))return;
            if(!name.startsWith(this.paths.root+path.sep))throw new Error('path_outside_checkout');
            directory(path.dirname(name));
            const item=lstatSync(name);
            if(!item.isDirectory()||item.isSymbolicLink()||realpathSync.native(name).toLowerCase()!==name.toLowerCase())throw new Error('linked_path');
            directories.add(name);
        };
        directory(path.dirname(full));
        const item=lstatSync(full);
        if(!item.isFile()||item.isSymbolicLink()||realpathSync.native(full).toLowerCase()!==full.toLowerCase())throw new Error('linked_path');
        return full;
    }
    assertCurrent():void {
        if(this.failure)throw new Error(this.failure);
        let current:Record<string,string>;
        try{current=this.sourceInventory();}catch(error){this.refuse('selected_vite_source_inventory_unavailable',error);}
        const immutable=(name:string)=>this.manifestFiles.has(name)||!this.authoring.some(prefix=>name.startsWith(prefix+'/'));
        const expected=Object.keys(this.inputs).filter(immutable).sort(),actual=Object.keys(current).filter(immutable).sort();
        if(JSON.stringify(expected)!==JSON.stringify(actual)||expected.some(name=>this.inputs[name]!==current[name]))
            this.refuse('selected_vite_immutable_changed');
        const directories=new Set([this.paths.root]);
        try{
            this.paths.physical(this.paths.root);
            for(const [file,captured] of this.immutableDependencies)
                if(this.digest(this.readBytes(file,file=>this.capturedPhysical(file,directories)))!==captured.sha256)this.refuse('selected_vite_dependency_changed');
            this.paths.physical(this.paths.root);
        }catch(error){if(this.failure)throw error;this.refuse('selected_vite_input_unavailable',error);}
    }
    /** Admission without a whole-input audit. Accepted work may drain after normal closeAdmission. */
    assertServing():void {
        this.active();
        try{this.paths.physical(this.paths.root);}
        catch(error){this.refuse('selected_vite_input_unavailable',error);}
    }
    /** Check the response's backing file, even when Vite can reuse a transformed result. */
    assertServedFile(id:string):void {
        this.assertServing();
        try{
            let raw=id;
            const at=raw.indexOf('?'),route=at<0?raw:raw.slice(0,at),search=at<0?'':raw.slice(at);
            if(['/@vite/client','/@vite/env','@vite/client','@vite/env'].includes(route))
                raw=this.paths.file('node_modules/vite/dist/client/'+route.slice(route.lastIndexOf('/')+1)+'.mjs')+search;
            else {
                const ownRoot=this.paths.root.replaceAll(path.sep,'/');
                if(raw.startsWith('/')&&!raw.startsWith('/@fs/')&&raw!==ownRoot&&!raw.startsWith(ownRoot+'/')){
                    if(raw.startsWith('//')||raw.includes('\\'))this.refuse('selected_vite_id_invalid');
                    raw=path.resolve(this.paths.file(this.app.app.sourcePath),'.'+route)+search;
                }else if(route==='typeser-apps.json')raw=this.paths.file(this.registryFile)+search;
                else if(raw.startsWith('src/')||this.authoring.some(p=>raw.startsWith(p+'/')))raw=this.paths.file(route)+search;
            }
            const {file,query}=this.splitId(raw);
            if(file.startsWith(this.cacheDirectory+path.sep)){
                const map=this.optimizedMaps.get(file),output=this.optimized.get(file),owner=map??output;
                if(!owner||query.get('v')&&query.get('v')!==owner.browserHash||!this.immutableDependencies.has(file))
                    this.refuse('selected_vite_optimized_unknown');
                this.dependency(file);
                // A mapped JS reply embeds this one declared sidecar; no transitive dependency scan.
                if(output?.declaration.kind==='mapped'){
                    const mapFile=this.paths.file(path.relative(this.paths.root,path.join(this.cacheDirectory,'deps',output.declaration.mapFileName)).replaceAll(path.sep,'/'));
                    if(!this.optimizedMaps.has(mapFile)||!this.immutableDependencies.has(mapFile))this.refuse('selected_vite_optimized_unknown');
                    this.dependency(mapFile);
                }
                return;
            }
            if(file===path.join(this.paths.root,this.app.app.sourcePath,'index.html')){
                const bytes=this.readBytes(file);
                if(this.digest(bytes)!==this.inputs[this.app.app.sourcePath+'/index.html'])this.refuse('selected_vite_html_unsupported');
            }else if(this.fonts.has(file))this.dependency(file);
            else {
                const npm=this.packageFile(file);
                if(!npm)this.sourceFile(file);
                if(!/\.(?:[cm]?[jt]sx?|css|json|sql)$/.test(file)||file.endsWith('.d.ts'))this.refuse('selected_vite_source_asset_unsupported');
                if(query.has('raw')&&!file.endsWith('.sql')){
                    this.documentText(file,query);return;
                }
                if(!npm&&file.endsWith('.json')&&file!==this.paths.file(this.registryFile))this.refuse('selected_vite_source_asset_unsupported');
                // A non-configurator SQL response is a constant empty module, never the handler text.
                if(!npm&&file.endsWith('.sql')&&this.app.app.requestMode!=='dba')return;
                if(npm)this.dependency(file);else this.sourceBytes(file);
                const relative=path.relative(this.paths.root,file).replaceAll(path.sep,'/');
                if(relative===this.schemaPath+'/shared-ui/feature-guide.tsx')this.guideAsset(file);
                if(relative==='src/platform/ui/form/system-forms.tsx')this.dependency(this.paths.file('package.json'));
            }
        }catch(error){if(this.failure)throw error;this.refuse('selected_vite_input_unavailable',error);}
    }
    assertKnownLocalFile(file:string):void {
        if(path.resolve(file)!==this.paths.file('.local/vite-cache/save-to-ts.marker'))this.refuse('selected_vite_local_path');
        this.paths.physical(file);
    }
    private splitId(id:string):{file:string;query:URLSearchParams} {
        if(/[\x00-\x1f#]/.test(id))this.refuse('selected_vite_id_invalid');
        const at=id.indexOf('?');let clean=at<0?id:id.slice(0,at);
        if(clean.startsWith('/@fs/'))clean=clean.slice(5);
        try{clean=decodeURIComponent(clean);}catch{this.refuse('selected_vite_id_invalid');}
        if(clean.includes('%')||clean.includes('\\')&&path.sep!=='\\')
            this.refuse('selected_vite_id_invalid');
        const query=new URLSearchParams(at<0?'':id.slice(at+1));
        for(const key of query.keys())if(!['t','v','import','direct','raw'].includes(key))this.refuse('selected_vite_query_unsupported');
        if(query.has('raw')&&!clean.endsWith('.sql')&&!/\.(?:tsdoc|skd)\.json$/.test(clean)
            &&path.basename(clean)!=='md-styles.module.css')this.refuse('selected_vite_query_unsupported');
        const file=path.isAbsolute(clean)?path.resolve(clean):path.resolve(this.paths.file(this.app.app.sourcePath),clean);
        return {file,query};
    }
    /** The selected model owns its printed forms, reports and (for the configurator) stylesheet source. */
    private documentText(file:string,query:URLSearchParams,importer?:string):string {
        const root=this.schemaPath,app=this.app.app;
        const relative=path.relative(this.paths.file(root),file).replaceAll(path.sep,'/');
        const template=/^templates\/[a-zA-Z_$][\w$]*\.tsdoc\.json$/.test(relative);
        // Save-sites strips report schemas and authoring styles from runtime models.
        const report=app.requestMode==='dba'&&/^reports\/[a-zA-Z_$][\w$]*\.skd\.json$/.test(relative);
        const stylesheet=app.requestMode==='dba'&&relative==='md-styles.module.css';
        if(!this.authoring.includes(root)||app.requestMode==='auth'||query.getAll('raw').length!==1
            ||query.get('raw')!==''||query.has('direct')
            ||(!template&&!report&&!stylesheet))
            this.refuse('selected_vite_source_asset_unsupported');
        try{
            const entry=this.paths.file(app.sourcePath+'/main.tsx');
            let md=this.paths.file(root+'/md.tsx');
            if(app.requestMode!=='dba'){
                // The entry binds this app to its site. A hot edit must not redirect it to a different site.
                const declarations=this.importsOf(entry,true).filter(item=>item.configuration);
                if(declarations.length!==1)this.refuse('selected_vite_document_owner');
                const specifier=declarations[0].source;
                if(!/^(?:\.\.\/)+sites\/[a-zA-Z_][\w$]*\$\/md(?:\.tsx)?$/.test(specifier))
                    this.refuse('selected_vite_document_owner');
                md=path.resolve(path.dirname(entry),specifier.endsWith('.tsx')?specifier:specifier+'.tsx');
                if(path.dirname(path.dirname(md))!==this.paths.file(root+'/sites'))this.refuse('selected_vite_document_owner');
            }
            if(importer&&path.resolve(importer.split('?')[0])!==md)this.refuse('selected_vite_document_owner');
            const declared=(app.requestMode==='dba'?'./':'../../')+relative+'?raw';
            if(!this.importsOf(md).some(item=>item.source===declared&&item.defaultOnly))this.refuse('selected_vite_document_undeclared');
            const text=new TextDecoder('utf-8',{fatal:true}).decode(this.sourceBytes(file));
            if(stylesheet)return text;
            const value=JSON.parse(text);
            if(template
                ?value?.schema_version!==1||value.kind!=='template'
                :value?.version!==1||typeof value.reportCode!=='string'||!value.reportCode)
                this.refuse('selected_vite_document_invalid');
            return text;
        }catch(error){if(this.failure)throw error;this.refuse('selected_vite_document_invalid',error);}
    }
    private importsOf(file:string,pinEntry=false) {
        const bytes=this.sourceBytes(file),hash=this.digest(bytes),known=this.documentImports.get(file);
        if(pinEntry&&hash!==this.inputs[path.relative(this.paths.root,file).replaceAll(path.sep,'/')])
            this.refuse('selected_vite_immutable_changed');
        if(known?.hash===hash)return known.imports;
        const imports=parse(bytes.toString('utf8'),{sourceType:'module',plugins:['typescript','jsx']}).program.body
            .filter(node=>node.type==='ImportDeclaration').filter(node=>node.importKind!=='type').map(node=>({
                source:node.source.value,
                defaultOnly:node.specifiers.length===1&&node.specifiers[0].type==='ImportDefaultSpecifier',
                configuration:node.specifiers.some(s=>s.type==='ImportSpecifier'&&s.imported.type==='Identifier'
                    &&s.imported.name==='configuration'&&s.importKind!=='type'),
            }));
        this.documentImports.set(file,{hash,imports});
        return imports;
    }
    private sourceFile(file:string,resolving=false):boolean {
        const relative=path.relative(this.paths.root,file).replaceAll(path.sep,'/');
        if(!['src/platform/','src/auth/',...this.authoring.map(p=>p+'/')].some(prefix=>relative.startsWith(prefix))
            &&relative!==this.registryFile)this.refuse('selected_vite_source_scope');
        if(relative.split('/').some(p=>['secrets','.local','.git','.planning','node_modules','target','dist'].includes(p)))this.refuse('selected_vite_source_scope');
        const mutable=!this.manifestFiles.has(relative)&&this.authoring.some(prefix=>relative.startsWith(prefix+'/'));
        if(!mutable&&!Object.hasOwn(this.inputs,relative)){
            if(!resolving||path.extname(file))this.refuse('selected_vite_immutable_changed');
            // An extensionless module ID must have original declared candidates before any filesystem lookup.
            const candidates=['.mjs','.js','.mts','.ts','.jsx','.tsx','.json'].flatMap(ext=>[relative+ext,relative+'/index'+ext])
                .filter(name=>Object.hasOwn(this.inputs,name));
            if(!candidates.length)this.refuse('selected_vite_immutable_changed');
            for(const name of candidates)this.paths.physical(this.paths.file(name));
            return true;
        }
        try{this.paths.physical(file);}catch(error){this.refuse('selected_vite_source_path_changed',error);}
        return true;
    }
    private packageFile(file:string,optimizer=false):boolean {
        const relative=path.relative(this.paths.root,file).replaceAll(path.sep,'/');
        if(!relative.startsWith('node_modules/'))return false;
        const rest=relative.slice(13),name=rest.startsWith('@')?rest.split('/').slice(0,2).join('/'):rest.split('/')[0];
        // Only the optimizer reads these dependencies. Never expose their package trees as source URLs.
        const bundled=optimizer&&(/^node_modules\/qrcode\/lib\/core\/[a-z0-9-]+\.js$/.test(relative)
            ||relative==='node_modules/dijkstrajs/dijkstra.js'
            ||this.app.app.mcp===true&&relative==='node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js');
        if(!bundled&&!['react','react-dom','scheduler','@babel/parser','@iconify/react','@iconify/types','@iconify-icons/mdi','@iconify-icons/bi','@fontsource/roboto','vite'].includes(name))
            this.refuse('selected_vite_dependency_unsupported');
        try{this.paths.physical(file);}catch(error){this.refuse('selected_vite_dependency_path_changed',error);}
        return true;
    }
    private guideAsset(file:string):Buffer {
        const owner=this.schemaPath+'/shared-ui/feature-guide.tsx',resource=this.schemaPath+'/shared-ui/feature-excerpts.json';
        if(path.relative(this.paths.root,file).replaceAll(path.sep,'/')!==owner||
            (this.app.app.requestMode!=='dba'&&this.app.app.sourcePath!==this.schemaPath+'/app')
            ||!Object.hasOwn(this.inputs,resource))this.refuse('selected_vite_source_asset_unsupported');
        const bytes=this.sourceBytes(this.paths.file(resource));
        if(this.digest(bytes)!==this.inputs[resource])this.refuse('selected_vite_immutable_changed');
        let data:unknown;
        try{data=JSON.parse(bytes.toString('utf8'));}catch(error){return this.refuse('selected_vite_document_invalid',error);}
        if(!data||typeof data!=='object'||Array.isArray(data)||Object.values(data).some(lines=>
            !Array.isArray(lines)||lines.some(line=>typeof line!=='string')))this.refuse('selected_vite_document_invalid');
        return bytes;
    }
    private validateModule(code:string,file:string):string {
        if(/sourceMappingURL\s*=/.test(code))this.refuse('selected_vite_input_map_unsupported');
        const extension=path.extname(file),plugins:('typescript'|'jsx')[]=['typescript'];
        if(extension==='.tsx'||extension==='.jsx')plugins.push('jsx');
        const ast=parse(code,{sourceType:'unambiguous',plugins,allowUndeclaredExports:true});
        const assets:{start:number;end:number;text:string}[]=[];
        const visit=(node:unknown):void=>{
            if(!node||typeof node!=='object')return;
            if(Array.isArray(node)){node.forEach(visit);return;}
            const value=node as Record<string,unknown>;
            if(value.type==='ImportExpression'){
                // A deferred edge must have one immutable platform owner and one literal target.
                const owner=path.relative(this.paths.root,file).replaceAll(path.sep,'/');
                const edges:Record<string,string>={
                    'src/platform/query/list-options.ts':'./list-options-form',
                    'src/platform/ui/form/reference-forms.tsx':'./reference-panels',
                    'src/platform/ui/field/field-input/FieldInputJSX.tsx':'./MarkdownEditor',
                    'src/platform/spreadsheet/field.tsx':'./preview',
                    'src/platform/spreadsheet/preview.tsx':'./xlsx',
                    'src/platform/spreadsheet/graphics.ts':'qrcode/lib/core/qrcode.js',
                };
                const source=value.source as Record<string,unknown>;
                const literal=source.type==='TSAsExpression'?source.expression as Record<string,unknown>:source;
                if(!Object.hasOwn(edges,owner)||literal.type!=='StringLiteral'||literal.value!==edges[owner]||value.options!=null)
                    this.refuse('selected_vite_dynamic_import_unsupported');
                this.resolveInput(edges[owner],file);
            }
            if(value.type==='NewExpression'){
                const callee=value.callee as Record<string,unknown>|undefined;
                if(callee?.type==='Identifier'&&['Worker','SharedWorker'].includes(String(callee.name)))this.refuse('selected_vite_worker_unsupported');
                if(callee?.type==='Identifier'&&callee.name==='URL'&&JSON.stringify(value.arguments).includes('"MetaProperty"')){
                    // Inline the registered guide's literal asset. No JSON route or filesystem URL is opened.
                    const args=value.arguments as Record<string,unknown>[];
                    const base=args[1];
                    if(args.length!==2||args[0].type!=='StringLiteral'||args[0].value!=='./feature-excerpts.json'
                        ||base.type!=='MemberExpression'||base.computed||(base.object as {type:string}).type!=='MetaProperty'
                        ||(base.property as {name:string}).name!=='url')this.refuse('selected_vite_source_asset_unsupported');
                    const bytes=this.guideAsset(file);
                    assets.push({start:Number(value.start),end:Number(value.end),text:JSON.stringify('data:application/json;base64,'+bytes.toString('base64'))});
                }
            }
            if(value.type==='MemberExpression'&&(value.object as Record<string,unknown>|undefined)?.type==='MetaProperty'
                &&(value.property as Record<string,unknown>|undefined)?.name==='glob')this.refuse('selected_vite_glob_unsupported');
            for(const child of Object.values(value))visit(child);
        };
        visit(ast.program);
        for(const asset of assets.reverse())code=code.slice(0,asset.start)+asset.text+code.slice(asset.end);
        // Project the About dialog's two named imports. The root manifest never becomes an HTTP input.
        if(path.relative(this.paths.root,file).replaceAll(path.sep,'/')==='src/platform/ui/form/system-forms.tsx'){
            for(const item of ast.program.body){
                if(item.type!=='ImportDeclaration'||item.source.value!=='../../../../package.json')continue;
                const bytes=this.dependency(this.paths.file('package.json'));
                if(bytes.sha256!==this.inputs['package.json'])this.refuse('selected_vite_immutable_changed');
                const pkg=JSON.parse(bytes.bytes.toString('utf8'));
                const bindings=item.specifiers.map(s=>{
                    if(s.type!=='ImportSpecifier'||s.imported.type!=='Identifier'||!['license','version'].includes(s.imported.name)
                        ||typeof pkg[s.imported.name]!=='string')return this.refuse('selected_vite_source_asset_unsupported');
                    return s.local.name+'='+JSON.stringify(pkg[s.imported.name]);
                });
                return code.slice(0,item.start!)+'const '+bindings.join(',')+';'+code.slice(item.end!);
            }
        }
        return code;
    }
    private map(value:unknown):MapData {
        if(!value||typeof value!=='object'||Array.isArray(value))this.refuse('selected_vite_map_invalid');
        const map=value as MapData;
        if(map.version!==3||!Array.isArray(map.sources)||!Array.isArray(map.sourcesContent)||!Array.isArray(map.names)||typeof map.mappings!=='string'
            ||map.sources.length!==map.sourcesContent.length
            ||map.sources.some((s,i)=>typeof s!=='string'||typeof map.sourcesContent[i]!=='string'))
            this.refuse('selected_vite_map_incomplete');
        return map;
    }
    private load(id:string):{code:string;map?:MapData} {
        this.active();
        const {file,query}=this.splitId(id);
        if(file.startsWith(this.cacheDirectory+path.sep)){
            const output=this.optimized.get(file);
            if(!output||query.get('v')&&query.get('v')!==output.browserHash)this.refuse('selected_vite_optimized_unknown');
            return output.declaration.kind==='mapped'
                ?{code:output.declaration.code,map:structuredClone(output.declaration.map)}:{code:output.declaration.code};
        }
        const npm=this.packageFile(file);
        if(!npm)this.sourceFile(file);
        const relative=path.relative(this.paths.root,file).replaceAll(path.sep,'/');
        if(!npm&&file.endsWith('.sql')){
            if(this.app.app.requestMode!=='dba')return {code:'export default "";'};
            if(!query.has('raw'))this.refuse('selected_vite_query_unsupported');
            return {code:'export default '+JSON.stringify(this.sourceBytes(file).toString('utf8'))+';'};
        }
        if(!/\.(?:[cm]?[jt]sx?|css|json)$/.test(file)||file.endsWith('.d.ts'))this.refuse('selected_vite_source_asset_unsupported');
        if(query.has('raw'))return {code:'export default '+JSON.stringify(this.documentText(file,query))+';'};
        if(!npm&&file.endsWith('.json')&&relative!==this.registryFile)this.refuse('selected_vite_source_asset_unsupported');
        const captured=npm?this.dependency(file):{bytes:this.sourceBytes(file)};
        let code=new TextDecoder('utf-8',{fatal:true}).decode(captured.bytes);
        if(/\.[cm]?[jt]sx?$/.test(file)){
            if(npm){if(/sourceMappingURL\s*=/.test(code))this.refuse('selected_vite_input_map_unsupported');}
            else {code=this.validateModule(code,file);if(this.app.app.requestMode!=='dba')code=projectClientSql$(code);}
        }
        if(relative===this.registryFile&&this.digest(captured.bytes)!==this.inputs[relative])this.refuse('selected_vite_immutable_changed');
        return {code};
    }
    cssPlugin():PostcssPlugin {
        return {postcssPlugin:'typeser-selected-css-input',prepare:(result)=>{
            if(result.root.type!=='root')this.refuse('selected_css_source_unknown');
            const file=result.root.source?.input.file;
            if(!file)this.refuse('selected_css_source_unknown');
            const known=this.fontCss.get(path.resolve(file));
            if(known&&this.digest(result.root.source!.input.css)===known.sha256)return {};
            this.validateCss(result.root);return {};
        }};
    }
    private validateCss(root:Root):void {
        const reject=()=>this.refuse('selected_css_unsupported');
        root.walkAtRules(node=>{
            if(/^(?:import|value)$/i.test(node.name)||/[\\]|\/\*/.test(node.name+node.params)||/(?:url|image-set)\s*\(/i.test(node.params))reject();
        });
        root.walkRules(node=>{if(/:import\b|:export\b|\\|\/\*/i.test(node.selector))reject();});
        root.walkDecls(node=>{
            const raw=node.raws.value?.raw??node.value;
            const glyph=/^content$/i.test(node.prop)?/^(["'])\\([0-9a-fA-F]{1,6})\1$/.exec(raw):null;
            const scalar=glyph?Number.parseInt(glyph[2],16):0;
            const literalGlyph=glyph!==null&&glyph[0]===raw&&scalar>0&&scalar<=0x10ffff&&(scalar<0xd800||scalar>0xdfff);
            if(/^(?:composes|compose-with)$/i.test(node.prop)||/\\|\/\*/.test(node.prop)||/\/\*/.test(raw)||raw.includes('\\')&&!literalGlyph)reject();
            if(/(?:-webkit-)?image-set\s*\(/i.test(raw))reject();
            for(const group of list.comma(raw))for(const token of list.space(group)){
                if(!/url\s*\(/i.test(token))continue;
                if(!token.startsWith('url("data:')||!token.endsWith('")'))reject();
                const payload=token.slice(10,-2);
                if(!payload||/["\\()\r\n]|\/\*|\*\//.test(payload)||/url\s*\(/i.test(payload))reject();
            }
        });
    }
    private resolveInput(id:string,importer?:string):void {
        this.active();
        if(['@vite/client','@vite/env','/@vite/client','/@vite/env'].includes(id))return;
        if(id.startsWith('\0'))this.refuse('selected_vite_virtual_unsupported');
        if(id==='index.html')id=this.paths.file(this.app.app.sourcePath+'/index.html');
        if(!id.startsWith('.')&&!path.isAbsolute(id)&&!id.startsWith('src/')&&!this.authoring.some(p=>id.startsWith(p+'/'))&&id!=='typeser-apps.json'){
            const allowed=selectedViteCapabilities(this.app.app.mcp).include.concat(this.fontImports);
            if(id==='qrcode/lib/core/qrcode.js'&&(!importer||path.resolve(importer.split('?')[0])!==this.paths.file('src/platform/spreadsheet/graphics.ts')))
                this.refuse('selected_vite_bare_unsupported');
            if(!allowed.includes(id)&&!(importer?.includes('node_modules')&&id==='scheduler'))this.refuse('selected_vite_bare_unsupported');
            return;
        }
        let raw=id;
        // Vite's root-relative module URLs belong to the registered application, not the OS drive root.
        const ownUrlRoot=this.paths.root.replaceAll(path.sep,'/');
        if(raw.startsWith('/')&&!raw.startsWith('/@fs/')&&raw!==ownUrlRoot&&!raw.startsWith(ownUrlRoot+'/')){
            if(raw.startsWith('//')||raw.includes('\\'))this.refuse('selected_vite_id_invalid');
            const at=raw.indexOf('?'),route=at<0?raw:raw.slice(0,at),query=at<0?'':raw.slice(at);
            raw=path.resolve(this.paths.file(this.app.app.sourcePath),'.'+route)+query;
        }
        if(raw.startsWith('src/')||this.authoring.some(p=>raw.startsWith(p+'/')))raw=this.paths.file(raw);
        else if(raw==='typeser-apps.json')raw=this.paths.file(this.registryFile);
        else if(raw.startsWith('.')&&importer)raw=path.resolve(path.dirname(importer.split('?')[0]),raw);
        const {file,query}=this.splitId(raw);
        if(file.startsWith(this.cacheDirectory+path.sep))return;
        if(query.has('raw')&&!file.endsWith('.sql'))this.documentText(file,query,importer);
        if(!this.packageFile(file))this.sourceFile(file,true);
    }
    private plugin():Plugin {
        const policy=this;
        const manifest=this.paths.read<{exports?:Record<string,unknown>}>('package.json');
        return {name:'typeser-selected-input',enforce:'pre',
            resolveId:{order:'pre',handler:async function(id,importer,options){
                if(id==='@modelcontextprotocol/ext-apps'&&policy.app.app.mcp){
                    // Use the package's self-contained browser export. Its Node clients are outside this graph.
                    id='@modelcontextprotocol/ext-apps/app-with-deps';
                }
                if(id==='#typeser/configuration'||id==='#typeser/forms'){
                    const root=policy.schemaPath;
                    if(!policy.authoring.includes(root)||!importer||!path.resolve(importer.split('?')[0]).startsWith(policy.paths.file(root)+path.sep))
                        return policy.refuse('selected_vite_bare_unsupported');
                    const declared=policy.sourceBytes(policy.paths.file(root+'/package.json'));
                    const target=id==='#typeser/configuration'?'./md.tsx':'./md-forms.tsx';
                    if(JSON.parse(declared.toString('utf8'))?.imports?.[id]!==target)
                        return policy.refuse('selected_vite_bare_unsupported');
                    id=policy.paths.file(root+'/'+target.slice(2)).replaceAll(path.sep,'/');
                }else if(id==='typeser'||id.startsWith('typeser/')){
                    const target=manifest.exports?.[id.replace(/^typeser/,'.')];
                    if(typeof target!=='string'||!target.startsWith('./src/platform/'))return policy.refuse('selected_vite_bare_unsupported');
                    id=policy.paths.file(target.slice(2)).replaceAll(path.sep,'/');
                }
                policy.resolveInput(id,importer);
                const resolved=await this.resolve(id,importer,{...options,skipSelf:true});
                policy.active();return resolved;
            }},
            load:{order:'pre',handler:id=>{
                if(id.startsWith('\0'))this.refuse('selected_vite_virtual_unsupported');
                return this.load(id);
            }},
            configureServer:server=>{
                if(this.server!==null||server.httpServer===null)this.refuse('selected_vite_server_mismatch');
                this.server=server;
                const client=server.environments.client,original=client.transformRequest.bind(client);
                this.serverParts={http:server.httpServer,middlewares:server.middlewares,client};
                const originalClose=server.close.bind(server);
                server.close=()=>{
                    if(this.originalClosePromise)return this.originalClosePromise;
                    this.closeAdmission();
                    this.originalClosePromise=originalClose().then(()=>{this.originalCloseComplete=true;});
                    return this.originalClosePromise;
                };
                client.transformRequest=async(...args)=>{
                    this.assertServedFile(args[0]);const result=await original(...args);this.assertServedFile(args[0]);return result;
                };
                server.transformRequest=(url,options)=>{
                    if(options?.ssr)this.refuse('selected_vite_ssr_unsupported');
                    return client.transformRequest(url);
                };
                server.middlewares.use(async(req,res,next)=>{
                    try{
                        this.assertServing();
                        if(!this.admitted){res.statusCode=503;res.end('Selected startup pending');return;}
                        if(req.method!=='GET'&&req.method!=='HEAD'){res.statusCode=405;res.end();return;}
                        const parsed=new URL(req.url??'/','http://127.0.0.1');
                        const url=decodeURIComponent(parsed.pathname);
                        if(/[\x00-\x1f#%\\]/.test(url))
                            this.refuse('selected_vite_id_invalid');
                        if(parsed.pathname==='/favicon.ico'&&parsed.search===''){
                            const iconPath = this.app.app.assets.publicDir + '/favicon.ico';
                            const expected = this.inputs[iconPath];
                            if (!expected) { res.statusCode = 404; res.end(); return; }
                            const bytes = this.readBytes(this.paths.file(iconPath));
                            if (this.digest(bytes) !== expected) this.refuse('selected_vite_immutable_changed');
                            res.setHeader('Content-Type', 'image/x-icon');
                            res.setHeader('Content-Length', bytes.length);
                            res.end(req.method === 'HEAD' ? undefined : bytes);
                            return;
                        }
                        // These exact registered protocol owners perform no static fallback.
                        if(url==='/api/dev/css-locations'||url==='/__dev/source-location')return next();
                        if(url==='/@vite/client'||url==='/@vite/env'){this.assertServedFile(url+parsed.search);return next();}
                        if(!url.startsWith('/@fs/')&&(!url.slice(url.lastIndexOf('/')+1).includes('.')||url==='/index.html')){
                            const htmlPath=this.paths.file(this.app.app.sourcePath+'/index.html'),bytes=this.readBytes(htmlPath);
                            if(this.digest(bytes)!==this.inputs[this.app.app.sourcePath+'/index.html'])this.refuse('selected_vite_html_unsupported');
                            const html=await server.transformIndexHtml('/index.html',bytes.toString('utf8'),req.url);this.assertServedFile(htmlPath);
                            res.setHeader('Content-Type','text/html');res.end(req.method==='HEAD'?undefined:html);return;
                        }
                        const candidate=url.startsWith('/@fs/')?url.slice(5):path.resolve(this.paths.file(this.app.app.sourcePath),'.'+url);
                        const {file,query}=this.splitId(candidate+parsed.search),font=this.fonts.get(file);
                        this.assertServedFile('/@fs/'+file.replaceAll(path.sep,'/')+parsed.search);
                        if(font){res.setHeader('Content-Type',file.endsWith('.woff2')?'font/woff2':'font/woff');res.end(req.method==='HEAD'?undefined:font.bytes);return;}
                        if(file.endsWith('.map')&&file.startsWith(this.cacheDirectory+path.sep)){
                            const value=this.optimizedMaps.get(file);
                            if(!value||query.get('v')&&query.get('v')!==value.browserHash)this.refuse('selected_vite_optimized_unknown');
                            res.setHeader('Content-Type','application/json');res.end(req.method==='HEAD'?undefined:value.bytes);return;
                        }
                        // Own every source response. A classified URL is never permission for static next().
                        if(!file.startsWith(this.cacheDirectory+path.sep)){
                            const npm=this.packageFile(file);
                            if(!npm)this.sourceFile(file);
                            if(!/\.(?:[cm]?[jt]sx?|css|json|sql)$/.test(file))this.refuse('selected_vite_source_asset_unsupported');
                            if(file.endsWith('.json')&&file!==this.paths.file(this.registryFile))this.documentText(file,query);
                        }
                        const result=await original('/@fs/'+file.replaceAll(path.sep,'/')+parsed.search);
                        if(!result)this.refuse('selected_vite_transform_missing');
                        this.assertServedFile('/@fs/'+file.replaceAll(path.sep,'/')+parsed.search);
                        let code=result.code;
                        if(result.map&&/\.[cm]?[jt]sx?$/.test(file)){
                            const map=this.map(result.map);
                            code+='\n//# sourceMappingURL=data:application/json;base64,'+Buffer.from(JSON.stringify(map)).toString('base64');
                        }
                        const etag='"'+this.digest(code)+'"';
                        res.setHeader('ETag',etag);
                        res.setHeader('Content-Type',file.endsWith('.css')&&query.has('direct')?'text/css':'application/javascript');
                        if(req.headers['if-none-match']===etag){res.statusCode=304;res.end();return;}
                        res.end(req.method==='HEAD'?undefined:code);
                    }catch(error){res.statusCode=503;res.end(error instanceof Error&&error.message.startsWith('selected_')?error.message:'selected_vite_refused');}
                });
            }
        };
    }
    configure(config:UserConfig):InlineConfig {
        this.assertCurrent();
        const capabilities=selectedViteCapabilities(this.app.app.mcp);
        return {...config,configFile:false,envDir:false,root:this.paths.file(this.app.app.sourcePath),tsconfig:this.paths.file('tsconfig.json'),publicDir:false,
            cacheDir:this.cacheDirectory,css:{...config.css,transformer:'postcss',devSourcemap:false,postcss:{map:false,plugins:[this.cssPlugin()]}},
            server:{...config.server,host:'127.0.0.1',strictPort:true,open:false,forwardConsole:false,preTransformRequests:false,warmup:{clientFiles:[],ssrFiles:[]},
                fs:{strict:true,allow:[this.paths.root]}},
            environments:{client:{dev:{preTransformRequests:false,warmup:[]}}},
            optimizeDeps:{noDiscovery:true,include:capabilities.include,needsInterop:capabilities.needsInterop,
                extensions:['.js','.mjs','.cjs','.ts','.mts','.cts','.jsx','.tsx'],
                rolldownOptions:{tsconfig:false,plugins:[{name:'typeser-selected-optimizer-input',
                    load:{order:'pre',handler:id=>{
                        this.active();const file=this.splitId(id).file;
                        if(!this.packageFile(file,true)||!/\.[cm]?[jt]sx?$/.test(file))this.refuse('selected_optimizer_input_unsupported');
                        const captured=this.dependency(file),code=captured.bytes.toString('utf8');
                        if(/sourceMappingURL\s*=/.test(code))this.refuse('selected_vite_input_map_unsupported');
                        return {code};
                    }},
                    generateBundle:{order:'post',handler:(options,bundle,isWrite)=>{
                        if(!isWrite)return;
                        if(this.declarationState!=='none'||options.sourcemap!=='hidden'||typeof options.dir!=='string')
                            this.refuse('selected_optimizer_declaration_invalid');
                        const directory=this.paths.physical(path.resolve(options.dir));
                        if(path.dirname(directory)!==this.cacheDirectory||!/^deps_temp_[a-f0-9]+$/.test(path.basename(directory)))
                            this.refuse('selected_optimizer_output_scope');
                        for(const [name,value] of Object.entries(bundle)){
                            if(value.type!=='chunk')continue;
                            this.outputName(name);
                            if(name!==value.fileName||typeof value.code!=='string')this.refuse('selected_optimizer_declaration_invalid');
                            if(value.map===null){
                                if(value.sourcemapFileName!==null)this.refuse('selected_optimizer_declaration_invalid');
                                this.declarations.set(name,{fileName:name,code:String(value.code),kind:'native-unmapped'});
                            }else{
                                if(typeof value.sourcemapFileName!=='string')this.refuse('selected_optimizer_declaration_invalid');
                                this.outputName(value.sourcemapFileName);
                                const map=this.map(JSON.parse(value.map.toString()));
                                this.declarations.set(name,{fileName:name,code:String(value.code),kind:'mapped',
                                    mapFileName:String(value.sourcemapFileName),map:structuredClone(map)});
                            }
                        }
                        if(!this.declarations.size)this.refuse('selected_optimizer_declaration_invalid');
                        this.declarationState='cold-generated';
                    }}}]}},
            plugins:[this.plugin(),...(config.plugins??[])]};
    }
    finishStartup(server:ViteDevServer):void {
        // configureServer receives Vite's reflex proxy; bind its original public resources.
        if(this.returnedServer!==null||!this.serverParts||server.httpServer!==this.serverParts.http
            ||server.middlewares!==this.serverParts.middlewares||server.environments.client!==this.serverParts.client
            ||!server.httpServer.listening)this.refuse('selected_vite_server_mismatch');
        this.returnedServer=server;
        this.assertCurrent();
        if(server.config.server.forwardConsole.enabled!==false)this.refuse('selected_vite_console_mismatch');
        if(server.config.server.preTransformRequests!==false||server.environments.client.config.dev.preTransformRequests!==false)
            this.refuse('selected_vite_pretransform_mismatch');
        const optimizer=server.environments.client.depsOptimizer;
        if(!optimizer||optimizer.initState!=='initialized')this.refuse('selected_optimizer_not_initialized');
        this.captureOptimizer(optimizer.metadata);
        this.assertCurrent();this.startupComplete=true;this.admitted=true;
    }
    private outputName(name:string):void {
        if(!name||path.isAbsolute(name)||name.includes('\\')||name.split('/').some(p=>!p||p==='.'||p==='..'||/[:\x00-\x1f]/.test(p)))
            this.refuse('selected_optimizer_output_scope');
    }
    private captureOptimizer(metadata:DepOptimizationMetadata):void {
        const include=selectedViteCapabilities(this.app.app.mcp).include;
        if(Object.keys(metadata.discovered).length||JSON.stringify(Object.keys(metadata.optimized).sort())!==JSON.stringify([...include].sort()))
            this.refuse('selected_optimizer_entry_mismatch');
        if(this.declarationState==='none')this.refuse('selected_optimizer_declaration_missing');
        const names=new Set<string>();
        for(const info of [...Object.values(metadata.optimized),...Object.values(metadata.chunks)]){
            const file=path.resolve(info.file);
            const name=path.relative(path.join(this.cacheDirectory,'deps'),file).replaceAll(path.sep,'/');this.outputName(name);
            const declaration=this.declarations.get(name);
            if(!file.startsWith(path.join(this.cacheDirectory,'deps')+path.sep)||!file.endsWith('.js')||!info.browserHash||this.optimized.has(file)||!declaration)
                this.refuse('selected_optimizer_output_invalid');
            names.add(name);
            const code=this.dependency(file).bytes;
            if(!code.equals(Buffer.from(declaration.code)))this.refuse('selected_optimizer_output_changed');
            if(declaration.kind==='mapped'){
                const mapFile=this.paths.physical(path.join(this.cacheDirectory,'deps',declaration.mapFileName));
                const bytes=this.dependency(mapFile).bytes,map=this.map(JSON.parse(bytes.toString('utf8')));
                if(!isDeepStrictEqual(map,declaration.map))this.refuse('selected_optimizer_map_changed');
                this.optimizedMaps.set(mapFile,{bytes,browserHash:info.browserHash});
            }
            this.optimized.set(file,{declaration:structuredClone(declaration),browserHash:info.browserHash});
        }
        if(names.size!==this.declarations.size||[...this.declarations.keys()].some(name=>!names.has(name)))this.refuse('selected_optimizer_output_invalid');
        const directory=this.paths.physical(path.join(this.cacheDirectory,'deps'));
        const expected=new Set(['_metadata.json','package.json',...this.declarations.keys(),
            ...[...this.declarations.values()].flatMap(value=>value.kind==='mapped'?[value.mapFileName]:[])]);
        const actual=readdirSync(directory);
        if(actual.length!==expected.size||actual.some(name=>!expected.has(name)))
            this.refuse('selected_optimizer_output_invalid');
        if(!isDeepStrictEqual(JSON.parse(this.dependency(path.join(directory,'package.json')).bytes.toString('utf8')),{type:'module'}))
            this.refuse('selected_optimizer_output_invalid');
        const disk=JSON.parse(this.dependency(path.join(directory,'_metadata.json')).bytes.toString('utf8'));
        for(const name of ['hash','lockfileHash','configHash','browserHash'] as const)
            if(disk[name]!==metadata[name])this.refuse('selected_optimizer_metadata_changed');
        for(const section of ['optimized','chunks'] as const){
            if(!disk[section]||!isDeepStrictEqual(Object.keys(disk[section]).sort(),Object.keys(metadata[section]).sort()))
                this.refuse('selected_optimizer_metadata_changed');
            for(const [id,info] of Object.entries(metadata[section]))
                if(disk[section][id].file!==path.relative(directory,info.file).replaceAll(path.sep,'/'))this.refuse('selected_optimizer_metadata_changed');
        }
    }
    closeAdmission():void{this.admitted=false;}
}

