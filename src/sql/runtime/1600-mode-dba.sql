-- Publication prepares query shapes entirely inside the PG DBA entry point. Only parameter tokens
-- are substituted; authored literals, identifiers and comments remain intact.
CREATE OR REPLACE FUNCTION a_dynamic_query_shape_sql(query_text text)
RETURNS text LANGUAGE plpgsql STABLE STRICT AS $query_shape$
DECLARE
    result_sql text := '';
    source_length integer := length(query_text);
    cursor_pos integer := 1;
    token_start integer;
    token_end integer;
    comment_depth integer;
    closing_offset integer;
    ch text;
    quote_char text;
    delimiter text;
    parameter_number text;
    escape_string boolean;
    quote_closed boolean;
    lookahead_pos integer;
    continuation_newline boolean;
BEGIN
    WHILE cursor_pos <= source_length LOOP
        token_start := cursor_pos;
        ch := substr(query_text,cursor_pos,1);
        escape_string := false;
        IF substr(query_text,cursor_pos,2) = '--' THEN
            cursor_pos := cursor_pos + 2;
            WHILE cursor_pos <= source_length AND substr(query_text,cursor_pos,1) NOT IN (chr(10),chr(13)) LOOP
                cursor_pos := cursor_pos + 1;
            END LOOP;
        ELSIF substr(query_text,cursor_pos,2) = '/*' THEN
            comment_depth := 1;
            cursor_pos := cursor_pos + 2;
            WHILE cursor_pos <= source_length AND comment_depth > 0 LOOP
                IF substr(query_text,cursor_pos,2) = '/*' THEN
                    comment_depth := comment_depth + 1; cursor_pos := cursor_pos + 2;
                ELSIF substr(query_text,cursor_pos,2) = '*/' THEN
                    comment_depth := comment_depth - 1; cursor_pos := cursor_pos + 2;
                ELSE cursor_pos := cursor_pos + 1;
                END IF;
            END LOOP;
            IF comment_depth <> 0 THEN RAISE EXCEPTION 'Unterminated custom-query comment'; END IF;
        ELSE
            -- PostgreSQL unquoted identifiers may contain dollars, including a
            -- trailing $1/$2. Consume the whole identifier before parameters.
            IF ch ~ '^[A-Za-z_]$' OR ascii(ch) >= 128 THEN
                cursor_pos := cursor_pos + 1;
                WHILE cursor_pos <= source_length LOOP
                    ch := substr(query_text,cursor_pos,1);
                    EXIT WHEN NOT (ch ~ '^[A-Za-z0-9_$]$' OR ascii(ch) >= 128);
                    cursor_pos := cursor_pos + 1;
                END LOOP;
                escape_string := lower(substr(query_text,token_start,cursor_pos-token_start)) = 'e'
                    AND substr(query_text,cursor_pos,1) = '''';
                IF NOT escape_string THEN
                    result_sql := result_sql || substr(query_text,token_start,cursor_pos-token_start);
                    CONTINUE;
                END IF;
                ch := '''';
            END IF;
            IF ch IN ('''','"') THEN
                quote_char := ch;
                escape_string := quote_char = '''' AND
                    (escape_string OR current_setting('standard_conforming_strings') = 'off');
                quote_closed := false;
                cursor_pos := cursor_pos + 1;
                WHILE cursor_pos <= source_length LOOP
                    ch := substr(query_text,cursor_pos,1);
                    IF escape_string AND ch = chr(92) THEN
                        cursor_pos := cursor_pos + 2;
                    ELSIF ch = quote_char THEN
                        cursor_pos := cursor_pos + 1;
                        IF substr(query_text,cursor_pos,1) = quote_char THEN
                            cursor_pos := cursor_pos + 1;
                        ELSE
                            -- PostgreSQL continues a quoted string across newline
                            -- whitespace/line comments, retaining its E-string mode.
                            lookahead_pos := cursor_pos;
                            continuation_newline := false;
                            IF quote_char = '''' THEN
                                WHILE lookahead_pos <= source_length LOOP
                                    ch := substr(query_text,lookahead_pos,1);
                                    IF ch IN (' ',chr(9),chr(10),chr(13),chr(12),chr(11)) THEN
                                        continuation_newline := continuation_newline OR ch IN (chr(10),chr(13));
                                        lookahead_pos := lookahead_pos + 1;
                                    ELSIF substr(query_text,lookahead_pos,2) = '--' THEN
                                        lookahead_pos := lookahead_pos + 2;
                                        WHILE lookahead_pos <= source_length AND substr(query_text,lookahead_pos,1) NOT IN (chr(10),chr(13)) LOOP
                                            lookahead_pos := lookahead_pos + 1;
                                        END LOOP;
                                    ELSE EXIT;
                                    END IF;
                                END LOOP;
                            END IF;
                            IF continuation_newline AND substr(query_text,lookahead_pos,1) = '''' THEN
                                cursor_pos := lookahead_pos + 1;
                            ELSE quote_closed := true; EXIT;
                            END IF;
                        END IF;
                    ELSE cursor_pos := cursor_pos + 1;
                    END IF;
                END LOOP;
                IF NOT quote_closed THEN RAISE EXCEPTION 'Unterminated custom-query quoted token'; END IF;
            ELSIF ch = '$' THEN
                delimiter := NULL;
                token_end := cursor_pos + 1;
                ch := substr(query_text,token_end,1);
                IF ch ~ '^[A-Za-z_]$' OR ascii(ch) >= 128 THEN
                    token_end := token_end + 1;
                    WHILE token_end <= source_length LOOP
                        ch := substr(query_text,token_end,1);
                        EXIT WHEN NOT (ch ~ '^[A-Za-z0-9_]$' OR ascii(ch) >= 128);
                        token_end := token_end + 1;
                    END LOOP;
                END IF;
                IF substr(query_text,token_end,1) = '$' THEN
                    delimiter := substr(query_text,cursor_pos,token_end-cursor_pos+1);
                END IF;
                IF delimiter IS NOT NULL THEN
                    closing_offset := strpos(substr(query_text,token_end+1),delimiter);
                    IF closing_offset = 0 THEN RAISE EXCEPTION 'Unterminated custom-query dollar-quoted string'; END IF;
                    cursor_pos := token_end + closing_offset + length(delimiter);
                ELSIF substr(query_text,cursor_pos+1,1) ~ '^[0-9]$' THEN
                    token_end := cursor_pos + 1;
                    WHILE substr(query_text,token_end,1) ~ '^[0-9]$' LOOP token_end := token_end + 1; END LOOP;
                    ch := substr(query_text,token_end,1);
                    IF ch ~ '^[A-Za-z_]$' OR ascii(ch) >= 128 THEN
                        RAISE EXCEPTION 'Invalid custom-query parameter token';
                    END IF;
                    parameter_number := ltrim(substr(query_text,cursor_pos+1,token_end-cursor_pos-1),'0');
                    IF parameter_number = '1' THEN result_sql := result_sql || 'NULL::uuid';
                    ELSIF parameter_number = '2' THEN result_sql := result_sql || '''{}''::jsonb';
                    ELSE RAISE EXCEPTION 'Unsupported custom-query parameter: $%', parameter_number;
                    END IF;
                    cursor_pos := token_end;
                    CONTINUE;
                ELSE cursor_pos := cursor_pos + 1;
                END IF;
            ELSE cursor_pos := cursor_pos + 1;
            END IF;
        END IF;
        result_sql := result_sql || substr(query_text,token_start,cursor_pos-token_start);
    END LOOP;
    RETURN result_sql;
END;
$query_shape$;
REVOKE ALL ON FUNCTION a_dynamic_query_shape_sql(text) FROM PUBLIC;

-- Read only the outer SELECT's TargetEntry metadata from PostgreSQL's own
-- nodeToString tree, never infer lineage by parsing authored SQL. These are the
-- resorigtbl/resorigcol values used by PostgreSQL RowDescription itself.
CREATE OR REPLACE FUNCTION a_dynamic_query_origins(node_tree text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE STRICT AS $query_origins$
DECLARE
    result_origins jsonb := '[]'::jsonb;
    stack text := '';
    token text;
    pending_field text;
    entry_fields jsonb;
    root_seen boolean := false;
    expect_targets boolean := false;
    targets_seen boolean := false;
    in_targets boolean := false;
    expect_entry boolean := false;
BEGIN
    FOR token IN
        SELECT part[1]
        FROM regexp_matches(node_tree, $tokens$(?:\\.|[^\\(){}[:space:]])+|[(){}]$tokens$, 'g') AS part
    LOOP
        IF expect_targets AND token <> '(' THEN
            RAISE EXCEPTION 'Unsupported PostgreSQL query target list';
        END IF;
        IF token IN ('(', '{') THEN
            IF pending_field IS NOT NULL THEN
                RAISE EXCEPTION 'Non-scalar PostgreSQL target attribute: %', pending_field;
            END IF;
            IF expect_targets THEN
                in_targets := true;
                expect_targets := false;
            ELSIF in_targets AND stack = '({(' THEN
                IF token <> '{' THEN RAISE EXCEPTION 'Unsupported PostgreSQL target entry'; END IF;
                entry_fields := '{}'::jsonb;
                expect_entry := true;
            END IF;
            stack := stack || token;
        ELSIF token IN (')', '}') THEN
            IF right(stack, 1) IS DISTINCT FROM (CASE token WHEN ')' THEN '(' ELSE '{' END)
               OR pending_field IS NOT NULL OR expect_entry
            THEN RAISE EXCEPTION 'Malformed PostgreSQL query tree'; END IF;
            IF in_targets AND stack = '({({' AND token = '}' THEN
                IF NOT entry_fields ?& ARRAY['resno','resname','resorigtbl','resorigcol','resjunk']
                   OR entry_fields ->> 'resno' !~ '^[1-9][0-9]*$'
                   OR entry_fields ->> 'resorigtbl' !~ '^[0-9]+$'
                   OR entry_fields ->> 'resorigcol' !~ '^-?[0-9]+$'
                   OR entry_fields ->> 'resjunk' NOT IN ('true','false')
                THEN RAISE EXCEPTION 'Incomplete PostgreSQL target metadata'; END IF;
                IF entry_fields ->> 'resjunk' = 'false' THEN
                    IF (entry_fields ->> 'resno')::integer <> jsonb_array_length(result_origins) + 1
                       OR entry_fields ->> 'resname' !~ '^[a-z][a-z0-9_]*[$]$'
                    THEN RAISE EXCEPTION 'Invalid PostgreSQL result ordinal or alias'; END IF;
                    result_origins := result_origins || jsonb_build_array(jsonb_build_object(
                        'ordinal', (entry_fields ->> 'resno')::integer,
                        'name', entry_fields ->> 'resname',
                        'relation_oid', (entry_fields ->> 'resorigtbl')::oid::bigint,
                        'attribute_number', (entry_fields ->> 'resorigcol')::smallint
                    ));
                END IF;
            ELSIF in_targets AND stack = '({(' AND token = ')' THEN
                in_targets := false;
            END IF;
            stack := left(stack, length(stack) - 1);
        ELSIF stack = '({' THEN
            IF NOT root_seen THEN
                IF token <> 'QUERY' THEN RAISE EXCEPTION 'Expected PostgreSQL SELECT query tree'; END IF;
                root_seen := true;
            ELSIF token = ':targetList' THEN
                IF targets_seen THEN RAISE EXCEPTION 'Duplicate PostgreSQL query target list'; END IF;
                targets_seen := true;
                expect_targets := true;
            END IF;
        ELSIF in_targets AND stack = '({({' THEN
            IF expect_entry THEN
                IF token <> 'TARGETENTRY' THEN RAISE EXCEPTION 'Expected PostgreSQL target entry'; END IF;
                expect_entry := false;
            ELSIF pending_field IS NOT NULL THEN
                entry_fields := entry_fields || jsonb_build_object(pending_field, token);
                pending_field := NULL;
            ELSIF token IN (':resno', ':resname', ':resorigtbl', ':resorigcol', ':resjunk') THEN
                pending_field := substr(token, 2);
                IF entry_fields ? pending_field THEN
                    RAISE EXCEPTION 'Duplicate PostgreSQL target attribute: %', pending_field;
                END IF;
            END IF;
        END IF;
    END LOOP;
    IF stack <> '' OR NOT root_seen OR NOT targets_seen OR in_targets OR expect_targets
       OR jsonb_array_length(result_origins) = 0
    THEN RAISE EXCEPTION 'Incomplete PostgreSQL SELECT query tree'; END IF;
    RETURN result_origins;
END;
$query_origins$;
REVOKE ALL ON FUNCTION a_dynamic_query_origins(text) FROM PUBLIC;

-- Prove which output columns of a published custom-query View are guaranteed
-- NOT NULL by PostgreSQL's own rewritten Query tree and validated pg_attribute
-- NOT NULL constraints. Only direct base-table VARs with empty varnullingrels
-- in a flat SELECT (no aggregates, GROUP BY, grouping sets, or set operations)
-- qualify; everything else fails closed.
CREATE OR REPLACE FUNCTION a_dynamic_query_nonnull_columns(in_view_oid oid)
RETURNS text[] LANGUAGE plpgsql STABLE STRICT AS $query_nonnull$
DECLARE
    node_tree text;
    stack text := '';
    token text;
    root_seen boolean := false;
    pending_root_field text;
    root_fields jsonb := '{}'::jsonb;
    expect_rtable boolean := false;
    rtable_seen boolean := false;
    in_rtable boolean := false;
    expect_rte boolean := false;
    pending_rte_field text;
    rte_fields jsonb;
    rte_relids oid[] := '{}'::oid[];
    expect_targets boolean := false;
    targets_seen boolean := false;
    in_targets boolean := false;
    expect_entry boolean := false;
    pending_entry_field text;
    entry_fields jsonb;
    expect_expr boolean := false;
    in_expr boolean := false;
    expect_expr_node boolean := false;
    expr_is_var boolean := false;
    pending_var_field text;
    var_fields jsonb;
    expect_nullingrels boolean := false;
    in_nullingrels boolean := false;
    nullingrels_tokens text[];
    var_nullingrels_empty boolean := false;
    candidates jsonb := '[]'::jsonb;
    result_cols text[] := '{}'::text[];
    cand record;
    cand_relid oid;
    cand_attnum smallint;
    cand_resno smallint;
    cand_varno integer;
    cand_view_name text;
BEGIN
    SELECT rewrite_rule.ev_action
      INTO node_tree
      FROM pg_rewrite rewrite_rule
     WHERE rewrite_rule.ev_class = in_view_oid
       AND rewrite_rule.ev_type = '1'
       AND rewrite_rule.is_instead
       AND rewrite_rule.ev_qual = '<>'
     ORDER BY rewrite_rule.oid
     LIMIT 1;
    IF node_tree IS NULL THEN
        RETURN '{}'::text[];
    END IF;

    FOR token IN
        SELECT part[1]
        FROM regexp_matches(node_tree, $tokens$(?:\\.|[^\\(){}[:space:]])+|[(){}]$tokens$, 'g') AS part
    LOOP
        IF token IN ('(', '{') THEN
            IF pending_root_field IS NOT NULL THEN
                root_fields := root_fields || jsonb_build_object(pending_root_field, 'NONEMPTY');
                pending_root_field := NULL;
            END IF;
            pending_rte_field := NULL;
            pending_entry_field := NULL;
            pending_var_field := NULL;
            IF expect_rtable THEN
                IF token <> '(' THEN RETURN '{}'::text[]; END IF;
                in_rtable := true;
                expect_rtable := false;
            ELSIF expect_targets THEN
                IF token <> '(' THEN RETURN '{}'::text[]; END IF;
                in_targets := true;
                expect_targets := false;
            ELSIF in_rtable AND stack = '({(' THEN
                IF token <> '{' THEN RETURN '{}'::text[]; END IF;
                rte_fields := '{}'::jsonb;
                expect_rte := true;
            ELSIF in_targets AND stack = '({(' THEN
                IF token <> '{' THEN RETURN '{}'::text[]; END IF;
                entry_fields := '{}'::jsonb;
                expect_entry := true;
                expr_is_var := false;
                var_fields := '{}'::jsonb;
                var_nullingrels_empty := false;
            ELSIF expect_expr THEN
                expect_expr := false;
                IF token = '{' THEN
                    in_expr := true;
                    expect_expr_node := true;
                END IF;
            ELSIF expect_nullingrels THEN
                expect_nullingrels := false;
                IF token = '(' THEN
                    in_nullingrels := true;
                    nullingrels_tokens := '{}'::text[];
                END IF;
            END IF;
            stack := stack || token;
        ELSIF token IN (')', '}') THEN
            IF right(stack, 1) IS DISTINCT FROM (CASE token WHEN ')' THEN '(' ELSE '{' END) THEN
                RETURN '{}'::text[];
            END IF;
            IF in_nullingrels AND stack = '({({{(' AND token = ')' THEN
                in_nullingrels := false;
                var_nullingrels_empty := (nullingrels_tokens = ARRAY['b']);
            ELSIF in_expr AND stack = '({({{' AND token = '}' THEN
                in_expr := false;
            ELSIF in_rtable AND stack = '({({' AND token = '}' THEN
                rte_relids := rte_relids || CASE
                    WHEN rte_fields ->> 'rtekind' = '0' AND coalesce(rte_fields ->> 'relid', '') ~ '^[1-9][0-9]*$'
                    THEN (rte_fields ->> 'relid')::oid
                    ELSE 0::oid
                END;
            ELSIF in_rtable AND stack = '({(' AND token = ')' THEN
                in_rtable := false;
            ELSIF in_targets AND stack = '({({' AND token = '}' THEN
                IF entry_fields ->> 'resjunk' = 'false'
                   AND expr_is_var
                   AND var_nullingrels_empty
                   AND var_fields ->> 'varlevelsup' = '0'
                   AND coalesce(var_fields ->> 'varno', '') ~ '^[1-9][0-9]*$'
                   AND coalesce(var_fields ->> 'varattno', '') ~ '^[1-9][0-9]*$'
                   AND coalesce(entry_fields ->> 'resorigtbl', '') ~ '^[1-9][0-9]*$'
                   AND coalesce(entry_fields ->> 'resorigcol', '') ~ '^[1-9][0-9]*$'
                   AND coalesce(entry_fields ->> 'resno', '') ~ '^[1-9][0-9]*$'
                THEN
                    candidates := candidates || jsonb_build_array(jsonb_build_object(
                        'resno', (entry_fields ->> 'resno')::smallint,
                        'varno', (var_fields ->> 'varno')::integer,
                        'varattno', (var_fields ->> 'varattno')::smallint,
                        'resorigtbl', (entry_fields ->> 'resorigtbl')::oid::bigint,
                        'resorigcol', (entry_fields ->> 'resorigcol')::smallint
                    ));
                END IF;
            ELSIF in_targets AND stack = '({(' AND token = ')' THEN
                in_targets := false;
            END IF;
            stack := left(stack, length(stack) - 1);
        ELSIF stack = '({' THEN
            IF expect_rtable OR expect_targets THEN
                RETURN '{}'::text[];
            END IF;
            IF NOT root_seen THEN
                IF token <> 'QUERY' THEN RETURN '{}'::text[]; END IF;
                root_seen := true;
            ELSIF pending_root_field IS NOT NULL THEN
                root_fields := root_fields || jsonb_build_object(pending_root_field, token);
                pending_root_field := NULL;
            ELSIF token = ':rtable' THEN
                IF rtable_seen THEN RETURN '{}'::text[]; END IF;
                rtable_seen := true;
                expect_rtable := true;
            ELSIF token = ':targetList' THEN
                IF targets_seen THEN RETURN '{}'::text[]; END IF;
                targets_seen := true;
                expect_targets := true;
            ELSIF token IN (':hasAggs', ':groupingSets', ':groupClause', ':setOperations') THEN
                pending_root_field := substr(token, 2);
            END IF;
        ELSIF in_rtable AND stack = '({({' THEN
            IF expect_rte THEN
                expect_rte := false;
                IF token <> 'RANGETBLENTRY' THEN RETURN '{}'::text[]; END IF;
            ELSIF pending_rte_field IS NOT NULL THEN
                rte_fields := rte_fields || jsonb_build_object(pending_rte_field, token);
                pending_rte_field := NULL;
            ELSIF token IN (':rtekind', ':relid') THEN
                pending_rte_field := substr(token, 2);
            END IF;
        ELSIF in_targets AND stack = '({({' THEN
            IF expect_entry THEN
                expect_entry := false;
                IF token <> 'TARGETENTRY' THEN RETURN '{}'::text[]; END IF;
            ELSIF expect_expr THEN
                expect_expr := false;
            ELSIF pending_entry_field IS NOT NULL THEN
                entry_fields := entry_fields || jsonb_build_object(pending_entry_field, token);
                pending_entry_field := NULL;
            ELSIF token = ':expr' THEN
                expect_expr := true;
            ELSIF token IN (':resno', ':resorigtbl', ':resorigcol', ':resjunk') THEN
                pending_entry_field := substr(token, 2);
            END IF;
        ELSIF in_expr AND stack = '({({{' THEN
            IF expect_expr_node THEN
                expect_expr_node := false;
                expr_is_var := (token = 'VAR');
            ELSIF NOT expr_is_var THEN
                NULL;
            ELSIF expect_nullingrels THEN
                expect_nullingrels := false;
                var_nullingrels_empty := (token = '<>');
            ELSIF pending_var_field IS NOT NULL THEN
                var_fields := var_fields || jsonb_build_object(pending_var_field, token);
                pending_var_field := NULL;
            ELSIF token = ':varnullingrels' THEN
                expect_nullingrels := true;
            ELSIF token IN (':varno', ':varattno', ':varlevelsup') THEN
                pending_var_field := substr(token, 2);
            END IF;
        ELSIF in_nullingrels AND stack = '({({{(' THEN
            nullingrels_tokens := nullingrels_tokens || token;
        END IF;
    END LOOP;

    IF stack <> '' OR NOT root_seen OR NOT rtable_seen OR NOT targets_seen THEN
        RETURN '{}'::text[];
    END IF;
    IF root_fields ->> 'hasAggs' IS DISTINCT FROM 'false'
       OR root_fields ->> 'groupingSets' IS DISTINCT FROM '<>'
       OR root_fields ->> 'groupClause' IS DISTINCT FROM '<>'
       OR root_fields ->> 'setOperations' IS DISTINCT FROM '<>'
    THEN
        RETURN '{}'::text[];
    END IF;

    FOR cand IN SELECT value FROM jsonb_array_elements(candidates) LOOP
        cand_varno := (cand.value ->> 'varno')::integer;
        cand_relid := (cand.value ->> 'resorigtbl')::bigint::oid;
        cand_attnum := (cand.value ->> 'resorigcol')::smallint;
        cand_resno := (cand.value ->> 'resno')::smallint;
        SELECT va.attname::text
          INTO cand_view_name
          FROM pg_attribute va
         WHERE va.attrelid = in_view_oid
           AND va.attnum = cand_resno
           AND va.attnum > 0
           AND NOT va.attisdropped;
        IF cand_view_name IS NOT NULL
           AND cand_varno >= 1 AND cand_varno <= coalesce(cardinality(rte_relids), 0)
           AND rte_relids[cand_varno] = cand_relid
           AND (cand.value ->> 'varattno')::smallint = cand_attnum
           AND EXISTS (
               SELECT 1
                 FROM pg_attribute a
                 JOIN pg_class rel ON rel.oid = a.attrelid AND rel.relkind IN ('r', 'p')
                WHERE a.attrelid = cand_relid
                  AND a.attnum = cand_attnum
                  AND NOT a.attisdropped
                  AND a.attnotnull
                  AND NOT EXISTS (
                      SELECT 1
                        FROM pg_constraint c
                       WHERE c.conrelid = a.attrelid
                         AND c.contype = 'n'
                         AND c.conkey = ARRAY[a.attnum]
                         AND (NOT c.convalidated OR c.connoinherit)
                  )
           )
        THEN
            result_cols := result_cols || cand_view_name;
        END IF;
    END LOOP;
    RETURN result_cols;
END;
$query_nonnull$;
REVOKE ALL ON FUNCTION a_dynamic_query_nonnull_columns(oid) FROM PUBLIC;

-- Inspect the prospective model including the physical domain CHECK, before any restructuring.
CREATE OR REPLACE FUNCTION a_conf_validate_recorder_types(in_types jsonb) RETURNS void AS $$
DECLARE
    recorder record;
    expected_check text;
BEGIN
    FOR recorder IN
        WITH types AS MATERIALIZED (
            SELECT * FROM jsonb_to_recordset(in_types) AS t(id text, t_typ text, typ text,
                new_name text, new_base text, new_checks text[], reference_type_ids text[], reference_family boolean, attributes jsonb, sites text[])
            WHERE new_name IS NOT NULL
        ), documents AS (
            SELECT id, new_name, sites FROM types WHERE t_typ = 't' AND typ = 'md_document' AND left(id,1) = '1'
        )
        SELECT reg.new_name AS register_name, ref.id, ref.t_typ, ref.typ, ref.new_base, ref.new_checks, ref.reference_type_ids, ref.reference_family,
            missing.new_name AS missing_type, missing.site AS missing_site,
            NOT EXISTS (
                SELECT FROM unnest(ref.reference_type_ids) member(id)
                LEFT JOIN documents doc ON doc.id = member.id WHERE doc.id IS NULL
            ) AS all_documents
        FROM types reg
        LEFT JOIN LATERAL jsonb_to_recordset(reg.attributes) field(id text, new_name text, typ text, new_type text)
            ON field.id = '-14' AND field.new_name = 'recorder$' AND field.typ = 's'
        LEFT JOIN types ref ON ref.id = field.new_type
        LEFT JOIN LATERAL (
            SELECT dependency.new_name, required.site
            FROM unnest(reg.sites) required(site)
            CROSS JOIN (
                SELECT ref.new_name, ref.sites
                UNION ALL
                SELECT doc.new_name, doc.sites FROM documents doc WHERE doc.id = ANY(ref.reference_type_ids)
            ) dependency
            WHERE ref.t_typ = 'u' AND NOT (required.site = ANY(coalesce(dependency.sites, '{}'::text[])))
            ORDER BY required.site, dependency.new_name LIMIT 1
        ) missing ON true
        WHERE reg.t_typ = 't' AND left(reg.id,1) = '1'
            AND reg.typ IN ('md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register')
    LOOP
        IF recorder.all_documents AND recorder.t_typ = 'f' AND recorder.typ = 'md_document'
           AND recorder.reference_type_ids = ARRAY['1' || recorder.id] THEN CONTINUE; END IF;
        IF recorder.all_documents AND recorder.t_typ = 'u' AND recorder.typ = 'md_ref_union'
           AND recorder.reference_family IS NOT TRUE
           AND cardinality(recorder.reference_type_ids) > 0 THEN
            IF recorder.missing_type IS NOT NULL THEN
                RAISE EXCEPTION 'Register %.recorder$: site % is missing %', recorder.register_name, recorder.missing_site, recorder.missing_type;
            END IF;
            SELECT format('check (VALUE::text ~ %L)', '(' ||
                string_agg(DISTINCT right(id,4), '|' ORDER BY right(id,4)) || ')$')
              INTO expected_check FROM unnest(recorder.reference_type_ids) member(id);
            IF a_domain_normalize(recorder.new_base, recorder.new_checks) = a_domain_normalize('uuid', ARRAY[expected_check])
            THEN CONTINUE; END IF;
        END IF;
        RAISE EXCEPTION 'Register recorder$ (-14) requires a concrete document or a nonempty document-only reference union with matching UUID suffixes';
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- A decimal published to a JavaScript Number must retain every digit through JSON.
CREATE OR REPLACE FUNCTION a_conf_validate_number_domains(in_types jsonb) RETURNS void AS $$
DECLARE
    number_type record;
    qualifiers text[];
BEGIN
    FOR number_type IN
        SELECT t->>'new_name' AS name, t->>'new_base' AS base
        FROM jsonb_array_elements(in_types) t WHERE t->>'typ' = 'md_number' AND t->>'t_typ' = 'd'
    LOOP
        IF number_type.base = 'integer' THEN CONTINUE; END IF;
        qualifiers := regexp_match(number_type.base, '^numeric\(([0-9]{1,2}), *([0-9]{1,2})\)$');
        IF qualifiers IS NULL OR qualifiers[1]::integer NOT BETWEEN 1 AND 15
           OR qualifiers[2]::integer NOT BETWEEN 0 AND qualifiers[1]::integer THEN
            RAISE EXCEPTION 'Invalid md_number domain % for %; expected integer or numeric(D,P) with 1 <= D <= 15 and 0 <= P <= D',
                number_type.base, number_type.name USING ERRCODE = '22023';
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_call_conf CASCADE;
CREATE OR REPLACE FUNCTION a_conf_validate_numbering(in_types jsonb,in_numerators jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n record; t record; code_type text;
BEGIN
    IF jsonb_typeof(coalesce(in_numerators,'[]')) <> 'array' THEN RAISE EXCEPTION 'Document numerators must be an array'; END IF;
    FOR n IN SELECT * FROM jsonb_to_recordset(in_numerators) AS x(id text,name text,code_type text,periodicity text,check_unique boolean) LOOP
        IF n.id IS NULL OR n.id !~ '^n[1-9][0-9]*$' OR nullif(n.name,'') IS NULL OR n.check_unique IS NULL OR n.periodicity IS NULL OR
            n.periodicity NOT IN ('non_periodical','year','quarter','month','day') THEN RAISE EXCEPTION 'Invalid document numerator %',n.id; END IF;
        IF NOT EXISTS (SELECT FROM jsonb_array_elements(in_types) p WHERE p->>'id'=n.code_type AND p->>'t_typ'='d' AND
            (p->>'typ'='md_string' AND p->>'new_base' ~ '^(text|varchar\([0-9]+\))$' OR
             p->>'typ'='md_number' AND p->>'new_base' ~ '^(integer|numeric\([0-9]+, *0\))$'))
            THEN RAISE EXCEPTION 'Invalid document numerator code type % for %',n.code_type,n.name; END IF;
    END LOOP;
    FOR t IN SELECT * FROM jsonb_to_recordset(in_types) AS x(id text,new_name text,typ text,t_typ text,
            numbering_series_id text,numbering_scope text,auto_numbering boolean,check_unique boolean,attributes jsonb)
        WHERE numbering_series_id IS NOT NULL OR numbering_scope IS NOT NULL OR auto_numbering IS NOT NULL OR check_unique IS NOT NULL LOOP
        SELECT f->>'new_type' INTO code_type FROM jsonb_array_elements(t.attributes) f WHERE f->>'new_name'='code$';
        IF t.t_typ <> 't' OR t.numbering_scope IS NULL OR t.numbering_series_id IS NULL OR t.auto_numbering IS NULL OR t.check_unique IS NULL OR
            code_type IS NULL OR NOT (t.typ='md_document' AND t.numbering_scope IN ('non_periodical','year','quarter','month','day')
            OR t.typ IN ('md_catalog','md_characteristic_type_plan','md_chart_of_accounts') AND t.numbering_scope IN ('whole_catalog','within_owner','within_parent'))
            THEN RAISE EXCEPTION 'Invalid numbering policy for %',t.new_name; END IF;
        IF t.numbering_scope IN ('within_owner','within_parent') AND NOT EXISTS (SELECT FROM jsonb_array_elements(t.attributes) f
            WHERE f->>'new_name'=CASE t.numbering_scope WHEN 'within_owner' THEN 'owner$' ELSE 'parent$' END)
            THEN RAISE EXCEPTION 'Numbering scope % requires its reference field on %',t.numbering_scope,t.new_name; END IF;
        IF t.numbering_series_id <> t.id AND NOT EXISTS (SELECT FROM jsonb_array_elements(in_numerators) AS provider(value)
            WHERE t.typ='md_document' AND provider.value->>'id'=t.numbering_series_id AND provider.value->>'code_type'=code_type
              AND provider.value->>'periodicity'=t.numbering_scope AND (provider.value->>'check_unique')::boolean=t.check_unique)
            THEN RAISE EXCEPTION 'Document % code type % or numbering policy does not match numerator %',t.new_name,code_type,t.numbering_series_id; END IF;
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION a_conf_validate_numbering(jsonb,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_conf_rewrite_register_function_sql(
    in_function_name text,
    in_view_ref text,
    in_source_type_id text,
    in_result_type_id text,
    in_function_sql text
) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    rewritten_sql text := in_function_sql;
    marker_start integer;
    marker_end integer;
    columns_sql text;
    source_oid oid;
    source_typ a_type_typ;
    storage_oid oid;
    storage_id text;
    missing_col text;
BEGIN
    IF in_function_name IN ('slice_last', 'slice_first') THEN
        marker_start := strpos(rewritten_sql, 'SELECT /*slice_columns*/ ');
        IF marker_start > 0 THEN
            marker_start := marker_start + length('SELECT ');
            marker_end := strpos(substr(rewritten_sql, marker_start), ' /*end_slice_columns*/ FROM ');
            IF marker_end <= 0 THEN
                RAISE EXCEPTION 'Malformed slice_columns marker in generated register function % for View %',
                    in_function_name, in_view_ref;
            END IF;
            marker_end := marker_start + marker_end - 1;
            SELECT source_type.class_oid, source_type.typ
              INTO source_oid, source_typ
              FROM a_type_map source_type
             WHERE source_type.id = in_source_type_id
               AND source_type.t_typ = 't'
               AND source_type.typ IN ('md_info_register', 'md_independent_info_register');
            storage_id := CASE WHEN in_function_name = 'slice_first' THEN '3' ELSE '4' END
                || right(in_source_type_id, 4);
            SELECT storage_type.class_oid
              INTO storage_oid
              FROM a_type_map storage_type
             WHERE storage_type.id = storage_id
               AND storage_type.t_typ = 't';
            IF source_oid IS NULL OR storage_oid IS NULL THEN
                RAISE EXCEPTION 'Generated % storage relation is unavailable for source type %',
                    in_function_name, in_source_type_id;
            END IF;
            -- Project physical non-dropped columns in pg_attribute.attnum order so
            -- RETURNS SETOF <register> matches the table rowtype even after
            -- collation ordering or ALTER TABLE ADD/DROP COLUMN.
            SELECT src_att.attname::text
              INTO missing_col
              FROM pg_attribute src_att
              LEFT JOIN pg_attribute stg_att
                ON stg_att.attrelid = storage_oid
               AND stg_att.attname = src_att.attname
               AND stg_att.attnum > 0
               AND NOT stg_att.attisdropped
             WHERE src_att.attrelid = source_oid
               AND src_att.attnum > 0
               AND NOT src_att.attisdropped
               AND NOT (source_typ = 'md_info_register' AND src_att.attname = 'active$')
               AND (stg_att.attnum IS NULL
                    OR stg_att.atttypid IS DISTINCT FROM src_att.atttypid
                    OR stg_att.atttypmod IS DISTINCT FROM src_att.atttypmod)
             ORDER BY src_att.attnum
             LIMIT 1;
            IF missing_col IS NOT NULL THEN
                RAISE EXCEPTION 'Slice storage table for % is missing or mismatched on column %',
                    in_source_type_id, missing_col;
            END IF;
            SELECT string_agg(
                CASE
                    WHEN source_typ = 'md_info_register' AND src_att.attname = 'active$'
                    THEN format('TRUE::%s AS %I', format_type(src_att.atttypid, src_att.atttypmod), src_att.attname)
                    ELSE format('source.%I', src_att.attname)
                END,
                ', ' ORDER BY src_att.attnum
            )
              INTO columns_sql
              FROM pg_attribute src_att
             WHERE src_att.attrelid = source_oid
               AND src_att.attnum > 0
               AND NOT src_att.attisdropped;
            IF coalesce(columns_sql, '') = '' THEN
                RAISE EXCEPTION 'Register source type % has no physical columns for %',
                    in_source_type_id, in_function_name;
            END IF;
            rewritten_sql := left(rewritten_sql, marker_start - 1)
                || columns_sql
                || substr(rewritten_sql, marker_end + length(' /*end_slice_columns*/'));
        END IF;
    END IF;
    IF in_function_name IN ('balance', 'turnovers') AND in_source_type_id IS DISTINCT FROM in_result_type_id THEN
        -- Project physical non-dropped columns in pg_attribute.attnum order so
        -- RETURNS SETOF <$balance/$turnover> matches the table rowtype without
        -- per-row jsonb_populate_record even after ALTER TABLE ADD/DROP COLUMN.
        LOOP
            marker_start := strpos(rewritten_sql, 'SELECT /*result_columns*/ ');
            EXIT WHEN marker_start <= 0;
            marker_start := marker_start + length('SELECT ');
            marker_end := strpos(substr(rewritten_sql, marker_start), ' /*end_result_columns*/ FROM ');
            IF marker_end <= 0 THEN
                RAISE EXCEPTION 'Malformed result_columns marker in generated register function % for View %',
                    in_function_name, in_view_ref;
            END IF;
            marker_end := marker_start + marker_end - 1;
            SELECT result_type.class_oid
              INTO storage_oid
              FROM a_type_map result_type
             WHERE result_type.id = in_result_type_id
               AND result_type.t_typ = 't';
            IF storage_oid IS NULL THEN
                RAISE EXCEPTION 'Generated % result relation is unavailable for result type %',
                    in_function_name, in_result_type_id;
            END IF;
            SELECT string_agg(format('result_rows.%I', res_att.attname), ', ' ORDER BY res_att.attnum)
              INTO columns_sql
              FROM pg_attribute res_att
             WHERE res_att.attrelid = storage_oid
               AND res_att.attnum > 0
               AND NOT res_att.attisdropped;
            IF coalesce(columns_sql, '') = '' THEN
                RAISE EXCEPTION 'Register result type % has no physical columns for %',
                    in_result_type_id, in_function_name;
            END IF;
            rewritten_sql := left(rewritten_sql, marker_start - 1)
                || columns_sql
                || substr(rewritten_sql, marker_end + length(' /*end_result_columns*/'));
        END LOOP;
    END IF;
    RETURN rewritten_sql;
END $$;
REVOKE ALL ON FUNCTION a_conf_rewrite_register_function_sql(text,text,text,text,text) FROM PUBLIC,r1_runtime;

-- Preserve the phase through subtransaction rollback. PostgreSQL can put row
-- values and generated SQL in all three diagnostics, so never relay them raw.
CREATE OR REPLACE FUNCTION a_conf_error_location(
    phase text, hint_text text, detail_text text, context_text text
) RETURNS text LANGUAGE plpgsql STABLE AS $location$
DECLARE
    frame text[];
    lock_setting text;
BEGIN
    lock_setting := substring(hint_text FROM '\m(max_locks_per_transaction|max_pred_locks_per_transaction)\M');
    frame := regexp_match(context_text,
        '(?n)^PL/pgSQL (?:function|procedure) (?:[a-z_0-9]+\.)?(a_[a-z0-9_]+)\([^()\n]*\) line ([0-9]+)\M');
    RETURN format(' [phase=%s pid=%s%s%s%s]', phase, pg_backend_pid(),
        CASE WHEN frame IS NOT NULL THEN format(' at=%s:%s', frame[1], frame[2]) ELSE '' END,
        CASE WHEN lock_setting IS NOT NULL THEN ' hint=' || lock_setting
             WHEN hint_text <> '' THEN ' hint=withheld' ELSE '' END,
        CASE WHEN detail_text <> '' THEN ' detail=withheld' ELSE '' END);
END $location$;
REVOKE ALL ON FUNCTION a_conf_error_location(text,text,text,text) FROM PUBLIC,r1_runtime;

-- Plain enums have four scalar fields. Compare the complete named set in
-- storage, not the previous input. A mismatch takes the normal validation,
-- upsert and detachment path, including its diagnostics and defaults.
CREATE OR REPLACE FUNCTION a_conf_unchanged_enums(in_types jsonb) RETURNS text[]
LANGUAGE plpgsql AS $enums$
DECLARE
    candidate record;
    same_values boolean;
    matched text[] := '{}';
BEGIN
    FOR candidate IN
        SELECT m.id, m.class_oid, m.type_name, x.predefined_values
        FROM jsonb_to_recordset(in_types) x(id text, t_typ text, predefined_values jsonb)
        JOIN a_type_map m ON m.id = x.id AND m.t_typ = 't' AND m.typ = 'md_enum'
        JOIN pg_class c ON c.oid = m.class_oid
        WHERE x.t_typ = 't' AND jsonb_typeof(x.predefined_values) = 'array'
          AND c.relnatts = 4 AND NOT (c.relhastriggers OR c.relhasrules)
          AND x.predefined_values <> '[]'::jsonb AND pg_relation_size(c.oid) > 0
        ORDER BY m.id
    LOOP
        -- Keep both checks valid through commit, including the absence of
        -- extra named rows. Recheck eligibility under the table lock.
        EXECUTE format('LOCK TABLE ONLY %I.%I IN SHARE MODE', current_schema(), candidate.type_name);
        IF NOT EXISTS (
            SELECT FROM pg_class c JOIN a_type_field_map f ON f.owner_id = candidate.id
            WHERE c.oid = candidate.class_oid AND c.relkind = 'r' AND c.relnatts = 4
              AND NOT (c.relhastriggers OR c.relhasrules OR c.relhassubclass OR c.relispartition OR c.relforcerowsecurity)
            HAVING count(*) = 4 AND count(*) FILTER (WHERE f.use_for IS NULL AND (
                (f.field_id = '-1' AND f.field_name = 'ref$' AND f.field_type_typ = 'md_enum') OR
                (f.field_id, f.field_name, f.field_type_name) IN (
                    ('-2', 'description$', 'sys_string100'),
                    ('-15', 'predefined_name$', 'sys_pg_name_dollar'),
                    ('-16', 'version$', 'sys_integer')
                )
            )) = 4
        ) THEN CONTINUE; END IF;

        -- The SHARE lock above protects the rows through commit. Roll back
        -- only the read probe to release the planner's locks on every index.
        -- Local variables survive this block, unrelated errors propagate.
        same_values := NULL;
        BEGIN
            EXECUTE format($check$
                SELECT NOT EXISTS (
                    SELECT FROM (SELECT * FROM ONLY %I.%I WHERE "predefined_name$" IS NOT NULL) t
                    FULL JOIN jsonb_array_elements($1) p(value) ON t."ref$"::text = p.value->>'ref'
                    WHERE t."ref$" IS NULL OR p.value IS NULL OR right(t."ref$"::text, 4) <> right($2, 4)
                       OR t."description$" IS NULL OR t."version$" IS NULL
                       -- JSON numbers compare equal across scales but '0.0' is not an integer literal.
                       OR p.value->'fields'->>'-16' IS DISTINCT FROM t."version$"::text
                       OR p.value->'fields' IS DISTINCT FROM jsonb_build_object(
                            '-2', t."description$", '-15', t."predefined_name$", '-16', t."version$")
                )
            $check$, current_schema(), candidate.type_name)
            INTO same_values USING candidate.predefined_values, candidate.id;
            RAISE SQLSTATE 'P0L01';
        EXCEPTION WHEN SQLSTATE 'P0L01' THEN
            IF same_values IS NULL THEN RAISE; END IF;
        END;
        IF same_values THEN matched := array_append(matched, candidate.id); END IF;
    END LOOP;
    RETURN matched;
END $enums$;
REVOKE ALL ON FUNCTION a_conf_unchanged_enums(jsonb) FROM PUBLIC, r1_runtime;

CREATE PROCEDURE a_call_conf(IN ctx a_ctx, INOUT result a_result, IN in_json jsonb, INOUT out_json jsonb) AS
$$
DECLARE
conf_phase text := 'validate';
publication_messages text[];
previous_compose_hooks tid[];
metadata_comment text;
conf_started timestamptz := clock_timestamp();
error_hint text;
error_detail text;
error_context text;
r record;
r2 record;
sql_cmd text;
value_json jsonb;
value_fields jsonb;
value_ref uuid;
accounting_defaults jsonb;
accounting_coa jsonb;
unchanged_enums text[];
detached_set text;
persisted_kind boolean;
hierarchy_error text;
ref_field_name text;
ref_type_name text;
col_sqls text[];
val_sqls text[];
update_sqls text[];
changed_sqls text[];
value_expr text;
dynamic_view_main_table_name text;
dynamic_view_main_ref_field_name text;
dynamic_view_main_class_oid oid;
dynamic_view_class_oid oid;
dynamic_view_ref_type_oid oid;
dynamic_view_main_ref_type_oid oid;
dynamic_view_shapes jsonb := '[]'::jsonb;
dynamic_view_fields jsonb;
dynamic_view_origins jsonb;
dynamic_view_field_type_id text;
dynamic_view_key_fields text[];
dynamic_view_key_type text;
platform_role name;
slice_function_sql text;
last_register_signature text;
last_register_sql text;
last_access_query text;
BEGIN
IF ctx.proc IS DISTINCT FROM 'conf-save' THEN
    RAISE EXCEPTION 'Unsupported DBA procedure: %', ctx.proc;
END IF;
IF in_json IS NULL OR jsonb_typeof(in_json) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Configuration payload must be a JSON object';
END IF;
IF coalesce(in_json ->> 'schema_name', '') !~ '^[a-z][a-z0-9_]*$' THEN
    RAISE EXCEPTION 'Configuration schema_name is invalid: %', in_json ->> 'schema_name';
END IF;
IF in_json ->> 'schema_name' IS DISTINCT FROM current_schema() THEN
    RAISE EXCEPTION 'Configuration schema_name % does not match current schema %',
        in_json ->> 'schema_name', current_schema();
END IF;
-- The configurator omits reports when there are none. Reject an explicit
-- non-array before preparing storage or inspecting the previous hooks.
IF in_json ? 'reports' AND jsonb_typeof(in_json -> 'reports') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration reports must be a JSON array';
END IF;
-- Validate the entire proposed exchange closure before any configuration DDL.
CALL a_exchange_prepare_storage(in_json);
-- Reject invalid presentation metadata before restructuring any application table.
PERFORM a_conf_validate_numbering(in_json->'types',in_json->'numerators');
PERFORM a_conf_validate_number_domains(in_json -> 'types');
PERFORM a_conf_validate_standard_fields(in_json -> 'types');
PERFORM a_conf_validate_recorder_types(in_json -> 'types');
PERFORM a_conf_validate_representation(in_json -> 'types');
IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(in_json -> 'types') AS item
    WHERE left(item ->> 'new_name', 2) = 'a_'
       OR left(item ->> 'new_name', 6) = 'Raw_a_'
) THEN
    RAISE EXCEPTION 'Configuration type names must not use the reserved a_ prefix';
END IF;
IF jsonb_typeof(in_json -> 'triggers') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration triggers must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'rls_policies') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration rls_policies must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'configuration_pre_policies') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration configuration_pre_policies must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'configuration_saved') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration configuration_saved must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'dynamic_views') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration dynamic_views must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'active_dynamic_views') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration active_dynamic_views must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'dynamic_query_value_roles') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Configuration dynamic_query_value_roles must be a JSON array';
END IF;
IF jsonb_typeof(in_json -> 'trigger_dispatch_sql') IS DISTINCT FROM 'string'
   OR coalesce(in_json ->> 'trigger_dispatch_sql', '') = ''
THEN
    RAISE EXCEPTION 'Configuration trigger_dispatch_sql must be a non-empty string';
END IF;

IF EXISTS (
    SELECT FROM jsonb_array_elements(in_json -> 'types') t
    WHERE t ->> 'typ' = 'md_shared_scalar' AND (
        t ->> 't_typ' IS DISTINCT FROM 'd' OR t ->> 'new_base' IS NOT NULL OR
        t -> 'new_checks' IS DISTINCT FROM '[]'::jsonb OR t -> 'attributes' IS DISTINCT FROM '[]'::jsonb)
) THEN RAISE EXCEPTION 'A shared scalar must reference its installed domain without a local definition'; END IF;

create temporary table tmp_types
on commit drop as
with
new_types as (
/* ============================================================
   1/2. NEW TYPES, ATTRIBUTES, SITES FROM JSON
   ============================================================ */

    select
        x.t_typ::a_t_typ as t_typ,
        x.typ::a_type_typ as typ,
        x.id::text as id,
        x.new_name::text as new_name,
        array(select jsonb_array_elements_text(x.sites))::text[] as sites,
        array(select jsonb_array_elements_text(x.before_write))::text[] as before_write,
        array(select jsonb_array_elements_text(x.on_write))::text[] as on_write,
        x.register_periodicity::text as register_periodicity,
        array(select jsonb_array_elements_text(x.before_delete))::text[] as before_delete,
        array(select jsonb_array_elements_text(x.on_delete))::text[] as on_delete,
        x.numbering_scope::text as numbering_scope,
        x.numbering_series_id, x.auto_numbering, x.check_unique,
        CASE
            WHEN x.t_typ = 's' THEN
                ARRAY[x.new_base] || array(select jsonb_array_elements_text(x.new_checks))::text[]
            ELSE
                a_domain_normalize(x.new_base, array(select jsonb_array_elements_text(x.new_checks))::text[])
        END as new_checks,
        array(select (
            a.typ::a_attr_typ,
            trim(both '"' from a.id::text),
            a.new_name::text,
            a.new_type::text,
            a.use_for
        )::a_conf_attrs
              from jsonb_to_recordset(x.attributes) as a(
                    typ text,
                    id jsonb,
                    new_name text,
                    new_type text,
                    use_for text
                )
            )::a_conf_attrs[] as attributes
    from jsonb_to_recordset(in_json -> 'types') as x(
        t_typ        text,
        typ        text,
        id         text,
        new_name   text,
        new_base   text,
        new_checks jsonb,
        sites      jsonb,
        before_write jsonb,
        on_write   jsonb,
        register_periodicity text,
        before_delete jsonb,
        on_delete jsonb,
        numbering_scope text,
        numbering_series_id text, auto_numbering boolean, check_unique boolean,
        attributes jsonb
    )
),
/* ============================================================
   3. OLD DOMAINS FROM PG
   ============================================================ */
old_domains as (
    select
        'd'             as t_type_oid,
        t.oid           as type_oid,
        null::oid       as class_oid,
        t.typname::text as old_name,
        string_to_array(d.description, ':') as comments,
        array[
            format_type(t.typbasetype, t.typtypmod)
        ] || coalesce(
            (
                select array_agg(pg_get_constraintdef(c.oid, true) order by c.conname)
                from pg_constraint c
                where c.contypid = t.oid and c.contype = 'c'
            ),
            '{}'::text[]
        ) as old_checks,
        coalesce(
            (
                select array_agg(c.conname::text order by c.conname)
                from pg_constraint c
                where c.contypid = t.oid
                  and c.contype = 'c'
            ),
            '{}'::text[]
        ) as old_constraint_names,
        '{}'::a_conf_attrs[] as attributes
    from pg_type t
    join pg_namespace n
      on n.oid = t.typnamespace
    join pg_description d
      on d.objoid = t.oid
     and d.classoid = 'pg_type'::regclass
     and d.objsubid = 0
    where t.typtype = 'd'
      and n.nspname = current_schema()
      and d.description like '$:%'
),

/* ============================================================
   4. OLD COMPOSITE TYPES FROM PG
   ============================================================ */
old_composites as (
    select
        'c'             as t_type_oid,
        t.oid           as type_oid,
        t.typrelid      as class_oid,
        t.typname::text as old_name,
        string_to_array(d.description,':')   as comments,
        '{}'::text[]    as old_checks,
        '{}'::text[]    as old_constraint_names,
        array(
            select (
                (string_to_array(ad.description,':'))[2]::a_attr_typ,
                (string_to_array(ad.description,':'))[3]::text,
                a.attname::text,
                (string_to_array(ad.description,':'))[4]::text,
                (string_to_array(ad.description,':'))[8]
            )::a_conf_attrs
            from pg_attribute a
            join pg_description ad
              on ad.objoid = a.attrelid
             and ad.classoid = 'pg_class'::regclass
             and ad.objsubid = a.attnum
            where a.attrelid = t.typrelid
              and a.attnum > 0
              and not a.attisdropped
              and ad.description like '$:%'
            order by a.attnum
        )::a_conf_attrs[] as attributes
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_description d
      on d.objoid = t.oid
     and d.classoid = 'pg_type'::regclass
     and d.objsubid = 0
    where t.typtype = 'c'
      and n.nspname = current_schema()
      and d.description like '$:%'
),

/* ============================================================
   5. OLD TABLE TYPES FROM PG
   ============================================================ */
old_tables as (
    select
        't'             as t_type_oid,
        null::oid       as type_oid,
        c.oid           as class_oid,
        c.relname::text as old_name,
        string_to_array(d.description,':')   as comments,
        '{}'::text[]    as old_checks,
        '{}'::text[]    as old_constraint_names,
        array(
            select (
                (string_to_array(ad.description,':'))[2]::a_attr_typ,
                (string_to_array(ad.description,':'))[3]::text,
                a.attname::text,
                (string_to_array(ad.description,':'))[4]::text,
                (string_to_array(ad.description,':'))[8]
            )::a_conf_attrs
            from pg_attribute a
            join pg_description ad
              on ad.objoid = a.attrelid
             and ad.classoid = 'pg_class'::regclass
             and ad.objsubid = a.attnum
            where a.attrelid = c.oid
              and a.attnum > 0
              and not a.attisdropped
              and ad.description like '$:%'
            order by a.attnum
        )::a_conf_attrs[] as attributes
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_description d
      on d.objoid = c.oid
     and d.classoid = 'pg_class'::regclass
     and d.objsubid = 0
    where c.relkind =  'r'
      and n.nspname = current_schema()
      and d.description like '$:%'
),
/* ============================================================
   6. PARSED OLD TYPES
   ============================================================ */
old_types as (
    select
        rr.type_oid,
        rr.class_oid,
        rr.comments[2]::a_t_typ      as t_typ,
        rr.comments[3]::a_type_typ   as typ,
        rr.comments[4]::text             as id,
        rr.old_name,
        rr.old_checks,
        rr.old_constraint_names,
        case
            when coalesce(rr.comments[5], '') = '' then '{}'::text[]
            else string_to_array(rr.comments[5], ',')
        end as sites,
        case
            when coalesce(rr.comments[6], '') = '' then '{}'::text[]
            else string_to_array(rr.comments[6], ',')
        end as before_write,
        case
            when coalesce(rr.comments[7], '') = '' then '{}'::text[]
            else string_to_array(rr.comments[7], ',')
        end as on_write,
        nullif(rr.comments[8], '') as register_periodicity,
        coalesce(string_to_array(nullif(rr.comments[9], ''), ','), '{}'::text[]) as before_delete,
        coalesce(string_to_array(nullif(rr.comments[10], ''), ','), '{}'::text[]) as on_delete,
        nullif(rr.comments[11], '') as numbering_scope,
        rr.attributes
    from (
    select * from old_domains
    union all
    select * from old_composites
    union all
    select * from old_tables
) rr
),
/* ============================================================
   7. MERGED OLD/NEW TYPES + ATTRIBUTES
   ============================================================ */
merged_types as (
    select
        o.type_oid,
        o.class_oid,
        CASE
            WHEN coalesce(n.t_typ, o.t_typ) IN ('d', 'f', 'u', 's') THEN 'domain'
            WHEN coalesce(n.t_typ, o.t_typ) IN ('c', 'r') THEN 'type'
            ELSE 'table'
        END as tt_typ,
        coalesce(n.t_typ, o.t_typ) as t_typ,
        o.t_typ as old_t_typ,
        n.t_typ as new_t_typ,
        coalesce(n.typ, o.typ) as typ,
        o.typ as old_typ,
        n.typ as new_typ,
        coalesce(n.id, o.id) as id,
        o.old_name,
        o.old_constraint_names,
        n.new_name,
        o.old_checks,
        n.new_checks,
        coalesce(n.sites, o.sites) as sites,
        coalesce(n.before_write, o.before_write) as before_write,
        coalesce(n.on_write, o.on_write) as on_write,
        coalesce(n.before_delete, o.before_delete) as before_delete,
        coalesce(n.on_delete, o.on_delete) as on_delete,
        n.numbering_scope as numbering_scope,
        n.numbering_series_id, n.auto_numbering, n.check_unique,
        o.register_periodicity as old_register_periodicity,
        n.register_periodicity as new_register_periodicity,
        n.register_periodicity as register_periodicity,
        coalesce((select array_agg(
                (
                    coalesce(na.typ, oa.typ),
                    coalesce(na.id,  oa.id),
                    oa.name,
                    oa.type,
                    na.name,
                    na.type,
                    oa.use_for,
                    na.use_for
                )::a_conf_attrs_restruct
                order by coalesce(oa.typ, na.typ), coalesce(na.id, oa.id)
            )
            from unnest(coalesce(o.attributes, '{}')::a_conf_attrs[]) oa
            full join unnest(coalesce(n.attributes, '{}')::a_conf_attrs[]) na
              on na.id = oa.id
             and (na.typ = oa.typ OR
                  (oa.typ = 'a' AND na.typ = 's' AND oa.name = na.name))
        ), '{}')::a_conf_attrs_restruct[] as attributes
    from old_types o
    full join new_types n
      on n.id  = o.id
     and n.t_typ  = o.t_typ
)
select * from merged_types;
-- The shadow compiler resolves every column by type ID. Keep the explicit
-- identity-conflict diagnostic in the planner, including duplicate input IDs.
CREATE INDEX ON pg_temp.tmp_types (id);
ANALYZE pg_temp.tmp_types;

BEGIN
IF EXISTS (
    SELECT 1
    FROM tmp_types x
    WHERE x.id !~ '^([0-9a-f]{4}|[1-6][0-9a-f]{4})$'
       OR CASE
            WHEN x.t_typ = 'f' THEN length(x.id) <> 4
            WHEN x.t_typ = 'u' THEN length(x.id) NOT IN (4, 5) OR length(x.id) = 5 AND left(x.id, 1) <> '2'
            WHEN x.t_typ = 'r' THEN length(x.id) <> 5 OR left(x.id, 1) <> '2'
            WHEN x.t_typ = 't' THEN length(x.id) <> 5 OR left(x.id, 1) NOT IN ('1', '3', '4', '5', '6')
            ELSE length(x.id) <> 5 OR left(x.id, 1) <> '1'
          END
) THEN
    RAISE EXCEPTION 'invalid hexadecimal type id/storage-prefix combination';
END IF;

IF EXISTS (
    SELECT 1
    FROM tmp_types x, unnest(x.attributes) a
    LEFT JOIN tmp_types target ON target.id = a.new_type
    WHERE a.new_name IS NOT NULL
      AND target.id IS NULL
) THEN
    RAISE EXCEPTION 'invalid PostgreSQL attribute type reference';
END IF;

conf_phase := 'typed-shadow-restructuring';
call a_log_debug(result.msg, ctx.is_debug, '1) plan and apply typed shadow restructuring ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
-- Shared domains are real app objects. Only the bootstrap declaration can admit
-- their physical identity; configuration publication never owns their DDL.
IF EXISTS (
    SELECT FROM tmp_types t JOIN a_solution_scalar s ON s.type_id = t.id OR s.domain_name = t.new_name
    WHERE t.new_name IS NOT NULL AND (t.new_typ::text <> 'md_shared_scalar' OR s.type_id <> t.id OR s.domain_name <> t.new_name)
) THEN RAISE EXCEPTION 'Configuration type conflicts with an installed shared scalar identity'; END IF;
IF EXISTS (
    SELECT FROM tmp_types t
    LEFT JOIN a_solution_scalar s ON s.type_id = t.id AND s.domain_name = t.new_name
    LEFT JOIN pg_catalog.pg_type d ON d.typname = s.domain_name AND d.typnamespace = 'app'::regnamespace AND d.typtype = 'd'
    WHERE t.new_typ::text = 'md_shared_scalar' AND
        (d.oid IS NULL OR t.t_typ <> 'd' OR t.old_name IS NOT NULL OR cardinality(t.new_checks) <> 0
         OR to_regtype(format('%I.%I', current_schema(), t.new_name)) IS NOT NULL)
) THEN RAISE EXCEPTION 'Shared scalar does not match the installed app domain'; END IF;
IF EXISTS (
    SELECT FROM tmp_types owner, unnest(owner.attributes) field
    JOIN a_solution_scalar s ON s.type_id = field.new_type
    WHERE owner.new_typ IN ('md_independent_info_register','md_info_register','md_accumulation_register','md_turnover_register','md_accounting_register')
        AND field.new_name IS NOT NULL AND field.typ <> 'a'
) THEN RAISE EXCEPTION 'Shared scalar register fields must be attributes'; END IF;

-- Existing installations acquire namespace lookup when a shared domain is published.
-- Table privileges and the runtime search_path remain independent of schema USAGE.
IF EXISTS (SELECT FROM tmp_types WHERE new_typ::text = 'md_shared_scalar')
    AND NOT pg_catalog.has_schema_privilege('r1_runtime','app','USAGE') THEN
    GRANT USAGE ON SCHEMA app TO r1_runtime;
    IF NOT pg_catalog.has_schema_privilege('r1_runtime', 'app', 'USAGE') THEN
      RAISE EXCEPTION 'The owner of schema app must grant USAGE on it to r1_runtime before publishing shared domains';
    END IF;
END IF;
UPDATE tmp_types t SET old_name = t.new_name, old_typ = t.new_typ, old_t_typ = t.new_t_typ,
    old_checks = t.new_checks, type_oid = d.oid
FROM a_solution_scalar s JOIN pg_catalog.pg_type d ON d.typname = s.domain_name AND d.typnamespace = 'app'::regnamespace
WHERE t.new_typ::text = 'md_shared_scalar' AND t.id = s.type_id;
UPDATE a_solution_scalar s SET published_sites = (
    SELECT t.sites::uuid[] FROM tmp_types t WHERE t.new_typ::text = 'md_shared_scalar' AND t.id = s.type_id
);
-- Capture the old descriptor by stable field ID before the shadow replaces its relation.
DROP TABLE IF EXISTS pg_temp.tmp_hierarchy_use;
CREATE TEMP TABLE tmp_hierarchy_use ON COMMIT DROP AS
SELECT t.id AS owner_id, a.id AS field_id,
       col.attnotnull,
       nullif(split_part(col_description(t.class_oid, col.attnum), ':', 8), '') AS use_for,
       EXISTS (SELECT FROM unnest(t.attributes) old_field WHERE old_field.old_name = 'is_group$') AS had_groups
FROM tmp_types t CROSS JOIN LATERAL unnest(t.attributes) a
LEFT JOIN pg_attribute col ON col.attrelid = t.class_oid AND col.attname = a.old_name AND NOT col.attisdropped
WHERE t.new_typ IN ('md_catalog','md_characteristic_type_plan','md_chart_of_accounts') AND t.t_typ = 't'
  AND t.class_oid IS NOT NULL AND a.old_name IS NOT NULL;
CREATE INDEX ON pg_temp.tmp_hierarchy_use (owner_id, field_id);
ANALYZE pg_temp.tmp_hierarchy_use;
DELETE FROM a_numerator_map;
INSERT INTO a_numerator_map(id,name,code_type,periodicity,check_unique)
    SELECT id,name,code_type,periodicity,check_unique FROM jsonb_to_recordset(in_json->'numerators')
        AS n(id text,name text,code_type text,periodicity text,check_unique boolean);
conf_phase := 'shadow';
CALL a_conf_restructure_shadow(ctx, result, in_json);

-- Keep the array in a local variable so array_append can grow it in place.
-- Passing result.msg through an INOUT call for each command copies the log.
publication_messages := result.msg;
conf_phase := 'comments';
call a_log_debug(publication_messages, ctx.is_debug, '21) rebuild comments ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN
    SELECT *
    FROM tmp_types x
    WHERE x.new_name IS NOT NULL AND x.new_typ::text <> 'md_shared_scalar'
LOOP
    metadata_comment := '$:' || r.t_typ || ':' || r.typ || ':' || r.id || ':' ||
        coalesce(array_to_string(r.sites, ','), '') || ':' ||
        coalesce(array_to_string(r.before_write, ','), '') || ':' ||
        coalesce(array_to_string(r.on_write, ','), '') || ':' ||
        coalesce(r.register_periodicity, '') || ':' ||
        coalesce(array_to_string(r.before_delete, ','), '') || ':' ||
        coalesce(array_to_string(r.on_delete, ','), '') || ':' ||
        coalesce(r.numbering_scope, '') || ':' || coalesce(r.numbering_series_id, '') || ':' ||
        coalesce(r.auto_numbering::text, '') || ':' || coalesce(r.check_unique::text, '');
    -- Compare the live object, including metadata-only edits. A shadow has
    -- a new OID, so the old object's description must never suppress its DDL.
    IF NOT r.affected AND metadata_comment = (CASE WHEN r.t_typ = 't'
        THEN obj_description(r.class_oid, 'pg_class') ELSE obj_description(r.type_oid, 'pg_type') END)
    THEN CONTINUE; END IF;
    sql_cmd := format('COMMENT ON %s %I IS %L', r.tt_typ, r.new_name, metadata_comment);
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
END LOOP;

-- Column comments depend only on the incoming definition. Expand each
-- owner once, including fields of raw and ordinary composites. Dropped
-- attributes exist only in the old half of tmp_types.
FOR r IN
    SELECT x.t_typ, x.new_name AS obj_name, a.typ AS attr_typ,
           trim(both '"' from a.id::text) AS attr_id, a.new_name AS attr_name,
           a.new_type, a.included_in_representation, a.included_in_search_representation,
           a.indexing, a.use_for, a.is_master, a.deny_incomplete_values, d.description AS old_comment
    FROM jsonb_to_recordset(in_json -> 'types') x(id text, t_typ text, new_name text, attributes jsonb)
    JOIN pg_temp.tmp_types t ON t.id = x.id
    CROSS JOIN LATERAL jsonb_to_recordset(x.attributes) a(
        typ text, id jsonb, new_name text, new_type text, included_in_representation text,
        included_in_search_representation text, indexing text, use_for text, is_master text, deny_incomplete_values boolean)
    LEFT JOIN pg_attribute col ON NOT t.affected AND col.attrelid = t.class_oid
        AND col.attname = a.new_name AND col.attnum > 0 AND NOT col.attisdropped
    LEFT JOIN pg_description d ON d.classoid = 'pg_class'::regclass
        AND d.objoid = col.attrelid AND d.objsubid = col.attnum
    WHERE x.t_typ IN ('t','c','r') AND x.new_name IS NOT NULL AND a.new_name IS NOT NULL
LOOP
    metadata_comment := '$:'||r.attr_typ||':'||r.attr_id||':'||r.new_type||':'||coalesce(r.included_in_representation, '')||':'||
        coalesce(r.included_in_search_representation, '')||':'||coalesce(r.indexing, 'Auto')||
        CASE WHEN r.deny_incomplete_values THEN ':'||coalesce(r.use_for, '')||':'||coalesce(r.is_master, '')||':true'
             WHEN r.t_typ = 't' AND r.is_master = 'true' THEN ':'||coalesce(r.use_for, '')||':true'
             ELSE coalesce(':'||r.use_for, '') END;
    IF metadata_comment = r.old_comment THEN CONTINUE; END IF;
    sql_cmd := format('COMMENT ON COLUMN %I.%I IS %L', r.obj_name, r.attr_name, metadata_comment);
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
END LOOP;

conf_phase := 'rls-and-reconcile-runtime-select-grants';
call a_log_debug(publication_messages, ctx.is_debug, '21.1) enable RLS and reconcile runtime SELECT grants ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
sql_cmd := format('GRANT USAGE ON SCHEMA %I TO r1_runtime', current_schema());
IF ctx.is_debug THEN
    publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
END IF;
EXECUTE sql_cmd;
FOR r IN
    SELECT x.id, x.new_name AS table_name, x.typ AS metadata_type, c.relrowsecurity,
           -- Only the plain read-only table grant is eligible. Keep the
           -- REVOKE path for column grants, grant options and other owners.
           x.old_name=x.new_name AND x.class_oid=c.oid AND NOT x.affected
           AND left(x.new_name,2)<>'a_' AND x.typ IN ('md_catalog','md_document','md_enum')
           AND c.relowner=current_user::regrole
           AND (SELECT count(*)=1 AND bool_and(g.privilege_type='SELECT'
                        AND NOT g.is_grantable AND g.grantor=c.relowner)
                FROM aclexplode(c.relacl) g WHERE g.grantee='r1_runtime'::regrole)
           AND NOT EXISTS (
               SELECT FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) ca
                WHERE a.attrelid=c.oid AND a.attacl IS NOT NULL
                  AND ca.grantee='r1_runtime'::regrole) AS grants_current
    FROM tmp_types x
    LEFT JOIN pg_class c ON c.relnamespace = current_schema()::regnamespace AND c.relname = x.new_name
    WHERE x.t_typ = 't'
      AND x.new_name IS NOT NULL
LOOP
    -- ENABLE takes ACCESS EXCLUSIVE even if the table already has RLS.
    IF r.relrowsecurity IS NOT TRUE THEN
        sql_cmd := format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', current_schema(), r.table_name);
        IF ctx.is_debug THEN
            publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
        END IF;
        EXECUTE sql_cmd;
    END IF;
    IF r.grants_current THEN CONTINUE; END IF;
    IF left(r.table_name, 2) = 'a_' THEN
        sql_cmd := format('REVOKE SELECT ON TABLE %I.%I FROM r1_runtime', current_schema(), r.table_name);
    ELSE
        sql_cmd := format('GRANT SELECT ON TABLE %I.%I TO r1_runtime', current_schema(), r.table_name);
    END IF;
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
    sql_cmd := format('REVOKE INSERT, UPDATE, DELETE ON TABLE %I.%I FROM r1_runtime', current_schema(), r.table_name);
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
    IF r.metadata_type = 'md_independent_info_register' AND left(r.id, 1) = '1' THEN
        sql_cmd := format('GRANT INSERT, UPDATE, DELETE ON TABLE %I.%I TO r1_runtime', current_schema(), r.table_name);
        IF ctx.is_debug THEN
            publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
        END IF;
        EXECUTE sql_cmd;
    END IF;
END LOOP;

conf_phase := 'type-and-field-maps';
call a_log_debug(publication_messages, ctx.is_debug, '22) refresh type and field maps ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
call a_call_conf_refresh_type_map();

-- Apply an edited field scope to existing rows. An unchanged publication does no row updates.
FOR r IN
    SELECT f.*, ft.typ AS value_kind, (f.field_typ = 't' OR ft.t_typ NOT IN ('u','s')) AS required,
           a_conf_json_value_sql('field', f.field_type_id, f.field_typ, NULL) AS empty_expr
      FROM a_type_field_map f JOIN a_type_map ft ON ft.id = f.field_type_id JOIN tmp_hierarchy_use old ON old.owner_id = f.owner_id AND old.field_id = f.field_id
     WHERE (old.use_for IS DISTINCT FROM f.use_for
            AND (old.use_for IN ('for_item','for_folder') OR f.use_for IN ('for_item','for_folder')))
        OR (f.use_for IN ('for_item','for_folder') AND old.attnotnull)
        OR (f.use_for = 'for_folder_and_item' AND NOT old.attnotnull AND (f.field_typ = 't' OR ft.t_typ NOT IN ('u','s')))
LOOP
    IF r.use_for IN ('for_item','for_folder') THEN
        EXECUTE format('ALTER TABLE %I ALTER COLUMN %I DROP NOT NULL', r.owner_name, r.field_name);
        IF r.value_kind = 'md_blob' AND to_regclass(format('%I.a_blob',current_schema())) IS NOT NULL THEN
            EXECUTE format('DELETE FROM a_blob b USING %I o WHERE b.owner = o."ref$" AND b.field_id = $1 AND o."is_group$" = $2',
                r.owner_name) USING r.field_id::integer, r.use_for = 'for_item';
        END IF;
        EXECUTE format('UPDATE %I SET %I = NULL WHERE "is_group$" = $1 AND %I IS DISTINCT FROM NULL',
            r.owner_name, r.field_name, r.field_name) USING r.use_for = 'for_item';
        IF r.required THEN
            EXECUTE format('UPDATE %I SET %I = %s WHERE "is_group$" = $1 AND %I IS NOT DISTINCT FROM NULL',
                r.owner_name, r.field_name, r.empty_expr, r.field_name) USING r.use_for = 'for_folder';
        END IF;
    ELSIF r.required THEN
        EXECUTE format('UPDATE %I SET %I = %s WHERE %I IS NOT DISTINCT FROM NULL', r.owner_name, r.field_name, r.empty_expr, r.field_name);
        EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET NOT NULL', r.owner_name, r.field_name);
    END IF;
END LOOP;

conf_phase := 'typed-reference-presentation-functions';
call a_log_debug(publication_messages, ctx.is_debug, '22.0) publish typed reference presentation functions ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
call a_call_conf_publish_presentations(in_json -> 'types');

conf_phase := 'representation-indexes';
call a_log_debug(publication_messages, ctx.is_debug, '22.0.1) reconcile representation indexes ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
call a_call_conf_publish_representation_indexes(publication_messages);

conf_phase := 'recorder-register-indexes';
call a_log_debug(publication_messages, ctx.is_debug, '22.0.2) reconcile recorder-register indexes ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
call a_call_conf_publish_register_indexes(publication_messages);

conf_phase := 'derived-dynamic-view-value-role-capabilities';
call a_log_debug(publication_messages, ctx.is_debug, '22.1) recreate derived Dynamic View value-role capabilities ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
DROP TABLE IF EXISTS a_dynamic_query_value_role_map CASCADE;
CREATE TABLE a_dynamic_query_value_role_map (
    value_type_id text NOT NULL,
    is_array boolean NOT NULL,
    value_role_code integer NOT NULL,
    field_typ a_attr_typ NOT NULL,
    CONSTRAINT a_dynamic_query_value_role_map_pk PRIMARY KEY (value_type_id, is_array),
    CONSTRAINT a_dynamic_query_value_role_map_role_uk UNIQUE (value_type_id, value_role_code),
    CONSTRAINT a_dynamic_query_value_role_map_type_id_ck
        CHECK (value_type_id ~ '^([0-9a-f]{4}|1[0-9a-f]{4})$'),
    CONSTRAINT a_dynamic_query_value_role_map_role_ck CHECK (value_role_code < 0),
    CONSTRAINT a_dynamic_query_value_role_map_field_typ_ck CHECK (field_typ IN ('a', 'e', 't', 'q'))
);
FOR r IN
    SELECT capability.value
      FROM jsonb_array_elements(in_json -> 'dynamic_query_value_roles') capability(value)
     WHERE jsonb_typeof(capability.value) IS DISTINCT FROM 'object'
        OR (SELECT count(*) FROM jsonb_object_keys(capability.value)) <> 4
        OR NOT capability.value ?& ARRAY['value_type_id', 'is_array', 'value_role_code', 'field_typ']
        OR jsonb_typeof(capability.value -> 'value_type_id') IS DISTINCT FROM 'string'
        OR jsonb_typeof(capability.value -> 'is_array') IS DISTINCT FROM 'boolean'
        OR jsonb_typeof(capability.value -> 'value_role_code') IS DISTINCT FROM 'number'
        OR jsonb_typeof(capability.value -> 'field_typ') IS DISTINCT FROM 'string'
        OR coalesce(capability.value ->> 'value_type_id', '') !~ '^([0-9a-f]{4}|1[0-9a-f]{4})$'
        OR coalesce(capability.value ->> 'value_role_code', '') !~ '^-[1-9][0-9]*$'
        OR coalesce(capability.value ->> 'field_typ', '') NOT IN ('a', 'e', 't', 'q')
     LIMIT 1
LOOP
    RAISE EXCEPTION 'Dynamic View value-role capability is malformed: %', r.value;
END LOOP;
INSERT INTO a_dynamic_query_value_role_map(value_type_id, is_array, value_role_code, field_typ)
SELECT capability.value_type_id,
       capability.is_array,
       capability.value_role_code,
       capability.field_typ::a_attr_typ
  FROM jsonb_to_recordset(in_json -> 'dynamic_query_value_roles') AS capability(
      value_type_id text,
      is_array boolean,
      value_role_code integer,
      field_typ text
  );
SELECT capability.value_type_id
  INTO r
  FROM a_dynamic_query_value_role_map capability
  LEFT JOIN a_type_map type_map ON type_map.id = capability.value_type_id
 WHERE type_map.id IS NULL
 ORDER BY capability.value_type_id
 LIMIT 1;
IF FOUND THEN
    RAISE EXCEPTION 'Dynamic View value-role capability references unavailable type %', r.value_type_id;
END IF;
ALTER TABLE a_dynamic_query_value_role_map ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON TABLE a_dynamic_query_value_role_map FROM r1_runtime;

conf_phase := 'active-dynamic-view-publication-map';
call a_log_debug(publication_messages, ctx.is_debug, '22.2) recreate active Dynamic View publication map ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
DROP TABLE IF EXISTS a_dynamic_view_map CASCADE;
CREATE TABLE a_dynamic_view_map (
    view_ref uuid NOT NULL,
    main_type_id text,
    key_type text NOT NULL,
    key_fields text[] NOT NULL,
    sites a_site_ref[] NOT NULL,
    source_kind text NOT NULL,
    source_relation_oid oid NOT NULL,
    required_recorder boolean NOT NULL,
    register_source_type_id text,
    register_result_type_id text,
    register_operation text,
    parameter_schema jsonb NOT NULL DEFAULT '[]'::jsonb,
    source_sql text,
    nonnull_columns text[] NOT NULL DEFAULT '{}',
    CONSTRAINT a_dynamic_view_map_pk PRIMARY KEY (view_ref),
    CONSTRAINT a_dynamic_view_map_main_type_id_ck CHECK (main_type_id IS NULL OR main_type_id ~ '^1[0-9a-f]{4}$'),
    CONSTRAINT a_dynamic_view_map_key_type_ck CHECK (key_type IN ('field_value', 'row_key') AND cardinality(key_fields) > 0),
    CONSTRAINT a_dynamic_view_map_source_kind_ck CHECK (source_kind IN ('table', 'view', 'register_virtual'))
);
CREATE INDEX a_dynamic_view_map_main_type_id_idx ON a_dynamic_view_map (main_type_id);
CREATE INDEX a_dynamic_view_map_source_relation_oid_idx ON a_dynamic_view_map (source_relation_oid);
ALTER TABLE a_dynamic_view_map ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON TABLE a_dynamic_view_map FROM r1_runtime;
SELECT roles.rolname
  INTO platform_role
  FROM pg_proc procedures
  JOIN pg_namespace namespaces ON namespaces.oid = procedures.pronamespace
  JOIN pg_roles roles ON roles.oid = procedures.proowner
 WHERE namespaces.nspname = current_schema()
   AND procedures.proname = 'a_call_dba'
   AND procedures.prokind = 'p'
 ORDER BY procedures.oid DESC
 LIMIT 1;
IF platform_role IS NULL THEN
    RAISE EXCEPTION 'Cannot resolve the platform database role from a_call_dba owner';
END IF;
EXECUTE format(
    'CREATE POLICY a_rls_platform ON %I.a_dynamic_query_value_role_map AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
    current_schema(),
    platform_role
);
EXECUTE format(
    'CREATE POLICY a_rls_platform ON %I.a_dynamic_view_map AS PERMISSIVE FOR ALL TO %I USING (true) WITH CHECK (true)',
    current_schema(),
    platform_role
);

-- Settings are singletons regardless of their configuration-owned attributes.
-- This shared publication stage also runs after the active shadow restructuring.
FOR r IN SELECT id, type_name FROM a_type_map WHERE typ = 'md_settings' AND t_typ = 't'
LOOP
    IF (SELECT jsonb_array_length(x.predefined_values) FROM jsonb_to_recordset(in_json -> 'types')
        AS x(id text, predefined_values jsonb) WHERE x.id = r.id) IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'Settings requires exactly one predefined value. type_id=%', r.id;
    END IF;
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS %I ON %I ((true))',
        'uq_settings_' || r.id, r.type_name);
END LOOP;

conf_phase := 'predefined-persistent-values';
call a_log_debug(publication_messages, ctx.is_debug, '23) upsert predefined persistent values ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
unchanged_enums := a_conf_unchanged_enums(in_json -> 'types');
FOR r IN
    SELECT x.id AS type_id,
           tm.type_name,
           tm.typ,
           jsonb_array_length(x.predefined_values) AS predefined_count,
           NOT c.relhastriggers AND NOT c.relhasrules AND tm.type_name <> 'md_dynamic_view'
               AND tm.typ IN ('md_enum','md_catalog','md_characteristic_type_plan',
                              'md_chart_of_accounts','md_settings') AS skip_equal,
           predefined.value AS value_json
    FROM jsonb_to_recordset(coalesce(in_json -> 'types', '[]'::jsonb)) AS x(
        t_typ text,
        id text,
        predefined_values jsonb
    )
    JOIN a_type_map tm
      ON tm.id = x.id
     AND tm.t_typ = 't'
    LEFT JOIN pg_class c ON c.oid = tm.class_oid
    CROSS JOIN LATERAL jsonb_array_elements(
        coalesce(x.predefined_values, '[]'::jsonb)
    ) AS predefined(value)
    WHERE x.t_typ = 't' AND x.id <> ALL(unchanged_enums)
LOOP
    value_json := r.value_json;
    IF r.typ = 'md_settings' THEN
        IF r.predefined_count IS DISTINCT FROM 1 THEN
            RAISE EXCEPTION 'Settings requires exactly one predefined value. type_id=%', r.type_id;
        END IF;
    END IF;
    IF value_json IS NULL OR jsonb_typeof(value_json) <> 'object' THEN
        RAISE EXCEPTION 'Predefined value must be a JSON object. type_id=%, value=%', r.type_id, value_json;
    END IF;

    IF jsonb_typeof(value_json -> 'ref') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'Predefined value ref must be a UUID string. type_id=%, value=%', r.type_id, value_json;
    END IF;
    value_ref := (value_json ->> 'ref')::uuid;
    IF right(value_ref::text, 4) <> right(r.type_id, 4) THEN
        RAISE EXCEPTION 'Predefined value ref suffix does not match type. type_id=%, ref=%', r.type_id, value_ref;
    END IF;

    value_fields := value_json -> 'fields';
    IF value_fields IS NULL OR jsonb_typeof(value_fields) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Predefined value fields must be a JSON object. type_id=%, ref=%', r.type_id, value_ref;
    END IF;

    SELECT f.field_name,
           ft.type_name
    INTO ref_field_name,
         ref_type_name
    FROM a_type_field_map f
    JOIN a_type_map ft
      ON ft.id = f.field_type_id
    WHERE f.owner_id = r.type_id
      AND f.field_name = 'ref$';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Predefined value owner has no ref field. type_id=%', r.type_id;
    END IF;

    IF r.typ IN ('md_catalog','md_characteristic_type_plan','md_chart_of_accounts')
       AND EXISTS (SELECT FROM tmp_hierarchy_use h WHERE h.owner_id=r.type_id AND h.field_id='-7' AND h.had_groups)
       AND EXISTS (SELECT FROM a_type_field_map WHERE owner_id=r.type_id AND field_id='-7') THEN
        EXECUTE format('SELECT "is_group$" FROM %I WHERE "ref$"=$1', r.type_name) INTO persisted_kind USING value_ref;
        IF persisted_kind IS NOT NULL AND persisted_kind <> coalesce((value_fields->>'-7')::boolean,false) THEN
            RAISE EXCEPTION 'Existing predefined record % in % cannot change between item and folder', value_ref, r.type_name;
        END IF;
    END IF;

    col_sqls := ARRAY[format('%I', ref_field_name)];
    val_sqls := ARRAY[format('%L::%I', value_ref::text, ref_type_name)];
    update_sqls := '{}';
    changed_sqls := '{}';

    FOR r2 IN
        SELECT f.field_typ,
               f.field_id,
               f.use_for,
               f.field_name,
               f.field_type_id,
               ft.type_name AS field_type_name
        FROM a_type_field_map f
        JOIN a_type_map ft ON ft.id = f.field_type_id
        WHERE f.owner_id = r.type_id
          AND f.field_name <> ref_field_name
        ORDER BY f.attnum
    LOOP
        IF r2.field_name = 'predefined_name$' AND (
            value_fields -> r2.field_id IS NULL OR
            jsonb_typeof(value_fields -> r2.field_id) = 'null'
        ) THEN
            /* Absence of configuration-owned predefined identity is physical SQL NULL. */
            value_expr := format('NULL::%I', r2.field_type_name);
        ELSIF r2.use_for = (CASE WHEN coalesce((value_fields->>'-7')::boolean,false)
                         THEN 'for_item' ELSE 'for_folder' END) THEN
            value_expr := 'NULL';
        ELSE
            value_expr := a_conf_json_value_sql(
                'field',
                r2.field_type_id,
                r2.field_typ,
                value_fields -> r2.field_id
            );
        END IF;
        col_sqls := col_sqls || format('%I', r2.field_name);
        val_sqls := val_sqls || value_expr;
        -- Form-owned view definitions are executable configuration. Ordinary catalog rows retain user edits.
        IF r.type_name = 'md_dynamic_view' OR r.typ NOT IN ('md_catalog', 'md_characteristic_type_plan', 'md_chart_of_accounts') OR r2.field_name = 'predefined_name$' THEN
            update_sqls := update_sqls || format('%1$I = EXCLUDED.%1$I', r2.field_name);
            -- Compare exactly the columns publication owns. Do not suppress
            -- row events on a table with triggers or rewrite rules.
            IF r.skip_equal THEN
                changed_sqls := array_append(changed_sqls,
                    format('published.%1$I IS DISTINCT FROM EXCLUDED.%1$I', r2.field_name));
            END IF;
        END IF;
    END LOOP;

    IF r.typ = 'md_settings' THEN
        -- Initial payload is a default, not an overwrite of the runtime setting.
        -- Existing singleton identity is retained, including earlier ordinary UUID rows.
        sql_cmd := format('INSERT INTO %I (%s) SELECT %s WHERE NOT EXISTS (SELECT 1 FROM %I) ON CONFLICT DO NOTHING',
            r.type_name, array_to_string(col_sqls, ', '), array_to_string(val_sqls, ', '), r.type_name);
        EXECUTE sql_cmd;
        -- Presentation follows metadata even when business setting values were edited.
        SELECT f.field_type_id, f.field_typ INTO r2 FROM a_type_field_map f
            WHERE f.owner_id = r.type_id AND f.field_name = 'description$';
        value_expr := a_conf_json_value_sql('field', r2.field_type_id, r2.field_typ, value_fields -> '-2');
        sql_cmd := format('UPDATE %I SET %I = %s', r.type_name, 'description$', value_expr);
        IF r.skip_equal THEN
            sql_cmd := sql_cmd || format(' WHERE %I IS DISTINCT FROM %s', 'description$', value_expr);
        END IF;
    ELSIF array_length(update_sqls, 1) IS NULL THEN
        sql_cmd := format(
            'INSERT INTO %I (%s) VALUES (%s) ON CONFLICT (%I) DO NOTHING',
            r.type_name,
            array_to_string(col_sqls, ', '),
            array_to_string(val_sqls, ', '),
            ref_field_name
        );
    ELSE
        sql_cmd := format(
            'INSERT INTO %I AS published (%s) VALUES (%s) ON CONFLICT (%I) DO UPDATE SET %s',
            r.type_name,
            array_to_string(col_sqls, ', '),
            array_to_string(val_sqls, ', '),
            ref_field_name,
            array_to_string(update_sqls, ', ')
        );
        IF cardinality(changed_sqls) > 0 THEN
            sql_cmd := sql_cmd || ' WHERE ' || array_to_string(changed_sqls, ' OR ');
        END IF;
    END IF;

    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
    accounting_coa := in_json->'accounting_bindings'->'coa'->r.type_id;
    IF r.typ = 'md_chart_of_accounts' OR (r.typ = 'md_characteristic_type_plan' AND EXISTS (
        SELECT FROM jsonb_each(in_json->'accounting_bindings'->'coa') p WHERE p.value->>'plan_type_id'=r.type_id
    )) THEN
        EXECUTE format('SELECT to_jsonb(t) FROM (VALUES (%s)) t(%s)',
            array_to_string(val_sqls, ', '), array_to_string(col_sqls, ', ')) INTO STRICT accounting_defaults;
        CALL a_accounting_publish_defaults(r.type_id, r.type_name, accounting_coa, accounting_defaults);
    END IF;
END LOOP;

-- A predefined parent can follow its child in source order. Check references only
-- after the complete batch is visible in this publication transaction.
FOR r IN
    SELECT tm.type_name, pv.value->>'ref' AS ref, pv.value->'fields'->>'-6' AS parent,
           EXISTS (SELECT FROM a_type_field_map k WHERE k.owner_id=tm.id AND k.field_id='-7') AS has_kind
    FROM jsonb_to_recordset(in_json->'types') x(id text, predefined_values jsonb)
    JOIN a_type_map tm ON tm.id=x.id AND tm.t_typ='t'
    JOIN a_type_field_map p ON p.owner_id=tm.id AND p.field_id='-6'
    CROSS JOIN LATERAL jsonb_array_elements(x.predefined_values) pv(value)
    WHERE (pv.value->'fields'->>'-6')::uuid > '00000000-0000-0000-0000-00000000ffff'::uuid
LOOP
    hierarchy_error := a_parent_hierarchy_error(r.type_name, r.ref::uuid, r.parent::uuid, r.has_kind);
    IF hierarchy_error IS NOT NULL THEN RAISE EXCEPTION 'Invalid predefined record % in %: %', r.ref, r.type_name, hierarchy_error; END IF;
END LOOP;

conf_phase := 'detached-predefined-names';
call a_log_debug(publication_messages, ctx.is_debug, '24) clear detached predefined names ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN
    SELECT x.id AS type_id,
           tm.type_name,
           tm.typ,
           coalesce(x.predefined_values, '[]'::jsonb) AS predefined_values,
            tm.class_oid,
           ref_field.field_name AS ref_field_name,
           name_field.field_name AS name_field_name
    FROM jsonb_to_recordset(coalesce(in_json -> 'types', '[]'::jsonb)) AS x(
        t_typ text,
        id text,
        predefined_values jsonb
    )
    JOIN a_type_map tm
      ON tm.id = x.id
     AND tm.t_typ = 't'
    JOIN a_type_field_map ref_field
      ON ref_field.owner_id = x.id
     AND ref_field.field_name = 'ref$'
    JOIN a_type_field_map name_field
      ON name_field.owner_id = x.id
     AND name_field.field_name = 'predefined_name$'
    WHERE x.t_typ = 't'
      AND tm.typ NOT IN ('md_settings','md_exchange_plan')
      AND x.id <> ALL(unchanged_enums)
LOOP
    IF jsonb_typeof(r.predefined_values) <> 'array' THEN
        RAISE EXCEPTION 'predefined_values must be a JSON array. type_id=%, value=%',
            r.type_id, r.predefined_values;
    END IF;
    -- An UPDATE opens every index even when the heap has never had a page.
    -- Serialize with writers before relying on its size. Keep the normal
    -- statement for rules, triggers, inheritance and non-heap relations.
    IF pg_relation_size(r.class_oid) = 0 THEN
        EXECUTE format('LOCK TABLE ONLY %I.%I IN SHARE MODE', current_schema(), r.type_name);
        IF EXISTS (
            SELECT FROM pg_class c JOIN pg_am am ON am.oid=c.relam
            WHERE c.oid=r.class_oid AND c.relkind='r' AND am.amname='heap'
              AND NOT (c.relhastriggers OR c.relhasrules OR c.relhassubclass OR c.relispartition)
              AND pg_relation_size(c.oid)=0
        ) THEN CONTINUE; END IF;
    END IF;
    detached_set := format('%I = NULL', r.name_field_name);
    accounting_coa := in_json->'accounting_bindings'->'coa'->r.type_id;
    IF r.typ = 'md_chart_of_accounts' OR (r.typ = 'md_characteristic_type_plan' AND EXISTS (
        SELECT FROM jsonb_each(in_json->'accounting_bindings'->'coa') p WHERE p.value->>'plan_type_id'=r.type_id
    )) THEN
        IF EXISTS (SELECT FROM a_type_field_map WHERE owner_id=r.type_id AND field_name='is_deleted$') THEN
            detached_set := detached_set || ', "is_deleted$"=true';
        END IF;
        IF accounting_coa->>'ext_dim_field' IS NOT NULL THEN
            detached_set := detached_set || format(
                ', %1$I=ARRAY(SELECT jsonb_populate_record(e, ''{"predefined$":false}'') FROM unnest(t.%1$I) e)',
                accounting_coa->>'ext_dim_field');
        END IF;
    END IF;
    sql_cmd := format(
        'UPDATE %I t SET %s WHERE %I IS NOT NULL AND NOT EXISTS (' ||
        'SELECT 1 FROM jsonb_array_elements($1) predefined(value) ' ||
        'WHERE (predefined.value ->> ''ref'')::uuid = %I)',
        r.type_name,
        detached_set,
        r.name_field_name,
        r.ref_field_name
    );
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd USING r.predefined_values;
END LOOP;
DELETE FROM a_accounting_predefined_defaults d WHERE NOT EXISTS (
    SELECT FROM jsonb_to_recordset(in_json->'types') t(id text, predefined_values jsonb)
    CROSS JOIN LATERAL jsonb_array_elements(t.predefined_values) p
    WHERE t.id=d.type_id AND (p->>'ref')::uuid=d.ref
);

conf_phase := 'accounting-bindings-and-publish-accounting-auxiliary-tables';
call a_log_debug(publication_messages, ctx.is_debug, '23.9) store accounting bindings and publish accounting auxiliary tables ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
INSERT INTO a_accounting_binding_store (id, bindings)
VALUES (1, coalesce(in_json -> 'accounting_bindings', '{"coa":{},"register":{}}'::jsonb))
ON CONFLICT (id) DO UPDATE SET bindings = EXCLUDED.bindings;
CALL a_call_conf_publish_accounting_tables(in_json->'types');

conf_phase := 'compiled-register-query-functions';
call a_log_debug(publication_messages, ctx.is_debug, '24.0) create compiled register-query functions ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
CREATE TABLE a_generated_register_function_map (
    function_oid oid NOT NULL,
    function_identity text NOT NULL,
    view_ref uuid NOT NULL,
    source_type_id text NOT NULL,
    result_type_id text NOT NULL,
    function_name text NOT NULL,
    PRIMARY KEY (function_oid, view_ref)
);
ALTER TABLE a_generated_register_function_map ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON TABLE a_generated_register_function_map FROM r1_runtime;
CREATE TABLE a_generated_register_domain_map (domain_name text PRIMARY KEY, access_oid oid UNIQUE);
ALTER TABLE a_generated_register_domain_map ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON TABLE a_generated_register_domain_map FROM r1_runtime;
FOR r IN
    -- Both the configuration API and dynamic views may publish overloads
    -- distinguished by a query-shape domain. Install each domain only once.
    SELECT function_json.value ->> 'discriminatorName' AS domain_name
    FROM jsonb_array_elements(coalesce(in_json -> 'register_functions', '[]'::jsonb)) AS function_json(value)
    WHERE function_json.value ? 'discriminatorName'
    UNION
    SELECT function_json.value ->> 'discriminatorName' AS domain_name
    FROM jsonb_array_elements(in_json -> 'dynamic_views') AS view_json(value)
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(view_json.value -> 'register_functions', '[]'::jsonb))
        AS function_json(value)
    WHERE function_json.value ? 'discriminatorName'
LOOP
    IF r.domain_name !~ '^a_rq_shape_[0-9a-f]{16}$' THEN
        RAISE EXCEPTION 'Malformed generated register query-shape domain: %', r.domain_name;
    END IF;
    EXECUTE format('CREATE DOMAIN %I AS boolean CHECK (VALUE IS TRUE)', r.domain_name);
    EXECUTE format('REVOKE ALL ON TYPE %I FROM PUBLIC', r.domain_name);
    EXECUTE format('GRANT USAGE ON TYPE %I TO r1_runtime', r.domain_name);
    INSERT INTO a_generated_register_domain_map (domain_name) VALUES (r.domain_name);
END LOOP;
FOR r IN
    SELECT generated.view_ref,
           generated.function_json ->> 'name' AS function_name,
           generated.function_json ->> 'signature' AS function_signature,
           generated.function_json ->> 'sql' AS function_sql,
           generated.function_json ->> 'discriminatorName' AS shape,
           generated.function_json ->> 'accessQuery' AS access_query,
           generated.function_json ->> 'sourceTypeId' AS source_type_id,
           generated.function_json ->> 'resultTypeId' AS result_type_id
    FROM (
        SELECT '00000000-0000-0000-0000-000000000000' AS view_ref, base_function.value AS function_json
        FROM jsonb_array_elements(coalesce(in_json -> 'register_functions', '[]'::jsonb)) base_function(value)
        UNION ALL
        SELECT view_json.value ->> 'ref', function_json.value
        FROM jsonb_array_elements(in_json -> 'dynamic_views') AS view_json(value)
        CROSS JOIN LATERAL jsonb_array_elements(coalesce(view_json.value -> 'register_functions', '[]'::jsonb))
            AS function_json(value)
    ) generated
    ORDER BY (generated.function_json ->> 'signature') COLLATE "C", generated.view_ref
LOOP
    IF r.function_name NOT IN ('balance', 'balance_and_turnovers', 'turnovers', 'drcr_turnovers', 'records_with_ext_dimensions', 'slice_last', 'slice_first')
       OR r.function_signature IS NULL OR r.function_sql IS NULL
       OR r.source_type_id IS NULL OR r.result_type_id IS NULL THEN
        RAISE EXCEPTION 'Malformed generated register function for View %', r.view_ref;
    END IF;
    slice_function_sql := a_conf_rewrite_register_function_sql(
        r.function_name, r.view_ref, r.source_type_id, r.result_type_id, r.function_sql
    );
    -- Identical SQL can be required by multiple views and by a programmatic
    -- query. Validate and register every consumer, but create the overload once.
    IF last_register_signature IS DISTINCT FROM r.function_signature THEN
        IF r.access_query IS NOT NULL THEN
            CALL a_accounting_define_scope(r.shape,r.access_query);
        END IF;
        EXECUTE slice_function_sql;
        last_access_query := r.access_query;
        last_register_signature := r.function_signature;
        last_register_sql := slice_function_sql;
    ELSIF last_register_sql IS DISTINCT FROM slice_function_sql OR last_access_query IS DISTINCT FROM r.access_query THEN
        RAISE EXCEPTION 'Conflicting generated register overload %', r.function_signature;
    END IF;
    SELECT p.oid, p.prosecdef, p.proretset, p.prorettype, p.provolatile, p.prolang,
           p.proargtypes[0] AS first_argument_type, n.nspname AS function_schema, p.proname AS actual_name
      INTO r2
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE p.oid = to_regprocedure(r.function_signature);
    IF NOT FOUND OR r2.prosecdef OR NOT r2.proretset OR r2.provolatile <> 's'
       OR r2.function_schema <> current_schema() OR r2.actual_name <> r.function_name
       OR r2.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'sql')
       OR r2.first_argument_type IS DISTINCT FROM
           (SELECT source_class.reltype FROM a_type_map source_type
            JOIN pg_class source_class ON source_class.oid = source_type.class_oid
            WHERE source_type.id = r.source_type_id AND source_type.t_typ = 't'
              AND CASE r.function_name
                  WHEN 'balance' THEN source_type.typ IN ('md_accumulation_register', 'md_accounting_register')
                  WHEN 'balance_and_turnovers' THEN source_type.typ IN ('md_accumulation_register', 'md_accounting_register')
                  WHEN 'turnovers' THEN source_type.typ IN ('md_turnover_register','md_accumulation_register','md_accounting_register')
                  WHEN 'drcr_turnovers' THEN source_type.typ = 'md_accounting_register'
                  WHEN 'records_with_ext_dimensions' THEN source_type.typ = 'md_accounting_register'
                  ELSE source_type.typ IN ('md_info_register','md_independent_info_register')
                      AND source_type.register_periodicity <> 'nonperiodic' END)
       OR NOT (r.function_name IN ('turnovers','balance_and_turnovers','balance','drcr_turnovers','records_with_ext_dimensions') AND r.source_type_id = r.result_type_id
               AND r2.prorettype = 'record'::regtype AND EXISTS (SELECT FROM pg_proc p WHERE p.oid = r2.oid AND 't' = ANY(p.proargmodes)))
          AND r2.prorettype IS DISTINCT FROM
           (SELECT result_class.reltype FROM a_type_map result_type
            JOIN pg_class result_class ON result_class.oid = result_type.class_oid
            WHERE result_type.id = r.result_type_id AND result_type.t_typ = 't') THEN
        RAISE EXCEPTION 'Generated register function % has an invalid signature or privileges: actual=(%, %, %, %, %) expected_result=%',
            r.function_name, r2.prosecdef, r2.proretset, r2.prorettype, r2.provolatile, r2.prolang,
            (SELECT result_class.reltype FROM a_type_map result_type
             JOIN pg_class result_class ON result_class.oid = result_type.class_oid
             WHERE result_type.id = r.result_type_id AND result_type.t_typ = 't');
    END IF;
    INSERT INTO a_generated_register_function_map (function_oid, function_identity, view_ref, source_type_id,
        result_type_id, function_name)
    VALUES (r2.oid, r.function_signature, r.view_ref::uuid, r.source_type_id, r.result_type_id, r.function_name)
    ON CONFLICT (function_oid, view_ref) DO NOTHING;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r2.oid::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO r1_runtime', r2.oid::regprocedure);
END LOOP;

conf_phase := 'custom-query-security-invoker-views';
call a_log_debug(publication_messages, ctx.is_debug, '24.1) create custom-query security-invoker views ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
IF EXISTS (
    (
        SELECT query_view.ref, query_view.view_name, query_view.main_type_id
          FROM jsonb_to_recordset(in_json -> 'dynamic_views') AS query_view(
              ref text,
              view_name text,
              main_type_id text
          )
        EXCEPT
        SELECT active_view.ref, active_view.view_name, active_view.main_type_id
          FROM jsonb_to_recordset(in_json -> 'active_dynamic_views') AS active_view(
              ref text,
              view_name text,
              main_type_id text,
              custom_query boolean,
              register_source_type_id text,
              register_operation text
          )
         WHERE active_view.custom_query AND (active_view.register_source_type_id IS NULL
             OR active_view.register_operation IN ('turnovers','balance_and_turnovers'))
    )
    UNION ALL
    (
        SELECT active_view.ref, active_view.view_name, active_view.main_type_id
          FROM jsonb_to_recordset(in_json -> 'active_dynamic_views') AS active_view(
              ref text,
              view_name text,
              main_type_id text,
              custom_query boolean,
              register_source_type_id text,
              register_operation text
          )
         WHERE active_view.custom_query AND (active_view.register_source_type_id IS NULL
             OR active_view.register_operation IN ('turnovers','balance_and_turnovers'))
        EXCEPT
        SELECT query_view.ref, query_view.view_name, query_view.main_type_id
          FROM jsonb_to_recordset(in_json -> 'dynamic_views') AS query_view(
              ref text,
              view_name text,
              main_type_id text
          )
    )
) THEN
    RAISE EXCEPTION 'Active custom-query Dynamic View set does not match its SQL artifact set';
END IF;
FOR r IN
    SELECT view_json.value ->> 'ref' AS view_ref,
           view_json.value ->> 'view_name' AS view_name,
           view_json.value ->> 'main_type_id' AS main_type_id,
           view_json.value ->> 'query_text' AS query_text
    FROM jsonb_array_elements(in_json -> 'dynamic_views') WITH ORDINALITY AS view_json(value, ordinal)
    ORDER BY view_json.ordinal
LOOP
    IF coalesce(r.view_name, '') !~ '^[a-z][a-z0-9_$]*$' OR octet_length(r.view_name) > 63 THEN
        RAISE EXCEPTION 'Custom-query View name is invalid: %', r.view_name;
    END IF;
    IF r.main_type_id IS NOT NULL AND r.main_type_id !~ '^1[0-9a-f]{4}$' THEN
        RAISE EXCEPTION 'Custom-query View main type id is invalid: %. view=%', r.main_type_id, r.view_name;
    END IF;
    IF coalesce(btrim(r.query_text), '') = '' THEN
        RAISE EXCEPTION 'Custom-query View SQL is empty: %', r.view_name;
    END IF;
    BEGIN
        value_ref := r.view_ref::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Custom-query View ref is invalid: %. view=%', r.view_ref, r.view_name;
    END;

    dynamic_view_main_table_name := NULL;
    dynamic_view_main_ref_field_name := NULL;

    IF r.main_type_id IS NOT NULL THEN
        SELECT tm.type_name,
               ref_field.field_name
          INTO dynamic_view_main_table_name,
               dynamic_view_main_ref_field_name
          FROM a_type_map tm
          LEFT JOIN a_type_field_map ref_field
            ON ref_field.owner_id = tm.id
           AND ref_field.field_id = '-1'
         WHERE tm.id = r.main_type_id
           AND tm.t_typ = 't'
           AND tm.pg_object_kind = 'table';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Custom-query View main table metadata is unavailable. view=%, type_id=%',
                r.view_name, r.main_type_id;
        END IF;
    END IF;

    sql_cmd := format(
        'CREATE VIEW %I.%I WITH (security_invoker = true) AS %s',
        current_schema(),
        r.view_name,
        a_dynamic_query_shape_sql(r.query_text)
    );
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           create ' || r.view_name));
    END IF;
    EXECUTE sql_cmd;

    IF dynamic_view_main_ref_field_name IS NOT NULL THEN
    SELECT view_class.oid,
           view_ref_attribute.atttypid,
           main_ref_attribute.atttypid
      INTO dynamic_view_class_oid,
           dynamic_view_ref_type_oid,
           dynamic_view_main_ref_type_oid
      FROM pg_class view_class
      JOIN pg_namespace view_namespace
        ON view_namespace.oid = view_class.relnamespace
       AND view_namespace.nspname = current_schema()
      JOIN pg_attribute view_ref_attribute
        ON view_ref_attribute.attrelid = view_class.oid
       AND view_ref_attribute.attname = dynamic_view_main_ref_field_name
       AND view_ref_attribute.attnum > 0
       AND NOT view_ref_attribute.attisdropped
      JOIN pg_class main_class
        ON main_class.relname = dynamic_view_main_table_name
      JOIN pg_namespace main_namespace
        ON main_namespace.oid = main_class.relnamespace
       AND main_namespace.nspname = current_schema()
      JOIN pg_attribute main_ref_attribute
        ON main_ref_attribute.attrelid = main_class.oid
       AND main_ref_attribute.attname = dynamic_view_main_ref_field_name
       AND main_ref_attribute.attnum > 0
       AND NOT main_ref_attribute.attisdropped
     WHERE view_class.relname = r.view_name
       AND view_class.relkind = 'v';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Custom-query View % must expose the main-table key column %',
            r.view_name, dynamic_view_main_ref_field_name;
    END IF;
    IF dynamic_view_ref_type_oid <> dynamic_view_main_ref_type_oid THEN
        RAISE EXCEPTION 'Custom-query View %.% type % does not match main-table key type %',
            r.view_name,
            dynamic_view_main_ref_field_name,
            format_type(dynamic_view_ref_type_oid, NULL::integer),
            format_type(dynamic_view_main_ref_type_oid, NULL::integer);
    END IF;
    ELSE
        SELECT view_class.oid INTO dynamic_view_class_oid
        FROM pg_class view_class JOIN pg_namespace view_namespace ON view_namespace.oid = view_class.relnamespace
        WHERE view_namespace.nspname = current_schema() AND view_class.relname = r.view_name AND view_class.relkind = 'v';
        IF NOT FOUND THEN RAISE EXCEPTION 'Custom-query View source is unavailable: %', r.view_name; END IF;
    END IF;

    SELECT a_dynamic_query_origins(rewrite_rule.ev_action::text)
      INTO STRICT dynamic_view_origins
      FROM pg_rewrite rewrite_rule
     WHERE rewrite_rule.ev_class = dynamic_view_class_oid AND rewrite_rule.rulename = '_RETURN';
    IF jsonb_array_length(dynamic_view_origins) <> (
        SELECT count(*) FROM pg_attribute
        WHERE attrelid = dynamic_view_class_oid AND attnum > 0 AND NOT attisdropped
    ) THEN RAISE EXCEPTION 'Custom-query View % has inconsistent result provenance', r.view_name; END IF;

    dynamic_view_fields := '[]'::jsonb;
    FOR r2 IN
        SELECT attribute.attnum::integer AS ordinal,
               attribute.attname::text AS field_name,
               origin.name AS origin_name,
               source_field.owner_id AS source_type_id,
               source_field.field_name AS source_field_name,
               attribute.atttypid AS field_type_oid,
               attribute.atttypmod AS field_type_modifier,
               field_type.typcategory = 'A' AND field_type.typelem <> 0::oid AS field_is_array,
               CASE
                   WHEN field_type.typcategory = 'A' AND field_type.typelem <> 0::oid
                       THEN field_type.typelem
                   ELSE attribute.atttypid
               END AS mapped_type_oid
          FROM pg_attribute attribute
          JOIN pg_type field_type ON field_type.oid = attribute.atttypid
          JOIN jsonb_to_recordset(dynamic_view_origins)
               AS origin(ordinal integer, name text, relation_oid oid, attribute_number smallint)
            ON origin.ordinal = attribute.attnum
          LEFT JOIN a_type_map source_type ON source_type.class_oid = origin.relation_oid
          LEFT JOIN pg_attribute source_attribute
            ON source_attribute.attrelid = origin.relation_oid
           AND source_attribute.attnum = origin.attribute_number AND NOT source_attribute.attisdropped
          LEFT JOIN a_type_field_map source_field
            ON source_field.owner_id = source_type.id AND source_field.field_name = source_attribute.attname
         WHERE attribute.attrelid = dynamic_view_class_oid
           AND attribute.attnum > 0
           AND NOT attribute.attisdropped
         ORDER BY attribute.attnum
    LOOP
        IF r2.origin_name IS DISTINCT FROM r2.field_name THEN
            RAISE EXCEPTION 'Custom-query View %.% provenance alias mismatch', r.view_name, r2.field_name;
        END IF;
        IF r2.field_name !~ '^[a-z][a-z0-9_]*[$]$' OR octet_length(r2.field_name) > 60 THEN
            RAISE EXCEPTION 'Custom-query View %.% is not a valid sys_pg_name_dollar result alias',
                r.view_name, r2.field_name;
        END IF;

        SELECT tm.id
          INTO dynamic_view_field_type_id
          FROM a_type_map tm
         WHERE tm.type_oid = r2.mapped_type_oid
           AND tm.id ~ '^([0-9a-f]{4}|1[0-9a-f]{4})$';
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Custom-query View %.% has unmapped PostgreSQL type %. Cast the expression explicitly to a public platform type',
                r.view_name,
                r2.field_name,
                format_type(r2.field_type_oid, r2.field_type_modifier);
        END IF;

        dynamic_view_fields := dynamic_view_fields || jsonb_build_array(jsonb_build_object(
            'ordinal', r2.ordinal,
            'name', r2.field_name,
            'type_oid', r2.field_type_oid::bigint,
            'type_id', dynamic_view_field_type_id,
            'is_array', r2.field_is_array
        ) || CASE WHEN r2.source_type_id IS NOT NULL THEN jsonb_build_object(
            'source_type_id', r2.source_type_id, 'source_field', r2.source_field_name
        ) ELSE '{}'::jsonb END);
    END LOOP;
    IF jsonb_array_length(dynamic_view_fields) = 0 THEN
        RAISE EXCEPTION 'Custom-query View % has no result columns', r.view_name;
    END IF;
    dynamic_view_shapes := dynamic_view_shapes || jsonb_build_array(jsonb_build_object(
        'ref', value_ref::text,
        'view_name', r.view_name,
        'fields', dynamic_view_fields
    ));

    sql_cmd := format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC', current_schema(), r.view_name);
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
    sql_cmd := format('GRANT SELECT ON TABLE %I.%I TO r1_runtime', current_schema(), r.view_name);
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
    sql_cmd := format('COMMENT ON VIEW %I.%I IS %L', current_schema(), r.view_name,
        'R1 custom Dynamic View ' || value_ref::text);
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           ' || sql_cmd));
    END IF;
    EXECUTE sql_cmd;
END LOOP;

conf_phase := 'active-dynamic-view-map';
call a_log_debug(publication_messages, ctx.is_debug, '24.2) publish active Dynamic View map ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN
    SELECT active_view.ref AS view_ref,
           active_view.view_name,
           active_view.main_type_id,
           active_view.custom_query,
           active_view.key_type,
           active_view.key_ordinals,
           active_view.sites,
           active_view.required_recorder,
           active_view.register_source_type_id,
           active_view.register_result_type_id,
           active_view.register_operation,
           active_view.parameter_schema
      FROM jsonb_to_recordset(in_json -> 'active_dynamic_views') AS active_view(
          ref text,
          view_name text,
          main_type_id text,
          custom_query boolean,
          key_type text,
          key_ordinals integer[],
          sites a_site_ref[],
          required_recorder boolean,
          register_source_type_id text,
          register_result_type_id text,
          register_operation text,
          parameter_schema jsonb
      )
LOOP
    IF coalesce(r.view_name, '') !~ '^[a-z][a-z0-9_$]*$' OR octet_length(r.view_name) > 63 THEN
        RAISE EXCEPTION 'Active Dynamic View name is invalid: %', r.view_name;
    END IF;
    IF r.main_type_id IS NOT NULL AND r.main_type_id !~ '^1[0-9a-f]{4}$' THEN
        RAISE EXCEPTION 'Active Dynamic View main type id is invalid: %. view=%', r.main_type_id, r.view_name;
    END IF;
    IF r.main_type_id IS NULL AND NOT r.custom_query THEN
        RAISE EXCEPTION 'Dynamic View without main table requires a custom query: %', r.view_name;
    END IF;
    IF r.key_type IS NULL OR r.key_type NOT IN ('field_value', 'row_key') THEN
        RAISE EXCEPTION 'Dynamic View key type is invalid: %', r.view_name;
    END IF;
    IF r.custom_query IS NULL THEN
        RAISE EXCEPTION 'Active Dynamic View custom_query flag is required: %', r.view_name;
    END IF;
    IF r.required_recorder IS NULL OR r.required_recorder AND (r.custom_query OR r.main_type_id IS NULL) THEN
        RAISE EXCEPTION 'Active Dynamic View required-recorder publication is invalid: %', r.view_name;
    END IF;
    IF (r.register_source_type_id IS NULL) <> (r.register_result_type_id IS NULL)
       OR (r.register_source_type_id IS NULL) <> (r.register_operation IS NULL)
       OR r.register_source_type_id IS NOT NULL AND
          (r.main_type_id IS NOT NULL OR NOT r.custom_query OR r.required_recorder OR
           r.register_operation NOT IN ('balance', 'balance_and_turnovers', 'turnovers', 'drcr_turnovers', 'records_with_ext_dimensions', 'slice_last', 'slice_first') OR
           r.register_source_type_id !~ '^1[0-9a-f]{4}$' OR
           r.register_result_type_id IS DISTINCT FROM
             (CASE WHEN EXISTS (SELECT FROM a_type_map t WHERE t.id=r.register_source_type_id AND t.typ='md_accounting_register') THEN '1'
                   WHEN r.register_operation = 'balance' THEN '5'
                   WHEN r.register_operation = 'turnovers' THEN CASE WHEN EXISTS (SELECT FROM a_type_map t WHERE t.id=r.register_source_type_id AND t.typ='md_turnover_register') THEN '6' ELSE '1' END
                   ELSE '1' END || right(r.register_source_type_id, 4))) THEN
        RAISE EXCEPTION 'Active Dynamic View register source publication is invalid: %', r.view_name;
    END IF;
    IF jsonb_typeof(r.parameter_schema) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Active Dynamic View parameter schema is invalid: %', r.view_name;
    END IF;
    IF r.register_source_type_id IS NULL AND NOT r.custom_query AND r.parameter_schema <> '[]'::jsonb THEN
        RAISE EXCEPTION 'Standard Dynamic View has an unsupported parameter schema: %', r.view_name;
    END IF;
    IF r.custom_query AND r.register_source_type_id IS NULL THEN
        FOR r2 IN SELECT value FROM jsonb_array_elements(r.parameter_schema) LOOP
            IF jsonb_typeof(r2.value) IS DISTINCT FROM 'object'
               OR r2.value - ARRAY['name','type_id','required','register_sources','is_list'] <> '{}'::jsonb
               OR (r2.value ? 'is_list' AND jsonb_typeof(r2.value -> 'is_list') IS DISTINCT FROM 'boolean')
               OR coalesce(r2.value ->> 'name', '') !~ '^[a-z][a-z0-9_]{0,31}$'
               OR jsonb_typeof(r2.value -> 'required') IS DISTINCT FROM 'boolean'
               OR NOT EXISTS (SELECT 1 FROM a_type_map parameter_type
                   WHERE parameter_type.id = r2.value ->> 'type_id'
                     AND (parameter_type.t_typ IN ('f','u') OR parameter_type.t_typ='d' AND parameter_type.typ<>'md_blob' OR
                          parameter_type.t_typ = 'c' AND parameter_type.typ = 'md_memory_object'
                            AND parameter_type.type_name IN ('sys_register_document_position', 'sys_register_boundary', 'sys_accounting_position', 'sys_accounting_boundary')
                            AND r2.value ? 'register_sources' AND NOT coalesce((r2.value ->> 'is_list')::boolean,false))) THEN
                RAISE EXCEPTION 'Custom-query parameter schema has an unsupported typed value: %', r.view_name;
            END IF;
            IF r2.value ? 'register_sources' THEN
                IF jsonb_typeof(r2.value -> 'register_sources') IS DISTINCT FROM 'array'
                   OR jsonb_array_length(r2.value -> 'register_sources') = 0 THEN
                    RAISE EXCEPTION 'Custom-query boundary source list is invalid: %', r.view_name;
                END IF;
                IF EXISTS (SELECT 1 FROM jsonb_array_elements(r2.value -> 'register_sources') source
                    WHERE jsonb_typeof(source) <> 'string' OR NOT EXISTS (
                        SELECT 1 FROM a_type_map source_type WHERE source_type.id = source #>> '{}'
                        AND source_type.t_typ = 't' AND source_type.pg_object_kind = 'table'
                        AND (source_type.typ IN ('md_info_register', 'md_accumulation_register', 'md_turnover_register', 'md_accounting_register')
                            OR source_type.typ = 'md_independent_info_register' AND source_type.register_periodicity IS NOT NULL))) THEN
                    RAISE EXCEPTION 'Custom-query boundary source is unpublished: %', r.view_name;
                END IF;
            END IF;
        END LOOP;
        IF (SELECT count(DISTINCT parameter ->> 'name') FROM jsonb_array_elements(r.parameter_schema) parameter)
           <> jsonb_array_length(r.parameter_schema) THEN
            RAISE EXCEPTION 'Custom-query parameter schema is duplicated: %', r.view_name;
        END IF;
    END IF;
    IF r.register_source_type_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM a_type_map source_type
        WHERE source_type.id = r.register_source_type_id AND source_type.t_typ = 't'
          AND source_type.pg_object_kind = 'table'
          AND (r.register_operation IN ('balance','balance_and_turnovers') AND source_type.typ IN ('md_accumulation_register','md_accounting_register')
            OR r.register_operation = 'turnovers' AND source_type.typ IN ('md_turnover_register','md_accumulation_register','md_accounting_register')
            OR r.register_operation IN ('drcr_turnovers','records_with_ext_dimensions') AND source_type.typ = 'md_accounting_register'
            OR r.register_operation IN ('slice_last', 'slice_first') AND source_type.typ IN ('md_info_register','md_independent_info_register')
                AND source_type.register_periodicity <> 'nonperiodic')
    ) THEN
        RAISE EXCEPTION 'Dynamic View register source type is unavailable: %', r.view_name;
    END IF;
    IF r.register_source_type_id IS NOT NULL THEN
        FOR r2 IN SELECT value FROM jsonb_array_elements(r.parameter_schema) LOOP
            IF jsonb_typeof(r2.value) IS DISTINCT FROM 'object'
               OR (SELECT count(*) FROM jsonb_object_keys(r2.value)) <> 3
               OR jsonb_typeof(r2.value -> 'name') IS DISTINCT FROM 'string'
               OR jsonb_typeof(r2.value -> 'type_id') IS DISTINCT FROM 'string'
               OR jsonb_typeof(r2.value -> 'required') IS DISTINCT FROM 'boolean'
               OR r2.value ->> 'name' NOT IN (CASE WHEN r.register_operation IN ('turnovers','balance_and_turnovers')
                   THEN 'begin' ELSE 'at' END, 'end', 'filter', 'periodicity')
               OR r.register_operation NOT IN ('turnovers','balance_and_turnovers') AND r2.value ->> 'name' = 'end'
               OR r.register_operation NOT IN ('turnovers','balance_and_turnovers') AND r2.value ->> 'name' = 'periodicity'
               OR r2.value ->> 'type_id' IS DISTINCT FROM
                  (SELECT id FROM a_type_map WHERE type_name = CASE WHEN r2.value ->> 'name' = 'filter'
                      THEN 'q_filter' WHEN r2.value ->> 'name' = 'periodicity'
                      THEN 'q_register_turnover_periodicity' ELSE 'sys_register_boundary' END
                      AND t_typ = (CASE WHEN r2.value ->> 'name' = 'periodicity' THEN 't' ELSE 'c' END)::a_t_typ) THEN
                RAISE EXCEPTION 'Dynamic View register parameter schema has an unsupported typed value: %', r.view_name;
            END IF;
        END LOOP;
        IF (SELECT count(DISTINCT parameter ->> 'name') FROM jsonb_array_elements(r.parameter_schema) parameter)
           <> jsonb_array_length(r.parameter_schema) THEN
            RAISE EXCEPTION 'Dynamic View register parameter schema is incomplete or duplicated: %', r.view_name;
        END IF;
    END IF;
    IF r.sites IS NULL OR cardinality(r.sites) = 0 OR array_position(r.sites, NULL) IS NOT NULL THEN
        RAISE EXCEPTION 'Active Dynamic View owning-form sites are required: %', r.view_name;
    END IF;
    BEGIN
        value_ref := r.view_ref::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'Active Dynamic View ref is invalid: %. view=%', r.view_ref, r.view_name;
    END;

    dynamic_view_main_class_oid := NULL;
    IF r.main_type_id IS NOT NULL THEN
        SELECT tm.class_oid INTO dynamic_view_main_class_oid
        FROM a_type_map tm WHERE tm.id = r.main_type_id AND tm.t_typ = 't' AND tm.pg_object_kind = 'table';
        IF NOT FOUND OR dynamic_view_main_class_oid IS NULL THEN
            RAISE EXCEPTION 'Active Dynamic View main table is unavailable. view=%, type_id=%',
                r.view_name, r.main_type_id;
        END IF;
        SELECT array_agg(attribute.attname::text ORDER BY key_column.ordinality)
          INTO dynamic_view_key_fields
          FROM pg_constraint key_constraint
          CROSS JOIN LATERAL unnest(key_constraint.conkey) WITH ORDINALITY AS key_column(attnum, ordinality)
          JOIN pg_attribute attribute ON attribute.attrelid = key_constraint.conrelid AND attribute.attnum = key_column.attnum
         WHERE key_constraint.conrelid = dynamic_view_main_class_oid AND key_constraint.contype = 'p';
        IF coalesce(cardinality(dynamic_view_key_fields), 0) = 0 OR coalesce(cardinality(r.key_ordinals), 0) <> 0 THEN
            RAISE EXCEPTION 'Dynamic View main table key publication is invalid: %', r.view_name;
        END IF;
        IF r.required_recorder AND NOT EXISTS (
            SELECT 1 FROM a_type_field_map recorder_field
            WHERE recorder_field.owner_id = r.main_type_id
              AND recorder_field.field_name = 'recorder$'
              AND recorder_field.field_id = '-14' AND recorder_field.field_type_t_typ IN ('f', 'u')
        ) THEN
            RAISE EXCEPTION 'Required-recorder View has no published typed recorder: %', r.view_name;
        END IF;
    ELSE
        IF r.key_ordinals IS NULL OR cardinality(r.key_ordinals) = 0 OR
            EXISTS (SELECT 1 FROM unnest(r.key_ordinals) ordinal WHERE ordinal IS NULL OR ordinal < 1) OR
            (SELECT count(DISTINCT ordinal) FROM unnest(r.key_ordinals) ordinal) <> cardinality(r.key_ordinals) THEN
            RAISE EXCEPTION 'Dynamic View explicit key fields are invalid: %', r.view_name;
        END IF;
        IF r.register_source_type_id IS NOT NULL AND r.register_operation NOT IN ('turnovers','balance_and_turnovers') THEN
            SELECT result_type.class_oid INTO dynamic_view_class_oid
            FROM a_type_map result_type
            WHERE result_type.id = r.register_result_type_id AND result_type.t_typ = 't'
              AND result_type.pg_object_kind = 'table';
        ELSE
            SELECT view_class.oid INTO dynamic_view_class_oid
            FROM pg_class view_class JOIN pg_namespace view_namespace ON view_namespace.oid = view_class.relnamespace
            WHERE view_namespace.nspname = current_schema() AND view_class.relname = r.view_name
              AND view_class.relkind = 'v';
        END IF;
        IF NOT FOUND THEN RAISE EXCEPTION 'Dynamic View explicit key source is unavailable: %', r.view_name; END IF;
        SELECT array_agg(attribute.attname::text ORDER BY key_position.ordinality)
          INTO dynamic_view_key_fields
          FROM unnest(r.key_ordinals) WITH ORDINALITY AS key_position(attnum, ordinality)
          JOIN pg_attribute attribute ON attribute.attrelid = dynamic_view_class_oid
            AND attribute.attnum = key_position.attnum AND NOT attribute.attisdropped;
        IF cardinality(dynamic_view_key_fields) IS DISTINCT FROM cardinality(r.key_ordinals) THEN
            RAISE EXCEPTION 'Dynamic View explicit key field is absent from result: %', r.view_name;
        END IF;
    END IF;
    dynamic_view_key_type := r.key_type;
    IF dynamic_view_key_type = 'field_value' AND cardinality(dynamic_view_key_fields) <> 1 THEN
        RAISE EXCEPTION 'Field-value Dynamic View key needs one field: %', r.view_name;
    END IF;
    IF r.custom_query AND r.register_source_type_id IS NULL THEN
        SELECT view_class.oid INTO dynamic_view_class_oid
        FROM pg_class view_class JOIN pg_namespace view_namespace ON view_namespace.oid = view_class.relnamespace
        WHERE view_namespace.nspname = current_schema() AND view_class.relname = r.view_name
          AND view_class.relkind = 'v';
        IF NOT FOUND THEN RAISE EXCEPTION 'Dynamic View custom source is unavailable: %', r.view_name; END IF;
    END IF;
    FOREACH ref_field_name IN ARRAY dynamic_view_key_fields LOOP
        SELECT attribute.atttypid, mapped_type.t_typ INTO r2
        FROM pg_attribute attribute
        JOIN a_type_map mapped_type ON mapped_type.type_oid = attribute.atttypid
        WHERE attribute.attrelid = CASE WHEN r.custom_query THEN dynamic_view_class_oid ELSE dynamic_view_main_class_oid END
          AND attribute.attname = ref_field_name AND attribute.attnum > 0 AND NOT attribute.attisdropped
          AND (mapped_type.t_typ IN ('d','f') OR
               r.key_type = 'row_key' AND mapped_type.t_typ = 'u' AND mapped_type.typ = 'md_ref_union');
        IF NOT FOUND THEN RAISE EXCEPTION 'Dynamic View key field is absent or not a comparable scalar: %.%', r.view_name, ref_field_name; END IF;
        IF r.custom_query AND r.main_type_id IS NOT NULL AND r2.atttypid IS DISTINCT FROM
            (SELECT attribute.atttypid FROM pg_attribute attribute
             WHERE attribute.attrelid = dynamic_view_main_class_oid AND attribute.attname = ref_field_name
               AND attribute.attnum > 0 AND NOT attribute.attisdropped) THEN
            RAISE EXCEPTION 'Dynamic View key field type differs from main table: %.%', r.view_name, ref_field_name;
        END IF;
    END LOOP;

    IF r.custom_query AND r.register_source_type_id IS NULL THEN
        SELECT view_class.oid
          INTO dynamic_view_class_oid
          FROM pg_class view_class
          JOIN pg_namespace view_namespace ON view_namespace.oid = view_class.relnamespace
         WHERE view_namespace.nspname = current_schema()
           AND view_class.relname = r.view_name
           AND view_class.relkind = 'v'
           AND coalesce(view_class.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true']
           AND obj_description(view_class.oid, 'pg_class') = 'R1 custom Dynamic View ' || value_ref::text;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Active custom-query security-invoker View is unavailable: %', r.view_name;
        END IF;
        INSERT INTO a_dynamic_view_map (view_ref, main_type_id, key_type, key_fields, sites, source_kind,
            source_relation_oid, required_recorder, parameter_schema, source_sql, nonnull_columns)
        VALUES (value_ref, r.main_type_id, dynamic_view_key_type, dynamic_view_key_fields, r.sites, 'view',
            dynamic_view_class_oid, r.required_recorder, r.parameter_schema,
            (SELECT query_view.query_text FROM jsonb_to_recordset(in_json -> 'dynamic_views') AS query_view(
                ref text, query_text text) WHERE query_view.ref = r.view_ref),
            a_dynamic_query_nonnull_columns(dynamic_view_class_oid));
    ELSIF r.register_source_type_id IS NOT NULL THEN
        INSERT INTO a_dynamic_view_map (view_ref, main_type_id, key_type, key_fields, sites, source_kind,
            source_relation_oid, required_recorder, register_source_type_id, register_result_type_id,
            register_operation, parameter_schema, source_sql)
        VALUES (value_ref, NULL, dynamic_view_key_type, dynamic_view_key_fields, r.sites, 'register_virtual',
            dynamic_view_class_oid, false, r.register_source_type_id, r.register_result_type_id,
            r.register_operation, r.parameter_schema,
            (SELECT (v->'register_plans')::text FROM jsonb_array_elements(in_json->'dynamic_views') v WHERE v->>'ref'=r.view_ref));
    ELSE
        INSERT INTO a_dynamic_view_map (view_ref, main_type_id, key_type, key_fields, sites, source_kind, source_relation_oid, required_recorder)
        VALUES (value_ref, r.main_type_id, dynamic_view_key_type, dynamic_view_key_fields, r.sites, 'table', dynamic_view_main_class_oid, r.required_recorder);
    END IF;
END LOOP;

conf_phase := 'validate-custom-query-dependencies';
call a_log_debug(publication_messages, ctx.is_debug, '24.3) validate custom-query dependencies ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
SELECT published.view_ref,
       source_class.relname AS source_name,
       dependency_namespace.nspname AS dependency_schema,
       dependency_class.relname AS dependency_name,
       dependency_class.relkind AS dependency_kind
  INTO r
  FROM a_dynamic_view_map published
  JOIN pg_class source_class ON source_class.oid = published.source_relation_oid
  JOIN pg_rewrite rewrite_rule ON rewrite_rule.ev_class = source_class.oid
  JOIN pg_depend dependency
    ON dependency.classid = 'pg_rewrite'::regclass
   AND dependency.objid = rewrite_rule.oid
   AND dependency.refclassid = 'pg_class'::regclass
  JOIN pg_class dependency_class ON dependency_class.oid = dependency.refobjid
  JOIN pg_namespace dependency_namespace ON dependency_namespace.oid = dependency_class.relnamespace
 WHERE (published.source_kind='view' OR published.source_kind='register_virtual' AND published.source_sql IS NOT NULL)
   AND dependency.refobjid <> published.source_relation_oid
   AND NOT EXISTS (
       SELECT 1
         FROM a_type_map managed_table
        WHERE managed_table.class_oid = dependency.refobjid
          AND managed_table.t_typ = 't'
          AND managed_table.pg_object_kind = 'table'
   )
   -- FieldSelect records a pg_class attribute dependency for standalone
   -- composites too. It is a typed value dependency, not a FROM/JOIN source.
   AND NOT (
       dependency_class.relkind = 'c'
       AND dependency_namespace.nspname = current_schema()
       AND dependency.refobjsubid > 0
       AND EXISTS (
           SELECT 1
             FROM a_type_map managed_type
             JOIN pg_type composite_type ON composite_type.typrelid = managed_type.class_oid
             JOIN pg_attribute composite_field ON composite_field.attrelid = composite_type.typrelid
            WHERE managed_type.class_oid = dependency.refobjid
              AND managed_type.t_typ IN ('c', 'r')
              AND managed_type.pg_object_kind = 'type'
              AND composite_type.typtype = 'c'
              AND composite_type.typnamespace = dependency_class.relnamespace
              AND composite_field.attnum = dependency.refobjsubid
              AND NOT composite_field.attisdropped
       )
   )
 ORDER BY published.view_ref, dependency.refobjid
 LIMIT 1;
IF FOUND THEN
    RAISE EXCEPTION 'Custom-query View % depends on unsupported relation %.% (kind %). Only managed application tables and managed composite attributes are allowed',
        r.source_name, r.dependency_schema, r.dependency_name, r.dependency_kind;
END IF;

SELECT published.view_ref,
       source_class.relname AS source_name,
       dependency_namespace.nspname AS dependency_schema,
       dependency_proc.proname AS dependency_name
  INTO r
  FROM a_dynamic_view_map published
  JOIN pg_class source_class ON source_class.oid = published.source_relation_oid
  JOIN pg_rewrite rewrite_rule ON rewrite_rule.ev_class = source_class.oid
  JOIN pg_depend dependency
    ON dependency.classid = 'pg_rewrite'::regclass
   AND dependency.objid = rewrite_rule.oid
   AND dependency.refclassid = 'pg_proc'::regclass
  JOIN pg_proc dependency_proc ON dependency_proc.oid = dependency.refobjid
  JOIN pg_namespace dependency_namespace ON dependency_namespace.oid = dependency_proc.pronamespace
 WHERE (published.source_kind='view' OR published.source_kind='register_virtual' AND published.source_sql IS NOT NULL)
   AND dependency_namespace.nspname <> 'pg_catalog'
   -- The effective principal is server-bound and shares the source tables' RLS context.
   AND NOT (
       dependency_proc.oid IS NOT DISTINCT FROM to_regprocedure(format('%I.a_current_user_ref()', current_schema()))::oid
       AND dependency_namespace.nspname = current_schema()
       AND dependency_proc.pronargs = 0
       AND dependency_proc.provolatile = 's'
       AND NOT dependency_proc.prosecdef
   )
   AND NOT EXISTS (
       SELECT 1 FROM a_type_map allowed
        WHERE allowed.presentation_function_oid = dependency_proc.oid
          AND dependency_namespace.nspname = current_schema()
          AND NOT dependency_proc.prosecdef
   )
   AND NOT EXISTS (
       SELECT 1 FROM a_generated_register_function_map allowed
       WHERE allowed.function_oid = dependency_proc.oid
         AND allowed.view_ref = published.view_ref
         AND dependency_namespace.nspname = current_schema()
         AND NOT dependency_proc.prosecdef
   )
   AND NOT EXISTS (
       SELECT FROM a_solution_query_function allowed
       JOIN pg_catalog.pg_depend membership ON membership.classid = 'pg_proc'::regclass
           AND membership.objid = allowed.function_oid AND membership.refclassid = 'pg_extension'::regclass AND membership.deptype = 'e'
       JOIN pg_catalog.pg_extension ext ON ext.oid = membership.refobjid AND ext.extname = allowed.extension_name
       WHERE allowed.function_oid = dependency_proc.oid AND dependency_namespace.nspname = 'app'
         AND NOT dependency_proc.prosecdef AND dependency_proc.provolatile IN ('i','s')
   )
 ORDER BY published.view_ref, dependency.refobjid
 LIMIT 1;
IF FOUND THEN
    RAISE EXCEPTION 'Custom-query View % depends on unapproved function %.%. Only pg_catalog, the server-bound effective principal, published presentation/register functions and admitted solution functions are allowed',
        r.source_name, r.dependency_schema, r.dependency_name;
END IF;

SELECT published.view_ref,
       source_class.relname AS source_name,
       dependency_namespace.nspname AS dependency_schema,
       dependency_operator.oprname AS dependency_name
  INTO r
  FROM a_dynamic_view_map published
  JOIN pg_class source_class ON source_class.oid = published.source_relation_oid
  JOIN pg_rewrite rewrite_rule ON rewrite_rule.ev_class = source_class.oid
  JOIN pg_depend dependency
    ON dependency.classid = 'pg_rewrite'::regclass
   AND dependency.objid = rewrite_rule.oid
   AND dependency.refclassid = 'pg_operator'::regclass
  JOIN pg_operator dependency_operator ON dependency_operator.oid = dependency.refobjid
  JOIN pg_namespace dependency_namespace ON dependency_namespace.oid = dependency_operator.oprnamespace
 WHERE (published.source_kind='view' OR published.source_kind='register_virtual' AND published.source_sql IS NOT NULL)
   AND dependency_namespace.nspname <> 'pg_catalog'
 ORDER BY published.view_ref, dependency.refobjid
 LIMIT 1;
IF FOUND THEN
    RAISE EXCEPTION 'Custom-query View % depends on unapproved operator %.%. Only pg_catalog operators are allowed',
        r.source_name, r.dependency_schema, r.dependency_name;
END IF;

-- A compose function must be installed by this publication. CREATE OR REPLACE
-- retains the function OID, but writes a new pg_proc tuple even on a resave.
SELECT array_agg(p.ctid) INTO previous_compose_hooks
  FROM pg_catalog.pg_proc p
 WHERE p.pronamespace=current_schema()::regnamespace
   AND p.proname IN (SELECT entry#>>'{default_settings,onComposeResultHook}'
                       FROM jsonb_array_elements(in_json->'reports') AS reports(entry));

conf_phase := 'trigger-procedures';
call a_log_debug(publication_messages, ctx.is_debug, '25) create trigger procedures ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN
    SELECT trigger_json.value ->> 'file_name' AS file_name,
           trigger_json.value ->> 'sql' AS trigger_sql
    FROM jsonb_array_elements(in_json -> 'triggers') WITH ORDINALITY AS trigger_json(value, ordinal)
    ORDER BY trigger_json.ordinal
LOOP
    IF coalesce(r.file_name, '') !~ '^[a-z][a-z0-9_$]*-(before_write|on_write|before_delete|on_delete|posting|undo_posting|on_client_application_start|on_user_request|custom_trigger|api|before_view)[.]sql$' THEN
        RAISE EXCEPTION 'Trigger SQL file name is invalid: %', r.file_name;
    END IF;
    IF coalesce(r.trigger_sql, '') = '' THEN
        RAISE EXCEPTION 'Trigger SQL file % is empty', r.file_name;
    END IF;
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           execute ' || r.file_name));
    END IF;
    EXECUTE r.trigger_sql;
END LOOP;

-- A posting handler must be declared in this publication, belong to this
-- phase and be callable exactly once per document and phase. Resolving an
-- old procedure left over from an earlier version is insufficient.
FOR r IN
    SELECT b.type_id, k.phase, h.handler, count(*) AS uses
    FROM a_accounting_document_binding b
    CROSS JOIN (VALUES ('posting'),('undo_posting')) k(phase)
    CROSS JOIN LATERAL jsonb_array_elements_text(b.rules->k.phase) h(handler)
    GROUP BY b.type_id, k.phase, h.handler
LOOP
    IF r.uses <> 1 OR (SELECT count(*) FROM jsonb_array_elements(in_json->'triggers') e
                       WHERE e->>'file_name' = substr(r.handler,7)||'-'||r.phase||'.sql') <> 1
       OR NOT EXISTS (
           SELECT FROM pg_proc p
           WHERE p.oid=to_regprocedure(format('%I.%I(a_ctx,a_result,a_document_post_ctx,anyelement)',current_schema(),r.handler))
             AND p.prokind='p' AND p.proargmodes=ARRAY['i','b','b','i']::"char"[]
       ) THEN
        RAISE EXCEPTION 'Invalid accounting % handler % for document %',r.phase,r.handler,r.type_id;
    END IF;
END LOOP;

-- Publication and policy replacement share the configuration-save transaction.
DELETE FROM a_print_template_site;
INSERT INTO a_print_template_site(site,code,owner_code)
    SELECT site,code,owner_code FROM jsonb_to_recordset(coalesce(in_json->'print_templates','[]'::jsonb))
        AS templates(site uuid,code integer,owner_code integer);
DELETE FROM a_capability_command;
INSERT INTO a_capability_command(site,code,modifies_data)
    SELECT site,code,modifies_data FROM jsonb_to_recordset(coalesce(in_json->'capability_commands','[]'::jsonb))
        AS commands(site uuid,code integer,modifies_data boolean);
PERFORM a_invalidate_capabilities();
CALL a_reset_capability_hooks();
conf_phase := 'configuration-pre-policy-sql';
call a_log_debug(publication_messages, ctx.is_debug, '25.5) execute configuration pre-policy SQL ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN
    SELECT item.value ->> 'file_name' AS file_name,
           item.value ->> 'sql' AS command_sql
    FROM jsonb_array_elements(in_json -> 'configuration_pre_policies') WITH ORDINALITY AS item(value, ordinal)
    ORDER BY item.ordinal
LOOP
    IF coalesce(r.file_name, '') !~ '^[a-z][a-z0-9_$]*-on_configuration_pre_policies[.]sql$' THEN
        RAISE EXCEPTION 'Configuration pre-policy SQL file name is invalid: %', r.file_name;
    END IF;
    IF coalesce(r.command_sql, '') = '' THEN
        RAISE EXCEPTION 'Configuration pre-policy SQL file % is empty', r.file_name;
    END IF;
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           execute ' || r.file_name));
    END IF;
    EXECUTE r.command_sql;
END LOOP;

conf_phase := 'affected-register-auxiliary-tables';
call a_log_debug(publication_messages, ctx.is_debug, '25.6) rebuild affected register auxiliary tables ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN SELECT type_id FROM tmp_conf_shadow_register_rebuild ORDER BY type_id
LOOP
    CALL a_call_rebuild_register_auxiliary(r.type_id);
    UPDATE tmp_conf_restructure_plan
       SET detail = detail || jsonb_build_object('auxiliary_rebuild', 'completed')
     WHERE type_id = r.type_id OR right(type_id, 4) = right(r.type_id, 4);
END LOOP;

conf_phase := 'rls-policies';
call a_log_debug(publication_messages, ctx.is_debug, '26) create RLS policies ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
FOR r IN
    SELECT policy_json.value ->> 'file_name' AS file_name,
           policy_json.value ->> 'sql' AS policy_sql, kept.class_oid, kept.old_name, kept.policy_name
    FROM jsonb_array_elements(in_json -> 'rls_policies') WITH ORDINALITY AS policy_json(value, ordinal)
    LEFT JOIN pg_temp.tmp_kept_read_policies kept ON kept.ordinal = policy_json.ordinal
    ORDER BY policy_json.ordinal
LOOP
    IF coalesce(r.file_name, '') !~ '^[a-z][a-z0-9_$]*-rls_(select|insert|update|delete)_(permissive|restrictive)[.]sql$' THEN
        RAISE EXCEPTION 'RLS policy SQL file name is invalid: %', r.file_name;
    END IF;
    IF coalesce(r.policy_sql, '') = '' THEN
        RAISE EXCEPTION 'RLS policy SQL file % is empty', r.file_name;
    END IF;
    -- The pre-policy hook and preceding scripts may have changed the policy.
    IF r.class_oid IS NOT NULL AND a_conf_has_plain_read(r.class_oid, r.old_name, r.policy_name) THEN
        CONTINUE;
    END IF;
    IF ctx.is_debug THEN
        publication_messages := array_append(publication_messages, a_message_wire('d', '                           execute ' || r.file_name));
    END IF;
    EXECUTE r.policy_sql;
END LOOP;

conf_phase := 'trigger-lookup-and-dispatch-functions';
call a_log_debug(publication_messages, ctx.is_debug, '27) create trigger lookup and dispatch functions ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
CALL a_call_conf_publish_balance_policies();
CALL a_call_conf_publish_accounting_policies_and_rebuild();
EXECUTE in_json ->> 'trigger_dispatch_sql';
CALL a_exchange_publish(in_json);

IF EXISTS (
    SELECT 1
      FROM pg_temp.tmp_conf_restructure_snapshot snapshot
      CROSS JOIN LATERAL jsonb_to_recordset(snapshot.protected_objects) old_object(
          object_oid oid,
          object_name text,
          object_type text,
          relfilenode oid,
          relowner oid,
          relrowsecurity boolean,
          relforcerowsecurity boolean,
          attributes jsonb
      )
      LEFT JOIN pg_class current_object ON current_object.oid = old_object.object_oid
      LEFT JOIN pg_namespace current_namespace ON current_namespace.oid = current_object.relnamespace
     WHERE current_object.oid IS NULL
        OR current_namespace.nspname IS DISTINCT FROM current_schema()
        OR current_object.relname IS DISTINCT FROM old_object.object_name
        OR current_object.relkind::text IS DISTINCT FROM old_object.object_type
        OR current_object.relfilenode IS DISTINCT FROM old_object.relfilenode
        OR current_object.relowner IS DISTINCT FROM old_object.relowner
        OR current_object.relrowsecurity IS DISTINCT FROM old_object.relrowsecurity
        OR current_object.relforcerowsecurity IS DISTINCT FROM old_object.relforcerowsecurity
) THEN
    RAISE EXCEPTION 'PROTECTED_STORAGE_CHANGED: bootstrap/runtime relation identity or structure changed';
END IF;

-- The existing DBA entry point owns derivation, validation and catalog storage.
-- No Java helper call or second metadata authority participates in this phase.
conf_phase := 'view-fields';
CALL a_call_conf_set_dynamic_view_fields(dynamic_view_shapes, in_json -> 'dynamic_views');

conf_phase := 'reports';
DELETE FROM a_capability_report;
IF in_json ? 'reports' AND jsonb_typeof(in_json -> 'reports') = 'array' THEN
    PERFORM a_skd_validate_publication(entry), a_skd_check_compose_hook(entry#>>'{default_settings,onComposeResultHook}')
      FROM jsonb_array_elements(in_json->'reports') AS reports(entry);
    IF EXISTS (
        SELECT FROM jsonb_array_elements(in_json->'reports') AS reports(entry)
        JOIN pg_catalog.pg_proc p ON p.pronamespace=current_schema()::regnamespace
          AND p.proname=entry#>>'{default_settings,onComposeResultHook}'
          AND p.oid=to_regprocedure(format('%I.%I(%I.a_ctx,jsonb)',current_schema(),p.proname,current_schema()))
        WHERE p.ctid=ANY(previous_compose_hooks)
    ) THEN
        RAISE SQLSTATE 'P2001' USING MESSAGE='Report compose hook was not installed by this configuration.';
    END IF;
    DELETE FROM a_skd_report_map m
     WHERE NOT EXISTS (
         SELECT 1
           FROM jsonb_array_elements(in_json -> 'reports') AS rep(val)
          WHERE (rep.val->>'site')::uuid = m.site
            AND rep.val->>'report_code' = m.report_code
     );
    INSERT INTO a_skd_report_map (
        site, report_code, type_code, report_name, schema_version, query_sql,
        public_fields, parameters, fixed_settings, drilldown_targets,
        templates, template_defs,
        row_limit, ttl_seconds, enabled, variants, default_settings, hidden_fields, schema_hash, updated_at
    )
    SELECT (rep.val->>'site')::a_site_ref,
           rep.val->>'report_code',
           NULLIF(rep.val->>'type_code', '')::integer,
           coalesce(rep.val->>'report_name', rep.val->>'report_code'),
           coalesce((SELECT pg_version FROM a_runtime_publication WHERE singleton), 0) + 1,
           rep.val->>'query_sql',
           coalesce(rep.val->'public_fields', '[]'::jsonb),
           coalesce(rep.val->'parameters', '[]'::jsonb),
           coalesce(rep.val->'fixed_settings', '{}'::jsonb),
           coalesce(rep.val->'drilldown_targets', '[]'::jsonb),
           coalesce(rep.val->'templates', '[]'::jsonb),
           coalesce(rep.val->'template_defs', '[]'::jsonb),
           greatest(least(coalesce((rep.val->>'row_limit')::integer, 10000), 1000000), 1),
           greatest(least(coalesce((rep.val->>'ttl_seconds')::integer, 3600), 86400), 60),
           coalesce((rep.val->>'enabled')::boolean, true),
           coalesce(rep.val->'variants', '[]'::jsonb),
           coalesce(rep.val->'default_settings', '{}'::jsonb),
           coalesce(rep.val->'hidden_fields', '[]'::jsonb),
           coalesce(rep.val->>'schema_hash', ''),
           clock_timestamp()
      FROM jsonb_array_elements(in_json -> 'reports') AS rep(val)
    ON CONFLICT (site, report_code) DO UPDATE SET
        type_code = EXCLUDED.type_code,
        report_name = EXCLUDED.report_name,
        schema_version = EXCLUDED.schema_version,
        query_sql = EXCLUDED.query_sql,
        public_fields = EXCLUDED.public_fields,
        parameters = EXCLUDED.parameters,
        fixed_settings = EXCLUDED.fixed_settings,
        drilldown_targets = EXCLUDED.drilldown_targets,
        templates = EXCLUDED.templates,
        template_defs = EXCLUDED.template_defs,
        row_limit = EXCLUDED.row_limit,
        ttl_seconds = EXCLUDED.ttl_seconds,
        enabled = EXCLUDED.enabled,
        variants = EXCLUDED.variants,
        default_settings = EXCLUDED.default_settings,
        hidden_fields = EXCLUDED.hidden_fields,
        schema_hash = EXCLUDED.schema_hash,
        updated_at = clock_timestamp();
    INSERT INTO a_capability_report (site, code, report_code)
    SELECT m.site, m.type_code, m.report_code
      FROM a_skd_report_map m
     WHERE m.enabled AND m.type_code IS NOT NULL
    ON CONFLICT (site, code) DO UPDATE SET report_code = EXCLUDED.report_code;
ELSE
    DELETE FROM a_skd_report_map;
END IF;

conf_phase := 'object-numbers';
CALL a_rebuild_object_numbers();
conf_phase := 'result';
call a_log_debug(publication_messages, ctx.is_debug, '27.1) build publication result ['
    || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
out_json := jsonb_build_object(
    'dynamic_views', dynamic_view_shapes,
    'pending_representation_indexes', (SELECT count(*) FROM a_pending_representation_index),
    'restructure', jsonb_build_object(
        'protocol', 1,
        'source_revision', (SELECT publication_revision FROM pg_temp.tmp_conf_restructure_snapshot),
        'source_fingerprint', (SELECT managed_fingerprint FROM pg_temp.tmp_conf_restructure_snapshot),
        'target_fingerprint', md5((in_json -> 'types')::text),
        'objects', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'action', action,
                'type_id', type_id,
                'old_name', old_name,
                'shadow_name', shadow_name,
                'final_name', final_name,
                'detail', detail
            ) ORDER BY ordinal)
              FROM pg_temp.tmp_conf_restructure_plan
             WHERE action <> 'UNCHANGED'
        ), '[]'::jsonb)
    )
);
result.msg := publication_messages;

EXCEPTION
    WHEN others THEN
        result.msg := coalesce(publication_messages, result.msg);
        call a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
        GET STACKED DIAGNOSTICS error_hint = PG_EXCEPTION_HINT,
            error_detail = PG_EXCEPTION_DETAIL, error_context = PG_EXCEPTION_CONTEXT;
        call a_log_error(result.msg, result.failed, 'Configuration SQL Error:' || SQLSTATE || '-' || SQLERRM
            || a_conf_error_location(conf_phase, error_hint, error_detail, error_context));
END;

END;

$$ LANGUAGE PLPGSQL;


DROP PROCEDURE IF EXISTS a_call_conf_finalize CASCADE;
CREATE PROCEDURE a_call_conf_finalize(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_json jsonb,
    INOUT out_json jsonb
) AS
$$
DECLARE
    r record;
    conf_phase text := 'configuration-saved';
    previous_finalize text := coalesce(current_setting('r1.configuration_finalize',true),'');
    conf_started timestamptz := clock_timestamp();
    error_hint text;
    error_detail text;
    error_context text;
BEGIN
    IF ctx.proc IS DISTINCT FROM 'conf-save-finalize' THEN
        RAISE EXCEPTION 'Unsupported internal DBA procedure: %', ctx.proc;
    END IF;
    IF in_json IS NULL OR jsonb_typeof(in_json) IS DISTINCT FROM 'object' OR
       (SELECT count(*) FROM jsonb_object_keys(in_json)) <> 1 OR
       jsonb_typeof(in_json -> 'configuration_saved') IS DISTINCT FROM 'array'
    THEN
        RAISE EXCEPTION 'Configuration finalize payload must contain only configuration_saved array';
    END IF;

    call a_log_debug(result.msg, ctx.is_debug,
        '28) execute OnConfigurationSaved commands after Dynamic View fields synchronization');
    -- Transaction-local changes also unwind on an exception in this block.
    PERFORM set_config('r1.configuration_finalize',current_schema(),true);
    FOR r IN
        SELECT trigger_json.value ->> 'file_name' AS file_name,
               trigger_json.value ->> 'sql' AS trigger_sql
        FROM jsonb_array_elements(in_json -> 'configuration_saved') WITH ORDINALITY AS trigger_json(value, ordinal)
        ORDER BY trigger_json.ordinal
    LOOP
        IF coalesce(r.file_name, '') !~ '^[a-z][a-z0-9_$]*-on_configuration_saved[.]sql$' THEN
            RAISE EXCEPTION 'OnConfigurationSaved SQL file name is invalid: %', r.file_name;
        END IF;
        IF coalesce(r.trigger_sql, '') = '' THEN
            RAISE EXCEPTION 'OnConfigurationSaved SQL file % is empty', r.file_name;
        END IF;
        call a_log_debug(result.msg, ctx.is_debug, '                           execute ' || r.file_name);
        IF btrim(regexp_replace(r.trigger_sql, E'--[^\\n]*(\\n|$)', '', 'g')) <> '' THEN
            EXECUTE r.trigger_sql;
        END IF;
    END LOOP;
    PERFORM set_config('r1.configuration_finalize',previous_finalize,true);
    conf_phase := 'accounting-reads';
    CALL a_accounting_verify_unconditional_reads();
    conf_phase := 'object-numbers';
    CALL a_rebuild_object_numbers();
    conf_phase := 'exchange-finalize';
    CALL a_exchange_finalize_publication();
    call a_log_debug(result.msg, ctx.is_debug, '28.1) finalize completed ['
        || round(extract(epoch FROM clock_timestamp() - conf_started) * 1000) || ' ms]');
    out_json := '{}'::jsonb;

EXCEPTION
    WHEN others THEN
        call a_log_debug(result.msg, ctx.is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
        GET STACKED DIAGNOSTICS error_hint = PG_EXCEPTION_HINT,
            error_detail = PG_EXCEPTION_DETAIL, error_context = PG_EXCEPTION_CONTEXT;
        call a_log_error(result.msg, result.failed,
            'Configuration finalize SQL Error:' || SQLSTATE || '-' || SQLERRM
            || a_conf_error_location(conf_phase, error_hint, error_detail, error_context));
END;
$$ LANGUAGE PLPGSQL;


DROP PROCEDURE IF EXISTS a_call_conf_set_dynamic_view_fields(jsonb, jsonb) CASCADE;

CREATE PROCEDURE a_call_conf_set_dynamic_view_fields(IN in_views jsonb, IN in_sources jsonb) AS
$$
DECLARE
    v_dynamic_view_type_id text;
    v_dynamic_view_table_name text;
    v_ref_field_name text;
    v_fields_field_name text;
    v_fields_type_id text;
    v_fields_row_type_id text;
    v_fields_field_typ a_attr_typ;
    v_row_field_id text;
    v_schema_field_type_id text;
    v_name_field_id text;
    v_title_field_id text;
    v_source_type_field_id text;
    v_source_field_field_id text;
    v_value_role_field_id text;
    v_value_type_field_id text;
    v_view jsonb;
    v_source jsonb;
    v_override jsonb;
    v_titles jsonb;
    v_auto_fill boolean;
    v_field jsonb;
    v_field_rows jsonb;
    v_field_value jsonb;
    v_view_ref uuid;
    v_main_type_id text;
    v_field_name text;
    v_title text;
    v_value_type_id text;
    v_source_type_id text;
    v_source_field_name text;
    v_is_array boolean;
    v_value_role_code integer;
    v_value_expr text;
    v_updated_count integer;
    v_seen_refs uuid[] := '{}';
    v_seen_fields text[];
    r_source_field record;
BEGIN
    IF jsonb_typeof(in_views) IS DISTINCT FROM 'array'
       OR jsonb_typeof(in_sources) IS DISTINCT FROM 'array'
       OR jsonb_array_length(in_views) <> jsonb_array_length(in_sources) THEN
        RAISE EXCEPTION 'Normalized custom-query Views must be a JSON array';
    END IF;

    SELECT tm.id,
           tm.type_name,
           ref_field.field_name,
           fields_field.field_name,
           fields_field.field_type_id,
           CASE
               WHEN fields_field.field_type_t_typ = 's'
                   THEN '2' || right(fields_field.field_type_id, 4)
               ELSE fields_field.field_type_id
           END,
           fields_field.field_typ
      INTO v_dynamic_view_type_id,
           v_dynamic_view_table_name,
           v_ref_field_name,
           v_fields_field_name,
           v_fields_type_id,
           v_fields_row_type_id,
           v_fields_field_typ
      FROM a_type_map tm
      JOIN a_type_field_map ref_field
        ON ref_field.owner_id = tm.id
       AND ref_field.field_name = 'ref$'
      JOIN a_type_field_map fields_field
        ON fields_field.owner_id = tm.id
       AND fields_field.field_name = 'fields$'
     WHERE tm.type_name = 'md_dynamic_view'
       AND tm.t_typ = 't';
    IF NOT FOUND OR v_fields_field_typ <> 't' THEN
        RAISE EXCEPTION 'Published md_dynamic_view fields$ metadata is unavailable';
    END IF;

    SELECT row_field.field_id,
           CASE
               WHEN row_field.field_type_t_typ = 's'
                   THEN '2' || right(row_field.field_type_id, 4)
               ELSE row_field.field_type_id
           END
      INTO v_row_field_id,
           v_schema_field_type_id
      FROM a_type_field_map row_field
     WHERE row_field.owner_id = v_fields_row_type_id
       AND row_field.field_name = 'field$';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Published Dynamic View result row metadata is unavailable';
    END IF;

    SELECT max(field_id) FILTER (WHERE field_name = 'field$'),
           max(field_id) FILTER (WHERE field_name = 'title$'),
           max(field_id) FILTER (WHERE field_name = 'source_type$'),
           max(field_id) FILTER (WHERE field_name = 'source_field$'),
           max(field_id) FILTER (WHERE field_name = 'value_role$'),
           max(field_id) FILTER (WHERE field_name = 'value_type$')
      INTO v_name_field_id,
           v_title_field_id,
           v_source_type_field_id,
           v_source_field_field_id,
           v_value_role_field_id,
           v_value_type_field_id
      FROM a_type_field_map
     WHERE owner_id = v_schema_field_type_id;
    IF v_name_field_id IS NULL OR v_title_field_id IS NULL OR
       v_source_type_field_id IS NULL OR v_source_field_field_id IS NULL OR
       v_value_role_field_id IS NULL OR v_value_type_field_id IS NULL
    THEN
        RAISE EXCEPTION 'Published Dynamic View result-field metadata is incomplete';
    END IF;

    FOR v_view IN
        SELECT value
          FROM jsonb_array_elements(in_views) WITH ORDINALITY AS views(value, ordinal)
         ORDER BY views.ordinal
    LOOP
        IF jsonb_typeof(v_view) IS DISTINCT FROM 'object' OR
           jsonb_typeof(v_view -> 'fields') IS DISTINCT FROM 'array'
        THEN
            RAISE EXCEPTION 'Normalized custom-query View is malformed: %', v_view;
        END IF;
        v_view_ref := (v_view ->> 'ref')::uuid;
        IF v_view_ref = ANY(v_seen_refs) THEN
            RAISE EXCEPTION 'Normalized custom-query View is duplicated: %', v_view_ref;
        END IF;
        v_seen_refs := array_append(v_seen_refs, v_view_ref);
        SELECT value INTO STRICT v_source FROM jsonb_array_elements(in_sources)
        WHERE value ->> 'ref' = v_view_ref::text;
        IF jsonb_typeof(v_source -> 'auto_fill_available_fields') IS DISTINCT FROM 'boolean'
           OR jsonb_typeof(v_source -> 'field_overrides') IS DISTINCT FROM 'array'
        THEN RAISE EXCEPTION 'Custom-query View has invalid field options: %', v_view_ref; END IF;
        v_auto_fill := (v_source ->> 'auto_fill_available_fields')::boolean;
        v_titles := '{}'::jsonb;
        FOR v_override IN SELECT value FROM jsonb_array_elements(v_source -> 'field_overrides') LOOP
            IF jsonb_typeof(v_override) IS DISTINCT FROM 'object'
               OR jsonb_typeof(v_override -> 'name') IS DISTINCT FROM 'string'
               OR v_titles ? (v_override ->> 'name')
               OR (v_override -> 'title' IS NOT NULL AND v_override -> 'title' <> 'null'::jsonb
                   AND (jsonb_typeof(v_override -> 'title') <> 'string' OR v_override ->> 'title' = ''))
            THEN RAISE EXCEPTION 'Invalid or duplicate custom-query field override: %', v_view_ref; END IF;
            v_titles := v_titles || jsonb_build_object(v_override ->> 'name', v_override -> 'title');
        END LOOP;
        v_main_type_id := v_source ->> 'main_type_id';
        IF v_main_type_id IS NOT NULL AND v_main_type_id !~ '^1[0-9a-f]{4}$' THEN
            RAISE EXCEPTION 'Normalized custom-query View has invalid main type: %', v_view_ref;
        END IF;

        v_field_rows := '[]'::jsonb;
        v_seen_fields := '{}';
        FOR v_field IN
            SELECT value
              FROM jsonb_array_elements(v_view -> 'fields') WITH ORDINALITY AS fields(value, ordinal)
             ORDER BY fields.ordinal
        LOOP
            IF jsonb_typeof(v_field) IS DISTINCT FROM 'object' THEN
                RAISE EXCEPTION 'Normalized custom-query field is malformed: %', v_view_ref;
            END IF;
            v_field_name := v_field ->> 'name';
            IF v_field_name !~ '^[a-z][a-z0-9_]*[$]$' OR octet_length(v_field_name) > 60 THEN
                RAISE EXCEPTION 'Normalized custom-query field name is invalid: %.%', v_view_ref, v_field_name;
            END IF;
            IF v_field_name = ANY(v_seen_fields) THEN
                RAISE EXCEPTION 'Normalized custom-query field is duplicated: %.%', v_view_ref, v_field_name;
            END IF;
            v_seen_fields := array_append(v_seen_fields, v_field_name);
            IF NOT v_auto_fill AND NOT (v_titles ? v_field_name) THEN CONTINUE; END IF;

            v_value_type_id := v_field ->> 'type_id';
            v_source_type_id := nullif(v_field ->> 'source_type_id', '');
            v_source_field_name := nullif(v_field ->> 'source_field', '');
            IF jsonb_typeof(v_field -> 'is_array') IS DISTINCT FROM 'boolean' THEN
                RAISE EXCEPTION 'Normalized custom-query field has no array marker: %.%', v_view_ref, v_field_name;
            END IF;
            v_is_array := (v_field ->> 'is_array')::boolean;
            v_title := v_titles ->> v_field_name;

            v_field_value := jsonb_build_object(v_name_field_id, v_field_name);
            IF coalesce(v_title, '') <> '' THEN
                v_field_value := v_field_value || jsonb_build_object(v_title_field_id, v_title);
            END IF;

            IF v_source_type_id IS NOT NULL AND v_source_field_name IS NOT NULL THEN
                SELECT source_field.owner_t_typ,
                       source_field.owner_id,
                       source_field.field_type_id,
                       source_field.field_typ
                  INTO r_source_field
                  FROM a_type_field_map source_field
                 WHERE source_field.owner_id = v_source_type_id
                   AND source_field.field_name = v_source_field_name;
                IF NOT FOUND OR r_source_field.field_type_id <> v_value_type_id OR
                   (r_source_field.field_typ = 't') IS DISTINCT FROM v_is_array
                THEN
                    RAISE EXCEPTION 'Normalized custom-query source field does not match result: %.%',
                        v_view_ref, v_field_name;
                END IF;
                IF v_source_type_id IS DISTINCT FROM v_main_type_id THEN
                    v_field_value := v_field_value || jsonb_build_object(
                        v_source_type_field_id, v_source_type_id);
                END IF;
                IF v_source_field_name <> v_field_name THEN
                    v_field_value := v_field_value || jsonb_build_object(
                        v_source_field_field_id,
                        v_source_field_name
                    );
                END IF;
            ELSIF v_source_type_id IS NULL AND v_source_field_name IS NULL THEN
                SELECT capability.value_role_code
                  INTO v_value_role_code
                  FROM a_dynamic_query_value_role_map capability
                 WHERE capability.value_type_id = v_value_type_id
                   AND capability.is_array = v_is_array;
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Normalized custom-query value role capability is unavailable: %.% -> %',
                        v_view_ref, v_field_name,
                        v_value_type_id || CASE WHEN v_is_array THEN '[]' ELSE '' END;
                END IF;
                v_field_value := v_field_value || jsonb_build_object(
                    v_value_role_field_id, v_value_role_code,
                    v_value_type_field_id, v_value_type_id
                );
            ELSE
                RAISE EXCEPTION 'Normalized custom-query source field is incomplete: %.%',
                    v_view_ref, v_field_name;
            END IF;

            v_field_rows := v_field_rows || jsonb_build_array(
                jsonb_build_object(v_row_field_id, v_field_value)
            );
        END LOOP;
        IF jsonb_array_length(v_field_rows) = 0 THEN
            RAISE EXCEPTION 'Normalized custom-query View has no fields: %', v_view_ref;
        END IF;

        v_value_expr := a_conf_json_value_sql(
            'field',
            v_fields_type_id,
            v_fields_field_typ,
            v_field_rows
        );
        EXECUTE format(
            'UPDATE %I SET %I = %s WHERE %I::uuid = $1',
            v_dynamic_view_table_name,
            v_fields_field_name,
            v_value_expr,
            v_ref_field_name
        ) USING v_view_ref;
        GET DIAGNOSTICS v_updated_count = ROW_COUNT;
        IF v_updated_count <> 1 THEN
            RAISE EXCEPTION 'Published custom-query Dynamic View row is unavailable: %', v_view_ref;
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_call_conf_set_dynamic_view_fields(jsonb, jsonb) FROM PUBLIC;
