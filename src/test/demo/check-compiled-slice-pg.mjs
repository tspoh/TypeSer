import assert from "node:assert/strict"
import {execFileSync, spawnSync} from "node:child_process"
import {compileRegisterQuery$} from "../../platform/configurator/register-query-compiler.ts"
import {readLocalDevSettings} from "../../tooling/local-settings.ts"

// Verify real SQL emitted by compileRegisterQuery$ (with 1600-mode-dba.sql /*slice_columns*/
// physical pg_attribute substitution) on local PostgreSQL demo_typeser inside a rolled-back tx.
const settings = readLocalDevSettings()
const db = new URL(settings.TYPESER_DATABASE_URL.replace(/^jdbc:/, ""))
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(db.hostname), "Use a local dev database")
const dbName = decodeURIComponent(db.pathname.slice(1))
assert.equal(dbName, "typeser", "Target the local dev typeser database")

const pgEnv = {
    ...process.env,
    PGHOST: db.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: db.port || "5432",
    PGDATABASE: dbName,
    PGUSER: settings.TYPESER_DATABASE_USER,
    PGPASSWORD: settings.TYPESER_DATABASE_PASSWORD,
}
const psql = process.env.PSQL ?? "psql"

function queryJson(sql) {
    const out = execFileSync(psql, ["-XwqAt", "-v", "ON_ERROR_STOP=1", "-c", sql], {
        encoding: "utf8",
        windowsHide: true,
        env: {...pgEnv, PGOPTIONS: "-c default_transaction_read_only=on -c search_path=demo_typeser,pg_temp"},
    }).trim()
    return JSON.parse(out)
}

// Load real published register descriptors from demo_typeser metadata maps.
const descriptors = queryJson(`
SELECT jsonb_agg(jsonb_build_object(
    'id', tm.id,
    'name', tm.type_name,
    'kind', tm.typ::text,
    'periodicity', tm.register_periodicity,
    'attributes', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'name', fm.field_name,
            'kind', fm.field_typ::text,
            'typeName', fm.field_type_name,
            'typeId', fm.field_type_id
        ) ORDER BY fm.attnum)
          FROM a_type_field_map fm
         WHERE fm.owner_id = tm.id
    ), '[]'::jsonb)
) ORDER BY tm.id)
  FROM a_type_map tm
 WHERE tm.type_name IN (
     'demo_sku_minimum', 'demo_sku_minimum$slice_last',
     'demo_feat_tariff', 'demo_feat_tariff$slice_last'
 )
`)

const compiledMinimum = compileRegisterQuery$(
    "SELECT r.sku$, r.minimum$ FROM InformationRegister.demo_sku_minimum.SliceLast(&at, warehouse$ = &warehouse) AS r",
    "demo_typeser",
    [
        {name: "at", typeId: "1ffd1", typeName: "sys_timestamp", required: false},
        {name: "warehouse", typeId: "0d76", typeName: "demo_warehouse$_ref", required: true},
    ],
    descriptors,
)
const compiledTariff = compileRegisterQuery$(
    "SELECT r.warehouse$, r.rate$ FROM InformationRegister.demo_feat_tariff.SliceLast(&at) AS r",
    "demo_typeser",
    [{name: "at", typeId: "1ffd1", typeName: "sys_timestamp", required: false}],
    descriptors,
)

assert.equal(compiledMinimum.functions.length, 1, "Expected one compiled minimum slice_last")
assert.equal(compiledTariff.functions.length, 1, "Expected one compiled tariff slice_last")

const minFn = compiledMinimum.functions[0]
const tarFn = compiledTariff.functions[0]
for (const fn of [minFn, tarFn]) {
    assert.doesNotMatch(fn.sql, /jsonb_populate_record|to_jsonb/, "Compiled slice_last must not use JSON conversion")
    assert.match(fn.sql, /SELECT \/\*slice_columns\*\/ .* \/\*end_slice_columns\*\/ FROM /, "Expected slice_columns marker")
    assert.ok(fn.discriminatorName, "Expected query-shape discriminator")
}

const sqlLit = s => `'${String(s).replace(/'/g, "''")}'`

