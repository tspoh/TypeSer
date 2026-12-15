// Executes production metadata validators/authoring functions with bounded
// metadata doubles. PostgreSQL publication and real-client acceptance run separately on an explicitly authorized target.
async function checkMcpContract$() {
    const assert$ = require('node:assert/strict');
    const fs$ = require('node:fs');
    const vm$ = require('node:vm');
    const parser$ = require('@babel/parser');
    const {transformWithOxc} = require('vite');
    class Memory$ {}
    class Trigger$ {}
    class ApiService$ {}
    class ApiOperation$ {}
    class ApiResource$ {}
    ApiResource$.empty_value_$ = new ApiResource$();
    class Scalar$ {}
    class Reference$ {}
    class Table$ {}
    class Boolean$ {}
    class String$ {}
    class Uuid$ extends String$ {}
    Uuid$.regexp$ = '^$|^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$';
    class Number$ {}
    class Register$ {}
    class Site$ {}
    const kinds$ = Object.fromEntries(['before_write', 'on_write', 'before_delete', 'on_delete',
        'on_client_application_start', 'on_user_request', 'on_configuration_saved',
        'on_configuration_pre_policies', 'custom_trigger', 'api', 'rls_select_permissive',
        'rls_select_restrictive', 'rls_insert_permissive', 'rls_insert_restrictive',
        'rls_update_permissive', 'rls_update_restrictive', 'rls_delete_permissive',
        'rls_delete_restrictive'].map(name$ => [name$ + '$', {}]));
    // Existing enum ID 0 remains BeforeWrite; API has its own typed identity.
    kinds$.empty_value_$ = kinds$.before_write$;
    const context$ = {Object, Array, Number, String, Error, md_memory_object: Memory$,
        md_trigger: Trigger$, md_api_service: ApiService$, md_api_operation: ApiOperation$, md_api_resource: ApiResource$, attr_scalar: Scalar$, attr_ref: Reference$, attr_table: Table$, md_boolean: Boolean$,
        md_string: String$, sys_uuid: Uuid$, md_number: Number$, md_independent_info_register: Register$,
        sys_trigger_type: kinds$, md_site: Site$, isRef$: value$ => value$?.ref === true,
        refTarget$: value$ => value$.target, persistentGuid$: value$ => value$.guid};
    vm$.createContext(context$);
    for (const file$ of ['src/platform/metadata/api-contract.ts',
        'src/platform/configurator/trigger-source.ts', 'src/platform/configurator/api-source.ts', 'src/platform/configurator/api-settings.ts']) {
        const source$ = fs$.readFileSync(file$, 'utf8');
        const ast$ = parser$.parse(source$, {sourceType: 'module', plugins: ['typescript']});
        assert$.ok(ast$.program.body.every(node$ => (node$.declaration ?? node$).type !== 'VariableDeclaration'), file$);
        const functions$ = ast$.program.body.map(node$ => node$.declaration ?? node$)
            .filter(node$ => node$.type === 'FunctionDeclaration')
            .map(node$ => source$.slice(node$.start, node$.end)).join('\n');
        vm$.runInContext((await transformWithOxc(functions$, 'mcp-contract-test.ts')).code, context$);
    }
    assert$.equal(context$.apiUiResourceContract$(null), null);
    assert$.equal(context$.apiUiResourceContract$({uri:'ui://fixture-ui/open-ai/widget-v1.html',description:'Fixture QA'}).uri,
        'ui://fixture-ui/open-ai/widget-v1.html');
    const site$ = {ref: true, target: new Site$(), guid: '00000000-0000-0000-0000-0000000100c8'};
    const embedded$ = context$.apiUiResourceContract$({uri:'ui://fixture-ui/open-ai/orders-v3.html',description:'Orders',
        embed$: {site$: site$, path$: '/home?widget=orders&tour=&play='}});
    assert$.equal(embedded$.frameSite, site$.guid);
    assert$.equal(embedded$.framePath, '/home?widget=orders&tour=&play=');
    for (const embed$ of [{site$: {}, path$: '/home'}, {site$: site$, path$: '//other.example'},
        {site$: site$, path$: '/home"'}, {site$: site$, path$: '/home', extra: true}])
        assert$.throws(() => context$.apiUiResourceContract$({uri:'ui://fixture-ui/open-ai/orders-v3.html',description:'Orders',embed$}),
            /Invalid API UI resource embedding metadata/);
    for (const invalid$ of [{uri:'https://other.example/widget.html',description:'Other'},
        {uri:'ui://fixture-ui/../widget.html',description:'Other'}, {uri:'ui://fixture-ui/widget.html',description:''},
        {uri:'ui://fixture-ui/widget.html',description:'Other',script:'untrusted'}, {uri:'ui://fixture-ui/widget.html?actor=1',description:'Other'}])
        assert$.throws(() => context$.apiUiResourceContract$(invalid$), /Invalid API UI resource metadata/);
    class Input$ extends Memory$ {}
    class Output$ extends Memory$ {}
    class Group$ extends ApiOperation$ {}
    class Services$ extends ApiService$ {}
    function fixture$() {
        const root$ = {children: {operations$: Group$, services$: Services$}};
        Services$.parent_$ = root$; Services$.children = {};
        Services$.values_$ = {service$: new ApiService$()};
        Input$.parent_$ = Output$.parent_$ = Group$.parent_$ = root$;
        Group$.children = {};
        Group$.values_$ = {arbitrary_endpoint$: Object.assign(new ApiOperation$(), {
            predefined_name$: 'arbitrary_endpoint$', service$: Services$.values_$.service$, ui_resource$: ApiResource$.empty_value_$, in_type$: Input$, out_type$: Output$, handler$: 'BEGIN END;'
        })};
        return {root: root$, entry: Group$.values_$.arbitrary_endpoint$};
    }
    const valid$ = fixture$();
    context$.validateApiServices$(valid$.root, true);
    assert$.equal(context$.triggerKind$(valid$.entry), kinds$.api$);
    assert$.equal(context$.triggerSqlFileName$('arbitrary_endpoint$', kinds$.api$), 'arbitrary_endpoint-api.sql');
    assert$.equal(context$.triggerSqlFileName$('normal_guard$', kinds$.before_write$), 'normal_guard-before_write.sql');
    const apiHeader$ = context$.triggerManagedSql$('arbitrary_endpoint$', kinds$.api$, 'input', 'output');
    assert$.match(apiHeader$, /-- Trigger type: api[\s\S]*\n    IN input_value input,\n[\s\S]*\n    OUT output_value output\n/);
    assert$.match(context$.triggerManagedSql$('normal_guard$', kinds$.before_write$), /Trigger type: before_write/);
    for (const mutate$ of [x$ => {x$.entry.service$ = new ApiService$();},
        x$ => {x$.entry.handler$ = '';}, x$ => {x$.entry.in_type$ = Memory$;},
        x$ => {Input$.parent_$ = {};}, x$ => {Group$.parent_$ = {};},
        x$ => {Group$.values_$.duplicate$ = {...x$.entry}; Object.setPrototypeOf(Group$.values_$.duplicate$, ApiOperation$.prototype);}
    ]) {
        const x$ = fixture$(); mutate$(x$);
        assert$.throws(() => context$.validateApiServices$(x$.root, true));
    }
    const multiple$ = fixture$();
    multiple$.entry.sites$ = [{value$: {}}];
    Group$.values_$.another$ = Object.assign(new ApiOperation$(), {...multiple$.entry, predefined_name$: 'second_endpoint$'});
    context$.validateApiServices$(multiple$.root, true);
    assert$.equal(context$.triggerKindFromManagedSql$('--<<MD\n-- Trigger type: api\n'), kinds$.api$);
    context$.validateApiServices$({children: {}}, true);
    const nested$ = fixture$();
    const owner$ = {children: {trigger$: Group$}};
    nested$.root.children = {owner$: owner$}; Group$.parent_$ = owner$;
    assert$.throws(() => context$.validateApiServices$(nested$.root, true), /direct configuration container/);
    class Text$ extends String$ {}
    Text$.length$ = 500;
    Input$.fields_$ = {message$: Object.assign(new Scalar$(), {value_type$: Text$,description$: 'A bounded acknowledgement message'})};
    const schema$ = context$.apiMemoryObjectContract$(Input$, [{id: 7, new_name: 'message$'}]);
    assert$.equal(schema$.fields.message, '7');
    assert$.equal(schema$.schema.properties.message.maxLength, 500);
    assert$.equal(schema$.schema.properties.message.description, 'A bounded acknowledgement message');
    assert$.equal(schema$.schema.additionalProperties, false);
    class Lookup$ extends Memory$ {}
    Lookup$.fields_$ = {customer_ref$: Object.assign(new Scalar$(), {value_type$: Uuid$})};
    const uuid$ = context$.apiMemoryObjectContract$(Lookup$, [{id: 1, new_name: 'customer_ref$'}]).schema.properties.customer_ref;
    assert$.equal(uuid$.type, 'string');
    assert$.equal(uuid$.maxLength, 36);
    assert$.equal(uuid$.pattern, Uuid$.regexp$);
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id: 1, new_name: 'unknown$'}]));
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, []));
    Text$.regexp$ = '.*';
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id: 7, new_name: 'message$'}]), /qualifiers/);
    Text$.regexp$ = '';
    Input$.fields_$.message$ = {};
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id: 7, new_name: 'message$'}]), /only scalar/);
    class Row$ extends Memory$ {}
    class Candidate$ extends Memory$ {}
    class Quantity$ extends Number$ {}
    Quantity$.digit_count$ = 3; Quantity$.precision$ = 0; Quantity$.min_value$ = 1; Quantity$.max_value$ = 100;
    Candidate$.fields_$ = {item$: Object.assign(new Reference$(), {value_type$: Register$})};
    Row$.fields_$ = {text$: Object.assign(new Scalar$(), {value_type$: Text$}),
        quantity$: Object.assign(new Scalar$(), {value_type$: Quantity$}),
        candidates$: Object.assign(new Table$(), {value_type$: Candidate$})};
    Input$.fields_$ = {lines$: Object.assign(new Table$(), {value_type$: Row$})};
    function rowAttributes$(type$) {
        if (type$ === Row$) return [{id: 11,new_name:'text$'}, {id: 12,new_name:'quantity$'}, {id: 13,new_name:'candidates$'}];
        if (type$ === Candidate$) return [{id:21,new_name:'item$'}];
        throw new Error('Unexpected row type');
    }
    const tableSchema$ = context$.apiMemoryObjectContract$(Input$, [{id:7,new_name:'lines$'}], rowAttributes$);
    assert$.equal(tableSchema$.schema.properties.lines.maxItems, 10);
    assert$.equal(tableSchema$.schema.properties.lines.items.additionalProperties, false);
    assert$.equal(tableSchema$.collections.lines.fields.quantity, '12');
    assert$.equal(tableSchema$.collections.lines.schema.properties.quantity.minimum, 1);
    assert$.equal(tableSchema$.collections.lines.collections.candidates.fields.item, '21');
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id:7,new_name:'lines$'}]), /published Memory Object/);
    Row$.fields_$.candidates$.value_type$ = Input$;
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id:7,new_name:'lines$'}],
        type$ => type$ === Input$ ? [{id:7,new_name:'lines$'}] : rowAttributes$(type$)), /acyclic/);
    Row$.fields_$.candidates$.value_type$ = Candidate$;
    class Deep$ extends Memory$ {}
    Deep$.fields_$ = {text$: Object.assign(new Scalar$(), {value_type$: Text$})};
    Candidate$.fields_$ = {more$: Object.assign(new Table$(), {value_type$: Deep$})};
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id:7,new_name:'lines$'}], type$ =>
        type$ === Candidate$ ? [{id:21,new_name:'more$'}] : type$ === Deep$ ? [{id:31,new_name:'text$'}] : rowAttributes$(type$)), /two table levels/);
    Input$.fields_$.lines$.value_type$ = Register$;
    assert$.throws(() => context$.apiMemoryObjectContract$(Input$, [{id:7,new_name:'lines$'}], rowAttributes$), /published Memory Object/);
    const publisher$ = fs$.readFileSync('src/platform/configurator/save-to-pg.ts','utf8');
    const publisherAst$ = parser$.parse(publisher$, {sourceType:'module',plugins:['typescript','jsx']});
    const rowResolverNodes$ = [];
    function visit$(node$) {
        if (!node$ || typeof node$ !== 'object') return;
        if (node$.type==='VariableDeclaration' && node$.declarations.some(declaration$ =>
            ['apiSites$','rowAttributes$'].includes(declaration$.id?.name))) rowResolverNodes$.push(node$);
        for (const child$ of Object.values(node$)) {
            if (Array.isArray(child$)) for (const entry$ of child$) visit$(entry$);
            else if (child$ && typeof child$==='object') visit$(child$);
        }
    }
    visit$(publisherAst$.program);
    for (const [enabled$, readOnly$, idempotent$] of [[true,true,true], [true,false,true], [true,false,false], [false,false,false]]) {
        const operation$ = Object.assign(new ApiOperation$(), {annotations_enabled$:enabled$,read_only$:readOnly$,
            destructive$:false,idempotent$:idempotent$,open_world$:false});
        assert$.deepEqual(JSON.parse(JSON.stringify(context$.apiOperationAnnotations$(operation$))), enabled$ ?
            {readOnlyHint:readOnly$,destructiveHint:false,idempotentHint:idempotent$,openWorldHint:false} : null);
    }
    const legacy$ = fixture$();
    Group$.values_$.legacy$ = Object.assign(new Trigger$(), {predefined_name$:'legacy$',trigger_type$:kinds$.api$});
    assert$.throws(() => context$.validateApiServices$(legacy$.root), /must belong to API services/);
    const wrongResource$ = fixture$();
    wrongResource$.entry.ui_resource$ = Object.assign(new ApiResource$(), {service$:new ApiService$()});
    assert$.throws(() => context$.validateApiServices$(wrongResource$.root), /same service/);
    assert$.equal(rowResolverNodes$.length,2,'Expected the production API row admission resolver');
    const resolverCode$ = (await transformWithOxc(rowResolverNodes$.map(node$ => publisher$.slice(node$.start,node$.end)).join('\n'),'api-row-admission.ts')).code;
    for (const case$ of [
        {name:'explicit admitted row',sites:['a'],input:['a','b'],output:['a','b'],row:['a']},
        {name:'explicit unavailable row',sites:['b'],input:['a','b'],output:['a','b'],row:['a'],fail:true},
        {name:'all-sites trigger uses admitted root intersection',sites:[],input:['a','b'],output:['a'],row:['a']},
        {name:'all-sites trigger rejects unavailable admitted row',sites:[],input:['a','b'],output:['a','b'],row:['a'],fail:true},
        {name:'missing published row',sites:['a'],input:['a'],output:['a'],row:['a'],missing:true,fail:true},
        {name:'persistent row rejected',sites:['a'],input:['a'],output:['a'],row:['a'],kind:'t',fail:true},
        {name:'foreign configuration row rejected',sites:['a'],input:['a'],output:['a'],row:['a'],foreign:true,fail:true}
    ]) {
        const root$ = {};
        Row$.parent_$ = case$.foreign ? {} : root$;
        const attributes$ = [{id:11,new_name:'text$'}];
        const resolverContext$ = {root$:root$,explicitSites$:case$.sites,inputPayload$:{sites:case$.input},outputPayload$:{sites:case$.output},
            mainTypeByToken$:new Map(case$.missing ? [] : [[Row$,{t_typ:case$.kind ?? 'c',typ:'md_memory_object',new_name:'row',sites:case$.row,attributes:attributes$}]])};
        vm$.createContext(resolverContext$); vm$.runInContext(resolverCode$,resolverContext$);
        const resolver$ = vm$.runInContext('rowAttributes$',resolverContext$);
        if (case$.fail) assert$.throws(() => resolver$(Row$),undefined,case$.name);
        else assert$.equal(resolver$(Row$),attributes$,case$.name);
    }
    class HttpText$ extends String$ {}
    HttpText$.length$ = 0; HttpText$.regexp$ = ''; HttpText$.fixed_char$ = '';
    Input$.fields_$ = Object.fromEntries(['method$', 'path$', 'query$', 'origin$', 'headers$', 'body$']
        .map(name$ => [name$, Object.assign(new Scalar$(), {value_type$: HttpText$})]));
    const httpFields$ = Object.keys(Input$.fields_$).map((name$, index$) => ({new_name: name$, id: index$ + 41}));
    const httpContract$ = context$.siteHttpContract$(Input$, httpFields$, false);
    assert$.equal(httpContract$.method, '41'); assert$.equal(httpContract$.body, '46');
    assert$.throws(() => context$.siteHttpContract$(Input$, httpFields$.slice(1), false), /complete typed HTTP envelope/);
    HttpText$.length$ = 100;
    assert$.throws(() => context$.siteHttpContract$(Input$, httpFields$, false), /unrestricted text/);
    HttpText$.length$ = 0;
    class HttpStatus$ extends Number$ {}
    HttpStatus$.digit_count$ = 5; HttpStatus$.precision$ = 0;
    Output$.fields_$ = {status$: Object.assign(new Scalar$(), {value_type$: HttpStatus$}),
        headers$: Object.assign(new Scalar$(), {value_type$: HttpText$}), body$: Object.assign(new Scalar$(), {value_type$: HttpText$}),
        cookies$: Object.assign(new Scalar$(), {value_type$: HttpText$})};
    const outFields$ = [{new_name: 'status$', id: 11}, {new_name: 'headers$', id: 12}, {new_name: 'body$', id: 13}, {new_name: 'cookies$', id: 14}];
    assert$.throws(() => context$.siteHttpContract$(Output$,outFields$.slice(0,3),true),/complete typed HTTP envelope/);
    assert$.equal(context$.siteHttpContract$(Output$, outFields$, true).status, '11');
    assert$.equal(context$.siteHttpContract$(Output$, outFields$, true).cookies, '14');
    HttpStatus$.precision$ = 2;
    assert$.throws(() => context$.siteHttpContract$(Output$, outFields$, true), /requires an integer/);
    process.stdout.write('PASS MCP metadata/authoring: arbitrary names, typed API services, closed qualifiers, bounded typed tables, nested field IDs, cycle/depth/row-type rejection. Live OAuth is checked separately.\n');
}
checkMcpContract$().catch(error$ => {process.stderr.write(error$.stack + '\n'); process.exitCode = 1;});
