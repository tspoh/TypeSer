# TypeSer Philosophy

**What would you keep if you rebuilt your ERP?** Imagine a customer calls to ask why they still owe $100. A clerk exports two reports and matches rows in a spreadsheet. If you could start over, how would you help the clerk answer that call?

<a id="rea"></a>

## Reverse Engineer Anything

Mo Gawdat calls the idea of using AI to recreate familiar software [Reverse Engineer Anything (REA)](https://www.youtube.com/watch?v=3Dv3okOOO24&t=1361s). In his [general ledger example](https://www.youtube.com/watch?v=3Dv3okOOO24&t=1461s), he asks what it would take to close the books every hour. Later he suggests starting with [the job the software does](https://www.youtube.com/watch?v=3Dv3okOOO24&t=2442s). Which parts would you design differently today?

For the clerk, a small change would help. Make the invoices and payments available directly from the balance. Give a coding agent a sample statement and ask it to list the business rules it can infer. Then ask which decisions the example leaves open.

<a id="balance"></a>

## The $100 question

In the [Warehouse demo](warehouse-commerce.md), Northside Bakery bought oats twice, for $160 and $140, then paid $200. Everyone agrees on the $100 balance. Now the caller asks, **“Which invoice is still open?”**

| Warehouse demo | Possible alternative |
| --- | --- |
| **One customer balance** | **Oldest invoice first** |
| $160 + $140 − $200 = $100 | $160 − $160 = $0 and $140 − $40 = $100 |
| The payment reduces the total owed. The clerk can show all three documents. Neither invoice has an individual payment status. | The first invoice is paid in full. The clerk can point to the $100 still due on the second. |

Ask the clerk which answer customers need. If they need the second, add a way to record how much of each payment goes to each invoice. A test that checks only the $100 total would pass either way.

In Warehouse, posting a [`demo_sales_invoice`](../solutions.demo/demo_typeser/triggers/demo_sales_invoice$post-on_write.sql) records revenue and cost in `demo_sales` and increases the customer’s debt in `demo_settlement`. Posting a customer payment ([`demo_payment`](../solutions.demo/demo_typeser/triggers/demo_payment$post-on_write.sql)) reduces that debt. Gross profit stays at $136 because the two sales and their costs stay the same. Check [Customer balances](https://typeser.com/customer-balances?period=2025-01) and [Sales and gross profit](https://typeser.com/sales-profit?period=2025-01).

<a id="why-a-platform"></a>

## Why a platform when agents write code?

You choose how to apply a payment. A coding agent can draft the SQL. TypeSer gives every document a common way to update registers, keep the changes together and trace each movement back to its source.

Consider a correction. Yesterday’s receipt says ten units arrived, but the warehouse counted eight. What happens if the clerk posts the corrected receipt twice?

Warehouse checks whether later sales depend on the original cost. If the correction is allowed, the SQL handler replaces the receipt’s previous movements. PostgreSQL commits the receipt, movements and balances in one transaction. The receipt contributes eight units after either posting. If a posting fails, the last committed values stand. [Warehouse posting handler](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$post-on_write.sql)

<a id="ledger"></a>
<a id="more-than-crud"></a>
<a id="why-a-transactional-ledger-core"></a>
<a id="why-business-applications-need-more-than-crud"></a>

## How do you explain a balance?

A stock report might show 71 kg of oats in the North warehouse. The [stock ledger](warehouse-commerce.md) shows how North got there. It received 100 kg, sold 8 kg, transferred 20 kg to South and recorded a shortage of 1 kg. Both sides of the transfer lead back to the same document.

Try a correction in a local copy. Pick a receipt in an open period with no later movements for that item. Reduce one line by two units and repost. The balance should fall by two. Repost again and check that the balance stays at the corrected value. [Registers and queries](registers-and-queries.md)

<a id="postgres"></a>
<a id="why-rules-and-permissions-live-in-postgresql"></a>

## How different interfaces share business rules

In the Requests demo, the integration site’s `create_request` operation accepts a title, sets the status to **New**, and calls the same object writer as the staff form. Its `BeforeWrite` handler checks edit permission and assigns the current user as the requester on creation. Adding the API means mapping its inputs and outputs to the existing object. [Trace a request from the form to PostgreSQL](engineering-tour.md)

The team assigns each form, command, and type to the sites that use it. **Save Sites** generates a TypeScript projection for each site. Each React interface builds its own browser bundle. The SQL handlers run on the server, where PostgreSQL applies row-level security. Two staff members can open the same list and each see only their own requests. [Model and types](architecture.md)

<a id="primitives"></a>

## How the model changes on live data

The Warehouse SKU’s `kind$` field holds a typed reference to its item kind. To rename it to `item_kind$`, keep the field’s numeric code and update its uses in TypeScript and SQL. Regenerate the site projections and type-check them. **Save to PG** uses the stable code to match the field to its existing column and renames that column in place, preserving the stored UUIDs.

For a supported change that requires rebuilding a table, publication copies the existing rows into a shadow table, converts the values, and checks the constraints before switching tables. A conversion error or a constraint violation rolls back the transaction. A maintainer can test the change against representative data before publishing it. [Source and publication workflow](source-authoring.md#publish-a-model-change)

<a id="ax"></a>
<a id="how-developers-and-coding-agents-verify-a-change"></a>

## What the next developer or agent can verify

A maintainer can start in the Configurator, open the form’s TypeScript source, and follow a field binding to its model declaration. **Save to TS** writes Configurator edits back to source for review in Git. To check a change to the Requests policy, use two accounts and verify which records each can read and which edits the writer accepts. [Triggers and row-level security](sql-triggers-and-rls.md)

Record the reason for each decision alongside its test. In the bakery example, a future maintainer should know whether anyone needs a paid status for each invoice. The $100 balance alone cannot answer that question.

<a id="platform-cost"></a>

## What does the platform cost you?

Your application depends on TypeSer. The team needs to learn its metadata conventions, publication workflow, and runtime behavior. A conventional web framework can also share a write handler and use PostgreSQL row-level security. For a small CRUD application with a handful of tables and one interface, that may be the simpler choice.

The trade-off changes when several interfaces depend on the same records, a schema change has to preserve live data, and reports need to explain a balance. Site-specific types, stable field codes, and transactional registers give the team a common way to handle those requirements.

The ERP interface also uses the model. On the Warehouse Items list, select **Ingredient** as the item kind. Its **Shelf life** property becomes available as a column and a filter. Adding another property to that kind makes it available in the same list without a new database column. [Object characteristics](architecture.md#object-characteristics)

<a id="open-source"></a>

## Code and data ownership

The TypeSer core is licensed under Apache 2.0. Your application can keep its model, React forms, and SQL handlers in its own Git repository and use `typeser` as an npm dependency. You can develop a private application or publish an open-source configuration that other teams can run, fork, and adapt.

You can host the application and database on your own infrastructure. A SQL or BI client with the appropriate PostgreSQL permissions can query the data directly, including after a front end has been retired. [License](../LICENSE) · [Frequently asked questions](faq.md)
