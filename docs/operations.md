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

After updating the platform, restart the Java host. Regenerate sites when the form projections change. Apply changes to the model, SQL handlers or runtime SQL with an explicit Save to PG. Plan a migration before applying an incompatible storage change to data you need. Reopen a saved record to verify the result. [Publication steps](source-authoring.md#publish-a-model-change) · [Storage changes](limitations.md)

### Check obsolete Warehouse assets

The first 2.0.10 build of `demo_typeser.app` from a stock 2.0.7 or 2.0.8 build removes `dist/typeser-v2.css` and `dist/warehouse-links.js` when the complete legacy public asset set matches the original. If 2.0.9 already wrote `.local/typeser-dist-files.json`, later builds use that manifest. The two files may still be present in `dist` outside the manifest's ownership.

Before cleaning up an installation already built with 2.0.9, verify that each file is absent from the manifest's `files` and `shared` lists and that the current site has no references to it. In a temporary directory, run `npm pack typeser@2.0.7` or `npm pack typeser@2.0.8`, using the version that originally built the site. Extract the two files from `package/solutions.demo/demo_typeser/app/public/` in that archive. Compare each SHA-256 with its counterpart in `dist` using `Get-FileHash -Algorithm SHA256` in PowerShell or `sha256sum` on Linux. Remove only unreferenced files whose hashes match the original archive. Keep files with different contents or uncertain provenance.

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
