import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {parse} from "@babel/parser";

function main$() {
    const source$ = readFileSync("src/platform/configurator/root-layout.tsx", "utf8");
    const ast$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body;
    const rule$ = ast$.find(node$ => node$.type === "VariableDeclaration" && node$.declarations[0]?.id.name === "standardAttributeRules");
    const names$ = ["metadataTypeChoiceList", "standardAttributeValueType", "addStandardAttributes", "reservedStandardAttributeName", "standardAttributeRule"];
    const bodies$ = ast$.filter(node$ => node$.type === "FunctionDeclaration" && names$.includes(node$.id.name));
    class md_root {}
    class md_number extends md_root {}
    class md_string extends md_root {}
    class md_boolean extends md_root {}
    class md_scalar_ref_union extends md_root {}
    class sys_integer extends md_number {}
    class sys_string100 extends md_string {}
    class sys_bool extends md_boolean {}
    class Decimal$ extends md_number {}
    class CustomBoolean$ extends md_boolean {}
    class CharacteristicValues$ extends md_scalar_ref_union {}
    class md_memory_object extends md_root {}
    class md_persistent extends md_root {}
    class md_ref_union extends md_root {}
    const classes$ = {md_persistent, md_ref_union, md_root, md_number, md_string, md_boolean, md_scalar_ref_union, sys_integer, sys_string100, sys_bool, md_memory_object};
    for (const name$ of ["md_catalog", "md_document", "md_characteristic_type_plan", "md_enum", "md_accumulation_register", "md_info_register", "md_independent_info_register", "md_turnover_register", "md_temporal", "sys_data_time", "sys_timestamp"])
        classes$[name$] = ["md_catalog", "md_document", "md_characteristic_type_plan", "md_enum"].includes(name$)
            ? class extends md_persistent {} : class extends md_root {};
    md_root.children = {md_boolean, md_scalar_ref_union, sys_integer, sys_string100, sys_bool, Decimal$, CustomBoolean$};
    class RuntimeAttrTable extends Array { constructor(rows$) { super(...rows$); } }
    class attr_standard { static adjust_value$(props$) { return Object.assign(new this(), props$); } }
    const addMetadataRow = (children$, md$) => {
        const row$ = {md$, children: []};
        children$.push(row$);
        return row$;
    };
    const dependencies$ = {...classes$, RuntimeAttrTable, attr_standard, standard: {}, addMetadataRow,
        metadataDescription: name$ => name$, configuratorClassOwner: () => undefined};
    const compile$ = stripTypeScriptTypes([source$.slice(rule$.start, rule$.end), ...bodies$.map(node$ => source$.slice(node$.start, node$.end))].join("\n"));
    const runtime$ = new Function(...Object.keys(dependencies$), compile$ + "\nreturn {standardAttributeRules, metadataTypeChoiceList, standardAttributeValueType, addStandardAttributes, reservedStandardAttributeName};")(...Object.values(dependencies$));
    const configuration$ = class extends md_root {};
    class Project$ extends classes$.md_catalog {}
    class Plan$ extends classes$.md_characteristic_type_plan {}
    class Document$ extends classes$.md_document {}
    class Status$ extends classes$.md_enum {}
    class Site$ extends md_persistent {}
    class MixedOwners$ extends md_ref_union {}
    configuration$.children = {CharacteristicValues$, Project$, Plan$, Document$, Status$, Site$, MixedOwners$};
    const find$ = (name$, owner$) => runtime$.standardAttributeRules.find(rule$ => rule$.name$ === name$ && rule$.owners.includes(owner$));
    const choices$ = rule$ => [...runtime$.metadataTypeChoiceList(configuration$, rule$.allowedTypeGroups, configuration$, rule$.typeFilter$)].map(row$ => row$.value$);
    const ownerRule$ = find$("owner$", classes$.md_catalog);
    assert.deepEqual(new Set(choices$(ownerRule$)), new Set([Project$, Plan$, Document$, Status$, Site$, MixedOwners$]));
    assert.equal(runtime$.standardAttributeValueType(classes$.md_catalog, ownerRule$), null);
    for (const owner$ of [classes$.md_catalog, classes$.md_characteristic_type_plan]) {
        const code$ = find$("code$", owner$);
        assert.deepEqual(new Set(choices$(code$)), new Set([sys_integer, sys_string100]));
        assert.equal(runtime$.standardAttributeValueType(owner$, code$), sys_integer);
        assert.equal(code$.typeFilter$(Decimal$), false, "Decimal catalog codes stay unavailable");
    }
    const documentCode$ = find$("code$", classes$.md_document);
    assert.deepEqual(new Set(choices$(documentCode$)), new Set([sys_integer, sys_string100]));
    assert.equal(runtime$.standardAttributeValueType(classes$.md_document, documentCode$), sys_integer);
    assert.equal(documentCode$.optional, false);
    assert.equal(documentCode$.typeFilter$(Decimal$), false);
    const postingRule$ = find$("posted$", classes$.md_document);
    const positive$ = {name$: "posted$", code$: 4, value_type$: sys_bool};
    const standard$ = attr_standard.adjust_value$({name$: "posted$", code$: 0, value_type$: sys_bool});
    const legacy$ = attr_standard.adjust_value$({name$: "is_logged$", code$: 0, value_type$: sys_bool});
    for (const field$ of [undefined, positive$, standard$, legacy$]) {
        Document$.fields_$ = field$ ? {[field$.name$]: field$} : {};
        const rows$ = runtime$.addStandardAttributes({children: []}, Document$, [postingRule$]).children;
        if (field$ === positive$) {
            assert.equal(rows$.length, 0, "Keep the published application field in the ordinary attributes");
            assert.equal(runtime$.reservedStandardAttributeName(Document$, "posted$", field$), false);
        } else if (field$) {
            assert.deepEqual(rows$.map(row$ => row$.md$), [field$], "Retain the original standard descriptor and spelling");
        } else {
            assert.equal(rows$[0].md$.name$, "posted$");
            assert.equal(rows$[0].marked_deleted$, true, "Posting is optional for a new document");
        }
        assert.equal(runtime$.reservedStandardAttributeName(Document$, "posted$"), true, "New ordinary fields cannot claim the standard name");
    }
    const characteristicType$ = find$("type$", classes$.md_characteristic_type_plan);
    assert.deepEqual(choices$(characteristicType$), [CharacteristicValues$]);
    assert.equal(runtime$.standardAttributeValueType(classes$.md_characteristic_type_plan, characteristicType$), null);
    assert.equal(characteristicType$.typeFilter$(md_scalar_ref_union), false);
    for (const [name$, owner$] of [["is_debit$", classes$.md_accumulation_register], ["posted$", classes$.md_document], ["is_deleted$", classes$.md_catalog]]) {
        const bool$ = find$(name$, owner$);
        assert.deepEqual(new Set(choices$(bool$)), new Set([md_boolean, sys_bool, CustomBoolean$]));
        assert.equal(runtime$.standardAttributeValueType(owner$, bool$), sys_bool);
        assert.ok(!choices$(bool$).includes(sys_string100));
    }
    console.log("PASS: configurator choices for standard owners, codes, Boolean fields, characteristic value unions, and legacy posting descriptors");
}
main$();
