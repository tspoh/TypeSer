import assert from "node:assert/strict"
import {spawn} from "node:child_process"
import {randomUUID} from "node:crypto"
import {connection} from "./psql-session.mjs"

// Multi-session concurrency tests for:
// - POST208-02: subordinate owner$ transfer away from a deleting owner (A -> B) under READ COMMITTED
// - POST208-09: subordinate INSERT and transfer toward a deleting owner (B -> A), single-ref and md_ref_union,
//               both orderings, under READ COMMITTED, REPEATABLE READ, and RC-writer + RR-deleter
// - POST208-03: independent master$-register write racing direct owner deletion on an initially empty register
//
// POST208-11 safety: only runs against the dedicated disposable database created by the test runner,
// verifies identical database OID across all connections before any write, and never swallows restore/cleanup errors.
export const DISPOSABLE_TEST_DB = "typeser_post208_verification"

const schema = process.env.PGSCHEMA || "demo_typeser"
assert.match(schema, /^[a-z][a-z0-9_]*$/, `Invalid PGSCHEMA: ${schema}`)
assert.equal(process.env.PGDATABASE, DISPOSABLE_TEST_DB,
    `Refusing to run against arbitrary database ${JSON.stringify(process.env.PGDATABASE)}; expected disposable ${DISPOSABLE_TEST_DB}`)
assert.ok(["127.0.0.1", "localhost", "::1"].includes(process.env.PGHOST ?? ""),
    `Refusing to run against non-loopback host ${JSON.stringify(process.env.PGHOST)}`)
assert.equal(process.env.TYPESER_DISPOSABLE_PG, "1",
    "Set TYPESER_DISPOSABLE_PG=1 via the disposable test runner (src/test/postgres/run-demo-postgres-suite.mjs)")

const dbArgs = ["-d", DISPOSABLE_TEST_DB]
const s1 = connection(dbArgs), s2 = connection(dbArgs), observer = connection(dbArgs)
const cleanup = {warehouses: [], tickets: [], attachments: [], skus: [], docs: []}

async function waitForLock(pid) {
    for (let attempt = 0; attempt < 150; attempt++) {
        const waiting = await observer.query(
            `SELECT wait_event_type = 'Lock' FROM pg_stat_activity WHERE pid = ${Number(pid)};`
        )
        if (waiting === "t") return true
        await new Promise(resolve => setTimeout(resolve, 20))
    }
    return false
}

const actorSql = `
CREATE FUNCTION pg_temp.conc_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
DECLARE actor a_ctx;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    actor.real_user_ref := actor.current_user_ref;
    actor.is_debug := true;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    RETURN actor;
END $$;
`

let mainError = null
let origBeforeDelete = null
let origDispatchDef = null
let metadataModified = false
const cleanupErrors = []

async function cleanupStep(label, fn) {
    try {
        await fn()
    } catch (err) {
        cleanupErrors.push(`${label}: ${err?.message ?? err}`)
    }
}

