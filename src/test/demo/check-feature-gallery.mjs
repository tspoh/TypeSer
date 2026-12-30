import assert from "node:assert/strict";
import {readdir, readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import vm from "node:vm";
import {build} from "vite";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const template = "solutions.demo/demo_typeser";

const excerpts = JSON.parse(await readFile(path.join(root, template, "shared-ui", "feature-excerpts.json"), "utf8"));

function browserContext() {
    const document = {nodeType: 9, addEventListener() {}, removeEventListener() {}};
    function element(tag = "div") {
        return {nodeType: 1, tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), ownerDocument: document,
            style: {}, setAttribute() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {},
            appendChild() {}, removeChild() {}, classList: {add() {}, remove() {}, contains() {return false;}, toggle() {}}};
    }
    const rootElement = element();
    document.body = element("body");
    document.documentElement = element("html");
    document.createElement = element;
    document.getElementById = id => {assert.equal(id, "root"); return rootElement;};
    const window = {document, setInterval() {return 1;}, clearInterval() {}, location: new URL("http://fixture.invalid/?token=1"), innerWidth: 1024, innerHeight: 768,
        history: {state: null, pushState() {}, replaceState() {}, go() {}}, scrollTo() {},
        addEventListener() {}, removeEventListener() {}, open() {}, close() {}, getComputedStyle() {return {};},
        navigator: {userAgent: "feature-gallery-check"}, matchMedia() {return {matches: false, addEventListener() {}, removeEventListener() {}};}};
    document.defaultView = window;
    const storage = {getItem() {return null;}, setItem() {}, removeItem() {}};
    return vm.createContext({window, self: window, document, navigator: window.navigator, sessionStorage: storage, localStorage: storage,
        console, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, performance, crypto: globalThis.crypto,
        setTimeout, clearTimeout, queueMicrotask, requestAnimationFrame(callback) {return setTimeout(() => callback(performance.now()), 0);},
        cancelAnimationFrame: clearTimeout, async fetch(url) {
            if (/feature-excerpts|^data:application\/json/.test(String(url))) return {ok: true, json: async () => excerpts};
            throw new Error("Unexpected network request during form construction: " + url);
        }});
}

async function loadConfiguration(prefix) {
    const entry = path.join(root, "src/test/demo/virtual-gallery-entry.mjs");
    const module = `
        import {initMetadata, initSiteMetadata$} from "src/platform/metadata/metadata-init";
        import * as model from "${prefix}/md";
        import {forms} from "${prefix}/md-forms";
        export {model, forms};
        export {RuntimeForm} from "src/platform/ui/form/runtime-form";
        export {app_manager} from "src/platform/runtime/app-manager";
        export {gAllOpenForms} from "src/platform/runtime/globals";
        export {RuntimeRenderError} from "src/platform/ui/form/RuntimeRenderError";
        export {md_form, metadataFieldId$, sys_include_in_interface} from "src/platform/metadata/metadata";
        export {Tree} from "src/platform/metadata/impl-tree";
        export {ui_enum_table_representation} from "src/platform/ui/model/ui-enums";
        export {tableCellText$} from "src/platform/ui/tree/table-cell-text";
        export {sys_timestamp, sys_integer} from "src/platform/metadata/metadata";
        export {materializedRoutePath$} from "src/platform/metadata/metadata-routes";
        export function initialize() {
            ${prefix === template ? "initMetadata(model.configuration, false, forms)" : "initSiteMetadata$(model.configuration, forms)"}
        }
    `;
    const result = await build({root, configFile: false, envFile: false, logLevel: "error",
        plugins: [{name: "feature-gallery-fixture", resolveId(id) {if (path.normalize(id) === entry) return "\0feature-gallery-entry";},
            load(id) {if (id === "\0feature-gallery-entry") return module;}}],
        resolve: {alias: {"solutions.demo": path.join(root, "solutions.demo"), src: path.join(root, "src"),
            "typeser-apps.json": path.join(root, "common-resources/typeser-demo-apps.json")}},
        define: {"import.meta.url": '"http://fixture.invalid/gallery.mjs"', __IS_DEV__: "1", __DEV_TOKEN__: '""', "import.meta.env.TYPESER_ENVIRONMENT": '"dev"', "process.env.NODE_ENV": '"production"'},
        build: {write: false, minify: false, target: "esnext", lib: {entry, name: "FeatureGallery", formats: ["iife"]}}});
    const code = [result].flat().flatMap(output => output.output).find(asset => asset.type === "chunk" && asset.isEntry).code;
    const context = browserContext();
    vm.runInContext(code, context, {timeout: 20000});
    context.FeatureGallery.initialize();
    return context.FeatureGallery;
}

