import {
    attr_dynamic_view, attr_ref, attr_scalar, attr_standard, md_accumulation_register,
    md_catalog, md_document, md_form, md_info_register, md_metadata, md_number, md_site,
    md_turnover_register, md_persistent, md_ref_union, md_scalar_ref_union, sys_bool, sys_data_time, sys_info_register_field_kind,
    sys_info_register_periodicity, sys_integer, sys_number_mode, sys_register_boundary,
    sys_register_document_position, sys_string100, sys_timestamp, type Md_root,
} from 'src/platform/metadata/metadata';
import type {MdJsonInstance, MdModelClassSpec, SpecFields, SpecStaticValues, SpecValues} from 'src/platform/types/types';
import type {Ref} from 'src/platform/runtime/impl-ref';
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {isValidRecorderType$, normalizeRegisterBoundarySqlValues$, registerBoundarySqlValues$} from 'src/platform/metadata/recorder-register';
import {relatedLists$} from 'src/platform/metadata/configuration-commands';
import {projectConfiguratorUnionTypes} from 'src/platform/configurator/metadata-projection';
import {validateConfigurationSave$} from 'src/platform/configurator/save-validation';
import {valuesIncludingInherited} from 'src/platform/core/helpers';
import {customQueryParameterWire$, md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language} from 'src/platform/query/dynamic-view';
import {q_parameter_use} from 'src/platform/query/query-metadata';
import {qFieldPathIds$} from 'src/platform/query/dynamic-view-settings-context';
import {predefinedGuid$} from 'src/platform/core/guid';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {
    compileRegisterBaseFunctions$, compileRegisterQuery$,
    type RegisterQueryParameter$, type RegisterQueryType$,
} from 'src/platform/configurator/register-query-compiler';

