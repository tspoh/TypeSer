import assert from "node:assert/strict"
import {mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import os from "node:os"
import path from "node:path"
import {Script} from "node:vm"
import {build} from "vite"
import {devClassSourcePlugin} from "../../tooling/vite-dev-class-source.ts"
import {createFixtureBrowserContext} from "../fixtures/browser-context.mjs"

const ROOT = path.resolve(import.meta.dirname, "../../..")

export function installAccountingRuntime(sql) {
    const runtimeDir = path.join(ROOT, "src/sql/runtime")
    const scripts = readdirSync(runtimeDir).filter(f => f.endsWith(".sql")).sort()
    const runtime = scripts.map(s => readFileSync(path.join(runtimeDir, s), "utf8")).join("\n")
    const seed = readFileSync(path.join(ROOT, "src/sql/bootstrap/0400-configuration-admin.sql"), "utf8")
    sql(`BEGIN;\n${runtime}\n${seed}\nCOMMIT;`)
    assert.equal(sql("SELECT count(*) FROM a_auth_user WHERE email='1@localhost' AND dba;"), "1")
}

export function accountingPublication(schemaName, payload) {
    return `
SET search_path = ${schemaName}, pg_catalog, pg_temp;
SET typeser.environment = 'dev';
DO $$
DECLARE
    ctx a_ctx;
    r a_result;
    out_j jsonb;
    p jsonb := convert_from(decode('${Buffer.from(JSON.stringify(payload)).toString("base64")}', 'base64'), 'UTF8')::jsonb;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email = '1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.is_debug := true;
    ctx.proc := 'conf-save';
    r.failed := false;
    CALL a_call_conf(ctx, r, p, out_j);
    IF r.failed THEN RAISE EXCEPTION 'a_call_conf failed: %', r.msg; END IF;
    ctx.proc := 'conf-save-finalize';
    r := NULL; r.failed := false;
    CALL a_call_conf_finalize(ctx, r, jsonb_build_object('configuration_saved', p -> 'configuration_saved'), out_j);
    IF r.failed THEN RAISE EXCEPTION 'a_call_conf_finalize failed: %', r.msg; END IF;
END $$;
`
}

export async function buildSyntheticModel(schemaName, evolveChart = false, prepareModel, extension = {}) {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "typeser-pub-acc-"))
    const mdFile = path.join(tmpDir, "md.tsx")
    const entryFile = path.join(tmpDir, "entry.ts")
    const rlsDept = path.join(tmpDir, "reg_rls.sql")
    const rlsCoa = path.join(tmpDir, "coa_rls.sql")
    const rlsDoc = path.join(tmpDir, "doc_rls.sql")
    const rlsSimple = path.join(tmpDir, "simple_rls.sql")

    writeFileSync(rlsDept, `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_211 ON t_reg;
CREATE POLICY a_rls_211
ON t_reg
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING (
    (SELECT a_current_user_ref()) IS NOT NULL
    AND ("dept_bal$" = COALESCE(NULLIF(current_setting('r1.test_dept', true), '')::uuid, "dept_bal$"))
);
`)
    writeFileSync(rlsCoa, `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_209 ON t_coa;
CREATE POLICY a_rls_209
ON t_coa
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING ((SELECT a_current_user_ref()) IS NOT NULL);
`)
    writeFileSync(rlsDoc, `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_210 ON t_doc;
CREATE POLICY a_rls_210
ON t_doc
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING ((SELECT a_current_user_ref()) IS NOT NULL);
`)
    writeFileSync(rlsSimple, `--<<MD
-- Trigger type: rls_select_permissive
DROP POLICY IF EXISTS a_rls_216 ON t_simple;
CREATE POLICY a_rls_216
ON t_simple
AS PERMISSIVE
FOR SELECT
TO r1_runtime
--MD>>
USING ((SELECT a_current_user_ref()) IS NOT NULL);
`)

    const source = `
import {
    attr_dynamic_view, attr_memory, attr_ref, attr_ref_list, attr_register_resource,
    attr_scalar, attr_scalar_ref_union, attr_standard, attr_table, md_accounting_register, md_accumulation_register,
    md_boolean, md_catalog, md_chart_of_accounts, md_characteristic_type_plan, md_document, md_form,
    md_memory_object, md_metadata, md_number, md_scalar_ref_union, md_site, md_string, md_subsystem, md_trigger,
    sys_account_type, sys_accounting_boundary, sys_accounting_record_type, sys_bool, sys_data_time, sys_include_in_interface,
    sys_info_register_field_kind, sys_integer, sys_number_mode, sys_register_boundary, sys_string, sys_string100,
    sys_timestamp, sys_trigger_type,
} from "src/platform/metadata/metadata";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language} from "src/platform/query/dynamic-view";
import {q_parameter_use} from "src/platform/query/query-metadata";
import {attr_list_wrapper, attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import type {MdModelClassSpec, SpecChildren, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {Ref} from "src/platform/runtime/impl-ref";
import rlsHandler$ from "./reg_rls.sql?raw";
import coaRlsHandler$ from "./coa_rls.sql?raw";
import docRlsHandler$ from "./doc_rls.sql?raw";
import simpleRlsHandler$ from "./simple_rls.sql?raw";

export class app_site extends md_site {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: -1, description$: "Site"} as const satisfies SpecStaticValues<typeof app_site>),
        values$: () => ({
            admin$: {ref$: 1, code$: 1, description$: "Admin"} as const,
            site1$: {ref$: 2, code$: 2, description$: "App", entry_point$: "default"} as const,
        } as const satisfies SpecValues<typeof app_site>),
    } as const satisfies MdModelClassSpec<typeof app_site>;
}

export class subsystems extends md_subsystem {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: -10, description$: "Subsystems"} as const satisfies SpecStaticValues<typeof subsystems>),
        values$: () => ({
            core$: {ref$: 1, code$: 1, description$: "Core", include_in_interface$: sys_include_in_interface.yes$, sites$: [app_site.admin$, app_site.site1$]} as const,
        } as const satisfies SpecValues<typeof subsystems>),
    } as const satisfies MdModelClassSpec<typeof subsystems>;
}

export class t_code8 extends md_string {
    static spec_$: any = {staticFieldValues$: () => ({length$: 8, code$: 101, description$: "Code8"})};
}
export class t_code18 extends md_string {
    static spec_$: any = {staticFieldValues$: () => ({length$: 18, code$: 102, description$: "Code18"})};
}
export class t_order10 extends md_string {
    static spec_$: any = {staticFieldValues$: () => ({length$: 10, code$: 103, description$: "Order10"})};
}
export class t_str50 extends md_string {
    static spec_$: any = {staticFieldValues$: () => ({length$: 50, code$: 104, description$: "Str50"})};
}
export class t_amt extends md_number {
    static spec_$: any = {staticFieldValues$: () => ({digit_count$: 15, precision$: 2, mode$: sys_number_mode.unrestricted$, code$: 105, description$: "Amt"})};
}
export class t_qty extends md_number {
    static spec_$: any = {staticFieldValues$: () => ({digit_count$: 15, precision$: 3, mode$: sys_number_mode.unrestricted$, code$: 106, description$: "Qty"})};
}

export class t_dept extends md_catalog {
    declare code$: string;
    declare description$: string;
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$], code$: 201, description$: "Dept"}),
        instanceFields$: () => ({code$: {role: attr_standard, type: t_code8}, description$: {role: attr_standard, type: sys_string100, included_in_representation$: true}}),
    };
}

export class t_sc_val extends md_scalar_ref_union {
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.admin$, app_site.site1$], code$: 202, description$: "ScVal"}),
        types$: () => ([t_dept, t_str50, t_amt, sys_bool, sys_data_time]),
    };
}

export class t_sc_types extends md_characteristic_type_plan {
    declare code$: string;
    declare description$: string;
    declare type$: typeof t_sc_val;
    declare static readonly departments$: t_sc_types;
    declare static readonly notes$: t_sc_types;
    declare static readonly metrics$: t_sc_types;
    declare static readonly flags$: t_sc_types;
    declare static readonly timestamps$: t_sc_types;
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$], code$: 203, description$: "ScTypes"}),
        instanceFields$: () => ({code$: {role: attr_standard, type: t_code8}, description$: {role: attr_standard, type: sys_string100, included_in_representation$: true}, type$: {role: attr_standard, type: t_sc_val}}),
        values$: () => ({
            departments$: {ref$: 1, code$: "001", description$: "Departments", type$: t_dept},
            notes$: {ref$: 2, code$: "002", description$: "Notes", type$: t_str50},
            metrics$: {ref$: 3, code$: "003", description$: "metrics", type$: t_amt},
            flags$: {ref$: 4, code$: "004", description$: "flags", type$: sys_bool},
            timestamps$: {ref$: 5, code$: "005", description$: "timestamps", type$: sys_data_time},
        }),
    };
}

export class t_coa$ext_dimension_types extends md_memory_object {
    declare ext_dimension_type$: Ref<t_sc_types>;
    declare turnovers_only$: boolean;
    declare predefined$: boolean;
    ${evolveChart ? "declare detail$: boolean;" : ""}
    declare sum_flag$: boolean;
    declare qty_flag$: boolean;
    static spec_$: any = {
        staticFieldValues$: () => ({sites$: [app_site.admin$, app_site.site1$], code$: 204, description$: "CoaScRow"}),
        instanceFields$: () => ({
            ext_dimension_type$: {role: attr_ref, type: t_sc_types, code$: 1, description$: "Type"},
            turnovers_only$: {role: attr_scalar, type: sys_bool, code$: 2, description$: "TurnoversOnly"},
            sum_flag$: {role: attr_scalar, type: sys_bool, code$: 3, description$: "SumFlag"},
            qty_flag$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "QtyFlag"},
            predefined$: {role: attr_scalar, type: sys_bool, code$: 5, description$: "Predefined"},
            ${evolveChart ? 'detail$: {role: attr_scalar, type: sys_bool, code$: 6, description$: "Detail"},' : ""}
        }),
    };
}

export class t_coa extends md_chart_of_accounts {
    declare is_deleted$: boolean;
    declare code$: string;
    declare description$: string;
    declare parent$: Ref<t_coa>;
    declare order$: string;
    declare account_type$: sys_account_type;
    declare off_balance$: boolean;
    declare flag_qty$: boolean;
    declare ext_dimension_types$: attr_table_wrapper<t_coa$ext_dimension_types>;
    declare static readonly a_10$: t_coa;
    declare static readonly a_41$: t_coa;
    declare static readonly a_41_01$: t_coa;
    declare static readonly a_80$: t_coa;
    declare static readonly a_001$: t_coa;
    declare static readonly a_71$: t_coa;
    declare static readonly a_72$: t_coa;
    static spec_$: any = {
        static$: () => ({
            accounting_flags_$: () => [t_coa.fields_$!.flag_qty$],
            ext_dimension_accounting_flags_$: () => [t_coa$ext_dimension_types.fields_$!.sum_flag$, t_coa$ext_dimension_types.fields_$!.qty_flag$],
        }),
        staticFieldValues$: () => ({
            include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$],
            code_mask$: "@@.@@", auto_order_by_code$: true, order_length$: 10, max_ext_dimension_count$: 2,
            ext_dimension_types_plan$: t_sc_types, auto_numbering$: false, check_unique$: true, code$: 205, description$: "Coa",
        }),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: t_code8},
            description$: {role: attr_standard, type: sys_string100, included_in_representation$: true},
            parent$: {role: attr_standard, type: t_coa},
            is_deleted$: {role: attr_standard, type: sys_bool},
            order$: {role: attr_standard, type: t_order10},
            account_type$: {role: attr_standard, type: sys_account_type},
            off_balance$: {role: attr_standard, type: sys_bool},
            flag_qty$: {role: attr_scalar, type: sys_bool, code$: 1, description$: "QtyFlag"},
            ext_dimension_types$: {role: attr_table, type: t_coa$ext_dimension_types, code$: 2, description$: "ExtDims"},
        }),
        values$: () => ({
            a_10$: {ref$: 1, code$: "10", description$: "Materials", account_type$: sys_account_type.active$, off_balance$: false, flag_qty$: true, ext_dimension_types$: []},
            a_41$: {ref$: 2, code$: "41", description$: "GoodsParent", account_type$: sys_account_type.active$, off_balance$: false, flag_qty$: true, ext_dimension_types$: []},
            a_41_01$: {ref$: 3, code$: "41.01", description$: "Goods", parent$: t_coa.a_41$, account_type$: sys_account_type.active$, off_balance$: false, flag_qty$: true, ext_dimension_types$: [
                {predefined$: true, ext_dimension_type$: t_sc_types.departments$, turnovers_only$: false, sum_flag$: true, qty_flag$: true},
                {predefined$: true, ext_dimension_type$: t_sc_types.notes$, turnovers_only$: true, sum_flag$: false, qty_flag$: true},
            ]},
            a_80$: {ref$: 4, code$: "80", description$: "Equity", account_type$: sys_account_type.passive$, off_balance$: false, flag_qty$: false, ext_dimension_types$: []},
            a_001$: {ref$: 5, code$: "001", description$: "OffBal", account_type$: sys_account_type.active$, off_balance$: true, flag_qty$: false, ext_dimension_types$: []},
            a_71$: {ref$: 6, code$: "71", description$: "Scalars 1", account_type$: sys_account_type.active_passive$, off_balance$: false, flag_qty$: true, ext_dimension_types$: [
                {predefined$: true, ext_dimension_type$: t_sc_types.metrics$, turnovers_only$: false, sum_flag$: true, qty_flag$: true},
                {predefined$: true, ext_dimension_type$: t_sc_types.flags$, turnovers_only$: false, sum_flag$: true, qty_flag$: true},
            ]},
            a_72$: {ref$: 7, code$: "72", description$: "Scalars 2", account_type$: sys_account_type.active_passive$, off_balance$: false, flag_qty$: true, ext_dimension_types$: [
                {predefined$: true, ext_dimension_type$: t_sc_types.timestamps$, turnovers_only$: false, sum_flag$: true, qty_flag$: true},
            ]},
        }),
    };
}

export class t_doc extends md_document {
    declare code$: string;
    declare date$: Date;
    declare is_deleted$: boolean;
    static spec_$: any = {
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$], code$: 206, description$: "Doc"}),
        instanceFields$: () => ({code$: {role: attr_standard, type: t_code18}, date$: {role: attr_standard, type: sys_data_time}, is_deleted$: {role: attr_standard, type: sys_bool}}),
    };
}

export class trigger extends md_trigger {
    declare static readonly t_coa$select$: trigger;
    declare static readonly t_doc$select$: trigger;
    declare static readonly t_reg$select$: trigger;
    declare static readonly t_simple$select$: trigger;
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 208, description$: "Triggers"}),
        values$: () => ({
            t_coa$select$: {ref$: 1, code$: 209, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [t_coa], handler$: coaRlsHandler$, sites$: []},
            t_doc$select$: {ref$: 2, code$: 210, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [t_doc], handler$: docRlsHandler$, sites$: []},
            t_reg$select$: {ref$: 3, code$: 211, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [t_reg], handler$: rlsHandler$, sites$: []},
            t_simple$select$: {ref$: 4, code$: 216, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [t_simple], handler$: simpleRlsHandler$, sites$: []},
        }),
    };
}

export class t_reg extends md_accounting_register {
    declare period$: Date;
    declare period_adjustment$: number;
    declare recorder$: Ref<t_doc>;
    declare rn$: number;
    declare active$: boolean;
    declare account_dr$: Ref<t_coa>;
    declare account_cr$: Ref<t_coa>;
    declare dept_bal$: Ref<t_dept>;
    declare tag_dr$: string;
    declare tag_cr$: string;
    declare flag_dept_dr$: Ref<t_dept>;
    declare flag_dept_cr$: Ref<t_dept>;
    declare amount$: number;
    declare qty_dr$: number;
    declare qty_cr$: number;
    declare ext_kind_dr1$: Ref<t_sc_types>;
    declare ext_val_dr1$: U<typeof t_sc_val>;
    declare ext_kind_dr2$: Ref<t_sc_types>;
    declare ext_val_dr2$: U<typeof t_sc_val>;
    declare ext_kind_cr1$: Ref<t_sc_types>;
    declare ext_val_cr1$: U<typeof t_sc_val>;
    declare ext_kind_cr2$: Ref<t_sc_types>;
    declare ext_val_cr2$: U<typeof t_sc_val>;
    static spec_$: any = {
        static$: () => ({
            accounting_binding_$: () => ({
                dimensions$: [
                    {name$: "dept_bal$", balance$: true, deny_incomplete_values$: true, field$: t_reg.fields_$!.dept_bal$},
                    {name$: "tag$", balance$: false, dr$: t_reg.fields_$!.tag_dr$, cr$: t_reg.fields_$!.tag_cr$},
                    {name$: "flag_dept$", balance$: false, dr$: t_reg.fields_$!.flag_dept_dr$, cr$: t_reg.fields_$!.flag_dept_cr$, accounting_flag$: t_coa.fields_$!.flag_qty$},
                ],
                resources$: [
                    {name$: "amount$", balance$: true, field$: t_reg.fields_$!.amount$, ext_dimension_accounting_flag$: t_coa$ext_dimension_types.fields_$!.sum_flag$},
                    {name$: "qty$", balance$: false, dr$: t_reg.fields_$!.qty_dr$, cr$: t_reg.fields_$!.qty_cr$, accounting_flag$: t_coa.fields_$!.flag_qty$, ext_dimension_accounting_flag$: t_coa$ext_dimension_types.fields_$!.qty_flag$},
                ],
                ext_dimensions_dr$: [
                    {kind$: t_reg.fields_$!.ext_kind_dr1$, value$: t_reg.fields_$!.ext_val_dr1$},
                    {kind$: t_reg.fields_$!.ext_kind_dr2$, value$: t_reg.fields_$!.ext_val_dr2$},
                ],
                ext_dimensions_cr$: [
                    {kind$: t_reg.fields_$!.ext_kind_cr1$, value$: t_reg.fields_$!.ext_val_cr1$},
                    {kind$: t_reg.fields_$!.ext_kind_cr2$, value$: t_reg.fields_$!.ext_val_cr2$},
                ],
            }),
        }),
        staticFieldValues$: () => ({
            include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$],
            chart_of_accounts$: t_coa, correspondence$: true, period_adjustment_length$: 2, enable_totals_splitting$: true,
            code$: 207, description$: "Reg",
        }),
        instanceFields$: () => ({
            period$: {role: attr_standard, type: sys_timestamp},
            period_adjustment$: {role: attr_standard, type: sys_integer},
            recorder$: {role: attr_standard, type: t_doc},
            rn$: {role: attr_standard, type: sys_integer},
            active$: {role: attr_standard, type: sys_bool},
            account_dr$: {role: attr_standard, type: t_coa},
            account_cr$: {role: attr_standard, type: t_coa},
            dept_bal$: {role: attr_ref, type: t_dept, code$: 1, description$: "DeptBal"},
            tag_dr$: {role: attr_scalar, type: t_str50, code$: 2, description$: "TagDr"},
            tag_cr$: {role: attr_scalar, type: t_str50, code$: 3, description$: "TagCr"},
            amount$: {role: attr_register_resource, type: t_amt, code$: 4, description$: "Amount"},
            qty_dr$: {role: attr_register_resource, type: t_qty, code$: 5, description$: "QtyDr"},
            qty_cr$: {role: attr_register_resource, type: t_qty, code$: 6, description$: "QtyCr"},
            ext_kind_dr1$: {role: attr_ref, type: t_sc_types, code$: 7, description$: "KD1"},
            ext_val_dr1$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 8, description$: "VD1"},
            ext_kind_dr2$: {role: attr_ref, type: t_sc_types, code$: 9, description$: "KD2"},
            ext_val_dr2$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 10, description$: "VD2"},
            ext_kind_cr1$: {role: attr_ref, type: t_sc_types, code$: 11, description$: "KC1"},
            ext_val_cr1$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 12, description$: "VC1"},
            ext_kind_cr2$: {role: attr_ref, type: t_sc_types, code$: 13, description$: "KC2"},
            ext_val_cr2$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 14, description$: "VC2"},
            flag_dept_dr$: {role: attr_ref, type: t_dept, code$: 15, description$: "FlagDeptDr"},
            flag_dept_cr$: {role: attr_ref, type: t_dept, code$: 16, description$: "FlagDeptCr"},
        }),
    };
}

export class t_simple extends md_accounting_register {
    declare period$: Date;
    declare recorder$: Ref<t_doc>;
    declare rn$: number;
    declare active$: boolean;
    declare account$: Ref<t_coa>;
    declare record_type$: number;
    declare flag_tag$: string;
    declare qty_s$: number;
    declare amount_s$: number;
    declare ext_kind1$: Ref<t_sc_types>;
    declare ext_val1$: U<typeof t_sc_val>;
    declare ext_kind2$: Ref<t_sc_types>;
    declare ext_val2$: U<typeof t_sc_val>;
    static spec_$: any = {
        static$: () => ({
            accounting_binding_$: () => ({
                dimensions$: [
                    {name$: "flag_tag$", balance$: true, field$: t_simple.fields_$!.flag_tag$, accounting_flag$: t_coa.fields_$!.flag_qty$},
                ],
                resources$: [
                    {name$: "amount_s$", balance$: true, field$: t_simple.fields_$!.amount_s$},
                    {name$: "qty_s$", balance$: true, field$: t_simple.fields_$!.qty_s$, accounting_flag$: t_coa.fields_$!.flag_qty$},
                ],
                ext_dimensions$: [
                    {kind$: t_simple.fields_$!.ext_kind1$, value$: t_simple.fields_$!.ext_val1$},
                    {kind$: t_simple.fields_$!.ext_kind2$, value$: t_simple.fields_$!.ext_val2$},
                ],
            }),
        }),
        staticFieldValues$: () => ({
            include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$],
            chart_of_accounts$: t_coa, correspondence$: false, period_adjustment_length$: 0, enable_totals_splitting$: false,
            code$: 212, description$: "SimpleReg",
        }),
        instanceFields$: () => ({
            period$: {role: attr_standard, type: sys_timestamp},
            recorder$: {role: attr_standard, type: t_doc},
            rn$: {role: attr_standard, type: sys_integer},
            active$: {role: attr_standard, type: sys_bool},
            account$: {role: attr_standard, type: t_coa},
            record_type$: {role: attr_standard, type: sys_accounting_record_type},
            flag_tag$: {role: attr_scalar, type: t_str50, code$: 1, description$: "FlagTag"},
            amount_s$: {role: attr_register_resource, type: t_amt, code$: 2, description$: "AmtS"},
            qty_s$: {role: attr_register_resource, type: t_qty, code$: 3, description$: "QtyS"},
            ext_kind1$: {role: attr_ref, type: t_sc_types, code$: 4, description$: "K1"},
            ext_val1$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 5, description$: "V1"},
            ext_kind2$: {role: attr_ref, type: t_sc_types, code$: 6, description$: "K2"},
            ext_val2$: {role: attr_scalar_ref_union, type: t_sc_val, code$: 7, description$: "V2"},
        }),
    };
}

export class t_coa2 extends md_chart_of_accounts {
    declare code$: string;
    declare description$: string;
    declare parent$: Ref<t_coa2>;
    declare order$: string;
    declare account_type$: sys_account_type;
    declare off_balance$: boolean;
    static spec_$: any = {
        staticFieldValues$: () => ({
            include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$],
            code_mask$: "@@", auto_order_by_code$: true, order_length$: 10, max_ext_dimension_count$: 0,
            auto_numbering$: false, check_unique$: true, code$: 213, description$: "Coa2",
        }),
        instanceFields$: () => ({
            code$: {role: attr_standard, type: t_code8},
            description$: {role: attr_standard, type: sys_string100, included_in_representation$: true},
            parent$: {role: attr_standard, type: t_coa2},
            order$: {role: attr_standard, type: t_order10},
            account_type$: {role: attr_standard, type: sys_account_type},
            off_balance$: {role: attr_standard, type: sys_bool},
        }),
        values$: () => ({
            b_01$: {ref$: 1, code$: "01", description$: "Coa2Acct", account_type$: sys_account_type.active$, off_balance$: false},
        }),
    };
}

export class t_accum extends md_accumulation_register {
    declare is_debit$: boolean;
    declare active$: boolean;
    declare rn$: number;
    declare period$: Date;
    declare recorder$: Ref<t_doc>;
    declare dept$: Ref<t_dept>;
    declare amount$: number;
    static spec_$: any = {
        staticFieldValues$: () => ({
            include_in_interface$: sys_include_in_interface.yes$, sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$],
            code$: 214, description$: "Accum",
        }),
        instanceFields$: () => ({
            is_debit$: {role: attr_standard, type: sys_bool},
            active$: {role: attr_standard, type: sys_bool},
            rn$: {role: attr_standard, type: sys_integer},
            period$: {role: attr_standard, type: sys_timestamp},
            recorder$: {role: attr_standard, type: t_doc},
            dept$: {role: attr_ref, type: t_dept, code$: 1, info_register_kind$: sys_info_register_field_kind.dimension$},
            amount$: {role: attr_scalar, type: t_amt, code$: 2, info_register_kind$: sys_info_register_field_kind.resource$},
        }),
    };
}

function view_acc_bound$() {
    return {
        ref$: "00000000-0000-0000-0000-000100d7ffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}],
        data_parameters$: [{name$: "at", value_type$: sys_accounting_boundary, use$: q_parameter_use.always$}],
        settings$: [],
        fields$: [
            {field$: {field$: "account$" as const, value_role$: attr_ref, value_type$: t_coa}},
            {field$: {field$: "amount_balance$" as const, value_role$: attr_scalar, value_type$: t_amt}},
        ],
        query_text$: "SELECT r.account$, r.amount_balance$::t_amt AS amount_balance$ FROM AccountingRegister.t_reg.Balance(&at) AS r",
    } as const
}

function view_reg_bound$() {
    return {
        ref$: "00000000-0000-0000-0000-000200d7ffec",
        custom_query$: true,
        query_language$: q_dynamic_query_language.onec$,
        key_type$: q_dynamic_list_key_type.row_key$,
        key_fields$: [{path$: [1]}],
        data_parameters$: [{name$: "at", value_type$: sys_register_boundary, use$: q_parameter_use.always$}],
        settings$: [],
        fields$: [
            {field$: {field$: "account$" as const, value_role$: attr_ref, value_type$: t_coa}},
            {field$: {field$: "amount_balance$" as const, value_role$: attr_scalar, value_type$: t_amt}},
        ],
        query_text$: "SELECT r.account$, r.amount_balance$::t_amt AS amount_balance$ FROM AccountingRegister.t_reg.Balance(&at) AS r",
    } as const
}

export class t_www_form extends md_form {
    declare v_acc_bound$: md_dynamic_view<any>;
    declare v_reg_bound$: md_dynamic_view<any>;
    static spec_$: any = {
        staticFieldValues$: () => ({
            route_path$: "t-www-form", include_in_interface$: sys_include_in_interface.yes$,
            sub_system$: subsystems.core$, sites$: [app_site.admin$, app_site.site1$], code$: 215, description$: "WwwForm",
        }),
        instanceFields$: () => ({
            v_acc_bound$: {role: attr_dynamic_view, type: view_acc_bound$, code$: 1},
            v_reg_bound$: {role: attr_dynamic_view, type: view_reg_bound$, code$: 2},
        }),
    };
}

${extension.declarations ?? ""}
export class configuration extends md_metadata {
    static spec_$: any = {
        staticFieldValues$: () => ({code$: 1, description$: "SyntheticAccTest"}),
        children$: () => [app_site, subsystems, t_code8, t_code18, t_order10, t_str50, t_amt, t_qty, t_dept, t_sc_val, t_sc_types, t_coa$ext_dimension_types, t_coa, t_coa2, t_doc, t_reg, t_simple, t_accum, trigger${extension.children?.map(type => ", " + type).join("") ?? ""}],
    };
}
`
    writeFileSync(mdFile, extension.revise ? extension.revise(source) : source, "utf8")

    writeFileSync(entryFile, `
import {initMetadata} from "src/platform/metadata/metadata-init";
import {md_accounting_register} from "src/platform/metadata/metadata";
import {buildPostgresConfigurationPayload$} from "src/platform/configurator/save-to-pg";
import {validateAccountingRegister$} from "src/platform/metadata/accounting-register";
import * as md$ from "./md";
export function build$(prepare?: (model: typeof md$) => void) {
    prepare?.(md$);
    initMetadata(md$.configuration, true, [md$.t_www_form]);
    // ACC2-06 metadata validator check: correspondence + balance$: true + accounting_flag$ must throw
    let balFlagErr = "";
    try {
        class bad_bal_flag extends md_accounting_register {
            static chart_of_accounts$ = md$.t_coa;
            static correspondence$ = true;
            static period_adjustment_length$ = 2;
            static sites$ = md$.t_reg.sites$;
            static accounting_binding_$ = () => ({
                dimensions$: [{name$: "dept_bal$", balance$: true, field$: md$.t_reg.fields_$!.dept_bal$, accounting_flag$: md$.t_coa.fields_$!.flag_qty$}],
                resources$: [{name$: "amount$", balance$: true, field$: md$.t_reg.fields_$!.amount$}],
            });
        }
        validateAccountingRegister$(bad_bal_flag, Object.values(md$.t_reg.fields_$!));
    } catch (e: any) {
        balFlagErr = String(e?.message ?? e);
    }
    if (!/cannot use accounting_flag/.test(balFlagErr)) {
        throw new Error("Expected validateAccountingRegister$ to reject balance dimension with accounting_flag$ on correspondence register, got: " + balFlagErr);
    }
    const built$ = buildPostgresConfigurationPayload$(md$.configuration, ${JSON.stringify(schemaName)}, [md$.t_www_form]);
    return {payload: built$.payload$, registerQueryTypes: built$.registerQueryTypes$};
}
`, "utf8")

    try {
        const built = await build({
            configFile: false,
            envFile: false,
            root: ROOT,
            logLevel: "error",
            plugins: [devClassSourcePlugin({sourceRoot: ROOT, ideaProject: "fixture"}).plugin],
            resolve: {
                alias: {
                    src: path.join(ROOT, "src"),
                    "typeser-apps.json": path.join(ROOT, "common-resources/typeser-demo-apps.json"),
                },
            },
            define: {__IS_DEV__: "1", __DEV_TOKEN__: '"fixture"', "process.env.NODE_ENV": '"production"'},
            build: {
                write: false,
                minify: false,
                target: "esnext",
                lib: {entry: entryFile, name: "SyntheticAccModel", formats: ["iife"]},
            },
        })
        const code = [built].flat().flatMap(c => c.output).find(f => f.isEntry).code
        const ctx = createFixtureBrowserContext()
        new Script(code).runInContext(ctx, {timeout: 30000})
        return {tmpDir, ...ctx.SyntheticAccModel.build$(prepareModel)}
    } catch (e) {
        rmSync(tmpDir, {recursive: true, force: true})
        throw e
    }
}
