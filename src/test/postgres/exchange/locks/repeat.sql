-- Measure the same installed post-lock INSERT for a two-key filter.
-- The first two rows are numbered, all other registered rows are excluded.
DECLARE details jsonb;
BEGIN
    DELETE FROM a_exchange_selection WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    EXECUTE effective INTO details USING pair.plan_type_id,pair.target,pair.cycle,1::smallint,sample,1;
    IF (SELECT count(*) FROM a_exchange_selection)<>2 OR EXISTS(
        SELECT FROM a_exchange_selection WHERE NOT key_id=ANY(sample) OR initial_number IS NULL)
    THEN RAISE EXCEPTION 'Protected filter'; END IF;
    INSERT INTO observed VALUES ('protectedFilter',details);
    DELETE FROM a_exchange_selection WHERE pid=pg_backend_pid() AND xid=pg_current_xact_id();
    EXECUTE cmd USING pair.plan_type_id,pair.target,pair.cycle,1::smallint,all_ids,1;
    IF (SELECT count(*) FROM a_exchange_selection)<>768 THEN RAISE EXCEPTION 'Protected selection'; END IF;
END;

-- Use the same 256 peers and 768 keys for per-message and per-key RLS
-- lookups. No rows survive the outer transaction.
INSERT INTO a_exchange_disclosure(channel_id,number,key_id,generation,scope,part_no)
    SELECT r.cycle,1+(b.i-1)/48,b.key_id,b.i,'[]'::jsonb,1 FROM readers r CROSS JOIN batch b;
INSERT INTO a_exchange_visibility(channel_id,key_id,generation)
    SELECT channel_id,key_id,generation FROM a_exchange_disclosure;
ANALYZE a_exchange_disclosure;
ANALYZE a_exchange_visibility;
EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT d.* FROM a_exchange_disclosure d
    WHERE d.channel_id=$1 AND d.number BETWEEN $2 AND $3'
    INTO effective USING pair.cycle,3::bigint,3::bigint;
INSERT INTO observed VALUES ('archive',effective::jsonb);
EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT d.key_id,max(d.generation) FROM a_exchange_disclosure d
    WHERE d.channel_id=$1 AND d.number BETWEEN $2 AND $3 GROUP BY d.key_id'
    INTO effective USING pair.cycle,1::bigint,3::bigint;
INSERT INTO observed VALUES ('receipt',effective::jsonb);
EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT generation FROM a_exchange_visibility
    WHERE channel_id=$1 AND key_id=$2' INTO effective USING pair.cycle,sample[1];
INSERT INTO observed VALUES ('visible',effective::jsonb);
-- Synthetic entries in the number projection only. Never save artificial business rows.
INSERT INTO a_object_number(object_ref,type_id,series_id,scope_key,code_num)
    SELECT a_uuid_v7(right(id,4)),id,numbering_series_id,'P'||mod(n,32),n
    FROM a_type_map CROSS JOIN generate_series(1,32768) n WHERE type_name='test_document';
INSERT INTO a_object_number(object_ref,type_id,series_id,scope_key,code_text)
    SELECT a_uuid_v7(right(id,4)),id,numbering_series_id,'','NUM-'||lpad(n::text,6,'0')
    FROM a_type_map CROSS JOIN generate_series(1,32768) n WHERE type_name='test_partner';
ANALYZE a_object_number;
EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT max(code_num)+1 FROM a_object_number
    WHERE series_id=$1 AND scope_key=$2 AND code_num>0' INTO effective
    USING (SELECT numbering_series_id FROM a_type_map WHERE type_name='test_document'),'P12';
INSERT INTO observed VALUES ('auto',effective::jsonb);
EXECUTE 'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT object_ref FROM a_object_number
    WHERE series_id=$1 AND scope_key=$2 AND code_text=$3' INTO effective
    USING (SELECT numbering_series_id FROM a_type_map WHERE type_name='test_partner'),'','NUM-012345';
INSERT INTO observed VALUES ('manual',effective::jsonb);
