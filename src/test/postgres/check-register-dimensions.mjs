import assert from "node:assert/strict"
import {readFileSync, rmSync} from "node:fs"
import {eventSource} from "./document-links.mjs"
import {accountingPublication, buildSyntheticModel, installAccountingRuntime} from "./accounting-model.mjs"
import {accountingSql, accountingStand, createAccountingSchema, dropAccountingSchema} from "./accounting-stand.mjs"

function dimensionModel({level = true, resource} = {}) {
    const before = eventSource("test_dimension", "before_write", "a_register_before_write_ctx", `
DECLARE contact t_contact;
BEGIN
    IF write_ctx.params ? 'party' AND cardinality(new_rows)=1 THEN
        contact:=new_rows[1];
        contact.party$:=jsonb_populate_record(NULL::t_sc_val,write_ctx.params->'party');
        new_rows[1]:=contact;
    END IF;
END;`)
    const dimensions = `
        marker$: {role: attr_scalar, type: t_str50, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$, deny_incomplete_values$: true},
        level$: {role: attr_scalar, type: t_amt, code$: 2, info_register_kind$: sys_info_register_field_kind.dimension$, deny_incomplete_values$: ${JSON.stringify(level)}},
        since$: {role: attr_scalar, type: sys_data_time, code$: 3, info_register_kind$: sys_info_register_field_kind.dimension$, deny_incomplete_values$: true},
        enabled$: {role: attr_scalar, type: sys_bool, code$: 4, info_register_kind$: sys_info_register_field_kind.dimension$, deny_incomplete_values$: true},
        amount$: {role: attr_scalar, type: t_amt, code$: 5, info_register_kind$: sys_info_register_field_kind.resource$,
            ${resource === undefined ? "" : "deny_incomplete_values$: " + JSON.stringify(resource)}},`
    return {
        children: ["t_measure", "t_contact"],
        declarations: `
import {md_info_register, md_independent_info_register, sys_info_register_periodicity} from "src/platform/metadata/metadata"
export class t_measure extends md_independent_info_register {
    declare marker$: string
    declare level$: number
    declare since$: Date
    declare enabled$: boolean
    declare amount$: number
    static spec_$ = {
        staticFieldValues$: () => ({code$: 478, sites$: [app_site.admin$, app_site.site1$],
            sub_system$: subsystems.core$, periodicity$: sys_info_register_periodicity.nonperiodic$}),
        instanceFields$: () => ({${dimensions}}),
    }
}
export class t_contact extends md_info_register {
    declare recorder$: Ref<t_doc>
    declare rn$: number
    declare active$: boolean
    declare period$: Date
    declare party$: U<typeof t_sc_val>
    static spec_$ = {
        staticFieldValues$: () => ({code$: 479, sites$: [app_site.admin$, app_site.site1$],
            sub_system$: subsystems.core$, periodicity$: sys_info_register_periodicity.recorder_position$}),
        instanceFields$: () => ({
            recorder$: {role: attr_standard, type: t_doc}, rn$: {role: attr_standard, type: sys_integer},
            period$: {role: attr_standard, type: sys_timestamp}, active$: {role: attr_standard, type: sys_bool},
            party$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 1,
                info_register_kind$: sys_info_register_field_kind.dimension$, deny_incomplete_values$: true},
        }),
    }
}
const base = trigger.spec_$.values$
trigger.spec_$.values$ = () => ({...base(),
    test_dimension$: {ref$: 5, code$: 480, trigger_type$: sys_trigger_type.before_write$,
        event_source$: [t_contact], handler$: ${JSON.stringify(before)}, sites$: []},
})
`,
        revise(source) {
            const dept = "dept$: {role: attr_ref, type: t_dept, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$"
            assert.equal(source.split(dept).length, 2)
            return source.replace(dept, dept + ", deny_incomplete_values$: true")
        }
    }
}

async function main() {
    const db = accountingStand()
    const owner = createAccountingSchema(db, {bootstrap: true})
    const sql = statement => accountingSql(db, owner, statement)
    let built
    try {
        installAccountingRuntime(sql)
        for (const overrides of [{resource: true}, {level: 1}, {level: "yes"}]) {
            const invalid = dimensionModel(overrides)
            await assert.rejects(buildSyntheticModel(owner.name, false, undefined, invalid).then(model => {
                rmSync(model.tmpDir, {recursive: true, force: true})
            }), /deny_incomplete_values\$ requires a Boolean/, "Invalid dimension flag " + JSON.stringify(overrides))
        }
        built = await buildSyntheticModel(owner.name, false, undefined, dimensionModel())
        const publish = () => sql(accountingPublication(owner.name, built.payload))
        publish()
        publish()
        const script = readFileSync(new URL("check-register-dimensions.sql", import.meta.url), "utf8")
        assert.equal(sql(script), "ok")
        console.log("Register dimension checks passed")
    } finally {
        try {
            dropAccountingSchema(db, owner)
        } finally {
            if (built) rmSync(built.tmpDir, {recursive: true, force: true})
        }
    }
}

await main()
