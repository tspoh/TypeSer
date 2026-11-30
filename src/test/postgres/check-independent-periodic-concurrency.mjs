import assert from "node:assert/strict"
import {spawn, spawnSync} from "node:child_process"
import {setTimeout as delay} from "node:timers/promises"

// Publish the six test registers in a disposable Tasks database before running this test.
assert.ok(process.env.PGDATABASE, "Select the disposable fixture database via PGDATABASE")
const psql = process.env.PSQL ?? "psql"
const args = ["-XwqAt", "-v", "ON_ERROR_STOP=1"]
const setup = "\\set VERBOSITY verbose\nSET search_path=demo_typeser,pg_temp; SET statement_timeout='20s';\n"
function query(sql) {
    const result = spawnSync(psql,args,{encoding:"utf8",input:setup + sql,windowsHide:true})
    assert.equal(result.status,0,result.stderr)
    return result.stdout.trim()
}
function writer(name) {
    const child = spawn(psql,args,{windowsHide:true,env:{...process.env,PGAPPNAME:name}})
    let log = ""
    child.stdout.on("data",chunk => { log += chunk })
    child.stderr.on("data",chunk => { log += chunk })
    const done = new Promise((resolve,reject) => {
        child.once("error",reject)
        child.once("exit",code => code === 0 ? resolve() : reject(new Error(log || "psql exit " + code)))
    })
    done.catch(() => {})
    return {child,done,log:() => log}
}
async function waitFor(check) {
    for (let n=0; n<160; n++) {
        if (check()) return
        await delay(45)
    }
    throw new Error("Concurrent writer did not reach the expected lock")
}
const item = "ipr-overlap-" + process.pid
for (const isolation of ["READ COMMITTED","REPEATABLE READ"]) for (const [id, table, dimensions] of [["135e8","ipr_day",{"1":item}],["135e9","ipr_day_clock",{}]]) {
    const key = Object.keys(dimensions).length ? " WHERE item$='" + item + "'" : ""
    assert.equal(query("SELECT count(*) FROM " + table + key), "0", "Fixture must contain no overlapping records")
    const first = writer(item + "-a")
    const second = writer(item + "-b")
    function request(op, rows) {
        return `DO $$ DECLARE ctx a_ctx; res a_result; data jsonb; BEGIN
            SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
            ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
            CALL a_set_user_context(ctx);
            CALL a_call_json_info_register(ctx,res,'${id}','${op}','${JSON.stringify(rows)}'::jsonb,'{}',data);
            IF res.failed THEN RAISE EXCEPTION 'Register write failed: %',res.msg; END IF;
        END $$;\n`
    }
    const earlier = {...dimensions,"-13":"2036-06-07","2":71}
    const later = {...dimensions,"-13":"2036-06-09","2":92}
    try {
        first.child.stdin.write(setup + "BEGIN ISOLATION LEVEL " + isolation + ";\n" + request("write",[later]) + "\\echo first-wrote\n")
        await waitFor(() => first.log().includes("first-wrote"))
        second.child.stdin.end(setup + "BEGIN ISOLATION LEVEL " + isolation + ";\n" + request("write",[earlier]) + "COMMIT;\n")
        await waitFor(() => query(`SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='${item}-b'
            AND wait_event_type='Lock' AND wait_event='advisory')`) === "t")
        first.child.stdin.end("COMMIT;\n")
        await first.done
        try {await second.done} catch (error) {
            if (isolation !== "REPEATABLE READ" || !/40001/.test(error.message)) throw error
            query(request("write",[earlier]))
        }
        assert.equal(query(`SELECT price$ FROM ${table}$slice_first${key}`), "71", isolation + " " + table + " first, movements: " + query(`SELECT period$,price$ FROM ${table}${key} ORDER BY 1`))
        assert.equal(query(`SELECT price$ FROM ${table}$slice_last${key}`), "92")
    } finally {
        for (const w of [first,second]) if (!w.child.stdin.writableEnded) w.child.stdin.end("ROLLBACK;\n")
        await Promise.allSettled([first.done,second.done])
        query(request("delete",[earlier,later].map(row => ({"-13":row["-13"],...dimensions}))))
    }
}
console.log("PASS READ COMMITTED and REPEATABLE READ overlapping dimensions and dimensionless streams, first/last totals after both commits")
