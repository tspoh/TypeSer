import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {completeSourceIdentities$} from '../../../../platform/configurator/source-authoring.ts';
import {lab} from './probe.mjs';

// Keep the real publication / dispatcher / object-number index. Add test-only
// classes to a copy in memory and let the authoring tool assign identities.
const series=`
export type Probe_series = typeof probe_series;
export class probe_series extends md_document_numerator {
    declare static readonly monthly$: probe_series;
    static spec_$: MdModelClassSpec<Probe_series> = {
        staticFieldValues$: () => ({code$: 0, description$: "Shared integer series"} as const satisfies SpecStaticValues<Probe_series>),
        values$: () => ({monthly$: {code$: 0, description$: "Month", code_type$: sys_integer, codes_periodicity$: sys_codes_periodicity.month$}} as const satisfies SpecValues<Probe_series>),
    } as const satisfies MdModelClassSpec<Probe_series>;
}
`;
function object(kind,doc=false) {
    const t='Probe_'+kind;
    const n='probe_'+kind;
    const key=doc?'date':kind;
    const scalar=doc?'sys_integer':'sys_string100';
    const type=doc?'sys_data_time':key==='parent'?n:'test_partner';
    const policy=doc?'codes_periodicity$: probe_series.monthly$':`codes_series$: sys_codes_series.within_${key}$`;
    return `
export type ${t} = typeof ${n};
export class ${n} extends ${doc?'md_document':'md_catalog'} {
    declare code$: ${doc?'number':'string'};
    ${doc?'':'declare description$: string;'}
    ${key==='parent'?'declare is_group$: boolean;':''}
    declare ${key}$: ${doc?'Date':'Ref<'+type+'>'};
    static spec_$: MdModelClassSpec<${t}> = {
        staticFieldValues$: () => ({code$: 0, description$: "${t}", sites$: [app_site.app$], ${policy}, auto_numbering$: true, check_unique$: true} as const satisfies SpecStaticValues<${t}>),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: ${scalar}},
            ${doc?'':'description$: {role: attr_standard, type: sys_string100},'}
            ${key==='parent'?'is_group$: {role: attr_standard, type: sys_bool},':''}
            ${key}$: {role: attr_standard, type: ${type}},
        } as const satisfies SpecFields<${t}>),
    } as const satisfies MdModelClassSpec<${t}>;
}
`;
}

export const expanded=['probe_owner','probe_parent','probe_left','probe_right'];
export function numberingModel(source,variants) {
    const root=lab.modelDirectory;
    const path=root+'/md.tsx';
    source=source.replace('md_document, md_settings','md_document, md_document_numerator, sys_codes_periodicity, sys_codes_series, md_settings')
        .replace('[app_site, app_user, amount,',`[app_site, app_user, probe_series, ${expanded.join(', ')}, amount,`)
        .replace('export type Amount =',series+object('left',true)+object('right',true)+object('owner')+object('parent')+'\nexport type Amount =')
        .replaceAll('event_source$: [test_partner, test_document,',`event_source$: [${expanded.join(', ')}, test_partner, test_document,`)
        .replace('description$: "Test partner", sites$: [app_site.app$], auto_numbering$: false',
            'description$: "Test partner", sites$: [app_site.app$], auto_numbering$: true');
    const file=root+'/triggers/fixture-on_configuration_pre_policies.sql';
    const raw=readFileSync(file,'utf8').replaceAll('\r\n','\n');
    const marker='    IF opt IS NOT NULL AND';
    assert(raw.includes(marker));
    variants.set(file,raw.replace(marker,`    IF event_name='before_write' THEN
        cmd:=nullif(current_setting('probe.number_options',true),'')::jsonb;
        IF cmd IS NOT NULL THEN
            IF cmd ? 'prefix' THEN
                object_row:=jsonb_populate_record(object_row,jsonb_build_object('code$',
                    a_next_object_code(target,to_jsonb(object_row),cmd->>'prefix',(cmd->>'width')::int)));
            END IF;
            IF cmd ? 'assign' THEN
                object_row:=jsonb_populate_record(object_row,jsonb_build_object('code$',cmd->>'assign'));
            END IF;
            IF cmd ? 'owner' THEN
                object_row:=jsonb_populate_record(object_row,jsonb_build_object('owner$',(cmd->>'owner')::uuid));
            END IF;
            IF cmd ? 'date' THEN
                object_row:=jsonb_populate_record(object_row,jsonb_build_object('date$',(cmd->>'date')::timestamp));
            END IF;
        END IF;
    END IF;
`+marker));
    const draft=new Map([[path,source]]);
    const ready=completeSourceIdentities$(draft);
    assert.notEqual(ready.get(path),source);
    assert.equal(completeSourceIdentities$(ready).get(path),ready.get(path));
    return ready.get(path);
}
