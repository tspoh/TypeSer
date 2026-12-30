# Platform features

Open the [developer guide](https://typeser.com/demo-features) to browse six sections. Each working form has a **Guide & source** panel with an exercise, a source excerpt and the database or runtime guarantee it demonstrates. The warehouse links in the guide open the same mechanisms in a business workflow.

## Documents, registers & print

Follow a posted document into balances, turnovers, dated rates and a printable workbook.

| ERP need | Platform primitive | Live demo | Source |
| --- | --- | --- | --- |
| Inspect a posted warehouse document and reconcile its lines with an inventory workbook. | SpreadsheetDocument, print templates, QR and XLSX | [Print, spreadsheets & XLSX](https://typeser.com/feature-print) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_print.tsx) · [Implementation](../solutions.demo/demo_typeser/shared-ui/printing/warehouse-print.ts) |
| Compare January sales and gross profit by warehouse. Open the North profit bar and choose **Show details** to trace the $80 to the invoice. | Grouped bar chart, report variants and drill-down | [Interactive charts](https://typeser.com/sales-margin?skdVariant=WarehouseChart) | [Sales Margin](../solutions.demo/demo_typeser/reports/demo_sales_analysis.skd.json) |
| Record work against warehouse capacity, or price storage by effective day independently of a document. | Document posting, register OnWrite balance guard, turnover register, independent daily register and first/last slices | [Turnovers, slices & locks](https://typeser.com/features-work-turnovers) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_work_turnovers.tsx) · [Implementation](../solutions.demo/demo_typeser/shared-ui/work-features.tsx) |
| Query opening balance, receipts, expenses, net turnover and closing balance with a standard reporting period and list filter. | Compiled `BalanceAndTurnovers`, `IN (&list)`, dynamic periodicity and standard period picker | [Balance, turnovers & periods](https://typeser.com/feature-turnovers) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_stock_turnovers.tsx) |

## Lists, queries & AI views

Page through large lists, group records and turn an instruction into checked view settings.

| ERP need | Platform primitive | Live demo | Source |
| --- | --- | --- | --- |
| Keep a document journal in sync with the selected warehouse while large result sets are fetched in windows. | Paged dynamic views, composite keys and master-detail filtering | [Dynamic lists & 10k paging](https://typeser.com/feature-dashboard) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_dashboard.tsx) |
| Answer an inventory question by grouping, filtering and formatting the same live SKU list. | Dynamic list settings, grouping and conditional appearance | [Grouping, filters & appearance](https://typeser.com/feature-grouping) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_grouping.tsx) · [Implementation](../solutions.demo/demo_typeser/shared-ui/feature-list.tsx) |
| Turn a warehouse question into bounded settings on the SKU list and inspect what changed. | BeforeView, typed proposals and clarification state | [Text-to-View AI](https://typeser.com/feature-text-view) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_link_text_view.tsx) · [Implementation](../solutions.demo/demo_typeser/triggers/feature_text-before_view.sql) |

## Multi-site, MCP & real-time

Expose a warehouse portal, an MCP tool and a live notification from one configuration.

| ERP need | Platform primitive | Live demo | Source |
| --- | --- | --- | --- |
| Serve a managed ERP workspace, a branded portal and an MCP integration from one warehouse configuration. | Site membership, site projections and application context | [One model, three sites](https://typeser.com/feature-sites) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_sites.tsx) |
| Expose typed request creation and lookup to an MCP client and make repeated deliveries idempotent. | MCP tools, OAuth, request idempotency and embedded widgets | [MCP server, OAuth & widgets](https://typeser.com/feature-mcp) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_link_mcp.tsx) · [Implementation](../solutions.demo/demo_typeser/triggers/feature_import-custom_trigger.sql) |
| Follow a live notification to its recipient and distinguish the browser signal from a server diagnostic. | WebSocket delivery, event journal and idempotent inbound requests | [Real-time & event journal](https://typeser.com/feature-notifications) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_link_notifications.tsx) |

## Access, RLS & files

Compare two managers, inspect folder grants and open files owned by a document.

| ERP need | Platform primitive | Live demo | Source |
| --- | --- | --- | --- |
| See how a warehouse grant and a closed inventory period change what a user can open or edit. | Folder grants, PostgreSQL RLS and object capabilities | [RLS & live capabilities](https://typeser.com/feature-grant-paths) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_grant_paths.tsx) · [Implementation](../solutions.demo/demo_typeser/triggers/demo_stock_rules-on_configuration_pre_policies.sql) |

## Model, characteristics & PostgreSQL

Add a typed item property, inspect storage and reproduce a stale write.

| ERP need | Platform primitive | Live demo | Source |
| --- | --- | --- | --- |
| Give ingredients and finished goods different typed properties while keeping their catalog in one table. | Characteristic type plan, assignment catalog, independent value register and hierarchy | [SKU characteristics & hierarchy](https://typeser.com/feature-characteristics) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_characteristics.tsx) · [Implementation](../solutions.demo/demo_typeser/md.tsx) |
| Inspect the physical storage behind an SKU, reproduce a stale write and exercise pessimistic form edit locks. | Reference domains, query plans, settings, reference search, object versions and `LockDataForEdit` | [PostgreSQL storage, metadata & admin tools](https://typeser.com/feature-indexing) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_indexing.tsx) |

## Managed forms, UX & maps

Edit union values, react to a field change, use a shortcut and locate a warehouse on a map.

| ERP need | Platform primitive | Live demo | Source |
| --- | --- | --- | --- |
| Edit a sign-off, its inspection and the checklist step inside it. Accept or cancel at each level. | Typed unions, union choice policies, cascading table clear, prefix search, checklist tree and two-tier table cells | [Unions, choices & inline tables](https://typeser.com/feature-lists) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_ui_lists.tsx) |
| Use metadata to control length, numeric precision, dates, Markdown and required values on a form. | Bound scalar types, Markdown, input masks and validation | [Inputs, Markdown, masks & validation](https://typeser.com/feature-text) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_ui_text.tsx) |
| Edit a handoff note from two fields, select a release and a workstream, then edit their acceptance checks. | Two-way bindings, nested editable tables, keyboard shortcuts and floating forms | [Reactive forms, tabs & popups](https://typeser.com/feature-reactive) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_ui_reactive.tsx) |
| Use segmented radio switches, standard reporting periods, formatted captions, field hints, negative highlights, pinned columns, UUIDs and family unions. | Radio/tumbler, `sys_standard_period`, `FormattedString`, `fixing_in_table$`, `sys_uuid` and `sys_any_*_ref` | [ERP controls, periods & pinned columns](https://typeser.com/feature-erp-controls) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_erp_controls.tsx) |
| Let a dispatcher select the same visit from a marker or a list. | Map elements, geographic coordinates and markers | [Interactive map](https://typeser.com/feature-map) | [Form](../solutions.demo/demo_typeser/forms/demo_feat_link_map.tsx) |

## From source to a working application

- **Tokens and references.** Use the metadata class or field descriptor wherever an API expects a type or field. Class names in a minified JavaScript bundle are unsuitable identifiers. Keep assigned metadata and field codes stable when renaming a display label. A typed reference retains its target and GUID across serialization.
- **Metadata and materialization.** Declare fields, owners, predefined values and their dependencies in the class specification. Initialization resolves these declarations into runtime descriptors. Read them through `fields_$` and use typed paths for form bindings. A predefined record has a stable identity across publications.
- **Source authoring.** Keep a form's behavior in its authored TSX file. Save to TS reconciles the managed metadata blocks and preserves custom code. Source completion checks the authored class contract. The configurator tree exposes the same metadata to a person inspecting the model.
- **Site membership.** Declare the sites that use each form or object. Save Sites projects their dependencies and forms into the selected site's sources. Use a form's route and navigation setting independently. Register the intended schema and site together so requests reach the matching application.
- **Publishing.** Save to PG projects the model into database domains, tables, indexes, triggers and views. Keep the signature of an authored trigger consistent with its trigger type. Inspect the publication and indexes in the storage showcase. Use a separate local database to test a configuration change before applying it to shared data.
- **Persistence and access.** Carry the object version on update so an old editor cannot overwrite a later save. Use the object's typed identity for links and composite keys for flat rows without a single reference. Give server handlers and row policies responsibility for authorization. A form's visibility is a navigation choice.
