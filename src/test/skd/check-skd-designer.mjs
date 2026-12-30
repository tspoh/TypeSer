/**
 * SKDI-08c: End-to-end SKD Report Designer lifecycle test against real PostgreSQL 19432.
 *
 * Exercises the EXACT `SkdDesignerDraft$` and `checkSkdDesignerEntry$` exported from
 * `src/platform/configurator/skd-report-editor.tsx` together with the real
 * `SkdDescribeController$` and `mergeDescribedFields$` / `applyConfirmedMapping$`.
 */

import assert from "node:assert/strict"
import crypto from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build } from "rolldown"
import { loadSkdStand, runSkdSql } from "./skd-stand.mjs"

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const stand = loadSkdStand()
const schema = `skd_designer_test_${crypto.randomBytes(4).toString("hex")}`
const dbaUserId = "00000000-0000-4000-8000-000000000001"

function sha256(filePath) {
    return crypto.createHash("sha256").update(readFileSync(filePath)).digest("hex")
}

async function loadDesignerModule() {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skd-designer-mod-"))
    const bundlePath = path.join(tmp, "skd-report-editor.mjs")
    const entryPath = path.join(ROOT, "src/platform/configurator/skd-report-editor.tsx")

    // Stub the UI only. The settings composer imports real query metadata, types and globals.
    const stubPlugin = {
        name: "skd-designer-ui-stubs",
        resolveId(id) {
            if (
                id === "react/jsx-runtime"
                || id === "react"
                || id === "src/platform/query/list-options"
                || id.endsWith(".css")
                || id.startsWith("src/platform/ui/")
            ) {
                return `\0stub:${id}`
            }
            return null
        },
        load(id) {
            if (!id.startsWith("\0stub:")) return null
            const orig = id.slice("\0stub:".length)
            if (orig === "react/jsx-runtime") {
                return `export const jsx = () => null; export const jsxs = () => null; export const Fragment = Symbol("Fragment");`
            }
            if (orig === "react") {
                return `export function useState(init) { return [typeof init === "function" ? init() : init, () => {}]; } export default {};`
            }
            if (orig === "src/platform/query/list-options") {
                return `export class AppearancePanel {}`
            }
            if (orig.endsWith(".css")) {
                return `export default {};`
            }
            if (orig === "src/platform/ui/model/ui-enums") {
                return `export const ui_enum_child_form_items_group = { always_horizontal$: 1, vertical$: 2 };`
            }
            if (orig === "src/platform/ui/model/ui-items") {
                const names = [
                    "sys_ui_f_button",
                    "sys_ui_f_field_check_box",
                    "sys_ui_f_field_input",
                    "sys_ui_f_field_label",
                    "sys_ui_f_group_command_bar",
                    "sys_ui_f_group_page",
                    "sys_ui_f_group_pages",
                    "sys_ui_f_group_usual",
                ]
                return names.map(n => `export class ${n} {}`).join("\n")
                    + `\nexport class sys_ui_form_command { static adjust_value$(v) { return v; } }\n`
            }
            if (orig === "src/platform/ui/form/standard-object-actions") {
                return `export async function withObjectCommandErrors$(_owner, fn) { return await fn(); }`
            }
            return `export default {};`
        },
    }

    try {
        await build({
            input: entryPath,
            resolve: {alias: {src: path.join(ROOT, "src")}},
            output: { file: bundlePath, format: "esm" },
            plugins: [stubPlugin],
            logLevel: "silent",
        })
        const mod = await import(pathToFileURL(bundlePath).href)
        return { mod, cleanup: () => rmSync(tmp, { recursive: true, force: true }) }
    } catch (err) {
        rmSync(tmp, { recursive: true, force: true })
        throw err
    }
}

function extractDynamicQueryOriginsSql() {
    const src = readFileSync(path.join(ROOT, "src/sql/runtime/1600-mode-dba.sql"), "utf8")
    const start = src.indexOf("CREATE OR REPLACE FUNCTION a_dynamic_query_origins(")
    assert(start !== -1, "Could not locate a_dynamic_query_origins in 1600-mode-dba.sql")
    const endMarker = "$query_origins$;"
    const end = src.indexOf(endMarker, start)
    assert(end !== -1, "Could not locate end of a_dynamic_query_origins")
    return src.slice(start, end + endMarker.length)
}

