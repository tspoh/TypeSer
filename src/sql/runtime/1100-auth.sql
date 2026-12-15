-- Install session and identity routines for authentication and request execution.
-- Both context accessors read only session GUCs (which PostgreSQL propagates to
-- parallel workers) and validate the immutable domain check, so they are PARALLEL SAFE.
-- Configuration RLS policies that do not depend on row columns should wrap calls in a
-- scalar subquery, e.g. (SELECT a_current_user_ref()), to lift evaluation into an InitPlan.
DROP FUNCTION IF EXISTS a_current_user_ref() CASCADE;
CREATE FUNCTION a_current_user_ref()
RETURNS a_auth_user_uuid
AS
$$
    SELECT nullif(current_setting('r1.current_user_ref', true), '')::a_auth_user_uuid;
$$ LANGUAGE sql STABLE PARALLEL SAFE;

DROP FUNCTION IF EXISTS a_real_user_ref() CASCADE;
CREATE FUNCTION a_real_user_ref()
RETURNS a_auth_user_uuid
AS
$$
    SELECT nullif(current_setting('r1.real_user_ref', true), '')::a_auth_user_uuid;
$$ LANGUAGE sql STABLE PARALLEL SAFE;

DROP PROCEDURE IF EXISTS a_set_user_context(a_ctx) CASCADE;
CREATE PROCEDURE a_set_user_context(IN ctx a_ctx)
AS
$$
BEGIN
    PERFORM set_config('r1.current_user_ref', coalesce(ctx.current_user_ref::text, ''), true);
    PERFORM set_config('r1.real_user_ref', coalesce(ctx.real_user_ref::text, ''), true);
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_custom_commit_transaction(a_ctx) CASCADE;
CREATE PROCEDURE a_custom_commit_transaction(IN ctx a_ctx)
AS
$$
BEGIN
    IF ctx.proc IS DISTINCT FROM 'custom_trigger' THEN
        RAISE EXCEPTION 'Explicit transaction boundaries are available only to CustomTrigger';
    END IF;
    COMMIT AND CHAIN;
    CALL a_set_user_context(ctx);
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_custom_rollback_transaction(a_ctx) CASCADE;
CREATE PROCEDURE a_custom_rollback_transaction(IN ctx a_ctx)
AS
$$
BEGIN
    IF ctx.proc IS DISTINCT FROM 'custom_trigger' THEN
        RAISE EXCEPTION 'Explicit transaction boundaries are available only to CustomTrigger';
    END IF;
    ROLLBACK AND CHAIN;
    CALL a_set_user_context(ctx);
END;
$$ LANGUAGE plpgsql;

