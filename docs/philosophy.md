# TypeSer Philosophy

A team can keep its code, migrations, and tests in Git and still have to decide where a new interface should enforce an existing rule. TypeSer gives developers and coding agents a common application model and a standard path for writing business objects.

<a id="why-a-platform"></a>

## Why a platform when agents write code?

Your team starts with a form that staff use to submit requests. Five years later, when you add an API to an existing workflow, which rules do you have to implement again?

In the Requests demo, the integration site’s `create_request` operation accepts a title, sets the initial status to **New**, and calls the same object writer as the staff form.

The existing `BeforeWrite` handler checks edit permission and assigns the current user as the requester when the record is created. When someone reads the list, a PostgreSQL row-level security policy limits the results to that user’s own requests.

The developer or coding agent adding the API defines its inputs and outputs and maps them to the existing object. The ownership and permission checks stay in one place. [Trace a request from the form to PostgreSQL](engineering-tour.md)

<a id="postgres"></a>
<a id="why-rules-and-permissions-live-in-postgresql"></a>

## How different interfaces share business rules

The staff site needs a form with a status picker. The integration site needs a callable operation that returns the saved request. The team assigns each form, command, and type to the sites that use it. **Save Sites** generates a TypeScript projection for each site. Each React interface builds its own browser bundle, while the SQL handlers run on the server. [Model and types](architecture.md)

If the integration site imports a staff-only type through its own projection, TypeScript reports the missing type. Record access is a separate question. Two people can open the same list in the same browser bundle and see different requests because PostgreSQL evaluates the read policy for the current user.

<a id="ledger"></a>
<a id="more-than-crud"></a>
<a id="why-a-transactional-ledger-core"></a>

## Why business applications need more than CRUD

A receipt records what arrived. Posting it also changes what the business has on hand. In the Warehouse demo, the developer defines a stock movement for each receipt line, with an item, a warehouse, and a quantity. Each movement refers back to the document that produced it. The accumulation register maintains balances by item and warehouse.

Suppose a receipt in an open period recorded ten units and the correct quantity was eight. When someone reposts the corrected receipt, the posting handler supplies the new set of movements. TypeSer replaces the receipt’s previous movements and updates the balances in the same PostgreSQL transaction as the document write. The receipt now accounts for eight units. If the write fails, the previous receipt and balances remain in effect. [Registers and queries](registers-and-queries.md)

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

<a id="open-source"></a>

## Code and data ownership

The TypeSer core is licensed under Apache 2.0. Your application can keep its model, React forms, and SQL handlers in its own Git repository and use `typeser` as an npm dependency. You can develop a private application or publish an open-source configuration that other teams can run, fork, and adapt.

You can host the application and database on your own infrastructure. A SQL or BI client with the appropriate PostgreSQL permissions can query the data directly, including after a front end has been retired. [License](../LICENSE) · [Frequently asked questions](faq.md)