function setupSchema() {
    runSkdSql(`CREATE SCHEMA "${schema}";`, { t: stand })
    const bootstrapSql = `
CREATE DOMAIN a_auth_user_uuid AS uuid CHECK (RIGHT(VALUE::text, 4) = '0001' OR RIGHT(VALUE::text, 4) = '0002');
CREATE DOMAIN a_site_ref AS uuid;
CREATE TYPE a_request_mode_enum AS ENUM ('www','auth','dba','dev','corp');
CREATE TYPE a_t_typ AS ENUM ('d','f','u','s','c','r','t');
CREATE TYPE a_type_typ AS ENUM ('md_boolean','md_number','md_string','md_temporal','md_ref_union','md_scalar_ref_union','md_memory_object','md_site','md_catalog','md_document','md_enum','md_characteristic_type_plan','md_settings','md_info_register','md_accumulation_register','md_turnover_register','md_blob','md_independent_info_register','md_exchange_plan','md_chart_of_accounts','md_accounting_register');
CREATE TYPE a_attr_typ AS ENUM ('s','a','e','t','d','i','r','q');
CREATE TYPE a_ctx AS (
    is_debug boolean,
    proc text,
    request_mode a_request_mode_enum,
    email text,
    current_user_ref a_auth_user_uuid,
    real_user_ref a_auth_user_uuid,
    site a_site_ref,
    dispatch_target text,
    request_id uuid,
    session_id uuid,
    client_ip inet
);
CREATE TYPE a_result AS (
    failed boolean,
    msg text[],
    user_substitution_allowed boolean
);

CREATE TABLE a_runtime_publication (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    pg_version bigint NOT NULL CHECK (pg_version > 0)
);
INSERT INTO a_runtime_publication (singleton, pg_version) VALUES (true, 1);

CREATE TABLE a_skd_report_store (
    report_code text PRIMARY KEY,
    pg_version bigint NOT NULL,
    dto jsonb NOT NULL
);

CREATE OR REPLACE FUNCTION a_configuration_is_published() RETURNS boolean
LANGUAGE sql STABLE
RETURN EXISTS (SELECT 1 FROM a_runtime_publication WHERE singleton AND pg_version > 0);

CREATE TABLE a_auth_user (
    id a_auth_user_uuid PRIMARY KEY,
    email text NOT NULL,
    dba boolean NOT NULL DEFAULT false
);
INSERT INTO a_auth_user (id, email, dba) VALUES ('${dbaUserId}', 'dba@localhost', true);

CREATE TABLE a_type_map (
    t_typ a_t_typ NOT NULL,
    typ a_type_typ NOT NULL,
    id text PRIMARY KEY,
    type_name text NOT NULL UNIQUE,
    pg_object_kind text NOT NULL,
    type_oid oid UNIQUE,
    class_oid oid,
    reference_type_ids text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE a_type_field_map (
    owner_t_typ a_t_typ NOT NULL,
    owner_typ a_type_typ NOT NULL,
    owner_id text NOT NULL,
    owner_name text NOT NULL,
    field_typ a_attr_typ NOT NULL,
    field_id text NOT NULL,
    field_name text NOT NULL,
    field_type_id text NOT NULL,
    pg_object_kind text NOT NULL,
    attnum smallint NOT NULL,
    PRIMARY KEY (owner_id, field_id)
);

CREATE DOMAIN d_ref_warehouse AS uuid;

CREATE TABLE cat_warehouse (
    ref$ d_ref_warehouse PRIMARY KEY,
    code$ varchar(20) NOT NULL,
    name$ text NOT NULL
);

CREATE TABLE doc_stock_move (
    ref$ uuid PRIMARY KEY,
    operation$ text NOT NULL,
    warehouse$ d_ref_warehouse NOT NULL,
    amount$ numeric(15,2) NOT NULL,
    qty$ numeric(12,3) NOT NULL,
    posted_at$ date NOT NULL
);

INSERT INTO a_type_map (t_typ, typ, id, type_name, pg_object_kind, type_oid, class_oid, reference_type_ids)
VALUES
    ('r', 'md_catalog', '00a1', 'd_ref_warehouse', 'domain',
     to_regtype(format('%I.d_ref_warehouse', current_schema())),
     to_regclass(format('%I.cat_warehouse', current_schema())),
     ARRAY['00a1']),
    ('f', 'md_document', '00b1', 'doc_stock_move', 'table',
     NULL,
     to_regclass(format('%I.doc_stock_move', current_schema())),
     ARRAY[]::text[]),
    ('u', 'md_number', '0004', 'numeric', 'domain',
     'pg_catalog.numeric'::regtype,
     NULL,
     ARRAY[]::text[]),
    ('u', 'md_string', '0003', 'text', 'domain',
     'pg_catalog.text'::regtype,
     NULL,
     ARRAY[]::text[]);

INSERT INTO a_type_field_map (owner_t_typ, owner_typ, owner_id, owner_name, field_typ, field_id, field_name, field_type_id, pg_object_kind, attnum)
VALUES
    ('r', 'md_catalog', '00a1', 'cat_warehouse', 's', '01', 'code$', '0003', 'table', 2),
    ('r', 'md_catalog', '00a1', 'cat_warehouse', 's', '02', 'name$', '0003', 'table', 3),
    ('f', 'md_document', '00b1', 'doc_stock_move', 's', '01', 'operation$', '0003', 'table', 2),
    ('f', 'md_document', '00b1', 'doc_stock_move', 'r', '02', 'warehouse$', '00a1', 'table', 3),
    ('f', 'md_document', '00b1', 'doc_stock_move', 's', '03', 'amount$', '0004', 'table', 4),
    ('f', 'md_document', '00b1', 'doc_stock_move', 's', '04', 'qty$', '0004', 'table', 5);

${extractDynamicQueryOriginsSql()}
`
    runSkdSql(bootstrapSql, { schema, t: stand })
    runSkdSql(readFileSync(path.join(ROOT, "src/sql/runtime/4900-skd-describe.sql"), "utf8"), { schema, t: stand })
}

