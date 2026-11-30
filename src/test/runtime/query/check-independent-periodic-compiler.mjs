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
    assert.ok(compileRegisterBaseFunctions$(schema,types).find(f=>f.name===name).sql.includes('"'+storage.name+'"'))
}
console.log("PASS query conditions, calendar modes, boundary types and dimensionless SQL")
