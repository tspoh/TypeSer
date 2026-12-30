-- Publication-only helpers. Index expressions contain pg_catalog primitives,
-- not these helpers, so reinstalling the runtime does not drop valid indexes.
-- Flatten owners and fields before joining their target types. A lateral
-- join to the entire type array inside the field scan can reread spilled
-- metadata once per owner. Keep missing targets for the validation errors.
CREATE OR REPLACE FUNCTION a_conf_validation_fields(in_types jsonb)
RETURNS TABLE(owner_id text, owner_name text, owner_kind text, owner_storage text,
              body jsonb, target_id text, target_kind text, target_storage text, base text)
LANGUAGE sql IMMUTABLE AS $fields$
    WITH fields AS MATERIALIZED (
        SELECT t.id, t.new_name, t.typ, t.t_typ, f.value
        FROM jsonb_to_recordset(in_types) t(id text, new_name text, typ text, t_typ text, attributes jsonb)
        CROSS JOIN LATERAL jsonb_array_elements(t.attributes) f
    )
    SELECT f.id, f.new_name, f.typ, f.t_typ, f.value, target.id, target.typ, target.t_typ, target.new_base
    FROM fields f
    LEFT JOIN jsonb_to_recordset(in_types) target(id text, typ text, t_typ text, new_base text)
        ON target.id = f.value ->> 'new_type'
$fields$;
REVOKE ALL ON FUNCTION a_conf_validation_fields(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_conf_validate_standard_fields(in_types jsonb) RETURNS void AS $$
DECLARE
    missing_field record;
BEGIN
    IF EXISTS (
        SELECT FROM a_conf_validation_fields(in_types) f
        WHERE f.owner_storage = 't' AND f.body ->> 'id' IN ('-2','-3') AND f.base = 'uuid'
          AND f.target_kind = 'md_string'
    ) THEN RAISE EXCEPTION 'sys_uuid is unavailable for standard code$ and description$ fields'; END IF;
    FOR missing_field IN
        SELECT t.body ->> 'new_name' AS owner_name, required.field_name, required.field_id
        FROM jsonb_array_elements(in_types) t(body)
        CROSS JOIN (VALUES
            ('md_catalog', 'description$', '-2'),
            ('md_exchange_plan', 'description$', '-2'),
            ('md_exchange_plan', 'code$', '-3'),
            ('md_exchange_plan', 'is_deleted$', '-9'),
            ('md_exchange_plan', 'sent_no$', '-20'),
            ('md_exchange_plan', 'received_no$', '-21'),
            ('md_exchange_plan', 'exchange_date$', '-22'),
            ('md_characteristic_type_plan', 'description$', '-2'),
            ('md_chart_of_accounts', 'code$', '-3'),
            ('md_chart_of_accounts', 'description$', '-2'),
            ('md_enum', 'description$', '-2'),
            ('md_document', 'code$', '-3'),
            ('md_document', 'date$', '-4')
        ) required(owner_kind, field_name, field_id)
        WHERE t.body ->> 't_typ' = 't' AND t.body ->> 'typ' = required.owner_kind
          AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(t.body -> 'attributes') f(body)
              WHERE f.body ->> 'new_name' = required.field_name
                AND f.body ->> 'id' = required.field_id
          )
    LOOP
        RAISE EXCEPTION '%.%: missing required standard field with id %',
            missing_field.owner_name, missing_field.field_name, missing_field.field_id;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION a_conf_validate_representation(in_types jsonb) RETURNS void AS $$
DECLARE
    invalid_field record;
    oversized boolean;
