import assert from "node:assert/strict"
import {compileRegisterQuery$, compileTurnoverSource$} from "../../../platform/configurator/register-query-compiler.ts"

const pg = process.argv.includes("--sql")
const field = (name, kind, typeName, typeId = typeName) => ({name, kind, typeName, typeId})
const stockFields = [field("period$","s","sys_timestamp"),field("recorder$","s","doc_ref"),field("rn$","s","sys_integer"),
    field("active$","s","sys_bool"),field("is_debit$","s","sys_bool"),field("warehouse$","d","sys_string100"),field("quantity$","r","sys_integer")]
const types = pg ? JSON.parse(process.env.TYPESER_VT_TEST_TYPES) : [
    {id:"10001",name:"rrw_stock",kind:"md_accumulation_register",attributes:stockFields},
    {id:"10002",name:"rrw_turnover",kind:"md_turnover_register",attributes:stockFields.filter(f=>f.name!=="is_debit$")},
    {id:"60002",name:"rrw_turnover$turnover",kind:"md_turnover_register",attributes:stockFields.filter(f=>["period$","warehouse$","quantity$"].includes(f.name))},
    {id:"10003",name:"rrw_daily",kind:"md_info_register",periodicity:"day",attributes:stockFields},
]
const stock = types.find(t => t.name==="rrw_stock")
const wh = stock.attributes.find(f => f.name==="warehouse$")
const parameter = (name,typeName,typeId=typeName,isList=false) => ({name,typeName,typeId,required:false,isList})
const params = [parameter("b","sys_register_boundary"),parameter("e","sys_register_boundary"),
    parameter("list",wh.typeName,wh.typeId,true),parameter("x",wh.typeName,wh.typeId),parameter("y",wh.typeName,wh.typeId)]
