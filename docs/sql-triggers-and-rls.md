# SQL triggers and row-level security

Save to TS writes the signature of each configured trigger and an editable PostgreSQL body. Keep the generated header. Save to PG publishes the functions, policies and metadata together. Start with a copy of the same trigger kind in the [Warehouse trigger directory](https://github.com/tspoh/TypeSer/tree/main/solutions.demo/demo_typeser/triggers).

| Trigger family | Contract and example |
| --- | --- |
| Register before write / on write | A recorder-owned register can edit or replace its candidate rows in `BeforeWrite` and check the updated totals in `OnWrite`. Call `a_log_error` to roll back the whole set. One subscription may serve several registers. [Register write contracts](registers-and-queries.md) |
| Before write / before delete | Inspect the candidate and previous row with `a_write_temp_row` and the relation in `write_ctx`. Reject with `CALL a_log_error(result.msg, result.failed, '…')` and return. Warehouse checks document rights and closed periods here. |
| On write | Read the stored typed row. Posting replaces the recorder's existing movement set within the document transaction. Clearing Posted sends empty movements. A failure rolls back the write and the totals. |
| RLS select, insert, update, delete | Scope reads with `USING`, new row values with `WITH CHECK`, and updates with both as required. Policies run for `r1_runtime`. Warehouse filters on warehouses visible to the current principal. |
| Before view | Amend a dynamic view using the published view context before fetching its rows. Keep the filters and selected columns valid for the active site. |
| Custom trigger | Export a typed input and output memory object. Form code calls the published trigger. The work summary reads balances, turnover buckets and two policy boundaries in one call. |
| Configuration and request hooks | Pre-policy handlers install SQL helpers used in policies. On-configuration-saved initializes data idempotently. On-user-request handles the application's authenticated request context. |

The generated signature names the available arguments. `ctx.current_user_ref` is the acting principal, `ctx.real_user_ref` identifies the authenticated principal and `ctx.site` identifies the site.

## Saving objects from SQL

Use the platform object writers whenever server-side SQL or an integration must follow the same validation, numbering, posting and audit path as a form save:

| Entry point | Input and field preparation |
| --- | --- |
| `a_call_save_obj(ctx, result, data, in_params, in_load_mode)` | Accepts an `INOUT` materialized PostgreSQL table composite row (`data anyelement`). The caller is responsible for initializing required columns on the composite (for example in [demo_stock_pack_load-custom_trigger.sql](../solutions.demo/demo_typeser/triggers/demo_stock_pack_load-custom_trigger.sql)). On success, `data` contains the saved row with its assigned `ref$` and incremented `version$`. |
| `a_call_json_save_obj(ctx, result, in_table_id, in_data, out_data, in_characteristic_changes, in_params, in_load_mode)` | Accepts an ID-mode `jsonb` object (`in_data`) keyed by stringified metadata `field_id` (`'-1'` for `ref$`, `'-2'` for `description$`, `'-3'` for `code$`, `'-4'` for `date$`, `'-16'` for `version$`, and positive string codes for application fields). Omitted and JSON `null` fields receive their published descriptor defaults automatically (inapplicable folder/item fields receive SQL `NULL`). `out_data` returns the saved record in the same ID-mode wire format produced by `a_conf_full_json_expr`. |

> **Composite column order warning:** A published PostgreSQL table or row composite's physical column order (`pg_attribute.attnum`) is **not** guaranteed to match the TypeScript field declaration order (especially after adding, dropping or renaming fields across publications). Always populate composite variables by named field assignment (`row_rec.field$ := ...`) or `jsonb_populate_record(...)` — never rely on positional `ROW(v1, v2, ...)` literals.

Pass operation-specific JSON with `object$.write_$({params$: {action: "approve"}})` or `form$.save_$(undefined, {params$: {action: "approve"}})`. Both `BeforeWrite` and `OnWrite` receive the value in `write_ctx.params`, including on saves with attachments. An omitted parameter yields SQL `NULL` and an explicit `null` yields JSON `null`.

An authorized server-side import can pass `in_load_mode => true` to `a_call_save_obj` or `a_call_json_save_obj`. The import may supply a typed reference before its target exists. The first delivery inserts version zero. A repeated delivery with an omitted version updates the same reference. An explicit update version still has to match. Write and delete hooks can inspect `write_ctx.load_mode` and refuse the operation. Normal browser saves always set this flag to false. A custom trigger that starts an import must authorize the acting user before requesting load mode.

The example below saves a `goods_receipt` document (with a supplier reference at field code `'1'` and a tabular section `lines$` at field code `'2'`, leaving optional header fields omitted so published defaults apply) and inspects the returned reference, version and error flag:

```sql
DO $$
DECLARE
    ctx a_ctx;
    result a_result;
    table_id text;
    supplier_ref uuid;
    payload jsonb;
    saved jsonb;
    saved_ref uuid;
    saved_version bigint;
BEGIN
    result.failed := false;
    SELECT id INTO STRICT table_id
    FROM a_type_map
    WHERE type_name = 'goods_receipt' AND t_typ = 't';

    SELECT ref$::uuid INTO STRICT supplier_ref
    FROM supplier
    ORDER BY description$
    LIMIT 1;

    payload := jsonb_build_object(
        '-4', '2026-05-01T09:00:00',
        '1', supplier_ref::text,
        '2', jsonb_build_array(
            jsonb_build_object('1', 'Paper towels', '2', 10)
        )
    );

    CALL a_call_json_save_obj(
        ctx,
        result,
        table_id,
        payload,
        saved,
        in_characteristic_changes => NULL,
        in_params => '{"source":"batch"}'::jsonb,
        in_load_mode => false
    );

    IF result.failed THEN
        RAISE EXCEPTION 'Save failed: %', result.msg;
    END IF;

    saved_ref := (saved ->> '-1')::uuid;
    saved_version := (saved ->> '-16')::bigint;
END;
$$;
```

In a standalone transaction block or script, roll back (`ROLLBACK`) instead of committing whenever `result.failed` is true. Pass `in_characteristic_changes` when updating catalog characteristics together with the object, `in_params` to forward operation metadata to `write_ctx.params`, and `in_load_mode => true` only for authorized imports.

## Direct object deletion (`a_call_delete_obj`)

Direct physical deletion through `a_call_delete_obj(ctx, result, data, removed, in_load_mode)` requires at least one `BeforeDelete` handler on every deleted persistent object type (`md_catalog`, `md_document`, `md_characteristic_type_plan`):

- **Ordinary mode (`in_load_mode = false`):** Executes the target object's own `BeforeDelete` chain first, then atomically cascades in one subtransaction: clears matching rows in `md_independent_info_register` tables where a `master$` dimension (including characteristic value registers) references the object via `a_call_json_info_register(..., 'delete', ...)`, recursively deletes hierarchical children (`parent$`, cycle-safe) and subordinate catalog items (`owner$`, single-reference and `md_ref_union`) top-down, deletes the object row, synchronizes numbering, clears blobs and recorder movements, and runs `OnDelete`. Any refusal (including a descendant's `BeforeDelete`, a predefined descendant, or a master register's `BeforeWrite`) rolls back the entire deletion with zero `_$Data$_.Delete` audit entries. Non-master independent registers remain untouched.
- **Load mode (`in_load_mode = true`):** Deletes only the single target object without cascading to hierarchical children, subordinate catalogs, or master independent registers.

## Static metadata references in SQL

`predefined_value_$('table.value$')` is a **static** metadata reference resolved by **Save to PG** before SQL is sent to PostgreSQL (it compiles to a `UUID '…'` literal).

- Pass **one quoted string literal** of the form `'table_name.predefined_name$'` (for example `predefined_value_$('demo_stock_kind.receipt$')`).
- Do **not** build the path dynamically with string concatenation (`'demo_stock_kind.' || kind_name`) or place a `CASE` expression *inside* the argument — **Save to PG** rejects non-literal calls before SQL execution.
- To choose between predefined members at runtime, evaluate `CASE` *around* static `predefined_value_$` calls:

```sql
kind_ref := CASE kind_code
    WHEN 'receipt' THEN predefined_value_$('demo_stock_kind.receipt$')
    WHEN 'expense' THEN predefined_value_$('demo_stock_kind.expense$')
    WHEN 'transfer' THEN predefined_value_$('demo_stock_kind.transfer$')
END;
```

## Resumable batch setup RPC pattern

For multi-step setup, seeding or data-loading tasks that take more than one short request, pair a form with a typed `CustomTrigger` (see the working Warehouse example in [demo_stock_setup.tsx](../solutions.demo/demo_typeser/forms/demo_stock_setup.tsx) and [demo_stock_pack_load-custom_trigger.sql](../solutions.demo/demo_typeser/triggers/demo_stock_pack_load-custom_trigger.sql)):

- **Typed RPC contract:** Declare input and output `md_memory_object` DTOs and assign both DTOs and the `CustomTrigger` to the target site.
- **Authorization and concurrency guard:** Check the acting user's permissions at the start of the trigger and serialize concurrent callers with a schema-scoped transaction lock (`PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':<job-name>', 0))`).
- **Private bookmarks and idempotent keys:** Store the batch cursor and source-key-to-UUID mapping in private configuration tables updated in the same transaction as each chunk, so user edits to records outside the generated set remain untouched and retries skip already-created objects.
- **Ordinary object writers:** Write catalogs and documents through `a_call_save_obj` or `a_call_json_save_obj` so validation, numbering, posting and register movements stay consistent with form saves.
- **Bounded chunks with pause/resume:** Process a fixed small batch per RPC call (for example, up to eight documents), return actual progress counts in the output DTO, and drive the loop from the form until complete, paused or unmounted (`form$.lifetime_signal_$.aborted`). Reopening the form resumes from the committed database bookmark.

`LiveCapabilities$` drives the availability of commands for a type or selection. PostgreSQL checks permission again when the user reads or writes. Exercise both a permitted user and a guest on the same route. Keep the RLS query plan and the allowed rows when testing an index change. [Commands and permissions](commands-and-shortcuts.md)

## How RLS drives navigation and initial list access

Persistent configuration tables are published with PostgreSQL row-level security enabled for `r1_runtime`. Navigation visibility and list opening follow five rules:

1. **No `SELECT` policy hides the object from navigation.** During capability resolution, `a_capability_can_read(class_oid)` checks whether `r1_runtime` has a permissive `SELECT` policy that can match rows on the table. When no permissive `SELECT` policy exists, `a_capability_can_read` returns `false`, the type's View capability bit is `0`, and the object is omitted from navigation and **All functions** (a user sees only **Home**).
2. **A valid permissive `SELECT` policy enables navigation even on an empty table.** Once a permissive `SELECT` policy (with a non-`false` `USING` predicate) is published on the owner, `a_capability_can_read` returns `true` and the standard list appears in navigation and opens immediately, even before the first row is inserted.
3. **One `trigger` container owns all triggers and RLS policies.** Declare every configuration trigger and RLS policy as a value inside the single class named `trigger` extending `md_trigger` (declaring more than one `md_trigger` class or using another class name fails validation). Each RLS policy targets one persistent owner in `event_source$` and lives in its own managed `.sql` file under `triggers/` (for example `triggers/supplier$read-rls_select_permissive.sql`). Note that `INSERT`, `UPDATE` and `DELETE` RLS policies are supported only on `md_independent_info_register`; catalogs, documents, characteristic type plans, settings and recorder-owned registers enforce write rules in `BeforeWrite` / `BeforeDelete` handlers.
4. **Use `USING (true)` only as an initial development baseline.** A permissive `SELECT` policy with `USING (true)` is an explicit, fast baseline for verifying navigation, metadata projections and empty lists early in development — it is **not** a production access matrix. Replace it with principal- and scope-aware predicates before exposing real data.
5. **`SELECT` policies alone do not make an application read-only.** Having only `SELECT` policies controls row visibility, not every write path. Write access, `BeforeWrite` / `BeforeDelete` handlers, `INSERT` / `UPDATE` / `DELETE` policies on independent registers, and `on_resolve_capabilities` are evaluated and configured separately. [Live command permissions](commands-and-shortcuts.md#live-command-permissions)

## Diagnosing database errors

When an unexpected SQL error occurs (one whose message does not start with `e:`), PostgreSQL logs `e:Unknown DB Error` for the caller and records `SQL Error:<SQLSTATE>-<SQLERRM>` as a `d:` debug entry only when debug output is enabled for that account. Use this local checklist to inspect the root cause:

1. **Inspect or toggle `a_auth_user.debug`:** Check the `debug` boolean column in `<schema>.a_auth_user` for your local development account:
   ```sql
   SELECT email, debug FROM my_schema.a_auth_user WHERE email = '1@localhost';
   UPDATE my_schema.a_auth_user SET debug = true WHERE email = '1@localhost';
   ```
2. **Account scope across sessions:** PostgreSQL reads `a_auth_user.debug` from the authenticated user's row on every request (or, after authorized `by_user` substitution, from the effective user's row in `a_auth_user`). Updating the flag takes effect on the next request across all active sessions of that account, without affecting other accounts and without granting extra RLS or business permissions.
3. **Server-side `d:` filtering:** Before returning operation messages to Java, `a_client_messages(result.msg, ctx.is_debug)` strips every `d:`-prefixed message (`SQL Error:<SQLSTATE>-<SQLERRM>` and `a_log_debug` traces) whenever `ctx.is_debug` is `false`.
4. **How the frontend preserves and displays `d:` diagnostics:**
   - Server responses encode messages in `msg` with two-character prefixes: `e:` (error), `w:` (warning), `i:` (info), `m:` (message) and `d:` (debug).
   - Standard form saves and Dynamic Views keep the full decoded `operation_messages_$` list (including `debug` items) and show them in the form's message pane.
   - Catching an error and reading only `Error.message` — including via `errorMessage$` (`typeser/utils`) or `withObjectCommandErrors$` (`typeser/commands`), which renders `Error.message` in an owner-locked dialog — surfaces only `e:` lines and hides `d:` SQLSTATE/SQLERRM details even when `a_auth_user.debug = true`.
   - In custom form handlers, inspect the full structured message list (`reply.msg` / `reply.messages$` on a custom trigger reply, the `operation_messages_$` array attached to runtime operation errors, or the raw `msg` array in browser DevTools Network responses) to see `d:` details. Low-level helpers such as `operationResponseError$` and `operationErrorMessages$` currently live in internal `src/platform/runtime/operation-messages` without a public `typeser/*` entry point; use `withObjectCommandErrors$` from `typeser/commands` for ordinary user-facing dialogs. [Package entry points](platform-utilities.md#package-entry-points)
5. **Turn debug off afterward:** Reset `a_auth_user.debug = false` when done and keep it `false` for ordinary and production accounts so internal SQL states, table names and constraints are never exposed to clients.

Do not confuse three separate mechanisms:

- **`a_auth_user.debug` (PostgreSQL column):** Controls whether `d:` diagnostic messages leave PostgreSQL for that user account.
- **Dev UI Source hints:** Development-mode browser UI annotations that link rendered form controls back to their TypeScript source locations; unrelated to database errors.
- **Development sign-in (`vendor = 'debug'`, `<id>@localhost`):** Local development identity provider (`?token=1` / `1@localhost`) available only in local `dev` / `local_prod` profiles; unrelated to the `a_auth_user.debug` flag.

## Refusing a write

A configuration can call `a_log_error(result.msg, result.failed, 'Changes were not saved.')` from OnWrite. Use trusted server context such as the site and request mode to decide when to refuse. Earlier validation failures keep their own messages. OnWrite subscriptions run in declaration order and stop on failure. An empty object source list covers published catalogs, documents, characteristic type plans and settings. Put a shared handler after any posting handlers whose work it needs to check.

Failure rolls back the current object write, including its nested movements and totals. Independent register writes need their own subscription with explicit register sources. Handle physical deletion in OnDelete. Check custom commands and other entry points separately. Keep irreversible effects out of these handlers. Bulk commands issue separate requests, so a later refusal cannot undo an earlier commit.

For atomic calls the transaction owner must roll back on failure. Multipart uploads require a session. The Java host rolls back both the object and the bytes when saving fails. [Command visibility](commands-and-shortcuts.md#unavailable-commands) does not authorize a write.

### Updating a dedicated preview host

Keep the dedicated preview site offline while configuring write restrictions. Install the updated Java host, publish the configuration with its refusal handlers using Save to PG, then rebuild and publish the clients. Verify refusals and a writable control before reopening access. The host alone does not prevent writes on a designated site.
