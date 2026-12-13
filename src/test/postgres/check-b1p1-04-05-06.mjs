import assert from "node:assert/strict";
import childProcess from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {compileRegisterQuery$} from "../../platform/configurator/register-query-compiler.ts";
import {readLocalDevSettings} from "../../tooling/local-settings.ts";

function quoteLiteral(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

function emitCompiledSql(mode) {
    const schema = process.env.TYPESER_W2_SCHEMA || "dev_p1";
    const types = JSON.parse(process.env.TYPESER_W2_TEST_TYPES);
    const byName = new Map(types.map(t => [t.name, t]));
    const btStock = byName.get("bt_compare_stock");
    const whAttr = btStock.attributes.find(a => a.name === "warehouse$");
    const skuAttr = btStock.attributes.find(a => a.name === "sku$");
    const param = (name, typeName, typeId = typeName, isList = false) => ({name, typeName, typeId, required: false, isList});

    const specs = mode === "swapped" ? [
        {
            tag: "lab_bal_swap",
            query: "SELECT r.* FROM register_lab_stock.Balance(&at) AS r",
            params: [param("at", "sys_timestamp")],
        },
        {
            tag: "lab_turn_swap",
            query: "SELECT r.* FROM register_lab_goods_turnover.Turnovers(&b, &e) AS r",
            params: [param("b", "sys_timestamp"), param("e", "sys_timestamp")],
        },
    ] : [
        {
            tag: "bt_period_turn",
            query: "SELECT r.* FROM bt_compare_stock.BalanceAndTurnovers(&b, &e, , , ) AS r",
            params: [param("b", "sys_timestamp"), param("e", "sys_timestamp")],
        },
        {
            tag: "bt_period_ts",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at) AS r",
            params: [param("at", "sys_timestamp")],
        },
        {
            tag: "bt_bal_boundary_wh",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at, warehouse$ = &wh) AS r",
            params: [param("at", "sys_register_boundary"), param("wh", whAttr.typeName, whAttr.typeId)],
        },
        {
            tag: "bt_bal_pos_wh",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at, warehouse$ = &wh) AS r",
            params: [param("at", "sys_register_document_position"), param("wh", whAttr.typeName, whAttr.typeId)],
        },
        {
            tag: "bt_bal_pos_all",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at) AS r",
            params: [param("at", "sys_register_document_position")],
        },
        {
            tag: "bt_bal_boundary_all",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at) AS r",
            params: [param("at", "sys_register_boundary")],
        },
        {
            tag: "uuid_bal_ts",
            query: "SELECT r.* FROM uuid_lab_stock.Balance(&at) AS r",
            params: [param("at", "sys_timestamp")],
        },
        // W2R-08, W2R-09, W2R-10 real compiled signatures on rrw_stock
        {
            tag: "rrw_bal_ts",
            query: "SELECT r.* FROM rrw_stock.Balance(&at) AS r",
            params: [param("at", "sys_timestamp")],
        },
        {
            tag: "rrw_bal_boundary",
            query: "SELECT r.* FROM rrw_stock.Balance(&at) AS r",
            params: [param("at", "sys_register_boundary")],
        },
        {
            tag: "rrw_bal_pos",
            query: "SELECT r.* FROM rrw_stock.Balance(&at) AS r",
            params: [param("at", "sys_register_document_position")],
        },
        // W2R-14 real compiled signatures: NOT IN, OR with independently true branch, AND of two lists
        {
            tag: "bt_bal_not_in",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at, warehouse$ NOT IN (&whs)) AS r",
            params: [param("at", "sys_timestamp"), param("whs", whAttr.typeName, whAttr.typeId, true)],
        },
        {
            tag: "bt_bal_or_list",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at, warehouse$ IN (&whs) OR sku$ = &sku) AS r",
            params: [param("at", "sys_timestamp"), param("whs", whAttr.typeName, whAttr.typeId, true), param("sku", skuAttr.typeName, skuAttr.typeId)],
        },
        // W2R-18 real compiled signature: OR of two positive IN list filters
        {
            tag: "bt_bal_or_two_lists",
            query: "SELECT r.* FROM bt_compare_stock.Balance(&at, warehouse$ IN (&a) OR warehouse$ IN (&b)) AS r",
            params: [
                param("at", "sys_timestamp"),
                param("a", whAttr.typeName, whAttr.typeId, true),
                param("b", whAttr.typeName, whAttr.typeId, true),
            ],
        },
    ];

    const out = [];
    if (mode !== "swapped") {
        out.push(`CREATE TEMP TABLE pg_temp.w2_compiled(tag text PRIMARY KEY, fn_name text NOT NULL, discriminator text, query_sql text NOT NULL);`);
    }
    const seenDiscriminators = new Set();
    for (const spec of specs) {
        const compiled = compileRegisterQuery$(spec.query, schema, spec.params, types);
        if (compiled.functions.length !== 1) {
            throw new Error(`Expected 1 compiled function for ${spec.tag}, got ${compiled.functions.length}`);
        }
        const fn = compiled.functions[0];
        if (fn.discriminatorName && !seenDiscriminators.has(fn.discriminatorName)) {
            seenDiscriminators.add(fn.discriminatorName);
            out.push(
                `DO $shape$ BEGIN IF to_regtype(${quoteLiteral(`"${fn.discriminatorName}"`)}) IS NULL THEN ` +
                `CREATE DOMAIN "${fn.discriminatorName}" AS boolean; END IF; END $shape$;`
            );
        }
        // Install through the exact publication rewriter used by a_call_conf (1600-mode-dba.sql).
        out.push(
            `DO $install$ DECLARE v_sql text; BEGIN ` +
            `v_sql := a_conf_rewrite_register_function_sql(${quoteLiteral(fn.name)}, ${quoteLiteral(`w2:${spec.tag}`)}, ` +
            `${quoteLiteral(fn.sourceTypeId)}, ${quoteLiteral(fn.resultTypeId)}, ${quoteLiteral(fn.sql)}); ` +
            `EXECUTE v_sql; END $install$;`
        );
        out.push(`GRANT EXECUTE ON FUNCTION ${fn.signature} TO r1_runtime;`);
        out.push(
            `INSERT INTO pg_temp.w2_compiled(tag, fn_name, discriminator, query_sql) VALUES (` +
            `${quoteLiteral(spec.tag)}, ${quoteLiteral(fn.name)}, ` +
            `${fn.discriminatorName ? quoteLiteral(fn.discriminatorName) : "NULL"}, ` +
            `${quoteLiteral(compiled.query)});`
        );
    }
    process.stdout.write(out.join("\n") + "\n");
}

function runPsql(psql, env, args, input = undefined) {
    const res = childProcess.spawnSync(psql, args, {env, input, encoding: "utf8", windowsHide: true});
    if (res.status !== 0) {
        throw new Error(`psql failed (${res.status}):\n${res.stderr || ""}\n${res.stdout || ""}`);
    }
    return {stdout: res.stdout || "", stderr: res.stderr || ""};
}

