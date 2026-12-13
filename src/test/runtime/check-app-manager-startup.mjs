import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from 'vite';

/** Full actual manager startup, not an extracted resolver or manually parameterized child. */
async function main() {
    const args=process.argv.slice(2);assert.ok(args.length===0||args.length===1&&args[0]==='--expect-baseline-missing');
    const baseline=args.length===1,root=await fs.realpath(process.cwd());assert.equal(root,await fs.realpath(fileURLToPath(new URL('../../../',import.meta.url))));
    const base=path.join(root,'.local/verification'),missing=[];
    let ancestor=root;
    for(const segment of ['.local','verification']){
        ancestor=path.join(ancestor,segment);
        let stat;try{stat=await fs.lstat(ancestor);}catch(error){if(error.code!=='ENOENT')throw error;missing.push(ancestor);continue;}
        assert.ok(stat.isDirectory()&&!stat.isSymbolicLink(),'Fixture ancestors must be physical directories');
        assert.equal(await fs.realpath(ancestor),ancestor);
    }
    for(const directory of missing){
        const parent=path.dirname(directory);assert.equal(await fs.realpath(parent),parent);assert.ok(!(await fs.lstat(parent)).isSymbolicLink());
        await fs.mkdir(directory);assert.equal(await fs.realpath(directory),directory);
    }
    assert.equal(await fs.realpath(base),base);
    const fixture=await fs.mkdtemp(path.join(base,'app-manager-startup spaces-')),hash=source=>createHash('sha256').update(source).digest('hex');
    const report={status:'RUNNING',baselineExpectedMissing:baseline,fixtureRoot:fixture,nodeVersion:process.version,cases:[],liveOperations:0,
        boundary:'Actual current app_manager and unchanged RuntimeForm modules and actual metadata/form wrappers. Isolated DOM/history/media/storage/rAF adapters; no React DOM mount, HTTP, SQL, services, row controller/business application or provider auth.'};
    async function write(name,bytes){assert.ok(!name.split(/[\\/]/).some(x=>x==='..'||x.startsWith('.')));const file=path.join(fixture,name);assert.equal(await fs.realpath(path.dirname(file)),path.dirname(file));await fs.writeFile(file,bytes,{flag:'wx'});return file;}
    function host(initial, compact=false) {
        const mediaListeners=new Set();
        const navigationMedia={matches:compact,addEventListener(_,fn){mediaListeners.add(fn);},removeEventListener(_,fn){mediaListeners.delete(fn);},
            resize(matches){this.matches=matches;for(const fn of mediaListeners)fn();}};
        const errors=[],history=[],document={nodeType:9,addEventListener(){},removeEventListener(){}};
        function element(tag='div'){return {nodeType:1,tagName:tag.toUpperCase(),nodeName:tag.toUpperCase(),ownerDocument:document,
            style:{setProperty(){},removeProperty(){}},setAttribute(){},removeAttribute(){},addEventListener(){},removeEventListener(){},appendChild(){},removeChild(){},
            classList:{add(){},remove(){},contains(){return false;},toggle(){}}};}
        const rootElement=element();document.body=element('body');document.documentElement=element('html');document.createElement=element;document.getElementById=id=>{assert.equal(id,'root');return rootElement;};
        const window={document,setInterval(){return 1;},clearInterval(){},location:new URL(initial,'http://startup-fixture.invalid'),addEventListener(){},removeEventListener(){},open(){throw new Error('Navigation popup forbidden');},
            close(){},getComputedStyle(){return {};},innerWidth:1024,innerHeight:768,scrollY:0,scrollTo(){},navigator:{userAgent:'actual-manager-host-adapter'},
            matchMedia(query){return query==='(max-width: 48rem)'?navigationMedia:{matches:false,addEventListener(){},removeEventListener(){}};}};
        window.history={state:null,pushState(state,_,url){this.state=state;history.push({kind:'push',url:String(url),state});if(url!=null)window.location=new URL(url,window.location.href);},
            replaceState(state,_,url){this.state=state;history.push({kind:'replace',url:String(url),state});if(url!=null)window.location=new URL(url,window.location.href);},go(){throw new Error('History traversal outside startup scope');}};
        const frame=callback=>{queueMicrotask(()=>callback(performance.now()));return 1;};window.requestAnimationFrame=frame;document.defaultView=window;
        const storage={getItem(){return null;},setItem(){},removeItem(){}},sandbox=vm.createContext({window,self:window,document,navigator:window.navigator,sessionStorage:storage,localStorage:storage,
            console:{...console,error(...items){errors.push(items.map(x=>x?.message??String(x)).join(' '));}},URL,URLSearchParams,TextEncoder,TextDecoder,AbortController,Blob,performance,crypto:globalThis.crypto,setTimeout,clearTimeout,queueMicrotask,requestAnimationFrame:frame,Response,
            fetch(){throw new Error('HTTP forbidden in standalone manager check');}});
        return {sandbox,errors,history};
    }
    const scenarios=[
        {name:'retained-root',route:'/'},
        {name:'retained-named-home-query',route:'/home?filter=welcome&by_user=reader@localhost&token=private#section',navigationSearch:false},
        {name:'retained-numeric-home-row',route:'/7102?row=fixture-key&open=1&new=1&filter=home&by_user=reader@localhost&token=private#top'},
        {name:'retained-unknown-home',route:'/unknown-route?row=unknown-key&open=1&new=1&filter=unknown&by_user=reader@localhost&token=private#fragment'},
        {name:'retained-unknown-numeric-home',route:'/999999?filter=unknown#custom'},
        {name:'retained-other-deep-link',route:'/other?row=fixture-key&open=1&new=1&filter=pending&by_user=reader@localhost&token=private#foreign',other:true},
        {name:'retained-background-numeric-home',route:'/7103?row=fixture-key&open=1&new=1&filter=pending&by_user=reader@localhost&token=private#foreign',other:true,namedHome:false},
        {name:'primary-home-row',route:'/home?row=fixture-key&open=1&new=1&by_user=reader@localhost&token=private#top',primary:true},
        {name:'primary-other-row',route:'/other?row=fixture-key&open=1&new=1&filter=pending&by_user=reader@localhost&token=private#foreign',other:true,primary:true},
        {name:'retained-missing-hook',route:'/home',hook:'absent'},
        {name:'retained-missing-marker',route:'/home',hook:'missing-marker'},
        {name:'primary-missing-hook',route:'/home',primary:true,hook:'absent'},
    ];
    try {
        const entry=await write('neutral-startup-fixture.tsx',String.raw`import {isValidElement,type ReactNode} from 'react';
import {app_manager} from 'src/platform/runtime/app-manager';
import type {AppManagerParameters, app_manager$nav_tree} from 'src/platform/runtime/app-manager';
import {withRequestedUser$} from 'src/platform/auth/requested-user';
import {Link$,type LinkProps} from 'src/platform/ui/common/Link';
import {TreeTableState} from 'src/platform/ui/tree/tree';
import {RuntimeForm} from 'src/platform/ui/form/runtime-form';
import {RuntimeRenderError} from 'src/platform/ui/form/RuntimeRenderError';
import {gAllOpenForms} from 'src/platform/runtime/globals';
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {md_form,md_metadata} from 'src/platform/metadata/metadata';
import type {MdModelClassSpec,SpecStatic,SpecStaticValues} from 'src/platform/types/types';
import type {FForm,RuntimeTreeCell} from 'src/platform/ui/contracts/types-ui';
import type {Sys_ui_form_parameters} from 'src/platform/ui/model/ui-forms';
import {ui_enum_form_view_mode} from 'src/platform/ui/model/ui-enums';
type Options$={primary:boolean;hook:'present'|'absent'|'missing-marker';namedHome:boolean;requestedUser:string;reuse:boolean;navigationSearch?:boolean;homeCount?:0|2;menu?:boolean;panel?:boolean};
type Marker$={readonly identity$:object;readonly ordinal$:number;readonly destination$:'home'|'other'};
type Opening$=Sys_ui_form_parameters&{marker$:Marker$};
export async function run$(options$:Options$){
    const trace$:object[]=[],identity$={},returned$:{target$:'home'|'other';marker$:Marker$}[]=[],constructed$:RuntimeForm<any>[]=[];
    let ordinal$=0;
    function render$(form$:FForm<typeof StartupHome$>|FForm<typeof StartupOther$>,kind$:'home'|'other'){
        const marker$=form$.parameters$.marker$,parameters$=form$.parameters$;
        trace$.push({event:'jsx',target:kind$,markerOrdinal:marker$?.ordinal$??null,markerHasExactIdentity:marker$?.identity$===identity$,
            managerIsOwner:!!form$.owner_form_$&&form$.layout_states_$.manager$===form$.owner_form_$,ownerIsActualManager:form$.owner_form_$?.form_class_$===app_manager,
            ownerCloseSame:parameters$.owner$===parameters$.close_on_owner_close$,viewWorkspace:parameters$.view_mode$===ui_enum_form_view_mode.workspace$,
            parameterKeys:Object.keys(parameters$).sort(),rowPending:form$.row_pending_$(),row:form$.row_state_$.request$?.parameters$.row_url_$??null});
        constructed$.push(form$);
        if(!marker$||marker$.identity$!==identity$)throw new Error('Startup '+kind$+' requires its typed marker');
        const {Form$}=form$;
        return <Form$/>;
    }
    function HomeJSX$(form$:FForm<typeof StartupHome$>){return render$(form$,'home');}
    function OtherJSX$(form$:FForm<typeof StartupOther$>){return render$(form$,'other');}
    class StartupHome$ extends md_form{
        declare parameters$:Opening$;
        declare static readonly render_form_$:typeof HomeJSX$;
        static spec_$:MdModelClassSpec<typeof StartupHome$>={
            static$:()=>({render_form_$:HomeJSX$} as const satisfies SpecStatic<typeof StartupHome$>),
            staticFieldValues$:()=>({code$:7102,description$:'Neutral startup Home',main_home_form$:options$.homeCount!==0,route_path$:options$.namedHome?'home':undefined} as const satisfies SpecStaticValues<typeof StartupHome$>),
        };
    }
    class StartupOther$ extends md_form{
        declare parameters$:Opening$;
        declare static readonly render_form_$:typeof OtherJSX$;
        static spec_$:MdModelClassSpec<typeof StartupOther$>={
            static$:()=>({render_form_$:OtherJSX$} as const satisfies SpecStatic<typeof StartupOther$>),
            staticFieldValues$:()=>({code$:7103,description$:'Neutral other form',main_home_form$:options$.homeCount===2,route_path$:'other'} as const satisfies SpecStaticValues<typeof StartupOther$>),
        };
    }
    class StartupConfiguration$ extends md_metadata{
        static spec_$:MdModelClassSpec<typeof StartupConfiguration$>={
            staticFieldValues$:()=>({code$:7101,description$:'Neutral manager startup fixture',schema_name$:'startup_fixture'} as const satisfies SpecStaticValues<typeof StartupConfiguration$>),
            children$:()=>[StartupHome$,StartupOther$],
        };
    }
    initMetadata(StartupConfiguration$,false);
    const hook$:NonNullable<AppManagerParameters['route_parameters_$']>=(type$,url$)=>{
        const target$=type$===StartupHome$?'home':type$===StartupOther$?'other':undefined;
        if(!target$)throw new Error('Unexpected route class token');
        const marker$:Marker$={identity$:identity$,ordinal$:++ordinal$,destination$:target$};returned$.push({target$,marker$});
        trace$.push({event:'callback',target:target$,ordinal:ordinal$,url:url$.href,constructedHome:constructed$.filter(x=>x.form_class_$===StartupHome$).length,constructedOther:constructed$.filter(x=>x.form_class_$===StartupOther$).length});
        return {owner$:undefined,close_on_owner_close$:undefined,view_mode$:ui_enum_form_view_mode.floating$,
            ...(options$.hook==='missing-marker'?{}:{marker$:marker$})};
    };
    const parameters$:AppManagerParameters={
        application_context$:{init$:{configuration_schema:'startup_fixture',site_ref:'fixture-site',real_user_ref:'fixture-real-user',requested_user$:options$.requestedUser,
            ...(options$.menu?{capabilities:{epoch:'fixture',types:{7102:1,7103:1},commands:{},system:0}}:{}),
            configuration_version:{pg_version:'1',deploy_version:'1',ready:true,enforced:true},email:'fixture@localhost',name:'Fixture',picture:'',real_email:'fixture@localhost',real_name:'Fixture',
            impersonated:false,debug_auth_allowed:false,source_authoring_allowed:false,application_sites:[]},
            authenticate_$(){throw new Error('Authentication forbidden in standalone startup check');},request_$(){throw new Error('HTTP forbidden in standalone startup check');}},
        classes$:[StartupConfiguration$],replace_primary_page$:options$.primary,
        ...(options$.menu&&options$.primary?{navigation_query_keys$:['pace']}:{}),
        ...(options$.navigationSearch===undefined?{}:{navigation_search$:options$.navigationSearch}),
        ...(options$.hook==='absent'?{}:{route_parameters_$:hook$}),
    };
    const manager$=new RuntimeForm(app_manager,parameters$) as FForm<typeof app_manager>;
    async function settle$(){for(let i$=0;i$<32;i$++)await Promise.resolve();}
    async function facts$(child$:RuntimeForm<any>){
        let initializationError$:string|null=null;try{await child$.when_initialized_$();}catch(error$){initializationError$=(error$ as Error).message;}
        const marker$=(child$.parameters$ as Opening$).marker$,content$=isValidElement<{content$:ReactNode}>(child$.jsx_$)?child$.jsx_$.props.content$:undefined;
        return {kind:child$.form_class_$===StartupHome$?'home':'other',initializationFailed:initializationError$!==null,
            initializationError:initializationError$,errorView:isValidElement(content$)&&content$.type===RuntimeRenderError,
            actualMaterializedRoot:isValidElement(content$)&&content$.type===child$.Form$,reactiveRenderFailed:child$.render_state_$.failed$,
            markerOrdinal:marker$?.ordinal$??null,exactIdentity:!!marker$&&marker$.identity$===identity$,
            exactFirstHomeCallbackMarker:child$.form_class_$===StartupHome$&&!!marker$&&marker$===returned$.find(x=>x.target$==='home')?.marker$,
            ownerExact:child$.owner_form_$===manager$&&child$.parameters$.owner$===manager$,
            closeExact:child$.parameters$.close_on_owner_close$===manager$,parentExact:child$.parent_form_$===manager$,attachedManagerExact:child$.layout_states_$.manager$===manager$,
            viewWorkspace:child$.layout_states_$.view_mode$===ui_enum_form_view_mode.workspace$,
            pendingRow:child$.row_pending_$(),pendingParameters:child$.row_state_$.request$?{row:child$.row_state_$.request$.parameters$.row_url_$??null,open:child$.row_state_$.request$.parameters$.open_row_$??null,new:child$.row_state_$.request$.parameters$.new_row_$??null}:null};
    }
    let managerFailure$:string|null=null;
    try{
        try{await manager$.when_initialized_$();}catch(error$){managerFailure$=(error$ as Error).message;}
        await settle$();
        if(options$.homeCount!==undefined) return {managerFailure:managerFailure$,openedForms:constructed$.length};
        const children$=[...gAllOpenForms].filter(x=>x.layout_states_$.manager$===manager$&&x!==manager$) as RuntimeForm<any>[];
        const firstHome$=children$.find(x=>x.form_class_$===StartupHome$);
        const managerRoot$=isValidElement<{content$:ReactNode}>(manager$.jsx_$)?manager$.jsx_$.props.content$:undefined;
        if(!isValidElement<{children?:ReactNode}>(managerRoot$)||managerRoot$.type!==manager$.Form$)throw new Error('Expected the manager form root');
        // The first root render registers inline form items, including the navigation search field.
        new manager$.Form$(managerRoot$.props).render();
        const navigation$=manager$.items$.NavigationTree_$;
        const startup$={trace:trace$.slice(),children:await Promise.all(children$.map(facts$)),homeConstructors:constructed$.filter(x=>x.form_class_$===StartupHome$).length,otherConstructors:constructed$.filter(x=>x.form_class_$===StartupOther$).length,
            callbackCount:returned$.length,managerFailure:managerFailure$,managerInitializationFailed:managerFailure$!==null,
            url:window.location.href,historyState:window.history.state,actualManager:manager$.form_class_$===app_manager,
            preference:manager$.nav_tree_open$,visible:manager$.nav_tree_visible$,
            navigationSearchField:!!manager$.items$.NavigationSearch$,navigationSearchProvider:typeof navigation$.row_search_text$==='function',
            navigationReadOnly:navigation$.read_only$,navigationRowActions:navigation$.row_actions_enabled_$};
        if(options$.panel){
            const media$=window.matchMedia('(max-width: 48rem)') as MediaQueryList & {resize(compact:boolean):void};
            const states$:Array<[boolean|null,boolean]>=[];
            const record$=()=>states$.push([manager$.nav_tree_open$,manager$.nav_tree_visible$]);
            const go$=async (path$:string)=>{
                if(!await manager$.navigate_$!(path$))throw new Error('Navigation failed '+path$);
                await settle$();
                record$();
            };
            record$();
            await go$('/other');
            await go$('/home');
            await go$('/other');
            manager$.toggle_navigation_$();record$();
            await go$('/home');
            await go$('/other');
            manager$.open_navigation_if_docked_$();record$();
            manager$.toggle_navigation_$();record$();
            await go$('/home');
            media$.resize(true);record$();
            manager$.toggle_navigation_$();record$();
            manager$.toggle_navigation_$();record$();
            media$.resize(false);record$();
            await go$('/other');
            return states$;
        }
        if(options$.menu){
            const row$=[...manager$.nav_tree$.iterate(true)].find(item$=>item$.link$==='/home');
            if(!row$)throw new Error('Missing Home navigation row');
            const cell$:RuntimeTreeCell<app_manager$nav_tree>=manager$.items$.NavigationColumn$.custom_table_cell$;
            const link$=cell$((...values$)=>values$,row$);
            if(!isValidElement<LinkProps>(link$)||link$.type!==Link$||link$.props.inherit_query$!==false||!link$.props.onNavigate$)
                throw new Error('Menu links must use the router without inheriting the current query');
            const href$=withRequestedUser$(link$.props.to$);
            if(options$.primary){
                // A setting can change while the same menu cell remains mounted.
                const updated$=new URL(window.location.href);
                updated$.searchParams.set('pace','0');
                window.history.replaceState(window.history.state,'',updated$);
            }
            const before$=trace$.length;
            if(window.matchMedia('(max-width: 48rem)').matches)manager$.toggle_navigation_$();
            const menuVisible$=manager$.nav_tree_visible$;
            await link$.props.onNavigate$(href$);
            await settle$();
            return {startup:startup$,href:href$,url:window.location.href,events:trace$.slice(before$),
                menuVisible:menuVisible$,visible:manager$.nav_tree_visible$,preference:manager$.nav_tree_open$,
                allowed:manager$.capabilities$?.allows$({type$:StartupHome$.code$})};
        }
        let reuse$:object|null=null;
        if(options$.reuse&&firstHome$){
            const other$=children$.find(child$=>child$.form_class_$===StartupOther$);
            if(other$){
                const group$=manager$.nav_tree$.addLast({presentation$:'Fixture group',link$:''});
                const entry$=group$.children.addLast({presentation$:'Other',link$:'/other'});
                const tree$=new TreeTableState<app_manager$nav_tree>();
                tree$.item$=manager$.items$.NavigationTree_$;
                tree$.data_path$=manager$.nav_tree$;
                tree$.currentRow$=manager$.nav_tree_current_row$=entry$;
                for (const row$ of [group$,entry$]) {
                    if (tree$.rowTools$ || tree$.rowOptions$(row$).length)
                        throw new Error('Navigation groups and links must have no row actions');
                }
                const url$=window.location.href;
                tree$.onClickHierarchy$(group$,{stopPropagation(){},preventDefault(){}});
                if(tree$.isIdOpen$(group$)||manager$.nav_tree_current_row$!==group$||
                    manager$.header_active_form$!==other$||window.location.href!==url$)
                    throw new Error('Collapsing the current navigation branch must select the group and keep the workspace form and URL');
            }
            const previousMarker$=(firstHome$.parameters$ as Opening$).marker$;
            await manager$.navigate_$!('/'+(options$.namedHome?'home':String(StartupHome$.code$)));
            await settle$();
            if(manager$.nav_tree_current_row$?.link$!==manager$.route_for_$!(StartupHome$))
                throw new Error('Activating the Home route must select its navigation entry');
            const homes$=[...gAllOpenForms].filter(x=>x.layout_states_$.manager$===manager$&&x.form_class_$===StartupHome$);
            reuse$={sameInstance:homes$.length===1&&homes$[0]===firstHome$,sameOriginalParametersMarker:(firstHome$.parameters$ as Opening$).marker$===previousMarker$,
                homeConstructors:constructed$.filter(x=>x.form_class_$===StartupHome$).length,home:await facts$(firstHome$)};
        }
        return {startup:startup$,reuse:reuse$,finalTrace:trace$,actualRuntimeForm:true,manualChildConstruction:false};
    }finally{
        for(const form$ of [...gAllOpenForms].reverse())form$.close$(undefined,{skip_before_close$:true});
        if(gAllOpenForms.size!==0)throw new Error('Standalone manager forms leaked');
    }
}
`);
        const typeConfig=await write('tsconfig.fixture.json',JSON.stringify({extends:path.join(root,'tsconfig.json'),compilerOptions:{noEmit:true},files:[entry,path.join(root,'src/env.d.ts'),path.join(root,'css-modules.d.ts')],include:[path.join(root,'src')],exclude:[path.join(root,'node_modules')]},null,2));
        const typecheck=spawnSync(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'--project',typeConfig,'--noEmit'],{cwd:root,encoding:'utf8',windowsHide:true});await write('typecheck.stdout.log',typecheck.stdout??'');await write('typecheck.stderr.log',typecheck.stderr??'');report.fixtureTypecheck={exitCode:typecheck.status,signal:typecheck.signal};assert.equal(typecheck.status,0,'Neutral typed fixture must pass TypeScript');
        const built=await build({root,configFile:false,envFile:false,logLevel:'error',oxc:{jsx:{development:false}},resolve:{alias:[{find:'solutions.demo',replacement:path.join(root,'solutions.demo')},{find:'src',replacement:path.join(root,'src')}]},
            define:{__IS_DEV__:'0',__DEV_TOKEN__:'"startup-fixture"','import.meta.env.TYPESER_ENVIRONMENT':'"dev"','process.env.NODE_ENV':'"production"'},
            build:{write:false,minify:false,target:'esnext',lib:{entry,name:'AppManagerStartupCheck',formats:['iife']}}});
        const chunks=[built].flat().flatMap(x=>x.output).filter(x=>x.type==='chunk');assert.equal(chunks.length,1);const code=chunks[0].code,modules=chunks[0].moduleIds.map(x=>x.replaceAll('\\','/').split('?',1)[0]);assert.ok(modules.some(x=>x===path.join(root,'src/platform/runtime/app-manager.tsx').replaceAll('\\','/')));assert.ok(modules.some(x=>x===path.join(root,'src/platform/ui/form/runtime-form.tsx').replaceAll('\\','/')));assert.ok(!modules.some(x=>x.includes('/solutions.demo/')),'Neutral platform fixture must import no consumer configuration');
        await write('actual-manager-bundle.js',code);report.bundle={sha256:hash(code),modules};
        report.sourceInputs=[];for(const file of ['src/platform/runtime/app-manager.tsx','src/platform/ui/form/runtime-form.tsx','src/platform/auth/requested-user.ts']){const bytes=await fs.readFile(path.join(root,file));report.sourceInputs.push({path:file,sha256:hash(bytes),bytes:bytes.length});}
        for (const homeCount of [0, 2]) {
            const world = host('/home');
            vm.runInContext(code, world.sandbox, {timeout:20000});
            const result = await world.sandbox.AppManagerStartupCheck.run$({homeCount, namedHome:true, hook:'absent', requestedUser:''});
            assert.equal(result.openedForms, 0);
            if (homeCount === 0) assert.match(result.managerFailure, /Application home form is unavailable/);
            else for (const word of ['main_home_form$', 'StartupHome$', 'StartupOther$']) assert.ok(result.managerFailure.includes(word), result.managerFailure);
        }
        for(const scenario of scenarios){
            const world=host(scenario.route);vm.runInContext(code,world.sandbox,{timeout:20000});
            const result=JSON.parse(JSON.stringify(await world.sandbox.AppManagerStartupCheck.run$({primary:scenario.primary??false,hook:scenario.hook??'present',namedHome:scenario.namedHome!==false,requestedUser:new URL(scenario.route,'http://startup-fixture.invalid').searchParams.get('by_user')??'',reuse:!scenario.primary,navigationSearch:scenario.navigationSearch})));
            await write('case-'+scenario.name+'.json',JSON.stringify({scenario,result,history:world.history,errors:world.errors},null,2)+'\n');
            const start=result.startup,callbacks=start.trace.filter(x=>x.event==='callback'),homeJsx=start.trace.filter(x=>x.event==='jsx'&&x.target==='home'),otherJsx=start.trace.filter(x=>x.event==='jsx'&&x.target==='other'),home=start.children.find(x=>x.kind==='home'),other=start.children.find(x=>x.kind==='other'),negative=!!scenario.hook;
            assert.equal(start.actualManager,true);assert.equal(result.actualRuntimeForm,true);assert.equal(result.manualChildConstruction,false);assert.equal(start.managerFailure,null);assert.equal(start.managerInitializationFailed,false);
            assert.equal(start.navigationSearchField,scenario.navigationSearch!==false,'Navigation search field is present by default and can be disabled');
            assert.equal(start.navigationSearchProvider,scenario.navigationSearch!==false,'Navigation caption search follows the field setting');
            assert.equal(start.navigationReadOnly,true,'Navigation rows are read-only');
            assert.equal(start.navigationRowActions,false,'Navigation does not display a row toolbar');
            assert.equal(start.preference,null,'Startup has no manual panel preference');
            assert.equal(start.visible,!!scenario.other,'Only Home starts with the docked panel hidden');
            const needsHome=!scenario.primary||!scenario.other;
            assert.equal(homeJsx.length,needsHome?1:0);assert.equal(otherJsx.length,scenario.other?1:0);assert.equal(start.children.length,scenario.other&&!scenario.primary?2:1);
            const expectedMissing=negative||baseline&&!scenario.primary;
            if(needsHome){assert.equal(home.initializationFailed,expectedMissing);assert.equal(home.errorView,expectedMissing);assert.equal(home.initializationError,expectedMissing?'Startup home requires its typed marker':null);assert.equal(home.actualMaterializedRoot,!expectedMissing);assert.equal(home.reactiveRenderFailed,false);assert.equal(homeJsx[0].managerIsOwner,true);
                assert.equal(home.ownerExact,true);assert.equal(home.closeExact,true);assert.equal(home.parentExact,true);assert.equal(home.attachedManagerExact,true);assert.equal(home.viewWorkspace,true);
                if(!expectedMissing){assert.equal(home.exactIdentity,true);assert.equal(home.exactFirstHomeCallbackMarker,scenario.primary?false:true);assert.equal(homeJsx[0].markerHasExactIdentity,true);}
                if(!scenario.primary){assert.ok(!homeJsx[0].parameterKeys.some(x=>['row_url_$','open_row_$','new_row_$'].includes(x)),'Eager Home must not receive framework row intent');assert.equal(homeJsx[0].rowPending,false);}
            }
            if(other){assert.equal(other.initializationFailed,negative);assert.equal(other.errorView,negative);assert.equal(other.exactIdentity,!negative);assert.equal(other.ownerExact,true);assert.equal(other.closeExact,true);assert.equal(other.viewWorkspace,true);assert.equal(otherJsx[0].managerIsOwner,true);}
            const expectedCalls=scenario.hook==='absent'?[]:scenario.primary?[scenario.other?'other':'home',scenario.other?'other':'home']:baseline?[scenario.other?'other':'home',scenario.other?'other':'home']:['home',scenario.other?'other':'home',scenario.other?'other':'home'];
            assert.deepEqual(callbacks.map(x=>x.target),expectedCalls,'Stateful callback count/order');
            if(!scenario.primary&&scenario.hook!=='absent'){const firstJsx=start.trace.findIndex(x=>x.event==='jsx'&&x.target==='home');if(baseline)assert.equal(firstJsx,0);else{assert.equal(firstJsx,1);assert.equal(start.trace[0].event,'callback');assert.equal(start.trace[0].target,'home');}
                for(const call of callbacks.filter(x=>x.target==='other'))assert.equal(call.constructedHome,1,'No foreign callback may move before Home');
                if(!baseline){const expectedUrl=scenario.other?'http://startup-fixture.invalid/'+(scenario.namedHome===false?'7102':'home')+'?by_user=reader@localhost':new URL(scenario.route,'http://startup-fixture.invalid').href;assert.equal(callbacks[0].url,expectedUrl,'Home callback URL must preserve actual Home URL or only by_user on canonical background Home');}
            }
            const expectedNormalUrl=new URL(scenario.route,'http://startup-fixture.invalid').href;const normalCallbacks=callbacks.slice(scenario.primary||baseline?0:1);if(scenario.primary&&scenario.hook!=='absent'){assert.equal(normalCallbacks[0].url,expectedNormalUrl);assert.equal(normalCallbacks[1].url,scenario.other?'http://startup-fixture.invalid/other?filter=pending&by_user=reader%40localhost&token=private&new=#foreign':'http://startup-fixture.invalid/home?by_user=reader%40localhost&token=private&new=#top','Existing primary-page URL normalization remains exact');}else for(const call of normalCallbacks)assert.equal(call.url,expectedNormalUrl,'Existing resolver callback URL/order preserved');
            const rowTarget=scenario.other?other:home;if(new URL(scenario.route,'http://startup-fixture.invalid').searchParams.has('row')){assert.equal(rowTarget.pendingRow,true);assert.deepEqual(rowTarget.pendingParameters,scenario.primary?{row:null,open:false,new:true}:{row:new URL(scenario.route,'http://startup-fixture.invalid').searchParams.get('row'),open:true,new:true});if(scenario.other){assert.equal(home?.pendingRow??false,false);assert.equal(otherJsx[0].rowPending,true);}}
            if(result.reuse){assert.equal(result.reuse.sameInstance,true);assert.equal(result.reuse.sameOriginalParametersMarker,true);assert.equal(result.reuse.homeConstructors,1);}
            assert.equal(world.errors.length,expectedMissing&&needsHome?1:0,'Only the intended required-marker rejection may be logged');
            report.cases.push({scenario,result,history:world.history,errors:world.errors,status:expectedMissing?'EXPECTED_REQUIRED_MARKER_FAILURE':'PASS'});
        }
        for(const primary of [false,true]){
            const panelWorld=host('/home');
            vm.runInContext(code,panelWorld.sandbox,{timeout:20000});
            const states=await panelWorld.sandbox.AppManagerStartupCheck.run$({primary,hook:'present',namedHome:true,requestedUser:'',reuse:false,panel:true});
            assert.deepEqual(JSON.parse(JSON.stringify(states)),[
                [null,false],[null,true],[null,false],[null,true], // Follow the active workspace.
                [false,false],[false,false],[false,false],[false,false], // Manual hide also survives a tour request.
                [true,true],[true,true], // Manual show includes Home.
                [true,false],[true,true],[true,false],[true,true],[true,true], // Compact mode leaves the preference intact.
            ]);
            assert.deepEqual(panelWorld.errors,[]);
            report.cases.push({scenario:{name:primary?'primary-panel':'retained-panel'},states,status:'PASS'});
        }
        for(const primary of [false,true])for(const compact of [false,true]){
            const origin='http://startup-fixture.invalid';
            const world=host(primary?'/other?token=1&new&by_user=reader@localhost&tab=2&pace=750&filter=old#section':'/other?token=1&new',compact);
            vm.runInContext(code,world.sandbox,{timeout:20000});
            const result=await world.sandbox.AppManagerStartupCheck.run$({primary,hook:'present',namedHome:true,
                requestedUser:primary?'reader@localhost':'',reuse:false,menu:true});
            assert.equal(result.startup.children.find(child=>child.kind==='other').pendingParameters.new,true,'Direct link still requests creation');
            assert.equal(result.href,primary?'/home?by_user=reader@localhost':'/home');
            const expected=new URL(result.href,origin);
            if(primary)expected.searchParams.set('pace','0');
            const calls=result.events.filter(event=>event.event==='callback');
            assert.equal(calls.length,1);
            assert.equal(calls[0].url,expected.href,'Menu activation uses only the destination and opted-in settings');
            assert.equal(result.url,expected.href,'History must not merge in the source query again');
            assert.equal(result.allowed,true,'Removing a login token from the URL must not invalidate the session');
            assert.equal(result.startup.visible,!compact);
            assert.equal(result.menuVisible,true);
            assert.equal(result.visible,false,'Home hides the automatic panel and a menu selection closes the compact overlay');
            assert.equal(result.preference,null);
            assert.deepEqual(world.errors,[]);
            report.cases.push({scenario:{name:(primary?'primary-menu':'retained-menu')+(compact?'-compact':'')},result,history:world.history,status:'PASS'});
        }
        report.status=baseline?'BASELINE_P007_REPRODUCED_WITH_ACTUAL_MANAGER':'PASS';report.assertionBoundary='Exact stateful callback/constructor trace, callback URL, raw eager vs later row parameters, constructor marker identity, actual failure view/initialization and same-instance reuse. Primary-page traces available for exact before/after comparison.';
    }catch(error){report.status='FAIL';report.error={name:error.name,message:error.message,stack:error.stack};throw error;}
    finally{const file=path.join(fixture,'report.json');await fs.writeFile(file,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:report.status,report:file,cases:report.cases.length,baselineExpectedMissing:baseline}));}
}
await main();