BEGIN
    -- Preserve existing enum captions before narrowing their representation domain.
    -- An explicit varchar cast can truncate, so refuse before restructuring starts.
    FOR invalid_field IN
        SELECT tm.type_name, fm.field_name,
            substring(f.base FROM '^varchar\(([0-9]+)\)$')::integer AS max_length
        FROM a_conf_validation_fields(in_types) f
        JOIN a_type_map tm ON tm.id = f.owner_id AND tm.pg_object_kind = 'table'
        JOIN a_type_field_map fm ON fm.owner_id = tm.id AND fm.field_id = '-2'
        WHERE f.owner_kind = 'md_enum' AND f.body ->> 'id' = '-2'
          AND f.base ~ '^varchar\([0-9]+\)$'
          -- A physical varchar domain of the requested width already bounds
          -- every caption. Avoid opening the heap and its indexes for a scan.
          -- Keep the data check for narrowing, inheritance and unknown storage.
          AND NOT EXISTS (
              SELECT FROM pg_class c
              JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = fm.field_name AND NOT a.attisdropped
              JOIN pg_type d ON d.oid = a.atttypid AND d.typtype = 'd'
              WHERE c.oid = tm.class_oid AND c.relnamespace = current_schema()::regnamespace
                AND c.relname = tm.type_name AND c.relkind = 'r' AND NOT c.relhassubclass
                AND d.typbasetype = 'pg_catalog.varchar'::regtype
                AND format_type(d.typbasetype, d.typtypmod) = replace(f.base, 'varchar(', 'character varying(')
          )
    LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE length(%I::text) > $1)',
            current_schema(), invalid_field.type_name, invalid_field.field_name)
            INTO oversized USING invalid_field.max_length;
        IF oversized THEN
            RAISE EXCEPTION '%.% exceeds the new caption length %; resolve explicitly before publication',
                invalid_field.type_name, invalid_field.field_name, invalid_field.max_length;
        END IF;
    END LOOP;
    FOR invalid_field IN
        WITH fields AS (
            SELECT f.owner_name, f.body ->> 'new_name' AS field_name,
                f.body ->> 'typ' AS role, f.target_kind AS value_type,
                f.base
            FROM a_conf_validation_fields(in_types) f
            WHERE (f.body ->> 'id') IS DISTINCT FROM '-1' AND coalesce((f.body ->> 'included_in_representation')::boolean,
                f.owner_kind IN ('md_catalog','md_exchange_plan') AND f.body ->> 'new_name' = 'description$' OR
                f.owner_kind = 'md_document' AND f.body ->> 'new_name' IN ('code$', 'date$'))
        ) SELECT * FROM fields
    LOOP
        IF NOT coalesce(invalid_field.role IN ('a','s') AND invalid_field.value_type IN
            ('md_string','md_number','md_boolean','md_temporal'), false) THEN
            RAISE EXCEPTION '%.%: scalar-only representation requires an ordinary String, Number, Boolean or Temporal field; role %, value type %',
                invalid_field.owner_name, invalid_field.field_name, invalid_field.role, invalid_field.value_type;
        END IF;
        IF invalid_field.value_type = 'md_string' AND invalid_field.base IS DISTINCT FROM 'uuid' AND NOT coalesce(
            substring(invalid_field.base FROM '^varchar\(([0-9]+)\)$')::integer BETWEEN 1 AND 1024, false) THEN
            RAISE EXCEPTION '%.%: representation string must have length between 1 and 1024; found %',
                invalid_field.owner_name, invalid_field.field_name, invalid_field.base;
        END IF;
    END LOOP;
    FOR invalid_field IN
        SELECT f.owner_name, f.body ->> 'new_name' AS field_name
        FROM a_conf_validation_fields(in_types) f
        WHERE coalesce(nullif(f.body ->> 'indexing',''),'Auto') NOT IN ('Auto','No','Yes','WithAdditionalOrdering')
           OR f.body ->> 'indexing' IN ('Yes','WithAdditionalOrdering') AND (
               f.owner_storage <> 't' OR f.body ->> 'id' = '-1' OR f.body ->> 'typ' IN ('t','q','e') OR
               NOT coalesce(f.target_storage IN ('f','u') OR f.target_kind IN
                   ('md_boolean','md_number','md_string','md_temporal','md_scalar_ref_union','md_shared_scalar'), false) OR
               f.target_kind = 'md_shared_scalar' AND (f.body ->> 'indexing' <> 'Yes' OR
                   NOT EXISTS (SELECT FROM a_solution_scalar s WHERE s.type_id = f.target_id AND s.index_method IS NOT NULL)) OR
               f.target_kind = 'md_string' AND f.base IS DISTINCT FROM 'uuid' AND NOT coalesce(
                   substring(f.base FROM '^varchar\(([0-9]+)\)$')::integer * 12 + 48 <=
                   least(2400,current_setting('block_size')::integer/3-256), false))
    LOOP
        RAISE EXCEPTION '%.%: invalid or unavailable field indexing', invalid_field.owner_name, invalid_field.field_name;
    END LOOP;
    FOR invalid_field IN
        WITH fields AS (
            SELECT f.owner_name, f.body ->> 'new_name' AS field_name,
                CASE f.target_kind
                    WHEN 'md_string' THEN CASE WHEN f.base = 'uuid' THEN 24
                        ELSE substring(f.base FROM '^varchar\(([0-9]+)\)$')::integer * 12 + 16 END
                    WHEN 'md_boolean' THEN 9
                    WHEN 'md_temporal' THEN 16
                    WHEN 'md_number' THEN CASE WHEN f.base = 'integer' THEN 12
                        ELSE ((substring(f.base FROM '^numeric\(([0-9]+),')::integer + 3) / 4) * 2 + 16 END
                END AS bytes
            FROM a_conf_validation_fields(in_types) f
            WHERE f.target_id IS NOT NULL AND (f.body ->> 'id') IS DISTINCT FROM '-1' AND coalesce((f.body ->> 'included_in_representation')::boolean,
                f.owner_kind IN ('md_catalog','md_exchange_plan') AND f.body ->> 'new_name' = 'description$' OR
                f.owner_kind = 'md_document' AND f.body ->> 'new_name' IN ('code$', 'date$'))
        ) SELECT owner_name, 16 + sum(bytes + 16) AS bytes, 1 + 2 * count(*) AS keys
          FROM fields GROUP BY owner_name
          HAVING bool_or(bytes IS NULL) OR 16 + sum(bytes + 16) > least(2400,current_setting('block_size')::integer/3-256)
              OR 1 + 2 * count(*) > 32
    LOOP
        RAISE EXCEPTION '%: representation index maximum is % bytes / % keys; allowed % bytes / 32 keys',
            invalid_field.owner_name, invalid_field.bytes, invalid_field.keys,
            least(2400,current_setting('block_size')::integer/3-256);
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Conservative upper bound, independent of current data/compression. Unicode
-- uppercasing can expand a character; never assume one character is one byte.
CREATE OR REPLACE FUNCTION a_conf_representation_key_bytes(in_type text) RETURNS integer AS $$
DECLARE
    type_oid oid;
    base_oid oid;
    modifier integer := -1;
    current_modifier integer;
    fixed_size integer;