try {
    // Verify identical disposable database identity and active schema across all connections BEFORE any write.
    const identities = []
    for (const db of [s1, s2, observer]) {
        await db.query(`SET search_path = ${schema}, pg_temp; SET statement_timeout = '20s';`)
        const id = JSON.parse(await db.query(`
            SELECT jsonb_build_object(
                'db', current_database(),
                'oid', (SELECT oid FROM pg_database WHERE datname = current_database()),
                'schema', current_schema()
            );
        `))
        assert.equal(id.db, DISPOSABLE_TEST_DB, `Connection opened unexpected database: ${JSON.stringify(id)}`)
        assert.equal(id.schema, schema, `Connection active schema mismatch: ${JSON.stringify(id)}`)
        identities.push(id)
    }
    assert.ok(identities.every(id => id.oid === identities[0].oid),
        `Connections resolved different database OIDs: ${JSON.stringify(identities)}`)

    for (const db of [s1, s2]) await db.query(actorSql)

    // Save original before_delete metadata and dispatcher definition for guaranteed restoration.
    const managedTypes = "'demo_warehouse', 'demo_feature_ticket', 'demo_attachment', 'demo_sku', 'demo_sku_property'"
    origBeforeDelete = await observer.query(`
        SELECT jsonb_object_agg(type_name, to_jsonb(before_delete))
          FROM a_type_map
         WHERE type_name IN (${managedTypes});
    `)
    origDispatchDef = await observer.query(`
        SELECT pg_get_functiondef('a_before_delete_trigger_dispatch(text,a_ctx,a_result,a_delete_ctx)'::regprocedure);
    `)
    await observer.query(`
        UPDATE a_type_map
           SET before_delete = CASE WHEN cardinality(before_delete) = 0 THEN ARRAY['event_conc_allow_delete'] ELSE before_delete END
         WHERE type_name IN (${managedTypes});
        CREATE OR REPLACE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
        RETURNS a_result LANGUAGE plpgsql AS $$
        BEGIN
            IF in_trigger_name = 'event_conc_allow_delete' THEN RETURN in_result; END IF;
            RETURN in_result;
        END $$;
    `)
    metadataModified = true

    if (process.env.TYPESER_POST208_ABORT_AFTER_SETUP === "1") {
        throw new Error("Simulated mid-run abort after setup")
    }

    const pid1 = await s1.query("SELECT pg_backend_pid();")
    const pid2 = await s2.query("SELECT pg_backend_pid();")
    const metaIds = JSON.parse(await s1.query(`
        SELECT jsonb_build_object(
            'wh_id', (SELECT id FROM a_type_map WHERE type_name = 'demo_warehouse'),
            'tk_id', (SELECT id FROM a_type_map WHERE type_name = 'demo_feature_ticket'),
            'att_id', (SELECT id FROM a_type_map WHERE type_name = 'demo_attachment'),
            'att_file_name_f', (SELECT field_id FROM a_type_field_map WHERE owner_name = 'demo_attachment' AND field_name = 'file_name$'),
            'reg_id', (SELECT id FROM a_type_map WHERE type_name = 'demo_sku_value'),
            'sku_f', (SELECT field_id FROM a_type_field_map WHERE owner_name = 'demo_sku_value' AND field_name = 'sku$'),
            'prop_f', (SELECT field_id FROM a_type_field_map WHERE owner_name = 'demo_sku_value' AND field_name = 'property$'),
            'val_f', (SELECT field_id FROM a_type_field_map WHERE owner_name = 'demo_sku_value' AND field_name = 'value$'),
            'origin_prop', (SELECT ref$ FROM demo_sku_property WHERE predefined_name$ = 'origin$')
        );
    `))

    async function createWarehouse(code, desc) {
        const ref = await s1.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
            BEGIN
                r.failed := false;
                CALL a_call_json_save_obj(actor, r, '${metaIds.wh_id}',
                    jsonb_build_object('-2', '${desc}', '-3', '${code}'), saved);
                ASSERT NOT r.failed, r.msg::text;
                PERFORM set_config('r1.conc_wh', saved->>'-1', false);
            END $$;
            SELECT current_setting('r1.conc_wh');
        `)
        cleanup.warehouses.push(ref)
        return ref
    }

    async function createSku(label) {
        const ref = await s1.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; sku_row demo_sku;
            BEGIN
                SELECT s.* INTO STRICT sku_row
                  FROM demo_sku s
                  JOIN demo_sku_kind_property kp ON kp.owner$ = s.kind$
                 WHERE NOT s.is_group$ AND kp.property$ = '${metaIds.origin_prop}'
                 LIMIT 1;
                sku_row.ref$ := NULL; sku_row.version$ := 0; sku_row.code$ := 0;
                sku_row.predefined_name$ := NULL; sku_row.description$ := '${label}';
                r.failed := false;
                CALL a_call_save_obj(actor, r, sku_row);
                ASSERT NOT r.failed, r.msg::text;
                PERFORM set_config('r1.conc_sku', sku_row.ref$::text, false);
            END $$;
            SELECT current_setting('r1.conc_sku');
        `)
        cleanup.skus.push(ref)
        return ref
    }

    // =========================================================================
    // 1. POST208-02: Concurrent session moves subordinate T2 from owner A to B
    //    while Session 1 is cascading deletion of owner A in READ COMMITTED.
    // =========================================================================
    {
        const wa = await createWarehouse("COWA", "CONC_OWN_A")
        const wb = await createWarehouse("COWB", "CONC_OWN_B")
        const ids2 = JSON.parse(await s1.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb; t1 uuid; t2 uuid;
            BEGIN
                r.failed := false;
                CALL a_call_json_save_obj(actor, r, '${metaIds.tk_id}', jsonb_build_object('-2','CONC_T1','-8','${wa}'), saved);
                ASSERT NOT r.failed, r.msg::text; t1 := (saved->>'-1')::uuid;
                CALL a_call_json_save_obj(actor, r, '${metaIds.tk_id}', jsonb_build_object('-2','CONC_T2','-8','${wa}'), saved);
                ASSERT NOT r.failed, r.msg::text; t2 := (saved->>'-1')::uuid;
                PERFORM set_config('r1.conc_ids', jsonb_build_object('t1', t1, 't2', t2)::text, false);
            END $$;
            SELECT current_setting('r1.conc_ids');
        `))
        cleanup.tickets.push(ids2.t1, ids2.t2)

        await s2.query("BEGIN ISOLATION LEVEL READ COMMITTED;")
        await s2.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
                v bigint := (SELECT version$ FROM demo_feature_ticket WHERE ref$ = '${ids2.t2}');
            BEGIN
                r.failed := false;
                CALL a_call_json_save_obj(actor, r, '${metaIds.tk_id}',
                    jsonb_build_object('-1','${ids2.t2}','-16',v,'-2','CONC_T2_MOVED','-8','${wb}'), saved);
                ASSERT NOT r.failed, r.msg::text;
            END $$;
        `)

        await s1.query("BEGIN ISOLATION LEVEL READ COMMITTED;")
        const delOwnerPromise = s1.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; removed boolean; row_a demo_warehouse;
            BEGIN
                SELECT * INTO STRICT row_a FROM demo_warehouse WHERE ref$ = '${wa}';
                r.failed := false;
                CALL a_call_delete_obj(actor, r, row_a, removed);
                ASSERT NOT r.failed AND removed, r.msg::text;
            END $$;
        `)
        assert.ok(await waitForLock(pid1), "POST208-02: Owner A deletion must wait on T2 lock held by Session 2")
        await s2.query("COMMIT;")
        await delOwnerPromise
        await s1.query("COMMIT;")

        const afterMove = JSON.parse(await observer.query(`
            SELECT jsonb_build_object(
                'a_exists', EXISTS (SELECT FROM demo_warehouse WHERE ref$ = '${wa}'),
                't1_exists', EXISTS (SELECT FROM demo_feature_ticket WHERE ref$ = '${ids2.t1}'),
                't2_owner', (SELECT owner$::text FROM demo_feature_ticket WHERE ref$ = '${ids2.t2}')
            );
        `))
        assert.deepEqual(afterMove, {a_exists: false, t1_exists: false, t2_owner: wb},
            "POST208-02: Moved subordinate T2 must survive at owner B after concurrent owner A deletion")
        console.log("PASS POST208-02 concurrent subordinate owner transfer away (A->B) under READ COMMITTED")
    }

    // =========================================================================
    // 2. POST208-09: Subordinate INSERT and transfer B->A vs owner A deletion
    //    for BOTH single-ref (demo_feature_ticket -> demo_warehouse) and
    //    composite md_ref_union (demo_attachment -> demo_sku), in both orders,
    //    under READ COMMITTED, REPEATABLE READ, and mixed RC-writer + RR-deleter.
    // =========================================================================
    let whSeq = 1
    const ownerPairs = [
        {label: "RC/RC", writerIso: "READ COMMITTED", deleterIso: "READ COMMITTED"},
        {label: "RC-writer/RR-deleter", writerIso: "READ COMMITTED", deleterIso: "REPEATABLE READ"},
        {label: "RR/RR", writerIso: "REPEATABLE READ", deleterIso: "REPEATABLE READ"},
    ]
    const subKinds = [
        {
            name: "single-ref(demo_feature_ticket)",
            ownerTable: "demo_warehouse",
            subTable: "demo_feature_ticket",
            subTypeId: metaIds.tk_id,
            stageInsertSql: "",
            createOwner: async tag => createWarehouse(`P9W${whSeq++}`, `P9_WH_${tag}`),
            insertPayload: (ownerRef, tag) => `jsonb_build_object('-2','P9_TK_${tag}','-8','${ownerRef}')`,
            updatePayload: (subRef, verExpr, ownerRef, tag) =>
                `jsonb_build_object('-1','${subRef}','-16',${verExpr},'-2','P9_TK_MV_${tag}','-8','${ownerRef}')`,
            trackSub: ref => cleanup.tickets.push(ref),
        },
        {
            name: "md_ref_union(demo_attachment)",
            ownerTable: "demo_sku",
            subTable: "demo_attachment",
            subTypeId: metaIds.att_id,
            stageInsertSql: `
                CREATE TEMP TABLE IF NOT EXISTS a_blob_upload(field_id integer PRIMARY KEY, mime uuid, clear boolean NOT NULL, data bytea, candidate_rel regclass);
                DELETE FROM a_blob_upload;
                INSERT INTO a_blob_upload VALUES (1, NULL, false, 'p9-bytes'::bytea, NULL);
            `,
            createOwner: async tag => createSku(`P9_SKU_${tag}`),
            insertPayload: (ownerRef, tag) =>
                `jsonb_build_object('-2','P9_AT_${tag}','${metaIds.att_file_name_f}','p9_${tag}.txt','-8','${ownerRef}')`,
            updatePayload: (subRef, verExpr, ownerRef, tag) =>
                `jsonb_build_object('-1','${subRef}','-16',${verExpr},'-2','P9_AT_MV_${tag}','${metaIds.att_file_name_f}','p9_mv_${tag}.txt','-8','${ownerRef}')`,
            trackSub: ref => cleanup.attachments.push(ref),
        },
    ]

    for (const kind of subKinds) {
        for (const op of ["insert", "transfer"]) {
            for (const pair of ownerPairs) {
                // 2A: Writer starts first (holds uncommitted insert/transfer to owner A); deleter races on A.
                {
                    const ownerA = await kind.createOwner(`W1A_${op}_${pair.label.replace(/[^A-Za-z0-9]/g, "")}`)
                    let ownerB = null, existingSub = null
                    if (op === "transfer") {
                        ownerB = await kind.createOwner(`W1B_${pair.label.replace(/[^A-Za-z0-9]/g, "")}`)
                        existingSub = await s1.query(`
                            DO $$
                            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
                            BEGIN
                                ${kind.stageInsertSql}
                                r.failed := false;
                                CALL a_call_json_save_obj(actor, r, '${kind.subTypeId}', ${kind.insertPayload(ownerB, "SEED1")}, saved);
                                ASSERT NOT r.failed, r.msg::text;
                                PERFORM set_config('r1.conc_sub', saved->>'-1', false);
                            END $$;
                            SELECT current_setting('r1.conc_sub');
                        `)
                        kind.trackSub(existingSub)
                    }
                    // Deleter opens transaction and establishes its snapshot BEFORE writer writes.
                    await s1.query(`BEGIN ISOLATION LEVEL ${pair.deleterIso}; SELECT count(*) FROM ${kind.subTable} WHERE owner$ = '${ownerA}';`)
                    await s2.query(`BEGIN ISOLATION LEVEL ${pair.writerIso};`)
                    const writtenSub = await s2.query(`
                        DO $$
                        DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb; v bigint;
                        BEGIN
                            ${op === "insert" ? kind.stageInsertSql : `SELECT version$ INTO STRICT v FROM ${kind.subTable} WHERE ref$ = '${existingSub}';`}
                            r.failed := false;
                            CALL a_call_json_save_obj(actor, r, '${kind.subTypeId}', ${
                                op === "insert"
                                    ? kind.insertPayload(ownerA, "W1")
                                    : kind.updatePayload(existingSub, "v", ownerA, "W1")
                            }, saved);
                            ASSERT NOT r.failed, r.msg::text;
                            PERFORM set_config('r1.conc_sub_w1', saved->>'-1', false);
                        END $$;
                        SELECT current_setting('r1.conc_sub_w1');
                    `)
                    kind.trackSub(writtenSub)

                    const deletePromise = s1.query(`
                        DO $$
                        DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; removed boolean; row_a ${kind.ownerTable};
                        BEGIN
                            SELECT * INTO STRICT row_a FROM ${kind.ownerTable} WHERE ref$ = '${ownerA}';
                            r.failed := false;
                            CALL a_call_delete_obj(actor, r, row_a, removed);
                            IF current_setting('transaction_isolation') = 'repeatable read' THEN
                                RAISE EXCEPTION 'Repeatable read deleter must hit serialization_failure when a concurrent writer attached a subordinate';
                            END IF;
                            ASSERT NOT r.failed AND removed, r.msg::text;
                        EXCEPTION WHEN serialization_failure THEN
                            IF current_setting('transaction_isolation') <> 'repeatable read' THEN RAISE; END IF;
                        END $$;
                    `)
                    assert.ok(await waitForLock(pid1),
                        `POST208-09 (${kind.name}/${op}/${pair.label} writer-first): deleter must wait on owner lock`)
                    await s2.query("COMMIT;")
                    await deletePromise
                    await s1.query("COMMIT;")

                    const state = JSON.parse(await observer.query(`
                        SELECT jsonb_build_object(
                            'owner_exists', EXISTS (SELECT FROM ${kind.ownerTable} WHERE ref$ = '${ownerA}'),
                            'sub_exists', EXISTS (SELECT FROM ${kind.subTable} WHERE ref$ = '${writtenSub}'),
                            'sub_owner', (SELECT owner$::text FROM ${kind.subTable} WHERE ref$ = '${writtenSub}')
                        );
                    `))
                    if (pair.deleterIso === "READ COMMITTED") {
                        assert.deepEqual(state, {owner_exists: false, sub_exists: false, sub_owner: null},
                            `POST208-09 (${kind.name}/${op}/${pair.label} writer-first): RC deleter must cascade the newly committed subordinate`)
                    } else {
                        assert.deepEqual(state, {owner_exists: true, sub_exists: true, sub_owner: ownerA},
                            `POST208-09 (${kind.name}/${op}/${pair.label} writer-first): RR deleter must roll back on 40001 keeping owner and subordinate consistent`)
                    }
                }

                // 2B: Deleter starts first on owner A; writer races with insert or transfer B->A.
                {
                    const ownerA = await kind.createOwner(`D1A_${op}_${pair.label.replace(/[^A-Za-z0-9]/g, "")}`)
                    let ownerB = null, existingSub = null
                    if (op === "transfer") {
                        ownerB = await kind.createOwner(`D1B_${pair.label.replace(/[^A-Za-z0-9]/g, "")}`)
                        existingSub = await s1.query(`
                            DO $$
                            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
                            BEGIN
                                ${kind.stageInsertSql}
                                r.failed := false;
                                CALL a_call_json_save_obj(actor, r, '${kind.subTypeId}', ${kind.insertPayload(ownerB, "SEED2")}, saved);
                                ASSERT NOT r.failed, r.msg::text;
                                PERFORM set_config('r1.conc_sub2', saved->>'-1', false);
                            END $$;
                            SELECT current_setting('r1.conc_sub2');
                        `)
                        kind.trackSub(existingSub)
                    }
                    await s1.query(`BEGIN ISOLATION LEVEL ${pair.deleterIso};`)
                    // Writer establishes its snapshot BEFORE deleter commits so owner A is visible in writer's snapshot.
                    await s2.query(`BEGIN ISOLATION LEVEL ${pair.writerIso}; SELECT count(*) FROM ${kind.ownerTable} WHERE ref$ = '${ownerA}';`)
                    await s1.query(`
                        DO $$
                        DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; removed boolean; row_a ${kind.ownerTable};
                        BEGIN
                            SELECT * INTO STRICT row_a FROM ${kind.ownerTable} WHERE ref$ = '${ownerA}';
                            r.failed := false;
                            CALL a_call_delete_obj(actor, r, row_a, removed);
                            ASSERT NOT r.failed AND removed, r.msg::text;
                        END $$;
                    `)
                    const writePromise = s2.query(`
                        DO $$
                        DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb; v bigint;
                        BEGIN
                            ${op === "insert" ? kind.stageInsertSql : `SELECT version$ INTO STRICT v FROM ${kind.subTable} WHERE ref$ = '${existingSub}';`}
                            r.failed := false;
                            CALL a_call_json_save_obj(actor, r, '${kind.subTypeId}', ${
                                op === "insert"
                                    ? kind.insertPayload(ownerA, "D1")
                                    : kind.updatePayload(existingSub, "v", ownerA, "D1")
                            }, saved);
                            -- Under READ COMMITTED the attachment's BeforeWrite may
                            -- already see the deletion before the owner guard runs.
                            ASSERT r.failed AND (r.msg::text LIKE '%Owner object does not exist%'
                                OR ('${kind.subTable}'='demo_attachment'
                                    AND current_setting('transaction_isolation')='read committed'
                                    AND r.msg::text LIKE '%Choose an existing warehouse document or SKU.%'
                                    AND NOT EXISTS (SELECT FROM ${kind.ownerTable} WHERE ref$='${ownerA}'))),
                                'Write targeting deleted owner must fail cleanly: ' || coalesce(r.msg::text, '');
                        EXCEPTION WHEN serialization_failure THEN
                            IF current_setting('transaction_isolation') <> 'repeatable read' THEN RAISE; END IF;
                        END $$;
                    `)
                    assert.ok(await waitForLock(pid2),
                        `POST208-09 (${kind.name}/${op}/${pair.label} deleter-first): writer must wait on owner lock`)
                    await s1.query("COMMIT;")
                    await writePromise
                    await s2.query("COMMIT;")

                    const orphan = JSON.parse(await observer.query(`
                        SELECT jsonb_build_object(
                            'owner_a_exists', EXISTS (SELECT FROM ${kind.ownerTable} WHERE ref$ = '${ownerA}'),
                            'subs_for_a', (SELECT count(*) FROM ${kind.subTable} WHERE owner$ = '${ownerA}'),
                            'moved_still_at_b', ${op === "transfer" ? `EXISTS (SELECT FROM ${kind.subTable} WHERE ref$ = '${existingSub}' AND owner$ = '${ownerB}')` : "true"}
                        );
                    `))
                    assert.deepEqual(orphan, {owner_a_exists: false, subs_for_a: 0, moved_still_at_b: true},
                        `POST208-09 (${kind.name}/${op}/${pair.label} deleter-first): zero orphans referencing deleted owner A`)
                }
            }
        }
        console.log(`PASS POST208-09 concurrent subordinate insert & transfer (B->A) for ${kind.name}`)
    }

    // =========================================================================
    // 3. POST208-03: Concurrent write to initially empty master$ register
    //    (demo_sku_value) racing direct owner (demo_sku) deletion.
    // =========================================================================
    const {reg_id: regId, sku_f: skuF, prop_f: propF, val_f: valF, origin_prop: propRef} = metaIds
    for (const isolation of ["READ COMMITTED", "REPEATABLE READ"]) {
        // 3A: Deleter starts first on empty register; writer races with batch write ('write') and editor ('create')
        for (const mode of ["batch", "editor"]) {
            const skuRef = await createSku(`CONC_DEL1_${isolation.replace(" ", "_")}_${mode}`)
            await s1.query(`BEGIN ISOLATION LEVEL ${isolation};`)
            await s2.query(`BEGIN ISOLATION LEVEL ${isolation}; SELECT count(*) FROM demo_sku WHERE ref$ = '${skuRef}';`)
            await s1.query(`
                DO $$
                DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; removed boolean; sku_row demo_sku;
                BEGIN
                    SELECT * INTO STRICT sku_row FROM demo_sku WHERE ref$ = '${skuRef}';
                    r.failed := false;
                    CALL a_call_delete_obj(actor, r, sku_row, removed);
                    ASSERT NOT r.failed AND removed, r.msg::text;
                END $$;
            `)
            const writePromise = s2.query(mode === "batch" ? `
                DO $$
                DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
                BEGIN
                    r.failed := false;
                    CALL a_call_json_info_register(actor, r, '${regId}', 'write',
                        jsonb_build_array(jsonb_build_object('${skuF}','${skuRef}','${propF}','${propRef}','${valF}',jsonb_build_array(3,'race-val'))),
                        '{}'::jsonb, saved);
                    ASSERT r.failed AND r.msg::text LIKE '%Master object does not exist%',
                        'Batch write to deleted master must fail on missing master: ' || coalesce(r.msg::text, '');
                EXCEPTION WHEN serialization_failure THEN
                    IF current_setting('transaction_isolation') <> 'repeatable read' THEN RAISE; END IF;
                END $$;
            ` : `
                DO $$
                DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
                BEGIN
                    r.failed := false;
                    CALL a_call_json_info_register_editor(actor, r, '${regId}', 'create',
                        jsonb_build_object('${skuF}','${skuRef}','${propF}','${propRef}'), NULL,
                        jsonb_build_object('${skuF}','${skuRef}','${propF}','${propRef}','${valF}',jsonb_build_array(3,'race-val')), saved);
                    ASSERT r.failed, 'Editor create to deleted master must fail: ' || coalesce(saved::text, '');
                EXCEPTION WHEN serialization_failure THEN
                    IF current_setting('transaction_isolation') <> 'repeatable read' THEN RAISE; END IF;
                END $$;
            `)
            assert.ok(await waitForLock(pid2), `POST208-03 (${isolation}/${mode}): writer must wait on master lock held by deleter`)
            await s1.query("COMMIT;")
            await writePromise
            await s2.query("COMMIT;")
            const orphan = await observer.query(`
                SELECT EXISTS (SELECT FROM demo_sku WHERE ref$ = '${skuRef}')
                    OR EXISTS (SELECT FROM demo_sku_value WHERE sku$ = '${skuRef}');
            `)
            assert.equal(orphan, "f", `POST208-03 (${isolation}/${mode} deleter-first): no orphan row may remain`)
        }

        // 3B: Writer starts first on initially empty register; deleter races with snapshot already taken
        const skuRef2 = await createSku(`CONC_WR1_${isolation.replace(" ", "_")}`)
        await s1.query(`BEGIN ISOLATION LEVEL ${isolation}; SELECT count(*) FROM demo_sku_value WHERE sku$ = '${skuRef2}';`)
        await s2.query(`BEGIN ISOLATION LEVEL ${isolation};`)
        await s2.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; saved jsonb;
            BEGIN
                r.failed := false;
                CALL a_call_json_info_register(actor, r, '${regId}', 'write',
                    jsonb_build_array(jsonb_build_object('${skuF}','${skuRef2}','${propF}','${propRef}','${valF}',jsonb_build_array(3,'writer-first'))),
                    '{}'::jsonb, saved);
                ASSERT NOT r.failed, r.msg::text;
            END $$;
        `)
        const deletePromise = s1.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; removed boolean; sku_row demo_sku;
            BEGIN
                SELECT * INTO STRICT sku_row FROM demo_sku WHERE ref$ = '${skuRef2}';
                r.failed := false;
                CALL a_call_delete_obj(actor, r, sku_row, removed);
                IF current_setting('transaction_isolation') = 'repeatable read' THEN
                    RAISE EXCEPTION 'Repeatable read deleter must hit serialization_failure when a concurrent writer inserted a master row';
                END IF;
                ASSERT NOT r.failed AND removed, r.msg::text;
            EXCEPTION WHEN serialization_failure THEN
                IF current_setting('transaction_isolation') <> 'repeatable read' THEN RAISE; END IF;
            END $$;
        `)
        assert.ok(await waitForLock(pid1), `POST208-03 (${isolation} writer-first): deleter must wait on master lock held by writer`)
        await s2.query("COMMIT;")
        await deletePromise
        await s1.query("COMMIT;")
        const state2b = JSON.parse(await observer.query(`
            SELECT jsonb_build_object(
                'sku_exists', EXISTS (SELECT FROM demo_sku WHERE ref$ = '${skuRef2}'),
                'val_exists', EXISTS (SELECT FROM demo_sku_value WHERE sku$ = '${skuRef2}')
            );
        `))
        if (isolation === "READ COMMITTED") {
            assert.deepEqual(state2b, {sku_exists: false, val_exists: false},
                "POST208-03 (READ COMMITTED writer-first): deleter must observe and clear the newly committed row")
        } else {
            assert.deepEqual(state2b, {sku_exists: true, val_exists: true},
                "POST208-03 (REPEATABLE READ writer-first): deleter rolls back on 40001 so owner and value stay consistent")
        }
        console.log(`PASS POST208-03 empty-register master write vs delete concurrency under ${isolation}`)
    }

    // =========================================================================
    // 4. POST208-26: Deferred non-empty recorder register write after committed
    //    document deletion (3-transaction flow) AND during concurrent deletion.
    // =========================================================================
    {
        const ids26 = JSON.parse(await observer.query(`
            SELECT jsonb_build_object(
                'wh', (SELECT ref$::text FROM demo_warehouse WHERE NOT coalesce(is_group$, false) ORDER BY ref$ LIMIT 1),
                'sku', (SELECT ref$::text FROM demo_sku WHERE NOT coalesce(is_group$, false) ORDER BY ref$ LIMIT 1)
            );
        `))
        const balSql = `SELECT coalesce((SELECT quantity$::numeric FROM "demo_sku_stock$balance" WHERE warehouse$ = '${ids26.wh}' AND sku$ = '${ids26.sku}'), 0)::text;`
        const baseBal = await observer.query(balSql)

        // 4A. Three-transaction committed delete -> deferred replace and append must be refused; empty replace still clears.
        await s1.query("BEGIN;")
        const docRef1 = await s1.query(`
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; doc_row demo_purchase_receipt;
            BEGIN
                SELECT d.* INTO STRICT doc_row FROM demo_purchase_receipt d
                 WHERE cardinality(d.lines$) > 0 LIMIT 1;
                doc_row.ref$ := NULL; doc_row.version$ := 0; doc_row.code$ := NULL; doc_row.predefined_name$ := NULL;
                doc_row.posted$ := true; doc_row.is_deleted$ := false;
                SELECT greatest(localtimestamp, max(date$) + interval '1 day') INTO doc_row.date$ FROM demo_purchase_receipt;
                r.failed := false;
                CALL a_call_save_obj(actor, r, doc_row);
                ASSERT NOT r.failed, r.msg::text;
                PERFORM set_config('r1.p26_doc', doc_row.ref$::text, false);
            END $$;
            SELECT current_setting('r1.p26_doc');
        `)
        cleanup.docs.push(docRef1)
        await s1.query("COMMIT;")

        // Tx 2: unpost and delete, then commit.
        await s2.query(`
            BEGIN;
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; doc_row demo_purchase_receipt; removed boolean;
            BEGIN
                SELECT * INTO STRICT doc_row FROM demo_purchase_receipt WHERE ref$ = '${docRef1}';
                doc_row.posted$ := false;
                r.failed := false;
                CALL a_call_save_obj(actor, r, doc_row);
                ASSERT NOT r.failed, r.msg::text;
                r := NULL; r.failed := false;
                CALL a_call_delete_obj(actor, r, doc_row, removed);
                ASSERT NOT r.failed AND removed, r.msg::text;
            END $$;
            COMMIT;
        `)
        assert.equal(await observer.query(`SELECT EXISTS (SELECT FROM demo_purchase_receipt WHERE ref$ = '${docRef1}');`), "f")
        assert.equal(await observer.query(`SELECT count(*) FROM demo_sku_stock WHERE recorder$ = '${docRef1}';`), "0")
        assert.equal(await observer.query(balSql), baseBal)

        // Tx 3: deferred replace and append with active +7 movement must fail; empty replace must succeed.
        await s1.query(`
            BEGIN;
            DO $$
            DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; mv demo_sku_stock; mv_rows demo_sku_stock[];
            BEGIN
                mv.is_debit$ := true; mv.active$ := true; mv.rn$ := 1; mv.period$ := localtimestamp;
                mv.recorder$ := '${docRef1}'; mv.warehouse$ := '${ids26.wh}'; mv.sku$ := '${ids26.sku}'; mv.quantity$ := 7;
                mv_rows := ARRAY[mv]; r.failed := false;
                CALL a_call_save_register_set(actor, r, '${docRef1}'::uuid, mv_rows, 'replace');
                ASSERT r.failed AND r.msg::text LIKE '%recorder was deleted or does not exist%', format('Tx3 replace must fail: %s', r.msg);

                mv_rows := ARRAY[mv]; r := NULL; r.failed := false;
                CALL a_call_save_register_set(actor, r, '${docRef1}'::uuid, mv_rows, 'append');
                ASSERT r.failed AND r.msg::text LIKE '%recorder was deleted or does not exist%', format('Tx3 append must fail: %s', r.msg);

                mv_rows := '{}'; r := NULL; r.failed := false;
                CALL a_call_save_register_set(actor, r, '${docRef1}'::uuid, mv_rows, 'replace');
                ASSERT NOT r.failed, format('Tx3 empty replace clearing must succeed: %s', r.msg);
            END $$;
            COMMIT;
        `)
        assert.equal(await observer.query(`SELECT count(*) FROM demo_sku_stock WHERE recorder$ = '${docRef1}';`), "0")
        assert.equal(await observer.query(balSql), baseBal)

        // 4B. Concurrent deletion vs append and replace: writer blocks on FOR KEY SHARE and fails once delete commits.
        for (const mode of ["append", "replace"]) {
            const docRef2 = await s1.query(`
                DO $$
                DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; doc_row demo_purchase_receipt;
                BEGIN
                    SELECT d.* INTO STRICT doc_row FROM demo_purchase_receipt d LIMIT 1;
                    doc_row.ref$ := NULL; doc_row.version$ := 0; doc_row.code$ := NULL; doc_row.predefined_name$ := NULL;
                    doc_row.posted$ := false; doc_row.is_deleted$ := false;
                    SELECT greatest(localtimestamp, max(date$) + interval '1 day') INTO doc_row.date$ FROM demo_purchase_receipt;
                    r.failed := false;
                    CALL a_call_save_obj(actor, r, doc_row);
                    ASSERT NOT r.failed, r.msg::text;
                    PERFORM set_config('r1.p26_doc2', doc_row.ref$::text, false);
                END $$;
                SELECT current_setting('r1.p26_doc2');
            `)
            cleanup.docs.push(docRef2)
            await s1.query(`
                BEGIN;
                DO $$
                DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; doc_row demo_purchase_receipt; removed boolean;
                BEGIN
                    SELECT * INTO STRICT doc_row FROM demo_purchase_receipt WHERE ref$ = '${docRef2}';
                    r.failed := false;
                    CALL a_call_delete_obj(actor, r, doc_row, removed);
                    ASSERT NOT r.failed AND removed, r.msg::text;
                END $$;
            `)
            await s2.query("BEGIN;")
            const writePromise = s2.query(`
                DO $$
                DECLARE actor a_ctx := pg_temp.conc_actor(); r a_result; mv demo_sku_stock; mv_rows demo_sku_stock[];
                BEGIN
                    mv.is_debit$ := true; mv.active$ := true; mv.rn$ := 1; mv.period$ := localtimestamp;
                    mv.recorder$ := '${docRef2}'; mv.warehouse$ := '${ids26.wh}'; mv.sku$ := '${ids26.sku}'; mv.quantity$ := 7;
                    mv_rows := ARRAY[mv]; r.failed := false;
                    CALL a_call_save_register_set(actor, r, '${docRef2}'::uuid, mv_rows, '${mode}');
                    -- The shared recorder identity lock precedes the row lookup.
                    -- After the deleter commits, READ COMMITTED sees no recorder.
                    ASSERT r.failed AND r.msg::text LIKE '%The recorder was deleted or does not exist%', format('Concurrent ${mode} must fail: %s', r.msg);
                END $$;
            `)
            assert.ok(await waitForLock(pid2), `POST208-26 (${mode}): register writer must wait on deleting recorder`)
            assert.equal(await observer.query(`SELECT ${pid1}=ANY(pg_blocking_pids(${pid2}));`), "t")
            await s1.query("COMMIT;")
            await writePromise
            await s2.query("COMMIT;")
            assert.equal(await observer.query(`SELECT count(*) FROM demo_sku_stock WHERE recorder$ = '${docRef2}';`), "0")
            assert.equal(await observer.query(balSql), baseBal)
        }
        console.log("PASS POST208-26 committed post-delete and concurrent delete recorder register writes (append & replace)")
    }

    // =========================================================================
    // 5. POST208-28, POST208-32, POST208-34, POST208-36: Verify REAL psql client
    //    T2L01 NOTICE stream for nested public a_call_delete_obj inside marked
    //    batches and direct deletions, successful nested deletion status
    //    ('deleted', not 'changed'), confirmed selection boundary for nested
    //    cascades (both allowed & refused/changed), and strict queue/scope
    //    privileges & ownership validation.
    // =========================================================================
    {
        const batchReqId = randomUUID()
        const directReqId = randomUUID()
        const batchOkReqId = randomUUID()
        const nestedCascadeOkReqId = randomUUID()
        const nestedCascadeOutReqId = randomUUID()
        const nestedCascadeChgReqId = randomUUID()
        const p28Sql = `
