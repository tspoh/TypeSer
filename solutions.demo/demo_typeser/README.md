# Warehouse · TypeSer reference application

`demo_typeser` is the Warehouse ERP configuration bundled with [TypeSer](../../README.md). It demonstrates how to build several application interfaces over a single TypeScript domain model and PostgreSQL schema.

The configuration implements purchasing, sales, inventory transfers, stock counts, moving-average costing and counterparty settlements. The ERP workspace, warehouse portal and MCP integration share the same transactional data and server-side business rules.

## Architecture

The canonical model declares document types, registers, forms, site membership and SQL handler bindings. Two generation steps consume this model.

- **Save Sites** generates a separate TypeScript projection for each site. A projection contains the types, forms and commands available to that site. Each browser bundle excludes server-side SQL.
- **Save to PG** publishes the database schema, procedures and row-level security policies to PostgreSQL. Stable numeric type and field codes preserve object identity across renames.

PostgreSQL executes document validation and posting in the same transaction as the document write. Register entries reference their originating document, allowing the posting logic to replace its movements on correction. Row-level security controls record visibility independently of the forms and commands exposed by each site.

## Source layout

| Path | Responsibility |
| --- | --- |
| [md.tsx](md.tsx) | Configuration root, domain types, site definitions and handler registrations |
| [md-forms.tsx](md-forms.tsx) and [forms/](forms/) | Form registry, field bindings, commands and interaction logic |
| [triggers/](triggers/) | PostgreSQL validation, posting, queries and access policies |
| [dba/](dba/main.tsx) | Configurator entry point that loads the canonical sources |
| [app/](app/main.tsx) | Internal ERP workspace |
| [warehouse/](warehouse/main.tsx) | Warehouse portal |
| [shared-ui/integration/](shared-ui/integration/main.tsx) | Integration site and MCP entry point |
| [sites/](sites/) | Generated projections for `app$`, `warehouse$` and `integration$` |

Edit the canonical sources and regenerate the site projections. The [application registry](../../common-resources/typeser-demo-apps.json) maps the configuration and sites to their source directories.

[Platform architecture](../../docs/architecture.md) · [Source and publication workflow](../../docs/source-authoring.md) · [Registers and queries](../../docs/registers-and-queries.md)
