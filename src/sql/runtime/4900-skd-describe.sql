-- SKDI-07b, SKDI-07c, SKDI-07d: Read-only SKD query describe infrastructure.
-- Zero row execution, zero permanent DDL, zero configuration mutation.
-- Reuses a_dynamic_query_origins(text) from 1600-mode-dba.sql.

-- ============================================================================
-- 1. Shared SQL lexer helper: single-statement read-only SELECT validator
-- ============================================================================
CREATE OR REPLACE FUNCTION a_skd_validate_readonly_select(in_sql text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $skd_validate$
DECLARE
    v_len integer;
    v_pos integer := 1;
    v_start integer;
    v_end integer;
    v_ch text;
    v_depth integer;
    v_quote text;
    v_escape boolean;
    v_closed boolean;
    v_look integer;
    v_cont_nl boolean;
    v_delim text;
    v_close_off integer;
    v_word text;
    v_word_upper text;
    v_paren_depth integer := 0;
    v_leading_parens integer := 0;
    v_first_kw text := NULL;
    v_first_pos integer := NULL;
    v_prev_word text := NULL;
    v_seen_semicolon boolean := false;
    v_semicolon_pos integer := NULL;
    v_has_top_select boolean := false;
    v_strip_end integer := NULL;
    v_forbidden CONSTANT text[] := ARRAY[
        'INSERT','UPDATE','DELETE','MERGE','CREATE','ALTER','DROP','TRUNCATE',
        'GRANT','REVOKE','CALL','DO','COPY','SET','RESET','LOCK','VACUUM',
        'ANALYZE','REINDEX','CLUSTER','COMMENT','SECURITY','EXECUTE','PREPARE',
        'DEALLOCATE','DISCARD','LISTEN','NOTIFY','UNLISTEN','CHECKPOINT',
        'BEGIN','COMMIT','ROLLBACK','SAVEPOINT','RELEASE','INTO'
    ];
BEGIN
    IF in_sql IS NULL OR btrim(in_sql) = '' THEN
        RETURN jsonb_build_object(
            'valid', false,
            'code', 'empty_query',
            'message', 'Query text must not be empty.',
            'position', 1
        );
    END IF;

    v_len := length(in_sql);
    v_strip_end := v_len;

    WHILE v_pos <= v_len LOOP
        v_start := v_pos;
        v_ch := substr(in_sql, v_pos, 1);

        -- Whitespace
        IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
            v_pos := v_pos + 1;
            CONTINUE;
        END IF;

        -- Line comment --
        IF substr(in_sql, v_pos, 2) = '--' THEN
            v_pos := v_pos + 2;
            WHILE v_pos <= v_len AND substr(in_sql, v_pos, 1) NOT IN (chr(10), chr(13)) LOOP
                v_pos := v_pos + 1;
            END LOOP;
            CONTINUE;
        END IF;

        -- Nested block comment /* ... */
        IF substr(in_sql, v_pos, 2) = '/*' THEN
            v_depth := 1;
            v_pos := v_pos + 2;
            WHILE v_pos <= v_len AND v_depth > 0 LOOP
                IF substr(in_sql, v_pos, 2) = '/*' THEN
                    v_depth := v_depth + 1;
                    v_pos := v_pos + 2;
                ELSIF substr(in_sql, v_pos, 2) = '*/' THEN
                    v_depth := v_depth - 1;
                    v_pos := v_pos + 2;
                ELSE
                    v_pos := v_pos + 1;
                END IF;
            END LOOP;
            IF v_depth <> 0 THEN
                RETURN jsonb_build_object(
                    'valid', false,
                    'code', 'syntax_error',
                    'message', 'Unterminated block comment.',
                    'position', v_start
                );
            END IF;
            CONTINUE;
        END IF;

        -- Anything appearing after a semicolon is a multi-statement attempt
        IF v_seen_semicolon THEN
            RETURN jsonb_build_object(
                'valid', false,
                'code', 'multiple_statements',
                'message', 'Only a single SELECT statement is allowed.',
                'position', v_start
            );
        END IF;

        -- Semicolon (only allowed once at the very end)
        IF v_ch = ';' THEN
            v_seen_semicolon := true;
            v_semicolon_pos := v_start;
            v_strip_end := v_start - 1;
            v_pos := v_pos + 1;
            CONTINUE;
        END IF;

        -- Unquoted identifier / keyword (or E'...' escape string)
        IF v_ch ~ '^[A-Za-z_]$' OR ascii(v_ch) >= 128 THEN
            v_pos := v_pos + 1;
            WHILE v_pos <= v_len LOOP
                v_ch := substr(in_sql, v_pos, 1);
                EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_$]$' OR ascii(v_ch) >= 128);
                v_pos := v_pos + 1;
            END LOOP;
            v_word := substr(in_sql, v_start, v_pos - v_start);
            v_word_upper := upper(v_word);

            -- E'...' escape string literal
            IF v_word_upper = 'E' AND substr(in_sql, v_pos, 1) = '''' THEN
                v_quote := '''';
                v_escape := true;
                v_closed := false;
                v_pos := v_pos + 1;
                WHILE v_pos <= v_len LOOP
                    v_ch := substr(in_sql, v_pos, 1);
                    IF v_escape AND v_ch = chr(92) THEN
                        v_pos := v_pos + 2;
                    ELSIF v_ch = v_quote THEN
                        v_pos := v_pos + 1;
                        IF substr(in_sql, v_pos, 1) = v_quote THEN
                            v_pos := v_pos + 1;
                        ELSE
                            v_look := v_pos;
                            v_cont_nl := false;
                            WHILE v_look <= v_len LOOP
                                v_ch := substr(in_sql, v_look, 1);
                                IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
                                    v_cont_nl := v_cont_nl OR v_ch IN (chr(10), chr(13));
                                    v_look := v_look + 1;
                                ELSIF substr(in_sql, v_look, 2) = '--' THEN
                                    v_look := v_look + 2;
                                    WHILE v_look <= v_len AND substr(in_sql, v_look, 1) NOT IN (chr(10), chr(13)) LOOP
                                        v_look := v_look + 1;
                                    END LOOP;
                                ELSE
                                    EXIT;
                                END IF;
                            END LOOP;
                            IF v_cont_nl AND substr(in_sql, v_look, 1) = '''' THEN
                                v_pos := v_look + 1;
                            ELSE
                                v_closed := true;
                                EXIT;
                            END IF;
                        END IF;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                END LOOP;
                IF NOT v_closed THEN
                    RETURN jsonb_build_object(
                        'valid', false,
                        'code', 'syntax_error',
                        'message', 'Unterminated escape string literal.',
                        'position', v_start
                    );
                END IF;
                v_prev_word := NULL;
                CONTINUE;
            END IF;

            IF v_first_kw IS NULL THEN
                v_first_kw := v_word_upper;
                v_first_pos := v_start;
                IF v_first_kw NOT IN ('SELECT', 'WITH') THEN
                    RETURN jsonb_build_object(
                        'valid', false,
                        'code', 'not_select',
                        'message', format('Only SELECT or WITH ... SELECT statements are allowed (found %s).', v_first_kw),
                        'position', v_first_pos
                    );
                END IF;
            END IF;

            IF v_paren_depth <= v_leading_parens AND v_word_upper = 'SELECT' THEN
                v_has_top_select := true;
            END IF;

            -- Reject forbidden DML/DDL/admin keywords (allow after '.' member access or 'AS' column/table alias — SKM-18)
            IF v_prev_word IS DISTINCT FROM '.' AND v_prev_word IS DISTINCT FROM 'AS' AND v_word_upper = ANY(v_forbidden) THEN
                RETURN jsonb_build_object(
                    'valid', false,
                    'code', 'forbidden_keyword',
                    'message', format('Forbidden keyword %s in read-only SKD query.', v_word_upper),
                    'position', v_start
                );
            END IF;

            -- Reject locking clauses: FOR UPDATE / FOR NO KEY UPDATE / FOR SHARE / FOR KEY SHARE
            IF v_prev_word = 'FOR' AND v_word_upper IN ('UPDATE', 'SHARE', 'KEY', 'NO') THEN
                RETURN jsonb_build_object(
                    'valid', false,
                    'code', 'forbidden_keyword',
                    'message', format('Row-locking clause FOR %s is not allowed in read-only SKD query.', v_word_upper),
                    'position', v_start
                );
            END IF;

            v_prev_word := v_word_upper;
            CONTINUE;
        END IF;

        -- Single-quoted literal or double-quoted identifier
        IF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
            v_escape := v_quote = '''' AND current_setting('standard_conforming_strings') = 'off';
            v_closed := false;
            v_pos := v_pos + 1;
            WHILE v_pos <= v_len LOOP
                v_ch := substr(in_sql, v_pos, 1);
                IF v_escape AND v_ch = chr(92) THEN
                    v_pos := v_pos + 2;
                ELSIF v_ch = v_quote THEN
                    v_pos := v_pos + 1;
                    IF substr(in_sql, v_pos, 1) = v_quote THEN
                        v_pos := v_pos + 1;
                    ELSE
                        v_look := v_pos;
                        v_cont_nl := false;
                        IF v_quote = '''' THEN
                            WHILE v_look <= v_len LOOP
                                v_ch := substr(in_sql, v_look, 1);
                                IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
                                    v_cont_nl := v_cont_nl OR v_ch IN (chr(10), chr(13));
                                    v_look := v_look + 1;
                                ELSIF substr(in_sql, v_look, 2) = '--' THEN
                                    v_look := v_look + 2;
                                    WHILE v_look <= v_len AND substr(in_sql, v_look, 1) NOT IN (chr(10), chr(13)) LOOP
                                        v_look := v_look + 1;
                                    END LOOP;
                                ELSE
                                    EXIT;
                                END IF;
                            END LOOP;
                        END IF;
                        IF v_cont_nl AND substr(in_sql, v_look, 1) = '''' THEN
                            v_pos := v_look + 1;
                        ELSE
                            v_closed := true;
                            EXIT;
                        END IF;
                    END IF;
                ELSE
                    v_pos := v_pos + 1;
                END IF;
            END LOOP;
            IF NOT v_closed THEN
                RETURN jsonb_build_object(
                    'valid', false,
                    'code', 'syntax_error',
                    'message', 'Unterminated quoted token.',
                    'position', v_start
                );
            END IF;
            v_prev_word := NULL;
            CONTINUE;
        END IF;

        -- Dollar-quoted string $tag$...$tag$
        IF v_ch = '$' THEN
            v_delim := NULL;
            v_end := v_pos + 1;
            v_ch := substr(in_sql, v_end, 1);
            IF v_ch ~ '^[A-Za-z_]$' OR ascii(v_ch) >= 128 THEN
                v_end := v_end + 1;
                WHILE v_end <= v_len LOOP
                    v_ch := substr(in_sql, v_end, 1);
                    EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_]$' OR ascii(v_ch) >= 128);
                    v_end := v_end + 1;
                END LOOP;
            END IF;
            IF substr(in_sql, v_end, 1) = '$' THEN
                v_delim := substr(in_sql, v_pos, v_end - v_pos + 1);
            END IF;
            IF v_delim IS NOT NULL THEN
                v_close_off := strpos(substr(in_sql, v_end + 1), v_delim);
                IF v_close_off = 0 THEN
                    RETURN jsonb_build_object(
                        'valid', false,
                        'code', 'syntax_error',
                        'message', 'Unterminated dollar-quoted string.',
                        'position', v_start
                    );
                END IF;
                v_pos := v_end + v_close_off + length(v_delim);
                v_prev_word := NULL;
                CONTINUE;
            END IF;
        END IF;

        -- Track parentheses and dot-qualification (SKM-18: allow leading parens like (SELECT ...) UNION ALL (SELECT ...))
        IF v_ch = '(' THEN
            v_paren_depth := v_paren_depth + 1;
            IF v_first_kw IS NULL THEN
                v_leading_parens := v_leading_parens + 1;
            END IF;
            v_prev_word := NULL;
        ELSIF v_ch = ')' THEN
            v_paren_depth := v_paren_depth - 1;
            IF v_paren_depth < 0 THEN
                RETURN jsonb_build_object(
                    'valid', false,
                    'code', 'syntax_error',
                    'message', 'Unmatched closing parenthesis.',
                    'position', v_start
                );
            END IF;
            v_prev_word := NULL;
        ELSIF v_ch = '.' THEN
            v_prev_word := '.';
        ELSE
            v_prev_word := NULL;
        END IF;

        v_pos := v_pos + 1;
    END LOOP;

    IF v_first_kw IS NULL THEN
        RETURN jsonb_build_object(
            'valid', false,
            'code', 'empty_query',
            'message', 'Query text must contain a SELECT statement.',
            'position', 1
        );
    END IF;

    IF v_paren_depth <> 0 THEN
        RETURN jsonb_build_object(
            'valid', false,
            'code', 'syntax_error',
            'message', 'Unmatched opening parenthesis.',
            'position', v_len
        );
    END IF;

    IF NOT v_has_top_select THEN
        RETURN jsonb_build_object(
            'valid', false,
            'code', 'not_select',
            'message', 'WITH query must conclude with a top-level SELECT statement.',
            'position', COALESCE(v_first_pos, 1)
        );
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'code', 'ok',
        'message', 'OK',
        'position', NULL,
        'strippedSql', btrim(substr(in_sql, 1, v_strip_end))
    );
