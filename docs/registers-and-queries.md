# Registers and queries

| Metadata type | Stored history | Read it when |
| --- | --- | --- |
| `md_accumulation_register` | Signed movements by recorder and dimension, with maintained balances | A receipt increases stock and an expense decreases it. Use Balance for current or historical stock. |
| `md_turnover_register` | Activity by period and dimension | Bucket work hours by day or month with Turnovers. |
| `md_info_register` | Values recorded by a document, optionally periodic | Find the last service target in force or the next change with SliceLast or SliceFirst. |
| `md_independent_info_register` | Records keyed by dimensions and period without a posting document | Maintain one independently editable tariff per warehouse and day. |

In a document's On write hook construct a typed array of movements and call `a_call_save_register_set(ctx, result, entry.ref$, movements, 'replace')`. Reposting replaces the old movements, including removed lines. Check `result.failed` before continuing. The register and its totals commit with the recorder. The [work entry posting example](https://github.com/tspoh/TypeSer/blob/main/solutions.demo/demo_typeser/triggers/demo_feat_work_entry%24post-on_write.sql) covers all three recorder-based families.

A virtual register query takes its own dimension filters and date boundary. Push a selected warehouse into the Balance arguments. Filtering the final list alone can calculate totals for many warehouses unnecessarily. Decide whether the boundary includes the end timestamp. In the training example January 15 lies between two service targets. [Warehouse work ledger](https://typeser.com/features-work-turnovers)

Use `md_dynamic_view` for a model-backed list. Give each row a stable identity in `key_fields$`. Set `custom_query$: true` in every build. Declare the SQL in `query_text$` under `__IS_DEV__` and bind typed parameters from the form. The published site sends the view identity and parameter values. Its server executes the registered query under the current user's access rules. [SKU stock form](https://github.com/tspoh/TypeSer/blob/main/solutions.demo/demo_typeser/forms/demo_stock_report.tsx) · [List settings](dynamic-list-settings.md)
