import assert from "node:assert/strict"
import {compileAccountingManager$} from "../../../platform/configurator/accounting-manager.ts"
import {compileRegisterBaseFunctions$, compileRegisterQuery$} from "../../../platform/configurator/register-query-compiler.ts"

const coaType = {
    id: "10a28",
    name: "acc_chart",
    kind: "md_chart_of_accounts",
    attributes: [
        {name: "ref$", kind: "d", typeId: "20a28", typeName: "sys_ref_acc_chart"},
        {name: "code$", kind: "a", typeId: "text", typeName: "text"},
        {name: "off_balance$", kind: "a", typeId: "boolean", typeName: "boolean"},
    ],
}

const planType = {
    id: "10a26",
    name: "acc_subconto_types",
    kind: "md_characteristic_type_plan",
    attributes: [{name: "ref$", kind: "d", typeId: "20a26", typeName: "sys_ref_acc_subconto_types"}],
}

const regMeta = {
    coaTypeId: "10a28",
    coaName: "acc_chart",
    coaRefTypeId: "20a28",
    coaRefTypeName: "sys_ref_acc_chart",
    planTypeId: "10a26",
    planName: "acc_subconto_types",
    planRefTypeId: "20a26",
    planRefTypeName: "sys_ref_acc_subconto_types",
    extDimUnionTypeId: "10a25",
    extDimUnionTypeName: "acc_subconto_val_union",
    extDimBranches: {"20a20":"r"},
    correspondence: true,
    periodAdjustmentLength: 3,
    maxExtDimensionCount: 3,
    enableTotalsSplitting: true,
    dimensions: [
        {name: "org$", balance: true, col: "org$", typeId: "20a20", typeName: "sys_ref_acc_org"},
        {name: "currency$", balance: false, drCol: "currency_dr$", crCol: "currency_cr$", accountingFlag: "currency$", typeId: "20a21", typeName: "sys_ref_acc_currency"},
    ],
    resources: [
        {name: "amount$", balance: true, col: "amount$", precision: 2, extDimFlag: "sum_flag$", typeId: "num15_2", typeName: "numeric"},
        {name: "quantity$", balance: false, drCol: "quantity_dr$", crCol: "quantity_cr$", accountingFlag: "quantitative$", extDimFlag: "qty_flag$", precision: 3, typeId: "num15_3", typeName: "numeric"},
    ],
    extSlotsDr: [
        {slot: 1, kindCol: "ext_kind_dr1$", valCol: "ext_val_dr1$"},
        {slot: 2, kindCol: "ext_kind_dr2$", valCol: "ext_val_dr2$"},
        {slot: 3, kindCol: "ext_kind_dr3$", valCol: "ext_val_dr3$"},
    ],
    extSlotsCr: [
        {slot: 1, kindCol: "ext_kind_cr1$", valCol: "ext_val_cr1$"},
        {slot: 2, kindCol: "ext_kind_cr2$", valCol: "ext_val_cr2$"},
        {slot: 3, kindCol: "ext_kind_cr3$", valCol: "ext_val_cr3$"},
    ],
    extSlotsSingle: [],
}

const regType = {
    id: "10a30",
    name: "acc_main",
    kind: "md_accounting_register",
    attributes: [
        {name: "period$", kind: "s", typeId: "ts", typeName: "timestamp"},
        {name: "period_adjustment$", kind: "s", typeId: "int", typeName: "integer"},
        {name: "recorder$", kind: "s", typeId: "rec", typeName: "sys_ref_acc_entry"},
        {name: "rn$", kind: "s", typeId: "int", typeName: "integer"},
        {name: "active$", kind: "s", typeId: "bool", typeName: "boolean"},
        {name: "account_dr$", kind: "s", typeId: "20a28", typeName: "sys_ref_acc_chart"},
        {name: "account_cr$", kind: "s", typeId: "20a28", typeName: "sys_ref_acc_chart"},
        {name: "org$", kind: "d", typeId: "20a20", typeName: "sys_ref_acc_org"},
        {name: "currency_dr$", kind: "a", typeId: "20a21", typeName: "sys_ref_acc_currency"},
        {name: "currency_cr$", kind: "a", typeId: "20a21", typeName: "sys_ref_acc_currency"},
        {name: "amount$", kind: "r", typeId: "num15_2", typeName: "numeric"},
        {name: "quantity_dr$", kind: "r", typeId: "num15_3", typeName: "numeric"},
        {name: "quantity_cr$", kind: "r", typeId: "num15_3", typeName: "numeric"},
        {name: "content$", kind: "a", typeId: "text", typeName: "text"},
        {name: "ext_val_dr1$", kind: "a", typeId: "10a25", typeName: "acc_subconto_val_union", memberTypeIds: ["20a20"]},
    ],
    accounting: regMeta,
}

