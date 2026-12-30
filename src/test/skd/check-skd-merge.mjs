import assert from "node:assert/strict"
import {
    applyConfirmedMapping$,
    computeNewLogicalId$,
    mergeDescribedFields$,
} from "../../platform/configurator/skd-field-merge.ts"

function descField(overrides) {
    return {
        ordinal: 1,
        name: "col$",
        typeOid: 25,
        typmod: -1,
        typeName: "text",
        typeId: "0003",
        isArray: false,
        precision: null,
        scale: null,
        sourceTypeId: null,
        sourceField: null,
        availableAttributes: [],
        suggestedRoles: [],
        ...overrides,
    }
}

function existingFieldsFixture() {
    return [
        {
            logicalId: 10,
            field: "warehouse$",
            dataPath: "Store.Location",
            title: "Warehouse Location",
            valueType: "d_ref_warehouse",
            scalarKind: "ref",
            ordinal: 1,
            origin: {sourceAlias: "warehouse$", sourceTypeId: "00b1", sourceField: "warehouse$"},
            role: {dimension: true},
            folder: "Dimensions",
            restrictions: {field: false, condition: false, order: false, group: false},
            appearance: {numberFormat: undefined},
        },
        {
            logicalId: 20,
            field: "amount$",
            dataPath: "AmountTotal",
            title: "Movement Amount",
            valueType: "numeric(15,2)",
            scalarKind: "decimal",
            ordinal: 2,
            precision: 15,
            scale: 2,
            origin: {sourceAlias: "amount$", sourceTypeId: "00b1", sourceField: "amount$"},
            role: null,
            folder: "Measures",
            restrictions: {field: false, condition: false, order: false, group: false},
        },
        {
            logicalId: 30,
            field: "operation$",
            dataPath: "OperationKind",
            title: "Operation Kind",
            valueType: "text",
            scalarKind: "string",
            ordinal: 3,
            origin: {sourceAlias: "operation$", sourceTypeId: "00b1", sourceField: "operation$"},
            role: {dimension: true},
            folder: "Dimensions",
            restrictions: null,
        },
    ]
}

function schemaDepsFixture() {
    return {
        previousParameters: [
            {name: "start_date", required: true, scalarKind: "date"},
            {name: "end_date", required: true, scalarKind: "date"},
        ],
        currentParameters: [
            {name: "start_date", required: true, scalarKind: "date"},
            {name: "end_date", required: true, scalarKind: "date"},
        ],
        totalFields: [{dataPath: "AmountTotal", expression: "Sum(AmountTotal)"}],
        fixedSettings: [{field: "warehouse$", kind: "filter"}],
        templates: [{name: "MainHeader", fields: ["warehouse$", "amount$"], parameters: ["start_date"]}],
        variants: [
            {
                variantName: "Default",
                fields: ["warehouse$", "amount$", "operation$"],
                filters: ["operation$"],
                orders: ["warehouse$"],
                groups: ["warehouse$"],
                resources: [{field: "amount$", expression: "Sum(amount$)"}],
                totalFields: [{dataPath: "AmountTotal", expression: "Sum(amount$)"}],
                fixedSettings: [{field: "operation$", kind: "filter"}],
                templates: [{name: "DefaultTpl", fields: ["amount$"], parameters: ["start_date"]}],
                header_templates: [{name: "DefaultHeaderTpl", fields: ["operation$"]}],
            },
            {
                variantName: "ProductOnly",
                fields: ["warehouse$", "amount$"],
                filters: ["amount$"],
                resources: [{field: "AmountTotal", expression: "Sum(AmountTotal)"}],
                totalFields: [{dataPath: "GrandAmount", expression: "Sum(AmountTotal)"}],
                group_templates: [{name: "ProductGroupTpl", fields: ["amount$"]}],
            },
        ],
    }
}

// Case 1: computeNewLogicalId$
assert.equal(computeNewLogicalId$([]), 1)
assert.equal(computeNewLogicalId$(existingFieldsFixture()), 31)