-- Neutral configuration extension points; an optional library may restrict its own sessions.
CREATE OR REPLACE FUNCTION a_auth_session_binding_allowed(session uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION a_auth_session_request_allowed(ctx a_ctx, request jsonb) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION a_auth_bootstrap_target_allowed(bootstrap varchar, entry integer, origin varchar) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION a_auth_session_cookie_kind(session uuid) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT 'browser'::text $$;
CREATE OR REPLACE PROCEDURE a_begin_embedded_auth(input jsonb, OUT data jsonb)
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Embedded authentication is not configured'; END $$;
REVOKE ALL ON FUNCTION a_auth_session_binding_allowed(uuid),a_auth_session_request_allowed(a_ctx,jsonb),a_auth_bootstrap_target_allowed(varchar,integer,varchar),a_auth_session_cookie_kind(uuid) FROM PUBLIC,r1_runtime;
REVOKE ALL ON PROCEDURE a_begin_embedded_auth(jsonb,jsonb) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_auth_session_user(
    in_token_hash varchar,
    in_site_id smallint,
    in_request_mode varchar,
    in_oauth_resource text DEFAULT NULL
) RETURNS a_auth_user_uuid AS
$session_user$
DECLARE
    user_ref a_auth_user_uuid;
BEGIN
    IF in_token_hash IS NULL OR in_token_hash !~ '^[0-9a-f]{64}$'
       OR in_request_mode IS NULL OR in_request_mode NOT IN ('www', 'corp', 'dev', 'dba') THEN
        RETURN NULL;
    END IF;
    SELECT s.owner
      INTO user_ref
      FROM a_auth_session s
      JOIN a_auth_user u ON u.id = s.owner
     WHERE s.token_hash = decode(in_token_hash, 'hex')
       AND s.site_id = in_site_id
       AND s.expire >= statement_timestamp()
       AND s.version = u.version
       AND a_auth_session_binding_allowed(s.id)
       AND ((in_oauth_resource IS NULL AND NOT EXISTS (
                SELECT FROM a_auth_oauth_request q WHERE q.session_id = s.id))
            OR (in_request_mode = 'www' AND in_oauth_resource IS NOT NULL AND EXISTS (
                SELECT FROM a_auth_oauth_request q JOIN a_auth_oauth_client c USING (client_id)
                WHERE q.session_id = s.id AND q.resource = in_oauth_resource
                    AND q.site_id = in_site_id AND q.request_mode::text = in_request_mode
                    AND q.scope = 'mcp:call' AND c.resource = q.resource
                    AND c.site_id = q.site_id AND c.request_mode = q.request_mode
                    AND c.redirect_uri = q.redirect_uri AND c.scope = q.scope)))
       AND (in_request_mode <> 'dba' OR coalesce(u.dba, false))
       AND (in_request_mode <> 'corp' OR coalesce(u.corp, false))
       AND (in_request_mode <> 'dev' OR coalesce(u.dev, false));
    RETURN user_ref;
END;
$session_user$ LANGUAGE plpgsql STABLE;

-- Possession of an opaque API token permits revoking only that client-bound
-- session. No owner/version-wide operation and no browser credential path.
CREATE OR REPLACE FUNCTION a_revoke_auth_api_session(
    in_token_hash varchar, in_client_id text, in_site_id smallint,
    in_request_mode text, in_resource text
) RETURNS boolean LANGUAGE plpgsql AS $api_session_revoke$
DECLARE removed integer;
BEGIN
    IF in_site_id IS NULL OR in_site_id NOT BETWEEN 1 AND 7
        OR in_request_mode IS DISTINCT FROM 'www' OR in_resource IS NULL OR in_resource=''
        THEN RAISE EXCEPTION 'Invalid API revocation authority'; END IF;
    IF in_token_hash IS NULL OR in_token_hash !~ '^[0-9a-f]{64}$'
        OR in_client_id IS NULL OR length(in_client_id) NOT BETWEEN 1 AND 256 THEN RETURN false; END IF;
    DELETE FROM a_auth_session WHERE id = (
        SELECT s.id FROM a_auth_session s JOIN a_auth_oauth_request q ON q.session_id=s.id
        JOIN a_auth_oauth_client c USING(client_id)
        WHERE s.token_hash=decode(in_token_hash,'hex') AND s.bootstrap_hash IS NULL
            AND s.site_id=in_site_id AND q.client_id=in_client_id
            AND q.site_id=in_site_id AND q.request_mode::text=in_request_mode AND q.resource=in_resource
            AND c.site_id=q.site_id AND c.request_mode=q.request_mode AND c.resource=q.resource
            AND c.redirect_uri=q.redirect_uri AND c.scope=q.scope AND q.scope='mcp:call'
    );
    GET DIAGNOSTICS removed = ROW_COUNT;
    RETURN removed=1;
END; $api_session_revoke$;
REVOKE ALL ON FUNCTION a_revoke_auth_api_session(varchar,text,smallint,text,text) FROM PUBLIC,r1_runtime;
-- The browser transport retains its trusted-entry interface. Session storage
-- admission is shared with service callers; Origin policy belongs to the entry.
DROP FUNCTION IF EXISTS a_browser_session_user(varchar, integer, varchar, smallint, varchar) CASCADE;
CREATE FUNCTION a_browser_session_user(
    in_cookie_hash varchar,
    in_entry_point_id integer,
    in_browser_origin varchar,
    in_site_id smallint,
    in_request_mode varchar
) RETURNS a_auth_user_uuid LANGUAGE sql STABLE AS $$
    SELECT a_auth_session_user(in_cookie_hash, in_site_id, in_request_mode);
$$;

DROP PROCEDURE IF EXISTS a_check_browser_user CASCADE;
-- A successful configuration publication is the bootstrap boundary in dev and prod.
-- app is infrastructure; these functions are installed only in configuration schemas.
CREATE OR REPLACE FUNCTION a_configuration_is_published() RETURNS boolean
LANGUAGE sql STABLE
RETURN EXISTS (SELECT 1 FROM a_runtime_publication WHERE singleton AND pg_version > 0);

CREATE PROCEDURE a_check_browser_user(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_user_ref a_auth_user_uuid,
    OUT out_ctx a_ctx
) AS
$$
DECLARE
    row_user a_auth_user%ROWTYPE;
BEGIN
    out_ctx := ctx;
    out_ctx.is_debug := false;
    out_ctx.email := '';
    out_ctx.current_user_ref := NULL;
    out_ctx.real_user_ref := NULL;
    IF result.failed THEN RETURN; END IF;

    SELECT * INTO row_user FROM a_auth_user WHERE id = in_user_ref;
    IF NOT a_configuration_is_published()
       AND NOT coalesce(row_user.email = '1@localhost' AND row_user.dba, false) THEN
        call a_log_error(result.msg, result.failed,
            'DBA1 must initialize the system with Save to PG before other users can sign in.');
    ELSIF row_user IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Browser session not found.');
    ELSIF ctx.request_mode = 'dba' AND NOT coalesce(row_user.dba, false)
       OR ctx.request_mode = 'corp' AND NOT coalesce(row_user.corp, false)
       OR ctx.request_mode = 'dev' AND NOT coalesce(row_user.dev, false) THEN
        call a_log_error(result.msg, result.failed,
            'Account ' || row_user.email || ' does not have permission to run the app in ' || ctx.request_mode || ' mode.');
    END IF;
    IF result.failed THEN RETURN; END IF;

    out_ctx.is_debug := coalesce(row_user.debug, false);
    out_ctx.email := coalesce(row_user.email, '');
    out_ctx.current_user_ref := row_user.id;
    out_ctx.real_user_ref := row_user.id;
    call a_log_debug(result.msg, out_ctx.is_debug, out_ctx.email || '; user in debug-mode');
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_apply_user_substitution CASCADE;
CREATE PROCEDURE a_apply_user_substitution(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_by_user varchar,
    OUT out_ctx a_ctx
) AS
$$
DECLARE
    target_user_ref a_auth_user_uuid;
    target_ctx a_ctx;
BEGIN
    out_ctx := ctx;
    IF result.failed OR coalesce(in_by_user, '') = '' THEN RETURN; END IF;

    IF ctx.request_mode NOT IN ('www', 'corp', 'dev') THEN
        call a_log_error(result.msg, result.failed,
            'User substitution is unavailable in ' || coalesce(ctx.request_mode::text, '<NULL>') || ' mode.');
        RETURN;
    END IF;

    SELECT id INTO target_user_ref FROM a_auth_user WHERE email = in_by_user;
    IF target_user_ref IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Requested account was not found.');
        RETURN;
    END IF;

    call a_check_browser_user(ctx, result, target_user_ref, target_ctx);
    IF result.failed THEN RETURN; END IF;
    target_ctx.real_user_ref := ctx.real_user_ref;
    -- The target identity is only a candidate until the configuration permits it.
    target_ctx.is_debug := ctx.is_debug;
    out_ctx := target_ctx;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_require_user_substitution_authorized CASCADE;
CREATE PROCEDURE a_require_user_substitution_authorized(
    INOUT ctx a_ctx,
    INOUT result a_result,
    IN in_by_user varchar
)
AS
$$
BEGIN
    IF result.failed THEN RETURN; END IF;
    IF coalesce(in_by_user, '') <> ''
       AND NOT coalesce(result.user_substitution_allowed, false) THEN
        call a_log_error(result.msg, result.failed,
            'User substitution was not authorized by the application configuration.');
    END IF;
    IF NOT result.failed AND coalesce(in_by_user, '') <> '' THEN
        SELECT coalesce(debug, false) INTO STRICT ctx.is_debug
        FROM a_auth_user WHERE id = ctx.current_user_ref;
    END IF;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE IF EXISTS a_check_browser_auth CASCADE;
CREATE PROCEDURE a_check_browser_auth(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_cookie_hash varchar,
    IN in_entry_point_id integer,
    IN in_browser_origin varchar,
    IN in_site_id smallint,
    OUT out_ctx a_ctx
) AS
$$
DECLARE
    user_ref a_auth_user_uuid;
BEGIN
    IF coalesce(in_cookie_hash, '') <> '' THEN
        user_ref := a_browser_session_user(in_cookie_hash, in_entry_point_id, in_browser_origin,
            in_site_id, ctx.request_mode::text);
    END IF;
    IF user_ref IS NULL THEN
        IF ctx.request_mode = 'www' THEN
            -- Public www requests with no valid session cookie run as visitor (<undefined>)
            -- through ordinary configuration admission and RLS without a session.
            call a_check_browser_user(ctx, result,
                '00000000-0000-0000-0001-000000000001'::a_auth_user_uuid, out_ctx);
            out_ctx.session_id := NULL;
            RETURN;
        END IF;
        call a_log_error(result.msg, result.failed,
            CASE WHEN NOT a_configuration_is_published() THEN
                'DBA1 must initialize the system with Save to PG before other users can sign in.'
            ELSE 'Browser session not found.' END);
    END IF;
    call a_check_browser_user(ctx, result, user_ref, out_ctx);
    IF NOT result.failed THEN
        SELECT s.id INTO out_ctx.session_id FROM a_auth_session s
        WHERE s.token_hash = decode(in_cookie_hash, 'hex') AND s.site_id = in_site_id;
    END IF;
END;
$$ LANGUAGE plpgsql;

-- Consume a pending session's one-use key in the caller's transaction.
-- OAuth callers must validate their server-held grant/PKCE binding before this
-- transition; this primitive does not authorize an OAuth grant or choose a transport.
CREATE OR REPLACE PROCEDURE a_exchange_auth_bootstrap(
    IN in_bootstrap varchar,
    IN in_site_id smallint,
    IN in_new_token_hash varchar,
    OUT session_owner a_auth_user_uuid,
    OUT session_id a_session_uuid,
    IN in_oauth_request_id uuid DEFAULT NULL
) AS
$bootstrap_exchange$
DECLARE
    auth_parts text[];
    bootstrap_session_id a_session_uuid;
    bootstrap_secret uuid;
BEGIN
    session_owner := NULL;
    session_id := NULL;
    IF in_new_token_hash IS NULL OR in_new_token_hash !~ '^[0-9a-f]{64}$' THEN
        RETURN;
    END IF;

    auth_parts := string_to_array(in_bootstrap, ':');
    IF cardinality(auth_parts) IS DISTINCT FROM 2 THEN
        RETURN;
    END IF;
    BEGIN
        bootstrap_session_id := auth_parts[1]::a_session_uuid;
        bootstrap_secret := auth_parts[2]::uuid;
    EXCEPTION WHEN invalid_text_representation OR check_violation THEN
        RETURN;
    END;

    UPDATE a_auth_session s
       SET token_hash = decode(in_new_token_hash, 'hex'), bootstrap_hash = NULL, bootstrap_expire = NULL
      FROM a_auth_user u
     WHERE s.id = bootstrap_session_id
       AND s.owner = u.id AND s.version = u.version
       AND s.bootstrap_hash = sha256(convert_to(bootstrap_secret::text, 'UTF8'))
       AND s.expire >= clock_timestamp()
       AND s.bootstrap_expire >= clock_timestamp()
       AND s.site_id = in_site_id
       AND a_auth_session_binding_allowed(s.id)
       AND ((in_oauth_request_id IS NULL AND NOT EXISTS (
                SELECT FROM a_auth_oauth_request q WHERE q.session_id = s.id))
            OR (in_oauth_request_id IS NOT NULL AND EXISTS (
                SELECT FROM a_auth_oauth_request q WHERE q.id = in_oauth_request_id
                    AND q.session_id = s.id AND q.site_id = in_site_id
                    AND q.expires_at >= clock_timestamp())))
     RETURNING s.owner INTO session_owner;
    IF session_owner IS NOT NULL THEN session_id := bootstrap_session_id; END IF;
END;
$bootstrap_exchange$ LANGUAGE plpgsql;
REVOKE ALL ON PROCEDURE a_exchange_auth_bootstrap(varchar, smallint, varchar, uuid) FROM PUBLIC, r1_runtime;

-- RFC 7636 S256; inputs are wire proofs, never credentials for an active session.
CREATE OR REPLACE FUNCTION a_auth_oauth_pkce_valid(in_challenge text, in_verifier text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $oauth_pkce$
    SELECT in_challenge IS NOT NULL AND in_verifier IS NOT NULL
        AND in_challenge ~ '^[A-Za-z0-9_-]{43}$'
        AND in_verifier ~ '^[A-Za-z0-9._~-]{43,128}$'
        AND in_challenge = translate(rtrim(encode(sha256(convert_to(in_verifier,'UTF8')),'base64'),'='),'+/','-_');
$oauth_pkce$;
REVOKE ALL ON FUNCTION a_auth_oauth_pkce_valid(text,text) FROM PUBLIC,r1_runtime;

-- The HTTP route supplies resource/site authority separately from client payload.
-- Only a configuration-owned predefined client can start a private login request.
CREATE OR REPLACE PROCEDURE a_begin_auth_oauth_request(
    IN in_client_id text, IN in_redirect_uri text, IN in_resource text,
    IN in_site_id smallint, IN in_request_mode text, IN in_scope text, IN in_state text,
    IN in_code_challenge text, IN in_login_hash text, OUT request_id uuid
) LANGUAGE plpgsql AS $oauth_begin$
BEGIN
    request_id := NULL;
    IF in_state IS NULL OR length(in_state) NOT BETWEEN 1 AND 2048
       OR in_code_challenge IS NULL OR in_code_challenge !~ '^[A-Za-z0-9_-]{43}$'
       OR in_login_hash IS NULL OR in_login_hash !~ '^[0-9a-f]{64}$' THEN RETURN; END IF;
    INSERT INTO a_auth_oauth_request(id,client_id,redirect_uri,resource,site_id,request_mode,scope,
        state,code_challenge,login_hash,expires_at)
    SELECT gen_random_uuid(),c.client_id,c.redirect_uri,c.resource,c.site_id,c.request_mode,c.scope,
        in_state,in_code_challenge,decode(in_login_hash,'hex'),clock_timestamp()+interval '10 minutes'
    FROM a_auth_oauth_client c WHERE c.client_id=in_client_id AND c.redirect_uri=in_redirect_uri
        AND c.resource=in_resource AND c.site_id=in_site_id
        AND c.request_mode::text=in_request_mode AND c.scope=in_scope
    RETURNING id INTO request_id;
END;
$oauth_begin$;
REVOKE ALL ON PROCEDURE a_begin_auth_oauth_request(text,text,text,smallint,text,text,text,text,text)
    FROM PUBLIC,r1_runtime;

-- Private local exchange, without application init, hooks or durable terminal output.
-- The HTTP route supplies trusted site/mode/resource; wire proofs cannot change it.
CREATE OR REPLACE PROCEDURE a_exchange_auth_oauth_code(
    IN in_code text, IN in_client_id text, IN in_redirect_uri text,
    IN in_resource text, IN in_site_id smallint, IN in_request_mode text,
    IN in_scope text, IN in_verifier text,
    OUT access_token text, OUT expires_in integer
) LANGUAGE plpgsql AS $oauth_exchange$
DECLARE
    code_session_id a_session_uuid;
    oauth_request a_auth_oauth_request%ROWTYPE;
    user_ref a_auth_user_uuid;
    active_session_id a_session_uuid;
    new_secret text;
BEGIN
    access_token := NULL; expires_in := NULL;
    IF in_code IS NULL OR in_code !~ '^[0-9a-f-]{36}:[0-9a-f-]{36}$' THEN RETURN; END IF;
    BEGIN
        code_session_id := split_part(in_code,':',1)::a_session_uuid;
    EXCEPTION WHEN invalid_text_representation OR check_violation THEN RETURN;
    END;
    SELECT q.* INTO oauth_request FROM a_auth_oauth_request q
        JOIN a_auth_oauth_client c USING (client_id)
    WHERE q.session_id = code_session_id AND q.client_id = in_client_id
        AND q.redirect_uri = in_redirect_uri AND q.resource = in_resource
        AND q.site_id = in_site_id AND q.request_mode::text = in_request_mode
        AND q.scope = in_scope AND q.expires_at >= clock_timestamp()
        AND c.redirect_uri = q.redirect_uri AND c.resource = q.resource
        AND c.site_id = q.site_id AND c.request_mode = q.request_mode AND c.scope = q.scope
        AND a_auth_oauth_pkce_valid(q.code_challenge,in_verifier)
    FOR UPDATE OF q;
    IF NOT FOUND THEN RETURN; END IF;
    -- Recheck account admission before the shared state transition.
    SELECT s.owner INTO user_ref FROM a_auth_session s JOIN a_auth_user u ON u.id = s.owner
    WHERE s.id = code_session_id AND s.version = u.version
        AND in_request_mode = 'www'
        AND (a_configuration_is_published() OR (u.email = '1@localhost' AND u.dba));
    IF user_ref IS NULL THEN RETURN; END IF;
    new_secret := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
    CALL a_exchange_auth_bootstrap(in_code::varchar,in_site_id,
        encode(sha256(convert_to(new_secret,'UTF8')),'hex')::varchar,
        user_ref,active_session_id,oauth_request.id);
    IF active_session_id IS NULL THEN RETURN; END IF;
    SELECT floor(extract(epoch FROM (s.expire-clock_timestamp())))::integer INTO expires_in
    FROM a_auth_session s WHERE s.id = active_session_id;
    access_token := new_secret;
END;
$oauth_exchange$;
REVOKE ALL ON PROCEDURE a_exchange_auth_oauth_code(text,text,text,text,smallint,text,text,text)
    FROM PUBLIC,r1_runtime;

DROP PROCEDURE IF EXISTS a_check_browser_init CASCADE;
CREATE PROCEDURE a_check_browser_init(
    IN ctx a_ctx,
    INOUT result a_result,
    IN in_bootstrap varchar,
    IN in_cookie_hash varchar,
    IN in_entry_point_id integer,
    IN in_browser_origin varchar,
    IN in_site_id smallint,
    IN in_new_cookie_hash varchar,
    OUT out_ctx a_ctx,
    OUT is_initial boolean
) AS
$$
DECLARE
    session_owner a_auth_user_uuid;
    session_id a_session_uuid;
BEGIN
    is_initial := false;
    IF coalesce(in_bootstrap, '') = '' THEN
        call a_check_browser_auth(ctx, result, in_cookie_hash, in_entry_point_id, in_browser_origin, in_site_id, out_ctx);
        RETURN;
    END IF;
    IF in_new_cookie_hash IS NULL OR in_new_cookie_hash !~ '^[0-9a-f]{64}$' THEN
        call a_log_error(result.msg, result.failed, 'Invalid browser session secret.');
        call a_check_browser_user(ctx, result, NULL, out_ctx);
        RETURN;
    END IF;

    -- Application-init failure still rolls back the exchange in this transaction.
    IF NOT a_auth_bootstrap_target_allowed(in_bootstrap,in_entry_point_id,in_browser_origin) THEN
        call a_log_error(result.msg,result.failed,'Login link does not belong to this application entry.');
        RETURN;
    END IF;
    call a_exchange_auth_bootstrap(in_bootstrap, in_site_id, in_new_cookie_hash, session_owner, session_id);
    IF session_owner IS NULL THEN
        call a_log_error(result.msg, result.failed, 'Login link is invalid or expired.');
    END IF;
    call a_check_browser_user(ctx, result, session_owner, out_ctx);
    is_initial := NOT result.failed;
    IF is_initial THEN
        out_ctx.session_id := session_id;
    END IF;
END;
$$ LANGUAGE plpgsql;

-- Read-only identity selection, followed by configuration admission under the
-- schema identity lock. The unique email key is independent of the last vendor.
CREATE OR REPLACE FUNCTION a_find_auth_user_for_identity(
    in_vendor a_auth_vendor_enum,
    in_issuer text,
    in_subject text,
    in_email varchar,
    in_email_verified boolean,
    in_email_authoritative boolean
) RETURNS a_auth_user_uuid AS
$find_identity$
DECLARE
    bound_user a_auth_user_uuid;
    existing_auth_user a_auth_user_uuid;
    existing_vendor a_auth_vendor_enum;
    existing_subject varchar(255);
BEGIN
    IF in_vendor NOT IN ('google', 'apple', 'microsoft', 'debug')
       OR in_vendor IS NULL
       OR in_issuer IS NULL OR length(in_issuer) NOT BETWEEN 1 AND 255
       OR in_subject IS NULL OR length(in_subject) NOT BETWEEN 1 AND 255
       OR in_email IS NULL OR in_email = ''
       OR in_email_verified IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'e:Verified external identity is required';
    END IF;
    IF in_vendor = 'google' AND in_issuer <> 'https://accounts.google.com' THEN
        RAISE EXCEPTION 'e:Unsupported identity issuer';
    END IF;
    IF in_vendor = 'apple' AND in_issuer <> 'https://appleid.apple.com' THEN
        RAISE EXCEPTION 'e:Unsupported identity issuer';
    END IF;
    IF in_vendor = 'microsoft' AND (in_issuer !~ '^https://login[.]microsoftonline[.]com/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/v2[.]0$'
       OR split_part(in_subject, ':', 1) <> split_part(in_issuer, '/', 4)
       OR split_part(in_subject, ':', 2) = '') THEN
        RAISE EXCEPTION 'e:Unsupported identity issuer';
    END IF;
    IF in_vendor = 'debug' AND
       (in_issuer <> 'urn:r1:debug:localhost' OR in_email <> in_subject || '@localhost') THEN
        RAISE EXCEPTION 'e:Invalid development identity';
    END IF;

    SELECT id INTO bound_user FROM a_auth_user
     WHERE auth_vendor = in_vendor AND auth_subject = in_subject;
    IF bound_user IS NOT NULL THEN RETURN bound_user; END IF;
    SELECT id, auth_vendor, auth_subject
      INTO existing_auth_user, existing_vendor, existing_subject
      FROM a_auth_user WHERE email = in_email;
    IF existing_auth_user IS NULL THEN RETURN NULL; END IF;
    -- Same-vendor subject replacement could claim a recycled email. A provider
    -- change is allowed only with authoritative proof of current email ownership.
    IF (existing_vendor = in_vendor AND existing_subject IS NOT NULL)
       OR (in_vendor = 'debug' AND existing_vendor IS DISTINCT FROM 'debug')
       OR (in_vendor <> 'debug' AND in_email_authoritative IS DISTINCT FROM true) THEN
        RAISE EXCEPTION 'e:Existing identity requires verified account linking';
    END IF;
    RETURN existing_auth_user;
END;
$find_identity$ LANGUAGE plpgsql STABLE;
REVOKE ALL ON FUNCTION a_find_auth_user_for_identity(a_auth_vendor_enum, text, text, varchar, boolean, boolean) FROM PUBLIC;

DROP FUNCTION IF EXISTS a_resolve_opt_in_auth(a_auth_vendor_enum, text, text, varchar, boolean, boolean, text, text, text, timestamptz) CASCADE;
CREATE FUNCTION a_resolve_opt_in_auth(
    in_vendor a_auth_vendor_enum, in_issuer text, in_subject text, in_email varchar,
    in_email_verified boolean, in_email_authoritative boolean,
    in_name text, in_picture text, in_refresh_token text, in_now timestamptz
) RETURNS a_auth_user_uuid AS
$$
DECLARE
    existing_auth_user a_auth_user_uuid;
    proposed_user a_auth_user_uuid;
    selected_user a_auth_user_uuid;
BEGIN
    -- Serialize first-login and provider changes with configuration commands.
    PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':auth_identity', 0));
    existing_auth_user := a_find_auth_user_for_identity(
        in_vendor, in_issuer, in_subject, in_email, in_email_verified, in_email_authoritative);
    PERFORM 1 FROM a_auth_user WHERE id = existing_auth_user FOR UPDATE;

    proposed_user := a_uuid_v7('0001');
    -- The fixed function is installed only by an opt-in configuration. Missing
    -- or invalid handlers fail here; email alone never bypasses admission.
    EXECUTE 'SELECT a_auth_identity_resolve($1,$2,$3,$4,$5,$6,$7,$8,$9)'
       INTO selected_user
       USING in_vendor, in_issuer, in_subject, in_email,
             in_email_verified, in_email_authoritative,
             proposed_user, existing_auth_user, in_now;
    IF selected_user IS NULL
       OR right(selected_user::text, 4) <> '0001'
       OR selected_user = '00000000-0000-0000-0001-000000000001'::uuid
       OR (existing_auth_user IS NOT NULL AND selected_user <> existing_auth_user) THEN
        RAISE EXCEPTION 'e:Identity resolver returned an invalid user';
    END IF;

    IF existing_auth_user IS NULL THEN
        INSERT INTO a_auth_user(id, email, auth_vendor, auth_subject, refresh_token,
                                name_from_vendor, picture_from_vendor, refreshed, version)
        VALUES (selected_user, in_email, in_vendor, in_subject, in_refresh_token,
                in_name, in_picture, in_now, 0);
    END IF;
    UPDATE a_auth_user
       SET auth_vendor = in_vendor,
           auth_subject = in_subject,
           refresh_token = in_refresh_token,
           name_from_vendor = in_name,
           picture_from_vendor = in_picture,
           refreshed = in_now
     WHERE id = selected_user;
    IF NOT FOUND THEN RAISE EXCEPTION 'e:Resolved auth identity disappeared'; END IF;
    RETURN selected_user;
