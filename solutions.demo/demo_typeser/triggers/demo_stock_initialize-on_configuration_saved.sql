--<<MD
-- Trigger type: on_configuration_saved
-- Trigger OnConfigurationSaved: demo_stock_initialize
--MD>>
DO $seed$
DECLARE
    ctx a_ctx;
    result a_result;
    document demo_stock_document;
    item demo_stock_line;
    qty demo_stock_line[];
    north uuid := predefined_value_$('demo_warehouse.north$');
    south uuid := predefined_value_$('demo_warehouse.south$');
    oats uuid := predefined_value_$('demo_sku.oats$');
    tea uuid := predefined_value_$('demo_sku.tea$');
    kind uuid;
    step integer := 0;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    INSERT INTO demo_stock_pack_object(source_key, object_ref)
    VALUES ('migration:warehouse-visibility-v1', a_uuid_v7('0000')) ON CONFLICT (source_key) DO NOTHING;
    IF FOUND AND NOT EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = 'portal/1') THEN
        UPDATE demo_warehouse SET description$='Operations' WHERE predefined_name$='operations$' AND description$='Distribution';
        UPDATE demo_warehouse SET public$ = true
        WHERE NOT public$ AND (predefined_name$ IN ('operations$', 'north$', 'south$')
            OR ref$ IN (SELECT object_ref FROM demo_stock_pack_object WHERE source_key IN ('warehouse/3','warehouse/4','warehouse/5')));
        UPDATE demo_stock_access SET all_warehouses$ = true WHERE account$ = ctx.current_user_ref AND NOT all_warehouses$;
    END IF;
    -- The administrator's grant is permanent and editable. Its presence marks the atomic initial fill,
    -- including the first publication of this subsystem into an existing demo database.
    IF EXISTS (SELECT FROM demo_stock_access WHERE account$ = ctx.current_user_ref) THEN RETURN; END IF;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;
    INSERT INTO demo_stock_access (ref$, version$, description$, account$, catalogs$, documents$, group$, members$, all_warehouses$, warehouses$)
    SELECT a_uuid_v7(right(id, 4)::a_table_id_domain), 0, '1@localhost', ctx.current_user_ref, true, true, false, '{}', true, '{}'
    FROM a_type_map WHERE type_name = 'demo_stock_access' AND t_typ = 't';

    INSERT INTO demo_sku_value (sku$, property$, value$.n)
    VALUES (oats, predefined_value_$('demo_sku_property.shelf_life$'), 180);
    INSERT INTO demo_sku_value (sku$, property$, value$.s)
    VALUES (tea, predefined_value_$('demo_sku_property.origin$'), 'India');
    INSERT INTO demo_sku_value (sku$, property$, value$.b)
    VALUES (tea, predefined_value_$('demo_sku_property.organic$'), true);

    FOREACH kind IN ARRAY ARRAY[predefined_value_$('demo_stock_kind.receipt$')::uuid,
        predefined_value_$('demo_stock_kind.expense$')::uuid, predefined_value_$('demo_stock_kind.transfer$')::uuid,
        predefined_value_$('demo_stock_kind.audit$')::uuid] LOOP
        step := step + 1;
        document := NULL;
        document.kind$ := kind;
        document.date$ := timestamp '2025-01-06 09:00' + (step - 1) * interval '1 day';
        document.warehouse$ := north;
        document.destination$ := south;
        document.posted$ := true;
        document.is_deleted$ := false;
        item.sku$ := oats;
        item.quantity$ := CASE step WHEN 1 THEN 100 WHEN 2 THEN 8 WHEN 3 THEN 20 ELSE 0 END;
        item.plan$ := CASE WHEN step = 4 THEN 72 ELSE 0 END;
        item.actual$ := CASE WHEN step = 4 THEN 71 ELSE 0 END;
        qty := ARRAY[item];
        IF step = 1 THEN
            item.sku$ := tea;
            item.quantity$ := 24;
            qty := array_append(qty, item);
        END IF;
        document.lines$ := qty;
        CALL a_call_save_obj(ctx, result, document);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse sample document %: %', step, result.msg; END IF;
    END LOOP;
END;
$seed$;

