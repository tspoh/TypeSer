# Build your first application

Build a small receiving application. A receipt names a supplier. The same reference should appear in the document form and as a dedicated PostgreSQL domain.

## Start the workspace

Create a new workspace from npm with the following commands. To test an unpublished build, install the local archives as described in the [initializer guide](https://github.com/tspoh/TypeSer/tree/main/packages/create-typeser).

~~~sh
npm create typeser my-app -- --with-demo
cd my-app
npm run dev
~~~

Use `receiving` for the configuration name. Choose **new** for a project-managed cluster or **server** to create a database on your running local PostgreSQL service. In **server** mode enter an unused database name and the password for `postgres`. The wizard creates the application login and runs the first Save to PG for your configuration and the selected Warehouse demo. In a browser, open the Configurator URL printed by the launcher. Your editable sources live under `solutions/receiving/`. Warehouse has its own schema and ships in the platform dependency.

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