// Execute the real compiled DDL (applying the exact 1600-mode-dba.sql step 24.0 physical
// pg_attribute substitution), post two distinct dates, and verify both returned values and
// r1_runtime EXPLAIN plans for at = day1 vs at IS NULL, all inside a rolled-back transaction.
const pgScript = `
\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = demo_typeser, pg_temp;
SET LOCAL plpgsql.check_asserts = on;

DO $install_and_verify$
DECLARE
    ctx a_ctx;
    res a_result;
    reply jsonb;
    north uuid := (SELECT ref$ FROM demo_warehouse WHERE predefined_name$ = 'north$');
    carton uuid := (SELECT ref$ FROM demo_sku WHERE predefined_name$ = 'carton$');
    min_kind uuid := (SELECT ref$ FROM demo_stock_kind WHERE predefined_name$ = 'minimum$');
    day1 timestamp := timestamp '2097-06-11 15:30:00';
    day2 timestamp := timestamp '2097-06-12 15:30:00';
    doc demo_stock_document;
    line demo_stock_line;
    fn_spec record;
    fn_sql text;
    m_start integer;
    m_end integer;
    src_oid oid;
    src_typ a_type_typ;
    stg_oid oid;
    cols_sql text;
    val_num numeric;
    plan jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := a_runtime_site_ref(2::smallint);
    ctx.request_mode := 'corp';
    CALL a_set_user_context(ctx);

    -- Install discriminators and compiled functions using the exact 1600-mode-dba.sql substitution rule.
    FOR fn_spec IN
        SELECT * FROM (VALUES
            (${sqlLit(minFn.discriminatorName)}, ${sqlLit(minFn.sourceTypeId)}, ${sqlLit(minFn.sql)}, ${sqlLit(minFn.signature)}),
            (${sqlLit(tarFn.discriminatorName)}, ${sqlLit(tarFn.sourceTypeId)}, ${sqlLit(tarFn.sql)}, ${sqlLit(tarFn.signature)})
        ) AS t(dom_name, src_id, raw_sql, fn_sig)
    LOOP
        EXECUTE format('CREATE DOMAIN %I AS boolean CHECK (VALUE IS TRUE)', fn_spec.dom_name);
        EXECUTE format('GRANT USAGE ON TYPE %I TO r1_runtime', fn_spec.dom_name);

        fn_sql := fn_spec.raw_sql;
        m_start := strpos(fn_sql, 'SELECT /*slice_columns*/ ');
        ASSERT m_start > 0, 'Missing slice_columns marker';
        m_start := m_start + length('SELECT ');
        m_end := strpos(substr(fn_sql, m_start), ' /*end_slice_columns*/ FROM ');
        ASSERT m_end > 0, 'Missing end_slice_columns marker';
        m_end := m_start + m_end - 1;

        SELECT tm.class_oid, tm.typ INTO STRICT src_oid, src_typ
          FROM a_type_map tm WHERE tm.id = fn_spec.src_id AND tm.t_typ = 't';
        SELECT tm.class_oid INTO STRICT stg_oid
          FROM a_type_map tm WHERE tm.id = '4' || right(fn_spec.src_id, 4) AND tm.t_typ = 't';

        SELECT string_agg(
            CASE
                WHEN src_typ = 'md_info_register' AND a.attname = 'active$'
                THEN format('TRUE::%s AS %I', format_type(a.atttypid, a.atttypmod), a.attname)
                ELSE format('source.%I', a.attname)
            END,
            ', ' ORDER BY a.attnum
        ) INTO STRICT cols_sql
          FROM pg_attribute a
         WHERE a.attrelid = src_oid AND a.attnum > 0 AND NOT a.attisdropped;

        fn_sql := left(fn_sql, m_start - 1) || cols_sql || substr(fn_sql, m_end + length(' /*end_slice_columns*/'));
        EXECUTE fn_sql;
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO r1_runtime', fn_spec.fn_sig);
    END LOOP;

    -- Write two dates with distinct values on both registers.
    res := NULL; res.failed := false; reply := NULL;
    CALL a_call_json_info_register(ctx, res, '10da4', 'write', jsonb_build_array(
        jsonb_build_object('-13', '2097-06-11T00:00:00', '1', north::text, '2', 11),
        jsonb_build_object('-13', '2097-06-12T00:00:00', '1', north::text, '2', 22)
    ), '{}'::jsonb, reply);
    ASSERT NOT res.failed, format('Failed tariff write: %s', res.msg);

    doc := NULL; doc.kind$ := min_kind; doc.date$ := day1; doc.warehouse$ := north;
    doc.posted$ := true; doc.is_deleted$ := false;
    line.sku$ := carton; line.quantity$ := 7.5; doc.lines$ := ARRAY[line];
    res := NULL; res.failed := false;
    CALL a_call_save_obj(ctx, res, doc);
    ASSERT NOT res.failed, format('Failed minimum day1 post: %s', res.msg);

    doc := NULL; doc.kind$ := min_kind; doc.date$ := day2; doc.warehouse$ := north;
    doc.posted$ := true; doc.is_deleted$ := false;
    line.sku$ := carton; line.quantity$ := 12; doc.lines$ := ARRAY[line];
    res := NULL; res.failed := false;
    CALL a_call_save_obj(ctx, res, doc);
    ASSERT NOT res.failed, format('Failed minimum day2 post: %s', res.msg);

    -- Verify compiled functions under r1_runtime on both historical day1 and unbounded NULL.
    SET LOCAL ROLE r1_runtime;

    -- 1) Compiled demo_feat_tariff at day1 -> 11 (base only, no $slice_last, no Function Scan)
    EXECUTE format('SELECT rate$ FROM slice_last(NULL::demo_feat_tariff, $1::sys_timestamp, TRUE::%I) WHERE warehouse$ = $2',
        ${sqlLit(tarFn.discriminatorName)}) INTO STRICT val_num USING day1, north;
    ASSERT val_num = 11, format('Compiled tariff at day1 expected 11, got %s', val_num);

    EXECUTE format('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT rate$ FROM slice_last(NULL::demo_feat_tariff, $1::sys_timestamp, TRUE::%I) WHERE warehouse$ = $2',
        ${sqlLit(tarFn.discriminatorName)}) INTO plan USING day1, north;
    ASSERT NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n WHERE (n->>'Actual Loops')::numeric > 0)
       AND EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff")') n WHERE (n->>'Actual Loops')::numeric >= 1)
       AND NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff$slice_last")') n WHERE (n->>'Actual Loops')::numeric > 0),
        'Compiled historical tariff must inline onto base movements only';

    -- 2) Compiled demo_feat_tariff at NULL -> 22 ($slice_last only, no base, no Function Scan)
    EXECUTE format('SELECT rate$ FROM slice_last(NULL::demo_feat_tariff, NULL::sys_timestamp, TRUE::%I) WHERE warehouse$ = $1',
        ${sqlLit(tarFn.discriminatorName)}) INTO STRICT val_num USING north;
    ASSERT val_num = 22, format('Compiled tariff at NULL expected 22, got %s', val_num);

    EXECUTE format('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT rate$ FROM slice_last(NULL::demo_feat_tariff, NULL::sys_timestamp, TRUE::%I) WHERE warehouse$ = $1',
        ${sqlLit(tarFn.discriminatorName)}) INTO plan USING north;
    ASSERT NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n WHERE (n->>'Actual Loops')::numeric > 0)
       AND EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff$slice_last")') n WHERE (n->>'Actual Loops')::numeric = 1)
       AND NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_feat_tariff")') n WHERE (n->>'Actual Loops')::numeric > 0),
        'Compiled unbounded tariff must inline onto $slice_last only';

    -- 3) Compiled demo_sku_minimum at day1 -> 7.5 (base only, no $slice_last, no Function Scan)
    EXECUTE format('SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum, $1::sys_timestamp, $2::"demo_warehouse$_ref", TRUE::%I) WHERE sku$ = $3',
        ${sqlLit(minFn.discriminatorName)}) INTO STRICT val_num USING day1, north, carton;
    ASSERT val_num = 7.5, format('Compiled minimum at day1 expected 7.5, got %s', val_num);

    EXECUTE format('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum, $1::sys_timestamp, $2::"demo_warehouse$_ref", TRUE::%I) WHERE sku$ = $3',
        ${sqlLit(minFn.discriminatorName)}) INTO plan USING day1, north, carton;
    ASSERT NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n WHERE (n->>'Actual Loops')::numeric > 0)
       AND EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum")') n WHERE (n->>'Actual Loops')::numeric >= 1)
       AND NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n WHERE (n->>'Actual Loops')::numeric > 0),
        'Compiled historical minimum must inline onto base movements only';

    -- 4) Compiled demo_sku_minimum at NULL -> 12 ($slice_last only, no base, no Function Scan)
    EXECUTE format('SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum, NULL::sys_timestamp, $1::"demo_warehouse$_ref", TRUE::%I) WHERE sku$ = $2',
        ${sqlLit(minFn.discriminatorName)}) INTO STRICT val_num USING north, carton;
    ASSERT val_num = 12, format('Compiled minimum at NULL expected 12, got %s', val_num);

    EXECUTE format('EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) SELECT minimum$ FROM slice_last(NULL::demo_sku_minimum, NULL::sys_timestamp, $1::"demo_warehouse$_ref", TRUE::%I) WHERE sku$ = $2',
        ${sqlLit(minFn.discriminatorName)}) INTO plan USING north, carton;
    ASSERT NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Node Type" == "Function Scan")') n WHERE (n->>'Actual Loops')::numeric > 0)
       AND EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum$slice_last")') n WHERE (n->>'Actual Loops')::numeric = 1)
       AND NOT EXISTS (SELECT 1 FROM jsonb_path_query(plan, 'strict $.** ? (@."Relation Name" == "demo_sku_minimum")') n WHERE (n->>'Actual Loops')::numeric > 0),
        'Compiled unbounded minimum must inline onto $slice_last only';

    RESET ROLE;
END $install_and_verify$;

ROLLBACK;
`

const run = spawnSync(psql, ["-Xwq", "-v", "ON_ERROR_STOP=1"], {
    encoding: "utf8",
    windowsHide: true,
    input: pgScript,
    env: pgEnv,
})
if (run.status !== 0) {
    console.error(run.stderr || run.stdout)
    process.exit(run.status ?? 1)
}
console.log("PASS compiled slice_last (demo_feat_tariff & demo_sku_minimum) historical vs unbounded values and inlined r1_runtime plans")
