// Run from the checkout with an isolated installed fixture, PGDATABASE and psql on PATH.
import assert from "node:assert/strict"
import {readFile, writeFile, realpath} from "node:fs/promises"
import path from "node:path"
import {spawnSync} from "node:child_process"
import {fileURLToPath} from "node:url"

const project = await realpath(process.argv[2])
const checkout = await realpath(fileURLToPath(new URL("../../..", import.meta.url)))
assert.notEqual(project, checkout)
assert.ok(process.env.PGDATABASE, "Select the disposable test database")
function query(sql) {
    const run = spawnSync(process.env.PSQL ?? "psql", ["-XwAt", "-v", "ON_ERROR_STOP=1"], {
        encoding: "utf8", input: "SET search_path=demo_typeser,pg_temp;\n" + sql
    })
    assert.equal(run.status, 0, run.stderr)
    return run.stdout.trim().split(/\r?\n/).at(-1)
}
const model = path.join(project,"solutions.demo/demo_typeser/md.tsx")
const original = await readFile(model, "utf8")
const start = original.indexOf("export class ipr_second extends ")
const end = original.indexOf("\n}",start) + 2
assert.ok(start >= 0 && end > start && original.slice(start,end).includes("sys_info_register_periodicity.second$"))
assert.equal(query("SELECT count(*) FROM ipr_second;"),"0","Migration fixture must start empty")
const oldOid = query("SELECT 'demo_sku_value'::regclass::oid;")
function publish(expected) {
    const run = spawnSync(process.execPath, ["scripts/typeser.mjs","save-to-pg","dev","demo_typeser"], {cwd: project, encoding:"utf8"})
    const output = run.stdout + run.stderr
    if (expected) {
        assert.notEqual(run.status, 0, "Ambiguous migration succeeded")
        assert.match(output, new RegExp(expected), output)
    } else {
        assert.equal(run.status,0,output)
        assert.equal(JSON.parse(run.stdout).publication_outcome,"committed")
    }
    assert.equal(query("SELECT 'demo_sku_value'::regclass::oid;"),oldOid, "Unchanged nonperiodic heap was replaced")
}
async function change(period,expected) {
    let spec = original.slice(start,end)
    if (period) spec = spec.replace("sys_info_register_periodicity.second$", "sys_info_register_periodicity." + period + "$")
    else {
        spec = spec.replace(/\s*declare period\$: Date/, "")
            .replace(/,\s*periodicity\$: sys_info_register_periodicity.second\$/, "")
            .replace(/,\s*enable_totals_slice_(first|last)\$: true/g, "")
            .replace(/,\s*period\$: \{role: attr_standard,[^}]*\}/, "")
        assert.doesNotMatch(spec, /\b(period|periodicity|enable_totals_slice_first|enable_totals_slice_last)\$:/)
    }
    await writeFile(model, original.slice(0,start) + spec + original.slice(end))
    publish(expected)
}
try {
    query("INSERT INTO ipr_second(period$,item$,price$) VALUES ('2033-03-02 02:00','A',1),('2033-03-02 03:00','A',2);")
    await change("day","REGISTER_PERIODICITY_KEY_COLLISION")
    assert.equal(query("SELECT count(*) FROM ipr_second;"), "2")
    query("DELETE FROM ipr_second WHERE price$=2;")
    await change("day")
    assert.equal(query("SELECT period$ FROM ipr_second;"), "2033-03-02 00:00:00")
    await change("month")
    assert.equal(query("SELECT period$ FROM ipr_second$slice_last;"), "2033-03-01 00:00:00")
    query("INSERT INTO ipr_second(period$,item$,price$) VALUES ('2033-04-01','A',2);")
    await change(null,"UNSUPPORTED_REGISTER_PERIODICITY_CHANGE")
    query("DELETE FROM ipr_second WHERE price$=2;")
    await change(null)
    assert.equal(query("SELECT price$ FROM ipr_second;"),"1")
    await change("second","UNSUPPORTED_REGISTER_PERIODICITY_CHANGE")
    query("DELETE FROM ipr_second;")
    await change("second")
    await change(null)
    await change("second")
    console.log("PASS calendar coarsening, collisions, populated and empty transitions, stable nonperiodic OID")
} finally {
    await writeFile(model,original)
    query("DELETE FROM ipr_second;")
    publish()
}