-- One sample for fresh and existing Warehouses. Keep the bookmark if the user edits or deletes it.
DO $minimum_sample$
DECLARE
    ctx a_ctx;
    result a_result;
    document demo_stock_document;
    item demo_stock_line;
BEGIN
    IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key = 'example:minimum-stock') THEN RETURN; END IF;
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;
    document.kind$ := predefined_value_$('demo_stock_kind.minimum$');
    document.date$ := timestamp '2025-01-10 09:00';
    document.warehouse$ := predefined_value_$('demo_warehouse.north$');
    document.posted$ := true;
    document.is_deleted$ := false;
    item.sku$ := predefined_value_$('demo_sku.oats$');
    item.quantity$ := 80;
    document.lines$ := ARRAY[item];
    item.sku$ := predefined_value_$('demo_sku.tea$');
    item.quantity$ := 24;
    document.lines$ := array_append(document.lines$, item);
    CALL a_call_save_obj(ctx, result, document);
    IF result.failed THEN RAISE EXCEPTION 'Minimum stock sample: %', result.msg; END IF;
    INSERT INTO demo_stock_pack_object(source_key,object_ref) VALUES ('example:minimum-stock', document.ref$);
END;
$minimum_sample$;

-- Fixed read-only perspectives. Each bookmark survives editing or deleting a sample document.
DO $warehouse_examples$
DECLARE
    ctx a_ctx;
    result a_result;
    example record;
    manager record;
    actor uuid;
    doc demo_stock_document;
    line demo_stock_line;
    base_time timestamp;
BEGIN
    SELECT id INTO STRICT ctx.current_user_ref FROM a_auth_user WHERE email='1@localhost' AND dba;
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;
    FOR manager IN SELECT * FROM (VALUES
        ('warehouse.west@demo.typeser.com','West warehouse manager',predefined_value_$('demo_warehouse.west$')),
        ('warehouse.east@demo.typeser.com','East warehouse manager',predefined_value_$('demo_warehouse.east$'))
    ) AS m(email, label, warehouse) LOOP
        INSERT INTO a_auth_user(id,email,name_from_vendor,dba,corp,dev)
            VALUES (a_uuid_v7('0001'),manager.email,manager.label,false,false,false)
            ON CONFLICT (email) DO NOTHING;
        SELECT id INTO STRICT actor FROM a_auth_user WHERE email=manager.email AND dba IS FALSE AND corp IS FALSE AND dev IS FALSE;
        INSERT INTO app_user(ref$,description$,version$) VALUES (actor,manager.label,0) ON CONFLICT (ref$) DO NOTHING;
        IF NOT EXISTS (SELECT FROM demo_stock_access WHERE account$=actor) THEN
            INSERT INTO demo_stock_access(ref$,version$,description$,account$,group$,members$,catalogs$,documents$,all_warehouses$,warehouses$)
            SELECT a_uuid_v7(right(id,4)::a_table_id_domain),0,manager.email,actor,false,'{}',false,false,false,
                   ARRAY[manager.warehouse]
            FROM a_type_map WHERE type_name='demo_stock_access' AND t_typ='t';
        END IF;
    END LOOP;
    SELECT greatest(timestamp '2025-02-10 09:00',max(date$) + interval '1 day') INTO base_time
      FROM demo_stock_document WHERE posted$ AND kind$=predefined_value_$('demo_stock_kind.audit$');
    FOR example IN SELECT * FROM (VALUES
        (1,predefined_value_$('demo_warehouse.west$'),predefined_value_$('demo_stock_kind.receipt$'),predefined_value_$('demo_sku.oats$'),24),(2,predefined_value_$('demo_warehouse.west$'),predefined_value_$('demo_stock_kind.expense$'),predefined_value_$('demo_sku.oats$'),6),
        (3,predefined_value_$('demo_warehouse.north$'),predefined_value_$('demo_stock_kind.transfer$'),predefined_value_$('demo_sku.carton$'),4),(4,predefined_value_$('demo_warehouse.west$'),predefined_value_$('demo_stock_kind.minimum$'),predefined_value_$('demo_sku.oats$'),30),
        (5,predefined_value_$('demo_warehouse.east$'),predefined_value_$('demo_stock_kind.receipt$'),predefined_value_$('demo_sku.tea$'),65),(6,predefined_value_$('demo_warehouse.east$'),predefined_value_$('demo_stock_kind.expense$'),predefined_value_$('demo_sku.tea$'),12),(7,predefined_value_$('demo_warehouse.east$'),predefined_value_$('demo_stock_kind.audit$'),predefined_value_$('demo_sku.tea$'),51)
    ) AS e(n,warehouse,kind,sku,amount) LOOP
        IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='portal/'||example.n) THEN CONTINUE; END IF;
        doc := NULL; line := NULL;
        doc.warehouse$ := example.warehouse;
        doc.kind$ := example.kind;
        doc.date$ := base_time + example.n * interval '1 hour';
        doc.posted$ := true; doc.is_deleted$ := false;
        IF example.kind=predefined_value_$('demo_stock_kind.transfer$') THEN doc.destination$ := predefined_value_$('demo_warehouse.west$'); END IF;
        line.sku$ := example.sku;
        line.quantity$ := example.amount; line.plan$ := 0; line.actual$ := 0;
        IF example.kind=predefined_value_$('demo_stock_kind.audit$') THEN line.plan$ := 53; line.actual$ := example.amount; END IF;
        doc.lines$ := ARRAY[line];
        CALL a_call_save_obj(ctx,result,doc);
        IF result.failed THEN RAISE EXCEPTION 'Warehouse portal sample %: %',example.n,result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key,object_ref) VALUES ('portal/'||example.n,doc.ref$);
    END LOOP;
