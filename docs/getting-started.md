# Build your first application

Build a small receiving application. A receipt names a supplier. The same reference should appear in the document form and as a dedicated PostgreSQL domain.

## Start the workspace

### Docker Compose

Follow [Run TypeSer in Docker](docker-dev.md) to run Node.js, Java and PostgreSQL in a Linux container. Open the [application Configurator](http://localhost:19501/?token=1) and continue at [Add suppliers and receipts](#add-suppliers-and-receipts). The configuration is named `my_app`. Run the later npm commands in the [container shell](docker-dev.md#edit-the-application).

### npm

Use Node.js 24 or later. In Windows PowerShell, use `npm.cmd` for the first command to preserve the arguments after `--`. The command below installs Warehouse with the released wizard.

~~~sh
npm create typeser my-app -- --with-demo
cd my-app
npm run dev
~~~

For an editable Restaurant project, use `npm create typeser@2.0.16 cafe -- --platform-version=2.0.14 --template=@typeser/restaurant@0.0.3` once your registry serves these versions. Restaurant 0.0.3 requires the explicit 2.0.14 platform pin. This creates a learning copy with The Quay. To start with DBA1 and starter references, change `cafe` to `shop` and add `--clean`. [Use local archives before publication](https://github.com/tspoh/TypeSer/blob/main/packages/create-typeser/README.md#try-the-unpublished-packages). The receiving tutorial continues with `my-app` and Warehouse.

The initializer can reuse an installed JDK (21–26) and PostgreSQL (18 or later). On Windows x64 and Linux x64 or arm64, choose `install` to download project-local copies under `.local/toolchains/`. On macOS, you can install missing tools with Homebrew. [Why Java?](faq.md#why-is-there-a-java-host)

Use `receiving` for the configuration name. Choose **new** for a project-managed cluster or **server** to create a database on your running local PostgreSQL service. In **server** mode enter an unused database name and the password for `postgres`. The wizard creates the application login and runs the first Save to PG for your configuration and the selected Warehouse demo. In a browser, open the Configurator URL printed by the launcher. Your editable sources live under `solutions/receiving/`. Warehouse has its own schema and ships in the platform dependency.

## Set up a cloned workspace

When moving an existing TypeSer application to another machine through Git, `/.local/` and `/secrets/` are not committed. Configure local JDK, PostgreSQL and secrets once with `--setup` before starting the development stack:

~~~sh
git clone <repo-url> my-app
cd my-app
npm create typeser . -- --setup
npm run dev
~~~

On Windows PowerShell use `npm.cmd create typeser . -- --setup` so `--setup` is forwarded after `--`. Setup works before or after `npm install` and preserves tracked project files. When setup installs dependencies, npm may create or update `package-lock.json`.

Setup reads the database name and development configurator schemas from `typeser-apps.json`. It reuses a valid `secrets/dev-secrets.json` for that database on a loopback host. Choose `existing` to check a prepared database. The `new` and `server` modes run the first **Save to PG** for each registered dev configurator schema and preserve the form sources, including Dynamic View fields.

After `--sources-only` or `npm install`, you can run `npm run typecheck` and `npm run build` before setup. Use a wizard whose `--help` mentions the build manifest. It accepts a missing `.local` or a directory containing only a verified `typeser-dist-files.json` for this project, including builds from 2.0.14. Keep the manifest and run interactive setup before `npm run dev`.

For other existing `.local` directories interactive setup skips with code 0 to preserve the contents. Inspect any unfinished setup. With `--json` or `--non-interactive`, a completed plan returns `skipped` without a connectivity check. Missing, unknown or busy state returns code 1 with the next step. [Initializer reference](https://github.com/tspoh/TypeSer/tree/main/packages/create-typeser#set-up-a-cloned-application)

## Add suppliers and receipts

1. In the configuration tree add a catalog named `supplier`. Give it the description **Suppliers**, enable its standard Description field, and include it on the application site. Use the generated object and list forms initially.
2. Add a document named `goods_receipt` on the same site. In **Fields** add `supplier$`. Select the **reference** role and the `supplier` catalog. Give it the caption **Supplier**. Keep the type and field codes issued by the Configurator when you rename captions.
3. Add an object form to the document, set it as the main object form and add an input bound to the supplier field. Leave the input kind on Auto. Open a supplier through the reference picker to check the binding. The complete declaration-and-form pair for a warehouse document is available in the [warehouse configuration](https://github.com/tspoh/TypeSer/tree/main/solutions.demo/demo_typeser).
4. Add a **Before write** trigger to the document and choose **Save to TS**. The generated `.sql` file supplies the procedure signature. Inside its `$$ … $$ LANGUAGE plpgsql;` body (keep the generated dollar-quote tag), read the candidate record and reject a missing supplier.

~~~sql
DECLARE
    receipt goods_receipt := a_write_temp_row(write_ctx.candidate_data_rel, NULL::goods_receipt);
BEGIN
    IF receipt.supplier$ IS NULL OR NOT EXISTS (SELECT FROM supplier WHERE ref$ = receipt.supplier$) THEN
        CALL a_log_error(result.msg, result.failed, 'Select a supplier before saving.');
        RETURN;
    END IF;
END;
~~~


## Publish and inspect

Save the Configurator draft to TypeScript before running source-based commands. The CLI reads saved files. In the project directory run the checks with the Java host still running.

~~~sh
npm run typecheck
npm run save:ts
npm run save:sites
npm run save:pg
~~~

Open the application, create a supplier, then choose it on a receipt and save. Try saving a second receipt with an empty Supplier to see the trigger message. In a SQL client connected to this development database, inspect the column even when the table is empty.

For Docker Compose, use `my_app.goods_receipt` in the query below. PostgreSQL runs inside the container.

~~~sql
SELECT a.attname, t.typname AS domain, b.typname AS base
FROM pg_attribute a
JOIN pg_type t ON t.oid = a.atttypid
JOIN pg_type b ON b.oid = t.typbasetype
WHERE a.attrelid = 'receiving.goods_receipt'::regclass
  AND a.attname = 'supplier$';
~~~

The result should name `supplier$_ref` and its UUID base. Add [read policies](sql-triggers-and-rls.md#how-rls-drives-navigation-and-initial-list-access) before giving users or visitors access to the catalog and documents.

## Start from TypeScript metadata

To author a configuration directly in TypeScript without opening the Configurator UI or writing custom forms, write triggers or demo data, follow [Metadata-first onboarding](metadata-first-guide.md). For the full list of public `typeser` and `typeser/*` imports, see [Package entry points](platform-utilities.md#package-entry-points).
