# TypeSer

**An open-source platform for building ERP and business applications with TypeScript and PostgreSQL.**

TypeSer builds a PostgreSQL schema and generates site-specific types from a shared TypeScript model. In the Warehouse demo, an ERP workspace and a web portal share inventory records and PostgreSQL row-level security policies. Reposting a corrected receipt replaces its earlier stock movements and updates balances in one transaction.

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) [![npm](https://img.shields.io/npm/v/typeser?label=npm)](https://www.npmjs.com/package/typeser) [![CI](https://github.com/tspoh/TypeSer/actions/workflows/ci.yml/badge.svg)](https://github.com/tspoh/TypeSer/actions/workflows/ci.yml)

[Website](https://typeser.com/) · [Live demo](https://typeser.com/home) · [Architecture](docs/architecture.md) · [Quick start](#quick-start) · [FAQ](docs/faq.md) · [Philosophy](docs/philosophy.md)

## Quick start

With Node.js 24 or later, run these commands to create your application and start it alongside the Warehouse demo.

~~~sh
npm create typeser my-app -- --with-demo
cd my-app
npm run dev
~~~

The initializer can reuse an installed JDK (21–26) and PostgreSQL (18 or later). On Windows x64 and Linux x64 or arm64, choose `install` to download project-local copies under `.local/toolchains/`. On macOS, you can install missing tools with Homebrew.

The Java host serves the application and handles calls to PostgreSQL. Open the application URL printed by `npm run dev`. In Windows PowerShell, use `npm.cmd` for the first command to preserve the arguments after `--`. [Build your first application](docs/getting-started.md)

## Try the demo

The online Warehouse demo is read-only. Run it locally to post documents or change the model. [ERP workspace](https://typeser.com/home) · [Warehouse Portal](https://warehouse.typeser.com/home) · [Current limitations](docs/limitations.md)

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

Showroom manages orders using its own TypeSer configuration. [Explore orders in Showroom](https://showroom.click/).

## Publish a model change

**Save to TS** writes Configurator edits to the TypeScript sources for review in Git. **Save Sites** generates the types, forms and commands available to each site, which is then type-checked and bundled separately with server SQL excluded.

**Save to PG** matches the new model to PostgreSQL by stable numeric type and field codes. Renames preserve table and column data in place. When a change requires a table rebuild, TypeSer copies and checks the existing rows in a shadow table before switching in one transaction. [Source and publication workflow](docs/source-authoring.md#run-from-node)

## Warehouse in three views

The ERP and portal screenshots show the same North warehouse balance for Rolled oats, 71 kg on hand against an 80 kg minimum. Receipt NTH000001 lists 100 kg of oats and 24 boxes of tea. Its print preview and Excel worksheet show two line items and preserve each quantity in its own unit.

![SKU stock with Rolled oats selected in the North warehouse](docs/images/sku-stock.webp)

| Warehouse Portal | Receipt print preview |
| --- | --- |
| ![Guest dashboard showing 71 kg of Rolled oats at North warehouse](solutions.demo/demo_typeser/app/public/assets/warehouse-portal-north.webp) | ![Receipt NTH000001 showing two line items, 100 kilograms of rolled oats and 24 boxes of black tea](docs/images/receipt-preview.webp) |

## Build an application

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

Created by [Mikhail Okhin](https://www.linkedin.com/in/mikhail-okhin-109129148/). Licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution notices.