\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = ${schema}, pg_temp;
SET LOCAL typeser.environment = 'dev';
CREATE TEMP TABLE p28_hook(on_ref uuid, nested_ref uuid, refuse boolean, propagate_failure boolean NOT NULL DEFAULT false, bump_ref uuid DEFAULT NULL) ON COMMIT DROP;
CREATE TEMP SEQUENCE p28_priv_checks;
ALTER FUNCTION a_before_delete_trigger_dispatch(text,a_ctx,a_result,a_delete_ctx) RENAME TO p28_orig_bd;
CREATE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx)
RETURNS a_result LANGUAGE plpgsql AS $bd$
DECLARE
    h record;
    w_row demo_warehouse;
    nested_res a_result;
    nested_removed boolean;
    audit_tok text;
    audit_tbl text;
    nested_tbl text;
    scope_tok text;
    scope_tbl text;
    nested_err text;
BEGIN
    IF in_trigger_name = 'event_p28_probe' THEN
        -- POST208-34 & POST208-36: verify live delete audit/nested/scope queues deny INSERT and SELECT to r1_runtime
        audit_tok := nullif(current_setting('r1.delete_audit_token', true), '');
        IF audit_tok IS NULL OR audit_tok !~ '^[0-9a-f]{32}$' THEN
            RAISE EXCEPTION 'POST208-34: missing or invalid r1.delete_audit_token during BeforeDelete: %', audit_tok;
        END IF;
        audit_tbl := format('pg_temp.%I', 'a_del_audit_' || audit_tok);
        nested_tbl := format('pg_temp.%I', 'a_del_nested_' || audit_tok);
        IF has_table_privilege('r1_runtime', audit_tbl, 'INSERT')
           OR has_table_privilege('r1_runtime', audit_tbl, 'SELECT')
           OR has_table_privilege('r1_runtime', nested_tbl, 'INSERT')
           OR has_table_privilege('r1_runtime', nested_tbl, 'SELECT') THEN
            RAISE EXCEPTION 'POST208-34: r1_runtime must not have INSERT or SELECT on live audit queues % / %', audit_tbl, nested_tbl;
        END IF;
        scope_tok := nullif(current_setting('r1.delete_scope_token', true), '');
        IF scope_tok IS NOT NULL THEN
            scope_tbl := format('pg_temp.%I', 'a_del_scope_' || scope_tok);
            IF has_table_privilege('r1_runtime', scope_tbl, 'INSERT')
               OR has_table_privilege('r1_runtime', scope_tbl, 'SELECT') THEN
                RAISE EXCEPTION 'POST208-36: r1_runtime must not have INSERT or SELECT on live scope table %', scope_tbl;
            END IF;
        END IF;
        PERFORM nextval('pg_temp.p28_priv_checks');
        FOR h IN SELECT * FROM p28_hook WHERE on_ref = in_write_ctx.ref LOOP
            IF h.bump_ref IS NOT NULL THEN
                UPDATE demo_warehouse SET "version$" = "version$" + 1 WHERE ref$ = h.bump_ref;
            END IF;
            SELECT * INTO STRICT w_row FROM demo_warehouse WHERE ref$ = h.nested_ref;
            nested_res := NULL; nested_res.failed := false;
            CALL a_call_delete_obj(in_ctx, nested_res, w_row, nested_removed);
            IF nested_res.failed OR NOT nested_removed THEN
                IF h.propagate_failure THEN
                    SELECT string_agg((substr(m, 3)::jsonb)->>'text', '; ' ORDER BY n) INTO nested_err
                      FROM unnest(nested_res.msg) WITH ORDINALITY logs(m, n) WHERE left(m, 2) = 'e:';
                    CALL a_log_error(in_result.msg, in_result.failed, coalesce(nested_err, 'Nested deletion refused'));
                    RETURN in_result;
                END IF;
                RAISE EXCEPTION 'Nested a_call_delete_obj failed: %', nested_res.msg;
            END IF;
            IF h.refuse THEN
                CALL a_log_error(in_result.msg, in_result.failed, 'P28 refused outer deletion');
            END IF;
        END LOOP;
        RETURN in_result;
    END IF;
    RETURN p28_orig_bd(in_trigger_name, in_ctx, in_result, in_write_ctx);