BEGIN
    SELECT tm.type_oid INTO type_oid FROM a_type_map tm WHERE tm.id = in_type;
    LOOP
        SELECT t.typbasetype, t.typtypmod, t.typlen INTO base_oid, current_modifier, fixed_size
          FROM pg_type t WHERE t.oid = type_oid;
        IF modifier < 0 THEN modifier := current_modifier; END IF;
        EXIT WHEN base_oid = 0 OR base_oid IS NULL;
        type_oid := base_oid;
    END LOOP;
    IF fixed_size > 0 THEN RETURN fixed_size + 8; END IF;
    IF type_oid IN ('varchar'::regtype, 'bpchar'::regtype) AND modifier > 4 THEN
        RETURN (modifier - 4) * 12 + 16;
    END IF;
    IF type_oid = 'numeric'::regtype AND modifier >= 4 THEN
        RETURN (((modifier - 4) >> 16) + 3) / 4 * 2 + 16;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- Use one planner both for pre-commit validation and for rebuilding a batch
-- from published metadata. Only ordinary lookup/sort indexes may be delayed.
CREATE OR REPLACE FUNCTION a_conf_representation_specs(in_tables text[]) RETURNS jsonb[] AS $$
DECLARE
    owner record;
    field record;
    value_plan jsonb;
    keys jsonb;
    key jsonb;
    extra jsonb;
    -- Append each specification once without rebuilding a growing JSON array.
    specs jsonb[] := '{}';
    family text;
    key_type text;
    index_mode text;
    is_representation boolean;
    family_union boolean;
    key_bytes integer;
    total_bytes integer;
    key_count integer;
    -- Leave room for tuple headers, alignment and the final UUID identity.
    max_bytes integer := current_setting('block_size')::integer / 3 - 256;
    key_sql text;
    choice_sql text;
    native_order boolean;
