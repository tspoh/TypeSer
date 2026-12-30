import fs from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {devClassSourcePlugin} from '../../tooling/vite-dev-class-source.ts';
import {createFixtureBrowserContext} from '../fixtures/browser-context.mjs';
import {readWorkbook} from '../runtime/spreadsheet/read-workbook.mjs';
import {checkDemoPlatformImports} from './check-demo-platform-imports.mjs';

async function main() {
    const root = realpathSync(process.cwd());
    await fs.access(path.join(root, 'common-resources/typeser-demo-apps.json'));
    assert.equal(process.argv.length, 2, 'This source check accepts no arguments and never writes configuration sources');
    await checkDemoPlatformImports(root);
    const checksRoot = path.join(root, '.local/demo-model-checks');
    await fs.mkdir(checksRoot, {recursive: true});
    const directory = await fs.mkdtemp(path.join(checksRoot, 'run-'));
    const entry = path.join(directory, 'os03-demo-model-entry.tsx');
    await fs.writeFile(entry, `
import {initMetadata} from 'src/platform/metadata/metadata-init';
import {documentPrices$, showLineValuation$} from 'solutions.demo/demo_typeser/shared-ui/stock-document-ui';
import {formItemLayout$, resolveFormItemLayout$, tabBodyStyle$} from 'src/platform/ui/group/group-usual/group-layout';
import {sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_group_page, sys_ui_f_group_usual} from 'src/platform/ui/model/ui-items';
import {checkUuidScalar$} from 'src/test/fixtures/check-uuid-scalar';
import {md_trigger, md_independent_info_register, attr_standard, metadataFieldId$, sys_string100, sys_info_register_field_kind} from 'src/platform/metadata/metadata';
import {qFieldPathIds$} from 'src/platform/query/dynamic-view-settings-context';
import {checkListFieldRestrictions$} from 'src/test/demo/check-list-field-restrictions';
import {checkListOptions$} from 'src/test/demo/check-list-options';
import {ui_enum_form_item_title_location} from 'src/platform/ui/model/ui-enums';
import {demo_sku_stock, demo_sku_cost, demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit, demo_doc_valuation_result, demo_minimum_stock, demo_stock_access, demo_warehouse, demo_counterparty, demo_field_value, demo_feat_workstream, demo_feat_ui_step} from 'solutions.demo/demo_typeser/md';
import {demo_stock_access$form_object} from 'solutions.demo/demo_typeser/forms/demo_stock_access$form_object';
import {effectiveChoiceFoldersAndItems$} from 'src/platform/metadata/hierarchy';
import {md_boolean, md_number, sys_bool_null, sys_integer, sys_number_mode, sys_string_mode, ui_enum_folders_and_items} from 'src/platform/metadata/metadata';
import {autoCheckBoxProps$} from 'src/platform/ui/form/auto-object-field-policy';
import {ui_enum_check_box_variant} from 'src/platform/ui/model/ui-enums';
import {demo_shipping_box, demo_box_dimensions, demo_box_line, demo_box_phone, demo_box_signature, demo_box_weight, demo_field_markdown} from 'solutions.demo/demo_typeser/md';
import {sys_ui_default_list, sys_ui_memory_object_properties, sys_ui_collection_view} from 'src/platform/ui/form/system-forms';
import {sys_ui_list_options} from 'src/platform/query/list-options';
import {q_comparison, q_filter, q_settings_item_view_mode} from 'src/platform/query/query-metadata';
import {compareNavigationOrder$} from 'src/platform/runtime/navigation-visibility';
import {LiveCapabilities$, allowsAction$} from 'src/platform/runtime/live-capabilities';
import {dynamicViewAutomaticCommands$} from 'src/platform/query/dynamic-view-ui';
import {persistentEditorParameters$} from 'src/platform/ui/form/standard-object-actions';
import {recordView$} from 'solutions.demo/demo_typeser/shared-ui/record-view';
import {RuntimeForm} from 'src/platform/ui/form/runtime-form';
import {configuration, app_site, app_user, trigger, demo_request_state, demo_request, demo_request_permission} from 'solutions.demo/demo_typeser/md';
import {forms} from 'solutions.demo/demo_typeser/md-forms';
import {demo_home} from 'solutions.demo/demo_typeser/forms/demo_home';
import {demo_inventory_valuation} from 'solutions.demo/demo_typeser/forms/demo_inventory_valuation';
import {demo_inventory_movements} from 'solutions.demo/demo_typeser/forms/demo_inventory_movements';
import {demo_sales_profit} from 'solutions.demo/demo_typeser/forms/demo_sales_profit';
import {demo_expenses_by_category} from 'solutions.demo/demo_typeser/forms/demo_expenses_by_category';
import {demo_customer_balances} from 'solutions.demo/demo_typeser/forms/demo_customer_balances';
import {demo_supplier_balances} from 'solutions.demo/demo_typeser/forms/demo_supplier_balances';
import {demo_profit_loss} from 'solutions.demo/demo_typeser/forms/demo_profit_loss';
import {reportDayEnd$, formatMarginValue$} from 'solutions.demo/demo_typeser/shared-ui/commerce-format';
import {RefDrillLink$, RouteDrillLink$} from 'solutions.demo/demo_typeser/shared-ui/report-helpers';
import {printViewCommand$} from 'solutions.demo/demo_typeser/shared-ui/printing/view-report';
import {standaloneHtml} from 'src/platform/spreadsheet/output';
import {spreadsheetXlsx} from 'src/platform/spreadsheet/xlsx';
import {withResultQuery$} from 'src/platform/auth/requested-user';
import {demo_request$form_object} from 'solutions.demo/demo_typeser/forms/demo_request$form_object';
import {demo_attachment, demo_attachment_owner, demo_attachment_file, demo_sku, demo_sku_kind, demo_sku_property, demo_sku_kind_property} from 'solutions.demo/demo_typeser/md';
import {demo_integration_home} from 'solutions.demo/demo_typeser/forms/demo_integration_home';
import {buildPostgresConfigurationPayload$} from 'src/platform/configurator/save-to-pg';
import {triggerKind$, triggerSqlFileName$, triggerManagedSql$, triggerRegisterContext$} from 'src/platform/configurator/trigger-source';
export async function run$(confMode$: boolean) {
    const checks$: string[] = [];
    function expect$(condition$: unknown, message$: string) {if (!condition$) throw new Error(message$); checks$.push(message$);}
    initMetadata(configuration, confMode$, forms);
    checkUuidScalar$(expect$);
    {
        const style$ = (item$ = {}, axis$ = "vertical") => resolveFormItemLayout$(item$, {axis$}, 1, "label");
        expect$(style$()?.contain === "inline-size" && style$()?.width === "100%" && style$()?.overflowWrap === "anywhere",
            "Standalone explanatory text wraps inside the available column without sizing the window");
        const usual$ = {metadata_$: sys_ui_f_group_usual};
        for (const parent$ of [{class_name$: "related"}, usual$, {...usual$, class_name$: "cards", horizontal_stretch$: true}]) {
            const label$ = {parent$, form$: {Form$: {scale$: 100}}};
            const link$ = formItemLayout$(label$, "label");
            for (const box$ of [link$, style$(label$)])
                expect$(!box$?.contain && !box$?.width && box$?.maxWidth === "100%" && box$?.overflowWrap === "anywhere",
                    "Links and labels contribute their natural width to CSS and content-sized groups");
        }
        expect$(style$({parent$: {...usual$, horizontal_stretch$: true}})?.contain === "inline-size" &&
            style$({parent$: {...usual$, width$: 35}})?.contain === "inline-size",
            "A managed group with available width still wraps its explanatory labels");
        const page$ = {metadata_$: sys_ui_f_group_page, child_items_$: [{width$: 90}]};
        const auto$ = tabBodyStyle$(page$);
        expect$(auto$.flexGrow === 1 && auto$.flexShrink === 1 &&
            tabBodyStyle$({...page$, horizontal_stretch$: false}).flexShrink === 0 &&
            tabBodyStyle$({...page$, width$: 60}).flexShrink === 0,
            "An automatic tab fits its panel even with a wide child, while fixed page widths stay explicit");
        expect$(!style$({width$: 24})?.contain && !style$({horizontal_stretch$: false})?.contain &&
            !style$({attributes$: {data_path$: {}}})?.contain && !style$({}, "horizontal")?.contain && !style$({class_name$: "own"}),
            "Explicit, bound, horizontal and custom labels keep their layout");
    }
    {
        const row$ = {sku$: demo_sku.getRef$(), quantity$: 2, price$: 0, amount$: 0};
        const lines$ = Object.assign([row$], {contains_current_row$: line$ => lines$.includes(line$)});
        const form$ = {lines$, version$: 1, total_amount$: 0, lifetime_signal_$: {aborted: false},
            Form$: {read_only$: false}, capability_read_only_$: () => false};
        const requests$ = [];
        const message$ = {title$: "", visible$: false};
        const update$ = documentPrices$(form$, () => new Promise((resolve$, reject$) => requests$.push({resolve$, reject$})),
            sku$ => sku$.purchase_price$, message$, () => {});
        function select$(sku$) {row$.sku$ = sku$.ref$; update$();}
        select$(demo_sku.oats$);
        select$(demo_sku.carton$);
        select$(demo_sku.oats$);
        requests$[0].resolve$({purchase_price$: 90});
        requests$[1].reject$(new Error("stale"));
        await Promise.resolve();
        expect$(row$.price$ === 0 && !message$.visible$, "Switching A to B to A ignores stale prices and errors");
        requests$[2].resolve$({purchase_price$: 2.35});
        await Promise.resolve();
        expect$(row$.amount$ === 4.7 && form$.total_amount$ === 4.7, "An automatic price updates the line and total together");
        select$(demo_sku.carton$);
        expect$(row$.price$ === 0 && form$.total_amount$ === 0, "Replacing an SKU immediately removes its automatic price");
        row$.price$ = 9;
        update$();
        requests$[3].resolve$({purchase_price$: 12});
        await Promise.resolve();
        select$(demo_sku.oats$);
        expect$(row$.price$ === 9 && form$.total_amount$ === 18 && requests$.length === 4, "Manual price survives a late reply and a new SKU");
        row$.price$ = 0;
        update$();
        select$(demo_sku.carton$);
        lines$.pop();
        update$();
        requests$[4].resolve$({purchase_price$: 7});
        await Promise.resolve();
        expect$(row$.price$ === 0 && form$.total_amount$ === 0, "A deleted line cannot receive a late price");
    }
    {
        class CustomFlag extends md_boolean {}
        class NumericFlag extends md_number {static mode$ = sys_number_mode.checkbox$;}
        expect$(autoCheckBoxProps$(CustomFlag)?.three_state$ === false && autoCheckBoxProps$(sys_bool_null)?.three_state$ === true &&
            autoCheckBoxProps$(NumericFlag)?.three_state$ === true, "The declared type selects a two-state or three-state checkbox");
        expect$(!autoCheckBoxProps$(sys_integer) && !autoCheckBoxProps$(demo_field_value),
            "Ordinary numbers and mixed unions retain their input editors");
        const renderEditor$ = (type$, parameters$) => {
            const editor$ = new RuntimeForm(type$, parameters$);
            const root$ = editor$.jsx_$.props.content$;
            Reflect.construct(root$.type, [root$.props]).render();
            return editor$;
        };
        for (const [list_class$, route_search_$, preview$, overrides$] of [
            [demo_shipping_box, "?preview=new", true], [demo_shipping_box, "", false],
            [demo_shipping_box, "?new=1", false], [demo_warehouse, "?preview=new", false],
            [demo_shipping_box, "?preview=new", false, {choice_mode$: true}],
            [demo_shipping_box, "?preview=new", false, {open_row_$: true, row_url_$: "selected"}],
        ] as const) {
            const list$ = renderEditor$(sys_ui_default_list, {list_class$, route_search_$, ...overrides$});
            expect$((typeof list$.items$.DynamicList$.before_initial_load$ === "function") === preview$,
                "Only a shipping box preview opens a detached draft over the generated list");
            list$.close$();
        }
        const box$ = demo_shipping_box.create_new_$();
        const generated$ = renderEditor$(sys_ui_memory_object_properties, {main$: box$, embedded_object_$: true});
        const fields$ = generated$.items$;
        expect$(!demo_shipping_box.main_object_form$ && !demo_shipping_box.main_list_form$ && !demo_shipping_box.main_choice_form$,
            "The shipping box has no authored list, choice or object form");
        expect$(fields$.Property_fragile$?.metadata_$ === sys_ui_f_field_check_box &&
            fields$.Property_fragile$.check_box_variant$ === ui_enum_check_box_variant.check_box$ &&
            fields$.Property_signature_required$?.metadata_$ === sys_ui_f_field_input &&
            demo_box_signature.false_text$ === "No signature needed" && demo_box_signature.true_text$ === "Collect a signature" &&
            fields$.Property_insured$?.metadata_$ === sys_ui_f_field_check_box &&
            fields$.Property_insured$.check_box_variant$ === ui_enum_check_box_variant.switch$,
            "Three declared Boolean types select a checkbox, signature options and switch in the generated editor");
        const phone$ = new RegExp(demo_box_phone.regexp$);
        expect$(fields$.Property_phone$?.metadata_$ === sys_ui_f_field_input &&
            demo_shipping_box.fields_$.phone$.value_type$ === demo_box_phone && demo_box_phone.mask$ === "(999) 999-9999" &&
            phone$.test("") && phone$.test("2125550101") &&
            !["212555010", "21255501012", "212555010A"].some(value$ => phone$.test(value$)),
            "An optional shipping phone accepts exactly ten digits when supplied");
        expect$(fields$.Property_notes$?.metadata_$ === sys_ui_f_field_input &&
            demo_shipping_box.fields_$.notes$.value_type$ === demo_field_markdown &&
            demo_field_markdown.mode$ === sys_string_mode.markdown$,
            "Shipping notes use the Markdown editor from the declared type");
        expect$(demo_shipping_box.fields_$.weight$.value_type$ === demo_box_weight &&
            demo_shipping_box.fields_$.max_weight$.value_type$ === demo_box_weight &&
            demo_box_weight.precision$ === 3 && demo_box_weight.adjust_value$(0.755) === 0.755,
            "Shipping weights preserve grams");
        expect$(fields$.Property_dimensions$?.metadata_$ === sys_ui_f_field_input &&
            demo_shipping_box.fields_$.dimensions$.value_type$ === demo_box_dimensions &&
            demo_shipping_box.fields_$.contents$.value_type$ === demo_box_line &&
            fields$.Column_contents$_sku$ && fields$.Column_contents$_quantity$,
            "The generated shipping box editor includes embedded dimensions and the contents table");
        const actions$ = generated$.get_form_extension_commands_$();
        expect$(actions$?.accept_object$?.title$ === "OK" && actions$.cancel_object$ && !actions$.save_object$,
            "The landing preview accepts or cancels a draft without a persistent Save command");
        generated$.close$();
        for (const [owner$, flags$] of [[demo_warehouse, ["public$"]], [demo_counterparty, ["is_supplier$", "is_customer$", "public$"]]] as const) {
            const editor$ = renderEditor$(sys_ui_memory_object_properties, {main$: owner$.create_new_$()});
            expect$(flags$.every(key$ => editor$.items$["Property_" + key$]?.metadata_$ === sys_ui_f_field_check_box) &&
                editor$.items$.Property_description$?.metadata_$ === sys_ui_f_field_input,
                owner$.description$ + " uses checkboxes for flags and text input for its name");
            editor$.close$();
        }
        const stream$ = demo_feat_workstream.adjust_value$({});
        const embedded$ = renderEditor$(sys_ui_memory_object_properties, {main$: stream$});
        expect$(embedded$.items$.Column_checks$_done$?.metadata_$ === sys_ui_f_field_check_box,
            "A generated table shows its Boolean column as a checkbox");
        embedded$.close$();
        const standalone$ = renderEditor$(sys_ui_collection_view, {collection$: stream$.checks$, row_type$: demo_feat_ui_step, attribute_form$: "table"});
        expect$(standalone$.items$.Column_done$?.metadata_$ === sys_ui_f_field_check_box,
            "The standalone collection editor uses the same checkbox column");
        standalone$.close$();
        const step$ = renderEditor$(sys_ui_memory_object_properties, {main$: demo_feat_ui_step.adjust_value$({done$: true}),
            field_input_properties$: new Map([["done$", {read_only$: true}]])});
        expect$(step$.items$.Property_done$?.metadata_$ === sys_ui_f_field_check_box && step$.items$.Property_done$.read_only$ &&
            step$.items$.Property_done$.data_path$ === true, "A row editor preserves a locked flag and its value");
        step$.close$();
    }
    const grant$ = new RuntimeForm(demo_stock_access$form_object, {main$: demo_stock_access.create_new_$()});
    const grantRoot$ = grant$.jsx_$.props.content$;
    Reflect.construct(grantRoot$.type, [grantRoot$.props]).render();
    expect$(["Group$", "Catalogs$", "Documents$", "Finance$", "AllWarehouses$"].every(key$ =>
        grant$.items$[key$]?.metadata_$ === sys_ui_f_field_check_box), "Warehouse access flags are checkboxes");
    const warehouses$ = grant$.items$.Warehouses$;
    const folderRef$ = demo_warehouse.operations$.ref$;
    const choice$ = warehouses$.data_path$.addLast({value$: folderRef$});
    const rowField$ = choice$.metadata_$.fields_$.value$;
    expect$(effectiveChoiceFoldersAndItems$(grant$.items$.Warehouse$, rowField$, demo_warehouse) === ui_enum_folders_and_items.folders_and_items$,
        'The Warehouse access row editor offers warehouse folders and individual warehouses');
    expect$(choice$.value$ === folderRef$, 'A chosen warehouse folder fits the access row');
    grant$.close$();
    checkListOptions$(expect$);
    if (!confMode$) {
        expect$(reportDayEnd$(new Date('2025-01-31T13:25Z')).toISOString() === '2025-01-31T23:59:59.999Z', 'Last millisecond of the report day');
        const pending$ = [], previousFetch$ = window.fetch;
        const flush$ = () => new Promise(resolve$ => setTimeout(resolve$, 0));
        window.fetch = (url$, options$) => {
            if (url$ === '/api/runtime/view') return new Promise(resolve$ => pending$.push({
                input: JSON.parse(options$.body),
                finishExport: sums$ => resolve$(Response.json({ok:1,'1':[],'2':[],'14':[0,sums$]})),
                finish: (count$, amount$) => resolve$(Response.json({ok:1,'1':[],'2':[],'3':{'1':0,'2':count$,'3':false,'4':-1},'14':[count$,Array.isArray(amount$) ? amount$ : [amount$]]})),
            }));
            if (url$ !== '/api/runtime/custom_trigger') throw new Error('Unexpected report request: ' + url$);
            return new Promise(resolve$ => pending$.push({input: JSON.parse(options$.body).value,
                finish: data$ => resolve$(Response.json(data$ ? {ok:1,data:data$} : {ok:0,msg:['e:Fixture refusal']}))}));
        };
        const requestReport$ = item$ => {
            item$.initialize_source_$();
            item$.search_load_revision_$ ??= 0;
            return item$.request_window_$({kind$:'refresh'}, item$.search_load_revision_$);
        };
        const render$ = (type$, parameters$) => {
            const form$ = new RuntimeForm(type$, parameters$);
            const root$ = form$.jsx_$.props.content$;
            Reflect.construct(root$.type, [root$.props]).render();
            return form$;
        };
        const open$ = (type$, route_search_$) => render$(type$, {route_search_$});
        try {
            const movement$ = open$(demo_inventory_movements, '?period=2025-01&warehouse=south&sku=oats');
            const url$ = new URL(withResultQuery$('/inventory-movements?tab=1&row=stale&by_user=reader&begin=2020-01-01', movement$.result_route_$.values$),window.location.href);
            expect$(url$.searchParams.get('warehouse') === demo_warehouse.south$.ref_guid_$ && url$.searchParams.get('sku') === demo_sku.oats$.ref_guid_$ &&
                url$.searchParams.get('period') === '2025-01' && !url$.searchParams.has('row') && !url$.searchParams.has('begin') &&
                url$.searchParams.get('tab') === '1' && url$.searchParams.get('by_user') === 'reader', 'Result URL preserves filters, identity and tab without the previous grid cursor');
            movement$.close$();
            const valuation$ = open$(demo_inventory_valuation,'?as_of=2025-01-31');
            const list$ = valuation$.items$.Rows$;
            expect$(list$.search_enabled$ !== false && list$.data_path$.settings$.firstRow?.filter$?.view_mode$?.ref_guid_$ !== q_settings_item_view_mode.inaccessible$.ref_guid_$,
                'Inventory report allows search and additional filters');
            const firstLoad$ = requestReport$(list$);
            const original$ = pending$.shift();
            const filterId$ = sys_ui_list_options.defaultFilterId$;
            const savedFilter$ = q_filter.adjust_value$({user_setting_id$:filterId$,items$:[
                {filter_item$:{use$:true,comparison_type$:q_comparison.equal$,left_value$:{path$:[3]},right_value$:{value$:101}}}
            ]});
            list$.apply_browser_query_settings_$({filter$:{user_setting_id$:filterId$,payload$:savedFilter$.toJSON('0')}});
            const filteredLoad$ = requestReport$(list$);
            const filtered$ = pending$.shift();
            expect$(filtered$?.input['14'][0] === false && filtered$.input['6'] && !pending$.length &&
                filtered$.input['3']['5'][0]['1']['9']['1'][1] === 101 &&
                JSON.stringify(filtered$.input['8']) === JSON.stringify(original$.input['8']),
                'Report uses restored list filter and the same date parameters in the same window request as totals');
            filtered$.finish(2,950);
            await filteredLoad$;
            original$.finish(3,1550);
            await firstLoad$;
            expect$(valuation$.items$.Totals$.title$.includes('950.00'), 'Late full result cannot replace filtered totals');
            expect$(valuation$.items$.Totals$.title$.includes('Code = 101'), 'The active Code filter is visible beside the total');
            valuation$.close$();
            for (const type$ of [demo_sales_profit,demo_expenses_by_category,demo_customer_balances,demo_supplier_balances]) {
                const report$ = open$(type$, '?period=2025-01');
                const {Summary$,Details$,Totals$,DetailTotals$} = report$.items$;
                const summaryLoad$ = requestReport$(Summary$);
                Details$.parent$.parent$.current_page$ = Details$.parent$;
                const detailsLoad$ = requestReport$(Details$);
                const summary$ = pending$.shift(), details$ = pending$.shift();
                expect$(summary$.input['1'] !== details$.input['1'], 'Summary and details have independent selections');
                const sums$ = (input$,value$) => input$['14'].slice(1).filter(Boolean).map(() => value$);
                details$.finish(7,sums$(details$.input,77));
                summary$.finish(3,sums$(summary$.input,33));
                await Promise.all([summaryLoad$, detailsLoad$]);
                expect$(Totals$.title$.includes('33.00') && DetailTotals$.title$.includes('77.00'), 'Each tab displays only its own server totals');
                if (type$ === demo_sales_profit) {
                    const {DetMargin$, DetRev$} = report$.items$;
                    expect$(Details$.is_column_sortable_$(DetMargin$) &&
                        Details$.display_field_for_column_$(DetMargin$).name$ === 'margin_pct$',
                        'Invoice margin orders by the numeric percentage');
                    DetRev$.visible$ = false;
                    const filter$ = q_filter.adjust_value$({user_setting_id$:filterId$,items$:[
                        {filter_item$:{use$:true,comparison_type$:q_comparison.equal$,left_value$:{path$:[13]},right_value$:{value$:40}}}
                    ]});
                    Details$.apply_browser_query_settings_$({filter$:{user_setting_id$:filterId$,payload$:filter$.toJSON('0')}});
                    const download$ = Details$.export_report_$();
                    const exportRequest$ = pending$.shift();
                    const parameters$ = exportRequest$.input;
                    expect$(parameters$['14'][0] && parameters$['3']['5'][0]['1']['8']['1'][0] === 13 &&
                        parameters$['2'].filter(path$ => path$[0] === 10).length === 1 &&
                        parameters$['2'].some(path$ => path$[0] === 13), 'Filtered export retains hidden revenue once and the margin field');
                    exportRequest$.finishExport(sums$(parameters$,0));
                    const empty$ = await download$;
                    expect$(empty$.columns$.find(field$ => field$.name$ === 'revenue$').sum$ === 0,
                        'Hidden revenue is included as a measure');
                    await printViewCommand$(report$, 'Invoice lines', () => 'January', async () => ({
                        columns$: [{name$:'rn$',title$:'Row'},{name$:'margin_pct$',title$:'Margin'},
                            {name$:'gross_profit$',title$:'Profit',sum$:136},{name$:'revenue$',title$:'Revenue',sum$:300}],
                        rows$: [[1,50,80,160],[1,40,56,140],[2,0,0,0]], count$:3, selection$:''
                    })).action$();
                    const doc$ = window.printedReport$;
                    const margin$ = doc$.rows.slice(3).map(row$ => row$.cells[1]);
                    expect$(doc$.rows[2].cells[0].text === 'Row' && doc$.rows[2].cells[1].text === 'Margin (%)' &&
                        margin$.map(cell$ => cell$.text).join('|') === '50.00|40.00||45.33' &&
                        formatMarginValue$(margin$[0].value.raw,160) === '50.00%' && formatMarginValue$(0,0) === '—',
                        'Row, zero revenue and weighted margin agree on screen and in print');
                    const html$ = await standaloneHtml([doc$]);
                    expect$(html$.includes('Margin (%)') && html$.includes('45.33'), 'Printed HTML uses the weighted percentage');
                    window.invoiceBook$ = await spreadsheetXlsx(doc$);
                    const originalHref$ = window.location.href;
                    try {
                        window.location.search = '?by_user=reader';
                        const ref$ = demo_sales_invoice.getRef$(11);
                        const invoice$ = RefDrillLink$({form$:report$,refValue$:ref$,label$:'Invoice'});
                        const link$ = new URL(invoice$.props.href,window.location.href);
                        expect$(link$.pathname === '/goods-expenses' && link$.searchParams.get('by_user') === 'reader' && link$.searchParams.get('row') === ref$.ref_guid_$,
                            'Invoice drill-down preserves identity and row');
                        const routes$ = [];
                        const owner$ = {layout_states_$:{manager$:{navigate_$: route$ => routes$.push(route$)}}};
                        const route$ = RouteDrillLink$({form$:owner$,href$:'/sales-profit?period=2025-01',label$:'Sales'});
                        let handled$ = 0;
                        const click$ = {button:0,preventDefault:() => handled$++};
                        for (const link$ of [invoice$,route$]) for (const keys$ of [{ctrlKey:true},{shiftKey:true},{altKey:true},{metaKey:true},{button:1}])
                            link$.props.onClick({...click$,...keys$});
                        route$.props.onClick(click$);
                        expect$(handled$ === 1 && routes$.length === 1 && routes$[0] === route$.props.href &&
                            routes$[0].includes('period=2025-01') && routes$[0].includes('by_user=reader'),
                            'Only unmodified clicks use the form manager, retaining period and requested user');
                    } finally { window.location.href = originalHref$; }
                }
                report$.close$();
            }
            const pnl$ = open$(demo_profit_loss,'?period=2025-01');
            const items$ = pnl$.items$;
            const result$ = amount$ => ({'7':amount$,'8':300-amount$,'9':[{'2':'Samples','3':amount$}]});
            expect$(items$.Print$.enabled$ === false, 'Print is disabled before the first result');
            pending$.shift().finish(result$(46));
            await flush$();
            expect$(items$.Print$.enabled$ && pnl$.expenses$.firstRow?.amount$ === 46, 'First statement and breakdown are available together');
            pnl$.apply_route_parameters_$({route_search_$:'?period=q1-2025'});
            await flush$();
            expect$(items$.Print$.enabled$ === false && items$.SummaryRow$.visible$ === false, 'A new period invalidates print and the previous statement');
            const quarter$ = pending$.shift();
            pnl$.apply_route_parameters_$({route_search_$:'?period=all'});
            await flush$();
            pending$.shift().finish(result$(123));
            await flush$();
            quarter$.finish(result$(99));
            await flush$();
            expect$(items$.Print$.enabled$ && pnl$.expenses$.firstRow?.amount$ === 123 && pnl$.result_route_$.values$.period === 'all', 'Late Q1 reply cannot replace All time category amounts');
            pnl$.apply_route_parameters_$({route_search_$:'?period=2025-02'});
            await flush$();
            pending$.shift().finish(null);
            await flush$();
            expect$(items$.Print$.enabled$ === false && items$.Status$.visible$, 'Failed refresh cannot print the previous statement');
            pnl$.close$();

            const documentValuation$ = async (type$, lines$, total_surplus$ = 0) => {
                const ref$ = type$.getRef$('12345678-1234-4234-8234-12345678' + type$.code$.toString(16).padStart(4, '0'));
                const main$ = type$.adjust_value$({ref$, posted$: true, lines$: [{}, {}]});
                const form$ = render$(type$.main_object_form$, {main$});
                const result$ = demo_doc_valuation_result.adjust_value$({visible$: true, lines$, total_surplus$});
                pending$.shift().finish(result$.toJSON('0'));
                await flush$();
                const column$ = form$.items$.Valuation$;
                const cells$ = [...main$.lines$].map(row$ => column$.custom_table_cell$((...values$) => values$, row$));
                const state$ = {visible$: column$.visible$, cells$, footer$: column$.footer_text$};
                form$.close$();
                return state$;
            };
            const zero$ = {line_no$: 1, cost$: 0, surplus$: 0};
            const rounded$ = await documentValuation$(demo_warehouse_audit, [zero$]);
            expect$(!rounded$.visible$ && !rounded$.footer$ && rounded$.cells$.join('|') === '|',
                'Audit hides the empty valuation column when a movement rounds to zero');
            const mixed$ = await documentValuation$(demo_warehouse_audit, [zero$, {line_no$: 2, surplus$: 30}], 30);
            expect$(mixed$.visible$ && mixed$.cells$.join('|') === '|Surplus $30.00' && mixed$.footer$ === 'Surplus $30.00',
                'Audit keeps a nonzero surplus on its own row beside a blank valuation');
            const transfer$ = await documentValuation$(demo_stock_transfer, [zero$]);
            expect$(transfer$.visible$ && transfer$.cells$.join('|') === '|' && transfer$.footer$ === '$0.00',
                'Transfer retains a formatted zero total for a matching movement');
            for (const lines$ of [[], [{line_no$: 3, cost$: 0}]]) {
                const missing$ = await documentValuation$(demo_stock_transfer, lines$);
                expect$(!missing$.visible$ && !missing$.footer$,
                    'Transfer hides the total for ' + (lines$.length ? 'an unmatched line' : 'no movements'));
            }
        } finally { window.fetch = previousFetch$; }
    }
    if (!confMode$) for (const show$ of [false, true]) {
        const items$ = [demo_warehouse, demo_sku].sort(compareNavigationOrder$);
        expect$(items$[0] === demo_sku, 'Items precede warehouses independently of registration order');
        const property$ = demo_sku_kind_property.create_new_$();
        const code$ = demo_sku_kind_property.code$;
        const allowed$ = demo_sku_kind.ingredient$.ref$;
        const scoped$ = new LiveCapabilities$({epoch:'owner', types:{[code$]:127},commands:{},system:0,
            write_scopes:{[code$]:{field:-8,refs:[],values:[allowed$.ref_guid_$]}}},()=>'demo',async()=>undefined,show$);
        const permitted$ = () => allowsAction$({layout_states_$:{manager$:{capabilities$:scoped$}}},{type$:code$,mask$:2,object$:property$});
        property$.owner$ = allowed$;
        expect$(permitted$(), 'Standard owner wire ID grants creation');
        property$.owner$ = demo_sku_kind.product$.ref$;
        expect$(!permitted$(), 'Changing the owner revokes creation');
        scoped$.dispose$();
        const type$ = demo_purchase_receipt;
        const ref$ = type$.getRef$('12345678-1234-4234-8234-12345678' + type$.code$.toString(16).padStart(4,'0'));
        for (const mode$ of ['edit','type','row','form','parameters','no-writer','unreadable']) {
            const mask$ = mode$ === 'type' ? 1 : mode$ === 'unreadable' ? 0 : 127;
            const access$ = new LiveCapabilities$({epoch:'demo', types:{[type$.code$]:mask$},commands:{},system:0},
                ()=>'demo',async()=>undefined,show$);
            const main$ = type$.adjust_value$({ref$});
            if (mode$ === 'row') main$.object_capabilities_$ = {epoch:'demo',mask:1,reason:'Period closed'};
            const params$ = mode$ === 'no-writer' ? {main$} : persistentEditorParameters$(main$,undefined);
            const card$ = new RuntimeForm(type$.main_object_form$, {...params$,read_only$:mode$ === 'parameters'});
            if (mode$ === 'form') card$.Form$.read_only$ = true;
            card$.layout_states_$.manager$ = {capabilities$:access$};
            const commands$ = card$.get_form_extension_commands_$();
            const explicit$ = ['form','parameters','no-writer'].includes(mode$);
            const state$ = command$ => !command$ ? 'hidden' : command$.action$ ? 'enabled' : 'disabled';
            const expected$ = mode$ === 'edit' ? 'enabled' : mode$ === 'row' || (show$ && mask$) ? 'disabled' : 'hidden';
            for (const name$ of ['save_object$','accept_object$','post_object$'])
                expect$(state$(commands$[name$]) === expected$, 'Receipt '+mode$+' '+name$+' show='+show$+' expected '+expected$);
            const item$ = {form$:card$, data_path$:recordView$(type$), object_forms_read_only_$:explicit$,current_data$:{ref$}};
            const list$ = dynamicViewAutomaticCommands$(item$);
            const create$ = mode$ === 'row' ? 'enabled' : expected$;
            expect$(state$(list$.add_document$) === create$ && state$(dynamicViewAutomaticCommands$({...item$,current_data$:undefined}).add_document$) === create$,
                'Receipt list and empty list '+mode$+' show='+show$);
            for (const current_data$ of [undefined, {}]) {
                const commands$ = dynamicViewAutomaticCommands$({...item$, current_data$});
                expect$(state$(commands$.add_document$) === create$ && Object.keys(commands$).every(key => ['add_document$', 'refresh$', 'find_references$'].includes(key)),
                    'No edit, view, copy, deletion or posting without a record '+mode$+' show='+show$);
            }
            if (mode$ === 'edit') expect$(state$(list$.edit_document$) === 'enabled', 'Edit requires a record');
            if (explicit$ || mask$ === 1) expect$(state$(list$.view_object$) === 'enabled', 'View remains available');
            for (const override$ of [{choice_mode$:true},{automatic_object_commands$:false},{change_row_set$:false}])
                expect$(!dynamicViewAutomaticCommands$({...item$,...override$}).add_document$, 'Explicit list limit respected');
            card$.layout_states_$.manager$ = undefined;
            card$.close$();
            access$.dispose$();
        }
    }
    for (const [list_class$, heading$] of [[demo_sku_stock, 'Is debit'], [demo_sku_cost, 'Inbound']]) {
        const form$ = new RuntimeForm(sys_ui_default_list, {list_class$});
        const root$ = form$.jsx_$.props.content$;
        Reflect.construct(root$.type, [root$.props]).render();
        const list$ = form$.items$.DynamicList$;
        list$.initialize_view_$();
        const sign$ = list$.auto_columns_$.find(column$ => column$.title$ === heading$);
        const active$ = list$.auto_columns_$.find(column$ => column$.title$ === 'Active');
        expect$(sign$ && sign$.tooltip$ === heading$ && sign$.title_location$ === ui_enum_form_item_title_location.none$,
            'Accumulation register direction keeps its heading for tooltips and column settings: ' + heading$);
        const cell$ = (column$, value$) => column$.custom_table_cell$((...values$) => values$, {is_debit$: value$, active$: value$});
        const plus$ = cell$(sign$, true), minus$ = cell$(sign$, false);
        expect$(plus$.props['aria-label'] === 'Increase' && minus$.props['aria-label'] === 'Decrease' &&
            plus$.props.children.props.icon.body !== minus$.props.children.props.icon.body && cell$(sign$, null).props.children === '',
            'Direction signs distinguish both values and leave missing values empty');
        expect$(active$ && active$.title_location$ !== ui_enum_form_item_title_location.none$ &&
            cell$(active$, true).props.children === 'Yes' && cell$(active$, false).props.children === 'No',
            'Ordinary register booleans retain their headings and text');
        form$.close$();
    }
    const journalForm$ = new RuntimeForm(sys_ui_default_list, {list_class$: demo_purchase_receipt});
    checkListFieldRestrictions$(expect$, demo_purchase_receipt, journalForm$.items$.DynamicList$);
    journalForm$.close$();
    for (const choice_mode$ of [false, true]) {
        const form$ = new RuntimeForm(sys_ui_default_list, {list_class$: demo_warehouse, choice_mode$});
        const root$ = form$.jsx_$.props.content$;
        Reflect.construct(root$.type, [root$.props]).render();
        expect$(form$.items$.DynamicList$.initial_tree_view_level$ === (choice_mode$ ? 0 : -1),
            choice_mode$ ? 'Warehouse picker retains its collapsed default' : 'Warehouses opens with all levels expanded');
        form$.close$();
    }
    expect$(configuration.code$ === 201 && app_site.code$ === 202 && app_user.code$ === 1 && trigger.code$ === 203 && demo_home.code$ === 204, 'Existing configuration identities preserved');
    expect$(trigger.initialize$.code$ === 1 && trigger.allow_local_substitution$.code$ === 2, 'Existing trigger identities preserved');
    const triggerContainers$ = Object.values(configuration.children).filter(type$ => type$.prototype instanceof md_trigger);
    expect$(triggerContainers$.length === 1 && triggerContainers$[0] === trigger, 'Single trigger container follows the authoring contract');
    expect$(Object.hasOwn(demo_request_state.fields_$, 'description$') && demo_request_state.fields_$.description$.metadata_$ === attr_standard && demo_request_state.fields_$.description$.value_type$ === sys_string100, 'Status enum declares its required own standard description');
    expect$([trigger.app_user$read$, trigger.app_user$write$, trigger.demo_request$read$, trigger.demo_request$write$].map(value$ => value$.code$).join(',') === '3,4,5,6', 'Policy operation codes preserved in trigger203');
    expect$(!Object.values(configuration.children).some(type$ => type$.code$ === 207 || type$.code$ === 208), 'Retired source-only trigger container codes are not reassigned');
    expect$(demo_request.main_object_form$ === demo_request$form_object && demo_request$form_object.owner$ === demo_request, 'Native object form attached to request class');
    expect$(!Object.keys(configuration.children).some(name$ => /^demo_(?:project|issue|epic)(?:_|$)/.test(name$)), 'Retired task types are absent');
    expect$(trigger.demo_attachment$delete$.code$ === 126, 'Attachment has a stable deletion handler');
    expect$(demo_attachment.sub_system$.description$ === 'Catalogs' && demo_purchase_receipt.navigation_text$ !== undefined, 'Warehouse attachment navigation is registered');
    const attachment$ = demo_attachment.create_new_$();
    expect$(demo_attachment.fields_$.owner$.metadata_$ === attr_standard && demo_attachment.fields_$.owner$.value_type$ === demo_attachment_owner &&
        demo_attachment.fields_$.file$.value_type$ === demo_attachment_file, 'Attachment uses the native union owner and a single typed blob');
    for (const ownerType$ of [demo_purchase_receipt, demo_sales_invoice, demo_stock_transfer, demo_stock_write_off, demo_warehouse_audit, demo_minimum_stock, demo_sku]) {
        const guid$ = '12345678-1234-4234-8234-12345678' + ownerType$.code$.toString(16).padStart(4, '0');
        const ref$ = ownerType$.getRef$(guid$);
        attachment$.owner$ = demo_attachment_owner.adjust_value$(ref$);
        const wire$ = attachment$.toJSON("0");
        expect$(wire$[-8] === guid$ && demo_attachment.adjust_value$(wire$).owner$ === ref$, 'Attachment serializes and reopens ' + ownerType$.description$ + ' as the same typed reference');
        if (ownerType$ === demo_sku) continue; // SKU uses its generated Go to → Attachments command.
        const draftForm$ = new RuntimeForm(ownerType$.main_object_form$, {main$: ownerType$.create_new_$()});
        const root$ = draftForm$.jsx_$.props.content$;
        Reflect.construct(root$.type, [root$.props]).render();
        expect$(!draftForm$.items$.Summary$ && !draftForm$.items$.ValuationLines$,
            ownerType$.object_presentation$ + ' keeps totals and details inside the lines table');
        if (ownerType$ !== demo_purchase_receipt && ownerType$ !== demo_minimum_stock) {
            const column$ = draftForm$.items$.Valuation$;
            expect$(column$?.visible$ === false && column$.read_only$ && column$.title$,
                'Draft hides the read-only valuation column for ' + ownerType$.object_presentation$);
            const rows$ = [{}, {}, {}];
            const result$ = {visible$: true, lines$: [{line_no$: 3, cost$: 30}, {line_no$: 1, cost$: 10}], total_cost$: 40};
            const show$ = value$ => showLineValuation$(column$, rows$, value$, line$ => String(line$.cost$), totals$ => String(totals$.total_cost$));
            const cell$ = row$ => column$.custom_table_cell$((...values$) => values$, row$);
            show$(result$);
            expect$(column$.visible$ && rows$.map(cell$).join('|') === '10||30' && column$.footer_text$ === '40',
                'Valuation follows document line numbers even with missing and unordered results');
            show$(undefined);
            expect$(!column$.visible$ && !cell$(rows$[0]) && !column$.footer_text$, 'Refreshing clears stale line values and totals');
        }
        expect$(draftForm$.items$.Files$?.visible$ === false && !draftForm$.items$.FileList$.data_path$?.main_table$,
            'New ' + ownerType$.object_presentation$ + ' hides Files and has no attachment query');
        draftForm$.close$();
        const savedForm$ = new RuntimeForm(ownerType$.main_object_form$, {main$: ownerType$.adjust_value$({ref$: ref$})});
        const view$ = savedForm$.items$.FileList$.data_path$;
        const [settings$] = view$.settings$;
        const [entry$] = settings$.filter$.items$;
        const filter$ = entry$.filter_item$;
        const path$ = qFieldPathIds$(filter$.left_value$);
        expect$(savedForm$.items$.Files$.visible$ && view$.main_table$ === demo_attachment && filter$.use$ &&
            path$.length === 1 && path$[0] === metadataFieldId$(demo_attachment.fields_$.owner$) &&
            filter$.comparison_type$ === q_comparison.equal$ && filter$.right_value$.value$ === ref$ &&
            filter$.view_mode$ === q_settings_item_view_mode.inaccessible$,
            'Saved ' + ownerType$.object_presentation$ + ' shows Files with a fixed filter for its own typed reference');
        savedForm$.close$();
    }
    expect$(demo_attachment_owner.adjust_value$(demo_sku_kind.ingredient$.ref$) === null, 'Item kind is outside the attachment owner union');
    expect$(!!demo_attachment.main_object_form$ && !!demo_attachment.main_list_form$,
        'Attachment catalog registers its editor and owner-filtered list');
    const binding$ = demo_sku.characteristics_binding_$().applicability_$;
    expect$(binding$.membership_catalog$ === demo_sku_kind_property && binding$.object_kind$ === demo_sku.fields_$.kind$ &&
        binding$.membership_property$.value_type$ === demo_sku_property, 'SKU kind determines the available characteristics');
    expect$(demo_request.route_path$ === 'requests', 'Requests route materialized');
    expect$(demo_integration_home.code$ === 2087 && demo_integration_home.main_home_form$ && [...demo_integration_home.sites$].length === 1 && [...demo_integration_home.sites$][0].value$ === app_site.integration$, 'Completed integration Home belongs only to site3');
    expect$(app_site.integration$.ref_guid_$ !== app_site.app$.ref_guid_$ && [...demo_request.sites$].length === 2 && [...demo_request.sites$].map(row$ => row$.value$).includes(app_site.app$) && [...demo_request.sites$].map(row$ => row$.value$).includes(app_site.integration$), 'Both demo sites share the full typed request model');
    expect$(demo_request.fields_$.requested_by$.value_type$ === app_user && demo_request.fields_$.state$.value_type$ === demo_request_state, 'Reference targets retain typed class identity');
    const draft$ = demo_request.create_new_$();
    expect$(draft$.state$ === demo_request_state.new$, 'New drafts receive the declared New status through ordinary descriptors');
    expect$(!('can_edit_requests$' in app_user.fields_$), 'The public application-user type has no private permission field');
    expect$(Object.getPrototypeOf(demo_request_permission) === md_independent_info_register && demo_request_permission.adjust_value$().can_edit_requests$ === false, 'Private register has no request-write grant by default');
    expect$(demo_request_permission.fields_$.user$.value_type$ === app_user && demo_request_permission.fields_$.user$.info_register_kind$ === sys_info_register_field_kind.dimension$ && demo_request_permission.fields_$.can_edit_requests$.info_register_kind$ === sys_info_register_field_kind.resource$, 'Private register key is the real user and permission is a Boolean resource');
    expect$([...demo_request_permission.sites$].length === 0, 'Permission register remains outside application site membership');
    expect$(demo_request_state.new$ !== demo_request_state.in_progress$ && demo_request_state.in_progress$ !== demo_request_state.resolved$, 'Status predefined references are distinct');
    const headers$ = [];
    const expectedGlobalHeader$ = [
        '-- Trigger type: on_user_request',
        'DROP PROCEDURE IF EXISTS event_allow_local_substitution CASCADE;',
        'CREATE PROCEDURE event_allow_local_substitution(',
        '    IN ctx a_ctx,',
        '    INOUT result a_result',
        ') AS',
    ].join(String.fromCharCode(10));
    expect$(triggerManagedSql$('allow_local_substitution$', triggerKind$(trigger.allow_local_substitution$)) === expectedGlobalHeader$, 'Global hook header inherits selected schema with stable procedure/type identity');
    headers$.push({file: 'allow_local_substitution-on_user_request.sql', header: '--<<MD' + String.fromCharCode(10) + expectedGlobalHeader$ + String.fromCharCode(10) + '--MD>>'});
    for (const [owner$, names$] of [[app_user, ['app_user$read$', 'app_user$write$']], [demo_request, ['demo_request$read$', 'demo_request$write$']], [demo_request_permission, ['demo_request_permission$read$', 'demo_request_permission$write$']]] as const) {
        for (const name$ of names$) {
            const handler$ = trigger.values_$[name$];
            const kind$ = triggerKind$(handler$);
            headers$.push({file: triggerSqlFileName$(name$, kind$), header: '--<<MD\\n' + triggerManagedSql$(name$, kind$, undefined, undefined, owner$.name, handler$.code$, triggerRegisterContext$([owner$])) + '\\n--MD>>'});
        }
    }
    let payload$;
    if (confMode$) {
        payload$ = buildPostgresConfigurationPayload$(configuration, 'demo_typeser', []).payload$;
        const request$ = payload$.types.find(type$ => type$.new_name === 'demo_request');
        const user$ = payload$.types.find(type$ => type$.new_name === 'app_user');
        expect$(request$?.before_write.includes('event_demo_request$write'), 'Request write guard is wired into ordinary publication');
        expect$(user$?.before_write.includes('event_app_user$write'), 'Managed-user write guard is wired into ordinary publication');
        expect$(payload$.rls_policies.some(policy$ => policy$.file_name === 'demo_request$read-rls_select_permissive.sql') && payload$.rls_policies.some(policy$ => policy$.file_name === 'app_user$read-rls_select_permissive.sql'), 'Both configuration read policies are published');
        expect$(user$?.sites.includes(app_site.admin$.ref_guid_$) && user$?.sites.includes(app_site.app$.ref_guid_$) && user$?.sites.includes(app_site.integration$.ref_guid_$) && user$?.sites.includes(app_site.warehouse$.ref_guid_$) && user$?.sites.length === 4, 'Real user type is published for every registered demo site');
        const permission$ = payload$.types.find(type$ => type$.new_name === 'demo_request_permission');
        expect$(permission$?.typ === 'md_independent_info_register' && permission$.attributes.some(field$ => field$.new_name === 'user$' && field$.typ === 'd') && permission$.attributes.some(field$ => field$.new_name === 'can_edit_requests$' && field$.typ === 'i') && !permission$.attributes.some(field$ => field$.new_name === 'ref$' || field$.new_name === 'version$'), 'Private register publication retains dimension/resource semantics without object identity');
        expect$(permission$?.sites.length === 1 && permission$.sites[0] === app_site.admin$.ref_guid_$ && permission$.before_write.includes('event_demo_request_permission$write'), 'Private register has no application-site admission and retains the write refusal');
        const ids$ = new Set(payload$.types.map(type$ => type$.id));
        expect$(payload$.types.every(type$ => type$.attributes.every(field$ => ids$.has(field$.new_type))), 'Complete publication type dependency closure');
        const global$ = payload$.triggers.filter(value$ => value$.file_name === 'allow_local_substitution-on_user_request.sql');
        expect$(global$.length === 1 && global$[0].sql.includes('FROM a_auth_user actor JOIN a_auth_user target') && global$[0].sql.includes('target.dba IS FALSE AND target.corp IS FALSE') && !global$[0].sql.includes('demo.a_auth_user'), 'Published global policy uses its inherited local auth table');
    }
    return {mode: confMode$ ? 'configurator' : 'runtime', checks: checks$, headers: headers$, payload: payload$};
}
`);
    const bundled = await build({configFile: false, root, logLevel: 'error',
        plugins: [devClassSourcePlugin({sourceRoot:root,ideaProject:'demo-model'}).plugin, {
            name: 'capture-report-preview', enforce: 'pre',
            transform(code, id) {
                if (!id.endsWith('/printing/report-print.ts')) return;
                const preview = 'import {openPrintPreview$} from "src/platform/spreadsheet/preview-form";';
                assert.ok(code.includes(preview));
                return code.replace(preview, () => 'function openPrintPreview$(args) { window.printedReport$ = args.sheets$[0].document }');
            },
        }],
        resolve: {alias: {'solutions.demo': path.join(root, 'solutions.demo'), src: path.join(root, 'src'), 'typeser-apps.json': path.join(root, 'common-resources/typeser-demo-apps.json')}},
        define: {__IS_DEV__: '1', __DEV_TOKEN__: '""', 'import.meta.env.TYPESER_ENVIRONMENT': '"dev"', 'process.env.NODE_ENV': '"production"'},
        build: {write: false, minify: false, target: 'esnext', rolldownOptions: {output: {keepNames: true}}, lib: {entry, name: 'DemoModelCheck', formats: ['iife']}}});
    const code = [bundled].flat().flatMap(result => result.output).find(item => item.type === 'chunk' && item.isEntry).code;
    const results = [];
    for (const confMode of [false, true]) {
        const context = createFixtureBrowserContext();
        context.CompressionStream = CompressionStream;
        vm.runInContext(code, context, {timeout: 20000});
        const result = JSON.parse(JSON.stringify(await context.DemoModelCheck.run$(confMode)));
        if (!confMode) {
            const book = readWorkbook(Buffer.from(context.window.invoiceBook$));
            const sheet = book.get('xl/worksheets/sheet1.xml').toString();
            const strings = [...book.get('xl/sharedStrings.xml').toString().matchAll(/<si><t[^>]*>(.*?)<\/t><\/si>/gs)].map(match => match[1]);
            assert.ok(strings.includes('Margin (%)'));
            for (const [cell, value] of [['B4', 50], ['B5', 40], ['B7', 45.33]])
                assert.equal(Number(sheet.match(new RegExp('<c r="' + cell + '"[^>]* t="n"><v>([^<]+)</v>'))[1]), value);
            const blank = sheet.match(/<c r="B6"[^>]* t="s"><v>(\d+)<\/v>/);
            assert.equal(strings[blank[1]], '', 'Undefined margin stays blank in XLSX');
        }
        for (const item of result.headers) {
            const file = path.join(root, 'solutions.demo/demo_typeser/triggers', item.file);
            assert.ok(['app_user$read-rls_select_permissive.sql','app_user$write-before_write.sql','demo_request$read-rls_select_permissive.sql','demo_request$write-before_write.sql','demo_request_permission$read-rls_select_permissive.sql','demo_request_permission$write-before_write.sql','allow_local_substitution-on_user_request.sql'].includes(item.file));
            const before = await fs.readFile(file, 'utf8');
            assert.match(before, /^--<<MD\r?\n[\s\S]*?--MD>>/);
            assert.ok(before.replaceAll('\r\n','\n').startsWith(item.header), 'Current generator-owned SQL header: ' + item.file);
        }
        if (result.payload) {
            function block(start, end) {
                const sql = result.payload.trigger_dispatch_sql, at = sql.indexOf(start); assert.ok(at >= 0); assert.equal(sql.indexOf(start, at + start.length), -1);
                const until = sql.indexOf(end, at); assert.ok(until > at); return sql.slice(at, until + end.length);
            }
            for (const [kind, names] of [['on_user_request', ['event_allow_local_substitution', 'event_hosted_demo_access']], ['on_client_application_start', []]]) {
                const expectedList = `DROP FUNCTION IF EXISTS a_get_${kind}_triggers() CASCADE;
DROP FUNCTION IF EXISTS a_get_${kind}_triggers(a_site_ref) CASCADE;
CREATE FUNCTION a_get_${kind}_triggers(in_site a_site_ref)
RETURNS text[]
AS
$body$
    SELECT array_remove(ARRAY[${names.map(name => `CASE WHEN true THEN '${name}' END`).join(', ')}]::text[], NULL);
$body$ LANGUAGE sql IMMUTABLE;`;
                assert.equal(block('DROP FUNCTION IF EXISTS a_get_' + kind + '_triggers() CASCADE;', '$body$ LANGUAGE sql IMMUTABLE;'), expectedList);
                const expectedDispatch = `DROP FUNCTION IF EXISTS a_${kind}_trigger_dispatch(text, a_ctx, a_result) CASCADE;
CREATE FUNCTION a_${kind}_trigger_dispatch(
    in_trigger_name text,
    in_ctx a_ctx,
    in_result a_result
)
RETURNS a_result
AS
$body$
DECLARE
    out_result a_result := in_result;
BEGIN
    ${names.length ? names.map((name, index) => `${index ? 'ELSIF' : 'IF'} in_trigger_name = '${name}' THEN\n        CALL ${name}(in_ctx, out_result);`).join('\n    ') : 'IF false THEN\n        NULL;'}
    ELSE
        RAISE EXCEPTION 'Unknown ${kind} trigger procedure: %', in_trigger_name;
    END IF;
    RETURN out_result;
END;
$body$ LANGUAGE plpgsql;`;
                assert.equal(block('DROP FUNCTION IF EXISTS a_' + kind + '_trigger_dispatch(', '$body$ LANGUAGE plpgsql;'), expectedDispatch);
            }
            await fs.writeFile(path.join(directory, 'os03-demo-payload.json'), JSON.stringify(result.payload,null,2)+'\n');
        }
        results.push({mode: result.mode, checks: result.checks, types: result.payload?.types.length});
    }
    for (const schema of ['empty_template', 'demo_typeser']) {
        const sql = (await fs.readFile(path.join(root, 'solutions.demo', schema, 'triggers/allow_local_substitution-on_user_request.sql'), 'utf8')).replaceAll('\r\n', '\n');
        assert.match(sql, /IF result\.failed THEN RETURN; END IF;/);
        assert.match(sql, /ctx\.request_mode IN \('www', 'corp', 'dev'\)/);
        assert.ok(!sql.includes(schema + '.a_auth_user'));
        if (schema === 'empty_template') {
            assert.match(sql, /FROM a_auth_user auth_user/);
            assert.match(sql, /auth_user\.id = ctx\.real_user_ref/);
            assert.match(sql, /auth_user\.email = '1@localhost'/);
            assert.match(sql, /auth_user\.dba IS TRUE/);
        } else {
            assert.match(sql, /actor\.id = ctx\.real_user_ref AND actor\.email <> '<undefined>'/);
            assert.match(sql, /target\.id = ctx\.current_user_ref/);
            assert.match(sql, /target\.dba IS FALSE AND target\.corp IS FALSE/);
        }
        assert.match(sql, /result\.user_substitution_allowed := true/);
    }
    await fs.writeFile(path.join(directory, 'results.json'), JSON.stringify({status:'PASS',results,boundary:'Actual metadata initialization and payload generator; ambient browser load fixture only; no React mount, HTTP, SQL or database'},null,2)+'\n');
    console.log(JSON.stringify({status:'PASS',results,report:path.relative(root,path.join(directory,'results.json'))}));
}
await main();
