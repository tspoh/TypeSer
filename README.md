# TypeSer

**TypeScript + PostgreSQL ERP platform**

TypeSer builds ERP applications from typed TypeScript metadata. A field declared on a catalog can appear in a PostgreSQL schema, a filtered list and a reactive object form. Java serves the application and writes configuration sources during local development.

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) [![npm](https://img.shields.io/npm/v/typeser?label=npm)](https://www.npmjs.com/package/typeser) [![CI](https://github.com/tspoh/TypeSer/actions/workflows/ci.yml/badge.svg)](https://github.com/tspoh/TypeSer/actions/workflows/ci.yml)

The Rolled oats SKU belongs to the Pantry folder. Its `kind$` field is a `Ref<demo_sku_kind>` in TypeScript and a `demo_sku_kind$_ref` UUID domain in PostgreSQL.

[See the same SKU in the Configurator and in PostgreSQL](https://typeser.com/#example).

## Quick start

The initializer creates your application, sets up a local Java host and PostgreSQL database and can connect the Warehouse demo from the same platform package:

~~~sh
npm create typeser my-app -- --with-demo
cd my-app
npm run dev
~~~

The wizard offers a prebuilt Java host or a source build. Select `--java-host source` to compile the platform and your application’s Java classes with Maven Wrapper. For a local test, use `npm run pack:release` and `npm run pack:create`. For the prebuilt host also run `npm run pack:host`. Pass the platform archive with `--platform`. PowerShell users can invoke `npm.cmd` to preserve arguments after `--`. [Local archive instructions](packages/create-typeser/README.md) · [First application](docs/getting-started.md)

## Try the demo

[TypeSer live demo](https://typeser.com/home) · [Warehouse Portal](https://warehouse.typeser.com/home) · [Showroom, built on TypeSer](https://showroom.click/)

Open **Warehouse → Items (SKUs)** and compare Rolled oats and Black tea. The item kind selects each SKU’s characteristics. Under **Platform features**, fifteen working examples are grouped in six sections. Each includes a source-backed guide.

## Publish a model change

**Save to TS** writes Configurator edits to the TypeScript sources for review in Git. **Save Sites** generates the types, forms and commands available to each site, which is then type-checked and bundled separately with server SQL excluded.

**Save to PG** matches the new model to PostgreSQL by stable numeric type and field codes. Renames preserve table and column data in place. Structural changes copy and check existing rows in shadow tables before switching over in one transaction. [Source and publication workflow](docs/source-authoring.md#run-from-node)

## Warehouse in three views

The stock list shows the current balance and minimum for one warehouse. The portal presents the same data to a guest, with the visible warehouses determined by PostgreSQL. Printing receipt NTH000001 produces a worksheet with its two lines, quantities and QR code.

![SKU stock with Rolled oats selected in the North warehouse](docs/images/sku-stock.webp)

| Warehouse Portal | Receipt print preview |
| --- | --- |
| ![Guest warehouse dashboard with balances and minimums](docs/images/warehouse-portal.webp) | ![Receipt NTH000001 for 100 kilograms of rolled oats and 24 boxes of black tea](docs/images/receipt-preview.webp) |

## Build an application

An application owns its configuration, forms, registry and any Java extensions. Its `typeser` dependency supplies the platform TypeScript and Java sources, PostgreSQL scripts and two example configurations. The prebuilt host comes from `@typeser/java-host`. Start with `empty_template` for a blank Home or study `demo_typeser` for the warehouse ERP, branded portal and MCP integration. [Application package and Java modules](docs/source-authoring.md#install-the-platform-and-its-matching-java-host)

The Warehouse Portal presents the same inventory through a second interface. Switch between the West and East managers to see which receipts, transfers and stock minima PostgreSQL makes visible to each account. [Warehouse demo](docs/demo.md)

## Contribute to the platform

Clone or fork this repository and run the following checks at its root. The blank application's `file:../..` dependency links directly to the checkout. Vite reads both the platform and the application TypeScript as you edit them. [Contributor guide](CONTRIBUTING.md) · [Workspace layout](docs/source-authoring.md#three-ways-to-work-with-typeser)

```sh
npm ci
npm run typecheck --workspace=typeser-empty-template
```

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
