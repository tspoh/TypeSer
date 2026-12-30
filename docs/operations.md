# Local development

## Prepare a development database

For a platform change that needs the running backend, use a dedicated writable PostgreSQL 18 or later database. Its login needs permission to create schemas and assume the pre-provisioned `r1_runtime` role. On a new database, run `src/sql/bootstrap/0100-app.sql` once as that login. Copy `dev-secrets.example.json` to `secrets/dev-secrets.json` and fill in the JDBC URL, user, password and a random local authoring token. The bundled dev registry uses the database name `typeser`. [Bootstrap and role checks](../src/sql/bootstrap/0100-app.sql) · [Settings template](https://github.com/tspoh/TypeSer/blob/main/dev-secrets.example.json) · [Registry](../common-resources/typeser-demo-apps.json)

## Start the Java host from a checkout

After preparing the development database and local settings, run these commands from the checkout root in one terminal.

~~~sh
npm ci
npm run build:host
java -jar dist/typeser-host.jar --spring.profiles.active=dev
~~~

Open a second terminal in the same directory. Run `npm run start-demo` for the warehouse workspace and `npm run start-demo-dba` for its configurator. After a fresh bootstrap publish the source with `node scripts/typeser.mjs save-to-pg dev demo_typeser`. The workspace URL appears in the launcher output. A packaged consumer can instead run `npm run dev` after completing the initializer.

## Run Java from an IDE

Open the checkout as a Maven project with JDK 21–26. Start `p.App` with the Spring profile `dev` and the checkout root as its working directory. Java loads the registry and connection settings from this checkout. For a new Warehouse schema, wait for the registered DBA entry, then run `node scripts/typeser.mjs save-to-pg dev demo_typeser` once. [Java entry point](../src/java/p/App.java) · [Configuration publication](source-authoring.md#run-from-node)

In a terminal at the same root, preview the selected sites and then start them.

```powershell
npm run start-all -- --dry-run
npm run start-all
```

The first command lists the selected dev entries and their ports. The second launches their Vite servers. With the bundled registry, the Warehouse workspace opens on port 15321, its configurator on 15301 and sign-in on 15311. Stop the frontend runner in its terminal and the Java process in the IDE.

### Development ports, origins and site projections

Each registered dev entry in `typeser-apps.json` allocates local ports from its `entryPointId` (`base`):

| Port or origin | Role |
| --- | --- |
| `127.0.0.1:<base>` | Internal Vite dev server for that entry point. |
| `http://localhost:<base + 1>` | Java dev proxy — open this URL in the browser. It proxies frontend modules to Vite and serves `/api/*`, authentication and DBA endpoints. |
| `http://localhost:<base + 2>` | Local Java published-bundle origin (allocated for non-`dba` entries to test a locally published static bundle). |
| `http://localhost:<authoringPort>` | Java root endpoint (for example `15002` in the bundled dev registry), serving `GET /api/health-status`. |
| Registered HTTPS `origin` | Hosted/deployed runtime origin fronted by the reverse proxy, serving the published static bundle without Vite. |

Keep two operational boundaries in mind while developing:

- **Canonical Configurator (`dba`) vs generated sites (`sites/<site>/`):** The `dba` entry loads canonical `md.tsx` and `md-forms.tsx`. Multi-site application entries (such as `demo_typeser.app` or `demo_typeser.warehouse`) load their generated projections under `sites/<site>/` and require **Save Sites** after canonical edits.
- **SQL metadata publication vs frontend build and publication:** `Save to PG` publishes database types, tables, triggers and RLS policies (advancing `pg`). In a consumer project, `npm run build` (`typeser build <application-key>`) only compiles local static browser assets into `dist` and does not upload a bundle or change server `js` / `jsPg` versions (the installed `typeser` CLI has no `publish` command). Site bundle publication runs from the platform checkout with `node scripts/typeser.mjs publish <environment> <application>`, which executes a fresh Vite build for the target environment (`TYPESER_PUBLISH=1`), uploads that build's output and advances `js` and `jsPg`. See [Git revisions for a site publication](#git-revisions-for-a-site-publication). Neither database publication nor frontend publication replaces the other.
- **Clean shutdown and hot Vite restart (including Windows):** In a consumer project running `npm run dev` (`typeser dev`), press `r` + Enter to restart all Vite dev sites, or `r <site>` + Enter (matching the application key, name, or site suffix) to restart one Vite site without restarting the Java host or PostgreSQL. Stop the session with `q` + Enter (or `Ctrl+C`) so the launcher stops the Vite servers, Java host and project-managed PostgreSQL cluster cleanly and frees all ports.

### Styles for static pages

For a `www` or `corp` site with `public/landing.html`, put a shared stylesheet next to it using a name such as `site.static.css`. Link to it with `<link rel="stylesheet" href="./site.static.css">` in each top-level static HTML page. Development uses that path directly. During a build, TypeSer appends a content hash to the output filename (for example, `site-4be506becd13.css`) and updates the links in the built pages. Visitors with an earlier stylesheet in their browser cache get the new file on the next page load.

Use this convention for stylesheets linked directly from these pages. Other public files keep their names. Give long-lived images and scripts new URLs when their contents change.

## Add a configuration

In a consumer project use the configuration directory created by the initializer. Change the files there and keep them in your application repository. To connect the packaged Warehouse sites without copying them, choose **Include the TypeSer demo (demo_typeser)?** during setup. For source layout and site registration see [First application](getting-started.md) and [Source authoring](source-authoring.md).

Assign each schema a unique integer `localNumber` from 1 through 99 in each environment where it is registered. Keep existing numbers stable because publication snapshots use them to identify configurations. Site ports come from `entryPointId` independently of the schema number. Run `node scripts/typeser.mjs check` in the checkout to validate the connected registries.

For an existing database, check the constraint on `app.entity_schema.local_number` before adding a configuration numbered 10 or higher. If the upper bound is still 9, plan a separate database migration to allow 1 through 99 while preserving the existing rows, uniqueness and non-null constraint. Update the Java host and the registry tooling together. The [bootstrap script](../src/sql/bootstrap/0100-app.sql) sets the range on new databases only. Neither registration nor Save to PG changes an existing constraint.

## Update your configuration

An application with the npm dependency receives platform updates by installing the next version of `typeser` in its own repository. It retains its configuration and Java modules. For a private application linked to the platform checkout, Vite reads edits through the local dependency. [Package updates](source-authoring.md#install-the-platform-and-its-matching-java-host)

Before upgrading an existing database, check the [ordered storage upgrades](#add-accounting-register-support), including the exchange step for older installations. After the required storage updates, restart the Java host. Regenerate sites when the form projections change. Apply changes to the model, SQL handlers or runtime SQL with an explicit Save to PG. Plan a migration before applying an incompatible storage change to data you need. Reopen a saved record to verify the result. [Publication steps](source-authoring.md#publish-a-model-change) · [Storage changes](limitations.md)

On a repeat Save to PG, the Java host checks the ordered runtime SQL files and the installed database objects. When they match the last successful publication, the host keeps the runtime in place. It replaces configuration handlers and checks each generated `presentation(...)` function against its current definition and PostgreSQL catalog entry. Removing a handler from the configuration retires its previous implementation.

The first save after upgrading to a host with this check installs the full SQL runtime. A change to the runtime SQL set, a missing installation record or a mismatch in the checked runtime objects also requires a full installation. Keep the host and runtime SQL files together when upgrading. The runtime installation, configuration changes and publication revision commit together.

### Resume search and ordering indexes

On an update with more than 32 new, nonunique search or ordering indexes for catalogs, documents and enumerations, Save to PG commits the configuration and a work list together. The host then builds up to 32 indexes per transaction before returning. First publication, primary keys, unique indexes and replacements under an existing index name stay in the main transaction.

A reader can use the published configuration while these indexes are missing. Some queries may run more slowly. Each batch uses ordinary [CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html), so writes to the affected tables can wait until that batch commits. Schedule large updates to populated tables during a quiet period.

If the host reports `committed_indexes_pending` or loses its connection after commit, check the publication revision and the outstanding work. Repeating Save to PG would rerun the publication handlers. Connect as the schema owner in a fresh `psql` session with autocommit enabled. Select the configuration schema first on `search_path`. Replace `my_schema` with the actual schema.

```sql
SET search_path = my_schema, pg_temp;
SELECT pg_version FROM a_runtime_publication WHERE singleton;
SELECT pg_version, count(*) AS remaining
FROM a_pending_representation_index GROUP BY pg_version;
```

If there are no pending rows, no index work remains. When the revision differs from the reported one or the outcome is `committed_superseded`, inspect the newer publication before continuing. Otherwise, resolve the reported cause, then run one statement at a time. Substitute the verified revision for `42`.

```sql
SELECT a_build_representation_index_batch(42);
```

A positive result counts the indexes built by that call. Repeat the statement until it returns `0` and verify the queue is empty. Stop on `-1` or an error. Do not wrap these calls in one transaction. Each successful commit releases that batch's locks and saves its progress. If the original commit is uncertain, check the publication revision and snapshot separately. The queue alone cannot confirm publication.

### Check obsolete Warehouse assets

The first 2.0.10 build of `demo_typeser.app` from a stock 2.0.7 or 2.0.8 build removes `dist/typeser-v2.css` and `dist/warehouse-links.js` when the complete legacy public asset set matches the original. If 2.0.9 already wrote `.local/typeser-dist-files.json`, later builds use that manifest. The two files may still be present in `dist` outside the manifest's ownership.

Before cleaning up an installation already built with 2.0.9, verify that each file is absent from the manifest's `files` and `shared` lists and that the current site has no references to it. In a temporary directory, run `npm pack typeser@2.0.7` or `npm pack typeser@2.0.8`, using the version that originally built the site. Extract the two files from `package/solutions.demo/demo_typeser/app/public/` in that archive. Compare each SHA-256 with its counterpart in `dist` using `Get-FileHash -Algorithm SHA256` in PowerShell or `sha256sum` on Linux. Remove only unreferenced files whose hashes match the original archive. Keep files with different contents or uncertain provenance.

## Add exchange plan support

If you have an existing PostgreSQL 18 installation, ask your database administrator to check **every configuration**, including those without plans. A shared metadata type changed. The previous runtime ends its 18 standard labels with `md_independent_info_register`. The exchange step adds `md_exchange_plan` immediately after that label. Skip this step when exchange support is already present and follow the [accounting upgrade](#add-accounting-register-support). An optional, declared `md_shared_scalar` stays last. Two different layouts have 19 labels. Save to PG refuses the old layout before updating your model. A new installation already has the required order.

### Prepare a maintenance window

Stop application traffic, background writers, deliveries and all publications for the entire update. Keep every configuration sharing the host offline until all are ready. Inventory each database, schema, configuration revision, compatible Java host, initializer, registered sites, bundles and publication versions. Retain the old installation, exchange files and configuration sources together with a tested, consistent backup of the databases, roles, extensions, grants, application files and publication records. Rehearse restoration on an isolated target before changing the original.

Use the PostgreSQL 18 client tools and a dedicated TCP connection to the writable primary. Sign in directly as the database owner who also owns the configuration schema, its storage types and platform tables. This role needs catalog access including `pg_control_system()`. Use a protected PostgreSQL passfile. Keep credentials out of commands and logs. The following Bash examples use `PGHOST`, `PGPORT`, `PGDATABASE` and `PGUSER` from your approved connection settings and `SCHEMA` for one configuration. A schema-only dump supplements the full backup and assumes its external dependencies already exist.

```bash
set -euo pipefail
: "${PGHOST:?}" "${PGPORT:?}" "${PGDATABASE:?}" "${PGUSER:?}" "${SCHEMA:?}"
conn=(-h "$PGHOST" -p "$PGPORT" -d "$PGDATABASE" -U "$PGUSER")
client=(psql -X -w -v ON_ERROR_STOP=1 "${conn[@]}")
"${client[@]}" -v schema_name="$SCHEMA" <<'SQL'
SET search_path = pg_catalog, pg_temp;
SELECT current_setting('server_version'), pg_is_in_recovery(),
       current_setting('default_transaction_read_only'), session_user, current_user,
       system_identifier::text AS system_id, inet_server_addr()::text AS server_ip,
       inet_server_port() AS server_port, d.datname, d.oid AS db_oid,
       pg_get_userbyid(d.datdba) AS db_owner, n.nspname, n.oid AS schema_oid,
       pg_get_userbyid(n.nspowner) AS schema_owner, t.oid AS type_oid,
       pg_get_userbyid(t.typowner) AS type_owner,
       ARRAY(SELECT enumlabel FROM pg_enum WHERE enumtypid=t.oid ORDER BY enumsortorder) AS labels
FROM pg_control_system(), pg_database d, pg_namespace n
JOIN pg_type t ON t.typnamespace=n.oid AND t.typname='a_type_typ'
WHERE d.datname=current_database() AND n.nspname=:'schema_name';
SQL
```

Check the single result against the intended server, owners and installation records. Stop on any discrepancy. Record the confirmed values for `SYSTEM_ID`, `SERVER_IP` (including the returned network suffix), `SERVER_PORT`, `DB_OID`, `SCHEMA_OID` and `TYPE_OID` separately for each schema. Keep these values fixed through both phases. Use a new protected backup directory and a unique file per schema.

```bash
umask 077
dump="${BACKUP_DIR:?}/$SCHEMA.dump"
test ! -e "$dump"
pg_dump -w "${conn[@]}" --strict-names --schema="$SCHEMA" --format=custom --file="$dump"
pg_restore --list "$dump"
```

### Check, then apply once

From the platform directory (the package root under `node_modules/typeser` for a dependency), run the [upgrade script](../src/sql/migrations/add-exchange-plan.sql) in a fresh `psql` session each time. Do not wrap it in a transaction, use `-1` or turn off autocommit.

```bash
file=src/sql/migrations/add-exchange-plan.sql
target=(-v system_id="${SYSTEM_ID:?}" -v server_ip="${SERVER_IP:?}" -v server_port="${SERVER_PORT:?}"
        -v db_name="$PGDATABASE" -v db_owner="$PGUSER" -v db_oid="${DB_OID:?}"
        -v schema_name="$SCHEMA" -v schema_oid="${SCHEMA_OID:?}" -v type_oid="${TYPE_OID:?}")
"${client[@]}" "${target[@]}" -f "$file"
```

The default check runs read-only. Review the JSON result, current `publication`, ordered `target_labels` and expected action.

| Existing layout | Scalar declarations | Action |
| --- | --- | --- |
| Previous 18 labels | None | `append_exchange_plan` |
| Previous 18 followed by `md_shared_scalar` | Present | `insert_before_shared_scalar` |
| Previous 18 followed by `md_exchange_plan` | None | `already_updated` |
| Previous 18 followed by `md_exchange_plan`, then `md_shared_scalar` | Present | `already_updated` |

For any other layout, missing prerequisite or wrong target, expect an error and nonzero exit. Investigate the original installation. Never replace the enum or edit the system catalogs. For an approved addition run the following commands.

```bash
"${client[@]}" "${target[@]}" -v mode=apply -f "$file"
"${client[@]}" "${target[@]}" -f "$file"
```

Apply takes the schema's publication lock, checks the live state again and adds only the missing value. A lock wait times out after five seconds. Expect `applied` followed by `already_updated`, the same type OID, the same publication version and the same ordered target. A repeat apply on the target layout returns `already_updated`. The [new enum value becomes usable after commit](https://www.postgresql.org/docs/18/sql-altertype.html). A fresh transaction verifies it. The lock ends at commit, so keep the maintenance window in force.

### Add accounting register support

Check every configuration before starting the new host, even if the application has no accounting registers. Use the [maintenance window and target inventory](#prepare-a-maintenance-window) above. Keep the previous configuration, host, application bundles, exchange files, grants and backup as one recovery set. Stop all writers, publishers and exchange deliveries on both sides. Budget time for the slowest rehearsal of the full sequence, verification and restoration. The five-second lock timeout only bounds an individual lock wait.

The [accounting migration](../src/sql/migrations/add-accounting-register.sql) changes only the ordered labels of `a_type_typ`. Startup, runtime installation and Save to PG leave this step to the administrator.

| Starting layout | Required steps | Result |
| --- | --- | --- |
| 18 standard labels through `md_independent_info_register`, optionally followed by a declared shared scalar | Complete the [exchange step](#check-then-apply-once), verify it and keep the host stopped. Then follow the matching row below. | 19 or 20 intermediate labels |
| 19 standard labels through `md_exchange_plan`, including versions 2.0.17 and 2.0.18 | `append_accounting_register` | 21 labels |
| Same 19 labels followed by `md_shared_scalar` and a matching declaration | `insert_before_shared_scalar` | 22 labels |
| Exact 21 or 22 label target with consistent declarations, including a fresh install | `already_updated` | Unchanged |
| Missing exchange label with accounting types present, partial pair, reordered or unknown labels, inconsistent scalar declarations or incomplete installation | Stop and investigate the source version and backup. | Refused |

The required suffix after `md_exchange_plan` is `md_chart_of_accounts`, then `md_accounting_register`, then `md_shared_scalar` only for the extended layout. The script checks the complete sequence. A count alone is ambiguous.

Use the `client` and `target` arrays defined above with independently verified values for this configuration. Use a dedicated PostgreSQL 18 client session with autocommit and a direct TCP connection. Select just one profile from the deployment inventory. Set `PGOPTIONS` from the corresponding connection profile, for example `-c typeser.environment=dev`, `-c typeser.environment=qa` or `-c typeser.environment=prod`. This session setting is a cross-check. The server address, system identifier, database, schema, owners and catalog OIDs still have to match the approved target.

```bash
file=src/sql/migrations/add-accounting-register.sql
profile=dev  # use qa or prod only for that deployment
export PGOPTIONS="-c typeser.environment=dev"  # from the selected connection settings
accounting=("${client[@]}" "${target[@]}" -v profile="$profile")
"${accounting[@]}" -f "$file"
```

Review the read-only result and its `publication`, `target_labels`, `profile`, `schema` and `type_oid`. For either approved addition, run each command in its own session.

```bash
"${accounting[@]}" -v mode=apply -f "$file"
"${accounting[@]}" -f "$file"
```

Expect `applied` followed by `already_updated`. Apply takes the publication lock and shared table locks, checks the live state again and adds both labels in one transaction. A fresh transaction verifies the committed order, the old OIDs and both new values. Expect unchanged publication and site versions. On a timeout, disconnect or missing result, [recheck before retrying](#recover-an-interrupted-update). The previous installer rejects the new enum. Keep it offline.

For the standard layout, proceed to the first controlled publication. A declared shared scalar requires the matching solution initializer through `PgRuntimeInstaller.withInitializer`. The standard Java preflight has a bounded catalog check and rejects this extension. Validate the initializer and the intended host separately before the maintenance window.

After publication, compare the original references, application rows, document totals, exchange channels, sent and received numbers, pending queue, archived packets and acknowledgements. Refresh the local dictionary before submitting a filtered export. New system types can change its identifier. Verify a pending packet by its original request ID and confirm receipt before resuming regular delivery.

In a source checkout with the release history, run `node src/test/postgres/check-accounting-upgrade.mjs` with PostgreSQL 18 tools, JDK 21 and Maven available. The suite provisions disposable clusters. It restores a physical backup of both peers on another port, compares the tables, sequences and catalog identities and replays a pending packet through acknowledgement. It separately exercises a logical restore of a pre-exchange configuration and refreshes the restored type map. Rehearse the actual recovery set for your installation.

### Publish and verify

Check all schemas first. Install matching platform sources and Java host, restart under restricted access and retain each existing application model for its first publication. For a standard development project run the following from its application directory, inspecting the dry run before publishing once.

```bash
npm exec -- typeser save-to-pg dev "$SCHEMA" --dry-run
npm exec -- typeser save-to-pg dev "$SCHEMA"
```

For other deployments follow the [publication procedure](source-authoring.md#publish-a-model-change) for the intended environment. The standard Java compatibility check accepts the new standard layout only. It rejects the extended layout, including a valid 22-label enum. Configurations with declared shared scalars require their matching custom installer and initializer. Confirm that path separately before scheduling the change. Do not remove a declaration or override the diagnostic.

```bash
"${client[@]}" -v schema_name="$SCHEMA" <<'SQL'
SELECT * FROM :"schema_name".a_runtime_publication;
SELECT entry_point_id, deploy_version, deployed_pg_version
FROM :"schema_name".a_runtime_site_publication ORDER BY entry_point_id;
SQL
```

Compare the initial values with the version reported by Save to PG. Expect one increment of `pg_version` per committed save. Check administrator sign-in, ordinary read and write access, hidden rows, document totals, references and numbering. Add a plan only in a separate model change and publication. Verify delivery and acknowledgment with a test partner. Check the [site revisions](#git-revisions-for-a-site-publication) and restore normal access only after all applications on the host pass.

### Recover an interrupted update

Keep traffic stopped. For a timeout, disconnect or missing reply, reconnect with the same approved identity, run the default check and read the publication and site records again. Use the following decision table for each schema.

| Observation | Next action |
| --- | --- |
| Old layout and original version | Resolve the error before applying the upgrade. |
| Target layout and original version | The enum commit stands even if Save to PG rolled back. Check the failed step, handler effects and snapshots. Resume at publication only after confirming it did not commit. A failed handler may consume sequence numbers. |
| Target layout and advanced version | Reconcile the publication outcome, saved files and bundles. Verify the published configuration before deciding what remains. Never replay handlers on an unknown outcome. |
| Inconsistent or ambiguous result | Keep the installation closed until reconciled or restored. |

For full rollback, [PostgreSQL does not support removing a single enum label](https://www.postgresql.org/docs/18/datatype-enum.html). Restore the verified backup set, old host, initializers, application sources and matching external state together. For a logical recovery into a **separate, prepared** recovery database with the original owner and no conflicting schema, verify its identity first. The example assumes the same server settings and a separate database name.

```bash
: "${RECOVERY_DB:?}"
test "$RECOVERY_DB" != "$PGDATABASE"
pg_restore -w -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$RECOVERY_DB" \
  --no-owner --exit-on-error --single-transaction "$dump"
```

Perform the [logical restore procedure](#restoring-a-postgresql-logical-backup) before allowing access. Restored objects can have different OIDs. Verify runtime function ownership, grants, metadata, original labels, publication versions, reads, writes and a controlled publication using the previous version on the recovery installation.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Database bootstrap stops | Read the PostgreSQL error and check the login's schema permissions and its ability to assume `r1_runtime`. |
| PostgreSQL reports `out of shared memory` and mentions `max_locks_per_transaction` during publication or bulk deletion | Check for other large transactions across the cluster. TypeSer sets this parameter to `128` when it initializes a new cluster. On an existing server, ask the administrator to review [PostgreSQL lock memory settings](https://www.postgresql.org/docs/18/runtime-config-locks.html#GUC-MAX-LOCKS-PER-TRANSACTION) and schedule a restart if the setting changes. |
| Java reports a database mismatch | Compare the database in the selected environment with the JDBC URL in this checkout's `secrets/dev-secrets.json`. A valid existing settings file is reused. |
| A site port is occupied | Inspect the dev routes and stop the earlier launcher or IDE run that owns that port. |
| Save to PG or Save Sites is disabled or fails with a clean-tree error | Finish **Save to TS** and reload a clean metadata tree before continuing. See [Clean-tree and save diagnostics](source-authoring.md#clean-tree-and-save-diagnostics). |
| Vite `import-analysis` error overlay stays stuck after adding a file | Always create and save a new `.ts`, `.tsx`, `.sql` or `.css` file **before** adding its import to `md.tsx` or `md-forms.tsx`. If the wrong order leaves a stale `import-analysis` overlay even after the file exists, press `r` + Enter (or `r <site>` + Enter) in `typeser dev` to restart Vite without restarting Java/PostgreSQL, or restart the dev runner cleanly (`q` + Enter, then re-run `npm run dev` or `npm run start-all`). Do **not** set `server.hmr.overlay = false` to mask missing files. |
| Operation fails with `Unknown DB Error` | Enable `a_auth_user.debug` temporarily for your local account and inspect the `d:` diagnostic messages. See [Diagnosing database errors](sql-triggers-and-rls.md#diagnosing-database-errors). |

## Git revisions for a site publication

Commit the platform and the selected configuration before running `node scripts/typeser.mjs publish <environment> <application>`. Configurations can share the platform repository, share a repository at `solutions/`, or have their own repositories at `solutions/<name>/`. You can mix these layouts. For an independent repository, exclude its directory from the parent repository and remove any previously tracked copies from the parent index while keeping the files on disk.

Each published bundle includes `/.well-known/typeser-source-revision`. Its ASCII contents are the platform commit or, when a different repository owns the configuration, `<platform-commit>+<configuration-repository-commit>`. The publisher discovers that repository from the registered source directory. It checks the entire working tree of a standalone configuration and only the selected directories in a shared repository. It rechecks sources and commits before upload. The application's HTTP routing handles `/.well-known/` and can return 404 for this bundle file.

Verify a release or local host with `GET /api/health-status` on the environment's Java root. Look up the exact `entryPointId` of the site you changed under `apps`:

- **Hosted / deployed bundle:** Expect `ready: true`, a positive `js` bundle version, `pg` matching `jsPg`, and the released platform commit in `gitSha` (plus `solutionGitSha` for a separately versioned solution).
- **Local development mode (application sites):** When the browser uses the live Vite dev proxy (`port + 1`) and no static bundle has been published for that application site, `js: "0"`, `jsPg: "0"` and `ready: false` are expected and compatible with a working dev site. Expect `pg: "0"` before the first successful `Save to PG` (when publication tables or version rows do not yet exist in the schema) and `pg > 0` after `Save to PG`.
- **Local development mode (`dba` and `auth` entry points):** Because `dba` and `auth` have no published-bundle gate, expect `js: null`, `jsPg: null` and `ready: null`, with `pg: "0"` before the first `Save to PG` and `pg > 0` after `Save to PG`.
- **Check the exact target:** Always inspect the `apps` entry and browser URL matching the specific schema and site you modified rather than another schema or sibling site. [Health response](../src/java/p/root/ControllerHealthStatus.java)

For the local blank template, run `node src/test/launcher/check-empty-publication.mjs` after committing the selected sources and preparing the schema. This acceptance test builds and publishes `empty_template.app` to the loopback Java host in the dev registry. It verifies the reported version and opens the published Home in Chromium. For an installation that requires sign-in, the test accepts a one-time browser bootstrap for the bundle origin through `TYPESER_TEST_AUTH_BOOTSTRAP`.


### Restoring a PostgreSQL logical backup

Stop application traffic to the target during restore. Restore roles and the database with the same schema name. PostgreSQL assigns new catalog identifiers during a logical restore. Run the following as the schema owner in the **restored database** before reconnecting the application. Substitute the published configuration schema.

```sql
BEGIN;
SET LOCAL search_path = demo_typeser, pg_catalog;
CALL a_refresh_restored_type_map();
COMMIT;
```

The procedure resolves published types, field positions, reference presentations, register functions and Dynamic Views against the restored catalog. It restores ownership of the platform's row-security query functions to `r1_runtime`. A missing or ambiguous catalog object aborts the transaction. For a backup made before this procedure shipped, install the runtime SQL file `1700-mode-conf-refresh-type.sql` from the matching update into the restored schema first. With an ordinary application account, verify a permitted read, a row hidden by its policy, a write rolled back in a transaction and a register-backed list.
