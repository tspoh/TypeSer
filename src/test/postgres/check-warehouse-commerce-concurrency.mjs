import assert from "node:assert/strict"
import {connection} from "./psql-session.mjs"

// Two-session PostgreSQL concurrency tests for Warehouse trading & settlements:
// 1. Two parallel sessions each trying to write off 7 of 10 available units -> exactly 1 succeeds, final stock = 3.
// 2. Two parallel sessions each trying to pay $700 of $1,000 open supplier debt -> exactly 1 succeeds, final debt = $300.
const DISPOSABLE_TEST_DB = "typeser_post208_verification"
const schema = process.env.PGSCHEMA || "demo_typeser"
assert.match(schema, /^[a-z][a-z0-9_]*$/, `Invalid PGSCHEMA: ${schema}`)
assert.equal(process.env.PGDATABASE, DISPOSABLE_TEST_DB,
    `Refusing to run against arbitrary database ${JSON.stringify(process.env.PGDATABASE)}; expected ${DISPOSABLE_TEST_DB}`)
assert.ok(["127.0.0.1", "localhost", "::1"].includes(process.env.PGHOST ?? ""),
    `Refusing to run against non-loopback host ${JSON.stringify(process.env.PGHOST)}`)
assert.equal(process.env.TYPESER_DISPOSABLE_PG, "1",
    "Run via src/test/postgres/run-demo-postgres-suite.mjs")

const dbArgs = ["-d", DISPOSABLE_TEST_DB]
const s1 = connection(dbArgs), s2 = connection(dbArgs), observer = connection(dbArgs)

