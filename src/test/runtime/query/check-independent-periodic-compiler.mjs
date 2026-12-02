import assert from "node:assert/strict"
import {compileRegisterBaseFunctions$, compileRegisterQuery$} from "../../../platform/configurator/register-query-compiler.ts"

const schema = "fixture"
const type = {name:"rate", id:"135e8", kind:"md_independent_info_register", periodicity:"day", attributes:[
    {name:"period$",kind:"s",typeName:"sys_timestamp",typeId:"t"},
    {name:"item$",kind:"d",typeName:"sys_string100",typeId:"s"},
    {name:"price$",kind:"i",typeName:"sys_integer",typeId:"i"},
    {name:"note$",kind:"a",typeName:"sys_string100",typeId:"s"},
]}
const at = {name:"at", typeId:"t", typeName:"sys_timestamp",required:true}
const query = (operation, condition, param=at, source=type) => compileRegisterQuery$(
    `SELECT r.price$ FROM InformationRegister.rate.${operation}(&at, ${condition}) AS r`,
    schema,[param],[source])
for (const op of ["SliceFirst","SliceLast"]) {
    const {functions,boundarySources,warnings} = query(op, "period <= &at AND price > 0 AND note = 'retail' AND item <> ''")
    assert.deepEqual(boundarySources.get("at"), [type.id])
    assert.match(warnings.join(" "), /period\$, price\$, note\$.*before choosing the record/)
    assert.deepEqual(query(op,"ITEM <> ''").warnings, [])
    assert.deepEqual(query(op,"PrIcE > 0").warnings,query(op,"price$ > 0").warnings)
    assert.match(functions[0].sql,/DISTINCT ON/)
    assert.doesNotMatch(functions[0].sql,/"(?:active|recorder|rn)\$"/)
    assert.throws(() => query(op,"",{...at,typeName:"sys_register_document_position"}), /only time boundaries/)
    assert.throws(() => query(op,"active = TRUE"), /unavailable/)
    assert.throws(() => query(op,"recorder IS NULL"), /unavailable/)
    assert.throws(() => query(op,"",at,{...type,periodicity:undefined}), /does not support/)
    assert.match(query(op,"",at,{...type,attributes:type.attributes.filter(f => f.kind !== "d")}).functions[0].sql,/LIMIT 1/)
}
for (const period of ["second","day","month","quarter","year"]) {
    assert.deepEqual(compileRegisterBaseFunctions$(schema,[{...type,periodicity:period}]).map(f => f.name).sort(),
        ["slice_first","slice_last"])
}
assert.equal(compileRegisterBaseFunctions$(schema,[{...type,periodicity:undefined}]).length,0)
for (const [method, name, prefix] of [["SliceFirst","slice_first","3"],["SliceLast","slice_last","4"]]) {
    const storage = {...type,name:"rate$"+name,id:prefix+type.id.slice(1)}
    const types = [type,storage]
    const parameterized = compileRegisterQuery$("SELECT r.price$ FROM InformationRegister.rate."+method+"(&at, item <> '') AS r",schema,[at],types)
    assert.match(parameterized.functions[0].sql,/IS NOT DISTINCT FROM NULL/)
    assert.ok(parameterized.functions[0].sql.includes('"'+storage.name+'"'))
    assert.doesNotMatch(parameterized.functions[0].sql,/jsonb_populate_record|to_jsonb/)
    assert.match(parameterized.functions[0].sql,/SELECT \/\*slice_columns\*\/ .* \/\*end_slice_columns\*\/ FROM "rate\$slice_(?:first|last)" AS source/)
    assert.match(parameterized.functions[0].sql,/UNION ALL SELECT movement\.\* FROM \(/)
    const baseFn = compileRegisterBaseFunctions$(schema,types).find(f=>f.name===name)
    assert.ok(baseFn.sql.includes('"'+storage.name+'"'))
    assert.doesNotMatch(baseFn.sql,/jsonb_populate_record|to_jsonb/)
    assert.doesNotMatch(baseFn.sql,/"active\$"/)
}
const recorderType = {name:"limit_reg", id:"135ea", kind:"md_info_register", periodicity:"day", attributes:[
    {name:"period$",kind:"s",typeName:"sys_timestamp",typeId:"t"},
    {name:"recorder$",kind:"s",typeName:"doc_ref",typeId:"f"},
    {name:"rn$",kind:"s",typeName:"sys_integer",typeId:"i"},
    {name:"active$",kind:"s",typeName:"sys_bool",typeId:"b"},
    {name:"item$",kind:"d",typeName:"sys_string100",typeId:"s"},
    {name:"limit$",kind:"i",typeName:"sys_integer",typeId:"i"},
]}
const recorderStorage = {...recorderType, name:"limit_reg$slice_last", id:"435ea", attributes:recorderType.attributes.filter(f => f.name !== "active$")}
const recorderBase = compileRegisterBaseFunctions$(schema, [recorderType, recorderStorage]).find(f => f.name === "slice_last")
assert.doesNotMatch(recorderBase.sql, /jsonb_populate_record|to_jsonb/)
assert.match(recorderBase.sql, /TRUE::"sys_bool" AS "active\$"/)
assert.match(recorderBase.sql, /SELECT \/\*slice_columns\*\/ .* \/\*end_slice_columns\*\/ FROM "limit_reg\$slice_last" AS source/)
console.log("PASS query conditions, calendar modes, boundary types, flat slice SQL and dimensionless SQL")