// W2R-07 / W2R-13: Full non-superuser, nobypassrls schema owner acceptance test in a uniquely
// named per-run database with one-time credentials. Never drops pre-existing objects; only
// cleans up resources created by this run and surfaces any cleanup failure loudly.
export function runW2R07NonSuperuserCheck(psql, adminEnv, options = {}) {
    const suffix = options.suffix ?? `${process.pid}_${crypto.randomBytes(6).toString("hex")}`;
    const role = options.role ?? `w2r07_owner_${suffix}`;
    const pass = crypto.randomBytes(24).toString("base64url");
    const dbName = options.dbName ?? `w2r07_db_${suffix}`;
    const schema = options.schema ?? `w2r07_cfg_${suffix}`;
    const adminPostgresEnv = {...adminEnv, PGDATABASE: "postgres"};
    const ownerEnv = {...adminEnv, PGUSER: role, PGPASSWORD: pass, PGDATABASE: dbName};

    let createdRole = false;
    let createdDb = false;
    let mainError = null;

    try {
        runPsql(psql, adminPostgresEnv, [
            "-X", "-v", "ON_ERROR_STOP=1",
            "-c", `CREATE ROLE "${role}" NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE LOGIN PASSWORD ${quoteLiteral(pass)}`,
        ]);
        createdRole = true;
        runPsql(psql, adminPostgresEnv, [
            "-X", "-v", "ON_ERROR_STOP=1",
            "-c", `GRANT r1_runtime TO "${role}"`,
        ]);
        if (options.failBeforeCreateDb) {
            throw new Error("Simulated failure between role creation and database creation");
        }
        runPsql(psql, adminPostgresEnv, [
            "-X", "-v", "ON_ERROR_STOP=1",
            "-c", `CREATE DATABASE "${dbName}" OWNER "${role}"`,
        ]);
        createdDb = true;

        // Install app bootstrap + configuration schema + all runtime SQL strictly as the ordinary owner!
        runPsql(psql, ownerEnv, ["-X", "-v", "ON_ERROR_STOP=1", "-f", "src/sql/bootstrap/0100-app.sql"]);
        const runtimeFiles = fs.readdirSync("src/sql/runtime").filter(f => f.endsWith(".sql")).sort();
        const setupChunks = [
            `SET search_path = ${schema};`,
            fs.readFileSync("src/sql/bootstrap/0300-configuration.sql", "utf8"),
            `SET search_path = ${schema}, pg_temp;`,
            ...runtimeFiles.map(f => fs.readFileSync(path.join("src/sql/runtime", f), "utf8")),
        ];
        runPsql(psql, ownerEnv, ["-X", "-v", "ON_ERROR_STOP=1"], setupChunks.join("\n;\n"));

        // Publish two minimal accumulation registers strictly as w2r07_owner_check:
        //   w2r07_analyzed (will be ANALYZEd) and w2r07_nostats (left with zero pg_statistic rows).
        const ddlSql = `
BEGIN;
SET LOCAL search_path = ${schema}, pg_temp;
SET LOCAL plpgsql.check_asserts = on;

-- Confirm ordinary role lacks superuser/bypassrls AND gets 42501 on direct pg_statistic read.
DO $perm$
DECLARE
    v_super boolean;
    v_bypass boolean;
    v_denied boolean := false;
    v_cnt bigint;
BEGIN
    SELECT rolsuper, rolbypassrls INTO STRICT v_super, v_bypass FROM pg_roles WHERE rolname = current_user;
    ASSERT NOT v_super AND NOT v_bypass, format('Expected NOSUPERUSER NOBYPASSRLS, got (%s, %s)', v_super, v_bypass);
    BEGIN
        SELECT count(*) INTO v_cnt FROM pg_catalog.pg_statistic;
    EXCEPTION WHEN insufficient_privilege THEN
        v_denied := true;
    END;
    ASSERT v_denied, 'Ordinary owner must not have direct SELECT privilege on pg_catalog.pg_statistic';
END $perm$;

-- Core domains + document ref domain + register tables with standard TypeSer $: comments.
CREATE DOMAIN sys_bool AS boolean;
COMMENT ON DOMAIN sys_bool IS '$:d:md_boolean:1ffda:00000000-0000-0000-0000-000000010002:::::::::';
CREATE DOMAIN sys_integer AS integer;
COMMENT ON DOMAIN sys_integer IS '$:d:md_number:1ffd8:00000000-0000-0000-0000-000000010002:::::::::';
CREATE DOMAIN sys_string AS text;
COMMENT ON DOMAIN sys_string IS '$:d:md_string:1ffd7:00000000-0000-0000-0000-000000010002:::::::::';
CREATE DOMAIN sys_timestamp AS timestamp(3) without time zone CHECK (VALUE >= timestamp '0001-01-01 00:00:00');
COMMENT ON DOMAIN sys_timestamp IS '$:d:md_temporal:1ffd6:00000000-0000-0000-0000-000000010002:::::::::';
CREATE DOMAIN sys_string100 AS varchar(100);
COMMENT ON DOMAIN sys_string100 IS '$:d:md_string:1ffd3:00000000-0000-0000-0000-000000010002:::::::::';
CREATE DOMAIN "w2r07_doc$_ref" AS uuid CHECK (right(VALUE::text, 4) = '0101');
COMMENT ON DOMAIN "w2r07_doc$_ref" IS '$:f:md_document:0101::::::::::';

-- Register 1: analyzed
CREATE TABLE w2r07_analyzed (
    "is_debit$" sys_bool NOT NULL,
    "rn$" sys_integer NOT NULL,
    "period$" sys_timestamp NOT NULL,
    "recorder$" "w2r07_doc$_ref" NOT NULL,
    "active$" sys_bool NOT NULL,
    "warehouse$" sys_string100 NOT NULL,
    "quantity$" sys_integer NOT NULL,
    CONSTRAINT pk_10102 PRIMARY KEY ("recorder$", "rn$")
);
CREATE UNIQUE INDEX ri_0102_period_rec ON w2r07_analyzed ("period$", "recorder$", "rn$");
COMMENT ON TABLE w2r07_analyzed IS '$:t:md_accumulation_register:10102:00000000-0000-0000-0000-000000010002:::::::::';
COMMENT ON COLUMN w2r07_analyzed."is_debit$" IS '$:s:-15:1ffda:::::';
COMMENT ON COLUMN w2r07_analyzed."rn$" IS '$:s:-12:1ffd8:::::';
COMMENT ON COLUMN w2r07_analyzed."period$" IS '$:s:-13:1ffd6:::::';
COMMENT ON COLUMN w2r07_analyzed."recorder$" IS '$:s:-14:0101:::::';
COMMENT ON COLUMN w2r07_analyzed."active$" IS '$:s:-11:1ffda:::::';
COMMENT ON COLUMN w2r07_analyzed."warehouse$" IS '$:d:1:1ffd3:::::';
COMMENT ON COLUMN w2r07_analyzed."quantity$" IS '$:r:2:1ffd8:::::';

CREATE TABLE "w2r07_analyzed$balance" (
    "period$" sys_timestamp NOT NULL,
    "warehouse$" sys_string100 NOT NULL,
    "quantity$" sys_integer NOT NULL,
    CONSTRAINT pk_50102 PRIMARY KEY ("period$", "warehouse$")
);
COMMENT ON TABLE "w2r07_analyzed$balance" IS '$:t:md_accumulation_register:50102:00000000-0000-0000-0000-000000010002:::::::::';
COMMENT ON COLUMN "w2r07_analyzed$balance"."period$" IS '$:s:-13:1ffd6:::::';
COMMENT ON COLUMN "w2r07_analyzed$balance"."warehouse$" IS '$:d:1:1ffd3:::::';
COMMENT ON COLUMN "w2r07_analyzed$balance"."quantity$" IS '$:r:2:1ffd8:::::';

-- Register 2: no statistics collected
CREATE TABLE w2r07_nostats (
    "is_debit$" sys_bool NOT NULL,
    "rn$" sys_integer NOT NULL,
    "period$" sys_timestamp NOT NULL,
    "recorder$" "w2r07_doc$_ref" NOT NULL,
    "active$" sys_bool NOT NULL,
    "warehouse$" sys_string100 NOT NULL,
    "quantity$" sys_integer NOT NULL,
    CONSTRAINT pk_10103 PRIMARY KEY ("recorder$", "rn$")
) WITH (autovacuum_enabled = false);
CREATE UNIQUE INDEX ri_0103_period_rec ON w2r07_nostats ("period$", "recorder$", "rn$");
COMMENT ON TABLE w2r07_nostats IS '$:t:md_accumulation_register:10103:00000000-0000-0000-0000-000000010002:::::::::';
COMMENT ON COLUMN w2r07_nostats."is_debit$" IS '$:s:-15:1ffda:::::';
COMMENT ON COLUMN w2r07_nostats."rn$" IS '$:s:-12:1ffd8:::::';
COMMENT ON COLUMN w2r07_nostats."period$" IS '$:s:-13:1ffd6:::::';
COMMENT ON COLUMN w2r07_nostats."recorder$" IS '$:s:-14:0101:::::';
COMMENT ON COLUMN w2r07_nostats."active$" IS '$:s:-11:1ffda:::::';
COMMENT ON COLUMN w2r07_nostats."warehouse$" IS '$:d:1:1ffd3:::::';
COMMENT ON COLUMN w2r07_nostats."quantity$" IS '$:r:2:1ffd8:::::';

CREATE TABLE "w2r07_nostats$balance" (
    "period$" sys_timestamp NOT NULL,
    "warehouse$" sys_string100 NOT NULL,
    "quantity$" sys_integer NOT NULL,
    CONSTRAINT pk_50103 PRIMARY KEY ("period$", "warehouse$")
) WITH (autovacuum_enabled = false);
COMMENT ON TABLE "w2r07_nostats$balance" IS '$:t:md_accumulation_register:50103:00000000-0000-0000-0000-000000010002:::::::::';
COMMENT ON COLUMN "w2r07_nostats$balance"."period$" IS '$:s:-13:1ffd6:::::';
COMMENT ON COLUMN "w2r07_nostats$balance"."warehouse$" IS '$:d:1:1ffd3:::::';
COMMENT ON COLUMN "w2r07_nostats$balance"."quantity$" IS '$:r:2:1ffd8:::::';

-- Enable RLS + projectable Select policies + runtime schema/table privileges.
GRANT USAGE ON SCHEMA ${schema} TO r1_runtime;
GRANT SELECT ON TABLE w2r07_analyzed, "w2r07_analyzed$balance", w2r07_nostats, "w2r07_nostats$balance" TO r1_runtime;
ALTER TABLE w2r07_analyzed ENABLE ROW LEVEL SECURITY;
ALTER TABLE "w2r07_analyzed$balance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE w2r07_nostats ENABLE ROW LEVEL SECURITY;
ALTER TABLE "w2r07_nostats$balance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY a_rls_101 ON w2r07_analyzed AS PERMISSIVE FOR SELECT TO r1_runtime USING ((SELECT a_current_user_ref()) IS NOT NULL);
CREATE POLICY a_rls_102 ON w2r07_nostats AS PERMISSIVE FOR SELECT TO r1_runtime USING ((SELECT a_current_user_ref()) IS NOT NULL);

CALL a_call_conf_refresh_type_map();
CALL a_call_conf_publish_balance_policies();

-- Seed 600 movements across Jan..May 2025 in both registers and rebuild auxiliary totals.
INSERT INTO w2r07_analyzed(is_debit$, rn$, period$, recorder$, active$, warehouse$, quantity$)
SELECT (g % 5 <> 0), 1, timestamp '2025-01-10 00:00:00' + make_interval(hours => g * 5),
       ('00000000-0000-4000-8000-' || lpad(g::text, 8, '0') || '0101')::"w2r07_doc$_ref",
       true, 'W' || ((g % 4) + 1), (g % 7) + 1
  FROM generate_series(1, 600) AS g;
CALL a_call_rebuild_register_auxiliary('10102');

INSERT INTO w2r07_nostats(is_debit$, rn$, period$, recorder$, active$, warehouse$, quantity$)
SELECT is_debit$, rn$, period$, recorder$, active$, warehouse$, quantity$ FROM w2r07_analyzed;
CALL a_call_rebuild_register_auxiliary('10103');
COMMIT;
ANALYZE ${schema}.w2r07_analyzed;
ANALYZE ${schema}."w2r07_analyzed$balance";
`;
        runPsql(psql, ownerEnv, ["-X", "-v", "ON_ERROR_STOP=1"], ddlSql);

        // Compile real balance(&at) functions using compileRegisterQuery$ against live w2r07_cfg descriptors!
        const descOut = runPsql(psql, ownerEnv, ["-XwqAt", "-v", "ON_ERROR_STOP=1"], `
SET search_path = ${schema}, pg_temp;
SELECT jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.type_name, 'kind', t.typ, 'periodicity', t.register_periodicity,
    'attributes', (
        SELECT jsonb_agg(jsonb_build_object(
            'name', f.field_name, 'kind', f.field_typ, 'typeId', f.field_type_id, 'typeName', f.field_type_name,
            'baseType', CASE WHEN pt.typtype = 'd' THEN format_type(pt.typbasetype, pt.typtypmod) END
        ) ORDER BY f.attnum)
          FROM a_type_field_map f
          LEFT JOIN a_type_map ft ON ft.id = f.field_type_id
          LEFT JOIN pg_type pt ON pt.oid = ft.type_oid
         WHERE f.owner_id = t.id
    )
))::text FROM a_type_map t WHERE t.t_typ = 't' AND t.type_name LIKE 'w2r07_%';
`).stdout.trim();
        const w2r07Types = JSON.parse(descOut);
        const installLines = [`BEGIN;`, `SET LOCAL search_path = ${schema}, pg_temp;`];
        const discs = {};
        for (const reg of ["w2r07_analyzed", "w2r07_nostats"]) {
            const compiled = compileRegisterQuery$(
                `SELECT r.* FROM ${reg}.Balance(&at) AS r`,
                schema,
                [{name: "at", typeName: "sys_timestamp", typeId: "1ffd6", required: false}],
                w2r07Types,
            );
            const fn = compiled.functions[0];
            discs[reg] = fn.discriminatorName;
            installLines.push(
                `CREATE DOMAIN "${fn.discriminatorName}" AS boolean;`,
                `DO $i$ BEGIN EXECUTE a_conf_rewrite_register_function_sql(${quoteLiteral(fn.name)}, 'w2r07', ${quoteLiteral(fn.sourceTypeId)}, ${quoteLiteral(fn.resultTypeId)}, ${quoteLiteral(fn.sql)}); END $i$;`,
                `GRANT EXECUTE ON FUNCTION ${fn.signature} TO r1_runtime;`,
            );
        }
        installLines.push(`COMMIT;`);
        runPsql(psql, ownerEnv, ["-X", "-v", "ON_ERROR_STOP=1"], installLines.join("\n"));

        // Verify BOTH analyzed AND un-analyzed tables across before-first, inside-history, after-last!
        const verifySql = `
BEGIN;
SET LOCAL search_path = ${schema}, pg_temp;
SET LOCAL plpgsql.check_asserts = on;
DO $w2r07$
DECLARE
    v_user uuid := '00000000-0000-0000-0001-000000000001'::uuid;
    v_reg text;
    v_bal_id text;
    v_disc text;
    v_at timestamp;
    v_rel_sql text;
    v_rel_bind jsonb;
    v_rel_exec text;
    v_diff bigint;
BEGIN
    -- Verify w2r07_nostats truly has no collected statistics while w2r07_analyzed does.
    ASSERT EXISTS (SELECT 1 FROM pg_stats WHERE schemaname = ${quoteLiteral(schema)} AND tablename = 'w2r07_analyzed'),
        'W2R-07: expected stats on w2r07_analyzed after ANALYZE';
    ASSERT NOT EXISTS (SELECT 1 FROM pg_stats WHERE schemaname = ${quoteLiteral(schema)} AND tablename = 'w2r07_nostats'),
        'W2R-07: expected zero stats on w2r07_nostats before ANALYZE';

    PERFORM set_config('r1.current_user_ref', v_user::text, true);

    FOR v_reg, v_bal_id, v_disc IN
        VALUES
            ('w2r07_analyzed', '50102', ${quoteLiteral(discs.w2r07_analyzed)}),
            ('w2r07_nostats',  '50103', ${quoteLiteral(discs.w2r07_nostats)})
    LOOP
        FOREACH v_at IN ARRAY ARRAY[
            '2025-01-01 00:00:00'::timestamp, -- before first movement
            '2025-03-15 12:00:00'::timestamp, -- strictly inside history (previously failed with 42501!)
            '2025-06-01 00:00:00'::timestamp  -- after last movement
        ] LOOP
            -- Plan under ordinary owner role (NOSUPERUSER, NOBYPASSRLS)
            SELECT out_sql, out_bindings INTO STRICT v_rel_sql, v_rel_bind
              FROM a_register_balance_relational_plan(v_bal_id, v_at, NULL::uuid, false, '{}'::jsonb, NULL::text);
            v_rel_exec := replace(v_rel_sql, '$2', quote_literal(v_rel_bind::text) || '::jsonb');

            -- Execute BOTH compiled balance and relational SQL under r1_runtime with active RLS
            SET LOCAL ROLE r1_runtime;
            EXECUTE format(
                $q$
                WITH rel AS (SELECT (record_value).period$, (record_value).warehouse$, (record_value).quantity$ FROM (%s) r),
                     cmp AS (SELECT period$, warehouse$, quantity$ FROM balance(NULL::%I, $1::sys_timestamp, TRUE::%I)),
                     raw AS (
                         SELECT $1::sys_timestamp AS period$, warehouse$,
                                sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END)::sys_integer AS quantity$
                           FROM %I WHERE active$ AND period$ < $1
                          GROUP BY warehouse$
                         HAVING sum(CASE WHEN is_debit$ THEN quantity$::numeric ELSE -(quantity$::numeric) END) <> 0
                     )
                SELECT (SELECT count(*) FROM (TABLE rel EXCEPT ALL TABLE raw) a)
                     + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE rel) b)
                     + (SELECT count(*) FROM (TABLE cmp EXCEPT ALL TABLE raw) c)
                     + (SELECT count(*) FROM (TABLE raw EXCEPT ALL TABLE cmp) d)
                $q$,
                v_rel_exec, v_reg, v_disc, v_reg
            ) INTO v_diff USING v_at;
            ASSERT v_diff = 0, format('W2R-07 mismatch on %s at %s: diff=%s', v_reg, v_at, v_diff);
            RESET ROLE;
        END LOOP;
    END LOOP;
    RAISE NOTICE 'W2R-07 non-superuser owner checks: ALL PASS (role=%, analyzed + nostats, 3 dates x 2 paths = 0/0 EXCEPT ALL)', current_user;
END $w2r07$;
ROLLBACK;
`;
        const out = runPsql(psql, ownerEnv, ["-X", "-v", "ON_ERROR_STOP=1"], verifySql);
        if (out.stderr) process.stderr.write(out.stderr);
        return {role, dbName, schema};
    } catch (err) {
        mainError = err;
    } finally {
        const cleanupErrors = [];
        if (createdDb) {
            try {
                runPsql(psql, adminPostgresEnv, ["-X", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE "${dbName}" WITH (FORCE)`]);
            } catch (err) {
                cleanupErrors.push(`Failed to drop temporary database ${dbName}: ${err.message}`);
            }
        }
        if (createdRole) {
            try {
                runPsql(psql, adminPostgresEnv, ["-X", "-v", "ON_ERROR_STOP=1", "-c", `DROP ROLE "${role}"`]);
            } catch (err) {
                cleanupErrors.push(`Failed to drop temporary role ${role}: ${err.message}`);
            }
        }
        if (cleanupErrors.length > 0) {
            const detail = cleanupErrors.join("\n");
            if (mainError) {
                throw new Error(`${mainError.message}\nAdditionally, W2R-07 cleanup failed:\n${detail}`);
            }
            throw new Error(`W2R-07 temporary resource cleanup failed:\n${detail}`);
        }
        if (mainError) {
            throw mainError;
        }
    }
}

async function findFreePort() {
    return await new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on("error", reject);
        srv.listen(0, "127.0.0.1", () => {
            const addr = srv.address();
            const port = typeof addr === "object" && addr ? addr.port : 0;
            srv.close(() => resolve(port));
        });
    });
}

function spawnAsync(cmd, args, options) {
    return new Promise((resolve, reject) => {
        const child = childProcess.spawn(cmd, args, options);
        let stdout = "", stderr = "";
        child.stdout?.on("data", d => { stdout += d.toString("utf8"); });
        child.stderr?.on("data", d => { stderr += d.toString("utf8"); });
        child.on("error", reject);
        child.on("close", code => resolve({status: code ?? 1, stdout, stderr}));
    });
}

// W2R-13 / W2R-19 acceptance verification on an isolated temporary PostgreSQL server:
//   1. Pre-existing same-named roles/databases stay completely intact.
//   2. Two parallel W2R-07 runs succeed independently with zero conflicts.
//   3. A forced name collision never drops pre-existing objects.
//   4. A failure between CREATE ROLE and CREATE DATABASE cleans up the created role cleanly.
//   5. Cluster data directory is deleted ONLY after confirmed stop of the test's own server;
//      on pg_ctl stop failure, server state is checked via pg_ctl status, directory + log path
//      are preserved whenever stop is not confirmed, an error is thrown, and PASS is printed
//      strictly after cleanup succeeds.
export async function runW2R13IsolationSuite(psql, deps = {}) {
    const runSync = deps.spawnSync ?? ((cmd, args, opts) => childProcess.spawnSync(cmd, args, opts));
    const runAsync = deps.spawnAsync ?? spawnAsync;
    const execPsql = deps.runPsql ?? runPsql;
    const runW2R07 = deps.runW2R07NonSuperuserCheck ?? runW2R07NonSuperuserCheck;
    const pickPort = deps.findFreePort ?? findFreePort;
    const removeDir = deps.rmSync ?? ((p, opts) => fs.rmSync(p, opts));
    const existsSync = deps.existsSync ?? (p => fs.existsSync(p));
    const log = deps.log ?? console.log;

    const pgBinDir = path.dirname(psql);
    const bin = name => (pgBinDir && pgBinDir !== "." ? path.join(pgBinDir, name) : name);
    const initdb = process.env.INITDB ?? bin(process.platform === "win32" ? "initdb.exe" : "initdb");
    const pgCtl = process.env.PG_CTL ?? bin(process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "typeser-w2r13-"));
    const dataDir = path.join(tmpDir, "pgdata");
    const logFile = path.join(tmpDir, "pg.log");
    const pwFile = path.join(tmpDir, "pw.txt");
    const superPass = crypto.randomBytes(18).toString("base64url");
    fs.writeFileSync(pwFile, superPass, {mode: 0o600});
    let started = false;
    let mainError = null;
    let summary = "";

    try {
        let initRes;
        try {
            initRes = runSync(initdb, [
                "-D", dataDir, "-U", "postgres", "-A", "scram-sha-256", "--pwfile", pwFile,
                "-E", "UTF8", "--no-locale",
            ], {encoding: "utf8", windowsHide: true});
        } finally {
            // W2R-22: remove temporary superuser password file immediately after initdb completes or fails,
            // before pg_ctl start and before any preserved-directory diagnostics on teardown failure.
            if (existsSync(pwFile)) {
                fs.unlinkSync(pwFile);
            }
        }
        if (initRes?.error || initRes?.status !== 0) {
            throw new Error(`initdb failed:\n${initRes?.error?.message || ""}\n${initRes?.stderr || ""}\n${initRes?.stdout || ""}`);
        }

        const port = await pickPort();
        // Use stdio: "ignore" so background postgres.exe does not hold parent pipes open on Windows.
        const startRes = runSync(pgCtl, [
            "-D", dataDir, "-l", logFile, "-w",
            "-o", `-p ${port} -h 127.0.0.1`, "start",
        ], {stdio: "ignore", windowsHide: true});
        if (startRes?.error || startRes?.status !== 0) {
            const logText = existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
            throw new Error(`pg_ctl start failed (exit ${startRes?.status ?? "err"}):\n${startRes?.error?.message || ""}\n${logText}`);
        }
        started = true;

        const srvEnv = {
            ...process.env,
            PGHOST: "127.0.0.1",
            PGPORT: String(port),
            PGDATABASE: "postgres",
            PGUSER: "postgres",
            PGPASSWORD: superPass,
        };

        // Create r1_runtime (matching docs/operations.md contract) + pre-existing sentinel objects.
        execPsql(psql, srvEnv, [
            "-X", "-v", "ON_ERROR_STOP=1",
            "-c", `CREATE ROLE r1_runtime NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS`,
            "-c", `CREATE ROLE w2r07_owner_check LOGIN PASSWORD 'sentinel_pass_a'`,
            "-c", `CREATE DATABASE w2r07_verify_check OWNER w2r07_owner_check`,
            "-c", `CREATE ROLE w2r07_owner_collision LOGIN PASSWORD 'sentinel_pass_b'`,
            "-c", `CREATE DATABASE w2r07_db_collision OWNER w2r07_owner_collision`,
        ]);
        execPsql(psql, {...srvEnv, PGDATABASE: "w2r07_verify_check"}, [
            "-X", "-v", "ON_ERROR_STOP=1",
            "-c", `CREATE TABLE sentinel(v text); INSERT INTO sentinel VALUES ('MUST_SURVIVE');`,
        ]);
        execPsql(psql, {...srvEnv, PGDATABASE: "w2r07_db_collision"}, [
            "-X", "-v", "ON_ERROR_STOP=1",
            "-c", `CREATE TABLE sentinel(v text); INSERT INTO sentinel VALUES ('COLLISION_MUST_SURVIVE');`,
        ]);

        // 1. Two parallel W2R-07 runs on the SAME server.
        const scriptPath = path.resolve("src/test/postgres/check-b1p1-04-05-06.mjs");
        const [p1, p2] = await Promise.all([
            runAsync(process.execPath, [scriptPath, "--w2r07-only", "--use-pg-env"], {env: srvEnv, windowsHide: true}),
            runAsync(process.execPath, [scriptPath, "--w2r07-only", "--use-pg-env"], {env: srvEnv, windowsHide: true}),
        ]);
        if (p1.status !== 0 || p2.status !== 0) {
            throw new Error(`Parallel W2R-07 runs failed:\n[p1 status=${p1.status}] ${p1.stderr}\n[p2 status=${p2.status}] ${p2.stderr}`);
        }

        // 2. Forced name collision must fail without touching pre-existing role/DB.
        let collisionThrew = false;
        try {
            runW2R07(psql, srvEnv, {role: "w2r07_owner_collision", dbName: "w2r07_db_collision"});
        } catch {
            collisionThrew = true;
        }
        if (!collisionThrew) throw new Error("W2R-13 expected forced role collision to throw");

        // 3. Failure between CREATE ROLE and CREATE DATABASE must drop ONLY the created role.
        let midFailureThrew = false;
        try {
            runW2R07(psql, srvEnv, {failBeforeCreateDb: true});
        } catch (err) {
            if (!String(err.message).includes("Simulated failure between role creation and database creation")) {
                throw err;
            }
            midFailureThrew = true;
        }
        if (!midFailureThrew) throw new Error("W2R-13 expected mid-setup failure to throw");

        // 4. Verify BOTH sentinels survived AND zero temporary w2r07_* roles/DBs leaked!
        const s1 = execPsql(psql, {...srvEnv, PGDATABASE: "w2r07_verify_check"}, ["-XwqAt", "-c", "SELECT v FROM sentinel"]).stdout.trim();
        const s2 = execPsql(psql, {...srvEnv, PGDATABASE: "w2r07_db_collision"}, ["-XwqAt", "-c", "SELECT v FROM sentinel"]).stdout.trim();
        if (s1 !== "MUST_SURVIVE" || s2 !== "COLLISION_MUST_SURVIVE") {
            throw new Error(`W2R-13 sentinel corrupted: s1=${s1} s2=${s2}`);
        }
        const leakedDbs = execPsql(psql, srvEnv, [
            "-XwqAt", "-c",
            "SELECT count(*) FROM pg_database WHERE datname LIKE 'w2r07_%' AND datname NOT IN ('w2r07_verify_check', 'w2r07_db_collision')",
        ]).stdout.trim();
        const leakedRoles = execPsql(psql, srvEnv, [
            "-XwqAt", "-c",
            "SELECT count(*) FROM pg_roles WHERE rolname LIKE 'w2r07_%' AND rolname NOT IN ('w2r07_owner_check', 'w2r07_owner_collision')",
        ]).stdout.trim();
        if (leakedDbs !== "0" || leakedRoles !== "0") {
            throw new Error(`W2R-13 temporary objects leaked: dbs=${leakedDbs} roles=${leakedRoles}`);
        }
        summary = `W2R-13 isolated server checks: ALL PASS (port=${port}, parallel=2/2 PASS, sentinels=${s1}/${s2}, mid_failure_cleanup=0 leaked)`;
    } catch (err) {
        mainError = err;
        throw err;
    } finally {
        let cleanupError = null;
        const pidFile = path.join(dataDir, "postmaster.pid");
        const needsStop = started || existsSync(pidFile);
        let canRemoveDir = !needsStop;

        if (needsStop) {
            const stopRes = runSync(pgCtl, ["-D", dataDir, "-m", "immediate", "-w", "stop"], {
                encoding: "utf8", windowsHide: true,
            });
            const stopFailed = Boolean(stopRes?.error) || stopRes?.status !== 0;
            if (!stopFailed) {
                canRemoveDir = true;
            } else {
                const statusRes = runSync(pgCtl, ["-D", dataDir, "status"], {
                    encoding: "utf8", windowsHide: true,
                });
                const statusFailedToRun = Boolean(statusRes?.error);
                // PostgreSQL pg_ctl status exit codes: 0 = running, 3 = not running, other = unconfirmed/error.
                const confirmedStopped = !statusFailedToRun && statusRes?.status === 3;
                const serverState = statusFailedToRun
                    ? `status check error (${statusRes.error.message})`
                    : statusRes?.status === 0
                        ? "running (exit 0)"
                        : statusRes?.status === 3
                            ? "not running (exit 3)"
                            : `unconfirmed (exit ${statusRes?.status})`;
                const stopOutput = `${stopRes?.stderr || ""}\n${stopRes?.stdout || ""}`.trim();
                const stopDetail = stopRes?.error
                    ? `error: ${stopRes.error.message}`
                    : `exit ${stopRes?.status}${stopOutput ? `: ${stopOutput}` : ""}`;
                const statusOutput = `${statusRes?.stderr || ""}\n${statusRes?.stdout || ""}`.trim();
                const statusDetail = statusOutput ? ` [${statusOutput}]` : "";
                if (confirmedStopped) {
                    canRemoveDir = true;
                    cleanupError = new Error(
                        `Temporary PostgreSQL pg_ctl stop failed (${stopDetail}); server state: ${serverState}${statusDetail}`
                    );
                } else {
                    canRemoveDir = false;
                    cleanupError = new Error(
                        `Temporary PostgreSQL pg_ctl stop failed (${stopDetail}); server state: ${serverState}${statusDetail}. ` +
                        `Preserved cluster directory ${tmpDir} (dataDir=${dataDir}, logFile=${logFile})`
                    );
                }
            }
        }

        if (canRemoveDir) {
            try {
                removeDir(tmpDir, {recursive: true, force: true});
            } catch (rmErr) {
                const rmWrapped = new Error(
                    `Failed to remove temporary cluster directory ${tmpDir} (logFile=${logFile}): ${rmErr.message}`
                );
                cleanupError = cleanupError
                    ? new Error(`${cleanupError.message}; ${rmWrapped.message}`)
                    : rmWrapped;
            }
        }

        if (cleanupError) {
            if (mainError) {
                throw new Error(`${mainError.message}\nCleanup error: ${cleanupError.message}`);
            }
            throw cleanupError;
        }
    }

    log(summary);
    return {tmpDir, dataDir, logFile, summary};
}

// W2R-19 / W2R-22 permanent regression suite: verifies actual runW2R13IsolationSuite teardown
// and pw.txt lifecycle under mocked initdb/pg_ctl/rmSync (stop failure with running/unconfirmed/
// stopped status, initdb failure, monkey-patched fs.rmSync, and strict stop -> rmSync -> PASS ordering).
export async function runW2R19TeardownRegressionSuite() {
    const makeStubs = ({initResult = {status: 0, stdout: "", stderr: ""}, stopResult, statusResult, events = [], passRmSync = true, onBeforeRm = null}) => {
        let capturedTmpDir = null;
        let pwExistsAtInitdb = null;
        let pwExistsAtStart = null;
        const rmCalls = [];
        const logs = [];
        const pgCtlCalls = [];
        const fakeRunPsql = (_psql, env, args) => {
            const sql = args[args.length - 1] || "";
            if (sql.includes("SELECT v FROM sentinel")) {
                return {stdout: env.PGDATABASE === "w2r07_verify_check" ? "MUST_SURVIVE\n" : "COLLISION_MUST_SURVIVE\n", stderr: ""};
            }
            if (sql.includes("SELECT count(*) FROM pg_database") || sql.includes("SELECT count(*) FROM pg_roles")) {
                return {stdout: "0\n", stderr: ""};
            }
            return {stdout: "", stderr: ""};
        };
        const fakeSpawnSync = (cmd, args) => {
            const action = args[args.length - 1];
            const dIdx = args.indexOf("-D");
            if (dIdx >= 0 && args[dIdx + 1]) {
                capturedTmpDir = path.dirname(args[dIdx + 1]);
            }
            if (action === "--no-locale") {
                const pwIdx = args.indexOf("--pwfile");
                pwExistsAtInitdb = pwIdx >= 0 && fs.existsSync(args[pwIdx + 1]);
                if (initResult.status === 0 && dIdx >= 0) {
                    fs.mkdirSync(args[dIdx + 1], {recursive: true});
                }
                return initResult;
            }
            if (action === "start") {
                pgCtlCalls.push("start");
                pwExistsAtStart = capturedTmpDir ? fs.existsSync(path.join(capturedTmpDir, "pw.txt")) : null;
                const lIdx = args.indexOf("-l");
                if (lIdx >= 0 && args[lIdx + 1]) {
                    fs.writeFileSync(args[lIdx + 1], "mock postgresql log\n");
                }
                return {status: 0, stdout: "", stderr: ""};
            }
            if (action === "stop") {
                pgCtlCalls.push("stop");
                events.push("stop");
                return stopResult;
            }
            if (action === "status") {
                pgCtlCalls.push("status");
                events.push("status");
                return statusResult;
            }
            return {status: 0, stdout: "", stderr: ""};
        };
        const deps = {
            spawnSync: fakeSpawnSync,
            spawnAsync: async () => ({status: 0, stdout: "", stderr: ""}),
            runPsql: fakeRunPsql,
            runW2R07NonSuperuserCheck: (_psql, _env, opts) => {
                if (opts?.role === "w2r07_owner_collision") throw new Error("role already exists");
                if (opts?.failBeforeCreateDb) throw new Error("Simulated failure between role creation and database creation");
            },
            findFreePort: async () => 59999,
            log: msg => {
                events.push(`log:${msg.includes("ALL PASS") ? "PASS" : "OTHER"}`);
                logs.push(msg);
            },
        };
        if (passRmSync) {
            deps.rmSync = (p, opts) => {
                onBeforeRm?.(p);
                events.push("rmSync");
                rmCalls.push(p);
                fs.rmSync(p, opts);
            };
        }
        return {
            deps, rmCalls, logs, pgCtlCalls,
            getTmpDir: () => capturedTmpDir,
            getPwExistsAtInitdb: () => pwExistsAtInitdb,
            getPwExistsAtStart: () => pwExistsAtStart,
        };
    };

    // 19a. pg_ctl stop exit 1 + pg_ctl status exit 0 (still running):
    //      MUST preserve pgdata & pg.log, MUST NOT keep pw.txt, NOT call rmSync, throw error, NEVER emit PASS.
    {
        const s = makeStubs({
            stopResult: {status: 1, stdout: "", stderr: "pg_ctl: server does not shut down"},
            statusResult: {status: 0, stdout: "pg_ctl: server is running (PID: 4242)", stderr: ""},
        });
        let err = null;
        let preservedDataDir = false;
        let preservedLogFile = false;
        let preservedPwFile = true;
        try {
            await runW2R13IsolationSuite("psql", s.deps);
        } catch (e) {
            err = e;
        } finally {
            const dir = s.getTmpDir();
            if (dir && fs.existsSync(dir)) {
                preservedDataDir = fs.existsSync(path.join(dir, "pgdata"));
                preservedLogFile = fs.existsSync(path.join(dir, "pg.log"));
                preservedPwFile = fs.existsSync(path.join(dir, "pw.txt"));
                assert.equal(s.rmCalls.length, 0, "W2R-19a: rmSync must not run when server is still running");
                fs.rmSync(dir, {recursive: true, force: true});
            }
        }
        assert.ok(err, "W2R-19a: expected error when pg_ctl stop exits 1");
        assert.match(err.message, /pg_ctl stop failed \(exit 1/);
        assert.match(err.message, /running \(exit 0\)/);
        assert.ok(err.message.includes(s.getTmpDir()), "W2R-19a: error must report preserved cluster directory");
        assert.ok(err.message.includes(path.join(s.getTmpDir(), "pg.log")), "W2R-19a: error must report logFile path");
        assert.equal(s.getPwExistsAtInitdb(), true, "W2R-22a: pw.txt must exist during initdb");
        assert.equal(s.getPwExistsAtStart(), false, "W2R-22a: pw.txt must be deleted before pg_ctl start");
        assert.equal(preservedDataDir, true, "W2R-22a: pgdata must be preserved on running state");
        assert.equal(preservedLogFile, true, "W2R-22a: pg.log must be preserved on running state");
        assert.equal(preservedPwFile, false, "W2R-22a: pw.txt must be absent in preserved directory");
        assert.deepEqual(s.pgCtlCalls, ["start", "stop", "status"]);
        assert.equal(s.rmCalls.length, 0);
        assert.equal(s.logs.length, 0, "W2R-19a: PASS must never be printed when stop fails");
    }

    // 19b. pg_ctl stop exit 1 + pg_ctl status exit 1 (unconfirmed state):
    //      MUST preserve pgdata & pg.log, MUST NOT keep pw.txt, NOT call rmSync, throw error, NEVER emit PASS.
    {
        const s = makeStubs({
            stopResult: {status: 1, stdout: "", stderr: "pg_ctl: could not send stop signal"},
            statusResult: {status: 1, stdout: "", stderr: "pg_ctl: status unavailable"},
        });
        let err = null;
        let preservedDataDir = false;
        let preservedLogFile = false;
        let preservedPwFile = true;
        try {
            await runW2R13IsolationSuite("psql", s.deps);
        } catch (e) {
            err = e;
        } finally {
            const dir = s.getTmpDir();
            if (dir && fs.existsSync(dir)) {
                preservedDataDir = fs.existsSync(path.join(dir, "pgdata"));
                preservedLogFile = fs.existsSync(path.join(dir, "pg.log"));
                preservedPwFile = fs.existsSync(path.join(dir, "pw.txt"));
                assert.equal(s.rmCalls.length, 0, "W2R-19b: rmSync must not run when stop state is unconfirmed");
                fs.rmSync(dir, {recursive: true, force: true});
            }
        }
        assert.ok(err, "W2R-19b: expected error when status is unconfirmed");
        assert.match(err.message, /unconfirmed \(exit 1\)/);
        assert.ok(err.message.includes(s.getTmpDir()));
        assert.ok(err.message.includes("pg.log"));
        assert.equal(s.getPwExistsAtInitdb(), true, "W2R-22b: pw.txt must exist during initdb");
        assert.equal(s.getPwExistsAtStart(), false, "W2R-22b: pw.txt must be deleted before pg_ctl start");
        assert.equal(preservedDataDir, true, "W2R-22b: pgdata must be preserved on unconfirmed state");
        assert.equal(preservedLogFile, true, "W2R-22b: pg.log must be preserved on unconfirmed state");
        assert.equal(preservedPwFile, false, "W2R-22b: pw.txt must be absent in preserved directory");
        assert.equal(s.rmCalls.length, 0);
        assert.equal(s.logs.length, 0);
    }

    // 19c. pg_ctl stop exit 1 + pg_ctl status exit 3 (confirmed not running):
    //      MAY remove tmpDir because stop is confirmed, MUST still fail with error and NEVER emit PASS.
    {
        const s = makeStubs({
            stopResult: {status: 1, stdout: "", stderr: "pg_ctl: PID file does not exist"},
            statusResult: {status: 3, stdout: "pg_ctl: no server running", stderr: ""},
        });
        let err = null;
        try {
            await runW2R13IsolationSuite("psql", s.deps);
        } catch (e) {
            err = e;
        }
        assert.ok(err, "W2R-19c: expected error even when status confirms exit 3");
        assert.match(err.message, /pg_ctl stop failed \(exit 1/);
        assert.match(err.message, /not running \(exit 3\)/);
        assert.equal(s.getPwExistsAtInitdb(), true);
        assert.equal(s.getPwExistsAtStart(), false);
        assert.equal(s.rmCalls.length, 1);
        assert.equal(fs.existsSync(s.getTmpDir()), false);
        assert.equal(s.logs.length, 0);
    }

    // 19d. Happy path (pg_ctl stop exit 0):
    //      MUST execute in strict order: stop -> rmSync -> PASS log, leaving tmpDir removed.
    {
        const events = [];
        const s = makeStubs({
            stopResult: {status: 0, stdout: "server stopped", stderr: ""},
            statusResult: {status: 3, stdout: "", stderr: ""},
            events,
        });
        const res = await runW2R13IsolationSuite("psql", s.deps);
        assert.deepEqual(events, ["stop", "rmSync", "log:PASS"]);
        assert.equal(s.getPwExistsAtInitdb(), true);
        assert.equal(s.getPwExistsAtStart(), false);
        assert.equal(s.rmCalls.length, 1);
        assert.equal(fs.existsSync(res.tmpDir), false);
        assert.equal(s.logs.length, 1);
        assert.match(s.logs[0], /ALL PASS/);
    }

    // 19e. Monkey-patched fs.rmSync (no deps.rmSync override):
    //      confirms direct fs.rmSync interception sees 0 removals on stop exit 1 + status exit 0,
    //      and pw.txt is still absent from the preserved directory.
    {
        const s = makeStubs({
            stopResult: {status: 1, stdout: "", stderr: "stop failed"},
            statusResult: {status: 0, stdout: "server is running", stderr: ""},
            passRmSync: false,
        });
        const origRmSync = fs.rmSync;
        const directRmCalls = [];
        fs.rmSync = (p, opts) => {
            directRmCalls.push(p);
            return origRmSync(p, opts);
        };
        let err = null;
        let preservedPwFile = true;
        try {
            await runW2R13IsolationSuite("psql", s.deps);
        } catch (e) {
            err = e;
        } finally {
            fs.rmSync = origRmSync;
            const dir = s.getTmpDir();
            if (dir && fs.existsSync(dir)) {
                preservedPwFile = fs.existsSync(path.join(dir, "pw.txt"));
                origRmSync(dir, {recursive: true, force: true});
            }
        }
        assert.ok(err, "W2R-19e: expected error with direct fs.rmSync spy");
        assert.equal(directRmCalls.length, 0, "W2R-19e: direct fs.rmSync must not be called");
        assert.equal(preservedPwFile, false, "W2R-22e: pw.txt must be absent in preserved directory");
        assert.equal(s.logs.length, 0);
    }

    // 19f. W2R-22: initdb failure must still unlink pw.txt immediately before outer cleanup runs.
    {
        let pwExistsBeforeOuterRm = null;
        const s = makeStubs({
            initResult: {status: 1, stdout: "", stderr: "initdb: simulated failure"},
            stopResult: {status: 0, stdout: "", stderr: ""},
            statusResult: {status: 3, stdout: "", stderr: ""},
            onBeforeRm: dir => {
                pwExistsBeforeOuterRm = fs.existsSync(path.join(dir, "pw.txt"));
            },
        });
        let err = null;
        try {
            await runW2R13IsolationSuite("psql", s.deps);
        } catch (e) {
            err = e;
        }
        assert.ok(err, "W2R-22f: expected error when initdb exits 1");
        assert.match(err.message, /initdb failed/);
        assert.equal(s.getPwExistsAtInitdb(), true, "W2R-22f: pw.txt must exist during initdb");
        assert.equal(pwExistsBeforeOuterRm, false, "W2R-22f: pw.txt must be removed immediately after initdb error");
        assert.equal(s.pgCtlCalls.length, 0, "W2R-22f: pg_ctl must not run after initdb error");
        assert.equal(s.logs.length, 0);
    }

    console.log("W2R-19/W2R-22 teardown & pw.txt regression checks: ALL PASS (stop=1/running & unconfirmed preserve pgdata+pg.log without pw.txt, stop=1/stopped failed, initdb=1 unlinks pw.txt, stop=0 order stop->rmSync->PASS, fs.rmSync spy=0)");
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
    if (process.argv.includes("--emit-sql")) {
        emitCompiledSql("main");
    } else if (process.argv.includes("--emit-swapped-sql")) {
        emitCompiledSql("swapped");
    } else if (process.argv.includes("--check-w2r19")) {
        await runW2R19TeardownRegressionSuite();
    } else if (process.argv.includes("--check-w2r13")) {
        await runW2R19TeardownRegressionSuite();
        const res = await runW2R13IsolationSuite(process.env.PSQL ?? "psql");
        assert.equal(fs.existsSync(res.tmpDir), false, `W2R-13 expected temp dir ${res.tmpDir} to be removed after PASS`);
    } else {
        const psql = process.env.PSQL ?? "psql";
        const usePgEnv = process.argv.includes("--use-pg-env");
        let env;
        if (usePgEnv) {
            env = {...process.env};
        } else {
            const settings = readLocalDevSettings();
            const db = new URL(settings.TYPESER_DATABASE_URL.replace(/^jdbc:/, ""));
            env = {
                ...process.env,
                PGHOST: db.hostname.replace(/^\[|\]$/g, ""),
                PGPORT: db.port || "5432",
                PGDATABASE: decodeURIComponent(db.pathname.slice(1)),
                PGUSER: settings.TYPESER_DATABASE_USER,
                PGPASSWORD: settings.TYPESER_DATABASE_PASSWORD,
            };
        }
        const schema = process.env.TYPESER_TEST_SCHEMA || "dev_p1";

        if (!process.argv.includes("--w2r07-only")) {
            // 1. Run full dev_p1 SQL suite (B1P1-04/05/06 + W2R-01..06 + W2R-08..12 + W2R-14..18)
            const res = childProcess.spawnSync(
                psql,
                ["-X", "-v", "ON_ERROR_STOP=1", "-v", `test_schema=${schema}`, "-f", "src/test/postgres/check-b1p1-04-05-06.sql"],
                {env, encoding: "utf8", windowsHide: true},
            );
            if (res.stdout) process.stdout.write(res.stdout);
            if (res.stderr) process.stderr.write(res.stderr);
            if ((res.status ?? 1) !== 0) process.exit(res.status ?? 1);

            // 1b. Run W2R-19 teardown regression checks
            await runW2R19TeardownRegressionSuite();
        }

        // 2. Run W2R-07 non-superuser owner check in a uniquely named per-run database
        if (!process.argv.includes("--skip-w2r07")) {
            runW2R07NonSuperuserCheck(psql, env, {
                failBeforeCreateDb: process.argv.includes("--fail-before-db"),
            });
        }
    }
}
