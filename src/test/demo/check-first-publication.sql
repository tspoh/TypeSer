-- Verify the initial Warehouse samples in a freshly published demo.
BEGIN READ ONLY;
SET LOCAL search_path = demo_typeser, pg_temp;
DO $seed$
BEGIN
    IF NOT EXISTS (SELECT FROM demo_sku s JOIN demo_sku_kind_property k ON k.owner$=s.kind$
        JOIN demo_sku_value v ON v.sku$=s.ref$ AND v.property$=k.property$
        WHERE s.predefined_name$='oats$' AND k.predefined_name$='ingredient_life$') THEN
        RAISE EXCEPTION 'The ingredient SKU needs its persisted shelf life';
    END IF;
    IF (SELECT count(*) FROM demo_stock_pack_object seed JOIN demo_attachment a ON a.ref$=seed.object_ref
        JOIN a_blob b ON b.owner=a.ref$ AND b.version=a.file$
        WHERE seed.source_key IN ('attachment/receipt','attachment/audit','attachment/transfer')
          AND (EXISTS (SELECT FROM demo_purchase_receipt d WHERE d.ref$=a.owner$)
               OR EXISTS (SELECT FROM demo_warehouse_audit d WHERE d.ref$=a.owner$)
               OR EXISTS (SELECT FROM demo_stock_transfer d WHERE d.ref$=a.owner$))
          AND octet_length(b.data)>100 AND (substring(b.data for 4)=decode('25504446','hex') OR substring(b.data for 8)=decode('89504e470d0a1a0a','hex'))) <> 3 THEN
        RAISE EXCEPTION 'The three warehouse samples require an owner and a readable PDF or PNG';
    END IF;
    IF EXISTS (SELECT FROM a_type_map WHERE type_name ~ '^demo_(project|epic|issue)($|_)') OR
       EXISTS (SELECT FROM demo_request WHERE description$ LIKE 'Gallery QA%') OR
       EXISTS (SELECT FROM demo_feature_ticket WHERE description$ LIKE 'Gallery QA%') THEN
        RAISE EXCEPTION 'Unexpected data or retired metadata in the clean demo';
    END IF;
END $seed$;

-- Check the names in the narrow Box item picker without loading either pack.
DO $sku_names$
BEGIN
    IF NOT (
        WITH small AS (
            SELECT s.* FROM generate_series(1, 20) k CROSS JOIN LATERAL demo_stock_pack_skus(k, false) s
        ), expanded AS (
            SELECT s.* FROM generate_series(1, 20) k CROSS JOIN LATERAL demo_stock_pack_skus(k, true) s
        )
        SELECT count(*) = 3600 AND count(DISTINCT sku_number) = 3600
            AND min(sku_number) = 1 AND max(sku_number) = 3600
            AND count(DISTINCT left(lower(item_name), 17)) = 3600 AND max(length(item_name)) <= 23
            AND (SELECT count(*) FROM small) = 60
            AND NOT EXISTS (TABLE small EXCEPT ALL SELECT * FROM expanded WHERE sku_number <= 60)
        FROM expanded
    ) THEN
        RAISE EXCEPTION 'Expected 3,600 short, distinguishable SKU names and the same first 60 SKUs in both packs';
    END IF;
END $sku_names$;
ROLLBACK;