END;
$skd_validate$;
REVOKE ALL ON FUNCTION a_skd_validate_readonly_select(text) FROM PUBLIC, r1_runtime;

-- Validate every executable source before replacing a published report,
-- including nested union branches, default settings and movement queries.
CREATE OR REPLACE FUNCTION a_skd_validate_publication(rep jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    query_text text;
    validation jsonb;
BEGIN
    FOR query_text IN
        WITH RECURSIVE variants(v) AS (
            SELECT value FROM jsonb_array_elements(rep->'variants')
            UNION ALL SELECT rep->'default_settings'
        ), datasets(d) AS (
            SELECT elem FROM variants CROSS JOIN LATERAL jsonb_array_elements(v->'dataSets') elem
            UNION ALL
            SELECT elem FROM datasets CROSS JOIN LATERAL jsonb_array_elements(d->'items') elem
             WHERE lower(d->>'kind')='union'
        )
        SELECT rep->>'query_sql'
        UNION SELECT v->>'compiledSql' FROM variants WHERE v ? 'compiledSql'
        UNION SELECT v#>>'{balanceConfig,movementSourceSql}' FROM variants WHERE v->'balanceConfig' ? 'movementSourceSql'
        UNION SELECT coalesce(d->>'compiledSql',d->>'queryText') FROM datasets WHERE lower(coalesce(d->>'kind','query'))='query'
    LOOP
        validation := a_skd_validate_readonly_select(query_text);
        IF (validation->>'valid')::boolean IS NOT TRUE THEN
            RAISE SQLSTATE 'P2001' USING MESSAGE=format('Report %s: %s',rep->>'report_code',validation->>'message');
        END IF;
    END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION a_skd_validate_publication(jsonb) FROM PUBLIC, r1_runtime;


-- ============================================================================
-- 2. Safe typed parameter placeholder replacement
-- ============================================================================
CREATE OR REPLACE FUNCTION a_skd_resolve_param_type_oid(in_sql_type text, in_type_id text)
RETURNS oid
LANGUAGE plpgsql
STABLE
AS $skd_param_type$
DECLARE
    v_norm text;
    v_is_array boolean := false;
    v_base_oid oid := NULL;
    v_array_oid oid := NULL;
BEGIN
    IF in_sql_type IS NOT NULL AND btrim(in_sql_type) <> '' THEN
        v_norm := lower(regexp_replace(btrim(in_sql_type), '\s+', ' ', 'g'));
        IF right(v_norm, 2) = '[]' THEN
            v_is_array := true;
            v_norm := btrim(left(v_norm, length(v_norm) - 2));
        END IF;

        v_base_oid := CASE v_norm
            WHEN 'boolean' THEN 'pg_catalog.bool'::regtype::oid
            WHEN 'bool' THEN 'pg_catalog.bool'::regtype::oid
            WHEN 'smallint' THEN 'pg_catalog.int2'::regtype::oid
            WHEN 'int2' THEN 'pg_catalog.int2'::regtype::oid
            WHEN 'integer' THEN 'pg_catalog.int4'::regtype::oid
            WHEN 'int' THEN 'pg_catalog.int4'::regtype::oid
            WHEN 'int4' THEN 'pg_catalog.int4'::regtype::oid
            WHEN 'bigint' THEN 'pg_catalog.int8'::regtype::oid
            WHEN 'int8' THEN 'pg_catalog.int8'::regtype::oid
            WHEN 'numeric' THEN 'pg_catalog.numeric'::regtype::oid
            WHEN 'decimal' THEN 'pg_catalog.numeric'::regtype::oid
            WHEN 'real' THEN 'pg_catalog.float4'::regtype::oid
            WHEN 'float4' THEN 'pg_catalog.float4'::regtype::oid
            WHEN 'double precision' THEN 'pg_catalog.float8'::regtype::oid
            WHEN 'float8' THEN 'pg_catalog.float8'::regtype::oid
            WHEN 'text' THEN 'pg_catalog.text'::regtype::oid
            WHEN 'varchar' THEN 'pg_catalog.varchar'::regtype::oid
            WHEN 'character varying' THEN 'pg_catalog.varchar'::regtype::oid
            WHEN 'char' THEN 'pg_catalog.bpchar'::regtype::oid
            WHEN 'character' THEN 'pg_catalog.bpchar'::regtype::oid
            WHEN 'bpchar' THEN 'pg_catalog.bpchar'::regtype::oid
            WHEN 'date' THEN 'pg_catalog.date'::regtype::oid
            WHEN 'time' THEN 'pg_catalog.time'::regtype::oid
            WHEN 'time without time zone' THEN 'pg_catalog.time'::regtype::oid
            WHEN 'timetz' THEN 'pg_catalog.timetz'::regtype::oid
            WHEN 'time with time zone' THEN 'pg_catalog.timetz'::regtype::oid
            WHEN 'timestamp' THEN 'pg_catalog.timestamp'::regtype::oid
            WHEN 'timestamp without time zone' THEN 'pg_catalog.timestamp'::regtype::oid
            WHEN 'timestamptz' THEN 'pg_catalog.timestamptz'::regtype::oid
            WHEN 'timestamp with time zone' THEN 'pg_catalog.timestamptz'::regtype::oid
            WHEN 'interval' THEN 'pg_catalog.interval'::regtype::oid
            WHEN 'uuid' THEN 'pg_catalog.uuid'::regtype::oid
            WHEN 'json' THEN 'pg_catalog.json'::regtype::oid
            WHEN 'jsonb' THEN 'pg_catalog.jsonb'::regtype::oid
            WHEN 'bytea' THEN 'pg_catalog.bytea'::regtype::oid
            ELSE NULL
        END;

        IF v_base_oid IS NOT NULL AND v_is_array THEN
            SELECT t.typarray INTO v_array_oid FROM pg_catalog.pg_type t WHERE t.oid = v_base_oid;
            RETURN NULLIF(v_array_oid, 0::oid);
        END IF;
        RETURN v_base_oid;
    END IF;

    IF in_type_id IS NOT NULL AND btrim(in_type_id) <> '' THEN
        SELECT tm.type_oid
          INTO v_base_oid
          FROM a_type_map tm
         WHERE tm.id = btrim(in_type_id)
           AND tm.type_oid IS NOT NULL;
        RETURN v_base_oid;
    END IF;

    RETURN NULL;
END;
$skd_param_type$;
REVOKE ALL ON FUNCTION a_skd_resolve_param_type_oid(text, text) FROM PUBLIC, r1_runtime;


CREATE OR REPLACE FUNCTION a_skd_shape_describe_sql(in_sql text, in_params jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $skd_shape$
DECLARE
    v_result text := '';
    v_len integer := length(COALESCE(in_sql, ''));
    v_pos integer := 1;
    v_start integer;
    v_end integer;
    v_depth integer;
    v_close_off integer;
    v_ch text;
    v_quote text;
    v_delim text;
    v_escape boolean;
    v_closed boolean;
    v_look integer;
    v_cont_nl boolean;
    v_param_name text;
    v_param_rec jsonb;
    v_type_oid oid;
    v_type_name text;
    v_seen text[] := ARRAY[]::text[];
    v_detected jsonb := '[]'::jsonb;
    v_diagnostics jsonb := '[]'::jsonb;
    v_needs_clarification boolean := false;
    v_prev_ch text := '';
    v_next_ch text;
    v_params jsonb := CASE WHEN jsonb_typeof(in_params) = 'array' THEN in_params ELSE '[]'::jsonb END;
BEGIN
    WHILE v_pos <= v_len LOOP
        v_start := v_pos;
        v_ch := substr(in_sql, v_pos, 1);
        v_escape := false;

        -- Line comment --
        IF substr(in_sql, v_pos, 2) = '--' THEN
            v_pos := v_pos + 2;
            WHILE v_pos <= v_len AND substr(in_sql, v_pos, 1) NOT IN (chr(10), chr(13)) LOOP
                v_pos := v_pos + 1;
            END LOOP;
            v_result := v_result || substr(in_sql, v_start, v_pos - v_start);
            v_prev_ch := ' ';
            CONTINUE;
        END IF;

        -- Nested block comment /* ... */
        IF substr(in_sql, v_pos, 2) = '/*' THEN
            v_depth := 1;
            v_pos := v_pos + 2;
            WHILE v_pos <= v_len AND v_depth > 0 LOOP
                IF substr(in_sql, v_pos, 2) = '/*' THEN
                    v_depth := v_depth + 1;
                    v_pos := v_pos + 2;
                ELSIF substr(in_sql, v_pos, 2) = '*/' THEN
                    v_depth := v_depth - 1;
                    v_pos := v_pos + 2;
                ELSE
                    v_pos := v_pos + 1;
                END IF;
            END LOOP;
            IF v_depth <> 0 THEN
                RAISE EXCEPTION 'Unterminated SKD query comment';
            END IF;
            v_result := v_result || substr(in_sql, v_start, v_pos - v_start);
            v_prev_ch := ' ';
            CONTINUE;
        END IF;

        -- Unquoted identifiers (including trailing $1/$2) and E'...'
        IF v_ch ~ '^[A-Za-z_]$' OR ascii(v_ch) >= 128 THEN
            v_pos := v_pos + 1;
            WHILE v_pos <= v_len LOOP
                v_ch := substr(in_sql, v_pos, 1);
                EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_$]$' OR ascii(v_ch) >= 128);
                v_pos := v_pos + 1;
            END LOOP;
            v_escape := lower(substr(in_sql, v_start, v_pos - v_start)) = 'e'
                        AND substr(in_sql, v_pos, 1) = '''';
            IF NOT v_escape THEN
                v_result := v_result || substr(in_sql, v_start, v_pos - v_start);
                v_prev_ch := substr(in_sql, v_pos - 1, 1);
                CONTINUE;
            END IF;
            v_ch := '''';
        END IF;

        -- Single-quoted literal or double-quoted identifier
        IF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
            v_escape := v_quote = '''' AND (v_escape OR current_setting('standard_conforming_strings') = 'off');
            v_closed := false;
            v_pos := v_pos + 1;
            WHILE v_pos <= v_len LOOP
                v_ch := substr(in_sql, v_pos, 1);
                IF v_escape AND v_ch = chr(92) THEN
                    v_pos := v_pos + 2;
                ELSIF v_ch = v_quote THEN
                    v_pos := v_pos + 1;
                    IF substr(in_sql, v_pos, 1) = v_quote THEN
                        v_pos := v_pos + 1;
                    ELSE
                        v_look := v_pos;
                        v_cont_nl := false;
                        IF v_quote = '''' THEN
                            WHILE v_look <= v_len LOOP
                                v_ch := substr(in_sql, v_look, 1);
                                IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
                                    v_cont_nl := v_cont_nl OR v_ch IN (chr(10), chr(13));
                                    v_look := v_look + 1;
                                ELSIF substr(in_sql, v_look, 2) = '--' THEN
                                    v_look := v_look + 2;
                                    WHILE v_look <= v_len AND substr(in_sql, v_look, 1) NOT IN (chr(10), chr(13)) LOOP
                                        v_look := v_look + 1;
                                    END LOOP;
                                ELSE
                                    EXIT;
                                END IF;
                            END LOOP;
                        END IF;
                        IF v_cont_nl AND substr(in_sql, v_look, 1) = '''' THEN
                            v_pos := v_look + 1;
                        ELSE
                            v_closed := true;
                            EXIT;
                        END IF;
                    END IF;
                ELSE
                    v_pos := v_pos + 1;
                END IF;
            END LOOP;
            IF NOT v_closed THEN
                RAISE EXCEPTION 'Unterminated SKD query quoted token';
            END IF;
            v_result := v_result || substr(in_sql, v_start, v_pos - v_start);
            v_prev_ch := v_quote;
            CONTINUE;
        END IF;

        -- Dollar-quoted string OR positional parameter $1, $2, ...
        IF v_ch = '$' THEN
            v_delim := NULL;
            v_end := v_pos + 1;
            v_ch := substr(in_sql, v_end, 1);
            IF v_ch ~ '^[A-Za-z_]$' OR ascii(v_ch) >= 128 THEN
                v_end := v_end + 1;
                WHILE v_end <= v_len LOOP
                    v_ch := substr(in_sql, v_end, 1);
                    EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_]$' OR ascii(v_ch) >= 128);
                    v_end := v_end + 1;
                END LOOP;
            END IF;
            IF substr(in_sql, v_end, 1) = '$' THEN
                v_delim := substr(in_sql, v_pos, v_end - v_pos + 1);
            END IF;
            IF v_delim IS NOT NULL THEN
                v_close_off := strpos(substr(in_sql, v_end + 1), v_delim);
                IF v_close_off = 0 THEN
                    RAISE EXCEPTION 'Unterminated SKD query dollar-quoted string';
                END IF;
                v_pos := v_end + v_close_off + length(v_delim);
                v_result := v_result || substr(in_sql, v_start, v_pos - v_start);
                v_prev_ch := '$';
                CONTINUE;
            ELSIF substr(in_sql, v_pos + 1, 1) ~ '^[0-9]$' THEN
                v_end := v_pos + 1;
                WHILE substr(in_sql, v_end, 1) ~ '^[0-9]$' LOOP
                    v_end := v_end + 1;
                END LOOP;
                v_next_ch := substr(in_sql, v_end, 1);
                IF NOT (v_next_ch ~ '^[A-Za-z_]$' OR ascii(v_next_ch) >= 128) THEN
                    v_param_name := '$' || COALESCE(NULLIF(ltrim(substr(in_sql, v_pos + 1, v_end - v_pos - 1), '0'), ''), '0');
                    SELECT p INTO v_param_rec
                      FROM jsonb_array_elements(v_params) AS p
                     WHERE p->>'name' IN (v_param_name, substr(v_param_name, 2))
                     LIMIT 1;
                    v_type_oid := a_skd_resolve_param_type_oid(v_param_rec->>'sqlType', v_param_rec->>'typeId');
                    IF v_type_oid IS NOT NULL THEN
                        v_type_name := format_type(v_type_oid, NULL::integer);
                        v_result := v_result || format('NULL::%s', v_type_name);
                    ELSE
                        v_type_name := NULL;
                        v_result := v_result || 'NULL';
                        v_needs_clarification := true;
                    END IF;
                    IF NOT (v_param_name = ANY(v_seen)) THEN
                        v_seen := array_append(v_seen, v_param_name);
                        v_detected := v_detected || jsonb_build_array(jsonb_build_object(
                            'name', v_param_name,
                            'inferredType', v_type_name,
                            'needsTypeClarification', v_type_oid IS NULL
                        ));
                        IF v_type_oid IS NULL THEN
                            v_diagnostics := v_diagnostics || jsonb_build_array(jsonb_build_object(
                                'code', 'param_type_clarification',
                                'severity', 'warning',
                                'message', format('Parameter %s has no allowlisted or known platform type.', v_param_name),
                                'field', v_param_name
                            ));
                        END IF;
                    END IF;
                    v_pos := v_end;
                    v_prev_ch := ' ';
                    CONTINUE;
                END IF;
            END IF;
        END IF;

        -- Named parameter :param (excluding :: cast) or &param
        IF v_ch IN (':', '&') THEN
            v_next_ch := substr(in_sql, v_pos + 1, 1);
            IF v_ch = ':' AND (v_prev_ch = ':' OR v_next_ch = ':') THEN
                v_result := v_result || substr(in_sql, v_pos, 1);
                v_prev_ch := ':';
                v_pos := v_pos + 1;
                CONTINUE;
            END IF;
            IF v_next_ch ~ '^[A-Za-z_]$' OR ascii(v_next_ch) >= 128 THEN
                v_end := v_pos + 2;
                WHILE v_end <= v_len AND (substr(in_sql, v_end, 1) ~ '^[A-Za-z0-9_$]$'
                       OR ascii(substr(in_sql, v_end, 1)) >= 128) LOOP
                    v_end := v_end + 1;
                END LOOP;
                v_param_name := substr(in_sql, v_pos + 1, v_end - v_pos - 1);
                SELECT p INTO v_param_rec
                  FROM jsonb_array_elements(v_params) AS p
                 WHERE p->>'name' IN (v_param_name, v_ch || v_param_name)
                 LIMIT 1;
                v_type_oid := a_skd_resolve_param_type_oid(v_param_rec->>'sqlType', v_param_rec->>'typeId');
                IF v_type_oid IS NOT NULL THEN
                    v_type_name := format_type(v_type_oid, NULL::integer);
                    v_result := v_result || format('NULL::%s', v_type_name);
                ELSE
                    v_type_name := NULL;
                    v_result := v_result || 'NULL';
                    v_needs_clarification := true;
                END IF;
                IF NOT (v_param_name = ANY(v_seen)) THEN
                    v_seen := array_append(v_seen, v_param_name);
                    v_detected := v_detected || jsonb_build_array(jsonb_build_object(
                        'name', v_param_name,
                        'inferredType', v_type_name,
                        'needsTypeClarification', v_type_oid IS NULL
                    ));
                    IF v_type_oid IS NULL THEN
                        v_diagnostics := v_diagnostics || jsonb_build_array(jsonb_build_object(
                            'code', 'param_type_clarification',
                            'severity', 'warning',
                            'message', format('Parameter %s has no allowlisted or known platform type.', v_param_name),
                            'field', v_param_name
                        ));
                    END IF;
                END IF;
                v_pos := v_end;
                v_prev_ch := ' ';
                CONTINUE;
            END IF;
        END IF;

        v_result := v_result || v_ch;
        v_prev_ch := v_ch;
        v_pos := v_pos + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'shapedSql', v_result,
        'detectedParameters', v_detected,
        'diagnostics', v_diagnostics,
        'needsTypeClarification', v_needs_clarification
    );
END;
$skd_shape$;
REVOKE ALL ON FUNCTION a_skd_shape_describe_sql(text, jsonb) FROM PUBLIC, r1_runtime;


-- ============================================================================
-- 3. Shared view-column describer using PostgreSQL's own rewritten Query tree
-- ============================================================================
CREATE OR REPLACE FUNCTION a_skd_describe_view_columns(in_view_oid oid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $skd_desc_cols$
DECLARE
    v_origins jsonb;
    v_attr_count integer;
    v_fields jsonb := '[]'::jsonb;
    v_rec record;
    v_precision integer;
    v_scale integer;
    v_raw_scale integer;
    v_available jsonb;
    v_roles jsonb;
    v_is_ref boolean;
    v_lower_name text;
BEGIN
    SELECT a_dynamic_query_origins(rw.ev_action::text)
      INTO STRICT v_origins
      FROM pg_catalog.pg_rewrite rw
     WHERE rw.ev_class = in_view_oid
       AND rw.rulename = '_RETURN';

    SELECT count(*)::integer
      INTO v_attr_count
      FROM pg_catalog.pg_attribute a
     WHERE a.attrelid = in_view_oid
       AND a.attnum > 0
       AND NOT a.attisdropped;

    IF jsonb_array_length(v_origins) <> v_attr_count THEN
        RAISE EXCEPTION 'View % has inconsistent result provenance (% vs %)',
            in_view_oid, jsonb_array_length(v_origins), v_attr_count;
    END IF;

    FOR v_rec IN
        SELECT attr.attnum::integer AS ordinal,
               attr.attname::text AS field_name,
               attr.atttypid AS type_oid,
               attr.atttypmod AS typmod,
               format_type(attr.atttypid, attr.atttypmod) AS type_name,
               format_type(pg_catalog.pg_basetype(elem_t.oid), NULL) AS base_type_name,
               (ft.typcategory = 'A' AND ft.typelem <> 0::oid) AS is_array,
               CASE
                   WHEN ft.typcategory = 'A' AND ft.typelem <> 0::oid THEN ft.typelem
                   ELSE attr.atttypid
               END AS mapped_type_oid,
               elem_t.typcategory AS mapped_category,
               elem_t.typname::text AS mapped_typname,
               origin.name AS origin_name,
               origin.relation_oid AS origin_rel_oid,
               origin.attribute_number AS origin_attnum,
               CASE
                   WHEN origin.relation_oid <> 0::oid AND origin.attribute_number > 0
                       THEN src_field.owner_id
                   ELSE NULL
               END AS source_type_id,
               CASE
                   WHEN origin.relation_oid <> 0::oid AND origin.attribute_number > 0
                       THEN src_field.field_name
                   ELSE NULL
               END AS source_field_name,
               ftm.id AS field_type_id,
               ftm.t_typ::text AS field_t_typ,
               ftm.typ::text AS field_typ,
               COALESCE(cardinality(ftm.reference_type_ids), 0) AS ref_type_count
          FROM pg_catalog.pg_attribute attr
          JOIN pg_catalog.pg_type ft
            ON ft.oid = attr.atttypid
          JOIN pg_catalog.pg_type elem_t
            ON elem_t.oid = CASE
                WHEN ft.typcategory = 'A' AND ft.typelem <> 0::oid THEN ft.typelem
                ELSE attr.atttypid
            END
          JOIN jsonb_to_recordset(v_origins)
               AS origin(ordinal integer, name text, relation_oid oid, attribute_number smallint)
            ON origin.ordinal = attr.attnum
          LEFT JOIN a_type_map ftm
            ON ftm.type_oid = CASE
                WHEN ft.typcategory = 'A' AND ft.typelem <> 0::oid THEN ft.typelem
                ELSE attr.atttypid
            END
          LEFT JOIN a_type_map src_type
            ON origin.relation_oid <> 0::oid
           AND src_type.class_oid = origin.relation_oid
          LEFT JOIN pg_catalog.pg_attribute src_attr
            ON origin.relation_oid <> 0::oid
           AND origin.attribute_number > 0
           AND src_attr.attrelid = origin.relation_oid
           AND src_attr.attnum = origin.attribute_number
           AND NOT src_attr.attisdropped
          LEFT JOIN a_type_field_map src_field
            ON src_field.owner_id = src_type.id
           AND src_field.field_name = src_attr.attname
         WHERE attr.attrelid = in_view_oid
           AND attr.attnum > 0
           AND NOT attr.attisdropped
         ORDER BY attr.attnum
    LOOP
        IF v_rec.origin_name IS DISTINCT FROM v_rec.field_name THEN
            RAISE EXCEPTION 'View column % provenance alias mismatch (%)',
                v_rec.field_name, v_rec.origin_name;
        END IF;

        -- Exact precision / scale extraction from PostgreSQL atttypmod
        v_precision := NULL;
        v_scale := NULL;
        IF v_rec.typmod >= 4 THEN
            IF v_rec.mapped_type_oid = 'pg_catalog.numeric'::regtype::oid THEN
                v_precision := ((v_rec.typmod - 4) >> 16) & 65535;
                v_raw_scale := (v_rec.typmod - 4) & 65535;
                IF v_raw_scale > 32767 THEN
                    v_scale := v_raw_scale - 65536;
                ELSE
                    v_scale := v_raw_scale;
                END IF;
            ELSIF v_rec.mapped_type_oid IN (
                'pg_catalog.varchar'::regtype::oid,
                'pg_catalog.bpchar'::regtype::oid
            ) THEN
                v_precision := v_rec.typmod - 4;
                v_scale := NULL;
            END IF;
        END IF;

        -- Reference detection & availableAttributes from published a_type_field_map
        v_is_ref := v_rec.field_type_id IS NOT NULL AND (
            v_rec.field_t_typ IN ('r', 'f')
            OR v_rec.field_typ IN (
                'md_catalog', 'md_document', 'md_enum',
                'md_characteristic_type_plan', 'md_exchange_plan', 'md_chart_of_accounts'
            )
            OR v_rec.ref_type_count > 0
        );

        IF v_is_ref THEN
            SELECT COALESCE(
                jsonb_agg(
                    jsonb_build_object(
                        'name', fm.field_name,
                        'typeId', fm.field_type_id,
                        'fieldId', fm.field_id
                    ) ORDER BY fm.attnum, fm.field_name
                ),
                '[]'::jsonb
            )
              INTO v_available
              FROM a_type_field_map fm
             WHERE fm.owner_id = v_rec.field_type_id
               AND fm.field_typ::text <> 't';
        ELSE
            v_available := '[]'::jsonb;
        END IF;

        -- Conservative suggestedRoles
        v_roles := '[]'::jsonb;
        v_lower_name := lower(rtrim(v_rec.field_name, '$'));
        IF v_is_ref OR v_rec.mapped_category = 'S' THEN
            v_roles := jsonb_build_array('dimension');
        ELSIF v_rec.mapped_category = 'D' THEN
            v_roles := jsonb_build_array('period');
        ELSIF v_rec.mapped_category = 'N' AND (
            v_lower_name ~ '^(opening|closing|begin|end|initial|final)(_balance|_bal|_qty|_amount|_sum|_rest)?$'
            OR v_lower_name ~ '_(opening|closing)(_balance|_bal|_qty|_amount|_sum|_rest)?$'
        ) THEN
            v_roles := jsonb_build_array('balance');
        END IF;

        v_fields := v_fields || jsonb_build_array(jsonb_build_object(
            'ordinal', v_rec.ordinal,
            'name', v_rec.field_name,
            'typeOid', v_rec.type_oid::bigint,
            'typmod', v_rec.typmod,
            'typeName', v_rec.type_name,
            'baseTypeName', v_rec.base_type_name,
            'typeId', v_rec.field_type_id,
            'isArray', v_rec.is_array,
            'precision', v_precision,
            'scale', v_scale,
            'sourceTypeId', v_rec.source_type_id,
            'sourceField', v_rec.source_field_name,
            'availableAttributes', v_available,
            'suggestedRoles', v_roles
        ));
    END LOOP;

    RETURN v_fields;
END;
$skd_desc_cols$;
REVOKE ALL ON FUNCTION a_skd_describe_view_columns(oid) FROM PUBLIC, r1_runtime;


-- ============================================================================
-- 4. Strict validator for temporary register helper functions during Describe
-- ============================================================================
CREATE OR REPLACE FUNCTION a_skd_validate_temp_register_fn(in_sql text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $skd_tmp_fn$
DECLARE
    v_len integer;
    v_pos integer := 1;
    v_start integer;
    v_end integer;
    v_depth integer;
    v_ch text;
    v_quote text;
    v_escape boolean;
    v_closed boolean;
    v_look integer;
    v_cont_nl boolean;
    v_delim text;
    v_close_off integer;
    v_word text;
    v_word_upper text;
    v_prev_word text := NULL;
    v_paren_depth integer := 0;
    v_seen_semi boolean := false;
    v_in_atomic boolean := false;
    v_atomic_ended boolean := false;
    v_case_depth integer := 0;
    v_saw_language boolean := false;
    v_lang_name text := NULL;
    v_expect_lang boolean := false;
    v_expect_as_body boolean := false;
    v_as_body_count integer := 0;
    v_body_raw text := NULL;
    v_body_buf text := '';
    v_body_check jsonb;
    v_cont_depth integer;
    v_forbidden_body CONSTANT text[] := ARRAY[
        'INSERT','UPDATE','DELETE','MERGE','CREATE','ALTER','DROP','TRUNCATE',
        'GRANT','REVOKE','CALL','DO','COPY','SET','RESET','LOCK','VACUUM',
        'ANALYZE','REINDEX','CLUSTER','COMMENT','SECURITY','EXECUTE','PREPARE',
        'DEALLOCATE','DISCARD','LISTEN','NOTIFY','UNLISTEN','CHECKPOINT',
        'COMMIT','ROLLBACK','SAVEPOINT','RELEASE','INTO'
    ];
BEGIN
    IF in_sql IS NULL OR btrim(in_sql) = '' THEN
        RETURN jsonb_build_object('valid', false, 'message', 'Empty temporary register function SQL.');
    END IF;

    IF btrim(in_sql) !~* '^CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+pg_temp\.a_skd_tmp_[a-z0-9_]+\s*\(' THEN
        RETURN jsonb_build_object(
            'valid', false,
            'message', 'Temporary register function must match CREATE [OR REPLACE] FUNCTION pg_temp.a_skd_tmp_<name>(...).'
        );
    END IF;

    v_len := length(in_sql);
    WHILE v_pos <= v_len LOOP
        v_start := v_pos;
        v_ch := substr(in_sql, v_pos, 1);

        IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
            v_pos := v_pos + 1;
            CONTINUE;
        END IF;

        IF substr(in_sql, v_pos, 2) = '--' THEN
            v_pos := v_pos + 2;
            WHILE v_pos <= v_len AND substr(in_sql, v_pos, 1) NOT IN (chr(10), chr(13)) LOOP
                v_pos := v_pos + 1;
            END LOOP;
            CONTINUE;
        END IF;

        IF substr(in_sql, v_pos, 2) = '/*' THEN
            v_depth := 1;
            v_pos := v_pos + 2;
            WHILE v_pos <= v_len AND v_depth > 0 LOOP
                IF substr(in_sql, v_pos, 2) = '/*' THEN
                    v_depth := v_depth + 1;
                    v_pos := v_pos + 2;
                ELSIF substr(in_sql, v_pos, 2) = '*/' THEN
                    v_depth := v_depth - 1;
                    v_pos := v_pos + 2;
                ELSE
                    v_pos := v_pos + 1;
                END IF;
            END LOOP;
            IF v_depth <> 0 THEN
                RETURN jsonb_build_object('valid', false, 'message', 'Unterminated comment in temporary register function.');
            END IF;
            CONTINUE;
        END IF;

        IF v_seen_semi THEN
            RETURN jsonb_build_object('valid', false, 'message', 'Temporary register function SQL must contain only one CREATE FUNCTION statement.');
        END IF;

        IF v_ch = ';' THEN
            IF NOT v_in_atomic THEN
                v_seen_semi := true;
            END IF;
            v_prev_word := NULL;
            v_expect_as_body := false;
            v_pos := v_pos + 1;
            CONTINUE;
        END IF;

        -- Identifier / keyword (including E'...' escape string literals)
        IF v_ch ~ '^[A-Za-z_]$' OR ascii(v_ch) >= 128 THEN
            v_pos := v_pos + 1;
            WHILE v_pos <= v_len LOOP
                v_ch := substr(in_sql, v_pos, 1);
                EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_$]$' OR ascii(v_ch) >= 128);
                v_pos := v_pos + 1;
            END LOOP;
            v_word := substr(in_sql, v_start, v_pos - v_start);
            v_word_upper := upper(v_word);

            -- U&'...' Unicode escape string literal (forbid in AS body to eliminate parser differential!)
            IF v_word_upper = 'U' AND substr(in_sql, v_pos, 2) = '&''' THEN
                IF v_expect_as_body THEN
                    RETURN jsonb_build_object('valid', false, 'message', 'Unicode escape string bodies (AS U&''...'') are not allowed in temporary register functions.');
                END IF;
                v_pos := v_pos + 2;
                v_closed := false;
                WHILE v_pos <= v_len LOOP
                    v_ch := substr(in_sql, v_pos, 1);
                    IF v_ch = '''' THEN
                        v_pos := v_pos + 1;
                        IF substr(in_sql, v_pos, 1) = '''' THEN
                            v_pos := v_pos + 1;
                        ELSE
                            v_closed := true;
                            EXIT;
                        END IF;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                END LOOP;
                IF NOT v_closed THEN
                    RETURN jsonb_build_object('valid', false, 'message', 'Unterminated Unicode string literal in temporary register function.');
                END IF;
                v_prev_word := NULL;
                CONTINUE;
            END IF;

            -- E'...' escape string literal (full backslash escape + newline continuation lexing)
            IF v_word_upper = 'E' AND substr(in_sql, v_pos, 1) = '''' THEN
                v_quote := '''';
                v_closed := false;
                v_pos := v_pos + 1;
                WHILE v_pos <= v_len LOOP
                    v_ch := substr(in_sql, v_pos, 1);
                    IF v_ch = chr(92) THEN
                        v_pos := v_pos + 2;
                    ELSIF v_ch = v_quote THEN
                        v_pos := v_pos + 1;
                        IF substr(in_sql, v_pos, 1) = v_quote THEN
                            v_pos := v_pos + 1;
                        ELSE
                            v_look := v_pos;
                            v_cont_nl := false;
                            WHILE v_look <= v_len LOOP
                                v_ch := substr(in_sql, v_look, 1);
                                IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
                                    v_cont_nl := v_cont_nl OR v_ch IN (chr(10), chr(13));
                                    v_look := v_look + 1;
                                ELSIF substr(in_sql, v_look, 2) = '--' THEN
                                    v_look := v_look + 2;
                                    WHILE v_look <= v_len AND substr(in_sql, v_look, 1) NOT IN (chr(10), chr(13)) LOOP
                                        v_look := v_look + 1;
                                    END LOOP;
                                ELSE
                                    EXIT;
                                END IF;
                            END LOOP;
                            IF v_cont_nl AND substr(in_sql, v_look, 1) = '''' THEN
                                v_pos := v_look + 1;
                            ELSE
                                v_closed := true;
                                EXIT;
                            END IF;
                        END IF;
                    ELSE
                        v_pos := v_pos + 1;
                    END IF;
                END LOOP;
                IF NOT v_closed THEN
                    RETURN jsonb_build_object('valid', false, 'message', 'Unterminated escape string literal in temporary register function.');
                END IF;
                IF v_expect_as_body THEN
                    RETURN jsonb_build_object('valid', false, 'message', 'Escape string bodies (AS E''...'') are not allowed in temporary register functions.');
                END IF;
                v_prev_word := NULL;
                CONTINUE;
            END IF;

            IF v_expect_lang THEN
                v_saw_language := true;
                v_lang_name := v_word_upper;
                v_expect_lang := false;
                IF v_lang_name <> 'SQL' THEN
                    RETURN jsonb_build_object('valid', false, 'message', format('Temporary register function must use LANGUAGE sql (found %s).', v_lang_name));
                END IF;
                v_prev_word := v_word_upper;
                CONTINUE;
            END IF;

            IF NOT v_in_atomic THEN
                IF v_paren_depth = 0 THEN
                    IF v_word_upper = 'LANGUAGE' THEN
                        v_expect_lang := true;
                    ELSIF v_prev_word = 'SECURITY' AND v_word_upper = 'DEFINER' THEN
                        RETURN jsonb_build_object('valid', false, 'message', 'SECURITY DEFINER is not allowed in temporary register functions.');
                    ELSIF v_word_upper = 'DEFINER' THEN
                        RETURN jsonb_build_object('valid', false, 'message', 'SECURITY DEFINER is not allowed in temporary register functions.');
                    ELSIF v_word_upper = 'SET' AND v_prev_word IS DISTINCT FROM 'RETURNS' THEN
                        RETURN jsonb_build_object('valid', false, 'message', 'SET clauses are not allowed in temporary register functions.');
                    ELSIF v_word_upper IN ('TRANSFORM', 'SUPPORT', 'WINDOW', 'LEAKPROOF', 'EXTERNAL') THEN
                        RETURN jsonb_build_object('valid', false, 'message', format('Clause %s is not allowed in temporary register functions.', v_word_upper));
                    ELSIF v_word_upper = 'AS' THEN
                        v_expect_as_body := true;
                    ELSIF v_prev_word = 'BEGIN' AND v_word_upper = 'ATOMIC' THEN
                        IF v_atomic_ended OR v_as_body_count > 0 THEN
                            RETURN jsonb_build_object('valid', false, 'message', 'Unexpected BEGIN ATOMIC in temporary register function.');
                        END IF;
                        v_in_atomic := true;
                    ELSIF v_word_upper <> 'BEGIN' THEN
                        v_expect_as_body := false;
                    END IF;
                END IF;
            ELSE
                IF v_word_upper = 'CASE' THEN
                    v_case_depth := v_case_depth + 1;
                ELSIF v_word_upper = 'END' AND v_case_depth > 0 THEN
                    v_case_depth := v_case_depth - 1;
                ELSIF v_paren_depth = 0 AND v_word_upper = 'END' THEN
                    v_in_atomic := false;
                    v_atomic_ended := true;
                ELSIF v_prev_word IS DISTINCT FROM '.' AND v_prev_word IS DISTINCT FROM 'AS'
                      AND v_word_upper = ANY(v_forbidden_body) THEN
                    RETURN jsonb_build_object('valid', false, 'message', format('Forbidden keyword %s in temporary register function body.', v_word_upper));
                END IF;
            END IF;

            v_prev_word := v_word_upper;
            CONTINUE;
        END IF;

        IF v_ch IN ('''', '"') THEN
            v_quote := v_ch;
            v_escape := v_quote = '''' AND current_setting('standard_conforming_strings') = 'off';
            IF v_expect_as_body AND v_escape THEN
                RETURN jsonb_build_object('valid', false, 'message', 'Non-standard backslash escape string bodies are not allowed in temporary register functions.');
            END IF;
            v_closed := false;
            v_body_buf := '';
            v_pos := v_pos + 1;
            WHILE v_pos <= v_len LOOP
                v_ch := substr(in_sql, v_pos, 1);
                IF v_escape AND v_ch = chr(92) THEN
                    v_pos := v_pos + 2;
                ELSIF v_ch = v_quote THEN
                    v_pos := v_pos + 1;
                    IF substr(in_sql, v_pos, 1) = v_quote THEN
                        IF v_expect_as_body AND v_quote = '''' THEN
                            v_body_buf := v_body_buf || '''';
                        END IF;
                        v_pos := v_pos + 1;
                    ELSE
                        v_look := v_pos;
                        v_cont_nl := false;
                        IF v_quote = '''' THEN
                            WHILE v_look <= v_len LOOP
                                v_ch := substr(in_sql, v_look, 1);
                                IF v_ch IN (' ', chr(9), chr(10), chr(13), chr(12), chr(11)) THEN
                                    v_cont_nl := v_cont_nl OR v_ch IN (chr(10), chr(13));
                                    v_look := v_look + 1;
                                ELSIF substr(in_sql, v_look, 2) = '--' THEN
                                    v_look := v_look + 2;
                                    WHILE v_look <= v_len AND substr(in_sql, v_look, 1) NOT IN (chr(10), chr(13)) LOOP
                                        v_look := v_look + 1;
                                    END LOOP;
                                ELSIF substr(in_sql, v_look, 2) = '/*' THEN
                                    v_cont_depth := 1;
                                    v_look := v_look + 2;
                                    WHILE v_look <= v_len AND v_cont_depth > 0 LOOP
                                        IF substr(in_sql, v_look, 2) = '/*' THEN
                                            v_cont_depth := v_cont_depth + 1;
                                            v_look := v_look + 2;
                                        ELSIF substr(in_sql, v_look, 2) = '*/' THEN
                                            v_cont_depth := v_cont_depth - 1;
                                            v_look := v_look + 2;
                                        ELSE
                                            IF substr(in_sql, v_look, 1) IN (chr(10), chr(13)) THEN
                                                v_cont_nl := true;
                                            END IF;
                                            v_look := v_look + 1;
                                        END IF;
                                    END LOOP;
                                ELSE
                                    EXIT;
                                END IF;
                            END LOOP;
                        END IF;
                        IF v_cont_nl AND substr(in_sql, v_look, 1) = '''' THEN
                            -- SKV-01: Forbid multiline string literal continuation in AS '...' bodies to prevent parser-differential SQLi!
                            IF v_expect_as_body THEN
                                RETURN jsonb_build_object('valid', false, 'message', 'Multiline concatenated string literals are not allowed in temporary register function AS bodies.');
                            END IF;
                            v_pos := v_look + 1;
                        ELSE
                            v_closed := true;
                            EXIT;
                        END IF;
                    END IF;
                ELSE
                    IF v_expect_as_body AND v_quote = '''' THEN
                        v_body_buf := v_body_buf || v_ch;
                    END IF;
                    v_pos := v_pos + 1;
                END IF;
            END LOOP;
            IF NOT v_closed THEN
                RETURN jsonb_build_object('valid', false, 'message', 'Unterminated quoted literal in temporary register function.');
            END IF;
            IF v_expect_as_body AND v_quote = '''' THEN
                v_as_body_count := v_as_body_count + 1;
                IF v_as_body_count > 1 THEN
                    RETURN jsonb_build_object('valid', false, 'message', 'Multi-part AS definitions are not allowed in temporary register functions.');
                END IF;
                v_body_raw := v_body_buf;
                v_body_check := a_skd_validate_readonly_select(v_body_raw);
                IF NOT coalesce((v_body_check->>'valid')::boolean, false) THEN
                    RETURN jsonb_build_object('valid', false, 'message', coalesce(v_body_check->>'message', 'Temporary register function body must be a single read-only SELECT.'));
                END IF;
            END IF;
            v_prev_word := NULL;
            CONTINUE;
        END IF;

        IF v_ch = '$' THEN
            v_delim := NULL;
            v_end := v_pos + 1;
            v_ch := substr(in_sql, v_end, 1);
            IF v_ch ~ '^[A-Za-z_]$' OR ascii(v_ch) >= 128 THEN
                v_end := v_end + 1;
                WHILE v_end <= v_len LOOP
                    v_ch := substr(in_sql, v_end, 1);
                    EXIT WHEN NOT (v_ch ~ '^[A-Za-z0-9_]$' OR ascii(v_ch) >= 128);
                    v_end := v_end + 1;
                END LOOP;
            END IF;
            IF substr(in_sql, v_end, 1) = '$' THEN
                v_delim := substr(in_sql, v_pos, v_end - v_pos + 1);
            END IF;
            IF v_delim IS NOT NULL THEN
                v_close_off := strpos(substr(in_sql, v_end + 1), v_delim);
                IF v_close_off = 0 THEN
                    RETURN jsonb_build_object('valid', false, 'message', 'Unterminated dollar-quoted body in temporary register function.');
                END IF;
                v_body_raw := substr(in_sql, v_end + 1, v_close_off - 1);
                IF v_expect_as_body THEN
                    v_as_body_count := v_as_body_count + 1;
                    IF v_as_body_count > 1 THEN
                        RETURN jsonb_build_object('valid', false, 'message', 'Multi-part AS definitions are not allowed in temporary register functions.');
                    END IF;
                    v_body_check := a_skd_validate_readonly_select(v_body_raw);
                    IF NOT coalesce((v_body_check->>'valid')::boolean, false) THEN
                        RETURN jsonb_build_object('valid', false, 'message', coalesce(v_body_check->>'message', 'Temporary register function body must be a single read-only SELECT.'));
                    END IF;
                END IF;
                v_pos := v_end + v_close_off + length(v_delim);
                v_prev_word := NULL;
                CONTINUE;
            END IF;
        END IF;

        IF v_ch = '(' THEN
            v_paren_depth := v_paren_depth + 1;
            v_prev_word := NULL;
        ELSIF v_ch = ')' THEN
            v_paren_depth := v_paren_depth - 1;
            IF v_paren_depth < 0 THEN
                RETURN jsonb_build_object('valid', false, 'message', 'Unmatched closing parenthesis in temporary register function.');
            END IF;
            v_prev_word := NULL;
        ELSIF v_ch = '.' THEN
            v_prev_word := '.';
        ELSIF v_ch = ',' AND v_expect_as_body AND v_as_body_count > 0 THEN
            RETURN jsonb_build_object('valid', false, 'message', 'Multi-part AS definitions are not allowed in temporary register functions.');
        ELSE
            v_prev_word := NULL;
        END IF;

        v_pos := v_pos + 1;
    END LOOP;

    IF v_in_atomic THEN
        RETURN jsonb_build_object('valid', false, 'message', 'Unterminated BEGIN ATOMIC block in temporary register function.');
    END IF;
    IF NOT v_saw_language OR v_lang_name IS DISTINCT FROM 'SQL' THEN
        RETURN jsonb_build_object('valid', false, 'message', 'Temporary register function must declare LANGUAGE sql.');
    END IF;
    IF v_as_body_count = 0 AND NOT v_atomic_ended THEN
        RETURN jsonb_build_object('valid', false, 'message', 'Temporary register function must have an AS or BEGIN ATOMIC SQL body.');
    END IF;

    RETURN jsonb_build_object('valid', true, 'message', 'OK');
END;
$skd_tmp_fn$;
REVOKE ALL ON FUNCTION a_skd_validate_temp_register_fn(text) FROM PUBLIC, r1_runtime;


-- ============================================================================
-- 5. DBA Describe procedure using subtransaction SAVEPOINT rollback
-- ============================================================================
CREATE OR REPLACE PROCEDURE a_call_dba_skd_describe(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_json jsonb,
    INOUT out_json jsonb
)
LANGUAGE plpgsql
AS $skd_describe$
DECLARE
    v_started_at timestamptz := clock_timestamp();
    v_draft_id text := '';
    v_seq bigint := 0;
    v_query_hash text := '';
    v_expected_pg_version bigint := NULL;
    v_query_text text := '';
    v_params jsonb := '[]'::jsonb;
    v_temp_funcs jsonb := '[]'::jsonb;
    v_current_pg_version bigint := 0;
    v_validation jsonb;
    v_shaped jsonb;
    v_shaped_sql text;
    v_detected jsonb := '[]'::jsonb;
    v_diagnostics jsonb := '[]'::jsonb;
    v_fn_sql text;
    v_fn_check jsonb;
    v_view_name text;
    v_view_oid oid;
    v_fields jsonb := '[]'::jsonb;
    v_has_error boolean := false;
    v_err_state text;
    v_err_msg text;
    v_err_pos integer := NULL;
    v_match text[];
BEGIN
    IF COALESCE(result.failed, false) THEN
        RETURN;
    END IF;

    IF in_json IS NULL OR jsonb_typeof(in_json) <> 'object' THEN
        out_json := jsonb_build_object(
            'draftId', '', 'seq', 0, 'queryHash', '', 'pgVersion', 0,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'error', 'fields', '[]'::jsonb, 'detectedParameters', '[]'::jsonb,
            'diagnostics', jsonb_build_array(jsonb_build_object('code', 'invalid_request', 'severity', 'error', 'message', 'Describe request payload must be a JSON object.')),
            'error', jsonb_build_object('code', 'invalid_request', 'position', NULL, 'message', 'Describe request payload must be a JSON object.')
        );
        RETURN;
    END IF;

    IF (in_json ? 'draftId') AND jsonb_typeof(in_json->'draftId') NOT IN ('string', 'null') THEN
        out_json := jsonb_build_object(
            'draftId', '', 'seq', 0, 'queryHash', '', 'pgVersion', 0,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'error', 'fields', '[]'::jsonb, 'detectedParameters', '[]'::jsonb,
            'diagnostics', jsonb_build_array(jsonb_build_object('code', 'invalid_request', 'severity', 'error', 'message', 'Invalid draftId; expected string.')),
            'error', jsonb_build_object('code', 'invalid_request', 'position', NULL, 'message', 'Invalid draftId; expected string.')
        );
        RETURN;
    END IF;
    v_draft_id := COALESCE(in_json->>'draftId', '');
    v_query_hash := CASE WHEN jsonb_typeof(in_json->'queryHash') = 'string' THEN in_json->>'queryHash' ELSE '' END;

    IF (in_json ? 'seq') AND jsonb_typeof(in_json->'seq') <> 'null' THEN
        IF jsonb_typeof(in_json->'seq') NOT IN ('number', 'string') OR NOT pg_input_is_valid(in_json->>'seq', 'bigint') THEN
            out_json := jsonb_build_object(
                'draftId', v_draft_id, 'seq', 0, 'queryHash', v_query_hash, 'pgVersion', 0,
                'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
                'code', 'error', 'fields', '[]'::jsonb, 'detectedParameters', '[]'::jsonb,
                'diagnostics', jsonb_build_array(jsonb_build_object('code', 'invalid_request', 'severity', 'error', 'message', 'Invalid seq; expected integer.')),
                'error', jsonb_build_object('code', 'invalid_request', 'position', NULL, 'message', 'Invalid seq; expected integer.')
            );
            RETURN;
        END IF;
        v_seq := (in_json->>'seq')::bigint;
    END IF;

    IF (in_json ? 'expectedPgVersion') AND jsonb_typeof(in_json->'expectedPgVersion') <> 'null' AND NULLIF(in_json->>'expectedPgVersion', '') IS NOT NULL THEN
        IF jsonb_typeof(in_json->'expectedPgVersion') NOT IN ('number', 'string') OR NOT pg_input_is_valid(in_json->>'expectedPgVersion', 'bigint') THEN
            out_json := jsonb_build_object(
                'draftId', v_draft_id, 'seq', v_seq, 'queryHash', v_query_hash, 'pgVersion', 0,
                'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
                'code', 'error', 'fields', '[]'::jsonb, 'detectedParameters', '[]'::jsonb,
                'diagnostics', jsonb_build_array(jsonb_build_object('code', 'invalid_request', 'severity', 'error', 'message', 'Invalid expectedPgVersion; expected integer.')),
                'error', jsonb_build_object('code', 'invalid_request', 'position', NULL, 'message', 'Invalid expectedPgVersion; expected integer.')
            );
            RETURN;
        END IF;
        v_expected_pg_version := (in_json->>'expectedPgVersion')::bigint;
    END IF;

    v_query_text := CASE WHEN jsonb_typeof(in_json->'queryText') = 'string' THEN in_json->>'queryText' ELSE '' END;
    v_params := CASE WHEN jsonb_typeof(in_json->'parameters') = 'array' THEN in_json->'parameters' ELSE '[]'::jsonb END;
    v_temp_funcs := CASE WHEN jsonb_typeof(in_json->'tempRegisterFunctions') = 'array' THEN in_json->'tempRegisterFunctions' ELSE '[]'::jsonb END;

    -- 1. DBA privilege check
    IF ctx.real_user_ref IS NULL OR NOT EXISTS (
        SELECT 1 FROM a_auth_user u WHERE u.id = ctx.real_user_ref AND COALESCE(u.dba, false)
    ) THEN
        out_json := jsonb_build_object(
            'draftId', v_draft_id,
            'seq', v_seq,
            'queryHash', v_query_hash,
            'pgVersion', 0,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'forbidden',
            'fields', '[]'::jsonb,
            'detectedParameters', '[]'::jsonb,
            'diagnostics', jsonb_build_array(jsonb_build_object(
                'code', 'forbidden',
                'severity', 'error',
                'message', 'DBA privileges are required to describe SKD queries.'
            )),
            'error', jsonb_build_object(
                'code', '42501',
                'position', NULL,
                'message', 'DBA privileges are required to describe SKD queries.'
            )
        );
        result.failed := true;
        result.msg := array_append(COALESCE(result.msg, ARRAY[]::text[]), 'DBA privileges are required.');
        RETURN;
    END IF;

    -- 2. Configuration published check
    IF NOT a_configuration_is_published() THEN
        out_json := jsonb_build_object(
            'draftId', v_draft_id,
            'seq', v_seq,
            'queryHash', v_query_hash,
            'pgVersion', 0,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'error',
            'fields', '[]'::jsonb,
            'detectedParameters', '[]'::jsonb,
            'diagnostics', jsonb_build_array(jsonb_build_object(
                'code', 'configuration_not_published',
                'severity', 'error',
                'message', 'Configuration must be published before describing SKD queries.'
            )),
            'error', jsonb_build_object(
                'code', 'configuration_not_published',
                'position', NULL,
                'message', 'Configuration must be published before describing SKD queries.'
            )
        );
        RETURN;
    END IF;

    -- 3. Read current published version (never modified by Describe)
    SELECT rp.pg_version
      INTO STRICT v_current_pg_version
      FROM a_runtime_publication rp
     WHERE rp.singleton;

    IF v_expected_pg_version IS NOT NULL AND v_expected_pg_version <> v_current_pg_version THEN
        out_json := jsonb_build_object(
            'draftId', v_draft_id,
            'seq', v_seq,
            'queryHash', v_query_hash,
            'pgVersion', v_current_pg_version,
            'currentPgVersion', v_current_pg_version,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'version_conflict',
            'fields', '[]'::jsonb,
            'detectedParameters', '[]'::jsonb,
            'diagnostics', jsonb_build_array(jsonb_build_object(
                'code', 'version_conflict',
                'severity', 'warning',
                'message', format(
                    'Published pg_version conflict: expected %s, current is %s.',
                    v_expected_pg_version,
                    v_current_pg_version
                )
            )),
            'error', NULL
        );
        RETURN;
    END IF;

    -- 4. Validate single read-only SELECT / WITH ... SELECT
    v_validation := a_skd_validate_readonly_select(v_query_text);
    IF NOT COALESCE((v_validation->>'valid')::boolean, false) THEN
        out_json := jsonb_build_object(
            'draftId', v_draft_id,
            'seq', v_seq,
            'queryHash', v_query_hash,
            'pgVersion', v_current_pg_version,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'error',
            'fields', '[]'::jsonb,
            'detectedParameters', '[]'::jsonb,
            'diagnostics', jsonb_build_array(jsonb_build_object(
                'code', COALESCE(v_validation->>'code', 'invalid_query'),
                'severity', 'error',
                'message', COALESCE(v_validation->>'message', 'Invalid read-only SELECT query.')
            )),
            'error', jsonb_build_object(
                'code', COALESCE(v_validation->>'code', 'invalid_query'),
                'position', v_validation->'position',
                'message', COALESCE(v_validation->>'message', 'Invalid read-only SELECT query.')
            )
        );
        RETURN;
    END IF;

    -- 5. Safe parameter shaping
    v_shaped := a_skd_shape_describe_sql(v_validation->>'strippedSql', v_params);
    v_shaped_sql := v_shaped->>'shapedSql';
    v_detected := COALESCE(v_shaped->'detectedParameters', '[]'::jsonb);
    v_diagnostics := COALESCE(v_shaped->'diagnostics', '[]'::jsonb);

    -- 6. Validate any optional temp register helper functions BEFORE entering DDL
    IF jsonb_typeof(v_temp_funcs) = 'array' THEN
        FOR v_fn_sql IN SELECT jsonb_array_elements_text(v_temp_funcs) LOOP
            v_fn_check := a_skd_validate_temp_register_fn(v_fn_sql);
            IF NOT COALESCE((v_fn_check->>'valid')::boolean, false) THEN
                out_json := jsonb_build_object(
                    'draftId', v_draft_id,
                    'seq', v_seq,
                    'queryHash', v_query_hash,
                    'pgVersion', v_current_pg_version,
                    'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
                    'code', 'error',
                    'fields', '[]'::jsonb,
                    'detectedParameters', v_detected,
                    'diagnostics', v_diagnostics || jsonb_build_array(jsonb_build_object(
                        'code', 'invalid_temp_function',
                        'severity', 'error',
                        'message', COALESCE(v_fn_check->>'message', 'Invalid temporary register function.')
                    )),
                    'error', jsonb_build_object(
                        'code', 'invalid_temp_function',
                        'position', NULL,
                        'message', COALESCE(v_fn_check->>'message', 'Invalid temporary register function.')
                    )
                );
                RETURN;
            END IF;
        END LOOP;
    END IF;

    -- 7. Subtransaction SAVEPOINT rollback trick:
    --    Creates pg_temp view (+ optional pg_temp.a_skd_tmp_* functions), inspects metadata ONLY
    --    (zero row execution!), then unconditionally rolls back ALL temp DDL.
    v_view_name := 'a_skd_desc_' || substr(
        md5(v_draft_id || ':' || v_seq::text || ':' || txid_current()::text || ':' || clock_timestamp()::text),
        1,
        16
    );

    BEGIN
        IF jsonb_typeof(v_temp_funcs) = 'array' THEN
            FOR v_fn_sql IN SELECT jsonb_array_elements_text(v_temp_funcs) LOOP
                EXECUTE v_fn_sql;
            END LOOP;
        END IF;

        EXECUTE format('CREATE TEMP VIEW pg_temp.%I AS %s', v_view_name, v_shaped_sql);

        SELECT c.oid
          INTO STRICT v_view_oid
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.oid = pg_my_temp_schema()
           AND c.relname = v_view_name
           AND c.relkind = 'v';

        v_fields := a_skd_describe_view_columns(v_view_oid);

        -- Force unconditional subtransaction rollback
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = '__SKD_DESC_OK__';
    EXCEPTION
        WHEN raise_exception THEN
            IF SQLERRM = '__SKD_DESC_OK__' THEN
                NULL;
            ELSE
                GET STACKED DIAGNOSTICS
                    v_err_state = RETURNED_SQLSTATE,
                    v_err_msg = MESSAGE_TEXT;
                v_has_error := true;
            END IF;
        WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS
                v_err_state = RETURNED_SQLSTATE,
                v_err_msg = MESSAGE_TEXT;
            v_has_error := true;
    END;

    IF v_has_error THEN
        IF v_err_msg ILIKE '%Invalid PostgreSQL result ordinal or alias%' THEN
            v_err_msg := v_err_msg || ' Hint: every output column alias must be lowercase snake_case ending with "$" (for example: quantity$ * 2 AS review_qty$).';
        END IF;
        -- Best-effort 1-based token position inside authored queryText for common PG errors
        v_match := regexp_match(v_err_msg, '"([^"]+)"');
        IF v_match IS NULL THEN
            v_match := regexp_match(v_err_msg, 'at or near "([^"]+)"');
        END IF;
        IF v_match IS NOT NULL AND v_match[1] <> '' THEN
            v_err_pos := NULLIF(strpos(v_query_text, v_match[1]), 0);
        END IF;

        out_json := jsonb_build_object(
            'draftId', v_draft_id,
            'seq', v_seq,
            'queryHash', v_query_hash,
            'pgVersion', v_current_pg_version,
            'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
            'code', 'error',
            'fields', '[]'::jsonb,
            'detectedParameters', v_detected,
            'diagnostics', v_diagnostics || jsonb_build_array(jsonb_build_object(
                'code', v_err_state,
                'severity', 'error',
                'message', v_err_msg
            )),
            'error', jsonb_build_object(
                'code', v_err_state,
                'position', v_err_pos,
                'message', v_err_msg
            )
        );
        RETURN;
    END IF;

    out_json := jsonb_build_object(
        'draftId', v_draft_id,
        'seq', v_seq,
        'queryHash', v_query_hash,
        'pgVersion', v_current_pg_version,
        'durationMs', round((EXTRACT(EPOCH FROM (clock_timestamp() - v_started_at)) * 1000)::numeric, 3),
        'code', 'ok',
        'fields', v_fields,
        'detectedParameters', v_detected,
        'diagnostics', v_diagnostics,
        'error', NULL
    );
END;
$skd_describe$;
REVOKE ALL ON PROCEDURE a_call_dba_skd_describe(a_ctx, a_result, jsonb, jsonb) FROM PUBLIC, r1_runtime;