END;
$$ LANGUAGE plpgsql;

DROP PROCEDURE if exists a_new_auth_call cascade;
CREATE PROCEDURE a_new_auth_call(IN in_json jsonb, in out out_data jsonb, in out failed bool, in out msg text[], in is_debug bool, IN is_mcp bool DEFAULT false) AS
$$
DECLARE
    in_vendor         a_auth_vendor_enum;
    in_email          varchar(254);
    in_name           text;
    in_refresh_token  text;
    in_email_verified bool;
    in_picture        text;
    in_entry_point_id integer;
    in_browser_origin varchar(2048);
    in_site_id        smallint;
    in_request_mode   varchar(8);
    in_now            timestamptz := now();
    in_expire         timestamptz;
    row_user          a_auth_user%ROWTYPE;
    row_session       a_auth_session%ROWTYPE;
    bootstrap_secret  uuid := gen_random_uuid();
    has_identity_resolver boolean;
    selected_user     a_auth_user_uuid;
    oauth_request     a_auth_oauth_request%ROWTYPE;
BEGIN
    in_expire := in_now + interval '30 days';
    in_vendor := COALESCE(in_json ->> 'vendor', '<NULL>')::a_auth_vendor_enum;
    call a_log_debug(msg, is_debug, 'step 1');
    in_name := COALESCE(in_json ->> 'name', '<UNKNOWN>');
    in_email_verified := COALESCE((in_json ->> 'email_verified')::bool, false);
    in_email := (in_json ->> 'email')::varchar(254);
    in_picture := in_json ->> 'picture';
    in_refresh_token := in_json ->> 'refresh_token';
    in_entry_point_id := (in_json ->> 'entry_point_id')::integer;
    in_browser_origin := (in_json ->> 'browser_origin')::varchar(2048);
    in_site_id := (in_json ->> 'site_id')::smallint;
    in_request_mode := (in_json ->> 'request_mode')::varchar(8);
    call a_log_debug(msg, is_debug, 'step 2' || failed);
    if in_email is null then
        call a_log_error(msg, failed, 'No email provided by ' || in_vendor || '!');
        in_email := '<NULL>';
    end if;
    call a_log_debug(msg, is_debug, 'step 3' || failed);
    if in_refresh_token is null then
        call a_log_error(msg, failed, 'No refresh_token provided by ' || in_vendor || '!');
    end if;
    call a_log_debug(msg, is_debug, 'step 4' || failed);
    if not in_email_verified then
        call a_log_error(msg, failed, 'Email ' || in_email || ' is not verified. Please verify email on ' || in_vendor || ' first.');
    end if;
    if in_entry_point_id is null or in_entry_point_id <= 0
       or in_browser_origin is null or in_browser_origin = ''
       or in_site_id is null or in_site_id not between 1 and 7
       or in_request_mode is null
       or (is_mcp AND in_request_mode <> 'www')
       or (NOT is_mcp AND in_request_mode not in ('www', 'corp', 'dev', 'dba')) then
        call a_log_error(msg, failed, 'Invalid application context for login.');
    end if;
    call a_log_debug(msg, is_debug, 'step 5' || failed);
    if failed then return; end if;
    call a_log_debug(msg, is_debug, 'next');

    -- Reject before identity reconciliation or creation of a session/bootstrap.
    IF NOT a_configuration_is_published() AND NOT EXISTS (
        SELECT 1 FROM a_auth_user WHERE email = in_email AND email = '1@localhost' AND dba
    ) THEN
        call a_log_error(msg, failed,
            'DBA1 must initialize the system with Save to PG before other users can sign in.');
        RETURN;
    END IF;

    has_identity_resolver := to_regprocedure('a_auth_identity_resolve(a_auth_vendor_enum,text,text,character varying,boolean,boolean,a_auth_user_uuid,a_auth_user_uuid,timestamp with time zone)') IS NOT NULL;
    IF is_mcp AND NOT has_identity_resolver THEN
        call a_log_error(msg, failed, 'MCP login requires configuration identity binding.');
        RETURN;
    END IF;
    IF is_mcp THEN
        -- Provider completion must prove the server-held portal request before
        -- identity reconciliation. No caller flag alone can create a bearer grant.
        SELECT * INTO oauth_request FROM a_auth_oauth_request q
        WHERE q.id = (in_json ->> 'oauth_request_id')::uuid
            AND q.login_hash = decode(in_json ->> 'oauth_login_hash','hex')
            AND q.site_id = in_site_id AND q.expires_at >= clock_timestamp()
            AND q.request_mode::text = in_request_mode
            AND q.session_id IS NULL
        FOR UPDATE;
        IF NOT FOUND OR in_request_mode <> 'www' THEN
            call a_log_error(msg, failed, 'OAuth login request is invalid or expired.');
            RETURN;
        END IF;
    END IF;
    IF has_identity_resolver THEN
        selected_user := a_resolve_opt_in_auth(
            in_vendor, in_json ->> 'issuer', in_json ->> 'subject', in_email,
            in_email_verified, coalesce((in_json ->> 'email_authoritative')::boolean, false),
            in_name, in_picture, in_refresh_token, in_now);
        SELECT * INTO STRICT row_user FROM a_auth_user WHERE id = selected_user;
    ELSE
        INSERT INTO a_auth_user(id, email, auth_vendor, auth_subject, refresh_token, name_from_vendor, picture_from_vendor, refreshed, version)
        VALUES (a_uuid_v7('0001'), in_email, in_vendor, nullif(in_json ->> 'subject', ''), in_refresh_token, in_name, in_picture, in_now, 0)
        ON CONFLICT (email) DO UPDATE
            SET id                  = a_auth_user.id,
                email               = EXCLUDED.email,
                auth_vendor         = EXCLUDED.auth_vendor,
                auth_subject        = EXCLUDED.auth_subject,
                refresh_token       = EXCLUDED.refresh_token,
                name_from_vendor    = EXCLUDED.name_from_vendor,
                picture_from_vendor = EXCLUDED.picture_from_vendor,
                refreshed           = EXCLUDED.refreshed
        RETURNING * INTO row_user;
    END IF;
    INSERT INTO a_auth_session(id, owner, site_id, bootstrap_hash, bootstrap_expire, expire, version)
    VALUES (a_uuid_v7('0002'), row_user.id, in_site_id, sha256(convert_to(bootstrap_secret::text, 'UTF8')),
        LEAST(in_expire, clock_timestamp() + interval '1 minute'), in_expire, row_user.version)
    RETURNING * INTO row_session;
    IF is_mcp THEN
        UPDATE a_auth_oauth_request SET session_id = row_session.id WHERE id = oauth_request.id;
        -- Private provider boundary only: deliver directly to the validated callback,
        -- never through an application handler, durable hook, log or model-visible JSON.
        out_data := jsonb_build_object('code',row_session.id::text || ':' || bootstrap_secret::text,
            'redirect_uri',oauth_request.redirect_uri,'state',oauth_request.state);
    ELSE
        out_data := json_build_object('session_id', row_session.id, 'secret', bootstrap_secret);
    END IF;
EXCEPTION
    WHEN others THEN
        call a_log_debug(msg, is_debug, 'SQL Error:' || SQLSTATE || '-' || SQLERRM);
        call a_log_error(msg, failed, 'Unknown DB Error while auth.');
END;
$$ LANGUAGE PLPGSQL;
