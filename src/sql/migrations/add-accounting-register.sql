-- One configuration, one dedicated psql 18 session. See docs/operations.md.
-- Run after the exchange-plan migration, before installing the accounting runtime.
-- Require an independently supplied environment setting and a matching target manifest.
\set ON_ERROR_STOP on
\if :{?mode}
\else
  \set mode check
\endif

SET search_path TO pg_catalog, pg_temp;
-- A transaction-local value must have expired before the next command.
-- This also rejects -1, an enclosing BEGIN and AUTOCOMMIT off without
-- ending or committing the caller's transaction.
SELECT pg_catalog.set_config('typeser.upgrade_guard','outer',true) AS sentinel \gset
DO $guard$
BEGIN
    IF pg_catalog.current_setting('typeser.upgrade_guard',true) IS NOT DISTINCT FROM 'outer' THEN
        RAISE EXCEPTION 'upgrade_requires_dedicated_autocommit_session';
    END IF;
END
$guard$;
SELECT :'mode' = 'apply' AS applying \gset
\if :applying
  BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE;
\else
  BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
\endif
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
SET LOCAL idle_in_transaction_session_timeout = '60s';
SET LOCAL row_security = off;

-- Values are quoted psql literals. No user-supplied text is expanded as SQL.
SELECT set_config('typeser.upgrade_target',json_build_object(
    'mode', :'mode', 'profile', :'profile', 'client', :'VERSION_NUM', 'system', :'system_id', 'host', :'server_ip', 'port', :'server_port',
    'database', :'db_name', 'database_oid', :'db_oid', 'owner', :'db_owner',
    'schema', :'schema_name', 'namespace', :'schema_oid', 'enum', :'type_oid')::text,true) AS target \gset

DO $identify$
DECLARE
    p json := current_setting('typeser.upgrade_target')::json;
    s text := p->>'schema';
BEGIN
    IF p->>'mode' NOT IN ('check','apply') THEN RAISE EXCEPTION 'upgrade_invalid_mode'; END IF;
    IF p->>'profile' NOT IN ('dev','qa','prod')
       OR current_setting('typeser.environment',true) IS DISTINCT FROM p->>'profile'
    THEN RAISE EXCEPTION 'upgrade_wrong_profile'; END IF;
    IF (p->>'client')::int / 10000 <> 18 THEN RAISE EXCEPTION 'upgrade_requires_psql18'; END IF;
    IF current_setting('server_version_num')::int / 10000 <> 18 OR pg_is_in_recovery()
       OR current_setting('default_transaction_read_only') <> 'off'
       OR current_setting('transaction_read_only') <> (CASE WHEN p->>'mode'='check' THEN 'on' ELSE 'off' END)
    THEN RAISE EXCEPTION 'upgrade_requires_writable_pg18_primary'; END IF;
    IF inet_server_addr()::text IS DISTINCT FROM p->>'host' OR inet_server_port()::text IS DISTINCT FROM p->>'port'
       OR (SELECT system_identifier::text FROM pg_control_system()) IS DISTINCT FROM p->>'system'
       OR current_database()::text <> p->>'database' OR session_user <> current_user
       OR current_user::text <> p->>'owner'
       OR NOT EXISTS (SELECT FROM pg_database WHERE datname=current_database() AND NOT datistemplate
            AND datdba=current_user::regrole AND oid::text=p->>'database_oid')
    THEN RAISE EXCEPTION 'upgrade_wrong_server_database_or_owner'; END IF;
    IF s !~ '^[a-z][a-z0-9_]{0,62}$' OR s IN ('public','app','information_schema') OR left(s,3)='pg_'
       OR NOT EXISTS (SELECT FROM pg_namespace n JOIN pg_type t ON t.typnamespace=n.oid
            WHERE n.nspname::text=s AND n.oid::text=p->>'namespace' AND n.nspowner=current_user::regrole
              AND t.typname='a_type_typ' AND t.oid::text=p->>'enum' AND t.typowner=n.nspowner AND t.typtype='e')
    THEN RAISE EXCEPTION 'upgrade_wrong_schema_or_type'; END IF;
END
$identify$;

\if :applying
  -- Same two-int key as ConfigurationVersion and PgRuntimeInstaller.
  -- Read the catalog again in a new statement after a possible wait.
  SELECT pg_advisory_xact_lock(hashtext(current_database()),hashtext(:'schema_name')) AS locked \gset
\endif

