// Run against a disposable demo_typeser publication with install-hierarchy.mjs applied.
import assert from "node:assert/strict"
import {spawnSync} from "node:child_process"
import {readFile, realpath, writeFile} from "node:fs/promises"
import path from "node:path"
import {fileURLToPath} from "node:url"

const project = await realpath(process.argv[2])
const checkout = await realpath(fileURLToPath(new URL("../../..", import.meta.url)))
assert.notEqual(project, checkout)
assert.ok(process.env.PGDATABASE, "Select the disposable PostgreSQL database")
assert.ok(["localhost", "127.0.0.1", "::1"].includes(process.env.PGHOST), "Use a local test server")
const model = path.join(project, "solutions.demo/demo_typeser/md.tsx")
const original = await readFile(model, "utf8")
const start = original.indexOf("export class hch_catalog extends ")
const end = original.indexOf("\n}", start) + 2
assert.ok(start >= 0 && end > start)
const catalog = original.slice(start, end)
function sql(statement) {
    const run = spawnSync(process.env.PSQL ?? "psql", ["-XwAtq", "-v", "ON_ERROR_STOP=1"], {
        input: "SET search_path=demo_typeser,pg_temp;\n" + statement, encoding: "utf8",
    })
    assert.equal(run.status, 0, run.stderr)
    return run.stdout.trim().replaceAll("\r\n", "\n")
}
function publish(expected) {
    const run = spawnSync(process.execPath, ["scripts/typeser.mjs", "save-to-pg", "dev", "demo_typeser"], {
        cwd: project, encoding: "utf8", maxBuffer: 5_000_000,
    })
    const output = run.stdout + run.stderr
    if (expected) {
        assert.notEqual(run.status, 0, output)
        assert.match(output, expected)
    } else {
        assert.equal(run.status, 0, output)
        assert.equal(JSON.parse(run.stdout).publication_outcome, "committed")
    }
}
async function change(mode, use = "for_folder_and_item", expected) {
    let spec = catalog.replace(/((?:common_text|common_rows)\$: \{[^}]*?use_for\$: sys_attribute_use\.)for_folder_and_item\$/g,
        (_, prefix) => prefix + use + "$")
    if (mode !== "folders") {
        spec = spec.replace(/, use_for\$: sys_attribute_use\.\w+\$/g, "")
        const omit = mode === "flat" ? ["is_group", "parent"] : ["is_group"]
        for (const field of omit) {
            spec = spec.replace(new RegExp("\\s*declare " + field + "\\$:[^\\r\\n]+"), "")
                .replace(new RegExp(field + "\\$: \\{role: attr_standard,[^}]*\\},\\s*"), "")
        }
    }
    await writeFile(model, original.slice(0, start) + spec + original.slice(end))
    publish(expected)
}
const heap = () => sql("SELECT oid || '/' || relfilenode FROM pg_class WHERE oid='hch_catalog'::regclass;")
const count = () => sql("SELECT count(*) FROM hch_catalog;")
assert.equal(count(), "0", "This regression owns its empty fixture table")
let refs = "(NULL::uuid)"
const payload = () => sql("SELECT description$ || '/' || coalesce(common_text$,'<null>') || '/' || coalesce(cardinality(common_rows$)::text,'<null>') FROM hch_catalog ORDER BY description$;")
const rootRef = "00000000-0000-0000-0000-00000000396c"
try {
    const initial = heap()
    const helpers = await readFile(new URL("./hierarchy-fixture.sql", import.meta.url), "utf8")
    const [a, b] = sql(helpers + `
        WITH folder AS MATERIALIZED (
            SELECT pg_temp.hch_save('{"-2":"A","-7":true,"63":"folder","66":[{}]}') AS saved
        )
        SELECT saved->>'-1', pg_temp.hch_save(jsonb_build_object('-2','B','-6',saved->'-1',
            '63','item','66','[{}]'::jsonb))->>'-1' FROM folder;`).split("|")
    assert.match(a, /^[0-9a-f-]{36}$/)
    assert.match(b, /^[0-9a-f-]{36}$/)
    refs = "('" + a + "','" + b + "')"
    // A pre-NULL installation already has the current scope comments. Only its physical constraints differ.
    sql(`UPDATE hch_catalog SET item_text$='' WHERE is_group$;
        UPDATE hch_catalog SET folder_text$='' WHERE NOT is_group$;
        ALTER TABLE hch_catalog ALTER item_text$ SET NOT NULL, ALTER folder_text$ SET NOT NULL, ALTER common_text$ DROP NOT NULL;
        UPDATE hch_catalog SET common_text$=NULL WHERE ref$='${b}';`)
    publish()
    const constraints = () => sql("SELECT attname || '/' || attnotnull FROM pg_attribute WHERE attrelid='hch_catalog'::regclass AND attname IN ('common_text$','folder_text$','item_text$') ORDER BY attname;")
    assert.equal(constraints(), 'common_text$/true\nfolder_text$/false\nitem_text$/false')
    assert.equal(sql("SELECT bool_and(CASE WHEN is_group$ THEN item_text$ IS NULL AND folder_text$ IS NOT NULL ELSE folder_text$ IS NULL AND item_text$ IS NOT NULL END) FROM hch_catalog;"), 't')
    assert.equal(sql(`SELECT common_text$='' FROM hch_catalog WHERE ref$='${b}';`), 't')
    const versions = () => sql("SELECT xmin FROM hch_catalog ORDER BY ref$;")
    const repaired = versions()
    publish()
    assert.equal(versions(), repaired, "An unchanged publication must not rewrite application rows")
    assert.equal(heap(), initial)
    sql("BEGIN;\n"+helpers+"SELECT pg_temp.hch_save('{\"-2\":\"After repair\",\"-7\":true}'); ROLLBACK;")
    sql(`UPDATE hch_catalog SET common_text$='item' WHERE ref$='${b}';`)
    console.log("PASS repairing legacy physical constraints with unchanged item/folder scope and idempotent Save to PG")
    await change("folders", "for_item")
    assert.equal(payload(), "A/<null>/<null>\nB/item/1")
    await change("folders", "for_folder")
    assert.equal(payload(), "A//0\nB/<null>/<null>")
    sql(`UPDATE hch_catalog SET common_text$='folder',common_rows$=array[null::demo_stock_transfer_line] WHERE ref$='${a}';`)
    await change("folders")
    assert.equal(payload(), "A/folder/1\nB//0")
    await change("folders")
    assert.equal(heap(), initial, "Changing only use_for must preserve the heap")
    console.log("PASS shrinking, switching, widening and repeating a field and table-section publication")
    await change("flat", undefined, /Cannot flatten.*contains folders/i)
    assert.equal(heap(), initial)
    assert.equal(count(), "2")
    await change("parents")
    assert.equal(sql(`SELECT parent$ FROM hch_catalog WHERE ref$='${b}';`), a)
    sql(`UPDATE hch_catalog SET item_text$='legacy parent',item_rows$=array[null::demo_stock_transfer_line] WHERE ref$='${a}';`)
    // Simulate invalid legacy parents from before the hierarchy write invariant.
    sql(`UPDATE hch_catalog SET parent$='${b}' WHERE ref$='${a}';`)
    await change("folders", undefined, /dangling parent or hierarchy cycle/)
    sql(`UPDATE hch_catalog SET parent$='${rootRef}' WHERE ref$='${a}';`)
    await change("folders")
    assert.equal(sql(`SELECT is_group$ AND item_text$ IS NULL AND item_rows$ IS NULL FROM hch_catalog WHERE ref$='${a}';`), "t")
    assert.equal(sql(`SELECT is_group$::int || '/' || parent$ FROM hch_catalog WHERE ref$='${b}';`), "0/" + a)
    await change("parents")
    await change("flat")
    assert.equal(sql(`SELECT count(*) FROM hch_catalog WHERE ref$ IN ${refs};`), "2")
    await change("folders")
    assert.equal(sql(`SELECT count(*) FROM hch_catalog WHERE NOT is_group$ AND parent$='${rootRef}';`), "2")
    sql(`DELETE FROM hch_catalog WHERE ref$ IN ${refs};`)
    for (const mode of ["flat", "parents", "folders", "parents", "flat", "folders"]) {
        await change(mode)
        assert.equal(count(), "0")
    }
    console.log("PASS all hierarchy modes, surviving identities and edges, parent promotion, atomic refusal and empty transitions")
    const warehouseStart = original.indexOf("export class demo_warehouse extends ")
    const warehouseEnd = original.indexOf("\n}",warehouseStart) + 2
    const warehouse = original.slice(warehouseStart,warehouseEnd)
    for (const [name, patch, message] of [
        ["operations", entry => entry.replace("is_group$: true","is_group$: false"), /cannot change between item and folder/],
        ["north", entry => entry.replace("parent$: demo_warehouse.operations$", "parent$: demo_warehouse.south$"), /existing folder/],
    ]) {
        const edited = warehouse.replace(new RegExp(name+"\\$: \\{[^}]*\\}"),patch)
        assert.notEqual(edited,warehouse)
        await writeFile(model,original.slice(0,warehouseStart)+edited+original.slice(warehouseEnd))
        publish(message)
    }
    assert.equal(sql("SELECT is_group$ FROM demo_warehouse WHERE predefined_name$='operations$';"),"t")
    console.log("PASS predefined identity and parent checks on publication")

} finally {
    await writeFile(model, original)
    sql(`DELETE FROM hch_catalog WHERE ref$ IN ${refs};`)
    publish()
}