BEGIN
    FOR field IN
        SELECT f.owner_id, f.owner_name, f.field_id, f.field_name, s.index_method
        FROM a_type_field_map f JOIN a_solution_scalar s ON s.type_id = f.field_type_id
        WHERE in_tables IS NULL AND f.owner_t_typ = 't' AND f.indexing = 'Yes' AND f.field_type_typ::text = 'md_shared_scalar'
        ORDER BY f.owner_id, f.attnum
    LOOP
        specs := array_append(specs, jsonb_build_object(
            'name', 'a_repr_' || field.owner_id || '_' || field.field_id || '_native',
            'table', field.owner_name, 'method', quote_ident(field.index_method), 'keys', quote_ident(field.field_name)));
    END LOOP;
    -- Accounting registers use recorder and line instead of a persistent object reference.
    FOR field IN
        SELECT f.*, EXISTS (SELECT FROM a_type_field_map pa
            WHERE pa.owner_id=f.owner_id AND pa.field_id='-23') AS has_adjustment
        FROM a_type_field_map f
        WHERE in_tables IS NULL AND f.owner_typ='md_accounting_register' AND f.indexing IN ('Yes','WithAdditionalOrdering')
        ORDER BY f.owner_id,f.attnum
    LOOP
        key_bytes := a_conf_representation_key_bytes(field.field_type_id);
        IF field.field_typ NOT IN ('a','d') OR field.field_type_typ::text = 'md_shared_scalar'
            OR key_bytes IS NULL OR key_bytes + (CASE WHEN field.indexing='WithAdditionalOrdering' THEN 80 ELSE 32 END)
                > least(2400,max_bytes) THEN
            RAISE EXCEPTION '%.%: invalid accounting index field or declared size',field.owner_name,field.field_name;
        END IF;
        key_sql := quote_ident(field.field_name);
        IF field.indexing='WithAdditionalOrdering' THEN
            key_sql := key_sql || ',"period$",' ||
                CASE WHEN field.has_adjustment THEN '"period_adjustment$", ' ELSE '' END || '"recorder$","rn$"';
        END IF;
        specs := array_append(specs, jsonb_build_object(
            'name', 'a_repr_' || field.owner_id || '_' || field.field_id || '_accounting',
            'table', field.owner_name, 'method', 'btree', 'keys', key_sql));
    END LOOP;
    FOR owner IN
        SELECT tm.id, tm.type_name, tm.class_oid, ref.field_name AS ref_name,
               CASE WHEN tm.typ IN ('md_catalog','md_document','md_enum') AND left(tm.type_name,2) <> 'a_'
                    THEN tm.class_oid END AS batch_oid
          FROM a_type_map tm JOIN a_type_field_map ref ON ref.owner_id = tm.id AND ref.field_id = '-1'
         WHERE tm.t_typ = 't' AND (in_tables IS NULL OR tm.type_name = ANY(in_tables)) ORDER BY tm.id
    LOOP
        keys := '[]';
        FOR field IN
            SELECT fm.* FROM a_type_field_map fm WHERE fm.owner_id = owner.id AND fm.field_id <> '-1'
            ORDER BY coalesce(fm.included_in_representation,
                fm.owner_typ IN ('md_catalog','md_exchange_plan') AND fm.field_id = '-2' OR
                fm.owner_typ = 'md_document' AND fm.field_id IN ('-3', '-4')) DESC, fm.attnum
        LOOP
            index_mode := coalesce(nullif(field.indexing, ''), 'Auto');
            IF index_mode NOT IN ('Auto', 'No', 'Yes', 'WithAdditionalOrdering') THEN
                RAISE EXCEPTION '%.%: invalid indexing mode %', owner.type_name, field.field_name, index_mode;
            END IF;
            IF index_mode = 'No' OR field.field_type_typ::text = 'md_shared_scalar' THEN CONTINUE; END IF;
            is_representation := coalesce(field.included_in_representation,
                field.owner_typ IN ('md_catalog','md_exchange_plan') AND field.field_id = '-2' OR
                field.owner_typ = 'md_document' AND field.field_id IN ('-3', '-4'));
            IF index_mode = 'Auto' THEN
                IF NOT (is_representation OR coalesce(field.included_in_search_representation, false) OR
                    field.owner_typ = 'md_catalog' AND field.field_id IN ('-2','-3','-6','-8','-15') OR
                    field.owner_typ = 'md_document' AND field.field_id IN ('-3','-4')) THEN CONTINUE; END IF;
                index_mode := CASE WHEN is_representation OR field.included_in_search_representation OR field.field_id IN ('-6','-8')
                    THEN 'WithAdditionalOrdering' ELSE 'Yes' END;
            END IF;
            IF field.field_typ IN ('t', 'q', 'e') OR NOT (
                field.field_type_t_typ IN ('f', 'u') OR
                field.field_type_typ IN ('md_boolean', 'md_number', 'md_string', 'md_temporal', 'md_scalar_ref_union')
            ) THEN
                IF field.indexing IN ('Yes','WithAdditionalOrdering') THEN
                    RAISE EXCEPTION '%.%: indexing is unavailable for this field', owner.type_name, field.field_name;
                END IF;
                CONTINUE;
            END IF;
            family_union := field.field_type_typ = 'md_scalar_ref_union' AND EXISTS (
                SELECT FROM a_type_field_map branch JOIN a_type_map target ON target.id = branch.field_type_id
                WHERE branch.owner_id = field.field_type_id AND branch.field_id = 'r' AND target.reference_family
            );
            IF field.field_type_typ = 'md_scalar_ref_union' AND EXISTS (
                SELECT 1 FROM a_type_field_map branch WHERE branch.owner_id = field.field_type_id
                AND NOT (family_union AND branch.field_id = 's' AND a_conf_representation_key_bytes(branch.field_type_id) IS NULL)
                AND (a_conf_representation_key_bytes(branch.field_type_id) IS NULL OR
                     a_conf_representation_key_bytes(branch.field_type_id) + 32 > least(2400,max_bytes))
            ) THEN
                IF field.indexing IN ('Yes','WithAdditionalOrdering') THEN
                    RAISE EXCEPTION '%.%: union contains an unindexable branch', owner.type_name, field.field_name;
                END IF;
                CONTINUE;
            END IF;
            value_plan := a_list_value(jsonb_build_object('expr', format('%I', field.field_name),
                'type', field.field_type_id, 'role', field.field_typ));
            FOREACH family IN ARRAY ARRAY['b', 'n', 't', 's', 'r'] LOOP
                IF NOT value_plan ? family THEN CONTINUE; END IF;
                key_type := field.field_type_id;
                IF field.field_type_t_typ = 'c' THEN
                    SELECT fm.field_type_id INTO key_type FROM a_type_field_map fm
                     WHERE fm.owner_id = field.field_type_id AND fm.field_id = family;
                END IF;
                key_bytes := a_conf_representation_key_bytes(key_type);
                -- SP-GiST can split an unbounded text key. Its branch has no ordered B-tree.
                IF (key_bytes IS NULL AND NOT (family_union AND family = 's')) OR key_bytes + 32 > least(2400, max_bytes) THEN
                    IF field.indexing IN ('Yes','WithAdditionalOrdering') THEN
                        RAISE EXCEPTION '%.%: declared type is too large or unbounded for indexing', owner.type_name, field.field_name;
                    END IF;
                    CONTINUE;
                END IF;
                keys := keys || jsonb_build_array(jsonb_build_object(
                    'id', field.field_id || '_' || family,
                    'expr', CASE WHEN family = 's' AND value_plan ? 'uuid' THEN value_plan ->> 'uuid' ELSE value_plan ->> family END,
                    'prefix_expr', CASE WHEN family = 's' THEN value_plan ->> 's' END,
                    'rank', value_plan ->> 'rank', 'family', family,
                    'mode', index_mode, 'representation', is_representation,
                    'native', field.field_type_typ <> 'md_scalar_ref_union',
                    'bytes', key_bytes));
            END LOOP;
        END LOOP;
        FOR key IN SELECT value FROM jsonb_array_elements(keys) LOOP
            IF key ->> 'family' = 's' THEN
                -- SP-GiST text_ops supports literal prefixes and equality and
                -- splits long UTF-8 keys; it does not provide ORDER BY traversal.
                specs := array_append(specs, jsonb_build_object(
                    'name', 'a_repr_' || owner.id || '_' || (key ->> 'id') || '_prefix',
                    'table', owner.type_name, 'batch_oid', owner.batch_oid, 'method', 'spgist',
                    'keys', '(' || (key ->> 'prefix_expr') || ')'));
            END IF;
            key_bytes := (key ->> 'bytes')::integer;
            IF key_bytes IS NULL OR key_bytes > max_bytes THEN CONTINUE; END IF;
            IF key ->> 'family' = 's' THEN
                specs := array_append(specs, jsonb_build_object(
                    'name', 'a_repr_' || owner.id || '_' || (key ->> 'id') || '_choice_order',
                    'table', owner.type_name, 'batch_oid', owner.batch_oid, 'method', 'btree',
                    'keys', format('(%s) ASC NULLS FIRST, %I ASC', key ->> 'expr', owner.ref_name)));
            END IF;
            choice_sql := format('(%s) ASC NULLS FIRST', key ->> 'expr');
            native_order := (key ->> 'native')::boolean;
            key_sql := CASE WHEN native_order THEN choice_sql
                ELSE format('(%s) ASC NULLS FIRST, ', key ->> 'rank') || choice_sql END;
            total_bytes := key_bytes + 16;
            key_count := 3;
            FOR extra IN SELECT value FROM jsonb_array_elements(keys)
                WHERE key ->> 'mode' = 'WithAdditionalOrdering' AND (value ->> 'representation')::boolean LOOP
                IF extra ->> 'id' = key ->> 'id' OR extra ->> 'bytes' IS NULL THEN CONTINUE; END IF;
                key_bytes := (extra ->> 'bytes')::integer + 16;
                IF total_bytes + key_bytes > least(2400,max_bytes) OR key_count + 2 > 32 THEN
                    RAISE EXCEPTION '%: additional ordering for % exceeds the declared index size budget', owner.type_name, key ->> 'id';
                END IF;
                IF NOT (extra ->> 'native')::boolean THEN
                    key_sql := key_sql || format(', (%s) ASC NULLS FIRST', extra ->> 'rank');
                END IF;
                key_sql := key_sql || format(', (%s) ASC NULLS FIRST', extra ->> 'expr');
                choice_sql := choice_sql || format(', (%s) ASC NULLS FIRST', extra ->> 'expr');
                native_order := native_order AND (extra ->> 'native')::boolean;
                total_bytes := total_bytes + key_bytes;
                key_count := key_count + 2;
            END LOOP;
            IF native_order AND (key ->> 'family' <> 's' OR choice_sql <> format('(%s) ASC NULLS FIRST', key ->> 'expr')) THEN
                specs := array_append(specs, jsonb_build_object(
                    'name', 'a_repr_' || owner.id || '_' || (key ->> 'id') || CASE WHEN key ->> 'family' = 's' THEN '_choice_extra_order' ELSE '_choice_order' END,
                    'table', owner.type_name, 'batch_oid', owner.batch_oid, 'method', 'btree',
                    'keys', choice_sql || format(', %I ASC', owner.ref_name)));
            END IF;
            -- Lists and choices share the native value + identity B-tree.
            -- A reference uses its native key for lookup and a joined caption
            -- for display. Only heterogeneous keys need a physical rank.
            IF NOT native_order THEN
                specs := array_append(specs, jsonb_build_object(
                    'name', 'a_repr_' || owner.id || '_' || (key ->> 'id') || '_order',
                    'table', owner.type_name, 'batch_oid', owner.batch_oid, 'method', 'btree',
                    'keys', key_sql || format(', %I ASC', owner.ref_name)));
            END IF;
        END LOOP;
    END LOOP;

    RETURN specs;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON FUNCTION a_conf_representation_specs(text[]) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_conf_index_ddl(spec jsonb) RETURNS text
