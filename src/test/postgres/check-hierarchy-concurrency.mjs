import assert from "node:assert/strict"
import {connection} from "./psql-session.mjs"
import {readFile} from "node:fs/promises"

assert.ok(process.env.PGDATABASE && ["127.0.0.1","localhost","::1"].includes(process.env.PGHOST), "Select a local disposable hierarchy fixture")
const setup = await readFile(new URL("./hierarchy-fixture.sql",import.meta.url),"utf8")
const first=connection(), second=connection(), observer=connection(), created=[]
const wire = value => "'" + JSON.stringify(value).replaceAll("'","''") + "'::jsonb"
try {
    for (const db of [first,second]) await db.query("SET search_path=demo_typeser,pg_temp; SET statement_timeout='20s';\n"+setup)
    for (const isolation of ["READ COMMITTED","REPEATABLE READ"]) {
        const folders=[]
        for (const name of ["A","B"]) {
            const data=JSON.parse(await first.query("SELECT pg_temp.hch_save("+wire({"-2":"HCH race "+name,"-7":true})+");"))
            folders.push(data)
            created.push(data["-1"])
        }
        const [a,b]=folders
        await first.query("BEGIN ISOLATION LEVEL "+isolation+";")
        await second.query("BEGIN ISOLATION LEVEL "+isolation+"; SELECT count(*) FROM hch_catalog;")
        await first.query("SELECT pg_temp.hch_save("+wire({...a,"-6":b["-1"]})+");")
        const competing=second.query(`DO $$ DECLARE actor a_ctx := pg_temp.hch_actor(); result a_result; saved jsonb;
            BEGIN result.failed := false;
                CALL a_call_json_save_obj(actor,result,'1396c',${wire({...b,"-6":a["-1"]})},saved);
                IF NOT result.failed THEN RAISE EXCEPTION 'Concurrent cycle accepted'; END IF;
            EXCEPTION WHEN serialization_failure THEN NULL; END $$;`)
        await first.query("COMMIT;")
        await competing
        await second.query("COMMIT;")
        const persisted=await first.query(`SELECT count(*) FROM hch_catalog WHERE (ref$='${a["-1"]}' AND parent$='${b["-1"]}')
            OR (ref$='${b["-1"]}' AND parent$='00000000-0000-0000-0000-00000000396c');`)
        assert.equal(persisted,"2")
        console.log("PASS competing parent writes under "+isolation)
    }
    for (const isolation of ["READ COMMITTED","REPEATABLE READ"]) {
        const folder=JSON.parse(await first.query("SELECT pg_temp.hch_save("+wire({"-2":"Delete race folder","-7":true})+");"))
        created.push(folder["-1"])
        await first.query("BEGIN ISOLATION LEVEL "+isolation+";")
        const leaf=JSON.parse(await first.query("SELECT pg_temp.hch_save("+wire({"-2":"Concurrent leaf","-6":folder["-1"]})+");"))
        created.unshift(leaf["-1"])
        await second.query("BEGIN ISOLATION LEVEL "+isolation+"; UPDATE a_type_map SET before_delete=ARRAY['refuse_concurrent_leaf'] WHERE id='1396c'; "+
            "CREATE OR REPLACE FUNCTION a_before_delete_trigger_dispatch(in_trigger_name text, in_ctx a_ctx, in_result a_result, in_write_ctx a_delete_ctx) RETURNS a_result LANGUAGE plpgsql AS $$ "+
            "DECLARE is_g boolean; BEGIN EXECUTE format('SELECT \"is_group$\" FROM %s', in_write_ctx.old_data_rel) INTO is_g; "+
            "IF NOT coalesce(is_g, false) THEN CALL a_log_error(in_result.msg, in_result.failed, 'Refused concurrent leaf'); END IF; RETURN in_result; END $$;")
        const deletePid=await second.query("SELECT pg_backend_pid();")
        const deletion=second.query("DO $$ DECLARE ctx a_ctx:=pg_temp.hch_actor(); r a_result; removed boolean; obj hch_catalog; BEGIN "+
            "SELECT * INTO STRICT obj FROM hch_catalog WHERE ref$='"+folder["-1"]+"'; r.failed:=false; "+
            "CALL a_call_delete_obj(ctx,r,obj,removed); ASSERT r.failed AND NOT removed AND r.msg::text LIKE '%Refused concurrent leaf%'; EXCEPTION WHEN serialization_failure THEN "+
            "IF current_setting('transaction_isolation') <> 'repeatable read' THEN RAISE; END IF; END $$;")
        let waiting=false
        for(let attempt=0; attempt<100 && !waiting; attempt++) {
            waiting=(await observer.query("SELECT wait_event_type='Lock' FROM pg_stat_activity WHERE pid="+Number(deletePid)+";"))==="t"
            if(!waiting)await new Promise(resolve=>setTimeout(resolve,20))
        }
        assert.ok(waiting,"Deletion must reach the competing lock before the leaf can commit")
        await first.query("COMMIT;")
        await deletion
        await second.query("ROLLBACK;")
        assert.equal(await first.query("SELECT count(*) FROM hch_catalog leaf JOIN hch_catalog folder ON folder.ref$=leaf.parent$ WHERE leaf.ref$='"+leaf["-1"]+"';"),"1")
        console.log("PASS concurrent leaf insertion preserves its parent under "+isolation)
    }
} finally {
    try {
        await first.query("ROLLBACK;")
        await second.query("ROLLBACK;")
        for (const id of created) {
            assert.match(id,/^[a-f0-9-]{36}$/)
            await first.query("DELETE FROM a_hierarchy_membership WHERE parent='"+id+"';")
            await first.query("DELETE FROM hch_catalog WHERE ref$='"+id+"';")
        }
    } finally {
        await Promise.all([first.close(),second.close(),observer.close()])
    }
}