DO $upgrade$
DECLARE
    p json := current_setting('typeser.upgrade_target')::json;
    s text := p->>'schema';
    n oid := (p->>'namespace')::oid;
    e oid := (p->>'enum')::oid;
    own oid := current_user::regrole;
    applying boolean := p->>'mode'='apply';
    item record;
    actual text[];
    base_labels text[] := ARRAY['md_boolean','md_number','md_string','md_temporal','md_ref_union',
        'md_scalar_ref_union','md_memory_object','md_site','md_catalog','md_document','md_enum',
        'md_characteristic_type_plan','md_settings','md_info_register','md_accumulation_register',
        'md_turnover_register','md_blob','md_independent_info_register','md_exchange_plan'];
    accounting_labels text[] := ARRAY['md_chart_of_accounts','md_accounting_register'];
    addition text;
    previous text[];
    desired text[];
    existing_oids oid[];
    has_scalars boolean;
    accounting_installed boolean;
    valid boolean;
    version_before bigint;
    version_after bigint;
    outcome text;
BEGIN
    IF pg_is_in_recovery() OR current_setting('default_transaction_read_only') <> 'off'
       OR current_setting('typeser.environment',true) IS DISTINCT FROM p->>'profile'
       OR inet_server_addr()::text IS DISTINCT FROM p->>'host' OR inet_server_port()::text IS DISTINCT FROM p->>'port'
       OR (SELECT system_identifier::text FROM pg_control_system()) IS DISTINCT FROM p->>'system'
       OR current_database()::text <> p->>'database' OR session_user <> current_user OR current_user::text <> p->>'owner'
       OR NOT EXISTS (SELECT FROM pg_database WHERE datname=current_database() AND datdba=own
            AND oid::text=p->>'database_oid' AND NOT datistemplate)
       OR NOT EXISTS (SELECT FROM pg_namespace ns JOIN pg_type t ON t.typnamespace=ns.oid
            WHERE ns.oid=n AND ns.nspname::text=s AND ns.nspowner=own AND t.oid=e AND t.typowner=own
              AND t.typname='a_type_typ' AND t.typtype='e' AND t.typisdefined AND t.typrelid=0
              AND t.typbasetype=0 AND NOT t.typnotnull AND t.typdefaultbin IS NULL)
    THEN RAISE EXCEPTION 'upgrade_target_changed'; END IF;

    -- The operator drains traffic first. Refuse an outstanding writer instead
    -- of upgrading under it. ONLY avoids crossing schema boundaries via inheritance.
    IF applying THEN
        FOR item IN SELECT relname FROM pg_class WHERE relnamespace=n AND relkind IN ('r','p')
            ORDER BY oid
        LOOP
            EXECUTE format('LOCK TABLE ONLY %I.%I IN SHARE MODE',s,item.relname);
        END LOOP;
    END IF;

    -- The first new installation rebuilds the maps. Between apply and that
    -- installation the target enum still coexists with the previous map.
    SELECT EXISTS (SELECT FROM pg_class WHERE relnamespace=n AND relname='a_accounting_register_binding'
        AND relkind='r' AND relowner=own AND relpersistence='p') INTO accounting_installed;
    -- Check persistent carriers before reading their contents. Use ONLY
    -- and an explicit schema, including when checking an unpublished install.
    FOR item IN SELECT * FROM (VALUES
      ('a_runtime_publication','singleton:bool!,pg_version:int8!',false,'singleton'),
      ('a_runtime_site_publication','entry_point_id:int4!,deploy_version:int8!,deployed_pg_version:int8!,bundle_id:uuid!,published_at:timestamptz,git_sha:text',false,'entry_point_id'),
      ('a_solution_scalar','type_id:text!,domain_name:name!,empty_value:text!,wire_pattern:text!,index_method:name,published_sites:_uuid',false,'type_id'),
      ('a_solution_query_function','function_oid:regprocedure!,extension_name:name!',false,'function_oid'),
      ('a_auth_user','id:a_auth_user_uuid!,email:varchar,auth_vendor:a_auth_vendor_enum,auth_subject:varchar,refresh_token:text,name_from_vendor:text!,picture_from_vendor:text,refreshed:timestamptz,version:a_auth_version!,dba:bool,corp:bool,dev:bool,debug:bool',true,'id'),
      ('a_auth_session','id:a_session_uuid!,owner:a_auth_user_uuid!,site_id:int2!,token_hash:bytea,bootstrap_hash:bytea,bootstrap_expire:timestamptz,expire:timestamptz!,version:a_auth_version!',true,'id'),
      ('a_type_map','t_typ:a_t_typ!,typ:a_type_typ!,id:text!,type_name:text!,pg_object_kind:text!,type_oid:oid,class_oid:oid,presentation_function_oid:oid,reference_type_ids:_text!,reference_family:bool!,sites:_a_site_ref!,before_write:_text!,on_write:_text!,register_periodicity:text,before_delete:_text!,on_delete:_text!,numbering_scope:text,numbering_series_id:text,auto_numbering:bool,check_unique:bool',true,'id'),
      ('a_type_field_map','owner_t_typ:a_t_typ!,owner_typ:a_type_typ!,owner_id:text!,owner_name:text!,field_typ:a_attr_typ!,field_id:text!,field_name:text!,field_type_id:text!,field_type_t_typ:a_t_typ,field_type_typ:a_type_typ,field_type_name:text,included_in_representation:bool,included_in_search_representation:bool,indexing:text,use_for:text,is_master:bool!,'||
          CASE WHEN accounting_installed THEN 'deny_incomplete_values:bool!,' ELSE '' END||'pg_object_kind:text!,type_oid:oid,class_oid:oid,attnum:int2!',true,'owner_id, field_id')
    ) AS rel(name,shape,rls,pk)
    LOOP
        IF NOT EXISTS (
            SELECT FROM pg_class c
            WHERE c.relnamespace=n AND c.relname=item.name AND c.relowner=own
              AND c.relkind='r' AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relhassubclass
              AND c.relrowsecurity=item.rls AND NOT c.relforcerowsecurity
              AND EXISTS (SELECT FROM pg_constraint k WHERE k.conrelid=c.oid AND k.contype='p'
                   AND k.convalidated AND pg_get_constraintdef(k.oid)='PRIMARY KEY ('||item.pk||')')
              AND item.shape=(
                  SELECT string_agg(CASE WHEN a.attgenerated='' AND a.attidentity=''
                    AND t.typnamespace=CASE WHEN left(t.typname,2)='a_' OR t.typname='_a_site_ref'
                                             THEN n ELSE 'pg_catalog'::regnamespace::oid END
                    AND a.atttypmod=CASE a.attname WHEN 'email' THEN 258 WHEN 'auth_subject' THEN 259 ELSE -1 END
                    THEN a.attname||':'||t.typname||CASE WHEN a.attnotnull THEN '!' ELSE '' END
                    ELSE '?' END,',' ORDER BY a.attnum)
                  FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
                  WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)
        ) THEN RAISE EXCEPTION 'upgrade_invalid_relation: %',item.name; END IF;
    END LOOP;

    FOR item IN SELECT * FROM (VALUES
        ('a_request_mode_enum', ARRAY['www','auth','dba','dev','corp']),
        ('a_auth_vendor_enum', ARRAY['google','apple','microsoft','debug']),
        ('a_t_typ', ARRAY['d','f','u','s','c','r','t']),
        ('a_attr_typ', ARRAY['s','a','e','t','d','i','r','q'])
    ) AS enums(name,labels)
    LOOP
        SELECT array_agg(v.enumlabel::text ORDER BY v.enumsortorder) INTO actual
          FROM pg_type t JOIN pg_enum v ON t.oid=v.enumtypid
          WHERE t.typnamespace=n AND t.typname=item.name AND t.typtype='e' AND t.typowner=own AND t.typisdefined;
        IF actual IS DISTINCT FROM item.labels THEN RAISE EXCEPTION 'upgrade_invalid_enum: %',item.name; END IF;
    END LOOP;

    FOR item IN SELECT * FROM (VALUES
        ('a_auth_user_uuid','uuid',false,$def$CHECK (("right"((VALUE)::text, 4) = '0001'::text))$def$),
        ('a_session_uuid','uuid',false,$def$CHECK (("right"((VALUE)::text, 4) = '0002'::text))$def$),
        ('a_table_id_domain','text',false,$def$CHECK ((VALUE ~ '^[0-9a-f]{4}$'::text))$def$),
        ('a_site_ref','uuid',false,NULL),
        ('a_auth_version','int4',true,NULL)
    ) AS domains(name,base,required,check_def)
    LOOP
        IF NOT EXISTS (
            SELECT FROM pg_type t WHERE t.typnamespace=n AND t.typname=item.name
              AND t.typowner=own AND t.typtype='d' AND t.typisdefined AND t.typtypmod=-1
              AND t.typbasetype=to_regtype('pg_catalog.'||item.base) AND t.typnotnull=item.required
              AND (t.typdefaultbin IS NOT NULL)=item.required
              AND pg_get_expr(t.typdefaultbin,0) IS NOT DISTINCT FROM CASE WHEN item.required THEN '0' END
              AND ARRAY(SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
                        WHERE c.contypid=t.oid AND c.contype='c') =
                  CASE WHEN item.check_def IS NULL THEN ARRAY[]::text[] ELSE ARRAY[item.check_def] END
              AND NOT EXISTS (SELECT FROM pg_constraint WHERE contypid=t.oid AND NOT convalidated)
        ) THEN RAISE EXCEPTION 'upgrade_invalid_domain: %',item.name; END IF;
    END LOOP;

    IF (SELECT count(*) FROM pg_proc WHERE pronamespace=n AND proname='a_runtime_contract')<>1
       OR NOT EXISTS (SELECT FROM pg_proc r JOIN pg_language l ON l.oid=r.prolang
          WHERE r.pronamespace=n AND r.proname='a_runtime_contract' AND r.proowner=own
            AND r.prokind='f' AND l.lanname='sql' AND r.provolatile='i' AND NOT r.prosecdef
            AND NOT r.proisstrict AND NOT r.proretset AND r.provariadic=0 AND r.pronargs=0
            AND r.proargmodes IS NULL AND r.proallargtypes IS NULL AND r.proconfig IS NULL
            AND r.prorettype='text'::regtype AND r.prosqlbody IS NULL
            AND r.prosrc=$marker$SELECT 'typeser-v2/0.1/storage-1/runtime-1'::text$marker$)
    THEN RAISE EXCEPTION 'upgrade_incompatible_runtime_marker'; END IF;

    IF (SELECT count(*) FROM pg_type WHERE typnamespace=n AND typname IN ('a_ctx','a_result')
            AND typowner=own AND typisdefined AND typtype='c' AND typrelid<>0)<>2
       OR (SELECT count(*) FROM pg_proc WHERE pronamespace=n AND proname IN
            ('a_call_dba','a_check_browser_user','a_configuration_is_published'))<>3
       OR (SELECT count(*) FROM pg_proc r JOIN pg_language l ON l.oid=r.prolang
           WHERE r.pronamespace=n AND r.proowner=own AND NOT r.prosecdef AND r.proconfig IS NULL
             AND NOT r.proisstrict AND NOT r.proretset AND r.provariadic=0 AND r.pronargdefaults=0
             AND ((r.proname='a_configuration_is_published' AND r.prokind='f' AND l.lanname='sql'
                  AND r.pronargs=0 AND r.provolatile='s' AND r.prosqlbody IS NOT NULL AND r.prorettype='bool'::regtype)
               OR (r.prokind='p' AND l.lanname='plpgsql' AND r.provolatile='v' AND (
                  (r.proname='a_call_dba' AND r.proargtypes::text='21 23 1043 1043 1043 1043 1043 1043'
                    AND r.proallargtypes[9]='jsonb'::regtype AND r.proargmodes::text='{i,i,i,i,i,i,i,i,o}')
                  OR (r.proname='a_check_browser_user' AND r.proargmodes::text='{i,b,i,o}'
                    AND r.proargtypes::text=format('%s %s %s',to_regtype(format('%I.a_ctx',s))::oid,
                        to_regtype(format('%I.a_result',s))::oid,to_regtype(format('%I.a_auth_user_uuid',s))::oid)
                    AND r.proallargtypes[4]=to_regtype(format('%I.a_ctx',s)))))))<>3
    THEN RAISE EXCEPTION 'upgrade_incomplete_runtime'; END IF;

    EXECUTE format('SELECT CASE WHEN count(*)=0 THEN 0 WHEN count(*)=1 AND bool_and(singleton AND pg_version>0)
                    THEN max(pg_version) END FROM ONLY %I.a_runtime_publication',s) INTO version_before;
    IF version_before IS NULL THEN RAISE EXCEPTION 'upgrade_invalid_publication'; END IF;
    IF version_before=0 THEN
        EXECUTE format('SELECT count(*)=1 AND bool_and(dba IS TRUE AND right(id::text,4)=''0001''
            AND id::uuid<>''00000000-0000-0000-0001-000000000001''::uuid)
            FROM ONLY %I.a_auth_user WHERE email=''1@localhost''',s) INTO valid;
        IF valid IS NOT TRUE THEN RAISE EXCEPTION 'upgrade_incomplete_bootstrap'; END IF;
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT FROM ONLY %I.a_solution_scalar)',s) INTO has_scalars;
    previous:=base_labels;
    desired:=base_labels||accounting_labels;
    IF has_scalars THEN
        previous:=array_append(previous,'md_shared_scalar');
        desired:=array_append(desired,'md_shared_scalar');
    END IF;
    SELECT array_agg(enumlabel::text ORDER BY enumsortorder),array_agg(oid ORDER BY enumsortorder)
        INTO actual,existing_oids FROM pg_enum WHERE enumtypid=e;
    IF actual=desired THEN
        outcome:='already_updated';
    ELSIF actual=previous AND NOT accounting_installed THEN
        outcome:=CASE WHEN has_scalars THEN 'insert_before_shared_scalar' ELSE 'append_accounting_register' END;
        IF applying THEN
            FOREACH addition IN ARRAY accounting_labels LOOP
                EXECUTE format('ALTER TYPE %I.a_type_typ ADD VALUE %L%s',s,addition,
                    CASE WHEN has_scalars THEN ' BEFORE ''md_shared_scalar''' ELSE '' END);
            END LOOP;
            outcome:='applied';
        END IF;
    ELSE
        RAISE EXCEPTION 'upgrade_incompatible_a_type_typ: unexpected order, labels or scalar declarations';
    END IF;
    IF applying THEN
        IF (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid=e)
               IS DISTINCT FROM desired
           OR (SELECT array_agg(oid ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid=e AND oid=ANY(existing_oids))
               IS DISTINCT FROM existing_oids
           OR to_regtype(format('%I.a_type_typ',s))::oid IS DISTINCT FROM e
        THEN RAISE EXCEPTION 'upgrade_enum_verification_failed'; END IF;
        EXECUTE format('SELECT coalesce(max(pg_version),0) FROM ONLY %I.a_runtime_publication',s) INTO version_after;
        IF version_before IS DISTINCT FROM version_after THEN RAISE EXCEPTION 'upgrade_publication_changed'; END IF;
    END IF;
    PERFORM set_config('typeser.upgrade_result',json_build_object(
        'action',outcome,'read_only',current_setting('transaction_read_only'),
        'publication',version_before,'labels',desired,'prior_labels',actual,'prior_oids',existing_oids)::text,true);
END
$upgrade$;
SELECT current_setting('typeser.upgrade_result') AS report \gset
COMMIT;
\if :applying
  -- A fresh transaction can use the new value. Only report success after
  -- checking the committed catalog, including the original namespace and OID.
  BEGIN READ ONLY;
  SET LOCAL statement_timeout = '30s';
  SELECT set_config('typeser.upgrade_report', :'report',true) AS confirmed,
         set_config('typeser.upgrade_target', :'target',true) AS original \gset
  DO $confirm$
  DECLARE p json := current_setting('typeser.upgrade_target')::json;
          result jsonb := current_setting('typeser.upgrade_report')::jsonb;
          observed jsonb;
          retained jsonb;
          v text;
          confirmed text;
  BEGIN
      SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) INTO observed
      FROM pg_namespace n JOIN pg_type t ON t.typnamespace=n.oid JOIN pg_enum e ON e.enumtypid=t.oid
      WHERE n.nspname::text=p->>'schema' AND n.oid::text=p->>'namespace' AND t.typname='a_type_typ'
        AND t.oid::text=p->>'enum' AND t.typowner=current_user::regrole AND n.nspowner=t.typowner;
      IF observed IS DISTINCT FROM result->'labels' THEN RAISE EXCEPTION 'upgrade_post_commit_check_failed'; END IF;
      SELECT jsonb_agg(oid ORDER BY enumsortorder) INTO retained FROM pg_enum
      WHERE enumtypid=(p->>'enum')::oid AND (result->'prior_labels') ? enumlabel::text;
      IF retained IS DISTINCT FROM result->'prior_oids' THEN RAISE EXCEPTION 'upgrade_post_commit_oid_changed'; END IF;
      FOREACH v IN ARRAY ARRAY['md_chart_of_accounts','md_accounting_register'] LOOP
          EXECUTE format('SELECT %L::%I.a_type_typ::text',v,p->>'schema') INTO STRICT confirmed;
          IF confirmed IS DISTINCT FROM v THEN RAISE EXCEPTION 'upgrade_post_commit_value_failed'; END IF;
      END LOOP;
  END
  $confirm$;
  COMMIT;
\endif
SELECT :'report'::jsonb - 'labels' - 'prior_labels' - 'prior_oids' || jsonb_build_object('profile',:'profile','mode',:'mode','schema',:'schema_name',
    'type_oid',:'type_oid','target_labels',:'report'::jsonb->'labels') AS enum_upgrade;