const actorSql = `
CREATE FUNCTION pg_temp.predef(tbl text, pname text) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE r uuid;
BEGIN
    EXECUTE format('SELECT ref$ FROM %I WHERE predefined_name$ = $1', tbl) INTO STRICT r USING pname;
    RETURN r;
END $$;
CREATE FUNCTION pg_temp.c_actor() RETURNS a_ctx LANGUAGE plpgsql AS $$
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

try {
    for (const db of [s1, s2, observer]) {
        await db.query(`SET search_path = ${schema}, pg_temp; SET statement_timeout = '20s';`)
    }
    await s1.query(actorSql)
    await s2.query(actorSql)
    await observer.query(actorSql)

    // Seed isolated warehouse, SKU, supplier, and initial receipt (10 units @ $100 = $1,000)
    const seeded = JSON.parse(await observer.query(`
        DO $$
        DECLARE
            ctx a_ctx := pg_temp.c_actor();
            res a_result;
            wh demo_warehouse;
            sku demo_sku;
            sup demo_counterparty;
            rec demo_purchase_receipt;
            l demo_purchase_receipt_line;
        BEGIN
            wh.description$ := 'Concurrency Warehouse'; wh.code$ := 'CNC1'; wh.parent$ := pg_temp.predef('demo_warehouse', 'operations$'); wh.public$ := true; wh.is_group$ := false; wh.is_deleted$ := false;
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, wh);
            IF res.failed THEN RAISE EXCEPTION 'seed wh: %', res.msg; END IF;

            sku.description$ := 'Concurrency Item'; sku.code$ := 9901; sku.parent$ := pg_temp.predef('demo_sku', 'pantry$'); sku.is_group$ := false; sku.is_deleted$ := false;
            sku.kind$ := pg_temp.predef('demo_sku_kind', 'good$'); sku.uom$ := pg_temp.predef('demo_uom', 'piece$');
            sku.purchase_price$ := 100; sku.sales_price$ := 150;
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sku);
            IF res.failed THEN RAISE EXCEPTION 'seed sku: %', res.msg; END IF;

            sup.description$ := 'Concurrency Supplier'; sup.is_supplier$ := true; sup.is_customer$ := false; sup.public$ := true; sup.is_deleted$ := false;
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, sup);
            IF res.failed THEN RAISE EXCEPTION 'seed sup: %', res.msg; END IF;

            rec.date$ := timestamp '2026-01-01 09:00';
            rec.warehouse$ := wh.ref$; rec.supplier$ := sup.ref$; rec.posted$ := true; rec.is_deleted$ := false;
            l.sku$ := sku.ref$; l.quantity$ := 10; l.price$ := 100;
            rec.lines$ := ARRAY[l];
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, rec);
            IF res.failed THEN RAISE EXCEPTION 'seed receipt: %', res.msg; END IF;

            PERFORM set_config('r1.seed_json', jsonb_build_object('wh', wh.ref$, 'sku', sku.ref$, 'sup', sup.ref$, 'rec', rec.ref$)::text, false);
        END $$;
        SELECT current_setting('r1.seed_json');
    `))

    const s2Pid = Number(await s2.query("SELECT pg_backend_pid();"))

    // -------------------------------------------------------------------------
    const valuationRequest = {
        1: "00000000-0000-0000-0000-00040dc7ffec", 2: [[5], [7]], 3: {}, 4: {}, 5: {},
        8: [["all_warehouses", [1,false]], ["warehouse",[0,seeded.wh]], ["all_skus",[1,false]], ["sku",[0,seeded.sku]]]
    }
    const windowRequest = {6: {1:"00000000-0000-0000-0000-00000001fa6a",4:20}}
    const totalsRequest = {14:[false,false,true]}
    const valuation = async options => JSON.parse(await observer.query(`
        DO $$
        DECLARE ctx a_ctx := pg_temp.c_actor(); res a_result; reply jsonb;
        BEGIN
            res.failed := false;
            CALL a_call_www_view(ctx,res,'${JSON.stringify({...valuationRequest,...options})}'::jsonb,reply);
            IF res.failed THEN RAISE EXCEPTION 'valuation: %',res.msg; END IF;
            PERFORM set_config('r1.report', reply::text, false);
        END $$;
        SELECT current_setting('r1.report');
    `))
    const readWindow = async () => {
        const result = await valuation({...windowRequest, ...totalsRequest})
        assert.equal(result["1"].length, 1)
        const [, , qty, cost] = result["1"][0]
        assert.deepEqual(result["14"], [1, [cost]], "The window and total must agree")
        return [qty, cost]
    }

    // TEST 1: Two concurrent sessions each write off 7 of 10 available units
    // -------------------------------------------------------------------------
    const postWriteOff = (quantity, time) => s1.query(`
        BEGIN;
        DO $$
        DECLARE
            ctx a_ctx := pg_temp.c_actor();
            res a_result;
            doc demo_stock_write_off;
            l demo_stock_write_off_line;
        BEGIN
            doc.date$ := timestamp '2026-01-02 ${time}';
            doc.warehouse$ := '${seeded.wh}'::uuid;
            doc.posted$ := true; doc.is_deleted$ := false;
            l.sku$ := '${seeded.sku}'::uuid; l.quantity$ := ${quantity};
            l.expense_category$ := pg_temp.predef('demo_expense_category', 'internal_consumption$');
            doc.lines$ := ARRAY[l];
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, doc);
            IF res.failed THEN RAISE EXCEPTION 's1 write-off failed unexpectedly: %', res.msg; END IF;
        END $$;
    `)

    await postWriteOff(7, '09:00')
    // s2 attempts its 7-unit write-off concurrently and blocks on s1's lock.
    const s2StockPromise = s2.query(`
        DO $$
        DECLARE
            ctx a_ctx := pg_temp.c_actor();
            res a_result;
            doc demo_stock_write_off;
            l demo_stock_write_off_line;
        BEGIN
            doc.date$ := timestamp '2026-01-02 09:05';
            doc.warehouse$ := '${seeded.wh}'::uuid;
            doc.posted$ := true; doc.is_deleted$ := false;
            l.sku$ := '${seeded.sku}'::uuid; l.quantity$ := 7;
            l.expense_category$ := pg_temp.predef('demo_expense_category', 'internal_consumption$');
            doc.lines$ := ARRAY[l];
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, doc);
            PERFORM set_config('r1.s2_res', jsonb_build_object('failed', res.failed, 'msg', array_to_string(res.msg, '; '))::text, false);
        END $$;
        SELECT current_setting('r1.s2_res');
    `)

    const locked1 = await waitForLock(s2Pid)
    assert.equal(locked1, true, "Session 2 must block on data lock held by Session 1 for concurrent stock write-off")
    // Both separate reads are valid, but a commit between them used to pair
    // a $1,000 row with a $300 footer. A page now owns its footer.
    assert.deepEqual(await readWindow(), [10, 1000])
    const before = await valuation(windowRequest)
    await s1.query("COMMIT;")
    const after = await valuation(totalsRequest)
    assert.equal(before["1"][0][3], 1000)
    assert.deepEqual(after["14"], [1, [300]])
    assert.deepEqual(await readWindow(), [3, 300])
    console.log("PASS concurrent posting: each inventory window carries its own totals (1000 then 300)")
    const s2StockRes = JSON.parse(await s2StockPromise)
    assert.equal(s2StockRes.failed, true, `Session 2 concurrent 7-unit write-off must fail; got ${JSON.stringify(s2StockRes)}`)

    const afterStock = JSON.parse(await observer.query(`
        SELECT jsonb_build_object(
            'qty', (SELECT coalesce(sum(CASE WHEN is_debit$ THEN quantity$ ELSE -quantity$ END), 0) FROM demo_sku_stock WHERE active$ AND warehouse$ = '${seeded.wh}'::uuid AND sku$ = '${seeded.sku}'::uuid),
            'cost', (SELECT coalesce(sum(CASE WHEN is_debit$ THEN cost$ ELSE -cost$ END), 0) FROM demo_sku_cost WHERE active$ AND warehouse$ = '${seeded.wh}'::uuid AND sku$ = '${seeded.sku}'::uuid)
        );
    `))
    assert.equal(Number(afterStock.qty), 3, `Expected final stock 3 after concurrent 7+7 of 10; got ${JSON.stringify(afterStock)}`)
    assert.equal(Number(afterStock.cost), 300, `Expected final cost 300 after concurrent 7+7 of 10; got ${JSON.stringify(afterStock)}`)

    // -------------------------------------------------------------------------
    // TEST 2: Two concurrent sessions each pay $700 of $1,000 supplier payable
    // -------------------------------------------------------------------------
    await s1.query(`
        BEGIN;
        DO $$
        DECLARE
            ctx a_ctx := pg_temp.c_actor();
            res a_result;
            pay demo_payment;
        BEGIN
            pay.date$ := timestamp '2026-01-03 09:00';
            pay.operation$ := pg_temp.predef('demo_payment_kind', 'supplier_payment$');
            pay.counterparty$ := '${seeded.sup}'::uuid;
            pay.amount$ := 700; pay.posted$ := true; pay.is_deleted$ := false;
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, pay);
            IF res.failed THEN RAISE EXCEPTION 's1 payment failed unexpectedly: %', res.msg; END IF;
        END $$;
    `)

    const s2PayPromise = s2.query(`
        DO $$
        DECLARE
            ctx a_ctx := pg_temp.c_actor();
            res a_result;
            pay demo_payment;
        BEGIN
            pay.date$ := timestamp '2026-01-03 09:05';
            pay.operation$ := pg_temp.predef('demo_payment_kind', 'supplier_payment$');
            pay.counterparty$ := '${seeded.sup}'::uuid;
            pay.amount$ := 700; pay.posted$ := true; pay.is_deleted$ := false;
            res.failed := false; res.msg := '{}'; CALL a_call_save_obj(ctx, res, pay);
            PERFORM set_config('r1.s2_pay', jsonb_build_object('failed', res.failed, 'msg', array_to_string(res.msg, '; '))::text, false);
        END $$;
        SELECT current_setting('r1.s2_pay');
    `)

    const locked2 = await waitForLock(s2Pid)
    assert.equal(locked2, true, "Session 2 must block on settlement lock held by Session 1 for concurrent payment")
    await s1.query("COMMIT;")
    const s2PayRes = JSON.parse(await s2PayPromise)
    assert.equal(s2PayRes.failed, true, `Session 2 concurrent $700 payment must fail; got ${JSON.stringify(s2PayRes)}`)

    const afterDebt = Number(await observer.query(`
        SELECT coalesce(sum(CASE WHEN is_debit$ THEN amount$ ELSE -amount$ END), 0)
        FROM demo_settlement
        WHERE active$ AND counterparty$ = '${seeded.sup}'::uuid
          AND debt_kind$ = pg_temp.predef('demo_debt_kind', 'payable$');
    `))
    assert.equal(afterDebt, 300, `Expected final payable $300 after concurrent 700+700 of 1000; got ${afterDebt}`)

    console.log("PASS warehouse commerce concurrency (stock 7+7 of 10 -> 3; payment 700+700 of 1000 -> 300)")

    // Hold the category lookup while another session reads P&L. Committing at
    // that point used to mix the old summary with the new document rows.
    const profitLoss = async () => JSON.parse(await s2.query(`
        DO $$
        DECLARE ctx a_ctx := pg_temp.c_actor(); res a_result; req demo_profit_loss_input; reply demo_profit_loss_result;
        BEGIN
            req.warehouse$ := '${seeded.wh}';
            res.failed := false;
            CALL event_demo_profit_loss_report(ctx, req, res, reply);
            IF res.failed THEN RAISE EXCEPTION 'P&L failed: %', res.msg; END IF;
            PERFORM set_config('r1.pnl', jsonb_build_array(reply.total_expenses$, -reply.net_profit$,
                (SELECT sum(amount$) FROM unnest(reply.expenses$)),
                (SELECT sum(expense$) FROM unnest(reply.documents$)))::text, false);
        END $$;
        SELECT current_setting('r1.pnl');
    `))
    assert.deepEqual(await profitLoss(), [700, 700, 700, 700])
    await postWriteOff(1, '09:10')
    await s1.query("LOCK TABLE demo_expense_category IN ACCESS EXCLUSIVE MODE;")
    const pending = profitLoss()
    const blocked = await waitForLock(s2Pid)
    await s1.query("COMMIT;")
    const snapshot = await pending
    assert.ok(blocked, "The report must overlap the commit")
    assert.ok([700, 800].includes(snapshot[0]))
    assert.deepEqual(snapshot, Array(4).fill(snapshot[0]), "P&L must use one snapshot for totals, categories and documents")
    assert.deepEqual(await profitLoss(), [800, 800, 800, 800])
    console.log("PASS P&L during concurrent posting", snapshot)
} finally {
    await Promise.allSettled([s1.close(), s2.close(), observer.close()])
}