const sql = []
const shapes = new Set()
// Only a report consumes the second query with period boundaries omitted.
if (!pg) {
    const text = "SELECT r.* FROM rrw_stock.BalanceAndTurnovers(&b,&e,Day,RecordsAndPeriodBoundaries) AS r"
    const view = compileRegisterQuery$(text, "fixture", params, types)
    const report = compileRegisterQuery$(text, "fixture", params, types, false, "report")
    assert.equal(view.functions.length, 1)
    assert.equal(view.movementQuery, undefined)
    assert.equal(report.query, view.query)
    assert.deepEqual(report.functions[0], view.functions[0])
    assert.equal(report.functions.length, 2)
    assert.notEqual(report.functions[0].signature, report.functions[1].signature)
    assert.ok(report.movementQuery.includes(report.functions[1].discriminatorName))
}
function compile(name, source, parameters = params, model = types) {
    const compiled = compileRegisterQuery$(source,process.env.TYPESER_VT_SCHEMA || "fixture",parameters,model)
    if (pg) {
        for (const fn of compiled.functions) {
            if (shapes.has(fn.discriminatorName)) continue
            shapes.add(fn.discriminatorName)
            // The production publisher also reuses a discriminator installed by an owning View.
            sql.push(`DO $shape$ BEGIN IF to_regtype('${fn.discriminatorName}') IS NULL THEN CREATE DOMAIN "${fn.discriminatorName}" AS boolean; END IF; END $shape$;`,
                fn.sql+";",`GRANT EXECUTE ON FUNCTION ${fn.signature} TO r1_runtime;`)
        }
        // Wrapper parameter decoding mirrors the scalar/array text bindings of runtime/view.
        sql.push(`CREATE TEMP VIEW vt_${name} WITH (security_invoker=true) AS ${compiled.query.replaceAll("$2::jsonb","current_setting('vt.bindings')::jsonb")}; GRANT SELECT ON vt_${name} TO r1_runtime;`)
    }
    return compiled
}
const en = ["none","second","minute","hour","day","week","ten_days","month","quarter","half_year","year","recorder","auto"]
const ru = ["период","секунда","минута","час","день","неделя","декада","месяц","квартал","полугодие","год","регистратор","авто"]
for (const [i,p] of en.entries()) {
    for (const [reg,tag] of [["rrw_stock","stock"],["rrw_turnover","sales"]]) {
        const query = (op,period) => `SELECT r.* FROM ${reg}.${op}(&b,&e,${period}) AS r`
        const compiled = compile(tag+"_"+p,query("Turnovers",p))
        assert.equal(compiled.functions[0].sql,compileRegisterQuery$(query("Обороты",ru[i]),"fixture",params,types).functions[0].sql)
        if (i>0 && i<11) assert.match(compiled.functions[0].sql,/CASE WHEN .* IS NOT NULL AND .* </)
    }
    for (const [m,method] of [["records","Движения"],["bounds","ДвиженияИГраницыПериода"]]) {
        const result=compile("bt_"+p+"_"+m,`SELECT r.* FROM rrw_stock.ОстаткиИОбороты(&b,&e,${ru[i]},${method}) AS r`)
        assert.match(result.functions[0].sql,/SECURITY INVOKER.*opening AS .*WINDOW w AS/s)
        if (m === "records" && p !== "none") assert.doesNotMatch(result.functions[0].sql, /\bpoints AS \(/, `redundant points CTE in bt_${p}_${m}`)
        else assert.match(result.functions[0].sql, /\bpoints AS \(/, `expected points CTE in bt_${p}_${m}`)
    }
}
for (const [name,cols] of [["month","r.MonthPeriod, r.warehouse$, r.quantity_turnover$"],["doc","r.Регистратор, r.warehouse$, r.quantity_turnover$"],
    ["none","r.warehouse$, r.quantity_turnover$"],["line","r.НомерСтроки, r.Recorder, r.warehouse$, r.quantity_turnover$"]])
    compile("auto_"+name,`SELECT ${cols} FROM rrw_stock.Turnovers(&b,&e,Auto) AS r`)
const aliasQuery = (period, order, alias="MonthPeriod") =>
    `SELECT r.warehouse$ AS ${alias}, r.quantity_turnover$ FROM rrw_stock.Turnovers(,,${period}) AS r ORDER BY ${order}`
const byAlias=compile("order_alias",aliasQuery("Auto","MonthPeriod"))
const byOrdinal=compile("order_ordinal",aliasQuery("Auto","1"))
assert.equal(byAlias.functions[0].sql,byOrdinal.functions[0].sql)
assert.match(byAlias.query,/ORDER BY MonthPeriod$/)
{
    assert.equal(compile("order_parenthesized",aliasQuery("Auto","(MonthPeriod)")).functions[0].sql,byOrdinal.functions[0].sql)
    const wrappedAlias = compile("order_wrapped",aliasQuery("Auto","((MonthPeriod)) DESC NULLS LAST"))
    assert.equal(wrappedAlias.functions[0].sql,byOrdinal.functions[0].sql)
    assert.match(wrappedAlias.query,/ORDER BY \( \( MonthPeriod \) \) DESC NULLS LAST$/)
    assert.notEqual(compileRegisterQuery$(aliasQuery("Auto","(r.MonthPeriod)"),"fixture",params,types).functions[0].sql,byOrdinal.functions[0].sql)
    assert.notEqual(compileRegisterQuery$(aliasQuery("Auto","(MonthPeriod) + interval '1 day'"),"fixture",params,types).functions[0].sql,byOrdinal.functions[0].sql)
    const first = "SELECT r.warehouse$ AS MonthPeriod, r.quantity_turnover$ FROM rrw_stock.Turnovers(,,Auto) r"
    const second = "SELECT s.warehouse$ AS label, s.quantity_turnover$ FROM rrw_stock.Turnovers(,,Auto) s"
    const arms = first+" UNION ALL "+second
    const combined = compile("union_alias",arms+" ORDER BY MonthPeriod")
    const position = compile("union_ordinal",arms+" ORDER BY 1")
    assert.deepEqual(combined.functions,position.functions)
    assert.match(combined.query,/ORDER BY MonthPeriod$/)
    const nested = compile("nested_union",`SELECT * FROM ((${first}) UNION ALL (${second}) ORDER BY ((MonthPeriod))) AS combined`)
    assert.deepEqual(nested.functions,position.functions)
    assert.match(nested.query,/ORDER BY \( \( MonthPeriod \) \)/)
    for (const operator of ["INTERSECT", "EXCEPT ALL"]) {
        const byName = compileRegisterQuery$(`${first} ${operator} ${second} ORDER BY MonthPeriod`,process.env.TYPESER_VT_SCHEMA || "fixture",params,types)
        assert.deepEqual(byName.functions,position.functions)
        assert.match(byName.query,/ORDER BY MonthPeriod$/)
    }
}
for (const [name,projection] of [["star","*"],["all_star","ALL *"],["all_qualified","ALL r.*"]]) {
    const result = compile(name,`SELECT ${projection} FROM rrw_stock.Turnovers(,,Auto) r`)
    assert.match(result.functions[0].sql,/"rn\$"/)
}
assert.equal(compileRegisterQuery$("SELECT count(*) FROM rrw_stock.Turnovers(,,Auto) r","fixture",params,types).functions[0].sql,byOrdinal.functions[0].sql)
assert.match(compile("order_recorder",aliasQuery("None","Recorder","Recorder")).query,/ORDER BY Recorder$/)
assert.notEqual(compile("order_month",aliasQuery("Auto","r.MonthPeriod")).functions[0].sql,byAlias.functions[0].sql)
const joined=compileRegisterQuery$("SELECT d.MonthPeriod, r.warehouse$ FROM rrw_stock.Turnovers(,,Auto) AS r JOIN (SELECT 1 AS MonthPeriod) AS d ON true","fixture",[],types)
assert.equal(joined.functions[0].sql,byAlias.functions[0].sql)
assert.match(joined.query,/d \. MonthPeriod/)
const grouped=compileRegisterQuery$("SELECT r.warehouse$ AS month_period$, sum(r.quantity_turnover$) FROM rrw_stock.Turnovers(,,Auto) AS r GROUP BY r.warehouse$, month_period$","fixture",[],types)
assert.notEqual(grouped.functions[0].sql,byAlias.functions[0].sql)
// On 2026-01-01 the ISO week starts in 2025. On 2026-03-31 and 2026-04-02
// it has the same Monday but two different months and quarters.
const weekLevels = [
    ["week", ["WeekPeriod"]],
    ["week_year", ["WeekPeriod", "YearPeriod"]],
    ["week_half_year", ["HalfYearPeriod", "WeekPeriod"]],
    ["week_ten_days", ["WeekPeriod", "TenDaysPeriod", "MonthPeriod"]],
    ["week_month", ["YearPeriod", "HalfYearPeriod", "QuarterPeriod", "MonthPeriod", "WeekPeriod"]],
    ["week_quarter_recorder", ["Recorder", "WeekPeriod", "QuarterPeriod"]],
]
for (const [name, levels] of weekLevels) {
    const columns = levels.map(level => "r." + level).join(", ")
    for (const [tag, source, measures] of [
        ["stock", "rrw_stock.Turnovers(&b,&e,Auto)", ["quantity_turnover$"]],
        ["sales", "rrw_turnover.Turnovers(&b,&e,Auto)", ["quantity$"]],
        ["bt", "rrw_stock.BalanceAndTurnovers(&b,&e,Auto,Records)", ["quantity_opening_balance$", "quantity_closing_balance$"]],
        ["bounds", "rrw_stock.BalanceAndTurnovers(&b,&e,Auto,RecordsAndPeriodBoundaries)", ["quantity_opening_balance$", "quantity_closing_balance$"]],
    ]) {
        const query = `SELECT ${columns}, r.warehouse$, ${measures.map(field => "r." + field).join(", ")} FROM ${source} AS r`
        const fn = compile(tag + "_auto_" + name, query).functions[0]
        if (name === "week") assert.doesNotMatch(fn.sql, /calendar_bucket/)
        else {
            assert.match(fn.sql, /GROUP BY d0, bucket, calendar_bucket/, name)
            if (tag === "bt" || tag === "bounds")
                assert.match(fn.sql, /ORDER BY p\.bucket NULLS FIRST, p\.calendar_bucket NULLS FIRST/, name)
        }
    }
}
for (const [name,filter] of [["in","warehouse IN (&list)"],["not","warehouse NOT IN (&list)"],["prefix_not","NOT warehouse IN (&list)"],
    ["or_branch","warehouse IN (&list) OR warehouse = &x"],
    ["literal","warehouse IN ('VT210-A','VT210-B')"],["scalar","warehouse IN (&x,&y)"],
    ["sub","warehouse IN (SELECT DISTINCT d.warehouse$ FROM rrw_daily AS d WHERE d.warehouse$ IN (&list))"]]) {
    const compiled = compile("filter_"+name,`SELECT r.* FROM rrw_stock.BalanceAndTurnovers(&b,&e,,,${filter}) AS r`)
    if (["in","not","prefix_not","or_branch"].includes(name)) {
        assert.match(compiled.functions[0].sql, /cardinality\(a2\) > 0 AND source\."warehouse\$" = ANY\(a2\)/, name)
        assert.doesNotMatch(compiled.functions[0].sql, /= ANY\(\(SELECT a2\)/, name)
    }
}
compile("bt_auto_line_records", "SELECT r.SecondPeriod, r.Recorder, r.LineNumber, r.warehouse$, r.quantity_opening_balance$, r.quantity_receipt$, r.quantity_expense$, r.quantity_closing_balance$ FROM rrw_stock.BalanceAndTurnovers(&b,&e,Auto,Records) AS r")
compile("bt_auto_line_bounds", "SELECT r.SecondPeriod, r.Recorder, r.LineNumber, r.warehouse$, r.quantity_opening_balance$, r.quantity_receipt$, r.quantity_expense$, r.quantity_closing_balance$ FROM rrw_stock.BalanceAndTurnovers(&b,&e,Auto,RecordsAndPeriodBoundaries) AS r")
compile("w1r05_sub_plain", "SELECT d.MonthPeriod FROM (SELECT r.MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d")
compile("w1r05_sub_alias", "SELECT d.MonthPeriod FROM (SELECT r.MonthPeriod AS MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d")
compile("w1r05_other_col", "SELECT o.MonthPeriod, r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r JOIN (SELECT 'other' AS MonthPeriod) AS o ON true")
compile("w1r06_corr_unqual", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 WHERE MonthPeriod IS NOT NULL)")
compile("w1r06_corr_qual", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 WHERE r.MonthPeriod IS NOT NULL)")
compile("w1r06_corr_shadow", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM (SELECT NULL AS MonthPeriod) AS s WHERE MonthPeriod IS NOT NULL)")
compile("w1r07_partial_alias", "SELECT d.MonthPeriod FROM (SELECT r.warehouse$, r.MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d(wh)")
compile("w1r07_full_alias", "SELECT d.MonthPeriod FROM (SELECT r.warehouse$, r.MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d(wh, MonthPeriod)")
compile("w1r07_partial_shadow", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM (SELECT 1 AS id, NULL AS MonthPeriod) AS s(k) WHERE MonthPeriod IS NOT NULL)")
compile("w1r08_scalar_plain", "SELECT d.MonthPeriod FROM (SELECT (SELECT r.MonthPeriod) FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d")
compile("w1r08_scalar_alias", "SELECT d.MonthPeriod FROM (SELECT (SELECT r.MonthPeriod) AS MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d")
compile("w1r08_scalar_shadow", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM (SELECT (SELECT NULL AS MonthPeriod)) AS s WHERE MonthPeriod IS NOT NULL)")
compile("w1r09_fixed_month_unqual", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM rrw_stock.Turnovers(,,Month) AS m WHERE MonthPeriod IS NOT NULL)")
compile("w1r09_fixed_month_qual", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM rrw_stock.Turnovers(,,Month) AS m WHERE r.MonthPeriod IS NOT NULL)")
compile("w1r09_inner_auto_prio", "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM rrw_stock.Turnovers(,,Auto) AS m WHERE MonthPeriod = timestamp '2026-04-01')")
if (pg) {
    // Install two published plans and a row-keyed list in the test transaction.
    const schema=process.env.TYPESER_VT_SCHEMA
    const dynamic=compileTurnoverSource$(schema,stock,"turnovers",types,true)
    const plans={auto:dynamic.plans.auto,auto_month:dynamic.plans.auto_month}
    for (const fn of dynamic.functions) {
        if (shapes.has(fn.discriminatorName) || !Object.values(plans).some(plan=>plan.includes('"'+fn.discriminatorName+'"'))) continue
        shapes.add(fn.discriminatorName)
        sql.push(`DO $shape$ BEGIN IF to_regtype('${fn.discriminatorName}') IS NULL THEN CREATE DOMAIN "${fn.discriminatorName}" AS boolean; END IF; END $shape$;`,
            fn.sql+";",`GRANT EXECUTE ON FUNCTION ${fn.signature} TO r1_runtime;`)
    }
    const view="00000000-0000-0000-0000-00017bb1ffec"
    sql.push(`CREATE VIEW vt_hidden_grain_source WITH (security_invoker=true) AS
        SELECT period$ AS month_period$, warehouse$, quantity$ AS quantity_turnover$, period$ FROM rrw_stock WHERE false;
        COMMENT ON VIEW vt_hidden_grain_source IS 'R1 custom Dynamic View ${view}';
        GRANT SELECT ON vt_hidden_grain_source TO r1_runtime;
        DO $fixture$ DECLARE defaults text; columns text; BEGIN
            SELECT string_agg(a_conf_json_value_sql('field',field_type_id,field_typ,
                CASE field_name WHEN 'ref$' THEN to_jsonb('${view}'::uuid) WHEN 'custom_query$' THEN 'true'::jsonb ELSE 'null'::jsonb END),',' ORDER BY attnum),
                string_agg(quote_ident(field_name),',' ORDER BY attnum) INTO defaults,columns FROM a_type_field_map
                WHERE owner_id='1ffec' AND field_name<>'predefined_name$';
            EXECUTE format('INSERT INTO md_dynamic_view(%s) SELECT %s',columns,defaults);
        END $fixture$;
        UPDATE md_dynamic_view SET fields$=(SELECT (jsonb_populate_record(NULL::md_dynamic_view,jsonb_build_object('fields$',jsonb_agg(
            jsonb_build_object('field$',jsonb_build_object('field$',v.field,'source_type$','${stock.id}','source_field$',v.source)) ORDER BY v.pos)))).fields$
            FROM (VALUES (1,'warehouse$','warehouse$'),(2,'quantity_turnover$','quantity$'),(3,'month_period$','period$')) v(pos,field,source))
            WHERE ref$='${view}';
        INSERT INTO a_dynamic_view_map(view_ref,key_type,key_fields,sites,source_kind,source_relation_oid,required_recorder,
            register_source_type_id,register_result_type_id,register_operation,parameter_schema,source_sql)
        SELECT '${view}','row_key',ARRAY['warehouse$'],ARRAY[a_runtime_site_ref(1::smallint)],'register_virtual','vt_hidden_grain_source'::regclass,false,
            '${stock.id}','${stock.id}','turnovers',jsonb_build_array(jsonb_build_object('name','periodicity','type_id',id,'required',true)),
            $plans$${JSON.stringify(plans)}$plans$ FROM a_type_map WHERE type_name='q_register_turnover_periodicity' AND t_typ='t';`)
    // Reference each calendar directly to the movement date and supply the independently
    // calculated balance for each part of the week.
    sql.push(`CREATE TEMP VIEW vt_expected_week_balances AS
        SELECT date_trunc('week',d) AS week, date_trunc('month',d) AS month, date_trunc('quarter',d) AS quarter,
               date_trunc('year',d) + CASE WHEN extract(month FROM d)>6 THEN interval '6 months' ELSE interval '0' END AS half_year,
               date_trunc('year',d) AS year, opening, closing
        FROM (VALUES (timestamp '2025-12-31',0,2), (timestamp '2026-01-01',2,6),
                     (timestamp '2026-03-31',6,11), (timestamp '2026-04-02',11,8)) AS samples(d,opening,closing);
        GRANT SELECT ON vt_expected_week_balances TO r1_runtime;`)
    process.stdout.write(sql.join("\n"))
} else {
    for (const query of ["rrw_turnover.BalanceAndTurnovers()","rrw_stock.Turnovers(,,weekday)","rrw_stock.Turnovers(,,,quantity > 1)",
        "rrw_stock.Turnovers(,,,warehouse IN (SELECT bad FROM unknown))","rrw_stock.Turnovers(,,,warehouse IN (SELECT quantity FROM rrw_stock))",
        "rrw_stock.Turnovers(,,,warehouse IN (SELECT warehouse FROM rrw_daily ORDER BY warehouse))","rrw_stock.Turnovers(,,,warehouse IN (&list,&x))",
        "rrw_stock.Turnovers(,,,warehouse = &list)", "rrw_stock.Turnovers(,,,warehouse IN (:))"])
        assert.throws(()=>compileRegisterQuery$("SELECT * FROM "+query,"fixture",params,types),query)
    assert.throws(()=>compile("wrong","SELECT * FROM rrw_stock.Turnovers(,,,warehouse IN (&list))",[parameter("list","sys_integer","n",true)]),/does not match/)
    const existing = ["warehouse$", "quantity_turnover$", "period$"]
    const view = compileTurnoverSource$("fixture",stock,"turnovers",types,false,existing)
    assert.match(view.query, /^SELECT r\."warehouse\$" AS "warehouse\$", r\."quantity_turnover\$" AS "quantity_turnover\$", r\."period\$" AS "period\$"/)
    const dynamic = compileTurnoverSource$("fixture", stock, "turnovers", types, true)
    for (const grain of ["week", "week_ten_days", "week_month", "week_quarter", "week_half_year", "week_year"]) {
        for (const suffix of ["", "_recorder"]) assert.ok(dynamic.plans["auto_" + grain + suffix], grain + suffix)
    }
    const geo = {...wh,typeId:"geo",typeName:"sys_geometry",typeSchema:"app"}
    const geoCall = compile("geo","SELECT * FROM rrw_stock.Turnovers(,,,warehouse IN (&geo))",
        [{...parameter("geo","sys_geometry","geo",true),typeSchema:"app"}],[{...stock,attributes:stock.attributes.map(f=>f===wh?geo:f)}])
    assert.match(geoCall.functions[0].signature, /"app"\."sys_geometry"\[\]/)
    assert.match(geoCall.functions[0].sql, /"warehouse\$" "app"\."sys_geometry"/)
    const union = {...wh,typeId:"u",typeName:"doc_union",memberTypeIds:["doc"],baseType:"uuid"}
    const model = [{...stock,attributes:stock.attributes.map(f=>f===wh?union:f)}]
    const unionList = compile("union_list","SELECT * FROM rrw_stock.Turnovers(,,,warehouse IN (&p))",
        [parameter("p","doc_ref","doc",true)],model)
    assert.match(unionList.functions[0].signature, /"doc_ref"\[\]/)
    assert.match(unionList.functions[0].sql, /cardinality\(a0\) > 0 AND source\."warehouse\$" = ANY\(\(SELECT a0\)::uuid\[\]\)/)
    assert.doesNotMatch(unionList.functions[0].sql, /= ANY\(.*::"doc_union"\[\]\)/)
    const unionScalar = compile("union_scalar","SELECT * FROM rrw_stock.Turnovers(,,,warehouse = &p)",
        [parameter("p","doc_ref","doc",false)],model)
    assert.match(unionScalar.functions[0].signature, /"doc_ref"(?!\[)/)
    assert.match(unionScalar.functions[0].sql, /source\."warehouse\$" = \(SELECT a0\)::"doc_union"/)
    const unionSameList = compile("union_same_list","SELECT * FROM rrw_stock.Turnovers(,,,warehouse IN (&p))",
        [parameter("p","doc_union","u",true)],model)
    assert.match(unionSameList.functions[0].sql, /cardinality\(a0\) > 0 AND source\."warehouse\$" = ANY\(\(SELECT a0\)::uuid\[\]\)/)
    assert.throws(()=>compile("union_bad_member","SELECT * FROM rrw_stock.Turnovers(,,,warehouse IN (&p))",
        [parameter("p","other_ref","other",true)],model),/does not match/)
    // W1R-05: subquery propagating rewritten calendar column vs explicit AS alias vs ordinary column.
    const subProp = compileRegisterQuery$(
        "SELECT d.MonthPeriod FROM (SELECT r.MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d",
        "fixture",[],types)
    assert.match(subProp.query, /^SELECT d \. month_period\$ FROM \( SELECT r \. month_period\$ FROM /)
    assert.match(subProp.functions[0].sql, /"month_period\$"/)
    const subAliased = compileRegisterQuery$(
        "SELECT d.MonthPeriod FROM (SELECT r.MonthPeriod AS MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d",
        "fixture",[],types)
    assert.match(subAliased.query, /^SELECT d \. MonthPeriod FROM \( SELECT r \. month_period\$ AS MonthPeriod FROM /)
    assert.match(subAliased.functions[0].sql, /"month_period\$"/)
    const subOrdinary = compileRegisterQuery$(
        "SELECT o.MonthPeriod, r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r JOIN (SELECT 'ordinary' AS MonthPeriod) AS o ON true",
        "fixture",[],types)
    assert.match(subOrdinary.query, /^SELECT o \. MonthPeriod , r \. warehouse\$ FROM /)
    assert.doesNotMatch(subOrdinary.functions[0].sql, /"month_period\$"/)
    // W1R-06: correlated unqualified period reference vs qualified vs locally shadowed NULL AS MonthPeriod.
    const corrUnqual = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 WHERE MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(corrUnqual.query, /WHERE EXISTS \( SELECT 1 WHERE month_period\$ IS NOT NULL \)$/)
    assert.match(corrUnqual.functions[0].sql, /"month_period\$"/)
    const corrQual = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 WHERE r.MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(corrQual.query, /WHERE EXISTS \( SELECT 1 WHERE r \. month_period\$ IS NOT NULL \)$/)
    assert.match(corrQual.functions[0].sql, /"month_period\$"/)
    const corrShadow = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM (SELECT NULL AS MonthPeriod) AS s WHERE MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(corrShadow.query, /FROM \( SELECT NULL AS MonthPeriod \) AS s WHERE MonthPeriod IS NOT NULL \)$/)
    assert.doesNotMatch(corrShadow.functions[0].sql, /"month_period\$"/)
    // W1R-07: partial column alias list AS d(wh) renames only position 0 and preserves remaining columns.
    const partialProp = compileRegisterQuery$(
        "SELECT d.MonthPeriod FROM (SELECT r.warehouse$, r.MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d(wh)",
        "fixture",[],types)
    assert.match(partialProp.query, /^SELECT d \. month_period\$ FROM \( SELECT r \. warehouse\$ , r \. month_period\$ FROM /)
    assert.match(partialProp.functions[0].sql, /"month_period\$"/)
    const partialFull = compileRegisterQuery$(
        "SELECT d.MonthPeriod FROM (SELECT r.warehouse$, r.MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d(wh, MonthPeriod)",
        "fixture",[],types)
    assert.match(partialFull.query, /^SELECT d \. MonthPeriod FROM \( SELECT r \. warehouse\$ , r \. month_period\$ FROM /)
    assert.match(partialFull.functions[0].sql, /"month_period\$"/)
    const partialShadow = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM (SELECT 1 AS id, NULL AS MonthPeriod) AS s(k) WHERE MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(partialShadow.query, /AS s \( k \) WHERE MonthPeriod IS NOT NULL \)$/)
    assert.doesNotMatch(partialShadow.functions[0].sql, /"month_period\$"/)
    // W1R-08: scalar subquery (SELECT ...) propagates its single column's name unless explicitly aliased.
    const scalarProp = compileRegisterQuery$(
        "SELECT d.MonthPeriod FROM (SELECT (SELECT r.MonthPeriod) FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d",
        "fixture",[],types)
    assert.match(scalarProp.query, /^SELECT d \. month_period\$ FROM \( SELECT \( SELECT r \. month_period\$ \) FROM /)
    assert.match(scalarProp.functions[0].sql, /"month_period\$"/)
    const scalarAliased = compileRegisterQuery$(
        "SELECT d.MonthPeriod FROM (SELECT (SELECT r.MonthPeriod) AS MonthPeriod FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r) AS d",
        "fixture",[],types)
    assert.match(scalarAliased.query, /^SELECT d \. MonthPeriod FROM \( SELECT \( SELECT r \. month_period\$ \) AS MonthPeriod FROM /)
    assert.match(scalarAliased.functions[0].sql, /"month_period\$"/)
    const scalarShadow = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM (SELECT (SELECT NULL AS MonthPeriod)) AS s WHERE MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(scalarShadow.query, /WHERE MonthPeriod IS NOT NULL \)$/)
    assert.doesNotMatch(scalarShadow.functions[0].sql, /"month_period\$"/)
    // W1R-09: fixed-periodicity virtual source does not claim outer Auto period columns; inner Auto takes priority.
    const fixedMonthOuter = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM rrw_stock.Turnovers(,,Month) AS m WHERE MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(fixedMonthOuter.query, /WHERE month_period\$ IS NOT NULL \)$/)
    assert.match(fixedMonthOuter.functions[0].sql, /"month_period\$"/)
    assert.doesNotMatch(fixedMonthOuter.functions[1].sql, /"month_period\$"/)
    const innerAutoPrio = compileRegisterQuery$(
        "SELECT r.warehouse$ FROM rrw_stock.BalanceAndTurnovers(,,Auto,Records) AS r WHERE EXISTS (SELECT 1 FROM rrw_stock.Turnovers(,,Auto) AS m WHERE MonthPeriod IS NOT NULL)",
        "fixture",[],types)
    assert.match(innerAutoPrio.query, /WHERE month_period\$ IS NOT NULL \)$/)
    assert.doesNotMatch(innerAutoPrio.functions[0].sql, /"month_period\$"/)
    assert.match(innerAutoPrio.functions[1].sql, /"month_period\$"/)
    const multiFields = [
        ...stockFields,
        field("lot$","d","sys_string100"),
        field("amount$","r","sys_integer"),
    ]
    const multiModel = [{id:"10009",name:"multi_stock",kind:"md_accumulation_register",attributes:multiFields}]
    const multiRes = compileRegisterQuery$(
        "SELECT r.period$, r.warehouse$, r.lot$, r.quantity_opening_balance$, r.quantity_closing_balance$, r.amount_opening_balance$, r.amount_closing_balance$ FROM multi_stock.BalanceAndTurnovers(&b,&e,Month,RecordsAndPeriodBoundaries) AS r",
        "fixture", params, multiModel,
    )
    assert.match(multiRes.functions[0].sql, /PARTITION BY p\.d0, p\.d1 ORDER BY p\.bucket NULLS FIRST, p\.is_open DESC/)
    assert.match(multiRes.functions[0].sql, /sum\(b0\) <> 0 OR sum\(b1\) <> 0/)
    const visibleStock = '(source."quantity$" <> 0 OR source."amount$" <> 0)'
    assert.ok(multiRes.functions[0].sql.includes(visibleStock), "A mixed opening balance is visible")
    const multiBalance = compileRegisterQuery$(
        "SELECT r.* FROM multi_stock.Balance(&b) AS r", "fixture", params,
        [...multiModel, {id:"50009", name:"multi_stock$balance", kind:"md_accumulation_register",
            attributes: multiFields.filter(f => f.name === "period$" || f.kind === "d" || f.kind === "r")}],
    )
    assert.equal(multiBalance.functions[0].sql.split(visibleStock).length - 1, 2,
        "Both the direct and adjusted balance paths skip only all-zero totals")
    assert.match(multiRes.functions[0].sql, /"amount_opening_balance\$" "sys_integer".*"amount_closing_balance\$" "sys_integer"/)
    const autoLine = compileRegisterQuery$(
        "SELECT r.Recorder, r.LineNumber, r.warehouse$, r.quantity_opening_balance$, r.quantity_closing_balance$ FROM rrw_stock.BalanceAndTurnovers(&b,&e,Auto,Records) AS r",
        "fixture", params, types,
    )
    assert.doesNotMatch(autoLine.functions[0].sql, /\bpoints AS \(/)
    assert.match(autoLine.functions[0].sql, /ORDER BY p\.bucket NULLS FIRST, p\.rec NULLS FIRST, p\.line_no NULLS FIRST, p\.is_open DESC/)
    // W2R-18: listFilterOpenExpr$ preserves OR across positive IN lists while refusing to short-circuit
    // when any OR branch is unconstrained or negated.
    const balModel = [
        ...types,
        {id:"50001",name:"rrw_stock$balance",kind:"md_accumulation_register",attributes:stockFields.filter(f=>["period$","warehouse$","quantity$"].includes(f.name))},
    ]
    const listParams = [
        parameter("at", "sys_timestamp"),
        parameter("a", wh.typeName, wh.typeId, true),
        parameter("b", wh.typeName, wh.typeId, true),
        parameter("x", wh.typeName, wh.typeId),
    ]
    const orTwoLists = compileRegisterQuery$(
        "SELECT r.* FROM rrw_stock.Balance(&at, warehouse IN (&a) OR warehouse IN (&b)) AS r",
        "fixture", listParams, balModel,
    )
    assert.match(orTwoLists.functions[0].sql, /AS inc WHERE \(coalesce\(cardinality\(a1\), 0\) > 0 OR coalesce\(cardinality\(a2\), 0\) > 0\)\), balance_source/)
    const ruOrTwoLists = compileRegisterQuery$(
        "ВЫБРАТЬ r.* ИЗ rrw_stock.Остатки(&at, warehouse В (&a) ИЛИ warehouse В (&b)) КАК r",
        "fixture", listParams, balModel,
    )
    assert.equal(ruOrTwoLists.functions[0].sql, orTwoLists.functions[0].sql)
    const orScalar = compileRegisterQuery$(
        "SELECT r.* FROM rrw_stock.Balance(&at, warehouse IN (&a) OR warehouse = &x) AS r",
        "fixture", listParams, balModel,
    )
    assert.doesNotMatch(orScalar.functions[0].sql, /AS inc WHERE/)
    const orNotIn = compileRegisterQuery$(
        "SELECT r.* FROM rrw_stock.Balance(&at, warehouse IN (&a) OR warehouse NOT IN (&b)) AS r",
        "fixture", listParams, balModel,
    )
    assert.doesNotMatch(orNotIn.functions[0].sql, /AS inc WHERE/)
    const nestedAndOr = compileRegisterQuery$(
        "SELECT r.* FROM rrw_stock.Balance(&at, (warehouse IN (&a) AND warehouse = &x) OR warehouse IN (&b)) AS r",
        "fixture", listParams, balModel,
    )
    assert.match(nestedAndOr.functions[0].sql, /AS inc WHERE \(coalesce\(cardinality\(a1\), 0\) > 0 OR coalesce\(cardinality\(a3\), 0\) > 0\)\), balance_source/)
    console.log("PASS 13 RU/EN periods, two turnover families, opening and closing balances, Auto projections, typed filters, union members and invalid queries")
}
