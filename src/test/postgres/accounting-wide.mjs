import assert from "node:assert/strict"

// Expand an independent copy of the public model. All three keys (AT0,
// AT33, CT) exceed one PostgreSQL index and the first 32 slots coincide.
export function wideModel(md) {
    const override = (type, key, transform) => {
        const get = type.spec_$[key]
        type.spec_$[key] = () => transform({...get()})
    }
    const count = 33
    const items = make => Array.from({length: count}, (_, i) => make(i + 1))
    override(md.t_sc_types, "values$", values => {
        items(i => values["wide" + i + "$"] = {
            ref$: 20 + i, code$: "W" + i, description$: "Kind " + i, type$: md.t_str50,
        })
        return values
    })
    override(md.t_coa, "staticFieldValues$", props => ({...props, max_ext_dimension_count$: count}))
    override(md.t_coa, "values$", values => ({...values, wide$: {
        ...values.a_10$, ref$: 70, code$: "33", description$: "Wide",
        ext_dimension_types$: items(i => ({
            predefined$: true, ext_dimension_type$: md.t_sc_types["wide" + i + "$"],
            turnovers_only$: false, sum_flag$: true, qty_flag$: true,
        })),
    }}))
    for (const [type, suffixes] of [[md.t_reg, ["_dr", "_cr"]], [md.t_simple, [""]]]) {
        override(type, "instanceFields$", fields => {
            let code = 50
            for (const suffix of suffixes) for (let i = 3; i <= count; i++) {
                for (const prefix of ["ext_kind", "ext_val"]) fields[prefix + suffix + i + "$"] = {
                    ...fields[prefix + suffix + "1$"], code$: ++code,
                }
            }
            if (type === md.t_reg) items(i => fields["d" + i + "$"] = {...fields.tag_dr$, code$: ++code})
            return fields
        })
        override(type, "static$", hooks => {
            const binding = hooks.accounting_binding_$
            return {...hooks, accounting_binding_$: () => {
                const data = binding()
                for (const suffix of suffixes) data["ext_dimensions" + suffix + "$"] = items(i => ({
                    kind$: type.fields_$["ext_kind" + suffix + i + "$"],
                    value$: type.fields_$["ext_val" + suffix + i + "$"],
                }))
                if (type === md.t_reg) data.dimensions$.push(...items(i => ({
                    name$: "d" + i + "$", balance$: true, field$: type.fields_$["d" + i + "$"],
                })))
                return data
            }}
        })
    }
}

