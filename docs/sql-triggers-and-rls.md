# SQL triggers and row-level security

Save to TS writes the signature of each configured trigger and an editable PostgreSQL body. Keep the generated header. Save to PG publishes the functions, policies and metadata together. Start with a copy of the same trigger kind in the [Warehouse trigger directory](https://github.com/tspoh/TypeSer/tree/main/solutions.demo/demo_typeser/triggers).

| Trigger family | Contract and example |
| --- | --- |
| Before write / before delete | Inspect the candidate and previous row with `a_write_temp_row` and the relation in `write_ctx`. Reject with `CALL a_log_error(result.msg, result.failed, '…')` and return. Warehouse checks document rights and closed periods here. |
| On write | Read the stored typed row. Posting replaces the recorder's existing movement set within the document transaction. Clearing Posted sends empty movements. A failure rolls back the write and the totals. |
| RLS select, insert, update, delete | Scope reads with `USING`, new row values with `WITH CHECK`, and updates with both as required. Policies run for `r1_runtime`. Warehouse filters on warehouses visible to the current principal. |
| Before view | Amend a dynamic view using the published view context before fetching its rows. Keep the filters and selected columns valid for the active site. |
| Custom trigger | Export a typed input and output memory object. Form code calls the published trigger. The work summary reads balances, turnover buckets and two policy boundaries in one call. |
| Configuration and request hooks | Pre-policy handlers install SQL helpers used in policies. On-configuration-saved initializes data idempotently. On-user-request handles the application's authenticated request context. |

The generated signature names the available arguments. `ctx.current_user_ref` is the acting principal, `ctx.real_user_ref` identifies the authenticated principal and `ctx.site` identifies the site. Use the ordinary object writer (`CALL a_call_save_obj(ctx, result, object)`) when an integration must follow the same validation and posting path as the form.

`LiveCapabilities$` drives the availability of commands for a type or selection. PostgreSQL checks permission again when the user reads or writes. Exercise both a permitted user and a guest on the same route. Keep the RLS query plan and the allowed rows when testing an index change. [Commands and permissions](commands-and-shortcuts.md)