const nonCoaCatalog = {
    id: "10a20",
    name: "acc_org",
    kind: "md_catalog",
    attributes: [{name: "ref$", kind: "d", typeId: "20a20", typeName: "sys_ref_acc_org"}],
}

const model = [coaType, planType, regType, nonCoaCatalog]
const params = [
    {name: "p", typeName: "sys_accounting_boundary", typeId: "abound", required: false},
    {name: "b", typeName: "sys_timestamp", typeId: "ts", required: false},
    {name: "e", typeName: "sys_timestamp", typeId: "ts", required: false},
    {name: "acc", typeName: "sys_ref_acc_chart", typeId: "20a28", required: false},
    {name: "sub", typeName: "sys_ref_acc_subconto_types", typeId: "20a26", required: false, isList: true},
    {name: "org", typeName: "sys_ref_acc_org", typeId: "20a20", required: false},
    {name: "ext_val", typeName: "acc_subconto_val_union", typeId: "10a25", required: false},
]

// 1. Base functions emit all 5 SECURITY INVOKER RETURNS TABLE functions
const base = compileRegisterBaseFunctions$("dev_p1", model)
assert.deepEqual(base.map(f => f.name), ["balance", "turnovers", "balance_and_turnovers", "drcr_turnovers", "records_with_ext_dimensions"])
assert.ok(base.every(f => f.sql.includes("SECURITY INVOKER") && f.sql.includes("RETURNS TABLE")))

// 2. Balance with hierarchy + ExtDimensions list + Condition compiles AT1..AT3 UNION ALL & slot permutation
const bal = compileRegisterQuery$(
    "SELECT t.account$, t.ext_dimension1$, t.amount_balance$ FROM AccountingRegister.acc_main.Balance(&p, Account IN HIERARCHY (&acc), &sub, Org = &org) t",
    "dev_p1", params, model,
)
assert.ok(bal.functions[0].sql.includes("a_accounting_account_tree"))
assert.ok(bal.functions[0].sql.includes("acct_slots"))
assert.ok(bal.functions[0].sql.includes('acc_main$at1'))
assert.ok(bal.functions[0].sql.includes('acc_main$at3'))
assert.ok(!bal.functions[0].sql.includes('acc_main$at0'))
assert.ok(!bal.functions[0].sql.includes("GREATEST"))

const balDrCr = compileRegisterQuery$(
    "SELECT t.account$, t.amount_balance$, t.amount_balance_dr$, t.amount_balance_cr$ FROM AccountingRegister.acc_main.Balance(&p) t",
    "dev_p1", params, model,
)
assert.ok(balDrCr.functions[0].sql.includes("GREATEST"))
const splitScalar = compileRegisterQuery$(
    "SELECT t.amount_balance_dr$, t.amount_splitted_balance_cr$ FROM AccountingRegister.acc_main.Balance(&p, Account = &acc) t",
    "dev_p1", params, model,
).functions[0].sql
assert.match(splitScalar, /min\(m\."account_type"\)/)
assert.doesNotMatch(splitScalar, /GROUP BY u\."account\$"|HAVING /)
assert.ok(splitScalar.includes('"amount_splitted_balance_dr$" numeric(38,2)'))
assert.ok(splitScalar.includes('"quantity_splitted_balance_cr$" numeric(38,3)'))