LANGUAGE sql STABLE AS $ddl$
    SELECT format('CREATE INDEX %I ON %I.%I USING %s (%s)',
        spec->>'name', current_schema(), spec->>'table', spec->>'method', spec->>'keys')
$ddl$;
REVOKE ALL ON FUNCTION a_conf_index_ddl(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE FUNCTION a_conf_create_index(spec jsonb) RETURNS void
LANGUAGE plpgsql AS $build$
DECLARE
    create_sql text := a_conf_index_ddl(spec);
    index_oid oid;
BEGIN
    EXECUTE create_sql;
    index_oid := to_regclass(format('%I.%I', current_schema(), spec->>'name'));
    EXECUTE format('COMMENT ON INDEX %I.%I IS %L', current_schema(), spec->>'name',
        'r1:representation-index:' || jsonb_build_object('request', create_sql, 'definition', pg_get_indexdef(index_oid))::text);
END $build$;
REVOKE ALL ON FUNCTION a_conf_create_index(jsonb) FROM PUBLIC, r1_runtime;

CREATE OR REPLACE PROCEDURE a_call_conf_publish_representation_indexes(INOUT io_messages text[])
LANGUAGE plpgsql AS $publish$
DECLARE
    specs jsonb[] := a_conf_representation_specs(NULL);
    candidates jsonb[] := '{}';
    spec jsonb;
    index_name text;
    create_sql text;
    index_oid oid;
    expected_names text[] := '{}';
    existing record;
    marker jsonb;
    next_version bigint;
BEGIN
    -- Every successful save reconciles all managed indexes. A rollback also
    -- restores the previous revision's work list. First publication and direct
    -- SQL callers without the host's batch support stay fully synchronous.
    DELETE FROM a_pending_representation_index;
    IF current_setting('typeser.batch_indexes', true) = 'on' THEN
        SELECT pg_version + 1 INTO next_version FROM a_runtime_publication WHERE singleton;
    END IF;
    FOREACH spec IN ARRAY specs LOOP
        index_name := spec ->> 'name';
        expected_names := array_append(expected_names, index_name);
        create_sql := a_conf_index_ddl(spec);

        index_oid := to_regclass(format('%I.%I', current_schema(), index_name));
        IF index_oid IS NOT NULL THEN
            SELECT c.relkind, obj_description(c.oid, 'pg_class') AS comment, i.indisvalid, i.indisready
              INTO existing FROM pg_class c LEFT JOIN pg_index i ON i.indexrelid = c.oid WHERE c.oid = index_oid;
            IF existing.relkind <> 'i' OR NOT coalesce(starts_with(existing.comment, 'r1:representation-index:'), false) THEN
                RAISE EXCEPTION 'Managed index name is occupied by an unmanaged object: %', index_name;
            END IF;
            marker := substring(existing.comment FROM length('r1:representation-index:') + 1)::jsonb;
            IF existing.indisvalid AND existing.indisready AND marker ->> 'request' = create_sql
               AND marker ->> 'definition' = pg_get_indexdef(index_oid) THEN CONTINUE; END IF;
            EXECUTE format('DROP INDEX %I.%I', current_schema(), index_name);
        ELSIF next_version IS NOT NULL AND spec->>'batch_oid' IS NOT NULL THEN
            candidates := array_append(candidates, spec);
            CONTINUE;
        END IF;
        -- Replacements never leave the current transaction without an index.
        PERFORM a_conf_create_index(spec);
    END LOOP;
    FOR existing IN
        SELECT c.relname FROM pg_class c WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'i'
          AND starts_with(obj_description(c.oid, 'pg_class'), 'r1:representation-index:')
          AND NOT EXISTS (SELECT FROM unnest(expected_names) expected(name) WHERE expected.name = c.relname::text)
    LOOP
        EXECUTE format('DROP INDEX %I.%I', current_schema(), existing.relname);
    END LOOP;

    IF cardinality(candidates) > 32 THEN
        INSERT INTO a_pending_representation_index(index_name, pg_version, table_name, table_oid, request_hash)
        SELECT s->>'name', next_version, s->>'table', (s->>'batch_oid')::oid,
               sha256(convert_to(a_conf_index_ddl(s), 'UTF8'))
        FROM unnest(candidates) s;
    ELSE
        FOREACH spec IN ARRAY candidates LOOP
            PERFORM a_conf_create_index(spec);
        END LOOP;
    END IF;
END $publish$;

-- One call per top-level transaction. A failed batch retains its work, while
-- a newer publication supersedes the entire plan. Readers use the same shared
-- advisory key. Locking the version row serializes concurrent batch runners.
CREATE OR REPLACE FUNCTION a_build_representation_index_batch(in_version bigint, in_limit integer DEFAULT 32)
RETURNS integer LANGUAGE plpgsql AS $batch$
DECLARE
    live_version bigint;
    names text[];
    owners text[];
    item record;
    built integer := 0;
BEGIN
    IF in_version IS NULL OR in_version < 1 OR in_limit IS NULL OR in_limit NOT BETWEEN 1 AND 32 THEN
        RAISE EXCEPTION 'Expected a publication version and an index batch size of 1 to 32';
    END IF;
    PERFORM pg_advisory_xact_lock_shared(hashtext(current_database()), hashtext(current_schema()));
    SELECT pg_version INTO live_version FROM a_runtime_publication WHERE singleton FOR UPDATE;
    IF live_version IS DISTINCT FROM in_version THEN RETURN -1; END IF;

    SELECT array_agg(index_name), array_agg(DISTINCT table_name) INTO names, owners
    FROM (SELECT index_name, table_name FROM a_pending_representation_index
          WHERE pg_version = in_version ORDER BY index_name LIMIT in_limit) pending;
    IF names IS NULL THEN RETURN 0; END IF;

    FOR item IN
        SELECT p.*, s AS spec
        FROM unnest(a_conf_representation_specs(owners)) s
        JOIN a_pending_representation_index p ON p.index_name = s->>'name'
        WHERE p.pg_version = in_version AND p.index_name = ANY(names)
        ORDER BY p.index_name
    LOOP
        IF item.table_oid IS DISTINCT FROM (item.spec->>'batch_oid')::oid
           OR item.table_oid IS DISTINCT FROM to_regclass(format('%I.%I',current_schema(),item.table_name))::oid
           OR item.request_hash IS DISTINCT FROM sha256(convert_to(a_conf_index_ddl(item.spec), 'UTF8')) THEN
            RAISE EXCEPTION 'Representation index target changed: %', item.index_name;
        END IF;
        -- Do not adopt or drop an object created under this name after commit.
        PERFORM a_conf_create_index(item.spec);
        DELETE FROM a_pending_representation_index WHERE index_name = item.index_name AND pg_version = in_version;
        built := built + 1;
    END LOOP;
    IF built <> cardinality(names) THEN
        RAISE EXCEPTION 'Published index definitions have changed for revision %', in_version;
    END IF;
    RETURN built;
END $batch$;
REVOKE ALL ON FUNCTION a_build_representation_index_batch(bigint,integer) FROM PUBLIC, r1_runtime;
