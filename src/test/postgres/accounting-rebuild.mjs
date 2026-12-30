import assert from "node:assert/strict"

// Count actual table rebuilds separately from publication and record-set calls.
// Each scenario is isolated; only the public test's disposable schema is used.
export function checkAccountingRebuild(sql, publication, payload) {
    const changed = structuredClone(payload)
    const chart = changed.types.find(t => t.new_name === "t_coa")
    const goods = chart.predefined_values.find(v => v.name === "a_41_01$")
    goods.fields[2][0][2] = 1
    const edit = `DO $$
        DECLARE ctx a_ctx; res a_result; c t_coa;
        BEGIN
            SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
            ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(1::smallint);
            CALL a_set_user_context(ctx);
            SELECT * INTO STRICT c FROM t_coa WHERE "code$"='41.01';
            c."ext_dimension_types$"[1]."turnovers_only$" := true;
            res.failed := false;
            CALL a_call_save_obj(ctx, res, c);
            IF res.failed THEN RAISE EXCEPTION 'Account flag update failed: %', res.msg; END IF;
        END $$;`
    const firstValues = `(SELECT count(*) FROM t_reg$at2 WHERE "period$"=timestamp '3999-11-01'
        AND NOT ("val1$" IS NULL) AND "account$"=(SELECT "ref$" FROM t_coa WHERE "code$"='41.01'))`
    const totalsState = ["at0", "at1", "at2", "ct"].map(table =>
        `(SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text COLLATE "C") FROM "t_reg$${table}" r)`).join(",")
    const probes = []
    for (const totals of [true, false]) {
        for (const [kind, operation] of [["row", edit], ["publication", publication(changed)], ["unchanged", publication(payload)]]) {
            const counts = sql(`
                BEGIN;
                CREATE TEMP TABLE previous_totals AS SELECT jsonb_build_array(${totalsState}) AS data;
                DO $opt$ DECLARE reg text; BEGIN
                    SELECT type_id INTO STRICT reg FROM a_accounting_register_binding WHERE table_name='t_reg';
                    CALL a_accounting_set_totals_using(reg, ${totals}); END $opt$;
                CREATE TEMP TABLE rebuild_log (relation_name text);
                CREATE FUNCTION pg_temp.log_rebuild() RETURNS trigger LANGUAGE plpgsql AS $fn$
                    BEGIN INSERT INTO rebuild_log VALUES (TG_TABLE_NAME); RETURN NULL; END
                $fn$;
                ${["ed","at0","at1","at2","ct"].map(table =>
                    `CREATE TRIGGER log_clear AFTER DELETE OR TRUNCATE ON "t_reg$${table}" EXECUTE FUNCTION pg_temp.log_rebuild();`).join("\n")}
                ${operation}
                CREATE TEMP TABLE passes AS
                SELECT count(*) FILTER (WHERE relation_name='t_reg$ed') || '|' ||
                       count(*) FILTER (WHERE relation_name='t_reg$at0') || '|' ||
                       count(*) FILTER (WHERE relation_name='t_reg$at1') || '|' ||
                       count(*) FILTER (WHERE relation_name='t_reg$at2') || '|' ||
                       count(*) FILTER (WHERE relation_name='t_reg$ct') || '|' ||
                       (SELECT ("ext_dimension_types$"[1])."turnovers_only$"::int FROM t_coa WHERE "code$"='41.01') || '|' ||
                       (SELECT count(*) FROM t_reg$ed) || '|' ||
                       ${firstValues} AS effects
                  FROM rebuild_log;
                DO $check$
                DECLARE
                    reg text;
                    denied boolean := false;
                BEGIN
                    SELECT type_id INTO STRICT reg FROM a_accounting_register_binding WHERE table_name='t_reg';
                    IF NOT ${totals} THEN
                        IF (SELECT data FROM previous_totals) IS DISTINCT FROM jsonb_build_array(${totalsState}) THEN
                            RAISE EXCEPTION 'Disabled totals must preserve the stored slice';
                        END IF;
                        BEGIN
                            PERFORM a_accounting_require_totals_enabled(reg);
                        EXCEPTION WHEN raise_exception THEN
                            IF SQLERRM <> 'Use of totals disabled' THEN RAISE; END IF;
                            denied := true;
                        END;
                        IF NOT denied THEN RAISE EXCEPTION 'Disabled totals accessible'; END IF;
                        CALL a_accounting_set_totals_using(reg, true);
                    END IF;
                    PERFORM a_accounting_require_totals_enabled(reg);
                END $check$;
                SELECT effects || '|' || ${firstValues} FROM passes;
                ROLLBACK;`).split(/\r?\n/).at(-1)
            probes.push({kind, totals, counts})
        }
    }
    console.log("ED/AT0/AT1/AT2/CT, TurnoversOnly, ED rows, first balance slots before/after enable", probes)
    for (const {kind, totals, counts} of probes) {
        const [ed, at0, at1, at2, ct, flag, rows, stored, values] = counts.split("|").map(Number)
        const demand = Number(kind !== "unchanged")
        assert.equal(flag, demand, kind)
        assert.ok(rows > 0, kind)
        assert.equal(ed, demand, kind + " ED passes")
        assert.deepEqual([at0, at1, at2, ct], Array(4).fill(totals ? demand : 0), kind + " totals passes")
        if (!totals) assert.ok(stored > 0, kind + " disabled values must still be stored")
        else assert.equal(stored, values, kind + " unchanged state")
        if (demand) assert.equal(values, 0, kind + " stale balance flag after enabling")
        else assert.ok(values > 0, "test must cover populated first balance slots")
    }

    const chartAt = p => p.types.find(t => t.new_name === "t_coa").predefined_values.find(v => v.name === "a_41_01$")
    const kindAt = (p, name) => p.types.find(t => t.new_name === "t_sc_types").predefined_values.find(v => v.name === name)
    const digest = () => sql("SELECT " + [
        "t_coa", "t_sc_types", "a_accounting_account_meta", "a_accounting_account_ext_dim",
        "t_reg", "t_reg$ed", "t_reg$at0", "t_reg$at1", "t_reg$at2", "t_reg$ct",
        "a_accounting_predefined_defaults", "a_accounting_published_layout", "a_accounting_register_options",
    ].map(t => `(SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)) FROM "${t}" r)`).join(",") + ";")
    const initial = digest()
    const [dep, note] = chartAt(payload).fields[2].map(v => v[1])
    const reverse = structuredClone(payload)
    chartAt(reverse).fields[2].reverse()
    const reversed = sql(`BEGIN;
        ${publication(reverse)}
        SELECT count(*) FROM t_reg m JOIN t_dept d ON d."ref$"=(m."ext_val_dr2$").r
        WHERE d."code$"='D1' AND m."ext_kind_dr1$"='${note}' AND (m."ext_val_dr1$").s='note-a'
          AND m."ext_kind_dr2$"='${dep}'
          AND EXISTS (SELECT FROM t_reg$ed e WHERE e."recorder$"=m."recorder$" AND e."kind$"='${note}' AND (e."val$").s='note-a')
          AND EXISTS (SELECT FROM t_reg$at2 t WHERE t."period$"=timestamp '3999-11-01'
              AND t."account$"=m."account_dr$" AND t."val1$" IS NULL AND (t."val2$").r=d."ref$" AND t."amount$"<>0);
        ROLLBACK;`).split(/\r?\n/).at(-1)
    assert.equal(reversed, "1", "movement slots, ED and AT2 must follow the new order by kind")
    assert.equal(digest(), initial)
    for (const [change, reason] of [
        [p => { kindAt(p, "notes$").fields[-5] = kindAt(p, "metrics$").fields[-5] }, /does not match type/],
        [p => { chartAt(p).fields[-30] = 1 }, /between balance and off-balance/],
        [p => { chartAt(p).fields[1] = 0 }, /must be empty/],
    ]) {
        const invalid = structuredClone(payload)
        change(invalid)
        assert.throws(() => sql(`BEGIN; ${publication(invalid)} ROLLBACK;`), reason)
        assert.equal(digest(), initial, "a rejected publication must roll back all accounting state")
    }
    console.log("Verified reordering with data and rollback of incompatible kind, balance and quantity")
}