// 3. DrCrTurnovers without ExtDimensions uses $ct; with ExtDimensions bypasses $ct
const drcrCt = compileRegisterQuery$(
    "SELECT t.account_dr$, t.amount_turnover$ FROM AccountingRegister.acc_main.DrCrTurnovers(&b, &e, Month, AccountDr = &acc) t",
    "dev_p1", params, model,
)
assert.ok(drcrCt.functions[0].sql.includes('acc_main$ct'))
for (const name of ["Turnovers", "DrCrTurnovers"]) {
    const scalar = compileRegisterQuery$(
        `SELECT t.amount_turnover$ FROM AccountingRegister.acc_main.${name}(&b, &e) t`,
        "dev_p1", params, model,
    ).functions[0].sql
    assert.doesNotMatch(scalar, /HAVING /)
    if (name === "DrCrTurnovers") {
        assert.match(scalar, /COALESCE\(SUM\(u\.[^)]+\), CASE WHEN \(SELECT at_from IS NOT NULL FROM tplan\) THEN 0 END\)/)
        assert.match(scalar, /a_accounting_check_interval/)
    }
    else assert.match(scalar, /COALESCE\(SUM\(u\./)
}
assert.match(drcrCt.functions[0].sql, /HAVING /)
for (const bad of [
    ", AccountDr = &acc, , AccountCr = &acc",
    "AccountCr = &acc",
    ", , AccountDr = &acc",
    "AccountDr = &acc, , , , AccountCr = &acc",
]) {
    assert.throws(() => compileRegisterQuery$(
        "SELECT t.account_dr$, t.amount_turnover$ FROM AccountingRegister.acc_main.DrCrTurnovers(&b, &e, Month, " + bad + ") t",
        "dev_p1", params, model,
    ), /DrCrTurnovers.*parameter 5|unavailable/i, bad)
}
const drcrFiltered = compileRegisterQuery$(
    "SELECT t.account_dr$, t.ext_dimension_cr1$, t.amount_turnover$ FROM AccountingRegister.acc_main.DrCrTurnovers(&b, &e, Month, AccountDr = &acc, &sub, AccountCr = &acc, &sub, Org = &org) t",
    "dev_p1", params, model,
)
assert.ok(drcrFiltered.functions[0].sql.includes('acct_slots_cr'))

const drcrFallback = compileRegisterQuery$(
    "SELECT t.account_dr$, t.ext_dimension_dr1$, t.amount_turnover$ FROM AccountingRegister.acc_main.DrCrTurnovers(&b, &e, Month, AccountDr = &acc, &sub) t",
    "dev_p1", params, model,
)
assert.ok(!drcrFallback.functions[0].sql.includes('acc_main$ct'))

// 4. Russian aliases match EN functions (same query-shape SQL)
const ruBal = compileRegisterQuery$(
    "ВЫБРАТЬ t.account$, t.amount_balance$ ИЗ РегистрБухгалтерии.acc_main.Остатки(&p, Счет В ИЕРАРХИИ (&acc), , Org = &org) КАК t",
    "dev_p1", params, model,
)
assert.ok(ruBal.functions[0].sql.includes('acc_main$at0'))

const other = compileRegisterQuery$(
    "SELECT t.balanced_account$, t.balanced_ext_dimension1$, t.quantity_balanced_turnover$ FROM acc_main.Turnovers(&b, &e, , Account = &acc, &sub, Org=&org, BalancedAccount=&acc, &sub) t",
    "dev_p1", params, model,
).functions[0].sql
assert.match(other, /a_accounting_check_ext_kinds.*BalancedExtDimension/)
assert.match(other, /"quantity_balanced_turnover\$" numeric\(38,3\)/)
assert.doesNotMatch(other, /acc_main\$at/)
for (const test of ["Account=&acc", "AccountDr=&acc", "AccountCr=&acc"])
    assert.throws(() => compileRegisterQuery$("SELECT * FROM acc_main.Turnovers(,,,,,, " + test + ") t", "dev_p1", params, model), /unavailable/)
assert.throws(() => compileRegisterQuery$("SELECT * FROM acc_main.Turnovers(,,,,,,,,) t", "dev_p1", params, model), /at most 8/)

// 5. Turnovers & BalanceAndTurnovers & RecordsWithExtDimensions
const trn = compileRegisterQuery$(
    "SELECT t.period$, t.account$, t.amount_turnover_dt$ FROM acc_main.Turnovers(&b, &e, Month, Account = &acc) t",
    "dev_p1", params, model,
)
assert.ok(trn.functions[0].sql.includes("a_accounting_turnover_plan"))

const batQuery = "SELECT t.period$, t.account$, t.amount_opening_balance$, t.amount_closing_balance$ FROM acc_main.BalanceAndTurnovers(&b, &e, Month, ДвиженияИГраницыПериода, Account = &acc) t"
const bat = compileRegisterQuery$(batQuery, "dev_p1", params, model)
const reportBat = compileRegisterQuery$(batQuery, "dev_p1", params, model, false, "report")
assert.equal(bat.functions.length, 1)
assert.equal(bat.movementQuery, undefined)
assert.equal(reportBat.query, bat.query)
assert.deepEqual(reportBat.functions[0], bat.functions[0])
assert.equal(reportBat.functions.length, 2)
assert.notEqual(reportBat.functions[0].signature, reportBat.functions[1].signature)
assert.ok(reportBat.movementQuery.includes(reportBat.functions[1].discriminatorName))
assert.ok(bat.functions[0].sql.includes("UNBOUNDED PRECEDING"))
const detailAuto = compileRegisterQuery$(
    "SELECT t.rn$, t.amount_turnover$ FROM acc_main.BalanceAndTurnovers(&b,&e,Auto) t",
    "dev_p1", params, model,
).functions[0].sql
assert.ok(detailAuto.includes('GROUP BY u."_accounting_moment$", u."period_adjustment$", u."recorder$", u."rn$"'))
assert.ok(!detailAuto.split("LANGUAGE sql")[0].includes("_accounting_moment$"))
const noRecorder = compileRegisterQuery$(
    "SELECT t.recorder$ FROM AccountingRegister.acc_main.BalanceAndTurnovers(&b,&e,Recorder) t WHERE t.recorder$ = Undefined",
    "dev_p1", params, model,
)
assert.match(noRecorder.query, /'00000000-0000-0000-0000-000000000000'::uuid/)
assert.doesNotMatch(noRecorder.functions[0].sql, /GROUP BY [^\n]*"account\$"/)
assert.match(noRecorder.functions[0].sql, /'00000000-0000-0000-0000-000000000000'::uuid AS "recorder\$"/)
assert.ok(!compileRegisterQuery$("SELECT t.rn$, t.amount_turnover$ FROM acc_main.Turnovers(&b,&e,Auto) t",
    "dev_p1", params, model).functions[0].sql.includes("_accounting_moment$"))
for (const edge of ["opening","closing"]) for (const side of ["dr","cr"])
    assert.ok(bat.functions[0].sql.includes(`"amount_${edge}_splitted_balance_${side}$" numeric(38,2)`))

const rec = compileRegisterQuery$(
    "SELECT t.period$, t.account_dr$, t.ext_dimension_dr1$, t.content$ FROM acc_main.RecordsWithExtDimensions(&b, &e, Org = &org AND ExtDimensionDr1 = &ext_val) t",
    "dev_p1", params, model,
)
assert.ok(rec.functions[0].sql.includes("period_adjustment$"))
assert.ok(rec.functions[0].sql.includes('rg."ext_val_dr1$"'))
assert.ok(rec.functions[0].sql.includes("BEGIN ATOMIC"))
assert.ok(!rec.functions[0].sql.includes("DEFAULT TRUE"))

// 6. ACC-06/ACC-13: BEGIN ATOMIC, no DEFAULT TRUE on shape, scalar InitPlans, sargable bounds, ct aux kind
for (const fn of [bal.functions[0], drcrCt.functions[0], drcrFallback.functions[0], trn.functions[0], bat.functions[0], rec.functions[0]]) {
    assert.ok(fn.sql.includes("BEGIN ATOMIC"), `${fn.name} must use BEGIN ATOMIC`)
    assert.ok(!fn.sql.includes("DEFAULT TRUE"), `${fn.name} shape parameter must not use DEFAULT TRUE`)
}
assert.ok(bal.functions[0].sql.includes("(SELECT bp.use_delta FROM bplan bp)"))
for (const [fn, plan] of [[bal.functions[0], "bplan"], [bat.functions[0], "obplan"]]) {
    for (const edge of ["low","high"]) {
        assert.ok(fn.sql.includes(`CASE WHEN rg."period$" = (SELECT bp.${edge}_period FROM ${plan} bp) THEN a_accounting_boundary_match(`))
    }
}
assert.ok(bal.functions[0].sql.includes('rg."period$" >= (SELECT COALESCE(bp.low_period'))
assert.ok(trn.functions[0].sql.includes("(SELECT tp.head_active FROM tplan tp)"))
assert.ok(trn.functions[0].sql.includes("(SELECT tp.tail_active FROM tplan tp)"))
assert.ok(trn.functions[0].sql.includes('rg."period$" >= (SELECT COALESCE('))
assert.ok(drcrCt.functions[0].sql.includes("'ct')"))
assert.ok(drcrCt.functions[0].sql.includes("(SELECT tp.head_active FROM tplan tp)"))

// 7. ACC-03/ACC-04: DrCrTurnovers w/ ExtDimensions uses acct_slots_dr/cr CTEs & ExtDimensionAccountingFlag per-resource arms
assert.ok(drcrFallback.functions[0].sql.includes("acct_slots_dr AS MATERIALIZED"))
assert.ok(!drcrFallback.functions[0].sql.includes("(SELECT count(*) FROM a_accounting_account_ext_dim"))
assert.ok(drcrFallback.functions[0].sql.includes("sum_flag$") && !drcrFallback.functions[0].sql.includes("qty_flag$"))
const drcrBothFlags = compileRegisterQuery$(
    "SELECT t.account_dr$, t.ext_dimension_dr1$, t.amount_turnover$, t.quantity_turnover_dr$ FROM AccountingRegister.acc_main.DrCrTurnovers(&b, &e, Month, AccountDr = &acc, &sub) t",
    "dev_p1", params, model,
)
assert.ok(drcrBothFlags.functions[0].sql.includes("sum_flag$") && drcrBothFlags.functions[0].sql.includes("qty_flag$"))

// 8. ACC-01: BalanceAndTurnovers obplan IS NOT NULL, boundary points, window frame, ordered bounds, Recorder period_adjustment$
assert.ok(bat.functions[0].sql.includes("WHERE (a1) IS NOT NULL") || bat.functions[0].sql.includes("WHERE a0 IS NOT NULL"))
assert.ok(bat.functions[0].sql.includes("points AS"))
assert.ok(bat.functions[0].sql.includes("ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING"))
assert.ok(bat.functions[0].sql.includes("CASE WHEN"))
const batRec = compileRegisterQuery$(
    "SELECT t.period$, t.recorder$, t.account$, t.amount_opening_balance$ FROM acc_main.BalanceAndTurnovers(&b, &e, Recorder) t",
    "dev_p1", params, model,
)
assert.ok(batRec.functions[0].sql.includes("period_adjustment$"))

// 9. ACC-07 & ACC-08: Condition validation, IN HIERARCHY validation, NOT IN HIERARCHY, referenced-field scoping
assert.throws(
    () => compileRegisterQuery$("SELECT t.account$, t.amount_balance$ FROM AccountingRegister.acc_main.Balance(&p, , , Amount > 0) t", "dev_p1", params, model),
    /unavailable/,
)
assert.throws(
    () => compileRegisterQuery$("SELECT t.account$, t.amount_balance$ FROM AccountingRegister.acc_main.Balance(&p, , , Content = 'x') t", "dev_p1", params, model),
    /unavailable/,
)
assert.throws(
    () => compileRegisterQuery$("SELECT t.account_dr$, t.amount_turnover$ FROM AccountingRegister.acc_main.DrCrTurnovers(&b, &e, Month, Account = &acc) t", "dev_p1", params, model),
    /unavailable/,
)
assert.throws(
    () => compileRegisterQuery$("SELECT t.period$, t.account_dr$ FROM acc_main.RecordsWithExtDimensions(&b, &e, Account = &acc) t", "dev_p1", params, model),
    /unavailable/,
)
assert.throws(
    () => compileRegisterQuery$("SELECT t.account$ FROM AccountingRegister.acc_main.Balance(&p) t WHERE t.account$ IN HIERARCHY (&org)", "dev_p1", params, model),
    /Chart of Accounts/,
)
const notInHier = compileRegisterQuery$(
    "SELECT t.account$ FROM AccountingRegister.acc_main.Balance(&p) t WHERE t.account$ NOT IN HIERARCHY (&acc)",
    "dev_p1", params, model,
)
assert.ok(notInHier.query.includes("::uuid NOT IN (SELECT account_ref FROM a_accounting_account_tree"))

const siblingStar = compileRegisterQuery$(
    "SELECT t.account$, t.amount_balance$, (SELECT * FROM acc_chart c WHERE c.ref$ = t.account$ LIMIT 1) FROM AccountingRegister.acc_main.Balance(&p) t",
    "dev_p1", params, model,
)
assert.ok(siblingStar.functions[0].sql.includes("t_d$") || siblingStar.functions[0].sql.includes("u.\"amount_d$\""))
assert.ok(!siblingStar.functions[0].sql.includes("0::numeric(38,2) AS \"amount_balance$\""))

const unqualifiedCol = compileRegisterQuery$(
    "SELECT account$, amount_balance$ FROM AccountingRegister.acc_main.Balance(&p) t",
    "dev_p1", params, model,
)
assert.ok(!unqualifiedCol.functions[0].sql.includes("NULL::sys_ref_acc_chart AS \"account$\""))

const castScoped = compileRegisterQuery$(
    "SELECT r.account$, r.org$, r.amount_balance$::acc_amt_15_2 AS amount_balance$ FROM AccountingRegister.acc_main.Balance() AS r",
    "dev_p1", params, model,
)
assert.ok(castScoped.functions[0].sql.includes("GROUP BY u.\"account$\", u.\"org$\""))
assert.ok(!castScoped.functions[0].sql.includes("GROUP BY u.\"account$\", u.\"org$\", u.\"currency$\""))
assert.ok(!castScoped.functions[0].sql.includes("u.\"dept$\""))

// 10. ACC2-05: Scoped aux eligibility arguments ('at0' without subcontos, 'at_ext' with subcontos, 'ct' for DrCrTurnovers)
assert.ok(bal.functions[0].sql.includes(", 'at_ext')"), "Balance with subcontos must pass 'at_ext'")
assert.ok(balDrCr.functions[0].sql.includes(", 'at0')"), "Balance without subcontos must pass 'at0'")
assert.ok(ruBal.functions[0].sql.includes(", 'at0')"), "Russian Balance without subcontos must pass 'at0'")
assert.ok(trn.functions[0].sql.includes(", 'at0')"), "Turnovers without subcontos must pass 'at0'")
assert.ok(bat.functions[0].sql.includes(", 'at0')"), "BalanceAndTurnovers without subcontos must pass 'at0'")
const trnSub = compileRegisterQuery$(
    "SELECT t.period$, t.account$, t.ext_dimension1$, t.amount_turnover_dt$ FROM acc_main.Turnovers(&b, &e, Month, Account = &acc, &sub) t",
    "dev_p1", params, model,
)
assert.ok(trnSub.functions[0].sql.includes(", 'at_ext')"), "Turnovers with subcontos must pass 'at_ext'")

// Read the journal once per side and time window if every mask uses
// the same predicate. Filtering on the masked value can prevent sharing.
const openModel = model.map(t => t === regType ? {...t, accounting:{...regMeta, unconditionalRead:true}} : t)
const journalPlan = (fields, table, types = openModel) =>
    compileRegisterQuery$("SELECT " + fields + " FROM acc_main." + table + " t", "dev_p1", params, types).functions[0]
const turnoverFields = "t.account$, t.ext_dimension1$, t.amount_turnover$, t.quantity_turnover$"
const drCrFields = "t.account_dr$, t.ext_dimension_dr1$, t.amount_turnover$, t.quantity_turnover_dr$"
const scans = plan => plan.sql.match(/FROM "acc_main" rg/g)?.length ?? 0
const trnTable = "Turnovers(&b,&e,Day,Account = &acc,&sub,Org = &org)"
const dcTable = "DrCrTurnovers(&b,&e,Auto,AccountDr = &acc,&sub)"
const trnShared = journalPlan(turnoverFields, trnTable)
const dcShared = journalPlan(drCrFields, dcTable)
const batShared = journalPlan(turnoverFields, "BalanceAndTurnovers(&b,&e,Day,Движения,Account = &acc,&sub)")
const ownFilters = journalPlan(turnoverFields, trnTable.replace("Org = &org", "ExtDimension1 = &org"))
assert.equal(scans(trnShared), 4)
assert.equal(scans(journalPlan(turnoverFields, trnTable, model)), 8)
assert.equal(scans(ownFilters), 8)
assert.equal(scans(batShared), 6)
assert.equal(scans(dcShared), 1)
assert.equal(scans(journalPlan(drCrFields, dcTable, model)), 2)
assert.equal(scans(journalPlan(drCrFields, dcTable.replace("Auto", "Record"))), 2)
assert.equal(scans(journalPlan("t.ext_dimension_dr1$, t.amount_turnover$", dcTable)), 1)
assert.match(trnShared.sql, /CROSS JOIN \(VALUES \(0\), \(1\)\)/)
assert.match(batShared.sql, /CROSS JOIN \(VALUES \(0\), \(1\), \(2\), \(3\)\)/)
for (const p of [trnShared, batShared, dcShared]) {
    assert.match(p.sql, /sum_flag\$/)
    assert.match(p.sql, /qty_flag\$/)
    assert.equal(p.accessQuery, undefined)
}
assert.doesNotMatch(ownFilters.sql, /CROSS JOIN \(VALUES/)
assert.match(dcShared.sql, /resource_totals AS MATERIALIZED/)

const direct = compileRegisterQuery$("SELECT t.amount_turnover_dt$ FROM acc_main.Turnovers() t", "dev_p1", [], model)
assert.match(direct.functions[0].sql, /CASE WHEN \(SELECT at_from IS NOT NULL FROM tplan\) THEN 0 END/)

// 11. The stored fields already distinguish loaded values from unavailable fields.
const simpleMeta = {
    ...regMeta,
    correspondence: false,
    periodAdjustmentLength: 0,
    maxExtDimensionCount: 0,
    dimensions: [
        {name: "org$", balance: true, col: "org$", accountingFlag: "currency$", typeId: "20a20", typeName: "sys_ref_acc_org"},
    ],
    resources: [
        {name: "amount$", balance: true, col: "amount$", accountingFlag: "quantitative$", precision: 2, typeId: "num15_2", typeName: "numeric"},
    ],
    extSlotsDr: [],
    extSlotsCr: [],
    extSlotsSingle: [],
}
const simpleType = {
    id: "10a31",
    name: "acc_simple",
    kind: "md_accounting_register",
    attributes: [
        {name: "period$", kind: "s", typeId: "ts", typeName: "timestamp"},
        {name: "recorder$", kind: "s", typeId: "rec", typeName: "sys_ref_acc_entry"},
        {name: "rn$", kind: "s", typeId: "int", typeName: "integer"},
        {name: "active$", kind: "s", typeId: "bool", typeName: "boolean"},
        {name: "account$", kind: "s", typeId: "20a28", typeName: "sys_ref_acc_chart"},
        {name: "record_type$", kind: "s", typeId: "int", typeName: "integer"},
        {name: "org$", kind: "d", typeId: "20a20", typeName: "sys_ref_acc_org"},
        {name: "amount$", kind: "r", typeId: "num15_2", typeName: "numeric"},
    ],
    accounting: simpleMeta,
}
const simpleModel = [...model, simpleType]
const simpleBal = compileRegisterQuery$(
    "SELECT t.account$, t.org$, t.amount_balance$ FROM AccountingRegister.acc_simple.Balance(&p, , , Org = &org) t",
    "dev_p1", params, simpleModel,
)
assert.match(simpleBal.functions[0].sql, /rg\."org\$" AS "org\$"/)
assert.doesNotMatch(simpleBal.functions[0].sql, /"flags" ->> 'currency\$'/)
const simpleRec = compileRegisterQuery$(
    "SELECT t.account$, t.org$, t.amount$ FROM AccountingRegister.acc_simple.RecordsWithExtDimensions(&b, &e) t",
    "dev_p1", params, simpleModel,
)
assert.match(simpleRec.functions[0].sql, /rg\."org\$"/)
assert.match(simpleRec.functions[0].sql, /rg\."amount\$"/)
assert.doesNotMatch(simpleRec.functions[0].sql, /"flags" ->>/)

for (const granularity of ["Record","Recorder","Auto","Minute"]) {
    const column = granularity === "Auto" ? "minute_period$" : "period$"
    const detail = compileRegisterQuery$(
        `SELECT t.${column}, t.amount_turnover$ FROM acc_main.Turnovers(&b, &e, ${granularity}) t`,
        "dev_p1", params, model,
    ).functions[0].sql
    assert.equal(detail.includes('AS "rn$"') || detail.includes('"rn$" integer'), granularity === "Record")
    assert.equal(detail.includes('"period_adjustment$" integer'), granularity.startsWith("Rec"))
    if (!granularity.startsWith("Rec")) assert.match(detail, /'minute', 'at0'/)
}
for (const method of ["Records","Movements","MovementsAndPeriodBoundaries","RecordsAndPeriodBoundaries"]) {
    assert.throws(() => compileRegisterQuery$(
        `SELECT t.period$ FROM acc_main.BalanceAndTurnovers(&b, &e, Month, ${method}) t`,
        "dev_p1", params, model,
    ), /parameter 4/)
}

// Logical column order must be independent of storage and hide the physical slots.
const journal = compileRegisterQuery$("SELECT * FROM AccountingRegister.acc_main t", "dev_p1", params, model)
assert.match(journal.query, /SELECT "period\$", "period_adjustment\$", "recorder\$", "rn\$", "active\$", "account_dr\$", "account_cr\$"/)
assert.doesNotMatch(journal.query, /"ext_(?:kind|val)_/)
assert.match(journal.functions[0].accessQuery, /SELECT count\(\*\)/)
assert.doesNotMatch(journal.functions[0].sql, /"ext_(?:kind|val)_/)
assert.equal(compileRegisterQuery$("SELECT ALLOWED * FROM AccountingRegister.acc_main t", "dev_p1", [], model).functions.length,0)
const recKeys = compileRegisterQuery$(
    "SELECT t.ext_dimension_type_dr1$ FROM acc_main.RecordsWithExtDimensions(, , ExtDimensionTypeDr1 = &kind) t",
    "dev_p1", [...params, {name: "kind", typeName: "sys_ref_acc_subconto_types", typeId: "20a26"}], model,
)
assert.match(recKeys.functions[0].sql, /rg\."ext_kind_dr1\$" AS "ext_dimension_type_dr1\$"/)
assert.match(recKeys.functions[0].sql, /ed0\."kind\$" = \(SELECT /)
const edFilter = fields => compileRegisterQuery$(
    "SELECT t.ext_dimension_dr2$ FROM acc_main.RecordsWithExtDimensions(, , " + fields + ") t",
    "dev_p1", [...params, {name: "kind", typeName: "sys_ref_acc_subconto_types", typeId: "20a26"}], model,
).functions[0].sql
const singleBinding = edFilter("ExtDimensionTypeDr2=&kind AND ExtDimensionDr2=&org")
assert.match(singleBinding, /ed0\."kind\$".*ed0\."val\$".*jsonb_populate_record/)
assert.doesNotMatch(singleBinding, /ed1\./)
assert.match(edFilter("ExtDimensionTypeDr2=&kind AND ExtDimensionDr1=&org"), /ed1\."val\$"/)
assert.match(edFilter("ExtDimensionCr2 IS NOT NULL"), /ed0\."correspond\$" = 1.*IS DISTINCT FROM NULL/)
assert.throws(() => edFilter("ExtDimensionDr2=&acc"), /does not match/)
assert.throws(() => compileRegisterQuery$("SELECT * FROM acc_simple.Balance(&adj) t", "dev_p1",
    [...params, {name:"adj", typeName:"sys_accounting_position", typeId:"adj"}], simpleModel), /adjustment is unavailable/)
assert.throws(() => compileRegisterQuery$("SELECT * FROM acc_simple.Turnovers(, , , , , , ) t", "dev_p1", params, simpleModel),
    /turnovers accepts at most 6/)

for (const keyword of ["ALLOWED", "РАЗРЕШЕННЫЕ", "allowed"]) {
    const call = "T.account$, T.amount_balance$ FROM AccountingRegister.acc_main.Balance() AS T"
    const [strict] = compileRegisterQuery$("SELECT " + call, "dev_p1", [], model).functions
    const result = compileRegisterQuery$("SELECT " + keyword + " " + call, "dev_p1", [], model)
    const [allowed] = result.functions
    assert(!result.query.includes(keyword))
    assert.notEqual(allowed.discriminatorName, strict.discriminatorName)
    assert.match(strict.sql, /SELECT a_accounting_require_scope/)
    assert.match(strict.accessQuery, /SELECT jsonb_build_array\(ROW\(u\."account\$"\), count\(\*\)\)/)
    assert.match(strict.accessQuery, /GROUP BY u\."account\$" HAVING/)
    assert(!allowed.accessQuery)
    assert(!allowed.sql.includes("a_accounting_require_scope"))
}

// Unrestricted access removes the scope check, including for plain SELECT.
// The generated function overloads still have distinct type names.
const openRegisters = [...openModel, {...simpleType, accounting: {...simpleMeta, unconditionalRead: true}}]
for (const register of ["acc_main", "acc_simple"]) {
    const tables = ["Balance", "Turnovers", "BalanceAndTurnovers", "RecordsWithExtDimensions"]
    if (register === "acc_main") tables.push("DrCrTurnovers")
    for (const table of tables) {
        const source = "t.org$ FROM AccountingRegister." + register + "." + table + "() t"
        for (const filter of ["", " WHERE t.org$ = &org"]) {
            const statements = ["SELECT ", "SELECT ALLOWED "].map(select => {
                const {query, functions: [fn]} = compileRegisterQuery$(select + source + filter, "dev_p1", params, openRegisters)
                assert.equal(fn.accessQuery, undefined)
                assert.doesNotMatch(fn.sql, /a_accounting_require_scope/)
                assert.equal(/WHERE t\s*\.\s*org\$ = .*->> 'org'/.test(query), Boolean(filter))
                return [query, fn.sql].map(sql => sql.replaceAll(fn.discriminatorName, "shape"))
            })
            assert.deepEqual(statements[0], statements[1], register + "." + table + filter)
        }
    }
}

// Manager arguments occupy separate slots from VT arguments.
const declarations = [...params, {...params.find(p => p.name === "sub"), name:"kind", isList:false}]
const manager = (method, args = [], register = "acc_main") =>
    compileAccountingManager$(register, method, args, "dev_p1", declarations, simpleModel)
const balanceTable = manager("Balance")
assert.deepEqual(balanceTable.columns.map(c => c.title), [
    "Account", "ExtDimension1", "ExtDimension2", "ExtDimension3", "Org", "Currency",
    "AmountBalanceDr", "AmountBalanceCr", "QuantityBalanceDr", "QuantityBalanceCr",
])
assert.deepEqual(balanceTable.columns.filter(c => c.nullable).map(c => c.title), ["Currency"])
assert(balanceTable.functions[0].accessQuery)
assert.doesNotMatch(manager("DrCrTurnovers", ["&e","&b"]).functions[0].sql, /a_accounting_check_interval/)
assert.match(balanceTable.query, /jsonb_populate_record/)
const fixedKinds = Object.freeze(["&kind", "&kind"])
const table = manager("Turnovers", ["&b", "&e", fixedKinds, "&kind", {Account:"&acc", Org:"&org"}, "Org, Account, BalancedExtDimension1", "Quantity, Amount"])
assert.deepEqual(table.columns.map(c => c.title), ["Org", "Account", "BalancedExtDimension1",
    "QuantityTurnoverDr", "QuantityTurnoverCr", "AmountTurnoverDr", "AmountTurnoverCr"])
assert.deepEqual(manager("DrCrTurnovers", [,,[], "&kind", undefined, "", "Amount"]).columns.map(c => c.title), ["AmountTurnover"])
assert.equal(manager("Turnovers", ["&b", "&e", undefined, {Org:"&org"}, "Account", "Amount"], "acc_simple").columns.length, 3)
assert.throws(() => manager("Turnovers", Array(7), "acc_simple"), /too many arguments/)
assert.throws(() => manager("DrCrTurnovers", [], "acc_simple"), /requires correspondence/)
for (const method of ["BalanceAndTurnovers", "RecordsWithExtDimensions"]) {
    assert.throws(() => manager(method), /Unknown accounting manager method/)
}
assert.throws(() => manager("Balance", ["&acc"]), /parameter 1/)
assert.throws(() => manager("Balance", [,["&org"]]), /parameter 2/)
assert.throws(() => manager("Balance", [,"&kind",{Account:"&org"}]), /parameter 3/)
assert.throws(() => manager("Balance", [,[],undefined,"ExtDimension1"]), /outside the supplied list/)
assert.throws(() => manager("Balance", [,,, "Account,account"]), /Duplicate/)
assert.throws(() => manager("Balance", [,,, "Org FROM t"]), /parameter 4/)
assert.throws(() => manager("Balance", [,,, "Account", "AmountBalance"]), /parameter 5/)
assert.throws(() => manager("Balance", [,, {Account:"&acc OR TRUE"}]), /parameter 3/)

console.log("check-accounting-vt-compiler: ALL ASSERTIONS PASSED")
