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

Open the checkout as a Maven project with a JDK that supports the project's Java 25 release. Start `p.App` with the Spring profile `dev` and the checkout root as its working directory. Java loads the registry and connection settings from this checkout. For a new Warehouse schema, wait for the registered DBA entry, then run `node scripts/typeser.mjs save-to-pg dev demo_typeser` once. [Java entry point](../src/java/p/App.java) · [Configuration publication](source-authoring.md#run-from-node)

In a terminal at the same root, preview the selected sites and then start them.

```powershell
npm run start-all -- --dry-run
npm run start-all
```

The first command lists the selected dev entries and their ports. The second launches their Vite servers. With the bundled registry, the Warehouse workspace opens on port 15321, its configurator on 15301 and sign-in on 15311. Stop the frontend runner in its terminal and the Java process in the IDE.

## Add a configuration

In a consumer project use the configuration directory created by the initializer. Change the files there and keep them in your application repository. To connect the packaged Warehouse sites without copying them, choose **Include the TypeSer demo (demo_typeser)?** during setup. For source layout and site registration see [First application](getting-started.md) and [Source authoring](source-authoring.md).

## Update your configuration

An application with the npm dependency receives platform updates by installing the next version of `typeser` in its own repository. It retains its configuration and Java modules. For a private application linked to the platform checkout, Vite reads edits through the local dependency. [Package updates](source-authoring.md#install-the-host-and-sql-from-the-same-package)

After updating the platform, restart the Java host. Regenerate sites when the form projections change. Apply changes to the model, SQL handlers or runtime SQL with an explicit Save to PG. Plan a migration before applying an incompatible storage change to data you need. Reopen a saved record to verify the result. [Publication steps](source-authoring.md#publish-a-model-change) · [Storage changes](limitations.md)

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Database bootstrap stops | Read the PostgreSQL error and check the login's schema permissions and its ability to assume `r1_runtime`. |
| Java reports a database mismatch | Compare the database in the selected environment with the JDBC URL in this checkout's `secrets/dev-secrets.json`. A valid existing settings file is reused. |
| A site port is occupied | Inspect the dev routes and stop the earlier launcher or IDE run that owns that port. |
| Save to PG or Save Sites is disabled | Finish **Save to TS** and reload a clean metadata tree before continuing. |

## Git revisions for a site publication

Commit the platform and the selected configuration before running `node scripts/typeser.mjs publish <environment> <application>`. You can keep configurations in the platform checkout or initialize a second repository at `solutions/` and exclude that directory from the parent checkout. Each configuration then belongs to the shared solutions repository.

Each published bundle includes `/.well-known/typeser-source-revision`. Its ASCII contents are the platform commit or, for a separate solutions repository, `<platform-commit>+<solutions-commit>`. The publisher checks the selected sources and their commits again before upload. The application's HTTP routing handles `/.well-known/` and can return 404 for this bundle file.

Verify a hosted release with `GET /api/health-status` on the environment's Java root. For each published site, look up its entry point ID under `apps`. A ready bundle has `ready: true`, matching `pg` and `jsPg`, and the released platform commit in `gitSha`. A separately versioned solution also has `solutionGitSha` after publication with both revisions. [Health response](../src/java/p/root/ControllerHealthStatus.java)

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
