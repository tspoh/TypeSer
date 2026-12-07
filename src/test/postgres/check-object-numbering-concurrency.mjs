import assert from "node:assert/strict"
import {spawn, spawnSync} from "node:child_process"
import {setTimeout as delay} from "node:timers/promises"
import {randomUUID} from "node:crypto"

assert.ok(process.env.PGDATABASE, "Select the p1 laboratory using PGDATABASE")
const psql = process.env.PSQL || "psql"
const args = ["-XwqAt", "-v", "ON_ERROR_STOP=1"]
const session = String.raw`\set VERBOSITY verbose
SET search_path=dev_p1,app,pg_temp;
SET statement_timeout='20s';
CREATE FUNCTION pg_temp.num_save(tab text, stamp timestamp) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE actor a_ctx; res a_result; reply jsonb; tid text; date_id text;
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
    actor.request_mode:='dev'; actor.is_debug:=true; actor.real_user_ref:=actor.current_user_ref; actor.site:=a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor); res.failed:=false;
    SELECT id INTO STRICT tid FROM a_type_map WHERE type_name=tab;
    SELECT field_id INTO STRICT date_id FROM a_type_field_map WHERE owner_id=tid AND field_name='date$';
    CALL a_call_json_save_obj(actor,res,tid,jsonb_build_object(date_id,stamp),reply);
    IF res.failed THEN RAISE EXCEPTION '%',res.msg; END IF;
    RETURN (reply->>'-1')::uuid;
END $$;
`
function query(sql) {
    const result = spawnSync(psql, args, {encoding: "utf8", input: session + sql, windowsHide: true})
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
}

function writer(name) {
    const child = spawn(psql, args, {env: {...process.env, PGAPPNAME: name}, windowsHide: true})
    let output = "", error = ""
    child.stdout.on("data", chunk => {output += chunk})
    child.stderr.on("data", chunk => {error += chunk})
    const done = new Promise((resolve, reject) => {
        child.once("error", reject)
        child.once("close", code => code === 0 ? resolve(output.trim()) : reject(new Error(error)))
    })
    // The observer can still be checking the other session when this child exits.
    done.catch(() => {})
    return {name, child, done}
}

async function waitForEvent(writer, event) {
    for (let i = 0; i < 140; i++) {
        const observed = query(`SELECT EXISTS(SELECT FROM pg_stat_activity
            WHERE application_name='${writer.name}' AND wait_event='${event}')`)
        if (observed === "t") return
        if (writer.child.exitCode !== null) {
            await writer.done
            throw new Error(`${writer.name} exited before reaching ${event}`)
        }
        await delay(50)
    }
    throw new Error(`${writer.name} did not reach ${event}`)
}

function removeDocument(ref) {
    assert.match(ref, /^[0-9a-f-]{36}$/)
    query(`DO $cleanup$
    DECLARE kind text; who a_ctx; res a_result; removed boolean; a num_lab_integer_a; b num_lab_integer_b;
    BEGIN
        SELECT tm.type_name INTO kind FROM a_object_number n JOIN a_type_map tm ON tm.id=n.type_id WHERE n.object_ref='${ref}';
        IF kind IS NULL THEN RETURN; END IF;
        SELECT id INTO STRICT who.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
        who.request_mode:='dev'; who.real_user_ref:=who.current_user_ref; who.site:=a_runtime_site_ref(2::smallint);
        CALL a_set_user_context(who);
        res.failed:=false;
        CASE kind
            WHEN 'num_lab_integer_a' THEN
                SELECT * INTO STRICT a FROM num_lab_integer_a WHERE ref$='${ref}';
                CALL a_call_delete_obj(who,res,a,removed);
            WHEN 'num_lab_integer_b' THEN
                SELECT * INTO STRICT b FROM num_lab_integer_b WHERE ref$='${ref}';
                CALL a_call_delete_obj(who,res,b,removed);
            ELSE RAISE EXCEPTION 'Unexpected fixture type %',kind;
        END CASE;
        ASSERT removed AND NOT res.failed,res.msg::text;
    END $cleanup$;`)
}

const run = "num-" + randomUUID()
const years = query(`SELECT y FROM generate_series(7000,7999) y WHERE NOT EXISTS (
    SELECT FROM a_object_number n JOIN a_type_map t ON t.numbering_series_id=n.series_id
    WHERE t.type_name='num_lab_integer_a' AND left(n.scope_key,4)=y::text) LIMIT 2`).split(/\s+/)
assert.equal(years.length, 2)
const ownerType = query("SELECT id FROM a_type_map WHERE type_name='num_lab_owner'")
const owners = query(`SELECT a_uuid_v7(right(id,4)::a_table_id_domain) FROM a_type_map, generate_series(1,2)
    WHERE type_name='num_lab_whole'`).split(/\s+/)
const claim = owner => `SELECT a_next_object_code('${ownerType}','{"owner$":"${owner}"}'::jsonb,'O-');`
const save = (table, date) => `SELECT pg_temp.num_save('${table}','${date}');`

for (const [index, isolation] of ["READ COMMITTED", "REPEATABLE READ"].entries()) {
    const january = years[index] + "-01-15", february = years[index] + "-02-15"
    const leader = writer(run + "-leader"), follower = writer(run + "-follower")
    const refs = new Set()
    const begin = "BEGIN ISOLATION LEVEL " + isolation + ";\n"
    try {
        leader.child.stdin.end([session, begin, save("num_lab_integer_a", january), claim(owners[0]), "SELECT pg_sleep(5); COMMIT;"].join("\n"))
        await waitForEvent(leader, "PgSleep")

        query("SET lock_timeout='2s';" + claim(owners[1]))
        const independent = query("SET lock_timeout='2s';" + save("num_lab_integer_b", february))
        refs.add(independent)
        follower.child.stdin.end([session, begin, save("num_lab_integer_b", january), "COMMIT;"].join("\n"))
        await waitForEvent(follower, "advisory")

        const first = (await leader.done).split(/\s+/)[0]
        let second
        try {
            second = await follower.done
        } catch (error) {
            if (isolation !== "REPEATABLE READ" || !/40001|could not serialize access/.test(error.message)) throw error
            second = query(save("num_lab_integer_b", january))
        }
        refs.add(second)
        const codes = query(`SELECT string_agg(code_num::text,',' ORDER BY code_num)
            FROM a_object_number WHERE object_ref IN ('${first}','${second}')`)
        assert.equal(codes, "1,2", isolation)
        assert.equal(query(`SELECT code_num FROM a_object_number WHERE object_ref='${independent}'`), "1")
    } finally {
        for (const {child} of [leader, follower]) {
            if (!child.stdin.writableEnded) child.stdin.end("ROLLBACK;\n")
        }
        for (const result of await Promise.allSettled([leader.done, follower.done])) {
            if (result.status === "fulfilled" && result.value) refs.add(result.value.split(/\s+/)[0])
        }
        for (const ref of refs) removeDocument(ref)
    }
}
console.log("PASS concurrent shared numbers and independent period/owner scopes at READ COMMITTED and REPEATABLE READ")
