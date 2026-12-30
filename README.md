<a id="typeser"></a>**[TypeSer](https://typeser.com/)** · Open source · [![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) [![npm](https://img.shields.io/npm/v/typeser?label=npm)](https://www.npmjs.com/package/typeser) [![CI](https://github.com/tspoh/TypeSer/actions/workflows/ci.yml/badge.svg)](https://github.com/tspoh/TypeSer/actions/workflows/ci.yml)

# Build business apps and internal tools with TypeScript and PostgreSQL.

Build a custom ERP around your business processes.<br>
Rebuild SaaS applications on an open-source stack you control.<br>
[Modernize legacy systems one business process at a time.](#replace-legacy-software-at-your-own-pace)

**[Explore live demos](#applications-built-with-typeser)** · **[Run locally](#quick-start)** · **[Rebuild this with AI](https://typeser.com/#rea)**

## Business logic first. Custom UI later.

**From a single TypeScript model**, TypeSer creates and migrates the PostgreSQL schema and generates React list views and record forms at runtime. Each field type defines its default control and behavior.

**The same model defines your custom APIs and MCP tools**, including each operation’s input and output types.

You can build and test your business logic, validation rules and access permissions before writing a single line of UI code.

Multiple web applications can share the same data. **PostgreSQL** enforces business rules, validates data and controls read and write access.

Production requires PostgreSQL and Java. **Java** serves as a thin middle tier and the web server for the React UI. One instance handles authentication and request routing for multiple domains, each with several sites. No Java coding is required. [Hosting FAQ ↗](docs/faq.md#why-is-there-a-java-host)

> **[Try the generated forms](https://typeser.com/shipping-boxes?preview=new)** · **0 lines of custom UI code.**
>
> Compare the **Fragile** checkbox, **Signature required** drop-down list and **Insured** switch. All three are [Boolean fields](docs/reactive-forms.md#boolean-fields-in-generated-forms). Close the unsaved draft to see the three sample boxes. TypeSer generates both the list and the record form from the [same model](solutions.demo/demo_typeser/md.tsx).

[Architecture](docs/architecture.md) · [Trace a request](docs/engineering-tour.md) · [Philosophy](docs/philosophy.md) · [FAQ](docs/faq.md)

## Replace legacy software at your own pace

Start with one business process, department or branch. Move that work to TypeSer while the rest of your organization continues using existing applications.

Built-in **[data exchange plans](https://typeser.com/under-the-hood.html#exchange-plans)** track changes for each recipient and support two-way exchange between applications with different data models. You decide where each record can be edited and which changes each application receives.

Connect existing software through an adapter that implements TypeSer’s JSON exchange protocol. Retire legacy components one at a time or keep the applications working together indefinitely.

## Double-entry accounting

In the [Warehouse walkthrough](docs/warehouse-commerce.md#double-entry-accounting), trace a $160 invoice and its $80 inventory cost through the journal, income statement and balance sheet. Reconcile the ledger with inventory, sales, expenses and customer and supplier balances.

## Applications built with TypeSer

| Application | What you can try |
| --- | --- |
| [TypeSer Warehouse](https://typeser.com/home) | Explore the TypeSer feature showcase. See how [a single stock correction](docs/application-examples.md#follow-a-stock-correction) updates inventory in both the ERP and the [warehouse portal](https://warehouse.typeser.com/home). |
| [TypeSer Restaurant](https://restaurant.typeser.com/home) | In this pilot, [trace a batch](https://okhin.dev/restaurant-0.0.3.html) through a return and a write-off. See how stock and net sales differ, then check [gross profit per dish](https://restaurant.typeser.com/sales-profit). |
| [TypeSer creator’s portfolio](https://okhin.dev/) | See how Mikhail Okhin approaches phased ERP migrations. [Watch a guided AI tour](https://okhin.typeser.com/show-ai-preview?tour=ai&play=playing) that filters and groups orders without changing the records. |
| [Local Work](https://local-work.typeser.com/home) | [Find nearby workers](https://local-work.typeser.com/find-workers) and filter by service, language and experience. |

## Quick start

Choose [Docker Compose](#with-docker-compose) or [npm](#with-npm). Both let you edit your own application and post documents in the Warehouse demo.

### With Docker Compose

**From Git** — run in an empty directory.

~~~sh
git clone https://github.com/tspoh/TypeSer.git .
docker compose up -d --wait
~~~

**Docker Hub**

~~~sh
docker compose -f oci://docker.io/typeser/demo:latest up -d --wait
~~~

The first start can take a few minutes. When the command finishes, open each address in a browser tab.

~~~text
// Warehouse demo Configurator — saving is disabled
open browser http://localhost:19551/?token=1

// Warehouse demo
open browser http://localhost:19571/home?token=1
~~~

[Docker guide](docs/docker-dev.md) · [Choose a different demo with `TYPESER_DEMO_PACKAGE`](docs/docker-dev.md#choose-a-configuration) · [Port conflicts](docs/docker-dev.md#port-conflicts-and-local-access)

### With npm

Use Node.js 24 or later. In Windows PowerShell, use `npm.cmd` for the first command.

~~~sh
npm create typeser my-app -- --with-demo
cd my-app
npm run dev
~~~

Open the URLs printed by `npm run dev`. [Build your first application](docs/getting-started.md#npm) · [Set up a cloned workspace](docs/getting-started.md#set-up-a-cloned-workspace)

For [TypeSer Restaurant](https://github.com/tspoh/TypeSer-restaurant), `@typeser/restaurant` 0.0.3 requires `typeser` 2.0.14. Pin the platform when using `create-typeser` 2.0.19. Once your registry serves these versions, use `npm create typeser@2.0.19 explore -- --platform-version=2.0.14 --with=@typeser/restaurant@0.0.3` for a read-only example alongside your own app. To edit Restaurant, choose a [learning copy or a clean project](packages/create-typeser/README.md#choose-a-starting-point). [Try local archives before publication](packages/create-typeser/README.md#try-the-unpublished-packages).

## Try the demo

Explore the January 2025 trading scenario online without signing in. The public demo is read-only. Run it locally to post documents or test backdated edits. [ERP workspace](https://typeser.com/home) · [Warehouse Portal](https://warehouse.typeser.com/home) · [Trading & costing guide](docs/warehouse-commerce.md) · [Current limitations](docs/limitations.md)

For a larger dataset, choose **Warehouse → Initial setup → Load large pack** in your local demo. This adds 3,600 SKUs and 10,000 trading documents. Follow the **Sales and gross profit** link on that screen to see the first month of generated sales.

Open **Warehouse → Items (SKUs) → Pantry → Rolled oats**. The **Item kind** picker gets its catalog from this TypeScript declaration. The `$` suffix lets the production build shorten selected property names. TypeSer identifies the field by its numeric code. [Why field names end in a dollar sign](docs/faq.md#why-do-field-names-end-in-a-dollar-sign)

```ts
declare kind$: Ref<demo_sku_kind>
```

In PostgreSQL, the same column has the UUID domain `demo_sku_kind$_ref`. To inspect it on the Rolled oats row, run this query in your local demo.

```sql
SELECT pg_typeof(kind$)
FROM demo_typeser.demo_sku
WHERE predefined_name$ = 'oats$';
```

Compare Rolled oats with Black tea to see how the kind determines the available characteristics. The **Platform features** section has interactive examples with links to their source. [See the same SKU in the Configurator and in PostgreSQL](https://typeser.com/#example).

## Publish a model change

**Save to TS** writes Configurator edits to the TypeScript sources for review in Git. **Save Sites** generates the types, forms and commands available to each site, which is then type-checked and bundled separately with server SQL excluded.

**Save to PG** matches the new model to PostgreSQL by stable numeric type and field codes. Renames preserve table and column data in place. When a change requires a table rebuild, TypeSer copies and checks the existing rows in a shadow table before switching in one transaction. [Source and publication workflow](docs/source-authoring.md#run-from-node)

## Warehouse in three views

The ERP and portal views share the same North warehouse balance for Rolled oats — 71 kg on hand against an 80 kg minimum — alongside moving-average valuation (\$10.00/kg North, \$12.00/kg South, \$1,550.00 total inventory), counterparty settlements (\$100.00 receivable, \$760.00 payable), and a \$90.00 net Profit and loss report. Purchase receipt `NTH000001` lists 100 kg of oats at \$10.00 and 24 boxes of tea at \$25.00; its form, print preview, and Excel worksheet show 2 line items and \$1,600.00 USD without summing mixed units.

![SKU stock with Rolled oats selected in the North warehouse](docs/images/sku-stock.webp)

| Warehouse Portal | Receipt print preview |
| --- | --- |
| ![Guest dashboard showing 71 kg of Rolled oats at North warehouse](solutions.demo/demo_typeser/app/public/assets/warehouse-portal-north.webp) | ![Receipt NTH000001 showing two line items, 100 kilograms of rolled oats and 24 boxes of black tea](docs/images/receipt-preview.webp) |

## Build an application

Working with a coding agent? Share the [source examples](docs/application-examples.md) or install the optional [`typeser-erp` skill](skills/typeser-erp/SKILL.md) from your project directory.

```bash
npx skills add tspoh/TypeSer --skill typeser-erp
```

Ask your agent to trace one correction from the document to the balance before changing your application.

Keep your configuration, forms, registry, and any Java extensions in your own Git repository. You can keep that repository private or publish a configuration that other teams can run and adapt. Your application takes `typeser` as an npm dependency. The package supplies platform sources, PostgreSQL scripts, and two example configurations. The prebuilt host comes from `@typeser/java-host`. Start with the [blank template](solutions.demo/empty_template) or study the [Warehouse demo](solutions.demo/demo_typeser) for its ERP workspace, branded portal, and MCP integration. [Application package and Java modules](docs/source-authoring.md#install-the-platform-and-its-matching-java-host)

The Warehouse Portal presents the same inventory through a second interface. After signing in, compare the West and East manager views to see which receipts, transfers, and minimum stock levels PostgreSQL makes visible to each account. [Warehouse demo](docs/demo.md)

## Contribute to the platform

Clone or fork this repository and run the following checks at its root. The blank application's `file:../..` dependency links directly to the checkout. Vite reads both the platform and the application TypeScript as you edit them. [Contributor guide](CONTRIBUTING.md) · [Workspace layout](docs/source-authoring.md#three-ways-to-work-with-typeser)

```sh
npm ci
npm run typecheck --workspace=typeser-empty-template
```

To test unpublished packages, [build the local archives](CONTRIBUTING.md#build-and-verify-the-release-archive) and [run the initializer against them](packages/create-typeser/README.md#try-the-unpublished-packages).

| What you want to do | Start here |
| --- | --- |
| Understand why TypeSer exists in the age of coding agents | [Platform philosophy](docs/philosophy.md) |
| Follow the trading, moving-average costing and P&L scenario | [Warehouse trading and costing](docs/warehouse-commerce.md) |
| Choose types, declare fields and model relationships | [Model and types](docs/architecture.md) |
| Bind a control to a field or react to a change | [Reactive forms](docs/reactive-forms.md) |
| Compare references, classify metadata and write form actions | [Platform utilities](docs/platform-utilities.md) |
| Configure commands, shortcuts and permissions | [Configuration commands and shortcuts](docs/commands-and-shortcuts.md) |
| Configure filters, grouping and conditional appearance | [Dynamic list settings](docs/dynamic-list-settings.md) |
| Build spreadsheet documents and print forms | [Spreadsheet documents](docs/spreadsheet-documents.md) |
| Edit table rows and choose folders or items | [Table and hierarchy forms](docs/table-and-hierarchy-forms.md) |
| Edit a source file, regenerate sites and publish metadata | [Source blocks and publication](docs/source-authoring.md) |
| Follow one write from a form to a database rule | [Trace a request](docs/engineering-tour.md) |
| Run the sites from an IDE or attach your own configuration | [Local development](docs/operations.md) |
| Prepare and check an npm release | [Package and upgrade checks](CONTRIBUTING.md#prepare-the-npm-release) |

[Documentation index](docs/README.md) · [FAQ](docs/faq.md) · [Security policy](SECURITY.md) · [Changelog](CHANGELOG.md)

## License

Created by [Mikhail Okhin](https://www.linkedin.com/in/mikhail-okhin/). Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution notices.
