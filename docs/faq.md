# TypeSer FAQ

## What can I build with TypeSer?

TypeSer is an open-source platform for building custom business applications and internal tools with TypeScript and PostgreSQL. A team might start with a request tracker, define who can see and change each request, then add a customer portal. Other uses include CRM, project management, workflow automation and ERP. [Explore the examples](application-examples.md) or [start your own application](getting-started.md).

## Can I replace a legacy system in stages?

Yes. Start with one process and decide which application owns each type of record. For example, your existing system can collect requests while a TypeSer application handles approvals and sends decisions back.

[Data exchange plans](https://typeser.com/under-the-hood.html#exchange-plans) track changes for each recipient. You can map different table and field names between applications. Connecting an external system requires an adapter or native support for TypeSer’s JSON exchange protocol. You can move more processes later or keep both systems in use.

## Why is there a Java host?

**Sharing one Java host can lower hosting and maintenance costs.** In production, [TypeSer](https://typeser.com/), [TypeSer Restaurant](https://restaurant.typeser.com/home), [Showroom](https://okhin.typeser.com/home?demo=orders) and [Local Work](https://local-work.typeser.com/home) all run on the same Java instance. We avoid the memory overhead of a separate JVM for each site and have one long-running Java service to patch and monitor.

```mermaid
flowchart LR
    accTitle: How one Java host serves visitors across four applications
    accDescr: One Java process serves JavaScript bundles, HTML and CSS for all seven sites shown and connects to four application schemas in one PostgreSQL database.
    subgraph sites["Production origins (examples)"]
        workspace["typeser.com"]
        portal["warehouse.typeser.com"]
        auth["auth.typeser.com"]
        mcp["mcp.typeser.com"]
        cafe["restaurant.typeser.com"]
        showroomSite["okhin.typeser.com"]
        localWorkSite["local-work.typeser.com"]
    end
    host(["Java host (prod)<br/>Serves JS bundles,<br/>HTML and CSS"])
    subgraph db["One PostgreSQL database"]
        warehouse["Warehouse schema"]
        restaurant["Restaurant schema"]
        showroom["Showroom schema"]
        localWork["Local Work schema"]
    end
    workspace <--> host
    portal <--> host
    auth <--> host
    mcp <--> host
    cafe <--> host
    showroomSite <--> host
    localWorkSite <--> host
    host --> warehouse
    host --> restaurant
    host --> showroom
    host --> localWork
```

**The same Java process serves each site's JavaScript bundles, HTML, CSS and images.** It selects the published files for the requested origin. The browser runs the JavaScript. The host also authenticates sessions, verifies OAuth requests and passes calls to PostgreSQL, where business rules such as Warehouse stock calculations run.

**What changes when you update an application?** For TypeSer 2.0.14, we updated the Warehouse and Restaurant configurations and published five sites, including the [Warehouse workspace](https://typeser.com/home) and [Warehouse Portal](https://warehouse.typeser.com/home). We did this without rebuilding the JAR or restarting Java. The versions at showroom.click and local-work.net stayed unchanged.

The Java process running under `prod` serves visitors. During deployment we start a second process from the same JAR under `local_prod` and stop it when publishing finishes. **Both processes connect to the same production PostgreSQL database.**

The public host can keep running when you add a field to a receipt. [Save to PG](source-authoring.md#run-from-node) updates the schema and handles supported table restructuring in PostgreSQL. A site can be temporarily unavailable until you [publish its matching browser files](deployment.md).

**Can you add a domain without restarting Java?** Yes, if the running host reloads its routes on an existing port. The process that accepts a site publication reloads its own routes after the transaction commits. Publishing through `local_prod` does not refresh the routes of a separate `prod` process. New local ports require a restart.

**Where do you need Node.js, npm and Vite?** On your development machine or CI runner, npm installs dependencies and runs project scripts. During local development, Vite serves the browser code and reloads your changes. TypeSer’s Node.js CLI uses Vite to compile the configuration. When you [publish a site](operations.md#development-ports-origins-and-site-projections), the CLI runs a fresh Vite build for the target environment and uploads the files. Your CI/CD workflow can build and deploy on a separate machine after a push or merge to your release branch.

The production server needs Java and access to PostgreSQL. **It serves the published sites without Node.js, npm or Vite.**

You write forms in TypeScript and business rules in SQL. The initializer installs the [prebuilt JAR](source-authoring.md#install-the-platform-and-its-matching-java-host) from `@typeser/java-host` at the version specified by `typeser`. You can add a [JVM extension](source-authoring.md#add-a-java-module-to-an-application) if needed.

## Why do field names end in a dollar sign?

The production minifier can shorten selected JavaScript properties ending in `$`. In source, the form binding `destination$` and PostgreSQL column `destination$` share the same spelling. Follow it with a text search. The published numeric field code identifies the field in transport. [Model and types](architecture.md)

## How do I debug rules and measure RLS?

Inspect the typed rows in an ordinary SQL client, trace the posted document and check its movements. Run `EXPLAIN (ANALYZE, BUFFERS)` for representative read queries under the same principal and with the same warehouse and date bounds as the form. Inspect the rows the policies allow as well as the plan. The SKU report reads maintained register balances. A timing for one warehouse cannot predict latency for another access policy, data set or machine. [Triggers and RLS](sql-triggers-and-rls.md) · [Registers](registers-and-queries.md)

## Do I need a coding agent?

No. A developer can author and review the entire application using the TypeScript sources, SQL files and Configurator. Agents work on the same files and can run the same type, publication and database checks. MCP is an optional delivery site. [Platform philosophy](philosophy.md)

## How does it compare with other platforms?

| Stack | Where ledger rules come from | Data and access | UI and sites | License |
| --- | --- | --- | --- | --- |
| TypeSer | Document posting, movements and register totals in the platform | PostgreSQL domains and RLS | React forms and separately built site projections | Apache-2.0 core |
| AI app and site builders (ChatGPT Sites, Lovable, Bolt) | Generated application code or a connected service supplies the ledger and schema-change rules | Managed storage or a connected backend such as Supabase with PostgreSQL RLS | Prompt, preview and publish a hosted website, dashboard or app | Commercial hosted services with plan-specific quotas and terms |
| Next.js, an ORM and Supabase | Designed by the application | PostgreSQL with native RLS in Supabase | Sites and deployment boundaries designed by the team | Check the selected components |
| NocoBase | Applications and plugins supply the accounting model | Collections and access policies | Configurable interfaces and plugins | The project lists Apache-2.0 for the core |
| Directus | Application logic or extensions supply the ledger | Data platform and permissions over a SQL database | Data Studio and APIs for custom front ends | Version-specific Directus license |
| Frappe with ERPNext | ERPNext supplies stock and accounting ledgers | Document models and permissions | Desk, websites and application modules | MIT framework, GPLv3 ERPNext |
| Odoo | Stock and accounting applications | PostgreSQL with application record rules | Web client and website modules | LGPLv3 Community core, other editions/modules have their own terms |

These are different starting points for a warehouse. Evaluate a late correction to a posted receipt, its permissions and a second customer-facing site in the stack you intend to operate. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [NocoBase](https://github.com/nocobase/nocobase) · [Directus license](https://directus.com/license) · [Frappe](https://github.com/frappe/frappe) · [ERPNext](https://github.com/frappe/erpnext) · [Odoo Community license](https://github.com/odoo/odoo/blob/19.0/LICENSE)

## How does TypeSer relate to AI site builders like ChatGPT Sites?

A hosted builder is a practical way to put a dashboard in front of its users and revise it from their feedback. The backend choices differ. ChatGPT Sites provides managed storage and supports visitors’ existing permissions on connected apps. Lovable and Bolt can connect to Supabase, where a team can enforce access in PostgreSQL policies. [ChatGPT Sites](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites) · [Lovable and Supabase](https://docs.lovable.dev/integrations/supabase) · [Bolt and Supabase](https://support.bolt.new/integrations/supabase)

Consider what happens when two people issue the same stock or correct yesterday’s receipt. TypeSer provides posting, register movements and maintained totals within a PostgreSQL transaction. Save to PG uses stable codes to carry data across renames and checks a shadow copy before a structural rebuild. The back office, portals and typed MCP tools share the database’s access policies. A ChatGPT client can use those tools and display an MCP widget while your team operates the database and keeps its application source. The platform core is licensed under Apache 2.0. [Registers](registers-and-queries.md) · [Source and publication](source-authoring.md#run-from-node) · [Integration demo](https://mcp.typeser.com/)

## What scale can I verify?

The large Warehouse pack creates 3,600 SKUs, 10,000 movement documents and 6,300 minimum-stock documents. Its register checks reconcile the posted lines against the stored movements.

In local checks of the TypeSer 2.0.10 candidate, the initial JavaScript and CSS measured 307,911 bytes for the blank app and 402,124 bytes for the Warehouse workspace after gzip compression. The runtime suite ran 5,065 assertions across 21 fixtures. [Release measurements and checks](release-acceptance.md)

On PostgreSQL 18.6, one guest query for current North warehouse balances read 3,507 rows from `demo_sku_stock$balance` in 4.23 ms. The plan used a bitmap heap scan with 663 shared-buffer hits and 317 reads. That measurement covers the database balance read. The stock form also reads minimums, builds a hierarchy and renders it in the browser.

Current gaps include a general report designer and ready-to-deploy industry configurations. [Limitations](limitations.md)
