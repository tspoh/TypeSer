--<<MD
-- Trigger type: on_configuration_pre_policies
-- Trigger OnConfigurationPrePolicies: demo_stock_rules
--MD>>
-- A folder grant covers its branch. NULL selects read grants, false catalog writes, true document writes.
CREATE OR REPLACE FUNCTION demo_granted_warehouse_nodes(subject uuid, documents_requested boolean)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    WITH RECURSIVE grants AS MATERIALIZED (
        SELECT all_warehouses$, warehouses$ FROM demo_stock_access g
        WHERE ((NOT g.group$ AND g.account$ = subject) OR (g.group$ AND subject = ANY(g.members$)))
          AND (documents_requested IS NULL OR CASE WHEN documents_requested THEN g.documents$ ELSE g.catalogs$ END)
    ), branch(ref) AS (
        SELECT w.ref$ FROM demo_warehouse w WHERE EXISTS (
            SELECT FROM grants g WHERE g.all_warehouses$ OR w.ref$ = ANY(g.warehouses$))
        UNION
        SELECT w.ref$ FROM demo_warehouse w JOIN branch b ON w.parent$ = b.ref
    ) SELECT ARRAY(SELECT ref::uuid FROM branch);
$scope$;

CREATE OR REPLACE FUNCTION demo_writable_warehouses() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT w.ref$::uuid FROM demo_warehouse w
        WHERE NOT w.is_group$ AND w.ref$::uuid = ANY((SELECT demo_granted_warehouse_nodes(a_current_user_ref(), true))::uuid[]));
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouses_for(subject uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT ARRAY(SELECT w.ref$::uuid FROM demo_warehouse w
        WHERE NOT w.is_group$ AND (w.public$ OR w.ref$::uuid = ANY((SELECT demo_granted_warehouse_nodes(subject,NULL))::uuid[])));
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouses() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_visible_warehouses_for(a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouse_nodes_for(subject uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    WITH RECURSIVE nodes(ref, parent) AS (
        SELECT ref$, parent$ FROM demo_warehouse
        WHERE public$ OR ref$::uuid = ANY((SELECT demo_granted_warehouse_nodes(subject,NULL))::uuid[])
        UNION
        SELECT w.ref$, w.parent$ FROM demo_warehouse w JOIN nodes n ON w.ref$ = n.parent WHERE w.is_group$
    ) SELECT ARRAY(SELECT ref::uuid FROM nodes);
$scope$;

CREATE OR REPLACE FUNCTION demo_visible_warehouse_nodes() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_visible_warehouse_nodes_for(a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_warehouse_visible_for(warehouse_ref uuid, subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT warehouse_ref = ANY(demo_visible_warehouse_nodes_for(subject));
$scope$;

CREATE OR REPLACE FUNCTION demo_warehouse_visible(warehouse_ref uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT warehouse_ref = ANY(demo_visible_warehouse_nodes());
$scope$;

CREATE OR REPLACE FUNCTION demo_is_warehouse_perspective(subject uuid) RETURNS boolean LANGUAGE sql STABLE AS $scope$
    SELECT EXISTS (SELECT FROM a_auth_user WHERE id = subject
        AND email IN ('warehouse.west@demo.typeser.com','warehouse.east@demo.typeser.com'));
$scope$;
-- This sample author has no sign-in identity. Its posted ledger is shared by warehouse visibility.
CREATE OR REPLACE FUNCTION demo_work_sample_author() RETURNS uuid LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT '00000000-0000-4000-8000-000000010001'::uuid $$;
REVOKE ALL ON FUNCTION demo_work_sample_author() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION demo_work_sample_author() TO r1_runtime;

CREATE OR REPLACE FUNCTION demo_workspace_member(subject uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (SELECT FROM app_user WHERE ref$ = subject) AND NOT demo_is_warehouse_perspective(subject);
$scope$;
CREATE OR REPLACE FUNCTION demo_workspace_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT demo_workspace_member(a_current_user_ref());
$scope$;

CREATE OR REPLACE FUNCTION demo_stock_access_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $scope$
    SELECT EXISTS (SELECT FROM a_auth_user WHERE id=a_current_user_ref() AND dba AND email='1@localhost');
$scope$;

DO $bind$
DECLARE signature text;
BEGIN
    FOREACH signature IN ARRAY ARRAY['demo_granted_warehouse_nodes(uuid,boolean)', 'demo_writable_warehouses()', 'demo_stock_access_admin()', 'demo_visible_warehouses_for(uuid)', 'demo_visible_warehouses()',
        'demo_visible_warehouse_nodes_for(uuid)', 'demo_visible_warehouse_nodes()', 'demo_warehouse_visible_for(uuid,uuid)',
        'demo_warehouse_visible(uuid)', 'demo_is_warehouse_perspective(uuid)', 'demo_workspace_member(uuid)', 'demo_workspace_member()']
    LOOP
        EXECUTE format('ALTER FUNCTION %I.%s SET search_path = pg_catalog, %I, pg_temp',current_schema(),signature,current_schema());
    END LOOP;
END;
$bind$;
REVOKE ALL ON FUNCTION demo_writable_warehouses(), demo_granted_warehouse_nodes(uuid,boolean), demo_stock_access_admin(), demo_visible_warehouses_for(uuid),demo_visible_warehouse_nodes_for(uuid),demo_warehouse_visible_for(uuid,uuid),
    demo_is_warehouse_perspective(uuid),demo_workspace_member(uuid),demo_workspace_member(),demo_warehouse_visible(uuid),
    demo_visible_warehouse_nodes(),demo_visible_warehouses() FROM PUBLIC, r1_runtime;
GRANT EXECUTE ON FUNCTION demo_writable_warehouses(),demo_visible_warehouses(),demo_visible_warehouse_nodes(),demo_warehouse_visible(uuid),demo_workspace_member(),demo_stock_access_admin() TO r1_runtime;

CREATE OR REPLACE FUNCTION demo_stock_can_edit(user_ref uuid, documents_requested boolean)
RETURNS boolean LANGUAGE sql STABLE AS $access$
    SELECT EXISTS (
        SELECT FROM demo_stock_access
        WHERE ((NOT group$ AND account$ = user_ref) OR (group$ AND user_ref = ANY(members$)))
          AND CASE WHEN documents_requested THEN documents$ ELSE catalogs$ END
    );
$access$;

CREATE OR REPLACE FUNCTION demo_stock_period_closed(document_ref uuid, document_date timestamp, source_ref uuid, destination_ref uuid)
RETURNS boolean LANGUAGE sql STABLE AS $rule$
    SELECT EXISTS (
        SELECT FROM demo_stock_document
        WHERE kind$ = predefined_value_$('demo_stock_kind.audit$') AND posted$ AND ref$ <> document_ref
          AND date$ > document_date AND warehouse$ IN (source_ref, destination_ref)
    );
$rule$;

CREATE OR REPLACE FUNCTION demo_attachment_owner_write_error(subject uuid, owner_ref uuid)
RETURNS text LANGUAGE plpgsql STABLE AS $access$
DECLARE doc demo_stock_document; writable uuid[];
BEGIN
    SELECT * INTO doc FROM demo_stock_document WHERE ref$ = owner_ref;
    IF FOUND THEN
        writable := demo_granted_warehouse_nodes(subject, true);
        IF NOT demo_stock_can_edit(subject,true) OR NOT (doc.warehouse$ = ANY(writable)) OR
            (doc.kind$ = predefined_value_$('demo_stock_kind.transfer$') AND NOT (doc.destination$ = ANY(writable))) THEN
            RETURN 'Warehouse document write permission is required for the selected warehouses.';
        END IF;
        IF doc.posted$ AND doc.kind$ <> predefined_value_$('demo_stock_kind.minimum$') AND
            demo_stock_period_closed(doc.ref$,doc.date$,doc.warehouse$,doc.destination$) THEN
            RETURN 'A later posted inventory has closed this warehouse for that date.';
        END IF;
        RETURN NULL;
    END IF;
    IF EXISTS (SELECT FROM demo_sku WHERE ref$ = owner_ref AND NOT is_group$) THEN
        IF demo_stock_can_edit(subject,false) THEN RETURN NULL; END IF;
        RETURN 'Warehouse catalog write permission is required.';
    END IF;
    RETURN 'Choose an existing warehouse document or SKU.';
END;
$access$;
REVOKE ALL ON FUNCTION demo_attachment_owner_write_error(uuid,uuid) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION demo_can_edit_requests(user_ref uuid)
RETURNS boolean LANGUAGE sql STABLE AS $access$
    SELECT EXISTS (SELECT FROM demo_request_permission WHERE user$::uuid = user_ref AND can_edit_requests$);
$access$;

CREATE OR REPLACE FUNCTION demo_can_manage_stock_access(ctx a_ctx) RETURNS boolean LANGUAGE sql STABLE AS $access$
    SELECT ctx.real_user_ref = ctx.current_user_ref AND EXISTS (
        SELECT FROM a_auth_user WHERE id=ctx.current_user_ref AND dba AND email='1@localhost');
$access$;

CREATE OR REPLACE FUNCTION on_resolve_capabilities(ctx a_ctx, defaults jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $policy$
DECLARE
    catalogs boolean := demo_stock_can_edit(ctx.current_user_ref,false);
    documents boolean := demo_stock_can_edit(ctx.current_user_ref,true);
    requests boolean := demo_can_edit_requests(ctx.current_user_ref);
    permissions boolean := demo_can_manage_stock_access(ctx);
    allowed jsonb;
BEGIN
    SELECT coalesce(jsonb_object_agg(t.key, CASE WHEN CASE
        WHEN 'event_demo_stock_catalog_write' = ANY(m.before_write) OR m.type_name='demo_sku_value' THEN catalogs
        WHEN m.type_name IN ('demo_stock_document','demo_feat_tariff') THEN documents
        WHEN m.type_name='demo_attachment' THEN documents OR catalogs
        WHEN m.type_name='demo_stock_access' THEN permissions
        WHEN m.type_name='demo_request' THEN requests
        WHEN m.typ='md_enum' OR m.type_name='demo_request_permission' THEN false
        WHEN m.type_name IN ('demo_feature_ticket','demo_practice_settings','demo_feat_work_entry') THEN demo_workspace_member(ctx.current_user_ref)
        ELSE true END THEN t.value::int ELSE t.value::int & 1 END),'{}')
        INTO allowed FROM jsonb_each_text(defaults->'types') t JOIN a_type_map m
        ON m.id='1'||a_www_type_suffix_from_code(t.key::int);
    defaults := jsonb_set(defaults,'{types}',allowed);
    defaults := defaults || jsonb_build_object('object_types',(SELECT jsonb_agg(('x'||right(id,4))::bit(16)::int)
        FROM a_type_map WHERE type_name IN ('demo_stock_document','demo_request','demo_attachment','demo_feat_work_entry') AND t_typ='t'));
    -- The hosted admission policy also restricts the reference-tools endpoint for public visitors.
    IF a_runtime_write_refusal(ctx) IS NOT NULL THEN
        defaults := jsonb_set(defaults,'{system}',to_jsonb((defaults->>'system')::int & ~4));
    END IF;
    RETURN defaults;
END $policy$;

CREATE OR REPLACE FUNCTION on_resolve_object_capabilities(ctx a_ctx, type_name text, object_ref uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $policy$
DECLARE
    doc demo_stock_document;
    writable uuid[];
    reason text;
BEGIN
    IF type_name='demo_stock_document' THEN
        SELECT * INTO STRICT doc FROM demo_stock_document WHERE ref$=object_ref;
        writable := demo_granted_warehouse_nodes(ctx.current_user_ref,true);
        IF NOT (doc.warehouse$ = ANY(writable)) OR
            (doc.kind$ = predefined_value_$('demo_stock_kind.transfer$') AND NOT (doc.destination$ = ANY(writable))) THEN
            RETURN jsonb_build_object('mask',3,'reason','Warehouse document write permission is required for the selected warehouses.');
        END IF;
        IF doc.kind$ <> predefined_value_$('demo_stock_kind.minimum$') AND demo_stock_period_closed(doc.ref$,doc.date$,doc.warehouse$,doc.destination$) THEN
            IF doc.posted$ THEN RETURN jsonb_build_object('mask',3,'reason','A later posted inventory has closed this warehouse for that date.'); END IF;
            RETURN jsonb_build_object('mask',127 & ~32,'reason','A later posted inventory prevents posting on this date.');
        END IF;
        IF doc.posted$ THEN RETURN jsonb_build_object('mask',127 & ~16,'reason','Cancel posting before deleting this document.'); END IF;
    ELSIF type_name='demo_feat_work_entry' THEN
        IF NOT EXISTS (SELECT FROM demo_feat_work_entry WHERE ref$=object_ref
            AND author$=ctx.current_user_ref AND author$<>demo_work_sample_author()
            AND demo_workspace_member(ctx.current_user_ref)) THEN
            RETURN jsonb_build_object('mask',3,'reason','Only the author may change a work entry. Sample entries are read-only.');
        END IF;
    ELSIF type_name='demo_attachment' THEN
        SELECT demo_attachment_owner_write_error(ctx.current_user_ref,a.owner$) INTO STRICT reason
            FROM demo_attachment a WHERE a.ref$=object_ref;
        IF reason IS NOT NULL THEN RETURN jsonb_build_object('mask',3,'reason',reason); END IF;
    ELSIF type_name='demo_request' AND EXISTS (SELECT FROM demo_request WHERE ref$=object_ref AND
        requested_by$ IS DISTINCT FROM ctx.current_user_ref) THEN
        RETURN jsonb_build_object('mask',3,'reason','Only the requester may edit this request.');
    END IF;
    IF type_name IN ('demo_stock_document','demo_request','demo_attachment','demo_feat_work_entry') THEN RETURN jsonb_build_object('mask',127); END IF;
    RETURN NULL;
END $policy$;

-- Remove obsolete notification triggers when upgrading an existing publication.
DROP TRIGGER IF EXISTS demo_stock_access_changed ON demo_stock_access;
DROP TRIGGER IF EXISTS demo_request_permission_changed ON demo_request_permission;
DROP TRIGGER IF EXISTS demo_stock_period_changed ON demo_stock_document;
DROP FUNCTION IF EXISTS demo_permissions_changed(),demo_stock_period_changed();

-- Private bookmarks for the optional loader. Configuration publication preserves them.
CREATE TABLE IF NOT EXISTS demo_stock_pack_progress (
    singleton boolean PRIMARY KEY CHECK (singleton),
    small_kinds integer NOT NULL DEFAULT 0,
    large_kinds integer NOT NULL DEFAULT 0,
    documents integer NOT NULL DEFAULT 0,
    start_date timestamp NOT NULL
);
-- The separate bookmark starts at zero on databases that already have all movement documents.
ALTER TABLE demo_stock_pack_progress ADD COLUMN IF NOT EXISTS minimum_documents integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS demo_stock_pack_object (
    source_key text PRIMARY KEY,
    object_ref uuid NOT NULL UNIQUE
);
REVOKE ALL ON demo_stock_pack_progress, demo_stock_pack_object FROM PUBLIC, r1_runtime;

-- A range has three merchandise families, four variants, five sizes and three labels.
-- Family, variant and size each describe a real, individually editable SKU characteristic.
CREATE OR REPLACE FUNCTION demo_stock_pack_ranges()
RETURNS TABLE(kind_no integer, department text, section text, existing_kind text,
    family_property text, families text[], family_values text[], variant_property text, variants text[],
    size_property text, sizes integer[], unit text, brands text[])
LANGUAGE sql IMMUTABLE AS $ranges$
    VALUES
    (1, 'Food & drink', 'Baking ingredients', 'ingredient',
     'Grain', ARRAY['Wheat flour','Rye flour','Spelt flour'], ARRAY['Wheat','Rye','Spelt'],
     'Milling grade', ARRAY['Fine wholemeal','Coarse wholemeal','Stoneground white','Sifted brown'],
     'Net weight (g)', ARRAY[500,750,1000,2000,5000], 'g', ARRAY['Millbrook','Old Silo','Fieldgate']),
    (2, 'Food & drink', 'Fruit preserves', 'product',
     'Fruit', ARRAY['Apricot preserve','Strawberry preserve','Plum preserve'], ARRAY['Apricot','Strawberry','Plum'],
     'Recipe', ARRAY['Classic','Reduced sugar','With vanilla','With ginger'],
     'Net weight (g)', ARRAY[125,200,250,340,450], 'g', ARRAY['Orchard Lane','Bramble Hill','Hazel Grove']),
    (3, 'Packaging & dispatch', 'Shipping cartons', 'material',
     'Board construction', ARRAY['Postal carton','Shipping carton','Transit carton'], ARRAY['E-flute corrugated','B-flute corrugated','Double-wall corrugated'],
     'Internal dimensions (mm)', ARRAY['200 × 150 × 100','300 × 200 × 150','400 × 300 × 200','450 × 350 × 250'],
     'Rated payload (kg)', ARRAY[1,2,3,4,5], 'kg load', ARRAY['Parcel Works','Boxcraft','Foldwell']),
    (4, 'Home & kitchen', 'Kitchen utensils', 'good',
     'Utensil type', ARRAY['Mixing spoon','Slotted turner','Serving fork'], ARRAY['Spoon','Turner','Fork'],
     'Utensil material', ARRAY['Beech','Olive wood','Bamboo','Acacia'],
     'Utensil length (cm)', ARRAY[22,25,28,30,32], 'cm', ARRAY['Tablefolk','Kitchen Elm','Oak Pantry']),
    (5, 'Food & drink', 'Roasted coffee', NULL,
     'Country of origin', ARRAY['Colombian coffee beans','Brazilian coffee beans','Guatemalan coffee beans'], ARRAY['Colombia','Brazil','Guatemala'],
     'Roast level', ARRAY['Light','Medium','Medium-dark','Dark'],
     'Net weight (g)', ARRAY[125,250,340,500,1000], 'g', ARRAY['Pier Roasters','Juniper Coffee','Daybreak']),
    (6, 'Food & drink', 'Dried pasta', NULL,
     'Pasta shape', ARRAY['Penne','Fusilli','Spaghetti'], ARRAY['Penne','Fusilli','Spaghetti'],
     'Main ingredient', ARRAY['Durum wheat','Whole durum wheat','Red lentil','Brown rice'],
     'Net weight (g)', ARRAY[250,375,500,750,1000], 'g', ARRAY['Casa Riva','Ponte Alto','Terra Pasta']),
    (7, 'Food & drink', 'Loose-leaf tea', NULL,
     'Tea style', ARRAY['Sencha green tea','Assam black tea','White peony tea'], ARRAY['Green','Black','White'],
     'Tea blend', ARRAY['Unflavoured','With peach','With bergamot','With rose petals'],
     'Net weight (g)', ARRAY[50,75,100,200,250], 'g', ARRAY['Leaf House','Cedar Tea','Cloud Garden']),
    (8, 'Home & kitchen', 'Drinkware', NULL,
     'Vessel type', ARRAY['Coffee mug','Tea cup','Tumbler'], ARRAY['Mug','Cup','Tumbler'],
     'Glaze colour', ARRAY['Chalk white','Deep blue','Sage green','Terracotta'],
     'Capacity (ml)', ARRAY[180,220,250,300,350], 'ml', ARRAY['Clay Studio','Stillwater','North Kiln']),
    (9, 'Home & kitchen', 'Food containers', NULL,
     'Container material', ARRAY['Glass food box','Steel food box','Polypropylene food box'], ARRAY['Borosilicate glass','Stainless steel','Polypropylene'],
     'Lid colour', ARRAY['Slate','Sage','Navy','Sand'],
     'Capacity (ml)', ARRAY[350,500,750,1000,1500], 'ml', ARRAY['Pantry Mate','Freshnest','Linden Home']),
    (10, 'Home & kitchen', 'Cotton towels', NULL,
     'Weave', ARRAY['Waffle towel','Terry towel','Herringbone towel'], ARRAY['Waffle','Terry loop','Herringbone'],
     'Textile colour', ARRAY['Natural','Graphite','Sea blue','Moss'],
     'Fabric weight (g/m²)', ARRAY[300,350,400,450,500], 'g/m²', ARRAY['Loom & Reed','Cotton Row','River Loom']),
    (11, 'Office & electronics', 'Charging cables', NULL,
     'Connector pair', ARRAY['USB-C charging cable','USB-A charging cable','Lightning charging cable'], ARRAY['USB-C to USB-C','USB-A to USB-C','USB-A to Lightning'],
     'Jacket material', ARRAY['Braided nylon','Soft silicone','Woven PET','Smooth TPE'],
     'Cable length (cm)', ARRAY[50,100,150,200,300], 'cm', ARRAY['Signal Bay','Wireline','Voltway']),
    (12, 'Office & electronics', 'Notebooks', NULL,
     'Page format', ARRAY['A4 notebook','A5 notebook','A6 notebook'], ARRAY['A4','A5','A6'],
     'Ruling', ARRAY['Lined','Squared','Dotted','Plain'],
     'Page count', ARRAY[48,64,80,96,128], 'pages', ARRAY['Paper Finch','Field Notes Co','Ink Garden']),
    (13, 'Office & electronics', 'Filing supplies', NULL,
     'Binder format', ARRAY['A4 ring binder','A5 ring binder','Letter ring binder'], ARRAY['A4','A5','US Letter'],
     'Cover colour', ARRAY['Black','Burgundy','Forest green','Navy'],
     'Spine width (mm)', ARRAY[20,25,32,40,50], 'mm spine', ARRAY['Ledger Lane','Deskline','Paper Wharf']),
    (14, 'Office & electronics', 'Computer accessories', NULL,
     'Surface material', ARRAY['Felt desk mat','Cork desk mat','Rubber desk mat'], ARRAY['Wool felt','Natural cork','Natural rubber'],
     'Edge finish', ARRAY['Rounded','Straight cut','Bevelled','Contrast stitched'],
     'Mat width (cm)', ARRAY[35,45,60,70,80], 'cm wide', ARRAY['Desk Grove','Worktop','Studio Grid']),
    (15, 'Packaging & dispatch', 'Packing tape', NULL,
     'Tape backing', ARRAY['Kraft packing tape','Polypropylene packing tape','PVC packing tape'], ARRAY['Kraft paper','Polypropylene','PVC'],
     'Print', ARRAY['Unprinted','Fragile','Handle with care','This way up'],
     'Tape width (mm)', ARRAY[25,38,48,50,75], 'mm', ARRAY['Packline','Sealwell','Dispatch Works']),
    (16, 'Packaging & dispatch', 'Mailing envelopes', NULL,
     'Envelope construction', ARRAY['Kraft mailer','Padded mailer','Board-backed mailer'], ARRAY['Kraft paper','Paper cushioning','Rigid board back'],
     'Envelope format', ARRAY['C6','C5','C4','DL'],
     'Units per case', ARRAY[10,25,50,100,200], 'per case', ARRAY['Postmark','Letter Mill','Mailcraft']),
    (17, 'Workshop & garden', 'Metric fasteners', NULL,
     'Thread diameter', ARRAY['M4 machine screw','M5 machine screw','M6 machine screw'], ARRAY['M4','M5','M6'],
     'Head profile', ARRAY['Pan head','Button head','Socket cap','Countersunk'],
     'Screw length (mm)', ARRAY[10,16,20,25,30], 'mm', ARRAY['Anchor Forge','Bolt House','Metric Works']),
    (18, 'Workshop & garden', 'Abrasives', NULL,
     'Abrasive mineral', ARRAY['Aluminium oxide sheet','Silicon carbide sheet','Garnet sanding sheet'], ARRAY['Aluminium oxide','Silicon carbide','Garnet'],
     'Sheet format (mm)', ARRAY['93 × 230','115 × 140','140 × 230','230 × 280'],
     'FEPA grit (P)', ARRAY[80,100,120,150,180], 'grit', ARRAY['Benchcraft','True Grit','Workshop Lane']),
    (19, 'Workshop & garden', 'Plant pots', NULL,
     'Pot material', ARRAY['Terracotta pot','Ceramic pot','Recycled plastic pot'], ARRAY['Terracotta','Glazed ceramic','Recycled polypropylene'],
     'Pot profile', ARRAY['Cylinder','Tapered','Low bowl','Square'],
     'Rim width (cm)', ARRAY[10,12,15,18,22], 'cm', ARRAY['Fern Yard','Greenhouse Row','Root & Co']),
    (20, 'Workshop & garden', 'Paint brushes', NULL,
     'Bristle material', ARRAY['Nylon paint brush','Polyester paint brush','Natural bristle brush'], ARRAY['Nylon','Polyester','Hog bristle'],
     'Brush cut', ARRAY['Flat','Angled','Oval','Chisel'],
     'Brush width (mm)', ARRAY[20,25,38,50,63], 'mm', ARRAY['Colour Mill','Brushwright','North Studio']);
$ranges$;
