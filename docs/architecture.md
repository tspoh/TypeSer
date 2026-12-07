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

Use `md_document` for a business document. For rows stored inside the parent object, declare an `attr_table` or `attr_tree` field and a row type. Use a register when the rows need independent keys and queries. Before modeling unions or characteristics, check [Union and characteristic constraints](#union-and-characteristic-constraints). [Document type](../src/platform/metadata/metadata.ts) · [Table field](../src/platform/metadata/metadata.ts)

### Row types and Memory Objects ownership

TypeSer groups an `md_memory_object` in the Configurator tree by its class name:

- **Owner-scoped row types (`<owner>$<child>`):** Name a memory object used only inside one owner — such as a document's tabular section (`goods_receipt$lines`, `demo_stock_document$lines`) or a nested row type within that owner's scope — with the `<owner>$` prefix. It appears under that owner's **Memory Objects** node.
- **Top-level shared Memory Objects:** Keep a memory object shared across multiple owners or used as a standalone DTO (such as a `CustomTrigger` input or output) at the configuration root without an owner prefix.
- **Multiple nested tables under one owner:** When one document owns several related table sections or nested row types (for example, header → lines → sub-lines), each row type belongs to the same owner scope (`<document>$…`). Grouping several row types under one document is owner scoping, not a recursive tree.
- **Preserving identities on rename:** Renaming a memory object class to move it into or out of an owner scope preserves the class's numeric metadata `code$` and the codes of all its fields.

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

### String lengths and index budgets

On `md_string`, `length$: 0` declares an **unbounded** string (`text` storage). Because `0` is the default, **Save to TS** may omit `length$: 0` when serializing unbounded string types.

Separate short bounded presentation strings from full unbounded text:

- **Representation and search indexes** (`included_in_representation$`, `included_in_search_representation$`) build reference presentation and prefix/order lookup indexes. By default, catalogs include `description$` and documents include `code$` and `date$` in representation.
- **Field indexing** (`indexing$`: `sys_field_indexing.auto$`, `no$`, `yes$`, or `with_additional_ordering$`, published as `Auto`, `No`, `Yes`, `WithAdditionalOrdering`) controls ordinary column indexes and additional ordering by representation fields.
- **Index size budgets:** A table's representation index is limited to **`2400 bytes` / `32 keys`**, and additional ordering is limited to **`2400 bytes`** based on declared worst-case key bytes (not character count). Indexed strings must have `length$` between `1` and `1024`; unbounded strings (`length$ = 0`) cannot be indexed directly (except prefix-only branches in family unions).
- **String sizing formula:** Validation reserves **`16` bytes** for the final UUID tie-breaker plus **`length$ × 12 + 32` bytes** per string field (allowing up to 12 bytes per character for worst-case UTF-8 and Unicode case-fold expansion plus 32 bytes of key overhead):
  - `length$ = 250` → `16 + (250 × 12 + 32) = 3048 bytes > 2400` → rejected during save validation.
  - `length$ = 180` → `16 + (180 × 12 + 32) = 2208 bytes ≤ 2400` → passes validation (a single string representation field fits up to `196` characters under the 2400-byte budget, and less when combined with additional representation fields).
- **Recommended pattern:** Keep `description$` short and bounded (for example `100`–`180` characters) for lists, pickers and reference presentation, and store long text such as a full legal name or notes in a separate unbounded string field (`length$ = 0`, `indexing$: sys_field_indexing.no$`, excluded from representation).

## Reading and writing periodic information registers

A periodic independent register identifies a record by its dimensions and the period rounded to its configured calendar unit. `slice_last_$(at, filter)` and `slice_first_$(at, filter)` return sets. `get_last_$(at, dimensions)` and `get_first_$(at, dimensions)` retrieve a single record for a complete dimension key. Omit the time boundary to request the latest or earliest available value. The server can read the maintained slice when its visibility policy covers the caller and the filter uses dimensions. A condition on a resource inside `SliceLast(...)` filters history before selecting a record. Save to PG reports this distinction. Put the condition in the outer `WHERE` when it applies to the selected result.

Use `create_record_manager_$()` for a single record. On a filtered `create_record_set_$(filter)`, call `read_$()`, change rows with `add_$` or `delete_$`, then call `write_$()` to replace the matching set atomically. `write_$(false)` adds records and rejects duplicate keys. Changing the filter requires a new read. Following a concurrent modification, read again before retrying.

## Object characteristics

A warehouse operator can add a product property without adding a column. Each `demo_sku_property` definition selects a value type. A `demo_sku_kind_property` record assigns it to an item kind. The independent register `demo_sku_value` stores its value for a SKU. The SKU catalog's `characteristics_binding_$` connects the three.

Select Rolled oats to read its shelf life in days. Select Black tea to read its country of origin and organic certification. On the Items list, selecting an item kind makes its properties available as columns and filters. Pantry is a folder. Its item-only fields have SQL NULL in storage. [Characteristic exercise source](../solutions.demo/demo_typeser/forms/demo_feat_characteristics.tsx) · [Warehouse walkthrough](demo.md)

### Union and characteristic constraints

Check these model invariants before declaring unions or binding characteristics:

| Area | Constraint |
| --- | --- |
| Primitive slots in `md_union` / `md_scalar_ref_union` | At most **one** member per primitive family (`md_boolean`, `md_number`, `md_string`, `md_temporal`). Adding a second member from the same primitive family fails initialization with `duplicate union type`. Reference types (`md_persistent`) and `md_memory_object` allow multiple branches. |
| Qualified string types (`characteristic_string_types$`) | Declare multiple qualified `md_string` choices in `characteristic_string_types$` on an `md_scalar_ref_union` on top of one unrestricted `sys_string` (`length$ = 0`) string branch in `types$`. |
| Automatic binding (`characteristics_binding_$`) | Supported only on `md_catalog` and requires a stable positive integer `id$`. |
| Plan and register isolation | Each catalog with `characteristics_binding_$` must own a dedicated `md_characteristic_type_plan` and a dedicated `md_independent_info_register`. Reusing a plan or register across two catalogs is rejected during Save to PG. |
| Value register layout | Exactly **two dimensions** (`register_object$` referencing the owning catalog and `register_property$` referencing the plan) and **one resource** (`register_value$`, role `attr_scalar_ref_union` using the exact same union as `plan.fields_$.type$`). |
| `applicability_$` selectors and `choices_type$` | `object_kind$` must reference an `md_catalog`. The membership source must be a separate `md_catalog` or `md_independent_info_register`. Every `matches$` entry must reference the same `md_catalog` or `md_enum`, and in a membership register all selectors plus `membership_property$` must be its exact dimensions. `choices_type$` must be an `md_catalog` whose `owner$` is the plan and that belongs to the value union. |
| Stored assignment protection | Changing the value type on a characteristic definition is rejected while stored assignments exist (`Cannot change a characteristic type while assignments exist`). |

## Runtime boundaries

Each environment uses one Java host and one PostgreSQL database. Each configuration has its own schema. Java handles authentication, transport and local source writes. PostgreSQL executes controlled writes and row policies. A site's generated metadata determines what its UI can present. Database policies determine which records the current user may read or change. [Trace a request](engineering-tour.md)
