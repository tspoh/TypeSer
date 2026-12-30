# TypeSer Philosophy

**What would you keep if you rebuilt your ERP?** A customer calls to ask why they still owe $100. A clerk exports two reports and matches rows in a spreadsheet. If you could start over, how would you help the clerk answer that call?

[Share the exercise with your AI coding agent](https://typeser.com/philosophy.html#agent-prompt). You can use it even if you’ve never written code.

<a id="rea"></a>

## Reverse Engineer Anything

Mo Gawdat calls the idea of using AI to recreate familiar software [Reverse Engineer Anything (REA)](https://www.youtube.com/watch?v=3Dv3okOOO24&t=1361s). In his [general ledger example](https://www.youtube.com/watch?v=3Dv3okOOO24&t=1461s), he asks what it would take to close the books every hour. Later he suggests starting with [the job the software does](https://www.youtube.com/watch?v=3Dv3okOOO24&t=2442s). Which parts would you design differently today?

For the clerk, a small change would help. Make the invoices and payments available directly from the balance. Give a coding agent a sample statement and ask it to list the business rules it can infer. Then ask which decisions the example leaves open.

<a id="business-logic-first"></a>

## Business logic first. Custom UI later.

A clerk notices that someone recorded a $200 payment as $20. **Who can correct it?** Suppose only supervisors can edit payments. With $300 in invoices, the clerk should see $280 due and be unable to change the payment. Once a supervisor corrects it, both should see $100 due.

With TypeSer you can test the calculation, validation rules and access permissions before writing custom UI code. Define your records and field types in [one TypeScript model](../solutions.demo/demo_typeser/md.tsx). TypeSer uses that model to create and migrate the PostgreSQL schema. When you open a list or a record without a custom form, TypeSer generates the form in React at runtime.

To try a generated form, [open a new shipping box](https://typeser.com/shipping-boxes?preview=new) in Warehouse. Compare the **Fragile** checkbox, the **Signature required** drop-down list and the **Insured** switch. All three store true or false. Each [field type](reactive-forms.md#boolean-fields-in-generated-forms) determines which control appears and how it behaves. Close the unsaved draft to see three sample boxes. Both the list and the record form are generated.

Once the rules work, watch the clerk take a call. If they keep switching between the balance and the invoices, put both on one screen. You can keep the generated forms for everything else.

<a id="balance"></a>

## The $100 question

The [customer statement](https://typeser.com/#statement) shows two invoices for $160 and $140. After a $200 payment, everyone agrees that $100 is still due. Now the caller asks, **“Which invoice is still open?”**

| Warehouse demo | Possible alternative |
| --- | --- |
| **One customer balance** | **Oldest invoice first** |
| $160 + $140 − $200 = $100 | $160 − $160 = $0 and $140 − $40 = $100 |
| The payment reduces the total owed. The clerk can show all three documents. Neither invoice has an individual payment status. | The first invoice is paid in full. The clerk can point to the $100 still due on the second. |

Ask the clerk which answer customers need. If they need the second, add a way to record how much of each payment goes to each invoice. A test that checks only the $100 total would pass either way.

Compare [the three transactions](https://typeser.com/customer-balances?period=2025-01&tab=1) with [the sales report](https://typeser.com/sales-profit?period=2025-01) in Warehouse. The payment brings the debt down from $300 to $100. Gross profit stays at $136 because the sales and their costs haven’t changed.

<a id="migration"></a>

## What would you move first?

Whether you’re rebuilding a SaaS workflow on an open-source stack or replacing a legacy ERP, start with one department and one decision. For the accounts team, that might be whether to send a payment reminder.

Keep recording payments in the current system. Give the team a month of sample invoices and payments in TypeSer with the original document numbers. Include a partial payment and a correction. Would the team send reminders to the same customers for the same amounts?

If the totals match but the reminders differ, check how each system allocates payments. Once the team can explain each difference, agree on a date to switch payment entry to the new system. Keep the old records available for reference. [Plan a pilot](https://typeser.com/build-your-own-erp.html#pilot)

<a id="why-a-platform"></a>

## Why a platform when agents write code?

You choose how to apply a payment. A coding agent can draft the SQL. What should happen if the payment saves but one of its ledger entries fails, or a later change renames a column on live data?

When a coding agent builds a 3D scene or a small game, it does not write a renderer or a physics engine from scratch. It defines objects and rules on top of an engine that already handles the underlying mechanics. Business applications have their own mechanics: live schema migrations, transactional document posting, inventory and settlement registers, access boundaries across interfaces, and default lists and forms.

TypeSer is an open-source platform for building custom business applications and internal tools with TypeScript and PostgreSQL. It separates that engine layer from your business layer. Your team and coding agent define entities, business rules, access policies and custom screens against one typed model instead of rebuilding database and ledger plumbing for every workflow.

Documents share one write path to update a ledger. PostgreSQL commits the document and its entries in one transaction. If a step fails, the previous values stand. [Follow a correction through the SQL and its tests](https://typeser.com/under-the-hood.html#receipt-posting)

<a id="ledger"></a>
<a id="more-than-crud"></a>
<a id="why-a-transactional-ledger-core"></a>
<a id="why-business-applications-need-more-than-crud"></a>

## How do you explain a balance?

Open [Customer balances by document](https://typeser.com/customer-balances?period=2025-01&tab=1) and find payment **PAY000002**. Each invoice adds to the debt. The payment reduces it. Each entry in the settlement ledger points back to the document that produced it.

To test the correction in a [local copy](https://typeser.com/#local-setup), use an account with permission to edit payments. Change PAY000002 to $20 and post it. The customer should owe $280. Restore the original $200 and post the same document twice. The balance should be **$100 after each posting**. The [payment handler](../solutions.demo/demo_typeser/triggers/demo_payment$post-on_write.sql) replaces the entry for that document each time.

<a id="postgres"></a>
<a id="why-rules-and-permissions-live-in-postgresql"></a>
<a id="how-different-interfaces-share-business-rules"></a>

## How forms, APIs and MCP tools share business rules

A customer asks for a copy of an invoice. A staff member can log the request in a form, or an assistant can submit it through a Model Context Protocol (MCP) tool. Who gets recorded as the requester?

The same [TypeScript model](../solutions.demo/demo_typeser/md.tsx) defines the records and the input and output types for custom APIs and MCP tools. In the Requests demo, [`create_request`](integrations.md) takes just a title. It returns the request ID, title, status and requester.

The tool and the staff form use the same [write path](engineering-tour.md). PostgreSQL checks edit permission, rejects a blank title and assigns the signed-in user as the requester. Row-level security limits each user’s list to their own requests. A user who loses edit permission can still read their requests.

<a id="primitives"></a>

## How the model changes on live data

The Warehouse SKU’s `kind$` field holds a typed reference to its item kind. To rename it to `item_kind$`, keep the field’s numeric code and update its uses in TypeScript and SQL. Regenerate the site projections and type-check them. **Save to PG** uses the stable code to match the field to its existing column and renames that column in place, preserving the stored UUIDs.

For a supported change that requires rebuilding a table, publication copies the existing rows into a shadow table, converts the values, and checks the constraints before switching tables. A conversion error or a constraint violation rolls back the transaction. A maintainer can test the change against representative data before publishing it. [Source and publication workflow](source-authoring.md#publish-a-model-change)

<a id="hosting"></a>

## What runs in production?

Your ERP and a warehouse portal can have different React interfaces and share the same PostgreSQL records. Each site gets its own build with the forms, commands and types it needs. A change to a shared validation rule takes effect for both sites when you publish it to the database.

Production requires PostgreSQL and Java. A single Java instance acts as the web server for the React UI and as a thin middle tier for authentication and request routing. It can serve multiple domains with several sites per domain. You can build applications with TypeScript and SQL without writing Java.

Independent applications can use separate schemas in one PostgreSQL database. With one Java host, you have a single service to patch and monitor. Supported schema changes require no restart. You can also add a domain without restarting Java if the running host reloads its routes on an existing port. [See the hosting diagram](https://typeser.com/under-the-hood.html#why-java) · [Hosting FAQ](faq.md#why-is-there-a-java-host)

<a id="ax"></a>
<a id="how-developers-and-coding-agents-verify-a-change"></a>

## What the next developer or agent can verify

Keep the decision and the test together. For the payment example, record who can correct an amount, what happens after a second posting and whether the business tracks each invoice separately. The next maintainer can check all three before changing a screen.

In the [visual Configurator](https://typeser.com/under-the-hood.html#configurator), a developer can trace a form field to its TypeScript declaration. **Save to TS** writes edits back to source for review in Git. A coding agent can read the whole configuration model in `md.tsx`, then follow the relevant custom form and [SQL rules](sql-triggers-and-rls.md) in their own files.

**Test a workflow before designing the screen**

> Read https://typeser.com/philosophy.html and ask me about one task I want to move to TypeSer.
>
> Use sample data to describe a normal case and a correction. Ask who can see the record and who can change it. Give me the expected result for each case and show me how to check it with generated forms before we design a custom screen.

<a id="platform-cost"></a>

## What does the platform cost you?

Your application depends on TypeSer. The team needs to learn its metadata conventions, publication workflow, and runtime behavior. A conventional web framework can also share a write handler and use PostgreSQL row-level security. For a small CRUD application with a handful of tables and one interface, that may be the simpler choice.

The trade-off changes when several interfaces depend on the same records, a schema change has to preserve live data, and reports need to explain a balance. Site-specific types, stable field codes, and transactional registers give the team a common way to handle those requirements.

The ERP interface also uses the model. On the Warehouse Items list, select **Ingredient** as the item kind. Its **Shelf life** property becomes available as a column and a filter. Adding another property to that kind makes it available in the same list without a new database column. [Object characteristics](architecture.md#object-characteristics)

<a id="open-source"></a>

## Code and data ownership

The TypeSer core is licensed under Apache 2.0. Your application can keep its model, React forms, and SQL handlers in its own Git repository and use `typeser` as an npm dependency. You can develop a private application or publish an open-source configuration that other teams can run, fork, and adapt.

You can host the application and database on your own infrastructure. A SQL or BI client with the appropriate PostgreSQL permissions can query the data directly, including after a front end has been retired. [License](../LICENSE) · [Frequently asked questions](faq.md)