export function checkWideTotals(sql) {
    const rows = sql(`
        DO $$
        #variable_conflict use_column
        DECLARE
            ctx a_ctx; res a_result; main_id text; d t_doc; row_m t_reg; batch t_reg[];
            kinds jsonb; dims jsonb; i int; split boolean; last_amount integer;
        BEGIN
            SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
            ctx.real_user_ref := ctx.current_user_ref; ctx.site := a_runtime_site_ref(1::smallint);
            CALL a_set_user_context(ctx);
            SELECT type_id INTO STRICT main_id FROM a_accounting_register_binding WHERE table_name='t_reg';
            d."code$":='WIDE'; d."date$":=timestamp '2025-02-15'; d."is_deleted$":=false; d."version$":=0;
            res.failed:=false;
            CALL a_call_save_obj(ctx,res,d);
            IF res.failed THEN RAISE EXCEPTION 'wide document %', res.msg; END IF;
            SELECT t.* INTO STRICT row_m FROM t_reg t ORDER BY "recorder$", "rn$" LIMIT 1;
            SELECT "ref$" INTO STRICT row_m."account_dr$" FROM t_coa WHERE "code$"='33';
            SELECT "ref$" INTO STRICT row_m."account_cr$" FROM t_coa WHERE "code$"='80';
            SELECT "ref$" INTO STRICT row_m."dept_bal$" FROM t_dept WHERE "code$"='D1';
            row_m."active$":=true; row_m."period$":=d."date$"; row_m."recorder$":=d."ref$";
            row_m."qty_dr$":=0; row_m."qty_cr$":=0;
            row_m."flag_dept_dr$":=a_accounting_empty_uuid((SELECT id FROM a_type_map WHERE type_name='t_dept' AND t_typ='t'));
            row_m."flag_dept_cr$":=row_m."flag_dept_dr$";
            row_m."tag_dr$":=''; row_m."tag_cr$":='';
            SELECT jsonb_object_agg('ext_kind_dr' || i || '$', k."ref$") ||
                   jsonb_object_agg('ext_val_dr' || i || '$', jsonb_build_object('s','shared','r',null,'n',null,'b',null,'t',null)) ||
                   jsonb_object_agg('ext_kind_cr' || i || '$', a_accounting_empty_uuid(
                        (SELECT id FROM a_type_map WHERE type_name='t_sc_types' AND t_typ='t'))) ||
                   jsonb_object_agg('ext_val_cr' || i || '$', null::text)
                INTO kinds FROM generate_series(1,33) g(i) JOIN t_sc_types k ON k."code$"='W' || i;
            SELECT jsonb_object_agg('d' || i || '$', '') INTO dims FROM generate_series(1,33) g(i);
            row_m:=jsonb_populate_record(row_m, kinds || dims);
            FOREACH split IN ARRAY ARRAY[false,true,false] LOOP
                CALL a_accounting_set_totals_splitting_mode(main_id, split);
                FOREACH last_amount IN ARRAY ARRAY[27,42] LOOP
                    row_m."rn$":=1; row_m."amount$":=15; row_m."d33$":='a';
                    row_m."ext_val_dr33$":=jsonb_populate_record(NULL::t_sc_val, '{"s":"a"}');
                    batch:=ARRAY[row_m];
                    row_m."rn$":=2; row_m."amount$":=last_amount;
                    row_m."ext_val_dr33$":=jsonb_populate_record(NULL::t_sc_val, '{"s":"b"}');
                    batch:=array_append(batch,row_m);
                    row_m."rn$":=3; row_m."amount$":=5; row_m."d33$":='b';
                    batch:=array_append(batch,row_m);
                    res:=null; res.failed:=false;
                    CALL a_call_save_register_set(ctx,res,d."ref$",batch,'replace');
                    IF res.failed THEN RAISE EXCEPTION 'wide movements %', res.msg; END IF;
        IF split AND (
            (SELECT count(*) FROM t_reg$at33 WHERE "splitter$"=2 AND "period$"=timestamp '3999-11-01') < 2
            OR (SELECT count(*) FROM t_reg$ct WHERE "splitter$"=2) < 2
        ) THEN RAISE EXCEPTION 'Missing concurrent wide keys'; END IF;
                    FOR i IN 0..2 LOOP
                        IF i=1 THEN CALL a_accounting_recalc_present_totals(main_id);
                        ELSIF i=2 THEN CALL a_accounting_recalc_totals(main_id); END IF;
                        IF (SELECT count(*) FROM t_reg$ed WHERE "recorder$"=d."ref$") <> 99
                           OR (SELECT array_agg(v ORDER BY k) FROM (
                               SELECT ("val33$").s k, sum("amount$") v FROM t_reg$at33
                                WHERE "period$"=timestamp '3999-11-01' GROUP BY 1) s)
                                IS DISTINCT FROM ARRAY[15,last_amount + 5]::numeric[]
                           OR (SELECT array_agg(v ORDER BY k) FROM (
                               SELECT "d33$" k, sum("amount$") v FROM t_reg$ct
                                WHERE "account_dr$"=row_m."account_dr$" GROUP BY 1) s)
                                IS DISTINCT FROM ARRAY[15+last_amount,5]::numeric[]
                           OR (SELECT array_agg(v ORDER BY k) FROM (
                               SELECT "d33$" k, sum("amount$") v FROM t_reg$at0
                                WHERE "account$"=row_m."account_dr$" AND "period$"=timestamp '3999-11-01' GROUP BY 1) s)
                                IS DISTINCT FROM ARRAY[15+last_amount,5]::numeric[] THEN
                            RAISE EXCEPTION 'wide totals split %, amount %, pass %', split, last_amount, i;
                        END IF;
                    END LOOP;
                END LOOP;
            END LOOP;
        END $$;
        SELECT count(*) FROM t_reg WHERE "account_dr$"=(SELECT "ref$" FROM t_coa WHERE "code$"='33');
    `)
    assert.equal(rows, "3")
}
