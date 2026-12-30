# TypeSer documentation

TypeSer is an open-source platform for building custom business applications and internal tools with TypeScript and PostgreSQL.

## Start here

[Choose a TypeSer example](application-examples.md) for request tracking, a shared portal, inventory management or recipe costing. Follow [a request from form to database](engineering-tour.md) or trace an ERP transaction in Warehouse or [TypeSer Restaurant](https://github.com/tspoh/TypeSer-restaurant).

[Build your first application](getting-started.md) · [Run in Docker](docker-dev.md) · [Metadata-first onboarding](metadata-first-guide.md) · [Explore the warehouse](demo.md) · [Warehouse trading and costing](warehouse-commerce.md) · [Frequently asked questions](faq.md) · [Current scope](limitations.md)

## Install the TypeSer skill for your coding agent

The optional [`typeser-erp` skill](../skills/typeser-erp/SKILL.md) helps your agent evaluate TypeSer, set up a project and verify changes. Run this command in your project directory.

```bash
npx skills add tspoh/TypeSer --skill typeser-erp
```

## Core platform

[Model and types](architecture.md) · [Configuration sources](source-authoring.md) · [Reactive forms](reactive-forms.md) · [SQL triggers and row-level security](sql-triggers-and-rls.md) · [Registers and dynamic queries](registers-and-queries.md) · [Dynamic list settings](dynamic-list-settings.md) · [Tables and hierarchy](table-and-hierarchy-forms.md) · [Printing and XLSX](spreadsheet-documents.md) · [Commands and shortcuts](commands-and-shortcuts.md) · [Platform utilities](platform-utilities.md)

[Open a link through the application manager](reactive-forms.md#open-a-link-through-the-application-manager) · [Where Java and PostgreSQL handle a request](architecture.md#runtime-boundaries)

## Integrations and multi-site applications

[Site projections, HTTP and MCP](integrations.md) · [Exchange plans and server API](exchange-plans.md) · [Exchange protocol](exchange-protocol.md) · [Interactive examples](demo-features.md) · [Engineering tour](engineering-tour.md)

## Operations and deployment

[Local development](operations.md) · [Production deployment](deployment.md) · [Release acceptance](release-acceptance.md) · [Design philosophy](philosophy.md)