/** Standalone source-only compiler fixture; no configuration registry or services. */
export function runRegisterCompilerFixture$(schema$: string, variant$ = 'positive') {
    const checks$: string[] = [];
    function assert$(condition$: unknown, label$: string): asserts condition$ {
        if (!condition$) throw new Error(label$);
        checks$.push(label$);
    }
    function same$(actual$: unknown, expected$: unknown, label$: string) {
        assert$(JSON.stringify(actual$) === JSON.stringify(expected$), label$);
    }
    const columns$ = 'SELECT r.item$ AS item, r.period$ AS period, r.quantity$ AS quantity FROM ';
    const literalCondition$ = `item = &item AND 'fixture_rq_alpha' <> 'fixture_rq_beta' AND '"fixture_rq_alpha"."rq_stock"' <> '"fixture_rq_beta"."rq_stock"' AND 'a''b' = 'a''b'`;
    const balanceQuery$ = columns$ + 'AccumulationRegister.rq_stock.Balance(&at, ' + literalCondition$ +
        ') AS r JOIN Catalog.rq_item AS c ON r.item$ = c.ref$ WHERE c.ref$ = &item';
    const turnoverQuery$ = columns$ + 'AccumulationRegister.rq_sales.Turnovers(&begin, &end, month, item = &item) AS r';
    const firstQuery$ = columns$ + 'InformationRegister.rq_prices.SliceFirst(&at, item = &item) AS r';
    const lastQuery$ = columns$ + 'InformationRegister.rq_prices.SliceLast(&at, item = &item) AS r';
    function view$(ref$: number, query$: string, parameters$: {name$: string, value_type$: Md_root}[]): MdJsonInstance<md_dynamic_view> {
        return {ref$: predefinedGuid$(ref$, md_dynamic_view.code$), custom_query$: true, main_table$: null,
            query_language$: q_dynamic_query_language.onec$.ref$, query_text$: query$,
            key_type$: q_dynamic_list_key_type.row_key$.ref$, key_fields$: [{path$: [1]}, {path$: [2]}],
            data_parameters$: parameters$.map(parameter$ => ({...parameter$, use$: q_parameter_use.always$.ref$})),
        };
    }
    class configuration extends md_metadata {
        static spec_$: MdModelClassSpec<typeof configuration> = {
            staticFieldValues$: () => ({code$: 0, schema_name$: schema$, description$: 'Register compiler fixture'} as const satisfies SpecStaticValues<typeof configuration>),
            children$: () => [rq_site, rq_item, rq_document, rq_quantity, rq_stock, rq_sales, rq_prices, rq_form, rq_nonperiodic,
                ...(variant$ === 'polymorphic' ? [rq_receipt, rq_transfer, rq_recorders] : [])],
        };
    }
    class rq_site extends md_site {
        declare static readonly admin$: rq_site;
        declare static readonly lab$: rq_site;
        static spec_$: MdModelClassSpec<typeof rq_site> = {
            staticFieldValues$: () => ({code$: 109, description$: 'Fixture sites'} as const satisfies SpecStaticValues<typeof rq_site>),
            values$: () => ({admin$: {ref$: 1, description$: 'Admin'}, lab$: {ref$: 2, description$: 'Lab'}} as const satisfies SpecValues<typeof rq_site>),
        };
    }
    class rq_item extends md_catalog {
        declare description$: string;
        static spec_$: MdModelClassSpec<typeof rq_item> = {
            staticFieldValues$: () => ({code$: 101, description$: 'Fixture item'} as const satisfies SpecStaticValues<typeof rq_item>),
            instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<typeof rq_item>),
        };
    }
    class rq_document extends md_document {
        declare code$: number;
        declare date$: Date;
        static spec_$: MdModelClassSpec<typeof rq_document> = {
            staticFieldValues$: () => ({code$: 102, description$: 'Fixture recorder'} as const satisfies SpecStaticValues<typeof rq_document>),
            instanceFields$: () => ({code$: {role: attr_standard, type: sys_integer}, date$: {role: attr_standard, type: sys_data_time}} as const satisfies SpecFields<typeof rq_document>),
        };
    }
    class rq_receipt extends md_document {
        declare code$: number; declare date$: Date;
        static spec_$ = {staticFieldValues$: () => ({code$: 110, description$: 'Fixture receipt'}),
            instanceFields$: rq_document.spec_$.instanceFields$};
    }
    class rq_transfer extends md_document {
        declare code$: number; declare date$: Date;
        static spec_$ = {staticFieldValues$: () => ({code$: 111, description$: 'Outside recorder union'}),
            instanceFields$: rq_document.spec_$.instanceFields$};
    }
    class rq_recorders extends md_ref_union {
        declare static readonly types$: typeof rq_document | typeof rq_receipt;
        static spec_$ = {staticFieldValues$: () => ({code$: 112, description$: 'Fixture documents'}),
            types$: () => [rq_document, rq_receipt] as const};
    }
    const recorderType$ = variant$ === 'polymorphic' ? rq_recorders : rq_document;
    class rq_quantity extends md_number {
        static spec_$: MdModelClassSpec<typeof rq_quantity> = {
            staticFieldValues$: () => ({code$: 103, description$: 'Signed fixture quantity', digit_count$: 12, precision$: 3,
                mode$: sys_number_mode.unrestricted$, min_value$: null, max_value$: null} as const satisfies SpecStaticValues<typeof rq_quantity>),
        };
    }
    class rq_stock extends md_accumulation_register {
        declare active$: boolean; declare rn$: number; declare period$: Date;
        declare recorder$: Ref<rq_document>; declare is_debit$: boolean;
        declare item$: Ref<rq_item>; declare quantity$: number;
        static spec_$: MdModelClassSpec<typeof rq_stock> = {
            staticFieldValues$: () => ({code$: 104, description$: 'Fixture stock'} as const satisfies SpecStaticValues<typeof rq_stock>),
            instanceFields$: () => ({
                active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer},
                period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: recorderType$},
                is_debit$: {role: attr_standard, type: sys_bool},
                item$: {role: attr_ref, type: rq_item, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
                quantity$: {role: attr_scalar, type: rq_quantity, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
            } as const satisfies SpecFields<typeof rq_stock>),
        };
    }
    class rq_sales extends md_turnover_register {
        declare active$: boolean; declare rn$: number; declare period$: Date;
        declare recorder$: Ref<rq_document>; declare item$: Ref<rq_item>; declare quantity$: number;
        static spec_$: MdModelClassSpec<typeof rq_sales> = {
            staticFieldValues$: () => ({code$: 105, description$: 'Fixture sales'} as const satisfies SpecStaticValues<typeof rq_sales>),
            instanceFields$: () => ({
                active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer},
                period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: recorderType$},
                item$: {role: attr_ref, type: rq_item, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
                quantity$: {role: attr_scalar, type: rq_quantity, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
            } as const satisfies SpecFields<typeof rq_sales>),
        };
    }
    class rq_prices extends md_info_register {
        declare active$: boolean; declare rn$: number; declare period$: Date;
        declare recorder$: Ref<rq_document>; declare item$: Ref<rq_item>; declare quantity$: number;
        static spec_$: MdModelClassSpec<typeof rq_prices> = {
            staticFieldValues$: () => ({code$: 106, description$: 'Fixture prices', periodicity$: sys_info_register_periodicity.recorder_position$} as const satisfies SpecStaticValues<typeof rq_prices>),
            instanceFields$: () => ({
                active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer},
                period$: {role: attr_standard, type: sys_timestamp}, recorder$: {role: attr_standard, type: recorderType$},
                item$: {role: attr_ref, type: rq_item, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
                quantity$: {role: attr_scalar, type: rq_quantity, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
            } as const satisfies SpecFields<typeof rq_prices>),
        };
    }
    class rq_nonperiodic extends md_info_register {
        declare active$: boolean; declare rn$: number; declare recorder$: Ref<rq_document>; declare item$: Ref<rq_item>; declare order$: Ref<rq_document>;
        static spec_$: MdModelClassSpec<typeof rq_nonperiodic> = {
            staticFieldValues$: () => ({code$: 108, description$: 'Nonperiodic fixture control', periodicity$: sys_info_register_periodicity.nonperiodic$} as const satisfies SpecStaticValues<typeof rq_nonperiodic>),
            instanceFields$: () => ({active$: {role: attr_standard, type: sys_bool}, rn$: {role: attr_standard, type: sys_integer},
                recorder$: {role: attr_standard, type: recorderType$},
                item$: {role: attr_ref, type: rq_item, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
                order$: {role: attr_ref, type: rq_document, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$},
            } as const satisfies SpecFields<typeof rq_nonperiodic>),
        };
    }
    class rq_form extends md_form {
        declare balance$: md_dynamic_view; declare turnovers$: md_dynamic_view;
        declare first$: md_dynamic_view; declare last$: md_dynamic_view;
        static spec_$: MdModelClassSpec<typeof rq_form> = {
            staticFieldValues$: () => ({code$: 107, description$: 'Register query fixture form'} as const satisfies SpecStaticValues<typeof rq_form>),
            instanceFields$: () => ({
                balance$: {role: attr_dynamic_view, code$: 1, type: () => view$(9001,
                    variant$ === 'invalid-query' ? columns$ + 'AccumulationRegister.rq_stock.Balance(&missing) AS r' : balanceQuery$,
                    [{name$: 'at', value_type$: variant$ === 'invalid-parameter' ? rq_stock : sys_register_boundary}, {name$: 'item', value_type$: rq_item}])},
                turnovers$: {role: attr_dynamic_view, code$: 2, type: () => view$(9002, turnoverQuery$,
                    [{name$: 'begin', value_type$: sys_timestamp}, {name$: 'end', value_type$: sys_register_boundary}, {name$: 'item', value_type$: rq_item}])},
                first$: {role: attr_dynamic_view, code$: 3, type: () => view$(9003, firstQuery$,
                    [{name$: 'at', value_type$: sys_register_document_position}, {name$: 'item', value_type$: rq_item}])},
                last$: {role: attr_dynamic_view, code$: 4, type: () => view$(9004, lastQuery$,
                    [{name$: 'at', value_type$: sys_register_boundary}, {name$: 'item', value_type$: rq_item}])},
            } as const satisfies SpecFields<typeof rq_form>),
        };
    }
    initMetadata(configuration, true);
    const listView$ = md_dynamic_view.adjust_value$({data_parameters$: [{name$: 'quantities', value_type$: rq_quantity, value_list_allowed$: true}]});
    const precise$ = 0.123456789;
    listView$.set_parameter$('quantities', [precise$, 999999999999999]);
    const values$ = [...listView$.parameters$.items$][0].value_list$;
    assert$(JSON.stringify([...values$].map(row$ => customQueryParameterWire$(rq_quantity, row$.value$))) ===
        JSON.stringify([[2, precise$], [2, 999999999999999]]), 'List wire preserves published number precision before PG admission');
    listView$.set_parameter$('quantities', []);
    assert$([...values$].length === 0, 'An empty parameter list replaces the previous values');
    const sources$: Parameters<typeof buildPostgresConfigurationPayload$>[2] = [];
    const payload$ = buildPostgresConfigurationPayload$(configuration, configuration.schema_name$, sources$).payload$;
    const classes$ = [configuration, rq_site, rq_item, rq_document, rq_quantity, rq_stock, rq_sales, rq_prices, rq_form, rq_nonperiodic];
    same$(classes$.map(type$ => [type$.name$, type$.code$]), [
        ['configuration', 0], ['rq_site', 109], ['rq_item', 101], ['rq_document', 102], ['rq_quantity', 103],
        ['rq_stock', 104], ['rq_sales', 105], ['rq_prices', 106], ['rq_form', 107], ['rq_nonperiodic', 108],
    ], 'Actual materialized class names and codes');
    assert$(classes$.slice(1).every(type$ => type$.parent_$ === configuration), 'Actual root/class-token parents');
    const orders$ = payload$.types.find(type$ => type$.new_name === 'rq_nonperiodic');
    same$(orders$?.attributes.find(field$ => field$.new_name === 'order$')?.id, 2,
        'A register order dimension keeps its positive code, independent of chart ordering');
    const byId$ = new Map(payload$.types.map(type$ => [type$.id, type$]));
    const types$: RegisterQueryType$[] = payload$.types.filter(type$ => type$.t_typ === 't').map(type$ => ({
        id: type$.id, name: type$.new_name, kind: type$.typ, periodicity: type$.register_periodicity,
        attributes: type$.attributes.map(field$ => ({name: field$.new_name, kind: field$.typ, typeId: field$.new_type,
            typeName: byId$.get(field$.new_type)?.new_name ?? ''})),
    }));
    const base$ = compileRegisterBaseFunctions$(schema$, types$);
    same$(base$, payload$.register_functions, 'Direct base API equals actual owning payload');
    same$(base$.map(fn$ => fn$.name).sort(), ['balance', 'balance_and_turnovers', 'slice_first', 'slice_last', 'turnovers', 'turnovers'], 'Legacy and stock base operations; nonperiodic skipped');
    const cases$: {id: string, source: string, parameters: RegisterQueryParameter$[], query: string,
        functions: ReturnType<typeof compileRegisterQuery$>['functions'], boundarySources: [string, string[]][]}[] = [];
    function parameter$(parameterName$: string, type$: Md_root): RegisterQueryParameter$ {
        const typeName$ = type$.prototype instanceof md_catalog ? type$.name$ + '$_ref' : type$.name$;
        const physical$ = payload$.types.find(candidate$ => candidate$.new_name === typeName$);
        assert$(physical$, 'Actual published parameter type ' + typeName$);
        return {name: parameterName$, typeId: physical$.id, typeName: physical$.new_name, required: true};
    }
    function add$(id$: string, source$: string, parameters$: RegisterQueryParameter$[] = []) {
        const result$ = compileRegisterQuery$(source$, schema$, parameters$, types$);
        const value$ = {id: id$, source: source$, parameters: parameters$, query: result$.query,
            functions: result$.functions, boundarySources: [...result$.boundarySources.entries()]};
        cases$.push(value$); return value$;
    }
    for (const [id$, source$, parameters$] of [
        ['owner-balance', balanceQuery$, [parameter$('at', sys_register_boundary), parameter$('item', rq_item)]],
        ['owner-turnovers', turnoverQuery$, [parameter$('begin', sys_timestamp), parameter$('end', sys_register_boundary), parameter$('item', rq_item)]],
        ['owner-first', firstQuery$, [parameter$('at', sys_register_document_position), parameter$('item', rq_item)]],
        ['owner-last', lastQuery$, [parameter$('at', sys_register_boundary), parameter$('item', rq_item)]],
    ] as const) {
        const result$ = add$(id$, source$, [...parameters$]);
        const viewName$ = 'rq_form$' + (id$ === 'owner-balance' ? 'balance$' : id$ === 'owner-turnovers' ? 'turnovers$' : id$ === 'owner-first' ? 'first$' : 'last$');
        const view$ = payload$.dynamic_views.find(view$ => view$.view_name === viewName$);
        const active$ = payload$.active_dynamic_views.find(view$ => view$.view_name === viewName$);
        assert$(view$ && active$, 'Actual owning View ' + id$);
        same$(view$.query_text, result$.query, 'Owning query equals direct API ' + id$);
        same$(view$.register_functions, result$.functions, 'Owning functions equal direct API ' + id$);
        same$(active$.key_ordinals, [1, 2], 'Actual ordered item/period result keys ' + id$);
        for (const [name$, ids$] of result$.boundarySources) {
            const parameter$ = active$.parameter_schema.find(parameter$ => parameter$.name === name$);
            assert$(parameter$, 'Actual owning boundary parameter ' + name$);
            assert$('register_sources' in parameter$, 'Actual owning boundary source metadata present');
            same$(parameter$.register_sources, ids$, 'Owning boundary source binding ' + id$ + ':' + name$);
        }
    }
    const item$ = parameter$('item', rq_item);
    for (const type$ of [sys_timestamp, sys_register_document_position, sys_register_boundary]) {
        const at$ = parameter$('at', type$), begin$ = parameter$('begin', type$), end$ = parameter$('end', type$);
        for (const [register$, operation$] of [['rq_stock', 'Balance'], ['rq_prices', 'SliceFirst'], ['rq_prices', 'SliceLast']]) {
            add$(operation$.toLowerCase() + '-' + type$.name$, columns$ + register$ + '.' + operation$ + '(&at, item = &item) AS r', [at$, item$]);
        }
        for (const periodicity$ of ['none', 'period', 'day', 'month']) {
            add$('turnovers-' + type$.name$ + '-' + periodicity$, columns$ + 'rq_sales.Turnovers(&begin, &end, ' + periodicity$ + ', item = &item) AS r', [begin$, end$, item$]);
        }
    }
    for (const [register$, operation$] of [['rq_stock', 'Balance'], ['rq_sales', 'Turnovers'], ['rq_prices', 'SliceFirst'], ['rq_prices', 'SliceLast']]) {
        add$(operation$.toLowerCase() + '-omitted', columns$ + register$ + '.' + operation$ + '() AS r');
    }
    add$('turnovers-open-begin', columns$ + 'rq_sales.Turnovers(, &end, day, item = &item) AS r', [parameter$('end', sys_timestamp), item$]);
    add$('turnovers-open-end', columns$ + 'rq_sales.Turnovers(&begin, , month, item = &item) AS r', [parameter$('begin', sys_register_boundary), item$]);
    add$('different-condition', columns$ + 'rq_stock.Balance(&at, item <> &item) AS r', [parameter$('at', sys_register_boundary), item$]);
    const repeated$ = compileRegisterQuery$(balanceQuery$, schema$, cases$[0].parameters, types$);
    same$(repeated$.functions, cases$[0].functions, 'Same input yields deterministic shape/functions');
    same$(repeated$.query, cases$[0].query, 'Same input yields deterministic query');
    const refusals$: {id: string, message: string}[] = [];
    function refuse$(id$: string, call$: () => unknown, expected$: RegExp) {
        let message$: string | undefined;
        try {call$();} catch (error$) {message$ = error$ instanceof Error ? error$.message : String(error$);}
        assert$(message$ !== undefined && expected$.test(message$), 'Expected refusal ' + id$ + ': ' + message$);
        refusals$.push({id: id$, message: message$});
    }
    const negative$ = (query$: string, parameters$: RegisterQueryParameter$[] = []) => () => compileRegisterQuery$(query$, schema$, parameters$, types$);
    refuse$('not-select', negative$('DELETE FROM rq_stock'), /must start with SELECT/);
    refuse$('multiple-statements', negative$(columns$ + 'rq_stock.Balance(); SELECT 1'), /Unsupported query character ; at/);
    refuse$('unknown-register', negative$(columns$ + 'missing.Balance()'), /Unknown register/);
    refuse$('wrong-kind', negative$(columns$ + 'rq_sales.Balance()'), /does not support/);
    refuse$('wrong-family', negative$(columns$ + 'InformationRegister.rq_stock.Balance()'), /family does not support/);
    refuse$('unknown-parameter', negative$(columns$ + 'rq_stock.Balance(&missing)'), /Invalid boundary parameter/);
    refuse$('wrong-boundary-type', negative$(columns$ + 'rq_stock.Balance(&item)', [item$]), /Invalid boundary parameter/);
    refuse$('expression-boundary', negative$(columns$ + "rq_stock.Balance('2026-01-01')"), /must be a named parameter/);
    refuse$('unsupported-periodicity', negative$(columns$ + 'rq_sales.Turnovers(,,fortnight)'), /Unsupported periodicity/);
    refuse$('parameter-periodicity', negative$(columns$ + 'rq_sales.Turnovers(,,&item)', [item$]), /Periodicity must be a literal/);
    refuse$('too-many-arguments', negative$(columns$ + 'rq_stock.Balance(,,,)' ), /Too many arguments/);
    refuse$('unclosed-call', negative$(columns$ + 'rq_stock.Balance('), /Unclosed register call/);
    refuse$('resource-condition', negative$(columns$ + 'rq_stock.Balance(, quantity = 1)'), /Condition field quantity is unavailable/);
    refuse$('missing-field', negative$(columns$ + 'rq_stock.Balance(, missing = 1)'), /Condition field missing is unavailable/);
    const stock$ = types$.find(type$ => type$.name === 'rq_stock');
    assert$(stock$, 'Actual stock descriptor');
    const withoutResult$ = types$.filter(type$ => type$.id !== '5' + stock$.id.slice(1));
    refuse$('unpublished-result-query', () => compileRegisterQuery$(columns$ + 'rq_stock.Balance()', schema$, [], withoutResult$), /Result type .* is unpublished/);
    refuse$('unpublished-result-base', () => compileRegisterBaseFunctions$(schema$, withoutResult$), /result type .* is unpublished/);
    const withoutRecorder$ = types$.map(type$ => type$ === stock$ ? {...type$, attributes: type$.attributes.filter(field$ => field$.name !== 'recorder$')} : type$);
    refuse$('missing-recorder-query', () => compileRegisterQuery$(columns$ + 'rq_stock.Balance()', schema$, [], withoutRecorder$), /has no typed recorder/);
    refuse$('missing-recorder-base', () => compileRegisterBaseFunctions$(schema$, withoutRecorder$), /has no typed recorder/);
    const sourceSummaries$ = sources$.map(source$ => ({form: source$.form$.name$, field: source$.field$.name$, ref: source$.ref$,
        view_name: source$.view_name$, keys: [...source$.target$.key_fields$].map(field$ => qFieldPathIds$(field$)),
        parameters: [...source$.target$.data_parameters$].map(parameter$ => ({name: parameter$.name$, type: parameter$.value_type$?.name$, required: parameter$.use$.ref_guid_$ === q_parameter_use.always$.ref$.ref_guid_$})),
    }));
    if (variant$ === 'polymorphic') {
        const at$ = new Date('2040-01-02T12:00:00.123Z');
        const documents$ = [rq_document, rq_receipt];
        const registers$ = [rq_stock, rq_sales, rq_prices];
        for (const doc$ of documents$) {
            const ref$ = doc$.getRef$(predefinedGuid$(1, doc$.code$));
            const boundary$ = sys_register_boundary.adjust_value$({period$: at$, recorder$: ref$.ref_guid_$, inclusive$: false}, configuration);
            const position$ = sys_register_document_position.adjust_value$({period$: at$, recorder$: ref$.ref_guid_$}, configuration);
            for (const reg$ of registers$) {
                same$(registerBoundarySqlValues$(boundary$, reg$), {period$: at$.toISOString(), recorder$: ref$.ref_guid_$, inclusive$: false}, 'Member boundary ' + reg$.name$);
                assert$(normalizeRegisterBoundarySqlValues$(position$, reg$, 'slice').recorder$ === ref$.ref_guid_$, 'Member position ' + reg$.name$);
                assert$(relatedLists$(configuration, doc$).some(list$ => list$.type$ === reg$), 'Go to ' + reg$.name$);
            }
        }
        assert$(!relatedLists$(configuration, rq_transfer).some(list$ => registers$.some(reg$ => reg$ === list$.type$)), 'No Go to for foreign document');
        for (const ref$ of [rq_transfer.getRef$(predefinedGuid$(1,rq_transfer.code$)), rq_receipt.getRef$()]) {
            const boundary$ = sys_register_boundary.adjust_value$({period$: at$, recorder$: ref$.ref_guid_$, inclusive$: true}, configuration);
            refuse$('nonmember-or-empty-boundary', () => registerBoundarySqlValues$(boundary$, rq_stock), /document type|empty/);
        }
        const snapshot$ = {class$: rq_stock, fields$: valuesIncludingInherited(rq_stock.fields_$), values$: []};
        for (const members$ of [[], [rq_document, rq_item], [md_persistent]]) {
            projectConfiguratorUnionTypes(rq_recorders, members$);
            assert$(!isValidRecorderType$(rq_recorders), 'Refuse invalid recorder union');
            refuse$('invalid-union-save', () => validateConfigurationSave$([snapshot$]), /document-only/);
        }
        projectConfiguratorUnionTypes(rq_recorders, documents$);
        validateConfigurationSave$([snapshot$]);
        const labSite$ = rq_site.getRef$(rq_site.lab$.ref_guid_$);
        rq_stock.sites$.addLast({value$: labSite$});
        rq_document.sites$.addLast({value$: labSite$});
        refuse$('missing-recorder-union-at-site', () => validateConfigurationSave$([snapshot$]), /site .* is missing rq_recorders/);
        rq_recorders.sites$.addLast({value$: labSite$});
        refuse$('missing-recorder-document-at-site', () => validateConfigurationSave$([snapshot$]), /site .* is missing rq_receipt/);
        refuse$('missing-recorder-document-pg', () => buildPostgresConfigurationPayload$(configuration, schema$, sources$), /site .* is missing rq_receipt/);
        rq_receipt.sites$.addLast({value$: labSite$});
        validateConfigurationSave$([snapshot$]);
        assert$([md_document, md_ref_union, md_scalar_ref_union, sys_integer].every(type$ => !isValidRecorderType$(type$)), 'Refuse base and scalar types');
        const joined$ = add$('polymorphic-join', 'SELECT b.quantity$, t.quantity$, f.quantity$, l.quantity$ FROM rq_stock.Balance(&end) AS b ' +
            'JOIN rq_sales.Turnovers(&begin, &end, none) AS t ON t.item$ = b.item$ ' +
            'JOIN rq_prices.SliceFirst(&begin) AS f ON f.item$ = b.item$ JOIN rq_prices.SliceLast(&end) AS l ON l.item$ = b.item$',
            [parameter$('begin',sys_register_boundary), parameter$('end',sys_register_boundary)]);
        assert$(joined$.functions.length === 4 && joined$.functions.every(fn$ => fn$.sql.includes('NULL::"rq_recorders"')), 'Four joined virtual tables validate the recorder domain');
    }
    return {schema: schema$, metadata: classes$.map(type$ => ({name: type$.name$, code: type$.code$, parent: type$.parent_$?.name$})),
        types: types$, payload: payload$, sources: sourceSummaries$, base: base$, cases: cases$, refusals: refusals$, checks: checks$};
}