END $bd$;
UPDATE a_type_map SET before_delete = ARRAY['event_p28_probe'] WHERE type_name = 'demo_warehouse' AND t_typ = 't';
DO $p28$
DECLARE
    ctx a_ctx;
    res a_result;
    out_data jsonb;
    wh_sfx text := (SELECT right(id, 4) FROM a_type_map WHERE type_name = 'demo_warehouse' AND t_typ = 't');
    wh_tpl demo_warehouse;
    w1 uuid := ('00000000-0000-4000-8000-81000000' || wh_sfx)::uuid;
    w2 uuid := ('00000000-0000-4000-8000-82000000' || wh_sfx)::uuid;
    w3 uuid := ('00000000-0000-4000-8000-83000000' || wh_sfx)::uuid;
    w4 uuid := ('00000000-0000-4000-8000-84000000' || wh_sfx)::uuid;
    w5 uuid := ('00000000-0000-4000-8000-85000000' || wh_sfx)::uuid;
    w6 uuid := ('00000000-0000-4000-8000-86000000' || wh_sfx)::uuid;
    -- POST208-36 Scenario E: 3 selected marked warehouses (A, folder B, child C)
    p36_a1 uuid := ('00000000-0000-4000-8000-91000000' || wh_sfx)::uuid;
    p36_b1 uuid := ('00000000-0000-4000-8000-92000000' || wh_sfx)::uuid;
    p36_c1 uuid := ('00000000-0000-4000-8000-93000000' || wh_sfx)::uuid;
    -- POST208-36 Scenario F: selected [A2, B2], unmarked child C2 outside selection
    p36_a2 uuid := ('00000000-0000-4000-8000-94000000' || wh_sfx)::uuid;
    p36_b2 uuid := ('00000000-0000-4000-8000-95000000' || wh_sfx)::uuid;
    p36_c2 uuid := ('00000000-0000-4000-8000-96000000' || wh_sfx)::uuid;
    -- POST208-36 Scenario G: selected [A3, B3, C3], BeforeDelete(A3) bumps C3.version$ before nested delete(B3)
    p36_a3 uuid := ('00000000-0000-4000-8000-97000000' || wh_sfx)::uuid;
    p36_b3 uuid := ('00000000-0000-4000-8000-98000000' || wh_sfx)::uuid;
    p36_c3 uuid := ('00000000-0000-4000-8000-99000000' || wh_sfx)::uuid;
    w3_row demo_warehouse;
    removed boolean;
    spoof_tok text := '00000000000000000000000000000000';
    spoof_tbl text := 'pg_temp.a_del_audit_00000000000000000000000000000000';
    spoof_rejected boolean := false;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.is_debug := true;
    ctx.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(ctx);

    SELECT * INTO STRICT wh_tpl FROM demo_warehouse WHERE NOT coalesce(is_group$, false) LIMIT 1;
    wh_tpl."is_group$" := false;
    wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
    wh_tpl."predefined_name$" := NULL;
    wh_tpl."version$" := 0;
    wh_tpl."is_deleted$" := true;
    wh_tpl."ref$" := w1; wh_tpl."code$" := 'P28W1'; wh_tpl."description$" := 'P28W1'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."ref$" := w2; wh_tpl."code$" := 'P28W2'; wh_tpl."description$" := 'P28W2'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."ref$" := w3; wh_tpl."code$" := 'P28W3'; wh_tpl."description$" := 'P28W3'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."ref$" := w4; wh_tpl."code$" := 'P28W4'; wh_tpl."description$" := 'P28W4'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."ref$" := w5; wh_tpl."code$" := 'P28W5'; wh_tpl."description$" := 'P28W5'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."ref$" := w6; wh_tpl."code$" := 'P28W6'; wh_tpl."description$" := 'P28W6'; INSERT INTO demo_warehouse SELECT wh_tpl.*;

    -- Scenario A (POST208-28): Marked batch with W1 & W2. W1 deletes W2 via public a_call_delete_obj then refuses W1;
    -- batch then deletes W2 on its own turn. Client must receive exactly ONE Delete NOTICE (for W2).
    ctx.request_id := '${batchReqId}'::uuid;
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[w1, w2], true, out_data);
    IF jsonb_array_length(out_data) <> 2 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'ready') THEN
        RAISE EXCEPTION 'POST208-28 dry-run failed: %', out_data;
    END IF;
    INSERT INTO p28_hook(on_ref, nested_ref, refuse) VALUES (w1, w2, true);
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[w1, w2], false, out_data);
    DELETE FROM p28_hook;
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = w1::text AND x->>'status' = 'refused')
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = w2::text AND x->>'status' = 'deleted')
       OR NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = w1)
       OR EXISTS (SELECT FROM demo_warehouse WHERE ref$ = w2) THEN
        RAISE EXCEPTION 'POST208-28 marked batch state mismatch: %', out_data;
    END IF;

    -- Scenario B (POST208-28): Direct a_call_delete_obj(W3) whose BeforeDelete deletes W4 via a_call_delete_obj then refuses W3.
    -- Client must receive ZERO Delete NOTICE events.
    ctx.request_id := '${directReqId}'::uuid;
    INSERT INTO p28_hook(on_ref, nested_ref, refuse) VALUES (w3, w4, true);
    SELECT * INTO STRICT w3_row FROM demo_warehouse WHERE ref$ = w3;
    res := NULL; res.failed := false;
    CALL a_call_delete_obj(ctx, res, w3_row, removed);
    DELETE FROM p28_hook;
    IF NOT res.failed OR removed
       OR NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = w3)
       OR NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = w4) THEN
        RAISE EXCEPTION 'POST208-28 direct nested delete did not roll back cleanly';
    END IF;

    -- Scenario C (POST208-32): Marked batch with W5 & W6. W5 deletes W6 via public a_call_delete_obj and succeeds.
    -- Both W5 and W6 must get status='deleted' (not 'changed'), both rows must be absent, and client must receive
    -- exactly TWO Delete NOTICE events (one for W6, one for W5).
    ctx.request_id := '${batchOkReqId}'::uuid;
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[w5, w6], true, out_data);
    IF jsonb_array_length(out_data) <> 2 OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'ready') THEN
        RAISE EXCEPTION 'POST208-32 dry-run failed: %', out_data;
    END IF;
    INSERT INTO p28_hook(on_ref, nested_ref, refuse) VALUES (w5, w6, false);
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[w5, w6], false, out_data);
    DELETE FROM p28_hook;
    IF jsonb_array_length(out_data) <> 2
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = w5::text AND x->>'status' = 'deleted')
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = w6::text AND x->>'status' = 'deleted')
       OR EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (w5, w6)) THEN
        RAISE EXCEPTION 'POST208-32 successful nested delete must report both deleted: %', out_data;
    END IF;

    -- Scenario E (POST208-36 control): Selected [A1, B1, C1] where B1 is a marked folder and C1 is its marked child.
    -- BeforeDelete(A1) calls public a_call_delete_obj(B1), cascading into confirmed C1. All 3 must get status='deleted'
    -- and client must receive exactly THREE Delete NOTICE events (one each for C1, B1, A1).
    wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
    wh_tpl."is_deleted$" := true; wh_tpl."is_group$" := false;
    wh_tpl."ref$" := p36_a1; wh_tpl."code$" := 'P36A1'; wh_tpl."description$" := 'P36A1'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."is_group$" := true;
    wh_tpl."ref$" := p36_b1; wh_tpl."code$" := 'P36B1'; wh_tpl."description$" := 'P36B1'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."is_group$" := false; wh_tpl."parent$" := p36_b1;
    wh_tpl."ref$" := p36_c1; wh_tpl."code$" := 'P36C1'; wh_tpl."description$" := 'P36C1'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    ctx.request_id := '${nestedCascadeOkReqId}'::uuid;
    INSERT INTO p28_hook(on_ref, nested_ref, refuse) VALUES (p36_a1, p36_b1, false);
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[p36_a1, p36_b1, p36_c1], false, out_data);
    DELETE FROM p28_hook;
    IF jsonb_array_length(out_data) <> 3
       OR EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'status' <> 'deleted')
       OR EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (p36_a1, p36_b1, p36_c1)) THEN
        RAISE EXCEPTION 'POST208-36 control nested cascade within confirmed set failed: %', out_data;
    END IF;

    -- Scenario F (POST208-36 boundary enforcement): Selected [A2, B2], while child C2 under folder B2 is NOT selected/marked.
    -- BeforeDelete(A2) calls public a_call_delete_obj(B2); nested cascade to unconfirmed C2 must be refused atomically,
    -- preserving A2, B2, C2 and emitting ZERO Delete NOTICE events.
    wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
    wh_tpl."is_deleted$" := true; wh_tpl."is_group$" := false;
    wh_tpl."ref$" := p36_a2; wh_tpl."code$" := 'P36A2'; wh_tpl."description$" := 'P36A2'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."is_group$" := true;
    wh_tpl."ref$" := p36_b2; wh_tpl."code$" := 'P36B2'; wh_tpl."description$" := 'P36B2'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."is_group$" := false; wh_tpl."is_deleted$" := false; wh_tpl."parent$" := p36_b2;
    wh_tpl."ref$" := p36_c2; wh_tpl."code$" := 'P36C2'; wh_tpl."description$" := 'P36C2'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    ctx.request_id := '${nestedCascadeOutReqId}'::uuid;
    INSERT INTO p28_hook(on_ref, nested_ref, refuse, propagate_failure) VALUES (p36_a2, p36_b2, false, true);
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[p36_a2, p36_b2], false, out_data);
    DELETE FROM p28_hook;
    IF jsonb_array_length(out_data) <> 2
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p36_a2::text AND x->>'status' = 'refused' AND x->>'reason' LIKE '%outside the confirmed marked set%')
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p36_b2::text AND x->>'status' = 'blocked')
       OR (SELECT count(*) FROM demo_warehouse WHERE ref$ IN (p36_a2, p36_b2, p36_c2)) <> 3 THEN
        RAISE EXCEPTION 'POST208-36 unconfirmed nested cascade child must be refused and preserved: %', out_data;
    END IF;

    -- Scenario G (POST208-36 changed confirmed child): Selected [A3, B3, C3] (all marked), BeforeDelete(A3) mutates
    -- C3.version$ before calling a_call_delete_obj(B3). A3 must be refused & rolled back (restoring C3.version$=0),
    -- allowing C3 and B3 to delete cleanly on their own turns (2 Delete NOTICEs: C3 and B3, 0 for A3).
    wh_tpl."parent$" := ('00000000-0000-0000-0000-00000000' || wh_sfx)::uuid;
    wh_tpl."is_deleted$" := true; wh_tpl."is_group$" := false;
    wh_tpl."ref$" := p36_a3; wh_tpl."code$" := 'P36A3'; wh_tpl."description$" := 'P36A3'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."is_group$" := true;
    wh_tpl."ref$" := p36_b3; wh_tpl."code$" := 'P36B3'; wh_tpl."description$" := 'P36B3'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    wh_tpl."is_group$" := false; wh_tpl."parent$" := p36_b3;
    wh_tpl."ref$" := p36_c3; wh_tpl."code$" := 'P36C3'; wh_tpl."description$" := 'P36C3'; INSERT INTO demo_warehouse SELECT wh_tpl.*;
    ctx.request_id := '${nestedCascadeChgReqId}'::uuid;
    INSERT INTO p28_hook(on_ref, nested_ref, refuse, propagate_failure, bump_ref) VALUES (p36_a3, p36_b3, false, true, p36_c3);
    res := NULL; res.failed := false;
    CALL a_call_delete_marked_objects(ctx, res, ARRAY[p36_a3, p36_b3, p36_c3], false, out_data);
    DELETE FROM p28_hook;
    IF jsonb_array_length(out_data) <> 3
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p36_a3::text AND x->>'status' = 'refused' AND x->>'reason' LIKE '%changed before nested deletion%')
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p36_b3::text AND x->>'status' = 'deleted')
       OR NOT EXISTS (SELECT FROM jsonb_array_elements(out_data) x WHERE x->>'ref' = p36_c3::text AND x->>'status' = 'deleted')
       OR NOT EXISTS (SELECT FROM demo_warehouse WHERE ref$ = p36_a3)
       OR EXISTS (SELECT FROM demo_warehouse WHERE ref$ IN (p36_b3, p36_c3)) THEN
        RAISE EXCEPTION 'POST208-36 mutated child before nested cascade mismatch: %', out_data;
    END IF;

    -- Scenario D (POST208-34 & POST208-36): Verify privilege probe executed on live queues and spoofed tokens are rejected.
    IF NOT (SELECT is_called AND last_value >= 10 FROM pg_temp.p28_priv_checks) THEN
        RAISE EXCEPTION 'POST208-34 privilege check did not execute across live delete queues';
    END IF;
    BEGIN
        PERFORM set_config('r1.delete_audit_token', spoof_tok, true);
        SELECT * INTO STRICT w3_row FROM demo_warehouse WHERE ref$ = w3;
        res := NULL; res.failed := false;
        CALL a_call_delete_obj(ctx, res, w3_row, removed);
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE '%Delete audit queue does not belong to the active operation%' THEN
            spoof_rejected := true;
        ELSE
            RAISE;
        END IF;
    END;
    PERFORM set_config('r1.delete_audit_token', '', true);
    IF NOT spoof_rejected THEN
        RAISE EXCEPTION 'POST208-34 spoofed missing audit queue token must be rejected';
    END IF;
    spoof_rejected := false;
    EXECUTE format('CREATE TEMP TABLE %s (seq bigint) ON COMMIT DROP', spoof_tbl);
    BEGIN
        PERFORM set_config('r1.delete_audit_token', spoof_tok, true);
        SELECT * INTO STRICT w3_row FROM demo_warehouse WHERE ref$ = w3;
        res := NULL; res.failed := false;
        CALL a_call_delete_obj(ctx, res, w3_row, removed);
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE '%Delete audit queue does not belong to the active operation%' THEN
            spoof_rejected := true;
        ELSE
            RAISE;
        END IF;
    END;
    PERFORM set_config('r1.delete_audit_token', '', true);
    EXECUTE format('DROP TABLE IF EXISTS %s', spoof_tbl);
    IF NOT spoof_rejected THEN
        RAISE EXCEPTION 'POST208-34 spoofed unmarked temp table must be rejected';
    END IF;
    spoof_rejected := false;
    BEGIN
        PERFORM set_config('r1.delete_scope_token', spoof_tok, true);
        SELECT * INTO STRICT w3_row FROM demo_warehouse WHERE ref$ = w3;
        res := NULL; res.failed := false;
        CALL a_call_delete_obj(ctx, res, w3_row, removed);
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM LIKE '%Delete scope does not belong to the active operation%' THEN
            spoof_rejected := true;
        ELSE
            RAISE;
        END IF;
    END;
    PERFORM set_config('r1.delete_scope_token', '', true);
    IF NOT spoof_rejected THEN
        RAISE EXCEPTION 'POST208-36 spoofed scope token must be rejected';
    END IF;
