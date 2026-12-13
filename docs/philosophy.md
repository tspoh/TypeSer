# TypeSer Philosophy

<a id="why-a-platform"></a>

## Why a platform when agents write code?

Suppose you ask a coding agent to add receipt corrections to a warehouse app. Yesterday’s receipt says ten units arrived, but the warehouse counted eight. What happens to stock if a clerk posts the corrected receipt twice?

The agent writes the same kind of SQL handler used in the Warehouse demo. For each receipt line, it supplies the item, warehouse, and quantity received. TypeSer replaces that receipt’s previous stock movements and commits the corrected document, movements, and balances in one PostgreSQL transaction. The corrected receipt contributes eight units, even if the clerk posts it twice. If a posting fails, the receipt and stock balance keep their last committed values. [Warehouse posting handler](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$post-on_write.sql)

A change to a portal has its own check. If the agent imports a staff-only type through the portal’s generated types, TypeScript reports the missing type. If the agent renames a field while keeping its numeric code, **Save to PG** can identify the existing column and preserve its data. [Site types and permissions](#postgres) · [Renaming a field on live data](#primitives)

<a id="postgres"></a>
<a id="why-rules-and-permissions-live-in-postgresql"></a>

## How different interfaces share business rules

In the Requests demo, the integration site’s `create_request` operation accepts a title, sets the status to **New**, and calls the same object writer as the staff form. Its `BeforeWrite` handler checks edit permission and assigns the current user as the requester on creation. Adding the API means mapping its inputs and outputs to the existing object. [Trace a request from the form to PostgreSQL](engineering-tour.md)

The team assigns each form, command, and type to the sites that use it. **Save Sites** generates a TypeScript projection for each site. Each React interface builds its own browser bundle. The SQL handlers run on the server, where PostgreSQL applies row-level security. Two staff members can open the same list and each see only their own requests. [Model and types](architecture.md)

<a id="ledger"></a>
<a id="more-than-crud"></a>
<a id="why-a-transactional-ledger-core"></a>

## Why business applications need more than CRUD

The stock report shows a balance for each item and warehouse. To explain how it got there, follow the register movements back to the receipts, issues, and transfers that produced them. A transfer has two movements for the same item. One reduces stock at the source warehouse and the other increases it at the destination.

To check the correction in a local Warehouse demo, note the stock balance for the item and warehouse on a receipt in an open period. Reduce one line by two units and repost. The balance should fall by two. Repost the same receipt again and check that the balance stays at the corrected value. [Registers and queries](registers-and-queries.md)

<a id="primitives"></a>

## How the model changes on live data

The Warehouse SKU’s `kind$` field holds a typed reference to its item kind. To rename it to `item_kind$`, keep the field’s numeric code and update its uses in TypeScript and SQL. Regenerate the site projections and type-check them. **Save to PG** uses the stable code to match the field to its existing column and renames that column in place, preserving the stored UUIDs.

For a supported change that requires rebuilding a table, publication copies the existing rows into a shadow table, converts the values, and checks the constraints before switching tables. A conversion error or a constraint violation rolls back the transaction. A maintainer can test the change against representative data before publishing it. [Source and publication workflow](source-authoring.md#publish-a-model-change)

<a id="ax"></a>
<a id="how-developers-and-coding-agents-verify-a-change"></a>

## What the next developer or agent can verify

A maintainer can start in the Configurator, open the form’s TypeScript source, and follow a field binding to its model declaration. **Save to TS** writes Configurator edits back to source for review in Git. To check a change to the Requests policy, use two accounts and verify which records each can read and which edits the writer accepts. [Triggers and row-level security](sql-triggers-and-rls.md)

The demo’s read policy shows which requests a user can see. To understand why the business chose that policy, a maintainer may still need a decision record or a conversation with the team.

<a id="platform-cost"></a>

## What does the platform cost you?

Your application depends on TypeSer. The team needs to learn its metadata conventions, publication workflow, and runtime behavior. A conventional web framework can also share a write handler and use PostgreSQL row-level security. For a small CRUD application with a handful of tables and one interface, that may be the simpler choice.

The trade-off changes when several interfaces depend on the same records, a schema change has to preserve live data, and reports need to explain a balance. Site-specific types, stable field codes, and transactional registers give the team a common way to handle those requirements.

The ERP interface also uses the model. On the Warehouse Items list, select **Ingredient** as the item kind. Its **Shelf life** property becomes available as a column and a filter. Adding another property to that kind makes it available in the same list without a new database column. [Object characteristics](architecture.md#object-characteristics)

<a id="open-source"></a>

## Code and data ownership

The TypeSer core is licensed under Apache 2.0. Your application can keep its model, React forms, and SQL handlers in its own Git repository and use `typeser` as an npm dependency. You can develop a private application or publish an open-source configuration that other teams can run, fork, and adapt.

You can host the application and database on your own infrastructure. A SQL or BI client with the appropriate PostgreSQL permissions can query the data directly, including after a front end has been retired. [License](../LICENSE) · [Frequently asked questions](faq.md)
