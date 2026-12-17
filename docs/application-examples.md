# Business applications and internal tools built with TypeSer

[TypeSer](https://github.com/tspoh/TypeSer) is an open-source platform for building custom business applications and internal tools with TypeScript and PostgreSQL. Start with the example closest to the rule you need to verify. A team handling requests might need a visibility check. An ERP may also need to trace a balance to the documents that changed it.

| What are you building? | Start with | Check the result |
| --- | --- | --- |
| An internal request tracker | [Requests](engineering-tour.md) in the bundled demo | Check who is recorded as the requester and which requests each user can read. |
| Inventory management with corrected receipts and moving-average costing | [Warehouse](warehouse-commerce.md), bundled with `typeser` | Repost a corrected receipt and check that stock changes only once. |
| Restaurant inventory, recipe costing and gross profit by dish | [TypeSer Restaurant](https://github.com/tspoh/TypeSer-restaurant), the separate [`@typeser/restaurant` package](https://www.npmjs.com/package/@typeser/restaurant) | Trace a drink to its ingredients and reconcile a batch after a return. |
| An ERP workspace and a portal with different permissions | [Warehouse Portal](demo.md#warehouse-portal) | Compare the records two users can read and change. |

## Follow a stock correction

In a writable Warehouse demo, start with an item with zero stock in an open period. Receive 10 units, correct the same receipt to 8, then post it again without changing it. Expect **10 → 8 → 8**. The [receipt handler](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$post-on_write.sql) replaces the movements for the document. [Registers and queries](registers-and-queries.md) explains how each movement points back to its recorder.

Try the correction before any dependent sales. Warehouse can [reject a backdated change](warehouse-commerce.md#backdated-edits-and-history-protection-strategy) to protect later costs. Decide how your application should handle that case.

## Follow a restaurant order

Open [TypeSer Restaurant](https://restaurant.typeser.com/home) as a guest. In **Production**, select **Flat white** and open the batch. Six drinks used $1.30 of coffee, $1.08 of milk and $0.01 of water. In **Sales**, the $28.50 sale less $2.39 in ingredients gives **$26.11 gross profit**.

For a batch made ahead of time, find **Syrniki with sour cream**. The kitchen prepared nine portions, shipped eight and accepted one unopened return before recording the issue. Seven sold, one written off and one still on hand account for all nine. [Sample transactions and roles](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/setup/README.md)

Use the links below to follow the rules in Restaurant v0.0.2. The example code is MIT-licensed. The TypeSer platform uses Apache 2.0.

| Question | Restaurant source | TypeSer guide |
| --- | --- | --- |
| How do I store a recipe with multiple ingredients? | [`rest_recipe` and its ingredient rows](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/md.tsx#L2475-L2535) | [Documents and row types](architecture.md#choose-a-type) |
| How does the kitchen scale quantities and expand nested recipes? | [`ingredientsFor`](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/shared-ui/stock.ts#L231-L237) and [`outputInputs`](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/shared-ui/basis.ts#L270-L289) | [Typed references](architecture.md#read-a-field-declaration) |
| Could a backdated recipe create a cycle on a later date? | [`rest_recipe_history` checks the active recipes](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/triggers/rest_post-on_write.sql#L1600-L1618) | [Periodic registers](registers-and-queries.md#periodic-register-slices-and-active) |
| Where does production cost enter the sales report? | [`rest_produce` writes output cost](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/triggers/rest_post-on_write.sql#L789-L806) and [the report combines sales, returns and costs](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/triggers/rest_report-custom_trigger.sql#L25-L49) | [Posting and movements](registers-and-queries.md) |
| How can two branches share data with different permissions? | [Access groups and grants](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/triggers/rest_access-on_configuration_pre_policies.sql#L30-L59) | [Row-level security](sql-triggers-and-rls.md#how-rls-drives-navigation-and-initial-list-access) |

## Start your own application

Choose one command with Node.js 24 or later. In Windows PowerShell use `npm.cmd` for the first command. The [interactive initializer](https://github.com/tspoh/TypeSer/tree/main/packages/create-typeser) configures a Java host and PostgreSQL. The **new** option creates a local database and publishes the initial configurations.

| New workspace | Command |
| --- | --- |
| Your application only | `npm create typeser my-app -- --no-demo` |
| With Warehouse | `npm create typeser my-app -- --with-demo` |

After either command, run `cd my-app` and `npm run dev`. Each configuration has its own schema. Edit your own sources in `solutions/<schema>/` or [register a writable copy](source-authoring.md#keep-a-configuration-portable).

For Restaurant, use the following commands once your registry serves `create-typeser` and `typeser` 2.0.14 and `@typeser/restaurant` 0.0.3. [Try local archives before publication](https://github.com/tspoh/TypeSer/blob/main/packages/create-typeser/README.md#try-the-unpublished-packages).

| Restaurant project | Command |
| --- | --- |
| Blank app with a read-only Restaurant example | `npm create typeser@2.0.14 explore -- --with=@typeser/restaurant@0.0.3` |
| Editable learning copy with The Quay | `npm create typeser@2.0.14 cafe -- --template=@typeser/restaurant@0.0.3` |
| Editable clean copy with starter references | `npm create typeser@2.0.14 shop -- --template=@typeser/restaurant@0.0.3 --clean` |

Enter the selected directory and run `npm run dev`. After setup, check the learning copy with `npm run verify -- --stage dataset,server`. In the clean copy, sign in as DBA1. The Quay and its preview accounts are absent.

## Give a coding agent a first task

> Read `typeser-apps.json` and identify my editable application. Trace one example above from the document to the report. Explain which rules belong to the example and which are supplied by TypeSer. Propose a small change in my application and one test that would catch double counting. Leave the database unchanged.

Start with [the TypeScript model](metadata-first-guide.md) and [the application save commands](source-authoring.md#run-from-node). Use `npm run typecheck` to check types. Verify the business result separately in a writable test application.