END $p28$;
ROLLBACK;
`
        const child = spawn(process.env.PSQL ?? "psql", ["-X", "-w", "-v", "ON_ERROR_STOP=1", "-d", DISPOSABLE_TEST_DB], {windowsHide: true})
        let p28Out = "", p28Err = ""
        child.stdout.setEncoding("utf8").on("data", d => { p28Out += d })
        child.stderr.setEncoding("utf8").on("data", d => { p28Err += d })
        child.stdin.end(p28Sql)
        const [exitCode] = await new Promise(resolve => child.once("exit", (...args) => resolve(args)))
        assert.equal(exitCode, 0, `POST208-28/32/34/36 psql script failed (exit=${exitCode}):\n${p28Err}\n${p28Out}`)

        const deleteNotices = []
        for (const line of p28Err.split(/\r?\n/)) {
            const idx = line.indexOf("NOTICE:")
            if (idx === -1) continue
            const raw = line.slice(idx + "NOTICE:".length).trim()
            if (!raw.startsWith("{")) continue
            const payload = JSON.parse(raw)
            if (payload.protocol === "typeser.event-log" && payload.event === "_$Data$_.Delete") {
                deleteNotices.push(payload)
            }
        }
        const batchDeletes = deleteNotices.filter(n => n.request_id === batchReqId)
        const directDeletes = deleteNotices.filter(n => n.request_id === directReqId)
        const batchOkDeletes = deleteNotices.filter(n => n.request_id === batchOkReqId)
        const nestedCascadeOkDeletes = deleteNotices.filter(n => n.request_id === nestedCascadeOkReqId)
        const nestedCascadeOutDeletes = deleteNotices.filter(n => n.request_id === nestedCascadeOutReqId)
        const nestedCascadeChgDeletes = deleteNotices.filter(n => n.request_id === nestedCascadeChgReqId)
        assert.equal(batchDeletes.length, 1,
            `POST208-28: Expected exactly 1 real NOTICE Delete for batch request_id, got ${batchDeletes.length}: ${JSON.stringify(batchDeletes)}`)
        assert.ok(batchDeletes[0].object_ref.startsWith("00000000-0000-4000-8000-82000000"),
            `POST208-28: Expected Delete NOTICE for W2 only, got ${JSON.stringify(batchDeletes[0])}`)
        assert.equal(directDeletes.length, 0,
            `POST208-28: Expected 0 real NOTICE Deletes for rolled-back direct nested delete, got ${directDeletes.length}: ${JSON.stringify(directDeletes)}`)
        assert.equal(batchOkDeletes.length, 2,
            `POST208-32: Expected exactly 2 real NOTICE Deletes for successful nested batch delete, got ${batchOkDeletes.length}: ${JSON.stringify(batchOkDeletes)}`)
        const okRefs = new Set(batchOkDeletes.map(n => n.object_ref.slice(0, 32)))
        assert.equal(okRefs.size, 2, `POST208-32: Expected 2 distinct UUIDs, got ${JSON.stringify(batchOkDeletes)}`)
        assert.ok(okRefs.has("00000000-0000-4000-8000-85000000") && okRefs.has("00000000-0000-4000-8000-86000000"),
            `POST208-32: Expected W5 and W6 in Delete NOTICEs, got ${JSON.stringify(batchOkDeletes)}`)
        assert.equal(nestedCascadeOkDeletes.length, 3,
            `POST208-36 control: Expected 3 real NOTICE Deletes (A1, B1, C1), got ${nestedCascadeOkDeletes.length}: ${JSON.stringify(nestedCascadeOkDeletes)}`)
        const ok36Refs = new Set(nestedCascadeOkDeletes.map(n => n.object_ref.slice(0, 32)))
        assert.equal(ok36Refs.size, 3, `POST208-36 control: Expected 3 distinct UUIDs, got ${JSON.stringify(nestedCascadeOkDeletes)}`)
        assert.equal(nestedCascadeOutDeletes.length, 0,
            `POST208-36 boundary: Expected 0 real NOTICE Deletes for unconfirmed nested cascade, got ${nestedCascadeOutDeletes.length}: ${JSON.stringify(nestedCascadeOutDeletes)}`)
        assert.equal(nestedCascadeChgDeletes.length, 2,
            `POST208-36 changed child: Expected 2 real NOTICE Deletes (B3, C3 only), got ${nestedCascadeChgDeletes.length}: ${JSON.stringify(nestedCascadeChgDeletes)}`)
        const chg36Refs = new Set(nestedCascadeChgDeletes.map(n => n.object_ref.slice(0, 32)))
        assert.ok(chg36Refs.size === 2 && chg36Refs.has("00000000-0000-4000-8000-98000000") && chg36Refs.has("00000000-0000-4000-8000-99000000"),
            `POST208-36 changed child: Expected B3 and C3 only, got ${JSON.stringify(nestedCascadeChgDeletes)}`)
        console.log("PASS POST208-28/32/34/36 real client T2L01 NOTICE stream (refusal=1/0, nested=2, nested cascade control=3, boundary=0, changed=2, queues denied)")
    }
} catch (err) {
    mainError = err
    throw err
} finally {
    await cleanupStep("close worker s1", () => s1.close())
    await cleanupStep("close worker s2", () => s2.close())
    if (metadataModified) {
        if (origDispatchDef) {
            await cleanupStep("restore a_before_delete_trigger_dispatch", () => observer.query(origDispatchDef + ";"))
        }
        if (origBeforeDelete) {
            const parsed = JSON.parse(origBeforeDelete)
            for (const [tname, handlers] of Object.entries(parsed)) {
                const arr = handlers.map(h => `'${h}'`).join(",")
                await cleanupStep(`restore before_delete(${tname})`, () =>
                    observer.query(`UPDATE a_type_map SET before_delete = ARRAY[${arr}]::text[] WHERE type_name = '${tname}';`))
            }
        }
    }
    for (const id of cleanup.attachments) {
        await cleanupStep(`delete attachment ${id}`, () =>
            observer.query(`DELETE FROM a_blob WHERE owner = '${id}'; DELETE FROM demo_attachment WHERE ref$ = '${id}';`))
    }
    for (const id of cleanup.tickets) {
        await cleanupStep(`delete ticket ${id}`, () =>
            observer.query(`DELETE FROM demo_feature_ticket WHERE ref$ = '${id}';`))
    }
    for (const id of cleanup.skus) {
        await cleanupStep(`delete sku ${id}`, () =>
            observer.query(`DELETE FROM demo_sku_value WHERE sku$ = '${id}'; DELETE FROM a_register_master_guard WHERE master_ref = '${id}'; DELETE FROM a_owner_membership WHERE owner = '${id}'; DELETE FROM demo_sku WHERE ref$ = '${id}';`))
    }
    for (const id of cleanup.docs) {
        await cleanupStep(`delete doc ${id}`, () =>
            observer.query(`DELETE FROM demo_sku_stock WHERE recorder$ = '${id}'; DELETE FROM demo_purchase_receipt WHERE ref$ = '${id}';`))
    }
    for (const id of cleanup.warehouses) {
        await cleanupStep(`delete warehouse ${id}`, () =>
            observer.query(`DELETE FROM a_owner_membership WHERE owner = '${id}'; DELETE FROM demo_warehouse WHERE ref$ = '${id}';`))
    }
    await cleanupStep("close observer", () => observer.close())

    if (cleanupErrors.length > 0) {
        const detail = cleanupErrors.join("; ")
        if (mainError) {
            throw new Error(`${mainError.message}\nRestore/cleanup failed: ${detail}`)
        }
        throw new Error(`Restore/cleanup failed: ${detail}`)
    }
}