// Case 2: Add new column
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}], suggestedRoles: ["dimension"]}),
        descField({ordinal: 2, name: "amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2, sourceTypeId: "00b1", sourceField: "amount$"}),
        descField({ordinal: 3, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$", suggestedRoles: ["dimension"]}),
        descField({ordinal: 4, name: "ratio$", typeOid: 1700, typeName: "numeric(18,4)", precision: 18, scale: 4}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    assert.equal(res.fields.length, 4)
    assert.equal(res.fields[3].field, "ratio$")
    assert.equal(res.fields[3].logicalId, 31)
    assert.equal(res.fields[3].origin, null)
    assert.equal(res.brokenLinks.length, 0)
    assert.equal(res.pendingMappings.length, 0)
}

// Case 3: Reorder + ManualPath (preserves logicalId, manual dataPath, title, folder, restrictions, role!)
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$", suggestedRoles: ["dimension"]}),
        descField({ordinal: 2, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}], suggestedRoles: ["dimension"]}),
        descField({ordinal: 3, name: "amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2, sourceTypeId: "00b1", sourceField: "amount$"}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    assert.deepEqual(res.fields.map(f => f.field), ["operation$", "warehouse$", "amount$"])
    const wh = res.fields.find(f => f.field === "warehouse$")
    assert.equal(wh.logicalId, 10)
    assert.equal(wh.dataPath, "Store.Location")
    assert.equal(wh.title, "Warehouse Location")
    assert.equal(wh.folder, "Dimensions")
    assert.deepEqual(wh.restrictions, {field: false, condition: false, order: false, group: false})
    assert.deepEqual(wh.role, {dimension: true})
    assert.equal(wh.ordinal, 2)
    assert.equal(res.fields.find(f => f.field === "amount$").dataPath, "AmountTotal")
    assert.equal(res.brokenLinks.length, 0)
}

// Case 4: Rename (alias-only rename with same origin -> pendingMappings, does NOT silently drop, explicit confirm preserves bindings!)
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}], suggestedRoles: ["dimension"]}),
        descField({ordinal: 2, name: "sum_amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2, sourceTypeId: "00b1", sourceField: "amount$"}),
        descField({ordinal: 3, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$", suggestedRoles: ["dimension"]}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    assert.equal(res.pendingMappings.length, 1)
    assert.equal(res.pendingMappings[0].sourceField, "sum_amount$")
    assert.equal(res.pendingMappings[0].reason, "alias_renamed_same_origin")
    assert.equal(res.pendingMappings[0].suggestedLogicalId, 20)
    // Original field MUST NOT be silently dropped before confirmation
    assert(res.fields.some(f => f.logicalId === 20 && f.dataPath === "AmountTotal"))

    // Explicit confirm keeps logicalId, manual dataPath, title, folder, restrictions
    const confirmed = applyConfirmedMapping$(res, "sum_amount$", 20)
    assert.equal(confirmed.pendingMappings.length, 0)
    const mapped = confirmed.fields.find(f => f.logicalId === 20)
    assert.equal(mapped.field, "sum_amount$")
    assert.equal(mapped.dataPath, "AmountTotal")
    assert.equal(mapped.title, "Movement Amount")
    assert.equal(mapped.folder, "Measures")
    assert.equal(confirmed.removedFields.length, 0)
}

// Case 5: Ambiguous origin rename -> requires explicit choice (suggestedLogicalId: null)
{
    const existing = [
        ...existingFieldsFixture(),
        {
            logicalId: 40,
            field: "amount_copy$",
            dataPath: "AmountCopy",
            title: "Amount Copy",
            valueType: "numeric(15,2)",
            scalarKind: "decimal",
            ordinal: 4,
            origin: {sourceAlias: "amount_copy$", sourceTypeId: "00b1", sourceField: "amount$"},
            role: null,
        },
    ]
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}]}),
        descField({ordinal: 2, name: "amount_new$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2, sourceTypeId: "00b1", sourceField: "amount$"}),
        descField({ordinal: 3, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$"}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    assert.equal(res.pendingMappings.length, 1)
    assert.equal(res.pendingMappings[0].reason, "ambiguous_origin")
    assert.equal(res.pendingMappings[0].suggestedLogicalId, null)
    assert.deepEqual(res.pendingMappings[0].candidateLogicalIds, [20, 40])
}

// Case 6: Remove field -> brokenLinks across BOTH Default & ProductOnly, resources, totalFields, templates, *_templates, drillDownTargets!
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}]}),
        descField({ordinal: 2, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$"}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    assert.equal(res.removedFields.length, 1)
    assert.equal(res.removedFields[0].logicalId, 20)
    const variants = new Set(res.brokenLinks.map(b => b.variant).filter(Boolean))
    assert(variants.has("Default"), "Expected broken links in Default variant")
    assert(variants.has("ProductOnly"), "Expected broken links in ProductOnly variant")
    const scopes = new Set(res.brokenLinks.map(b => b.scope))
    assert(scopes.has("resource"))
    assert(scopes.has("total_field"))
    assert(scopes.has("template"))
    assert(res.brokenLinks.some(b => b.refName === "ProductGroupTpl"))
}

// Case 7: TextType (numeric -> string flags Sum resource in BOTH variants & totalFields!)
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}]}),
        descField({ordinal: 2, name: "amount$", typeOid: 25, typeName: "text", sourceTypeId: "00b1", sourceField: "amount$"}),
        descField({ordinal: 3, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$"}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    const typeLinks = res.brokenLinks.filter(b => b.reason === "incompatible_type")
    assert(typeLinks.length > 0, "Expected incompatible_type broken links")
    assert(typeLinks.some(b => b.variant === "Default" && b.scope === "resource" && b.expression === "Sum(amount$)"))
    assert(typeLinks.some(b => b.variant === "ProductOnly" && b.scope === "resource" && b.expression === "Sum(AmountTotal)"))
    assert(typeLinks.some(b => b.scope === "total_field" && b.fromKind === "decimal" && b.toKind === "string"))
}

// Case 8: Duplicate SQL alias
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}]}),
        descField({ordinal: 2, name: "amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2}),
        descField({ordinal: 3, name: "amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2}),
        descField({ordinal: 4, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$"}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture())
    assert.deepEqual(res.duplicateAliases, ["amount$"])
    assert(res.brokenLinks.some(b => b.reason === "duplicate_alias" && b.field === "amount$"))
}

// Case 9: NoStart (dropped mandatory parameter!)
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}]}),
        descField({ordinal: 2, name: "amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2, sourceTypeId: "00b1", sourceField: "amount$"}),
        descField({ordinal: 3, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$"}),
    ]
    const deps = {
        ...schemaDepsFixture(),
        currentParameters: [{name: "end_date", required: true, scalarKind: "date"}],
    }
    const res = mergeDescribedFields$(existing, described, deps)
    assert(res.brokenLinks.some(b => b.reason === "removed_parameter" && b.field === "start_date" && b.scope === "parameter"))
    assert(res.brokenLinks.some(b => b.reason === "removed_parameter" && b.field === "start_date" && b.scope === "template"))
}

// Case 10: AutofillOff -> new columns returned in availableCandidates, NOT auto-added to fields
{
    const existing = existingFieldsFixture()
    const described = [
        descField({ordinal: 1, name: "warehouse$", typeName: "d_ref_warehouse", sourceTypeId: "00b1", sourceField: "warehouse$", availableAttributes: [{name: "code$", typeId: "0003", fieldId: "01"}]}),
        descField({ordinal: 2, name: "amount$", typeOid: 1700, typeName: "numeric(15,2)", precision: 15, scale: 2, sourceTypeId: "00b1", sourceField: "amount$"}),
        descField({ordinal: 3, name: "operation$", typeName: "text", sourceTypeId: "00b1", sourceField: "operation$"}),
        descField({ordinal: 4, name: "extra_col$", typeName: "text"}),
    ]
    const res = mergeDescribedFields$(existing, described, schemaDepsFixture(), {autoFill: false})
    assert.equal(res.fields.length, 3)
    assert.equal(res.availableCandidates.length, 1)
    assert.equal(res.availableCandidates[0].name, "extra_col$")
    assert.equal(res.fields.find(f => f.logicalId === 10).dataPath, "Store.Location")
}

console.log("PASS check-skd-merge.mjs (10/10 cases passed)")