END;
$warehouse_examples$;

-- Keep sample files stable across repeated publication, including after a user deletes a sample.
DO $attachment_samples$
DECLARE sample record; actor uuid; owner_ref uuid; attachment_ref uuid; attachment_type a_table_id_domain;
BEGIN
    SELECT id INTO STRICT actor FROM a_auth_user WHERE dba AND email='1@localhost';
    SELECT right(id,4)::a_table_id_domain INTO STRICT attachment_type FROM a_type_map WHERE type_name='demo_attachment' AND t_typ='t';
    FOR sample IN SELECT * FROM (VALUES
        ('receipt','NTH000001','North receiving note.pdf','pdf','JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GIDQgMCBSID4+ID4+IC9Db250ZW50cyA1IDAgUiA+PgplbmRvYmoKNCAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCAyMTUgPj4Kc3RyZWFtCkJUIC9GIDIwIFRmIDQ4IDc0MCBUZCAoTm9ydGggd2FyZWhvdXNlIHwgR29vZHMgcmVjZWl2ZWQpIFRqIC9GIDEyIFRmIDAgLTI4IFRkIChSZWNlaXZpbmcgbm90ZSBOVEgwMDAwMDEpIFRqIDAgLTI4IFRkIChSb2xsZWQgb2F0czogMTAwIGtnKSBUaiAwIC0yOCBUZCAoQmxhY2sgdGVhOiAyNCBrZykgVGogMCAtMjggVGQgKFNhbXBsZSByZWNlaXZpbmcgZG9jdW1lbnQpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQwIDAwMDAwIG4gCjAwMDAwMDAzMTAgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo1NzYKJSVFT0YK'),
        ('audit','NTH000003','North stock count.png','png','iVBORw0KGgoAAAANSUhEUgAAAbgAAACaCAYAAADb2V06AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAABMrSURBVHhe7d07jtzGFoBhb2O8C23ASxjACxhHA3gJEziaYBJvQYkhAQ68BkEYBQK8BQlKDHkDN3LYF2y+qs6LrGaRatX8BD5A3SSLp56HZM+9/uHHVz+dAABozQ/yCwAAWkCCAwA0iQQHAGgSCQ4A0CQSHACgSSQ4AECTSHAAgCaR4AAATSLBAQCaRIIDADSJBAcAaNLGBPfr6Y+vp2H7+/Sb2P/zn/+6+3785a/TP+OpyfbhKbqGs338PTvnt4/yAGvrYkrKFmWcPf2dHCvjErHJ86dz9T6/XX4/fZjPUuepa3pbdp4o09n6dg/qk9VJxl3Sn3M8el/UNqJNz9u/pz9+scuONuu6Fxvq/c+fv+p9lzLb0miP8HirnqVtXz6/1889ff3MYl+XjtWSsVFybMU6o7qKCU4PNGsC5N8729e/Tj971/C25NrrB1zpJNGma2UxyxjS84NrLk5qcX60TWWXTNYgtiy+Lf1ZusjK7/U2l1NS1zrGuGqVuTR2ZSKN2uW8bWr78vm9FH+/+fNpqU5z3KVjtWRslBxbp87YR90EJyaONQHWPdmk++KBPJ9jJYNONKnjsvUkMZjHyAmSxjbvk4vVNFE+/jXFJY9Zilm3R1R/KS7brGtxf8bxmGPGjCv5blrE47L30PeZN/YKJW2Z93s6npJr7d72F8zvTHw929q+to5LqLFaEkvJsdKWc1Fb9QSX3jHqCbAwKM0FeuGc6fWMt8hEA26hbDVJDMnroan88byvf58+yETlxpvHObWDeDJcjFmVH9VfWihbtcfC8WZ/xvHoMZOfky38Kp647PqG66k+usRCW577NR0zC8dXafvS+S3F17Ot7euF+qvjS2IpOVbaci5qq5fgvv47LfTjwFQTwEoGihwg8UBW11Bkeam4bD1JLHpCTjF9/D37d7ZPlimvpRLVuph1+VH9pbhsP8aobHl9+Tmn4+/lr4Fkm3jX2tlYf6utSq1qy9LjZXvIzznd9oXzW4mv51nX14VjtSiWkmOlLeeitnoJLl3Mh0GpJoC7aNtl9hPJuIs0Nv0qbxQNuHVl+xO4N79a7CbaXOb5emKi5cd6ZYjYsmPXxTy3x1x/d7Ne+4Tblv6M+sMYMxO7Hv6rPGer8rQ1GPrWqkexVW1ZevzWti+c30p8PZ/dj3lfF45Vp8xsM151u5s7ji6tM/ZQNcFlAyObEFsWxIWB7A60UTTgFsqeNm8C97J6TnWUE6urs6xbHKNqvzUxq/YomawLZU/blv606xrX2dqfbFUWpnJVf39b1Zalx29t+8L5rcTXWxL3deFYLRobJcdK2+qMuionOPFD+VcvwUWdLweIcY1sAEYT3CovZZWdUK85HMli8+HjUOekvPHp7J+Pf9uLUvrHAs42x27FHLVHVH/JKjsh2+Oi/pSfc9Oi5i4gs/RV1pqy6xraakWcq6xqy9LjZXvIzznd9sZ4iOa3El+vhO5rI7aUHKtFsZQcK205F7XVT3DqHXq3eXeEsrz0rm1cqJ1zkgnuT7BONOCcskdqknjSBNNv6ROavhMteCIbt6VXl257RPWXnLJHqj0Wjl/oT+u1sl5k0+vK5C3LKqnrRmN7O/Uut9CWw/Xmei0cX6Xt7Wv481u6oD9W97Udmy6HBPeS7ZLg8sW225IJkD6tiLvfLBEsLeiyLLlvEg24oOysfG8Cz8IfxmV7pPVO9oWLjrFIqZjN9ojqLwVlZ+Vv6c+0rYJ2yq6f3ECk3yfX7utWUteNhmtXvU76dOS8ws7abPe2d8aDHM/u/LikP9b2tRObOp4E95Ltk+DkBBMTQD/RiC2brP41Ou6EnUQDLi5bTxJfVif12iq5jvt058SvEmAcs26PdHH0tzVle+1R1p/WAik33RbhNUp+O1HJ4zJVf39L6KejfJOxh+3SbZva3h8P0fyeRXPPF9Zp4elyosZqydgoOVbGf1mdsY/dEly+qFsTwB5EelBE1xDlyMks9heXrSZJwL377unfEMT1zditYxZiVu1ht7PctiQ4dd1k020+ypP+tLntIJ5Yxi2L045Bblb/lBljt9qhAjMJRcnUrvf2to/Gw9L87kRzb8FiX0exWWPVbiO5keDasjHBAQBwnUhwAIAmkeAAAE0iwQEAmkSCAwA0iQQHAGgSCQ4A0CQSHACgSSQ4AECTSHAAgCaR4AAATSLBAQCaRIIDADSJBAcAaBIJDgDQpB/+++9/JwAAWkOCAwA0iQQHAGgSCQ4A0CQSHACgSSQ4AECTSHAAgCaR4AAATSLBAQCaRIIDADSJBAcAaBIJDgDQJBIcAKBJJDgAQJM2JrhPp9d3/X+W4ObV0+md2P/5zb3a9+5R/ycNpP74pOzH9/raz0+q7PT7qazg3Gs5Zmyn6Jg1xnIenvW+2NzWnstien96GM6fY7K+26J2eSs9P51u7t6ePsvvAVyNagnOWgQPT3AimZhxXdkxMrlZx6y1Z4K7LCYr+VjfbVG7vGXTuCbBAVetaoKTi4yV4HLR4lSa4Izjp2PuT6+/XOMxc/1v33xy6rVejQRntfXcj2Pca1n9a323Re3ylpHggO9D9QSXTvpDE9yXt6dbtQjPZZzLv7ZjZJ02Lp57JTi7Lp25/0ZTohb7VyW4wte5fTxBecpSvPoa83X6fdYbiLkMXf4l/QigjmoJ7ubu/rwIphP+mhLcOaZrO8ZpC51I1tkrwZn96Lx+zcuw+tf6TieVqSzjhskT1ntVvP41xj7xE5xOblb5AI5TL8E9vlevssyFMWMvdrLsyFS2THhGfFd3TFbffIHUCXBZjQQXmWNKb2ySJ5QkifQxWP1rfLdwMyDLStsuTTh+vcvizeIYYkvLN5+yrTqoV9IAjlQ1wclFiAS3cExW34GxoK61V4JTr9msxVyUI8dDmOCCp6upLDdZGOVJq+O1yx2FCU4cr68F4GiVE1y+WN3e1UlwevExEpq5iM1lrH5teOQxsk5r6h2okeDmayY3K3Kxlm2fGJ+oShKc91pw5N8w2OUp7rkyXvsV5EjG6yV+eZ51XQD7q5/gjEXCn+DR4mSXPZGLlplQRPnXdoz5VLJQ70DdBJcv2FkfmnWzyrH61/hO9qXFvaZRnuSeK+JNb87GG5CkDRYTXGYuOysPwGF2SXDyTtZfuKLFySl7pBZF43iVQK7tmOQpSRxjt0mseoLrJPHM+5K4V/ymlcdkfJeMlzkRyOOMtlr9G9y6eK1X6unTZZjgVN92gnYFsLt9EpxYGI5JcPmClcrOv7JjvNdz8dOBbZcEl77GSxdvp255GVb/Wt/pp36rHby2GoX1XhOv84pRli/j6M/Pn9iy/erJEcARdktw2b6jElzyfb742Od+V8essFeCc5+Aku9H+bWt/rW+66nEYST5/MapSxx+edpSvHlfjIlJ/k4nk1naZjJRk9yAb2djgsM1uTzBAUB7SHANIcEBwIwE1xASHADMSHANIcEBwIwEBwBoEgkOANAkEhwAoEkkOABAk0hwAIAmkeAAAE0iwQEAmkSCAwA0iQQHAGgSCQ4A0CQSHACgSSQ4AECTSHAAgCaR4AAATSLBAQCaRIIDADTp8gT35e3p9tVP5//AZurm1f3p9Rfj+MO9Pz1cHMuWc6/Q85Pqp3NfPb4Xxy7V+9Pp9d11/QdVu//I6+2bT+r7zYbxrco+fx+1UYFzWU+nd/L71Zb6C3jZNiY4Pbm6Befm7u3pszz+cFsm/5Zz91A5HrPvumss3aBcX4J797hTPEOCu5EJyGy7tUQ/fhcJ7ohrAPuonuCuZ0JsiWPLuXuoGU+fpNInk+6mpHuiu318cvo0P3eXhHKRrl22JIjAML4fHu/zJ1133K9BggOOVD/Bqe/7RbF/fSknc//UML4yy18Hzeedz02fCrtr3D2dHob944Lb3c3PZb0VEzOKY+lcaUPc6bXTz8O/Xw/JZi53vlb8dLXS85Oq/+fn932Mqu+kNMH1/5ZllbXjRl1d9npbMLWFlZTscWX2dzJOp2PG840+X7p5cNvXuFb+CnohUZ1jmc/t4/DG3vo6p2OlL0fPPWAv1RNcNwHTAX/+PEy08+vLadLJJ4l+MmWLpzh2+jxMxjSxpNeZPifx+XEsn5vbGneU4JJys0S0sDitJmMXnD6V53d1lW3Wka+n43bcbrff3zppW6SJNGujNf0tx4pMll6fa7LNs/ZdKiu8GejiTuLKjpVjr7TO8dwD9rQxweV3pvoOzZrQ+ROLOZmtfercdNLJSSiPCeKQ+9S5K2KL9qm4owRXEOMl5DWkpf3pnbhapNJEn34XlbeFWJRry9piTuzZ97I/p/OcPpXtIfdb5U2MtlSxpPuTmIck498MyKQVXNeKsbjOXh2BujYmODlw5STqF708AQ7nRHeU5iRIJorcL2ORx0dxLJ4rVI97RfKL4ikRxd4x2yI1LIR398ZxVozWd7V0Zcu2rki2Rfe5a7v0e9lnZ0F/y/aQ++XnKB5ZnnHu/LS0ph/yORI/dcoYoziCuadiAOqql+A6w5+jz3fxwcRSE2FhX/qd2m9dJ/3O2m8dF303UNde2BfFvXZfFE8B+YpLsfo0Mz8VyNeR40J22BNcl6yjumxltMX5KSj9QxzZZ9N5Tp/K9pD75eeM1ZZRYkm+W7qxkaLX49F15L+t84ED1U1w0+8C8wDPFtVs4sjfg9LP+pVJVo6aRMP+4PcfP47lc3Mb4hZJ4JwkvIWheoLLX1mZnD61y5DtoJNe3I7bdGWHddnKbIu+/+Y6LfS37FPZj3K//CyE49Q8t48vfyKziLiKfoNbqnM894A9VU9w0yKQTRDv1cS8T/+uM0/O8770DtSYRJ1uIs2vWORf8EVxLJ0rXRh38if583XWJLi5zMsX9Ty5mtw+HYkkeV6s8uPL2vFSXRx7lJtw2qK/KdELvtnfsk9lP8r98rPBbV/n3OwmKpL8nwF49ZvHTkmdO/HcA/ZyeYIDFsm7fxxu71e5wBUjwaGS5VeWON7ur3KBK0aCQ0Xi1a16VYXDDK8ceXrDS0aCAwA0iQQHAGgSCQ4A0CQSHACgSSQ4AECTSHAAgCaR4AAATSLBAQCaRIIDADSJBAcAaBIJDgDQJBIcAKBJJDgAQJNIcACAJpHgAABNIsEBAJpEggMANIkEBwBoEgkOANAkEhwAoEmXJ7gvb0+3r+5Pr78Y++B4f3oY2+zcfk+nd+qYb6WL7afTj4mHZ3nMAa6uXQLfU6zAC/SdJrgkUah918yL2/v+KH1yu33zaf7u3L/fIMntkjRk+8rPF9ol1hKV6gE0igR3KC9u7/uDOAv15zf3p5vH9/r4PTmxbCPbV36+0C6xlqhUD6BRdRLcMNFfv7mfXm+NTwPvHsWTgZqUn06v7/pzbtLFwi1zfpV245Rz3nf39vQ5Levu6fSQ7s8WbhmT8PyUvbqb6iMXOPl5qP983lvjFaVXnyP1MSw+rXntMLT9w5v+qW9q3+T4ub2NY8M2dMaHxYxPtq/8HJ07lj2fk+0zxujchkY93TYJ6mlcw66X0R7AC1cxwSUT//lpnqTdv9NkIz53CWCc6NkTQ1SmSkj94iAX0XVl6ZhyYvFPz5WLsfic1m36rBKcVZ9vQCzwOtkF7TC299SG/bH557F+w7FJO5373WlTd3woUXyyfa3P3rl9vHPCS44Nx1VJmwT1DK8h6wEgVTHBJRMtW6S6iZ5P5HyxcM4LywzOy+JzyhrvrocFTT9lBlS5yXWjGGUcS8cWihf/MulTp050A9XHxtOL+VkmjI5MGk67yPaOROWoz8G50TXluLq4TYJ6htdYqAfwwlVMcN5C3y++82sVudDMi2n2uiUsM1gQJskxxv45IciYLPPro+wVkiw3WpjCmNbEcLzsyerMaYdw8Zaf5T7xnWoXZ3wY8frxyfaVn4Nzo6f7qP9VPaPPQT3Da1j1ADA6JMGdP3eLRLdYrP3tyyrDm9jyWPldtD9awKbjkoUpKjeKUX63eOyBvDZQdXXaIVy85We5r9Mv8HaCW9kuYXyyHGv8OOfKPlbX9Ppf1jP6LONbe43gPAAHJbjzZL4/3aqFTfxOtfr3LTmx+8VC/d6V/Y4hF6n5jj18PSl+r8t+R0sXZuOJ53ys/L3RbDNZn6P19ZCvON2+kXUJF2/5eeirpKxzu43tJPoqiiETxifbV3wOz+3jlX9Qc/4sx9XFCS6oZ3gNWS8AqYMSnF78Z/3iql4/yTKMxaM7Ry4Y0yse+VeUxrX9mFJ5uQ/PeTLtyhj39X8lmZeX/p5l/xWlV5+j5fXUiT9qh3jxthLcw2Py14RuP3ec8aEsxze3r/9Zn5vHcI7Du3Ey+tRuA+uzU88V15jrASB1eYJrgXpliv3JhR0A9vGiE1z3dMVCezQSHIBjvMwEN/xvvnh6+xZIcACO8TITHACgeSQ4AECTSHAAgCaR4AAATSLBAQCaRIIDADSJBAcAaBIJDgDQJBIcAKBJJDgAQJNIcACAJpHgAABNIsEBAJpEggMANIkEBwBoEgkOANAkEhwAoEkkOABAk0hwAIAmkeAAAE0iwQEAmkSCAwA0iQQHAGjS/wF3HBuheCGFYgAAAABJRU5ErkJggg=='),
        ('transfer','TBW000002','West transfer manifest.pdf','pdf','JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GIDQgMCBSID4+ID4+IC9Db250ZW50cyA1IDAgUiA+PgplbmRvYmoKNCAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCjUgMCBvYmoKPDwgL0xlbmd0aCAyMDkgPj4Kc3RyZWFtCkJUIC9GIDIwIFRmIDQ4IDc0MCBUZCAoV2FyZWhvdXNlIHRyYW5zZmVyIG1hbmlmZXN0KSBUaiAvRiAxMiBUZiAwIC0yOCBUZCAoVHJhbnNmZXIgVEJXMDAwMDAyKSBUaiAwIC0yOCBUZCAoRnJvbTogTm9ydGggd2FyZWhvdXNlKSBUaiAwIC0yOCBUZCAoVG86IFdlc3QgY3Jvc3MtZG9jaykgVGogMCAtMjggVGQgKFNoaXBwaW5nIGNhcnRvbjogNCBwaWVjZXMpIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQwIDAwMDAwIG4gCjAwMDAwMDAzMTAgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo1NzAKJSVFT0YK')
    ) AS f(bookmark,number,name,mime,content) LOOP
        IF sample.bookmark = 'transfer' THEN
            SELECT object_ref INTO owner_ref FROM demo_stock_pack_object WHERE source_key = 'portal/3';
        ELSE
            SELECT ref$ INTO owner_ref FROM demo_stock_document WHERE code$ = sample.number;
        END IF;
        IF owner_ref IS NULL OR EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='attachment/'||sample.bookmark) THEN CONTINUE; END IF;
        attachment_ref := a_uuid_v7(attachment_type);
        INSERT INTO demo_attachment(ref$,version$,owner$,description$,file_name$,file$,created_by$,updated_by$,created_at$,updated_at$)
            VALUES(attachment_ref,0,owner_ref,sample.name,sample.name,1,actor,actor,timestamp '2025-02-11 10:00',timestamp '2025-02-11 10:00');
        INSERT INTO a_blob(owner,field_id,version,mime,data)
            VALUES(attachment_ref,1,1,CASE sample.mime WHEN 'pdf' THEN predefined_value_$('sys_mime_type.pdf$') ELSE predefined_value_$('sys_mime_type.png$') END,decode(sample.content,'base64'));
        INSERT INTO demo_stock_pack_object(source_key,object_ref) VALUES('attachment/'||sample.bookmark,attachment_ref);
    END LOOP;
