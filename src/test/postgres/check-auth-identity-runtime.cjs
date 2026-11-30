// Execute the production identity selector on synthetic rows in a read-only DO
// block. No routines/tables are installed and no real identity/token is read.
function checkAuthIdentityRuntime$() {
    const schema$ = process.env.TYPESER_TEST_SCHEMA;
    const reader$ = process.env.TYPESER_TEST_DATABASE_ROLE;
    if (!schema$ || !reader$ || !/^[a-z_][a-z0-9_]{0,62}$/.test(schema$) || !/^[a-z_][a-z0-9_]{0,62}$/.test(reader$))
        throw new Error('Set an explicitly authorized TYPESER_TEST_SCHEMA and TYPESER_TEST_DATABASE_ROLE');
    const fs$ = require('node:fs');
    const assert$ = require('node:assert/strict');
    const {spawnSync: spawn$} = require('node:child_process');
    function query$(sql$) {
        const result$ = spawn$('psql', [(() => { if (process.env.TYPESER_ALLOW_DATABASE_TESTS !== '1' || !process.env.TYPESER_TEST_DATABASE_URL) throw new Error('Database tests require an explicitly authorized isolated TypeSer database'); return process.env.TYPESER_TEST_DATABASE_URL; })(), '-X', '-w', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-f', '-'],
            {input: sql$, encoding: 'utf8', maxBuffer: 1024 * 1024});
        if (result$.error || result$.status !== 0) throw new Error(result$.error?.message ?? result$.stderr);
        // Windows psql can add CR to existing CRLF; normalize transport line endings only.
        return result$.stdout.trim().replace(/\r+\n/g, '\n');
    }
    const source$ = fs$.readFileSync('src/sql/runtime/1100-auth.sql', 'utf8');
    const original$ = /AS\s*\$find_identity\$([\s\S]*?)\$find_identity\$/.exec(source$)?.[1];
    assert$.ok(original$, 'Production identity selector is missing');
    if (process.argv.includes('--published')) {
        assert$.equal(query$("SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='" + schema$ + "' AND p.proname='a_find_auth_user_for_identity';").replaceAll('\r\n', '\n'), original$.trim().replaceAll('\r\n', '\n'));
        assert$.equal(query$("SELECT to_regclass('" + schema$ + ".a_auth_identity_binding') IS NULL;"), 't');
        assert$.equal(query$("SELECT count(*) FROM information_schema.columns WHERE table_schema='" + schema$ + "' AND table_name='a_auth_user' AND column_name='auth_subject';"), '1');
        assert$.equal(query$("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='" + schema$ + "' AND p.prosrc ~ 'a_auth_identity_(binding|policy)';"), '0');
    }
    const ref$ = '00000000-0000-0000-0000-000000010001';
    const other$ = '00000000-0000-0000-0000-000000020001';
    const google$ = {id: ref$, email: 'before@example.test', auth_vendor: 'google', auth_subject: 'google-one'};
    const debug$ = {id: ref$, email: '1@localhost', auth_vendor: 'debug', auth_subject: '1'};
    const microsoft$ = {...google$, auth_vendor: 'microsoft', auth_subject: 'microsoft-one'};
    const verified$ = {vendor: 'google', issuer: 'https://accounts.google.com', subject: 'google-one',
        email: google$.email, verified: true, authoritative: true};
    const linkingError$ = 'e:Existing identity requires verified account linking';
    const tenant$ = '12345678-1234-1234-1234-123456789abc';
    const appleInput$ = {...verified$, vendor: 'apple', issuer: 'https://appleid.apple.com', subject: 'apple-one'};
    const microsoftInput$ = {...verified$, vendor: 'microsoft', issuer: 'https://login.microsoftonline.com/' + tenant$ + '/v2.0', subject: tenant$ + ':microsoft-one'};
    const cases$ = [
        {name: 'returning identity', users: [google$], input: verified$, expected: ref$},
        {name: 'email changed', users: [google$], input: {...verified$, email: 'after@example.test', authoritative: false}, expected: ref$},
        {name: 'new identity', users: [], input: verified$, expected: null},
        {name: 'same email, other Google subject', users: [google$], input: {...verified$, subject: 'other-subject'}, error: linkingError$},
        {name: 'change last vendor', users: [microsoft$], input: verified$, expected: ref$},
        {name: 'untrusted email on provider change', users: [microsoft$], input: {...verified$, authoritative: false}, error: linkingError$},
        {name: 'claim legacy subject', users: [{...google$, auth_subject: null}], input: verified$, expected: ref$},
        {name: 'untrusted legacy claim', users: [{...google$, auth_subject: null}], input: {...verified$, authoritative: false}, error: linkingError$},
        {name: 'debug returning', users: [debug$], input: {vendor: 'debug', issuer: 'urn:r1:debug:localhost', subject: '1', email: '1@localhost', verified: true}, expected: ref$},
        {name: 'debug bootstrap claim', users: [{...debug$, auth_subject: null}], input: {vendor: 'debug', issuer: 'urn:r1:debug:localhost', subject: '1', email: '1@localhost', verified: true}, expected: ref$},
        {name: 'debug cannot replace real provider', users: [{...google$, email: '1@localhost'}], input: {vendor: 'debug', issuer: 'urn:r1:debug:localhost', subject: '1', email: '1@localhost', verified: true}, error: linkingError$},
        {name: 'wrong issuer', users: [google$], input: {...verified$, issuer: 'https://evil.example.test'}, error: 'e:Unsupported identity issuer'},
        {name: 'wrong Microsoft issuer', users: [], input: {...verified$, vendor: 'microsoft'}, error: 'e:Unsupported identity issuer'},
        {name: 'new Apple identity', users: [], input: appleInput$, expected: null},
        {name: 'new Microsoft identity', users: [], input: microsoftInput$, expected: null},
        {name: 'Google to Apple keeps user', users: [google$], input: appleInput$, expected: ref$},
        {name: 'Google to Microsoft keeps user', users: [google$], input: microsoftInput$, expected: ref$},
        {name: 'untrusted Apple email cannot claim user', users: [google$], input: {...appleInput$, authoritative: false}, error: linkingError$},
        {name: 'untrusted Microsoft email cannot claim user', users: [google$], input: {...microsoftInput$, authoritative: false}, error: linkingError$},
        {name: 'wrong Apple issuer', users: [], input: {...appleInput$, issuer: 'https://evil.example.test'}, error: 'e:Unsupported identity issuer'},
        {name: 'Microsoft tenant mismatch', users: [], input: {...microsoftInput$, subject: '87654321-1234-1234-1234-123456789abc:one'}, error: 'e:Unsupported identity issuer'},
        {name: 'missing verification', users: [], input: {...verified$, verified: null}, error: 'e:Verified external identity is required'},
        {name: 'missing subject', users: [], input: {...verified$, subject: null}, error: 'e:Verified external identity is required'},
        {name: 'empty subject', users: [], input: {...verified$, subject: ''}, error: 'e:Verified external identity is required'},
        {name: 'oversized subject', users: [], input: {...verified$, subject: 'x'.repeat(256)}, error: 'e:Verified external identity is required'},
        {name: 'debug mismatched email', users: [debug$], input: {vendor: 'debug', issuer: 'urn:r1:debug:localhost', subject: '1', email: '2@localhost', verified: true}, error: 'e:Invalid development identity'},
        {name: 'email never overrides known subject', users: [google$, {...google$, id: other$, email: 'other@example.test', auth_subject: 'other-subject'}], input: {...verified$, email: 'other@example.test'}, expected: ref$}
    ];
    const fixtureBody$ = original$.replaceAll('FROM a_auth_user',
        'FROM jsonb_to_recordset(fixture_users) AS a_auth_user(id a_auth_user_uuid, email varchar, auth_vendor a_auth_vendor_enum, auth_subject varchar)')
        .replace(/RETURN ([^;]+);/g, 'selected_ref := $1; EXIT find_identity;')
        .replace(/END;\s*$/, 'END find_identity;');
    query$([
        'BEGIN READ ONLY; SET LOCAL search_path TO "' + schema$ + '", pg_temp;',
        'DO $test$ DECLARE test_case jsonb; fixture_users jsonb; in_vendor a_auth_vendor_enum; in_issuer text;',
        'in_subject text; in_email varchar; in_email_verified boolean; in_email_authoritative boolean;',
        'selected_ref a_auth_user_uuid; caught_error text; BEGIN',
        "IF current_user <> '" + reader$ + "' OR current_setting('transaction_read_only') <> 'on' THEN RAISE EXCEPTION 'Read-only role required'; END IF;",
        "FOR test_case IN SELECT value FROM jsonb_array_elements('" + JSON.stringify(cases$).replaceAll("'", "''") + "'::jsonb) LOOP",
        "fixture_users := test_case->'users'; in_vendor := (test_case->'input'->>'vendor')::a_auth_vendor_enum;",
        "in_issuer := test_case->'input'->>'issuer'; in_subject := test_case->'input'->>'subject'; in_email := test_case->'input'->>'email';",
        "in_email_verified := (test_case->'input'->>'verified')::boolean; in_email_authoritative := (test_case->'input'->>'authoritative')::boolean;",
        'selected_ref := NULL; caught_error := NULL; BEGIN <<find_identity>>', fixtureBody$,
        'EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS caught_error = MESSAGE_TEXT; END;',
        "IF caught_error IS DISTINCT FROM test_case->>'error' OR (caught_error IS NULL AND selected_ref::text IS DISTINCT FROM test_case->>'expected') THEN",
        "RAISE EXCEPTION 'Identity case failed: %', test_case->>'name'; END IF; END LOOP; END; $test$; ROLLBACK;"
    ].join('\n'));
    process.stdout.write('PASS auth identity: ' + cases$.length + ' PostgreSQL selector cases, read-only synthetic fixtures' +
        (process.argv.includes('--published') ? '; selected configuration publication and removal checked' : '; source body') + '.\n');
}
try {checkAuthIdentityRuntime$();} catch (error$) {process.stderr.write(error$.stack + '\n'); process.exitCode = 1;}