async function collect(api, type) {
    const form = new api.RuntimeForm(type, {});
    await form.when_initialized_$();
    const content = form.jsx_$.props.content$;
    assert.equal(content.type, form.Form$, "Form composition failed");
    const rootComponent = Reflect.construct(content.type, [content.props]);
    const rendered = rootComponent.render();
    if (rendered?.type === api.RuntimeRenderError) throw rendered.props.error$;
    assert.equal(form.render_state_$.failed$, false, "Item collection failed");
    return form;
}

function click(form, name) {
    const item = form.items$[name];
    assert.equal(typeof item?.command$?.action$, "function", "Missing materialized command " + name);
    return form.execute_command_$(item.command$, {item$: item, command_source$: item.command_source$, current_source$: item.current_source$});
}

async function exercise(name, form, api, siteProjection) {
    const {model} = api;
    const items = form.items$;
    switch (name) {
        case "demo_feat_dashboard": {
            assert.equal(items.Documents$.representation$, api.ui_enum_table_representation.list$);
            assert.equal(items.Documents$.data_path$.main_table$, model.demo_purchase_receipt);
            const filter = () => items.Documents$.data_path$.settings$.firstRow.filter$.items$.firstRow.filter_item$;
            const initial = filter().right_value$.value$;
            assert.ok(initial === null || initial.ref_guid_$ === model.demo_warehouse.empty_value_$.ref_guid_$);
            // Supply the same row container as a successful dashboard query, then move its actual current-row path.
            items.Grid$.source_$ = new api.Tree();
            for (const project of [model.demo_warehouse.north$, model.demo_warehouse.south$]) {
                items.Grid$.current_row$ = items.Grid$.source_$.addLast({warehouse$: project.ref$});
                form.doRender_$();
                assert.equal(filter().right_value$.value$.ref_guid_$, project.ref_guid_$);
                assert.equal(filter().left_value$.path$.firstRow.value$, api.metadataFieldId$(model.demo_purchase_receipt.fields_$.warehouse$));
            }
            break;
        }
        case "demo_feat_ui_text": {
            assert.equal(form.due$.toISOString(), "2026-05-20T00:00:00.000Z", "A due date keeps the day at midnight UTC");
            assert.equal(form.month$.toISOString(), "2026-05-01T00:00:00.000Z", "A calendar month normalizes to its start");
            assert.equal(form.completed$.toISOString(), "2026-05-20T15:30:00.000Z", "A timestamp retains its date and time");
            const edited = "2026-06-17T23:45:12.345Z";
            form.due$ = edited;
            form.month$ = edited;
            form.completed$ = edited;
            form.doRender_$();
            assert.equal(items.Due$.data_path$.toISOString(), "2026-06-17T00:00:00.000Z");
            assert.equal(items.Values$.title$, ["2026-06-17T00:00:00.000Z", "2026-06-01T00:00:00.000Z", edited].join(" · "));
            assert.equal(model.demo_field_code.adjust_value$("42"), "000042");
            assert.equal(model.demo_field_short_text.adjust_value$("abcdefghijklmnop"), "abcdefghijkl");
            assert.ok(model.demo_field_notes.multi_line$);
            assert.ok(items.Summary$.horizontal_stretch$);
            assert.equal(items.Hours$.horizontal_stretch$, false);
            assert.equal(items.Hours$.width$, 8);
            await click(form, "Check$");
            assert.match(items.Result$.title$, /Correct/);
            assert.deepEqual(Array.from(form.fill_check_state_$.messages$, message => message.path$.at(-1)), ["validation_summary$", "validation_phone$"]);
            assert.equal(items.ValidationPhone$.mask$, "(999) 999-9999");
            assert.equal(items.ValidationPhone$.regexp$, "^[0-9]{10}$");
            form.validation_summary$ = "Package the release";
            form.validation_phone$ = "2025550146";
            form.validation_hours$ = 0;
            await click(form, "Check$");
            assert.match(form.fill_check_state_$.messages$[0].text$, /greater than zero/);
            // Model the one asynchronous boundary supplied by a mounted editor.
            // Use the ordinary pending-departure registration and the form's actual Check command.
            {
                let finish;
                const editor = {try_deactivate_$() {return new Promise(resolve => {
                    finish = () => {form.validation_hours$ = 1.25; resolve(true);};
                });}};
                form.track_input_departure_$(editor, true);
                const pending = click(form, "Check$");
                assert.equal(typeof finish, "function");
                assert.doesNotMatch(items.Result$.title$, /Accepted/);
                finish();
                await pending;
            }
            assert.match(items.Result$.title$, /Accepted 1.25 hours for Package the release/);
            assert.match(items.Total$.title$, /20\.26$/);
            form.second$ = 0.50;
            form.doRender_$();
            assert.match(items.Total$.title$, /30\.38$/);
            break;
        }
        case "demo_feat_ui_lists": {
            assert.equal(form.value$, 7);
            form.value$ = model.demo_field_value.adjust_value$(true);
            form.doRender_$();
            assert.equal(form.value$, true);
            assert.match(items.Kind$.title$, /boolean/);
            const parent = form.steps$.firstRow;
            assert.equal(parent.children.length, 2);
            assert.equal(items.Progress$.title$, "1 of 3 steps complete");
            parent.children.lastRow.done$ = true;
            form.doRender_$();
            assert.equal(items.Progress$.title$, "2 of 3 steps complete");
            const child = parent.addChild({summary$: "Review the demo"});
            assert.equal(child.parentRow, parent);
            assert.equal(parent.children.length, 3);
            form.doRender_$();
            assert.equal(items.Progress$.title$, "2 of 4 steps complete");
            child.done$ = true;
            form.doRender_$();
            assert.equal(items.Progress$.title$, "3 of 4 steps complete");
            parent.children.firstRow.delete();
            form.doRender_$();
            assert.equal(items.Progress$.title$, "2 of 3 steps complete");
            assert.equal(form.labels$.firstRow.value$, "release");
            form.labels$.addLast({value$: "approved"});
            assert.equal(form.labels$.lastRow.value$, "approved");
            assert.equal(form.related$.firstRow.value$.metadata_$, model.demo_sku);
            assert.equal(form.review$.inspection$.metadata_$, model.demo_feat_ui_inspection);
            assert.equal(form.review$.inspection$.step$.metadata_$, model.demo_feat_ui_step);
            assert.equal(String(form.review$.inspection$), "Receiving dock");
            assert.equal(String(form.review$.inspection$.step$), "Scan the pallet label");
            assert.equal(form.grouped_columns_steps$.length, 12);
            assert.equal(form.grouped_columns_steps$.lastRow.step$.summary$, "Sign the dispatch manifest");
            const configuration = siteProjection ? model.configuration : Object.create(model.configuration, {
                children: {value: Object.values(model.configuration.children).filter(type => !type.main_home_form$ ||
                    [...type.sites$].some(site => site.value$ === model.app_site.app$))}
            });
            const manager = new api.RuntimeForm(api.app_manager, {classes$: [configuration],
                application_context$: {init$: {requested_user$: "", name: "Demo member", email: "1@localhost", application_sites: []}}});
            await manager.when_initialized_$();
            for (const accept of [false, true]) {
                const pending = click(form, "NestedEdit$");
                const child = Array.from(api.gAllOpenForms).find(candidate => candidate.owner_form_$ === form);
                assert.ok(child, "The command must open an owned properties form");
                await child.when_initialized_$();
                child.parameters$.main$.reviewer$ = "Lee";
                assert.equal(form.review$.reviewer$, "Sam");
                if (accept) await child.accept_$();
                else await child.request_close_$(undefined, {discard_changes$: true});
                await pending;
                assert.equal(form.review$.reviewer$, accept ? "Lee" : "Sam");
            }
            manager.close$(undefined, {skip_before_close$: true});
            assert.equal(form.proposal$.metadata_$, model.demo_feat_ui_step);
            await click(form, "Link$");
            assert.equal(form.proposal$.metadata_$, model.demo_feat_ui_link);
            await click(form, "Draft$");
            assert.equal(form.proposal$.metadata_$, model.demo_feat_ui_step);
            assert.equal(form.target$.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            form.target$ = model.demo_attachment_owner.adjust_value$(null);
            form.doRender_$();
            assert.equal(items.Identity$.title$, "No related record");
            assert.equal(form.kind$.ref_guid_$, model.demo_sku_kind.ingredient$.ref_guid_$);
            assert.ok(items.Item$.bound_path_$("data_path$"));
            assert.equal(form.filtered_owner$?.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            assert.equal(form.cascade_lines$.length, 2);
            assert.equal(form.cascade_lines$.firstRow.cleared_sku$.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            assert.equal(form.cascade_lines$.firstRow.kept_sku$.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            // Confirming the same kind keeps dependent rows; changing kind clears the Clear column and union owner while preserving DontChange.
            form.notify_interactive_change_$(items.ItemKind$, false);
            assert.equal(form.filtered_owner$?.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            assert.equal(form.cascade_lines$.firstRow.cleared_sku$.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            form.kind$ = model.demo_sku_kind.getRef$(model.demo_sku_kind.product$.ref_guid_$);
            form.notify_interactive_change_$(items.ItemKind$, true);
            assert.equal(form.filtered_owner$, null);
            assert.equal(form.cascade_lines$.firstRow.cleared_sku$, model.demo_sku.empty_value_$);
            assert.equal(form.cascade_lines$.lastRow.cleared_sku$, model.demo_sku.empty_value_$);
            assert.equal(form.cascade_lines$.firstRow.kept_sku$.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            assert.notEqual(items.GroupedColumnsDone$.visible$, false);
            await click(form, "Toggle$");
            assert.equal(items.GroupedColumnsDone$.visible$, false);
            await click(form, "Toggle$");
            assert.equal(items.GroupedColumnsDone$.visible$, true);
            break;
        }
        case "demo_feat_ui_reactive": {
            items.DispatchNote$.data_path$ = "Ready for the night shift";
            assert.equal(items.Handoff$.data_path$, form.note$);
            assert.equal(items.Note$.data_path$, "Ready for the night shift");
            const mobile = form.releases$.firstRow, portal = mobile.nextRow, pilot = portal.nextRow;
            assert.equal(items.Releases$.data_path$, form.releases$);
            items.Releases$.current_row$ = mobile;
            assert.equal(items.Workstreams$.data_path$, mobile.workstreams$);
            items.Workstreams$.current_row$ = mobile.workstreams$.firstRow;
            assert.equal(items.Acceptance$.data_path$, mobile.workstreams$.firstRow.checks$);
            items.Acceptance$.current_row$ = items.Acceptance$.data_path$.firstRow;
            items.CheckEditor$.data_path$ = "Scan a damaged carton";
            items.DoneEditor$.data_path$ = false;
            assert.equal(mobile.workstreams$.firstRow.checks$.firstRow.summary$, "Scan a damaged carton");
            assert.equal(mobile.workstreams$.firstRow.checks$.firstRow.done$, false);
            items.Releases$.current_row$ = portal;
            assert.equal(items.Workstreams$.data_path$, portal.workstreams$);
            assert.equal(items.Workstreams$.has_current_data_$, false, "Rows from a different collection cannot drive the details");
            items.Workstreams$.current_row$ = portal.workstreams$.firstRow;
            assert.equal(items.Acceptance$.data_path$, portal.workstreams$.firstRow.checks$);
            assert.equal(items.Acceptance$.has_current_data_$, false);
            assert.equal(items.Acceptance$.data_path$.firstRow.summary$, "Find last month's order");
            items.Releases$.current_row$ = pilot;
            assert.equal(items.Workstreams$.data_path$.length, 0);
            assert.equal(items.CheckColumn$.visible$, false);
            assert.match(items.MenuStatus$.title$, /0 of 2/);
            await click(form, "Complete$");
            form.doRender_$();
            assert.match(items.MenuStatus$.title$, /2 of 2/);
            form.reviewed$ = false;
            form.doRender_$();
            assert.match(items.MenuStatus$.title$, /1 of 2/);
            await click(form, "Next$");
            assert.equal(items.Pages$.current_page$, items.Preview$);
            assert.ok(items.Readback$.read_only$);
            await click(form, "Urgent$");
            assert.equal(form.priority$, "Urgent");
            form.doRender_$();
            assert.equal(items.Urgent$.check$, true);
            assert.equal(items.Normal$.check$, false);
            await click(form, "ToggleReview$");
            form.doRender_$();
            assert.equal(items.ToggleReview$.check$, true);
            assert.match(items.MenuStatus$.title$, /2 of 2/);
            await click(form, "Reset$");
            assert.equal(form.priority$, "Normal");
            form.doRender_$();
            assert.equal(items.Normal$.check$, true);
            assert.equal(items.Urgent$.check$, false);
            break;
        }
        case "demo_feat_stock_turnovers": {
            assert.equal(form.scope$, "public");
            assert.equal(form.grain$, "month");
            assert.ok(Array.isArray(items.Bounds$.formatted_title$) && items.Bounds$.formatted_title$.length >= 4);
            const param = (view, name) => [...view.parameters$.items$].find(entry => entry.parameter$.name$ === name);
            assert.equal(param(form.statement$, "warehouses").value_list$.length, 2);
            assert.equal(param(form.statement$, "begin").use$, true);
            assert.equal(param(form.statement$, "end").use$, true);
            form.scope$ = "empty";
            form.grain$ = "recorder";
            form.doRender_$();
            assert.equal(param(form.statement$, "warehouses").value_list$.length, 0);
            assert.equal(items.DynRecorderCol$.visible$, true);
            form.grain$ = "none";
            form.doRender_$();
            assert.equal(items.DynRecorderCol$.visible$, false);
            assert.equal(items.DynPeriodCol$.visible$, false);
            break;
        }
        case "demo_feat_erp_controls": {
            assert.equal(form.pricing_mode$, "net");
            assert.equal(form.adjustment$, -12.5);
            assert.equal(form.lines$.length, 6);
            assert.ok(Array.isArray(items.Summary$.formatted_title$) && items.Summary$.formatted_title$.length >= 4);
            assert.equal(items.Comment$.input_hint$, "Appears on focus without overlapping the inside title");
            assert.equal(items.Secret$.password_mode$, true);
            assert.equal(items.Adjustment$.mark_negatives$, true);
            assert.equal(form.correlation_id$, "00000000-0000-0000-0000-000000000000");
            await click(form, "GenerateUuid$");
            form.doRender_$();
            assert.notEqual(form.correlation_id$, "00000000-0000-0000-0000-000000000000");
            assert.match(form.correlation_id$, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
            assert.equal(form.any_catalog$?.ref_guid_$, model.demo_sku.oats$.ref_guid_$);
            break;
        }
        case "demo_feat_grouping": {
            if (siteProjection) assert.equal(model.demo_sku.characteristics_binding_$, undefined);
            else assert.equal(model.demo_sku.characteristics_binding_$().applicability_$.membership_catalog$, model.demo_sku_kind_property);
            assert.ok(model.demo_sku.characteristic_columns$);
            assert.equal(model.demo_sku_kind_property.fields_$.property$.value_type$, model.demo_sku_property);
            assert.equal(items.Records$.data_path$.main_table$, model.demo_sku);
            // Header rendering materializes an empty sorting list while a grouping request is in flight.
            const view = items.Records$;
            const request = JSON.stringify(view.request_payload_$);
            // The SKU exercise already has an active settings row for its item-only filter.
            const order = view.data_path$.settings$.firstRow.order$;
            order.items$.addLast();
            order.items$.clear();
            assert.equal(JSON.stringify(view.request_payload_$), request, "Empty sorting must not discard the pending group response");
            order.items$.addLast({order_item$: {use$: true, field$: {path$: [api.metadataFieldId$(model.demo_sku.fields_$.description$)]}}});
            assert.notEqual(JSON.stringify(view.request_payload_$), request, "An actual sort change must invalidate the pending response");
            break;
        }
    }
}

async function checkSite(prefix, expected, isGallerySite) {
    const api = await loadConfiguration(prefix);
    const {model, md_form} = api;
    const featureTypes = Object.values(model.configuration.children)
        .filter(type => type.prototype instanceof md_form && type.name.startsWith("demo_feat_") && !type.name.includes("$"));
    assert.deepEqual(featureTypes.map(type => type.name).sort(), isGallerySite ? expected : [], prefix + " gallery route registration");
    if (!isGallerySite) return [];
    const stamp = api.sys_timestamp.adjust_value$("2025-01-06T09:00:00.123Z");
    const timestampCell = api.tableCellText$(stamp, api.sys_timestamp, "period$");
    assert.match(timestampCell, /2025/);
    assert.match(timestampCell, /09:00:00\.123/);
    assert.doesNotMatch(timestampCell, /T09|Z$/);
    assert.equal(api.sys_timestamp.format_value_$(stamp), "2025-01-06T09:00:00.123Z", "Retain the timestamp wire/editor format");
    assert.equal(api.tableCellText$(2045, api.sys_integer, "code$"), "2045");
    assert.equal(api.tableCellText$(2045, api.sys_integer, "quantity$"), api.sys_integer.format_value_$(2045));
    const routeNames = new Set(), codes = new Set(), sections = new Set(), routes = [], failures = [];
    for (const type of featureTypes.sort((a, b) => a.name.localeCompare(b.name))) {
        try {
            const route = api.materializedRoutePath$(type);
            assert.match(route, /^[a-z][a-z0-9-]*$/);
            assert.ok(!routeNames.has(route) && !codes.has(type.code$), "Duplicate route or metadata code");
            routeNames.add(route);
            codes.add(type.code$);
            assert.equal(type.include_in_interface$, api.sys_include_in_interface.yes$);
            if (type.name === "demo_feat_index") {
                assert.equal(route, "demo-features");
                assert.equal(type.sub_system$, model.demo_subsystems.features$);
            } else {
                assert.equal(type.sub_system$.parent$, model.demo_subsystems.features$);
                assert.ok(type.sub_system$.navigation_text$ && type.navigation_text$);
                sections.add(type.sub_system$);
            }
            const form = await collect(api, type);
            const items = Object.values(form.items$);
            const guide = form.items$.ReuseGuide$;
            assert.ok(items.some(item => item !== guide && typeof item.title$ === "string" && item.title$.length >= 35), "Missing exercise instructions");
            assert.ok(items.some(item => item.command$?.action$ || item.bound_path_$?.("data_path$") || item.data_path$ || item.link$), "Missing exercise control");
            if (type.name === "demo_feat_index") {
                const links = items.map(item => item.link$).filter(link => typeof link === "string" && link.startsWith("/"));
                const paths = new Set(links.map(link => new URL(link, "http://fixture.invalid").pathname));
                const chartLinks = links.map(link => new URL(link, "http://fixture.invalid"))
                    .filter(url => url.pathname === "/sales-margin" && url.searchParams.get("skdVariant") === "WarehouseChart");
                assert.equal(chartLinks.length, 1, "The interactive chart tile opens the warehouse variant directly");
                assert.equal(chartLinks[0].pathname, "/" + api.materializedRoutePath$(model.demo_sales_analysis));
                if (prefix === template) {
                    const schema = model.demo_sales_analysis.schema_json$();
                    const variant = schema.variants.find(v => v.name === chartLinks[0].searchParams.get("skdVariant"));
                    assert.equal(variant.settings.chartConfig.chartType, "bar");
                    assert.equal(variant.settings.chartConfig.pointField, "warehouse$");
                    assert.deepEqual([...variant.settings.chartConfig.valueFields], ["revenue$", "margin$"]);
                }
                for (const feature of featureTypes.filter(other => other !== type)) {
                    assert.ok(paths.has("/" + api.materializedRoutePath$(feature)), "Missing guide link for " + feature.name);
                }
                for (const route of ["/sku-stock", "/items", "/goods-receipts", "/attachments", "/api/sites/public/4/home"]) {
                    assert.ok(paths.has(route), "Missing warehouse link " + route);
                }
            } else {
                const guideGroups = items.filter(item => item.title$ === "Guide & source");
                assert.equal(guideGroups.length, 1, "One guide per example");
                assert.equal(guideGroups[0].collapsed$, true);
                assert.ok(guide?.markdown$);
                assert.ok(guide.title$.includes("Loading source excerpt"));
                guideGroups[0].collapsed$ = false;
                form.doRender_$();
                await new Promise(resolve => setTimeout(resolve, 0));
                assert.ok(!guide.title$.includes("Loading source excerpt"), "Opening a guide loads its source");

                for (const heading of ["What it proves", "Try it in 15 seconds", "Under the hood", "PostgreSQL & runtime contract"]) {
                    assert.ok(guide.title$.includes("### " + heading), "Missing guide section " + heading);
                }
                const snippet = /\x60{3}(?:tsx|sql)\n([\s\S]*?)\n\x60{3}/.exec(guide.title$)?.[1];
                assert.ok(snippet && snippet.split("\n").length >= 6 && snippet.split("\n").length <= 12, "Source excerpt is 6–12 lines");
                const file = /Source file in the demo template · \x60([^\x60]+)\x60/.exec(guide.title$)?.[1];
                assert.ok(file && !file.includes(".."), "Source location");
                const source = await readFile(path.join(root, template, file), "utf8");
                assert.ok(source.replace(/\s+/g, " ").includes(snippet.replace(/\s+/g, " ").trim()), "Excerpt matches authored source " + file);
            }
            await exercise(type.name, form, api, prefix !== template);
            routes.push({name: type.name, route, title: type.description$, section: type.sub_system$.description$, code: type.code$});
        } catch (error) {
            failures.push(type.name + ": " + error.message);
        }
    }
    assert.equal(expected.length, 18, "One guide and seventeen working showcases");
    assert.equal(sections.size, 6, "All six guide sections contain an exercise");
    assert.equal(failures.length, 0, prefix + "\n" + failures.join("\n"));
    return routes;
}

const sources = await readdir(path.join(root, template, "forms"));
const expected = sources.filter(file => /^demo_feat_[^$]+\.tsx$/.test(file)).map(file => file.slice(0, -4)).sort();
assert.ok(expected.includes("demo_feat_index") && expected.includes("demo_feat_ui_text"));
const canonical = await checkSite(template, expected, true);
const app = await checkSite(template + "/sites/app$", expected, true);
assert.deepEqual(app, canonical, "The published application exposes the same exercises as the authored configuration");
await checkSite(template + "/sites/integration$", expected, false);
console.log(`Feature gallery passed · ${canonical.length} routed forms in canonical and app · seventeen showcases in six sections · integration isolated`);
