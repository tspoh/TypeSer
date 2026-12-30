import assert from "node:assert/strict"
import {execFile} from "node:child_process"
import {randomUUID} from "node:crypto"
import {unlinkSync, writeFileSync} from "node:fs"
import {setTimeout as wait} from "node:timers/promises"
import {promisify} from "node:util"
import {accountingSession, accountingSql, accountingStand, createAccountingSchema, dropAccountingSchema} from "./accounting-stand.mjs"

async function check() {
    const t = accountingStand()
    const neighbour = createAccountingSchema(t)
    const sql = s => accountingSql(t, neighbour, s)
    const state = () => sql(`SELECT current_schema(), 'control'::regclass::oid, id FROM control;`)
    const verify = async (name, action) => {
        const before = state()
        await action()
        const after = state()
        assert.equal(before, after)
        console.log(JSON.stringify({name, before, after}))
    }
    try {
        sql("CREATE TABLE control (id uuid PRIMARY KEY); INSERT INTO control VALUES (gen_random_uuid());")
        await verify("collision", () => assert.throws(() => createAccountingSchema(t, {name: neighbour.name, bootstrap: true}), /already exists/))
        await verify("unselected-solution", () => {
            const name = "dev_solution_" + randomUUID().replaceAll("-", "")
            assert.throws(() => createAccountingSchema(t, {name, bootstrap: true}), /match|must be of type string|Expected values/)
            assert.throws(() => createAccountingSchema(t, {name}), /Expected values/)
            assert.throws(() => dropAccountingSchema(t, {...neighbour, name}), /match/)
            assert.equal(sql(`SELECT count(*) FROM pg_namespace WHERE nspname='${name}';`), "0")
        })
        await verify("missing-profile", () => {
            delete process.env.TYPESER_ACCOUNTING_FIXTURE
            try {
                assert.throws(accountingStand, /TYPESER_ACCOUNTING_FIXTURE/)
            } finally {
                process.env.TYPESER_ACCOUNTING_FIXTURE = t.file
            }
        })
        for (const [field, value] of Object.entries({profile: "prod", port: 5432, host: "remote.invalid",
                cluster: "accounting_test_other", system: String(BigInt(t.system) + 1n), databaseOid: t.databaseOid + 1,
                database: "accounting_test_" + randomUUID().replaceAll("-", ""), owner: "wrong_owner", run: "other_run"})) {
            await verify(field, () => {
                const temp = t.file + "." + randomUUID()
                writeFileSync(temp, JSON.stringify({...t, [field]: value}), {flag: "wx"})
                process.env.TYPESER_ACCOUNTING_FIXTURE = temp
                try {
                    assert.throws(() => dropAccountingSchema(t, neighbour), /profile changed|Unsafe PG port|Expected values/)
                    assert.throws(() => createAccountingSchema(accountingStand()), /Wrong accounting test database|does not exist|Unsafe PG port|Expected values/)
                } finally {
                    process.env.TYPESER_ACCOUNTING_FIXTURE = t.file
                    unlinkSync(temp)
                }
            })
        }
        for (const [field, value] of [["oid", neighbour.oid + 1], ["label", `accounting/${t.run}/${randomUUID()}`]]) {
            await verify("foreign-" + field, () => assert.throws(() => dropAccountingSchema(t, {...neighbour, [field]: value}), /schema changed/))
        }
        await verify("partial-bootstrap", () => {
            const owner = createAccountingSchema(t, {bootstrap: true})
            try {
                assert.throws(() => accountingSql(t, owner, "BEGIN; CREATE TABLE incomplete(id int); SELECT 1/0; COMMIT;"), /division by zero/)
                assert.equal(accountingSql(t, owner, "SELECT to_regclass('incomplete') IS NULL;"), "t")
            } finally {
                dropAccountingSchema(t, owner)
            }
            assert.equal(sql(`SELECT count(*) FROM pg_namespace WHERE oid=${owner.oid};`), "0")
        })
        await verify("disconnect", async () => {
            const owner = createAccountingSchema(t)
            try {
                const c = await accountingSession(t, owner)
                try {
                    await assert.rejects(c.query("BEGIN; CREATE TABLE interrupted(id int); SELECT pg_terminate_backend(pg_backend_pid());"),
                        /terminating connection|connection to server was lost|server closed the connection/)
                } finally {
                    await c.close()
                }
                assert.equal(accountingSql(t, owner, "SELECT to_regclass('interrupted') IS NULL;"), "t")
            } finally {
                dropAccountingSchema(t, owner)
            }
        })
        await verify("same-name-same-label", () => {
            const stale = createAccountingSchema(t)
            dropAccountingSchema(t, stale)
            const next = createAccountingSchema(t, {name: stale.name})
            try {
                assert.notEqual(next.oid, stale.oid)
                accountingSql(t, next, `CREATE TABLE keep AS SELECT 27 AS i; COMMENT ON SCHEMA ${next.name} IS '${stale.label}';`)
                assert.throws(() => dropAccountingSchema(t, stale), /schema changed/)
                assert.equal(sql(`SELECT i FROM ${next.name}.keep;`), "27")
                sql(`COMMENT ON SCHEMA ${next.name} IS '${next.label}';`)
            } finally {
                dropAccountingSchema(t, next)
            }
        })
        await verify("concurrent-rename", async () => {
            const original = createAccountingSchema(t)
            const moved = {...original, name: "accounting_test_" + randomUUID().replaceAll("-", "")}
            const c = await accountingSession(t, original)
            let committed = false
            try {
                await c.query(`BEGIN; ALTER SCHEMA ${original.name} RENAME TO ${moved.name};`)
                const result = promisify(execFile)(process.execPath, [import.meta.filename, "--drop", JSON.stringify(original)],
                    {windowsHide: true, timeout: 20000}).then(() => "unexpected drop", e => e.stderr)
                const until = Date.now() + 7000
                while (sql("SELECT count(*) FROM pg_locks WHERE relation='pg_namespace'::regclass AND mode='ShareRowExclusiveLock' AND NOT granted;") === "0") {
                    assert(Date.now() < until, "cleanup did not wait for the namespace change")
                    await wait(50)
                }
                await c.query("COMMIT;")
                committed = true
                assert.match(await result, /schema changed/)
                assert.equal(accountingSql(t, moved, "SELECT current_schema();"), moved.name)
            } finally {
                await c.close()
                dropAccountingSchema(t, committed ? moved : original)
            }
        })
        await verify("cleanup", () => {
            const owner = createAccountingSchema(t)
            accountingSql(t, owner, "CREATE TABLE mine AS SELECT 1;")
            dropAccountingSchema(t, owner)
            assert.equal(sql(`SELECT count(*) FROM pg_namespace WHERE nspname='${owner.name}';`), "0")
        })
    } finally {
        dropAccountingSchema(t, neighbour)
    }
}

if (process.argv[2] === "--drop") dropAccountingSchema(accountingStand(), JSON.parse(process.argv[3]))
else await check()
