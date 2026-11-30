# Model and types

A TypeSer configuration starts with one `md_metadata` root. Its `children$` list contains the class tokens that make up the application. Each class declares its TypeScript shape and a `spec_$` describing the metadata the platform needs at runtime. Materialization registers the classes and resolves their references. Save to PG uses the model to build database types, tables and rules. Forms and queries use the same fields. [Empty root](../solutions.demo/empty_template/md.tsx) · [Demo model](../solutions.demo/demo_typeser/md.tsx)

## Choose a type

| Need | Type | Example in demo |
| --- | --- | --- |
| A named scalar with editing or storage rules | `md_string`, `md_number` or `md_temporal` | `demo_field_short_text` limits input to 12 characters |
| A persistent object with its own identity | `md_catalog` | `demo_warehouse` and `demo_sku` |
| A closed set of named options | `md_enum` | `demo_stock_kind` distinguishes receipts, expenses, transfers, audits and minimum stock levels |
| A typed message or operation input | `md_memory_object` | `mcp_create_request_input` carries a request title |
| A value identified by dimensions, optionally with calendar history | `md_independent_info_register` | `demo_sku_value` stores one value per SKU and property. The daily `demo_feat_tariff` stores a rate per warehouse and day. A calendar register adds `period$` to its key and supports first and last slices at a given time. |
| A field that can hold one of several value types | A named union, such as `md_scalar_ref_union` | `demo_field_value` admits string, integer and Boolean values |

Use `md_document` for a business document. For rows stored inside the parent object, declare an `attr_table` or `attr_tree` field and a row type. Use a register when the rows need independent keys and queries. [Document type](../src/platform/metadata/metadata.ts) · [Table field](../src/platform/metadata/metadata.ts)

## Read a field declaration

The warehouse document declares `warehouse$: Ref<demo_warehouse>`. Its `spec_$.instanceFields$` entry gives the field the role `attr_ref`, the target class and a stable field code. The picker returns a warehouse reference. The document's write handler checks the chosen warehouse and the document date before accepting a change. [Warehouse model](../solutions.demo/demo_typeser/md.tsx) · [Document write rule](../solutions.demo/demo_typeser/triggers/demo_stock_document$prepare-before_write.sql)

Use `attr_scalar` for a scalar field, `attr_ref` for a typed reference and `attr_standard` when configuring a platform field such as `description$`, `owner$` or `parent$`. `owner$` identifies the owning record. `parent$` expresses hierarchy within it. A reference carries a stable identity even when its caption changes.

| Specification member | What it declares |
| --- | --- |
| `staticFieldValues$` | Type settings such as a caption, route, site membership or maximum string length |
| `instanceFields$` | The roles and types of fields on each instance |
| `children$` | Structural members, such as the classes under the configuration root |
| `values$` | Predefined instances, such as North warehouse or the Goods receipt document kind |
| `types$` | The member classes admitted by a union |

Keep existing type and field codes and predefined references stable when renaming a caption or moving a class. Published rows and saved settings use these identities.

A catalog’s standard `owner$` can use any referenceable type, including a document or an enumeration, or a named `md_ref_union`. Declare a single owner as `Ref<Owner>` and a union owner as `RU<typeof OwnerUnion>`. The attachment catalog uses a union of warehouse documents and SKUs. The stored UUID identifies the chosen type when the object is reopened. [Warehouse template model](../solutions.demo/demo_typeser/md.tsx)

## Reading and writing periodic information registers

A periodic independent register identifies a record by its dimensions and the period rounded to its configured calendar unit. `slice_last_$(at, filter)` and `slice_first_$(at, filter)` return sets. `get_last_$(at, dimensions)` and `get_first_$(at, dimensions)` retrieve a single record for a complete dimension key. Omit the time boundary to request the latest or earliest available value. The server can read the maintained slice when its visibility policy covers the caller and the filter uses dimensions. A condition on a resource inside `SliceLast(...)` filters history before selecting a record. Save to PG reports this distinction. Put the condition in the outer `WHERE` when it applies to the selected result.

Use `create_record_manager_$()` for a single record. On a filtered `create_record_set_$(filter)`, call `read_$()`, change rows with `add_$` or `delete_$`, then call `write_$()` to replace the matching set atomically. `write_$(false)` adds records and rejects duplicate keys. Changing the filter requires a new read. Following a concurrent modification, read again before retrying.

## Object characteristics

A warehouse operator can add a product property without adding a column. Each `demo_sku_property` definition selects a value type. A `demo_sku_kind_property` record assigns it to an item kind. The independent register `demo_sku_value` stores its value for a SKU. The SKU catalog's `characteristics_binding_$` connects the three.

Select Rolled oats to read its shelf life in days. Select Black tea to read its country of origin and organic certification. On the Items list, selecting an item kind makes its properties available as columns and filters. Pantry is a folder. Its item-only fields have SQL NULL in storage. [Characteristic exercise source](../solutions.demo/demo_typeser/forms/demo_feat_characteristics.tsx) · [Warehouse walkthrough](demo.md)

## Runtime boundaries

Each environment uses one Java host and one PostgreSQL database. Each configuration has its own schema. Java handles authentication, transport and local source writes. PostgreSQL executes controlled writes and row policies. A site's generated metadata determines what its UI can present. Database policies determine which records the current user may read or change. [Trace a request](engineering-tour.md)
