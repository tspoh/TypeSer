# Registers and queries

| Metadata type | Stored history | Read it when |
| --- | --- | --- |
| `md_accumulation_register` | Signed movements by recorder and dimension, with maintained balances | A receipt increases stock and an expense decreases it. Use Balance for current or historical stock. |
| `md_turnover_register` | Activity by period and dimension | Bucket work hours by day or month with Turnovers. |
| `md_info_register` | Values recorded by a document, optionally periodic | Find the last service target in force or the next change with SliceLast or SliceFirst. |
| `md_independent_info_register` | Records keyed by dimensions and period without a posting document | Maintain one independently editable tariff per warehouse and day. |
| `md_accounting_register` | Journal entries with accounts, amounts and optional analytical dimensions | Reconcile opening balances, debits, credits and closing balances in a [trial balance](warehouse-commerce.md#double-entry-accounting). |

The standard `recorder$` field accepts a concrete document or a named `md_ref_union` made entirely of concrete documents. Each movement belongs to one nonempty document reference. In a PL/pgSQL posting hook, assign `movement.recorder$ := entry.ref$::uuid;` so the register's domain checks the document type. At the same millisecond, document boundaries compare the full UUID in PostgreSQL B-tree order.

Each application site that includes a register with a recorder union must also include the union and every document type in it. This rule applies even when a document type has no movements yet.

In a document's On write hook construct a typed array of movements and call `a_call_save_register_set(ctx, result, entry.ref$, movements, 'replace')`. Reposting replaces the old movements, including removed lines. Check `result.failed` before continuing. The register and its totals commit with the recorder. The [work entry posting example](https://github.com/tspoh/TypeSer/blob/main/solutions.demo/demo_typeser/triggers/demo_feat_work_entry%24post-on_write.sql) covers information, accumulation and turnover registers.

Independent information registers and recorder-owned information, accumulation, turnover and accounting registers support `BeforeWrite` and `OnWrite`. A shared subscription can serve several registers. BeforeWrite can replace the candidate array. OnWrite sees the affected rows and updated totals. A refusal rolls back the entire write. [Register write handlers and migration](sql-triggers-and-rls.md#register-write-handlers)

## Document movement sets

A posting handler can pass a typed register array to `CALL a_document_set_records(write_ctx, movements, true, true)`. An empty array requests replacement with no movements. To write the selected sets inside the handler, call `a_write_document_sets(ctx, result, write_ctx)` and return immediately if `result.failed`. A successful write updates the local records and clears their selection and modification flags. The automatic write at the end follows the published register order and document write policy.

The collection is local to the posting call. Use the helpers to change it and `unnest(write_ctx.sets)` to inspect its records and flags. Undo posting has no collection. Existing SQL that reads `write_ctx.sets_rel` must migrate to the array. Totals, slices and exchange changes remain part of the transaction.

## Accounting registers

Define a hierarchical chart of accounts (`md_chart_of_accounts`) and link it to the register. Accounting flags determine which fields apply to each account. For analytical dimensions, assign the permitted kinds in the account’s `ext_dimension_types$` rows. The kind determines which member of the typed union can hold the value.

With correspondence enabled, one entry carries both the debit and credit accounts. Without it, use separate debit and credit lines. In a posting handler, read, replace or append the recorder’s set within the document transaction. Accounting entries can refer to a document that has not arrived yet. The recorder must still be a nonempty reference of an allowed document type. Other register families keep their existing document checks.

Use `Balance` for a point in time, `Turnovers` for activity and `BalanceAndTurnovers` for a reconciliation over a period. `DrCrTurnovers` requires correspondence. `RecordsWithExtDimensions` returns the entries with their analytical values. The calculated period range controls stored monthly totals. Current totals have a separate switch.

When every authorized reader may see every row, the chart and the register can each declare a single permissive `SELECT` policy with `USING (true)`. Save to PG verifies both grants. For this configuration, plain `SELECT` and `SELECT ALLOWED` return the same data. Both honor explicit filters, including an organization filter. Keep [scoped policies](sql-triggers-and-rls.md#choosing-a-read-predicate-for-a-list) wherever visibility differs by user.

## Register queries

A virtual register query takes its own dimension filters and date boundary. Push a selected warehouse into the Balance arguments. Filtering the final list alone can calculate totals for many warehouses unnecessarily. Decide whether the boundary includes the end timestamp. In the training example January 15 lies between two service targets. [Warehouse work ledger](https://typeser.com/features-work-turnovers)

Use `md_dynamic_view` for a model-backed list. Give each row a stable identity in `key_fields$`. Set `custom_query$: true` in every build. Declare the SQL in `query_text$` under `__IS_DEV__` and bind typed parameters from the form. The published site sends the view identity and parameter values. Its server executes the registered query under the current user's access rules. [SKU stock form](https://github.com/tspoh/TypeSer/blob/main/solutions.demo/demo_typeser/forms/demo_stock_report.tsx) · [List settings](dynamic-list-settings.md)

## Monthly balances

An accumulation register starts with current totals enabled and no monthly totals. The database owner can set a calculation range in the published configuration schema. The following psql example calculates monthly balances through April, including the opening on May 1. Replace `stock` with the published register name.

```sql
SELECT id AS register_id FROM a_type_map
WHERE type_name = 'stock' AND t_typ = 't' AND typ = 'md_accumulation_register'
\gset
CALL a_set_register_balance_totals(:'register_id', timestamp '2025-04-15');
SELECT first_period, last_period, use_present, use_totals
FROM a_register_balance_options WHERE type_id = :'register_id';
```

The optional third argument selects the first opening month. It requires a maximum. The last opening is the start of the month following the maximum. The first opening can equal the last. For example, a February maximum and a March minimum keep just the March 1 opening. Pass null for both dates to remove monthly totals.

The fourth argument controls current totals and the fifth controls use of totals. Both default to true. To suspend totals, keep the range and current flag and set the fifth argument to false. Balance requests then raise `Use of totals disabled`. Re-enabling totals incorporates changes made during the suspension. If publication replaced the register or its balance table while totals were suspended, re-enabling rebuilds the full range. For a full rebuild with totals enabled, call `a_recalculate_balance_periods(:'register_id')`. Run administration outside busy posting periods because it locks the register against concurrent writes.

Each opening contains the signed active movements strictly before that month. Posting, reposting and cancellation update affected later openings and current totals in the movement transaction. A missing key at a calculated opening has zero balance. Monthly turnovers measure activity within a month and remain separate.

A cancellation can leave a row in `$balance` with all resources equal to zero. A full recalculation removes these rows. `Balance` omits them from its result, and `BalanceAndTurnovers` omits them from its opening balances. A row with any nonzero resource remains visible. For example, a February receipt of 8 and a March expense of 8 give an empty April opening for that key. A query for March 2 still returns 8 if the expense occurred later in March.

An ordinary date excludes movements at that instant. A query at the start of a calculated month can use its opening directly. Within the month, Balance subtracts movements from the requested boundary up to the next calculated opening. Beyond the calculated range it works back from current totals. When current totals are off, it adds movements from the last calculated opening. A query before the first available opening can sum the visible history. A boundary that includes a movement or specifies a recorder preserves that position. Timestamps have millisecond precision.

The opening of `BalanceAndTurnovers` follows the same rules. If a movement access policy cannot be applied identically to totals, the query computes balances from movements visible to the caller.

### Recalculate totals

In the gear menu, choose **Service → Recalculate totals** or **All functions → Standard → Recalculate totals**. Sign in as an administrator with write access under your own account. The command requires the [Recalculate totals permission](commands-and-shortcuts.md#system-menu) and access to an accumulation register on the site.

1. Check **Monthly openings** and **Current totals**. Both ends of the range are opening months. **Through 2025-05** means the last opening is May 1 and no lower limit is set. **None** means the register has no calculated months.
2. Select one or more registers, or choose **Select all**. The list includes registers with totals enabled and at least one configured kind of balance.
3. Choose **Recalculate** and confirm the register names. Posting to a selected register may wait while the operation runs.

The server rebuilds the selected registers from all active movements in one transaction. If a register fails, the entire selection rolls back. Recalculation preserves the settings and removes all-zero balances. A register with current totals only keeps that setting. The database owner can [configure monthly balances](#monthly-balances) separately.

Without a lower limit, monthly recalculation starts with the earliest recorded movement. An old inactive movement can increase the time spent processing empty months. It contributes no amount to any balance.

## Turnovers and balances over an interval

A stock register exposes `Turnovers(begin, end, periodicity, condition)` and `BalanceAndTurnovers(begin, end, periodicity, method, condition)`. For each resource, the latter returns opening balance, receipt, expense, net turnover and closing balance. A receipt and expense of equal size still produce a row. A turnover-only register exposes its signed resource through `Turnovers`.

```sql
SELECT r.period$, r.warehouse$, r.quantity_opening_balance$,
       r.quantity_receipt$, r.quantity_expense$, r.quantity_closing_balance$
FROM stock.BalanceAndTurnovers(&begin, &end, Month, RecordsAndPeriodBoundaries,
                                warehouse IN (&warehouses)) AS r
```

Choose `None` for one row per set of dimensions. Calendar grains are `Second`, `Minute`, `Hour`, `Day`, `Week`, `TenDays`, `Month`, `Quarter`, `HalfYear` and `Year`. Weeks start on ISO Monday. In the EN-US reference environment, weeks started on Sunday. Ten-day periods begin on days 1, 11 and 21. Half-years begin in January and July. If the first bucket starts before `begin`, its label is `begin`. `Recorder` groups by timestamp and document. `Auto` uses the calendar fields, recorder and line number referenced by the query. For example, selecting just `r.MonthPeriod` groups by month. In a declarative list, the row key, visible columns, active filters and sort fields all contribute to the grain, including fixed filters and sorting. An output alias used in `ORDER BY` refers to the projected expression. English and Russian names are accepted.

For `BalanceAndTurnovers`, either boundary can be open. Reversed boundaries yield an empty result, including in `RecordsAndPeriodBoundaries` mode. At an equal timestamp, recorder UUIDs and endpoint inclusivity determine whether the interval contains a position. Two inclusive timestamp bounds include that timestamp.

`Records` emits movement buckets. `RecordsAndPeriodBoundaries` also emits the requested interval endpoints for dimensions carrying a nonzero balance. The opening period can merge with its first movement bucket. Intermediate empty periods stay absent. With `None` both methods include dimensions with a nonzero opening balance.

Use `IN (&list)`, `NOT IN (&list)`, a list of literals or scalar parameters, or a bounded `IN (SELECT DISTINCT field FROM published_table WHERE ...)`. An empty list matches zero rows with `IN` and every value with `NOT IN`. A custom Dynamic View declares a list with `value_list_allowed$: true` and supplies it with `set_parameter$("warehouses", values)`. Supported parameters include published scalar domains, typed references and reference unions. Publication derives typed result fields, and the caller's row visibility applies to movements, balance reads and the subquery.

## Periodic register slices and `active$`

For an independent register, `create_record_set_$` accepts a partial key. Filtering by warehouse alone reads its rates for all periods. An empty filter selects all visible records. A replacement removes omitted rows in the selected set, so check the filter before writing. Each submitted row needs its full key and must match the filter.

Both periodic independent registers (`md_independent_info_register`) and periodic recorder-owned information registers (`md_info_register`) support `SliceLast(period, condition)` and `SliceFirst(period, condition)`:

- **`recorder_position$` periodicity:** Only recorder-owned `md_info_register` supports `sys_info_register_periodicity.recorder_position$`. Instead of rounding timestamps to a calendar unit, slice lookup orders active movements by `(period$, recorder$, rn$)` so multiple documents sharing the exact same millisecond have a deterministic latest and earliest record.
- **Absent slice ≠ `0`:** When no active record exists for a dimension combination on or before (for `SliceLast`) or on or after (for `SliceFirst`) the boundary, the virtual table emits **no row** for that key. In a `LEFT JOIN`, the joined columns evaluate to SQL `NULL` — handle absence explicitly instead of assuming a stored `0` or empty value.
- **Technical `active$` is not a business tombstone:** On recorder-owned registers (`md_info_register`, `md_accumulation_register`, `md_turnover_register`), `active$` is a technical posting flag. All virtual register tables (`SliceLast`, `SliceFirst`, `Balance`, `Turnovers`, `BalanceAndTurnovers`) automatically filter `active$ = true` and ignore inactive rows. Writing a newer movement with `active$ = false` hides that row from slices rather than clearing the prior value, so an earlier active movement remains the slice winner (or the key disappears if none existed). To model a business termination, deactivation or zero state from a given date, post an **active** movement (`active$ = true`) carrying an explicit business status/flag or zero/empty value.

## Required register dimensions

Set `deny_incomplete_values$: true` on a custom dimension of an independent or recorder-owned information register, an accumulation register, or a turnover register. Republish the configuration to apply the rule. Existing rows stay in place. A normal write that replaces those rows must satisfy the rule.

For example, a warehouse dimension can require a specific warehouse on every stock movement. A register `BeforeWrite` handler can fill it in. The server checks the resulting rows before it changes the stored set or totals. An empty value rejects the write and identifies the register and field.

| Dimension type | Empty value |
| --- | --- |
| Reference | An empty reference or no value |
| Number | Zero or no value |
| String | Empty, whitespace only, or no value |
| Date or timestamp | The initial timestamp `0001-01-01 00:00:00` or no value |
| Boolean | No value. Both `false` and `true` are valid. |
| Scalar/reference union | No populated member with a value that passes its type's check |

Deletion and writes with `in_load_mode` enabled skip this check. The usual type, key and access checks still apply. Omit the flag or set it to `false` to keep the default behavior.

## Master dimensions on independent information registers

A reference-capable dimension (`attr_ref`, `attr_ref_union`, or `attr_scalar_ref_union` targeting `md_catalog`, `md_document`, or `md_characteristic_type_plan`) on an `md_independent_info_register` can declare `master$: true` in metadata (or in the Configurator property inspector). **Save to PG** publishes `is_master = true` in `a_type_field_map` automatically for `register_object$` and `register_property$` on every characteristic value register bound through `characteristics_binding_$` (including shared `md_ref_union` registers).

When an object is deleted directly through `a_call_delete_obj` with `in_load_mode = false`, the platform removes matching rows from independent information registers that reference the deleted object through a `master$` dimension via `a_call_json_info_register(..., 'delete', ...)` — executing the register's `BeforeWrite`/`OnWrite` chain, rebuilding periodic slices, and rolling back the entire deletion atomically on refusal. Non-master independent registers remain untouched, and `in_load_mode = true` skips master-register cleanup.
