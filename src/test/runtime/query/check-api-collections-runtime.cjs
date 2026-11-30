// Prepare original API collection fixtures and source SQL in memory. Never executes SQL.
// Runtime target admission, execution and published-schema checks remain deferred.
void (async function checkApiCollectionsRuntime$() {
    if (process.argv.length !== 3 || process.argv[2] !== '--source-only') {
        process.stderr.write('Usage: node src/test/runtime/query/check-api-collections-runtime.cjs --source-only\nOnly source preparation is implemented; runtime and published modes are unavailable.\n');
        process.exitCode = 2;
        return;
    }
    const fs$ = require('node:fs');
    const assert$ = require('node:assert/strict');
    const path$ = require('node:path');
    const reference$ = '01a12a61-54a4-796e-8b24-5699cf4f0001';
    const candidate$ = {schema:{type:'object',properties:{item:{type:'string',pattern:'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'}},required:['item'],additionalProperties:false},fields:{item:'21'}};
    const row$ = {schema:{type:'object',properties:{text:{type:'string',maxLength:80},quantity:{type:'integer',minimum:1,maximum:100},candidates:{type:'array',maxItems:10,items:candidate$.schema}},required:['text','quantity','candidates'],additionalProperties:false},fields:{text:'11',quantity:'12',candidates:'13'},collections:{candidates:candidate$}};
    const contract$ = {schema:{type:'object',properties:{lines:{type:'array',maxItems:10,items:row$.schema}},required:['lines'],additionalProperties:false},fields:{lines:'7'},collections:{lines:row$}};
    const line$ = {text:'Kettle',quantity:2,candidates:[{item:reference$}]};
    const encodedLine$ = {'11':'Kettle','12':2,'13':[{'21':reference$}]};
    const cases$ = [
        {name:'inbound nested IDs and row order',data:{lines:[line$,{text:'Mug',quantity:3,candidates:[]}]},expected:{'7':[encodedLine$,{'11':'Mug','12':3,'13':[]}]}},
        {name:'outbound nested names and row order',to_ids:false,data:{'7':[encodedLine$,{'11':'Mug','12':3,'13':[]}]},expected:{lines:[line$,{text:'Mug',quantity:3,candidates:[]}]}},
        {name:'empty table',data:{lines:[]},expected:{'7':[]}},
        {name:'ten rows',data:{lines:Array(10).fill(line$)},expected:{'7':Array(10).fill(encodedLine$)}},
        {name:'ten candidates',data:{lines:[{...line$,candidates:Array(10).fill({item:reference$})}]},expected:{'7':[{...encodedLine$,'13':Array(10).fill({'21':reference$})}]}},
        {name:'eleven rows',data:{lines:Array(11).fill(line$)}},
        {name:'extra root field',data:{lines:[line$],actor:reference$}},
        {name:'null table',data:{lines:null}},
        {name:'object instead of table',data:{lines:line$}},
        {name:'null row',data:{lines:[null]}},
        {name:'scalar row',data:{lines:['Kettle']}},
        {name:'extra row field',data:{lines:[{...line$,actor:reference$}]}},
        {name:'missing quantity',data:{lines:[{text:'Kettle',candidates:[]}]}},
        {name:'null text',data:{lines:[{...line$,text:null}]}},
        {name:'long text',data:{lines:[{...line$,text:'x'.repeat(81)}]}},
        {name:'zero quantity',data:{lines:[{...line$,quantity:0}]}},
        {name:'negative quantity',data:{lines:[{...line$,quantity:-1}]}},
        {name:'quantity over bound',data:{lines:[{...line$,quantity:101}]}},
        {name:'fractional integer',data:{lines:[{...line$,quantity:1.5}]}},
        {name:'string quantity',data:{lines:[{...line$,quantity:'2'}]}},
        {name:'eleven candidates',data:{lines:[{...line$,candidates:Array(11).fill({item:reference$})}]}},
        {name:'extra nested candidate field',data:{lines:[{...line$,candidates:[{item:reference$,actor:reference$}]}]}},
        {name:'malformed reference',data:{lines:[{...line$,candidates:[{item:'forged-ref'}]}]}},
        {name:'null reference',data:{lines:[{...line$,candidates:[{item:null}]}]}},
        {name:'null candidate row',data:{lines:[{...line$,candidates:[null]}]}},
        {name:'table rejects hierarchy service field',data:{lines:[{...line$,'-17':1}]}},
        {name:'table rejects nested tree children',data:{lines:[{...line$,_r:[]}]}},
        {name:'output rejects unknown row ID',to_ids:false,data:{'7':[{...encodedLine$,'99':true}]}},
        {name:'root payload bound',data:{lines:[{...line$,text:'x'.repeat(17000)}]}},
    ].map(case$ => ({to_ids:true,fail:!Object.hasOwn(case$,'expected'),...case$}));
    const tooDeep$ = JSON.parse(JSON.stringify(contract$));
    tooDeep$.collections.lines.collections.candidates = {schema:{type:'object',properties:{more:{type:'array',maxItems:10,items:candidate$.schema}},required:['more'],additionalProperties:false},fields:{more:'22'},collections:{more:candidate$}};
    cases$.push({name:'third table level',to_ids:true,fail:true,contract:tooDeep$,data:{lines:[{...line$,candidates:[{more:[{item:reference$}]}]}]}});
    const unbounded$ = JSON.parse(JSON.stringify(contract$)); unbounded$.schema.properties.lines.maxItems = 11;
    cases$.push({name:'unbounded table contract',to_ids:true,fail:true,contract:unbounded$,data:{lines:[]}});

    assert$.equal(cases$.length, 31, 'Expected all original fixtures');
    assert$.equal(cases$.filter(case$ => !case$.fail).length, 5, 'Expected five success oracles');
    assert$.equal(cases$.filter(case$ => case$.fail).length, 26, 'Expected 26 rejection oracles');
    assert$.equal(new Set(cases$.map(case$ => case$.name)).size, 31, 'Fixture names must be unique');
    assert$.ok(cases$.every(case$ => typeof case$.fail === 'boolean' && typeof case$.to_ids === 'boolean' && case$.fail === !Object.hasOwn(case$, 'expected')), 'Preserve fail/to_ids/expected fixture contracts');

    const root$ = fs$.realpathSync(path$.resolve(__dirname, '../../../..'));
    const sqlPath$ = path$.resolve(root$, 'src/sql/runtime/2700-mode-api.sql');
    for (let current$ = sqlPath$;; current$ = path$.dirname(current$)) {
        assert$.ok(!fs$.lstatSync(current$).isSymbolicLink(), 'SQL source must stay in the physical checkout');
        assert$.equal(fs$.realpathSync(current$), current$, 'SQL source path must be physical');
        if (current$ === root$) break;
    }
    const source$ = fs$.readFileSync(sqlPath$, 'utf8');
    const bodies$ = [...source$.matchAll(/AS \$api_map\$([\s\S]*?)\$api_map\$;/g)];
    assert$.equal(bodies$.length, 1, 'Expected one API codec body');
    assert$.equal([...source$.matchAll(/\$api_map\$/g)].length, 2, 'Expected unique API codec delimiters');
    const body$ = bodies$[0][1];
    assert$.ok(body$.trim(), 'Missing API codec body');
    assert$.equal(body$.split('RETURN out_data;').length - 1, 1, 'Expected one API codec return');
    const end$ = /END;\s*$/.exec(body$);
    assert$.ok(end$, 'Expected final API codec END');
    const codec$ = body$.replace('RETURN out_data;','mapped := out_data; EXIT map_value;').replace(/END;\s*$/,'END map_value;');
    assert$.ok(codec$.replace('mapped := out_data; EXIT map_value;', 'RETURN out_data;').replace(/END map_value;$/, end$[0]) === body$, 'Only the two original anonymous-block adaptations are permitted');

    function literal$(value$) {return "'" + JSON.stringify(value$).replaceAll("'","''") + "'::jsonb";}

    const sql$ = [
        'DO $test$ DECLARE case_value jsonb; in_contract jsonb; in_data jsonb; in_to_ids boolean; mapped jsonb; rejected boolean;',
        'BEGIN',
        'FOR case_value IN SELECT value FROM jsonb_array_elements(' + literal$(cases$) + ') LOOP',
        'in_contract := CASE WHEN case_value ? \'contract\' THEN case_value->\'contract\' ELSE ' + literal$(contract$) + ' END;',
        'in_data := case_value->\'data\'; in_to_ids := (case_value->>\'to_ids\')::boolean; rejected:=false; mapped:=NULL;',
        'BEGIN <<map_value>>', codec$, 'EXCEPTION WHEN invalid_parameter_value THEN rejected:=true; END;',
        'IF rejected IS DISTINCT FROM (case_value->>\'fail\')::boolean OR (NOT rejected AND mapped IS DISTINCT FROM case_value->\'expected\') THEN RAISE EXCEPTION \'API collection case failed: %\',case_value->>\'name\'; END IF;',
        'END LOOP; END; $test$;',
    ].join('\n');
    assert$.equal(sql$.split(codec$).length - 1, 1, 'Expected the source codec exactly once');
    assert$.ok(sql$.includes('jsonb_array_elements(' + literal$(cases$) + ')'), 'Expected all original fixtures in the SQL block');
    assert$.deepEqual([...sql$.matchAll(/EXCEPTION WHEN ([a-z_]+) THEN/g)].map(match$ => match$[1]), ['invalid_parameter_value'], 'Do not turn other SQL errors into expected rejection');
    assert$.ok(sql$.includes('IF rejected IS DISTINCT FROM (case_value->>\'fail\')::boolean OR (NOT rejected AND mapped IS DISTINCT FROM case_value->\'expected\')'), 'Preserve expected rejection and JSONB comparison');
    process.stdout.write('Prepared fixtures: ' + cases$.length + ' (5 expected successes; 26 expected rejections).\nSource preparation: PASS\nSQL execution: NOT_RUN\nPublished checks: NOT_RUN\n');
})().catch(error$ => {process.stderr.write(error$.stack + '\n');process.exitCode=1;});