function getPgVersion() {
    return Number(runSkdSql("SELECT pg_version FROM a_runtime_publication WHERE singleton;", { schema, t: stand }))
}

function setPgVersion(nextVersion) {
    runSkdSql(`UPDATE a_runtime_publication SET pg_version = ${nextVersion} WHERE singleton;`, { schema, t: stand })
}

function saveReportToPg(dto, nextVersion) {
    const jsonLit = JSON.stringify({ ...dto, pgVersion: nextVersion }).replace(/'/g, "''")
    const codeLit = dto.reportCode.replace(/'/g, "''")
    runSkdSql(`
        UPDATE a_runtime_publication SET pg_version = ${nextVersion} WHERE singleton;
        INSERT INTO a_skd_report_store (report_code, pg_version, dto)
        VALUES ('${codeLit}', ${nextVersion}, '${jsonLit}'::jsonb)
        ON CONFLICT (report_code) DO UPDATE SET pg_version = EXCLUDED.pg_version, dto = EXCLUDED.dto;
    `, { schema, t: stand })
}

function loadReportFromPg(reportCode) {
    const codeLit = reportCode.replace(/'/g, "''")
    const raw = runSkdSql(`SELECT dto::text FROM a_skd_report_store WHERE report_code = '${codeLit}';`, { schema, t: stand })
    return raw ? JSON.parse(raw) : null
}

function createPgTransport(stats) {
    return async request => {
        stats.calls += 1
        const jsonLiteral = JSON.stringify(request).replace(/'/g, "''")
        const sql = `
DO $call$
DECLARE
    v_ctx a_ctx;
    v_res a_result;
    v_out jsonb := '{}'::jsonb;
BEGIN
    v_ctx.is_debug := false;
    v_ctx.proc := 'skd-describe';
    v_ctx.request_mode := 'dba';
    v_ctx.email := 'test@localhost';
    v_ctx.current_user_ref := '${dbaUserId}'::a_auth_user_uuid;
    v_ctx.real_user_ref := '${dbaUserId}'::a_auth_user_uuid;
    v_res.failed := false;
    v_res.msg := ARRAY[]::text[];
    v_res.user_substitution_allowed := false;
    CALL a_call_dba_skd_describe(v_ctx, v_res, '${jsonLiteral}'::jsonb, v_out);
    PERFORM set_config('skd.last_out', v_out::text, false);
END;
$call$;
SELECT current_setting('skd.last_out');
`
        const raw = runSkdSql(sql, { schema, t: stand })
        return JSON.parse(raw)
    }
}

function makeBaseDto(pgVersion = 1) {
    return {
        reportCode: "rep_stock_balance",
        reportName: "Stock Balance Report",
        pgVersion,
        queryLanguage: "sql",
        queryText: "SELECT warehouse$, amount$ FROM doc_stock_move",
        autoFill: true,
        useQueryGroupIfPossible: true,
        recordKeyFields: ["warehouse$"],
        fields: [
            {
                logicalId: 10,
                field: "warehouse$",
                dataPath: "Store.Warehouse",
                title: "Store Warehouse",
                valueType: "d_ref_warehouse",
                scalarKind: "ref",
                ordinal: 1,
                origin: { sourceAlias: "warehouse$", sourceTypeId: "00b1", sourceField: "warehouse$" },
                role: { dimension: true },
                folder: "Dimensions",
                restrictions: { field: false, condition: false, order: false, group: false },
            },
            {
                logicalId: 20,
                field: "amount$",
                dataPath: "Movement.Amount",
                title: "Movement Amount",
                valueType: "numeric",
                scalarKind: "decimal",
                ordinal: 2,
                precision: 15,
                scale: 2,
                origin: { sourceAlias: "amount$", sourceTypeId: "00b1", sourceField: "amount$" },
                role: null,
                folder: "Measures",
                restrictions: { field: false, condition: true, order: false, group: true },
            },
        ],
        folders: [
            { title: "Dimensions", dataPath: "Dimensions" },
            { title: "Measures", dataPath: "Measures" },
        ],
        parameters: [
            {
                name: "start_date",
                title: "Start date",
                valueType: "date",
                scalarKind: "date",
                defaultValue: "2026-01-01",
                required: true,
                use: "always",
            },
        ],
        totalFields: [
            { dataPath: "Movement.Amount", expression: "Sum(Movement.Amount)", groups: ["Store.Warehouse"] },
        ],
        variants: [
            {
                name: "Default",
                presentation: "By Warehouse",
                structure: [
                    {
                        id: "g1",
                        name: "WarehouseGroup",
                        kind: "group",
                        groupFields: ["Store.Warehouse"],
                        detailMode: "aggregated",
                        selection: ["Store.Warehouse", "Movement.Amount"],
                        filter: [],
                        order: [{ field: "Store.Warehouse", direction: "asc", use: true }],
                        outputParameters: [],
                        conditionalAppearance: [],
                    },
                ],
                selection: ["Store.Warehouse", "Movement.Amount"],
                filter: [],
                order: [{ field: "Store.Warehouse", direction: "asc", use: true }],
                outputParameters: [],
                conditionalAppearance: [],
                resources: [{ field: "amount$", expression: "Sum(amount$)" }],
            },
            {
                name: "Summary",
                presentation: "Totals Only",
                structure: [
                    {
                        id: "t1",
                        name: "SummaryTable",
                        kind: "table",
                        groupFields: [],
                        selection: ["Movement.Amount"],
                        filter: [],
                        order: [],
                        outputParameters: [],
                        conditionalAppearance: [],
                        rows: [],
                        columns: [],
                    },
                ],
                selection: ["Store.Warehouse", "Movement.Amount"],
                filter: [{ field: "Movement.Amount", comparison: "gt", value: "0", use: true }],
                order: [],
                outputParameters: [],
                conditionalAppearance: [],
                resources: [{ field: "Movement.Amount", expression: "Sum(Movement.Amount)" }],
            },
        ],
        fixedSettings: {
            selection: ["Store.Warehouse"],
            filter: [{ field: "Store.Warehouse", comparison: "is_not_null", use: true, fromFixed: true }],
            order: [],
            parameters: ["start_date"],
            outputParameters: [],
            conditionalAppearance: [],
        },
        templates: [
            {
                name: "HeaderTpl",
                templateName: "tpl_stock_header",
                section: "Header",
                parameters: [
                    {
                        name: "WarehouseTitle",
                        expression: "Store.Warehouse",
                        isDetails: true,
                        detailsField: "warehouse$",
                        action: "open_value",
                        targetReport: null,
                        targetVariant: null,
                        required: false,
                    },
                ],
            },
        ],
        fieldTemplates: [{ field: "amount$", template: "HeaderTpl" }],
        groupTemplates: [{ groupName: "WarehouseGroup", groupFields: ["warehouse$"], template: "HeaderTpl", templateType: "footer" }],
        groupHeaderTemplates: [{ groupName: "WarehouseGroup", groupFields: ["warehouse$"], template: "HeaderTpl", templateType: "header" }],
        totalFieldsTemplates: [],
    }
}

async function main() {
    const { mod, cleanup: cleanupMod } = await loadDesignerModule()
    const { SkdDesignerDraft$, checkSkdDesignerEntry$ } = mod
    const fixtureDir = mkdtempSync(path.join(os.tmpdir(), "skd-designer-fix-"))
    const fixtureFile = path.join(fixtureDir, "rep_stock_balance.json")

    try {
        setupSchema()

        // Persist initial published base V=1
        const baseDto = makeBaseDto(1)
        saveReportToPg(baseDto, 1)
        writeFileSync(fixtureFile, JSON.stringify(baseDto, null, 2), "utf8")
        const initialFileHash = sha256(fixtureFile)
        const initialPgRow = JSON.stringify(loadReportFromPg("rep_stock_balance"))

        // -------------------------------------------------------------------
        // 1. Entry guard
        // -------------------------------------------------------------------
        const guardDirty = checkSkdDesignerEntry$(true, 1)
        assert.equal(guardDirty.ok, false)
        assert.equal(guardDirty.reason, "dirty_tree")

        const guardUnpub = checkSkdDesignerEntry$(false, 0)
        assert.equal(guardUnpub.ok, false)
        assert.equal(guardUnpub.reason, "unpublished_base")

        const guardNeg = checkSkdDesignerEntry$(false, -5)
        assert.equal(guardNeg.ok, false)
        assert.equal(guardNeg.reason, "unpublished_base")

        const guardOk = checkSkdDesignerEntry$(false, 1)
        assert.equal(guardOk.ok, true)
        console.log("PASS 1: Entry guard (dirty tree, V=0, V<0 blocked; clean V=1 allowed)")

        // -------------------------------------------------------------------
        // 2. Describe inside dirty dialog, add numeric field + param, reorder columns
        // -------------------------------------------------------------------
        const stats = { calls: 0 }
        const transport = createPgTransport(stats)
        const draft1 = new SkdDesignerDraft$(baseDto, {
            draftId: "designer-pass-1",
            expectedPgVersion: 1,
            transport,
        })

        // Dirty edits inside open dialog MUST NOT block Describe
        draft1.setQuery("SELECT amount$, qty$, warehouse$ FROM doc_stock_move WHERE qty$ > :min_qty")
        assert.equal(draft1.isDirty, true)
        draft1.upsertParameter({
            name: "min_qty",
            title: "Minimum Qty",
            valueType: "numeric",
            scalarKind: "decimal",
            defaultValue: "0",
            required: false,
        })

        const desc1 = await draft1.describe()
        assert.equal(desc1.reason, "ok")
        assert.equal(desc1.applied, true)
        assert.equal(desc1.stale, false)
        assert.equal(desc1.brokenLinks.length, 0, `Unexpected broken links: ${JSON.stringify(desc1.brokenLinks)}`)
        assert.equal(stats.calls, 1)

        // Unchanged queryHash skips PG round-trip
        const descUnchanged = await draft1.onTabSwitch()
        assert.equal(descUnchanged.reason, "unchanged")
        assert.equal(descUnchanged.skipped, true)
        assert.equal(stats.calls, 1, "Unchanged queryHash must not call PG again")

        // Surviving fields retain logicalId, manual dataPath, title, folder, restrictions, role
        const fields1 = draft1.fields
        const wh = fields1.find(f => f.field === "warehouse$")
        const amt = fields1.find(f => f.field === "amount$")
        const qty = fields1.find(f => f.field === "qty$")
        assert(wh && amt && qty, "Expected warehouse$, amount$, and new qty$ fields")
        assert.equal(wh.logicalId, 10)
        assert.equal(wh.dataPath, "Store.Warehouse")
        assert.equal(wh.title, "Store Warehouse")
        assert.equal(wh.folder, "Dimensions")
        assert.equal(wh.ordinal, 3, "Reordered warehouse$ should have ordinal 3")
        assert.deepEqual(wh.role, { dimension: true })
        assert.equal(amt.logicalId, 20)
        assert.equal(amt.dataPath, "Movement.Amount")
        assert.equal(amt.ordinal, 1, "Reordered amount$ should have ordinal 1")
        assert.deepEqual(amt.restrictions, { field: false, condition: true, order: false, group: true })
        assert.equal(qty.logicalId, 21, "New qty$ should get max(logicalId)+1 = 21")
        assert.equal(qty.scalarKind, "decimal")
        assert.equal(qty.ordinal, 2)

        // New numeric field is immediately usable in variant settings & resources
        draft1.addTotalField({ dataPath: "qty$", expression: "Sum(qty$)", groups: ["Store.Warehouse"] })
        draft1.updateVariant("Default", {
            selection: ["Store.Warehouse", "Movement.Amount", "qty$"],
            resources: [
                { field: "amount$", expression: "Sum(amount$)" },
                { field: "qty$", expression: "Sum(qty$)" },
            ],
        })
        assert.equal(draft1.brokenLinks.length, 0)
        console.log("PASS 2: Add numeric field & param, reorder columns, retain logicalId/dataPath/restrictions, skip unchanged hash")

        // -------------------------------------------------------------------
        // 3. Duplicate alias error + broken link detection on removal
        // -------------------------------------------------------------------
        // 3a. Real PG 19432 rejects duplicate aliases in view definition (42701)
        const dupSql = "SELECT warehouse$ AS dup$, amount$ AS dup$ FROM doc_stock_move"
        draft1.setQuery(dupSql)
        const descDupPg = await draft1.describe()
        assert.equal(descDupPg.reason, "error", "PG should reject duplicate alias view")
        assert.equal(draft1.stale, true, "Duplicate alias PG error must set stale=true")
        assert.equal(draft1.data.queryText, dupSql, "Duplicate alias error must preserve query text")
        assert.equal(draft1.validate().ok, false, "OK must be blocked on duplicate alias PG error")

        // 3b. Merge-level duplicate alias (when backend returns duplicate columns)
        const draftDupMerge = new SkdDesignerDraft$(baseDto, {
            draftId: "designer-dup-merge",
            expectedPgVersion: 1,
            transport: async req => ({
                draftId: req.draftId,
                seq: req.seq,
                queryHash: req.queryHash,
                pgVersion: 1,
                code: "ok",
                fields: [
                    {
                        ordinal: 1, name: "dup$", typeOid: 2950, typmod: -1, typeName: "d_ref_warehouse",
                        typeId: "00a1", isArray: false, precision: null, scale: null,
                        sourceTypeId: null, sourceField: null, availableAttributes: [], suggestedRoles: [],
                    },
                    {
                        ordinal: 2, name: "dup$", typeOid: 1700, typmod: -1, typeName: "numeric",
                        typeId: "0004", isArray: false, precision: 15, scale: 2,
                        sourceTypeId: null, sourceField: null, availableAttributes: [], suggestedRoles: [],
                    },
                ],
                detectedParameters: [],
                diagnostics: [],
                error: null,
            }),
        })
        draftDupMerge.setQuery(dupSql)
        const descDup = await draftDupMerge.describe()
        assert.equal(descDup.reason, "ok")
        assert(descDup.duplicateAliases.includes("dup$"), "Expected duplicate alias 'dup$'")
        assert(draftDupMerge.brokenLinks.some(b => b.reason === "duplicate_alias" && b.field === "dup$"))
        const valDup = draftDupMerge.validate()
        assert.equal(valDup.ok, false, "OK must be blocked on duplicate aliases")
        assert(valDup.errors.some(e => e.code === "duplicate_alias"))

        // Verify brokenLinks cover variant, total_field, fixed_setting, template when fields removed
        assert(draftDupMerge.brokenLinks.some(b => b.scope === "fixed_setting"), "Expected fixed_setting broken link")
        assert(draftDupMerge.brokenLinks.some(b => b.scope === "template"), "Expected template broken link")
        assert(draftDupMerge.brokenLinks.some(b => b.scope === "total_field"), "Expected total_field broken link")
        assert(draftDupMerge.brokenLinks.some(b => b.variant === "Default"), "Expected Default variant broken link")
        assert(draftDupMerge.brokenLinks.some(b => b.variant === "Summary"), "Expected Summary variant broken link")
        draftDupMerge.cancel()

        // 3c. Real PG 19432 field removal flags cross-scope brokenLinks
        const draftRemovePg = new SkdDesignerDraft$(baseDto, {
            draftId: "designer-remove-pg",
            expectedPgVersion: 1,
            transport,
        })
        draftRemovePg.setQuery("SELECT posted_at$ FROM doc_stock_move")
        assert.equal((await draftRemovePg.describe()).reason, "ok")
        assert(draftRemovePg.brokenLinks.some(b => b.scope === "fixed_setting"))
        assert(draftRemovePg.brokenLinks.some(b => b.scope === "template"))
        assert(draftRemovePg.brokenLinks.some(b => b.scope === "total_field"))
        assert(draftRemovePg.brokenLinks.some(b => b.variant === "Default"))
        assert(draftRemovePg.brokenLinks.some(b => b.variant === "Summary"))
        assert.equal(draftRemovePg.validate().ok, false)
        draftRemovePg.cancel()
        console.log("PASS 3: Duplicate alias error (PG + merge) & cross-scope brokenLinks detected; OK blocked")

        // -------------------------------------------------------------------
        // 4. Q3 syntax error preserves text & last valid fields, sets stale, blocks OK;
        //    Q4 recovery clears stale and allows OK
        // -------------------------------------------------------------------
        const fieldsBeforeQ3 = draft1.fields
        const badQuery = "SELECT warehouse$, FROMM doc_stock_move WHERE broken"
        draft1.setQuery(badQuery)
        const descQ3 = await draft1.onQueryBlur()
        assert.equal(descQ3.reason, "error")
        assert.equal(draft1.stale, true)
        assert.equal(draft1.data.queryText, badQuery, "Q3 must preserve user's edited query text")
        assert.deepEqual(draft1.fields, fieldsBeforeQ3, "Q3 must preserve last valid fields")
        const acceptQ3 = draft1.accept()
        assert.equal(acceptQ3.ok, false, "OK must be blocked while stale after Q3")
        assert(acceptQ3.validation.errors.some(e => e.code === "stale_describe"))

        // Q4 recovery
        draft1.setQuery("SELECT warehouse$, amount$, qty$ FROM doc_stock_move")
        const descQ4 = await draft1.describe()
        assert.equal(descQ4.reason, "ok")
        assert.equal(draft1.stale, false)
        assert.equal(draft1.duplicateAliases.length, 0)
        assert.equal(draft1.brokenLinks.length, 0, `Unexpected broken links after Q4: ${JSON.stringify(draft1.brokenLinks)}`)
        assert.equal(draft1.validate().ok, true, "OK should be allowed after Q4 recovery")
        console.log("PASS 4: Q3 syntax error preservation & stale block, Q4 recovery")

        // -------------------------------------------------------------------
        // 5. Cancel discards all edits completely (tree, file hash, PG version untouched)
        // -------------------------------------------------------------------
        const cancelRes = draft1.cancel()
        assert.equal(cancelRes.ok, false)
        assert.equal(cancelRes.cancelled, true)
        assert.deepEqual(cancelRes.snapshot, baseDto, "Cancel must return exact original snapshot")
        assert.equal(sha256(fixtureFile), initialFileHash, "Cancel must not touch fixture file")
        assert.equal(getPgVersion(), 1, "Cancel must not bump PG version")
        assert.equal(JSON.stringify(loadReportFromPg("rep_stock_balance")), initialPgRow, "Cancel must not modify PG store")
        console.log("PASS 5: Cancel leaves original DTO, fixture file hash, and PG state byte-identical")

        // -------------------------------------------------------------------
        // 6. Second pass: OK -> tree memory ONLY -> explicit publish V=1->2 -> reopen
        // -------------------------------------------------------------------
        const draft2 = new SkdDesignerDraft$(baseDto, {
            draftId: "designer-pass-2",
            expectedPgVersion: 1,
            transport,
        })
        draft2.setQuery("SELECT warehouse$, amount$, qty$ FROM doc_stock_move")
        assert.equal((await draft2.describe()).reason, "ok")
        draft2.updateField(21, { dataPath: "Movement.Qty", title: "Quantity", folder: "Measures" })
        draft2.addTotalField({ dataPath: "Movement.Qty", expression: "Sum(Movement.Qty)", groups: ["Store.Warehouse"] })
        draft2.updateVariant("Default", {
            selection: ["Store.Warehouse", "Movement.Amount", "Movement.Qty"],
            resources: [
                { field: "amount$", expression: "Sum(amount$)" },
                { field: "Movement.Qty", expression: "Sum(Movement.Qty)" },
            ],
        })
        draft2.addFieldTemplate({ field: "qty$", template: "HeaderTpl" })
        draft2.addTotalFieldsTemplate({
            groupName1: "WarehouseGroup",
            groupFields1: ["warehouse$"],
            templateType1: "footer",
            groupName2: "",
            groupFields2: [],
            templateType2: "overall_footer",
            template: "HeaderTpl",
        })

        // Accept applies ONLY to configurator tree memory
        const accepted = draft2.accept()
        assert.equal(accepted.ok, true, `Accept failed: ${JSON.stringify(accepted.validation.errors)}`)
        assert(accepted.dto)
        assert.equal(sha256(fixtureFile), initialFileHash, "OK must NOT write fixture file before explicit save")
        assert.equal(getPgVersion(), 1, "OK must NOT bump PG version before explicit save")
        assert.equal(JSON.stringify(loadReportFromPg("rep_stock_balance")), initialPgRow, "OK must NOT write PG before explicit save")

        // Simulated explicit Save & Publish: V 1 -> 2
        saveReportToPg(accepted.dto, 2)
        writeFileSync(fixtureFile, JSON.stringify({ ...accepted.dto, pgVersion: 2 }, null, 2), "utf8")
        assert.equal(getPgVersion(), 2)
        const reopened = loadReportFromPg("rep_stock_balance")
        assert.deepEqual(reopened, { ...accepted.dto, pgVersion: 2 }, "Reopened DTO must match published DTO exactly")
        assert.equal(reopened.variants.length, 2)
        assert.equal(reopened.fields.find(f => f.field === "warehouse$").logicalId, 10)
        assert.equal(reopened.fields.find(f => f.field === "amount$").logicalId, 20)
        assert.equal(reopened.fields.find(f => f.field === "qty$").logicalId, 21)
        assert.equal(reopened.fields.find(f => f.field === "qty$").dataPath, "Movement.Qty")
        assert.equal(reopened.fieldTemplates.length, 2)
        assert.equal(reopened.totalFieldsTemplates.length, 1)
        console.log("PASS 6: OK updates memory only; explicit publish bumps V=1->2; reopen matches byte-for-byte")

        // -------------------------------------------------------------------
        // 7. Version conflict detection (PG bumped 2 -> 3 behind open designer)
        // -------------------------------------------------------------------
        const draftConflict = new SkdDesignerDraft$(reopened, {
            draftId: "designer-conflict",
            expectedPgVersion: 2,
            transport,
        })
        setPgVersion(3)
        draftConflict.setQuery("SELECT warehouse$, amount$, qty$, posted_at$ FROM doc_stock_move")
        const conflictRes = await draftConflict.describe()
        assert.equal(conflictRes.reason, "version_conflict")
        assert.equal(draftConflict.stale, true)
        assert.deepEqual(draftConflict.conflict, { expectedPgVersion: 2, currentPgVersion: 3 })
        assert.equal(draftConflict.data.queryText, "SELECT warehouse$, amount$, qty$, posted_at$ FROM doc_stock_move")
        const acceptConflict = draftConflict.accept()
        assert.equal(acceptConflict.ok, false)
        assert(acceptConflict.validation.errors.some(e => e.code === "version_conflict"))
        draftConflict.cancel()
        console.log("PASS 7: Version conflict detected cleanly (expected=2, current=3) and OK blocked")

        // -------------------------------------------------------------------
        // 8. autoFill = false explicit candidate addition
        // -------------------------------------------------------------------
        const draftManual = new SkdDesignerDraft$({ ...reopened, pgVersion: 3, autoFill: false }, {
            draftId: "designer-manual-fill",
            expectedPgVersion: 3,
            transport,
        })
        draftManual.setQuery("SELECT warehouse$, amount$, qty$, posted_at$ FROM doc_stock_move")
        const manualDesc = await draftManual.describe()
        assert.equal(manualDesc.reason, "ok")
        assert(!draftManual.fields.some(f => f.field === "posted_at$"), "autoFill=false must not auto-add posted_at$")
        assert(draftManual.availableCandidates.some(c => c.name === "posted_at$"), "posted_at$ must appear in availableCandidates")
        const addedField = draftManual.addCandidate("posted_at$")
        assert.equal(addedField.logicalId, 22)
        assert(draftManual.fields.some(f => f.field === "posted_at$" && f.logicalId === 22))
        assert.equal(draftManual.availableCandidates.length, 0)
        assert.equal(draftManual.accept().ok, true)
        console.log("PASS 8: autoFill=false holds new columns in availableCandidates until explicitly added")

        // -------------------------------------------------------------------
        // 9. Ambiguous rename requires explicit confirmation
        // -------------------------------------------------------------------
        const ambigDto = makeBaseDto(3)
        ambigDto.fields.push({
            logicalId: 30,
            field: "amount_copy$",
            dataPath: "Movement.AmountCopy",
            title: "Amount Copy",
            valueType: "numeric",
            scalarKind: "decimal",
            ordinal: 3,
            precision: 15,
            scale: 2,
            origin: { sourceAlias: "amount_copy$", sourceTypeId: "00b1", sourceField: "amount$" },
            role: null,
        })
        // Replace both amount$ and amount_copy$ with a single renamed alias sharing origin 00b1::amount$
        const draftAmbig = new SkdDesignerDraft$(ambigDto, {
            draftId: "designer-ambig",
            expectedPgVersion: 3,
            transport: async req => ({
                draftId: req.draftId,
                seq: req.seq,
                queryHash: req.queryHash,
                pgVersion: 3,
                code: "ok",
                fields: [
                    {
                        ordinal: 1, name: "warehouse$", typeOid: 2950, typmod: -1, typeName: "d_ref_warehouse",
                        typeId: "00a1", isArray: false, precision: null, scale: null,
                        sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [], suggestedRoles: ["dimension"],
                    },
                    {
                        ordinal: 2, name: "amount_net$", typeOid: 1700, typmod: -1, typeName: "numeric",
                        typeId: "0004", isArray: false, precision: 15, scale: 2,
                        sourceTypeId: "00b1", sourceField: "amount$", availableAttributes: [], suggestedRoles: [],
                    },
                ],
                detectedParameters: [],
                diagnostics: [],
                error: null,
            }),
        })
        draftAmbig.setQuery("SELECT warehouse$, amount$ AS amount_net$ FROM doc_stock_move")
        const ambigDesc = await draftAmbig.describe()
        assert.equal(ambigDesc.reason, "ok")
        assert.equal(draftAmbig.pendingMappings.length, 1)
        assert.equal(draftAmbig.pendingMappings[0].reason, "ambiguous_origin")
        assert.equal(draftAmbig.pendingMappings[0].suggestedLogicalId, null)
        assert.deepEqual(draftAmbig.pendingMappings[0].candidateLogicalIds, [20, 30])
        assert.equal(draftAmbig.validate().ok, false, "Unconfirmed ambiguous mapping must block OK")
        assert(draftAmbig.validate().errors.some(e => e.code === "unconfirmed_mapping"))

        const mapped = draftAmbig.confirmMapping("amount_net$", 20)
        assert.equal(mapped.logicalId, 20)
        assert.equal(mapped.field, "amount_net$")
        assert.equal(mapped.dataPath, "Movement.Amount")
        assert.equal(draftAmbig.pendingMappings.length, 0)
        draftAmbig.cancel()
        console.log("PASS 9: Ambiguous rename requires explicit confirmation and preserves logicalId/dataPath")

        console.log("\nALL SKDI-08c CHECKS PASSED (9/9)")
    } finally {
        runSkdSql(`DROP SCHEMA IF EXISTS "${schema}" CASCADE;`, { t: stand })
        rmSync(fixtureDir, { recursive: true, force: true })
        cleanupMod()
    }
}

main().catch(err => {
    console.error("SKDI-08c FAILED:", err)
    process.exit(1)
})
