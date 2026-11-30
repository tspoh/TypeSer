import assert from "node:assert/strict"
import {connection} from "./psql-session.mjs"

assert.ok(process.env.PGDATABASE && ["127.0.0.1","localhost","::1"].includes(process.env.PGHOST), "Select a local disposable Tasks database")
const writer = connection(), cleaner = connection()
try {
    for (const session of [writer, cleaner]) await session.query("BEGIN; SET LOCAL search_path=demo_typeser,pg_temp; SET LOCAL typeser.environment='dev'; SET LOCAL statement_timeout='3s';")
    assert.equal(await writer.query("SELECT pg_try_advisory_xact_lock(hashtextextended(current_schema()||':hierarchy:'||id,0)) FROM a_reference_tables() WHERE marked AND table_name='demo_warehouse';"), "t")
    await cleaner.query(`DO $$ DECLARE ctx a_ctx; r a_result; output jsonb;
    BEGIN
        SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email='1@localhost';
        ctx.real_user_ref:=ctx.current_user_ref; ctx.site:=a_runtime_site_ref(2::smallint);
        CALL a_set_user_context(ctx); r.failed:=false;
        BEGIN
            CALL a_call_delete_marked_objects(ctx,r,ARRAY[gen_random_uuid()],false,output);
            RAISE EXCEPTION 'Expected concurrent deletion refusal';
        EXCEPTION WHEN raise_exception THEN
            IF SQLERRM <> 'An object is being written. Retry deletion.' THEN RAISE; END IF;
        END;
    END $$;`)
    console.log("PASS marked deletion immediately refuses a concurrent hierarchy writer")
} finally {
    await Promise.all([writer.close(),cleaner.close()])
}