END;
$attachment_samples$;


-- Give the read-only warehouse demo dates on either side of its tariff exercise.
DO $rates$
DECLARE register_id text;
BEGIN
    IF NOT EXISTS (SELECT FROM demo_feat_tariff) THEN
        INSERT INTO demo_feat_tariff (period$, warehouse$, rate$) VALUES
            (DATE '2025-01-01', predefined_value_$('demo_warehouse.north$'), 10),
            (DATE '2025-02-01', predefined_value_$('demo_warehouse.north$'), 12.5);
        SELECT id INTO STRICT register_id FROM a_type_map WHERE t_typ = 't' AND type_name = 'demo_feat_tariff';
        CALL a_call_rebuild_register_auxiliary(register_id);
    END IF;
END;
$rates$;

-- Publish through the same document posting path as the interactive form, once per sample.
DO $work_samples$
DECLARE
    ctx a_ctx;
    result a_result;
    doc demo_feat_work_entry;
    line demo_feat_work_line;
    sample record;
BEGIN
    ctx.current_user_ref := demo_work_sample_author();
    ctx.real_user_ref := ctx.current_user_ref;
    ctx.site := predefined_value_$('app_site.app$');
    result.failed := false;
    INSERT INTO app_user(ref$, description$, version$) VALUES (ctx.current_user_ref, 'Warehouse training examples', 0)
        ON CONFLICT (ref$) DO NOTHING;
    FOR sample IN SELECT * FROM (VALUES
        (1,predefined_value_$('demo_feat_entry_kind.allocation$'),'2025-01-04',predefined_value_$('demo_sku.oats$'),8), (2,predefined_value_$('demo_feat_entry_kind.policy$'),'2025-01-05',NULL,24),
        (3,predefined_value_$('demo_feat_entry_kind.work$'),'2025-01-08',predefined_value_$('demo_sku.oats$'),2), (4,predefined_value_$('demo_feat_entry_kind.work$'),'2025-01-12',predefined_value_$('demo_sku.tea$'),3),
        (5,predefined_value_$('demo_feat_entry_kind.policy$'),'2025-01-20',NULL,12)
    ) AS s(sequence,kind,day,sku,quantity) ORDER BY sequence LOOP
        IF EXISTS (SELECT FROM demo_stock_pack_object WHERE source_key='work-example/'||sample.sequence) THEN CONTINUE; END IF;
        doc := NULL;
        doc.warehouse$ := predefined_value_$('demo_warehouse.north$');
        doc.date$ := sample.day::timestamp + interval '9 hours';
        doc.kind$ := sample.kind;
        doc.posted$ := true;
        doc.target$ := 0;
        IF sample.kind=predefined_value_$('demo_feat_entry_kind.policy$') THEN
            doc.target$ := sample.quantity;
            doc.lines$ := ARRAY[]::demo_feat_work_line[];
        ELSE
            line.sku$ := sample.sku;
            line.hours$ := sample.quantity;
            line.rate$ := 25;
            doc.lines$ := ARRAY[line];
        END IF;
        CALL a_call_save_obj(ctx,result,doc);
        IF result.failed THEN RAISE EXCEPTION 'Work sample %: %',sample.sequence,result.msg; END IF;
        INSERT INTO demo_stock_pack_object(source_key,object_ref) VALUES ('work-example/'||sample.sequence,doc.ref$);
    END LOOP;
END;
$work_samples$;
