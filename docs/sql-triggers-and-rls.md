# SQL triggers and row-level security

Save to TS writes the signature of each configured trigger and an editable PostgreSQL body. Keep the generated header. Save to PG publishes the functions, policies and metadata together. Start with a copy of the same trigger kind in the [Warehouse trigger directory](https://github.com/tspoh/TypeSer/tree/main/solutions.demo/demo_typeser/triggers).

| Trigger family | Contract and example |
| --- | --- |
| Register before write / on write | A recorder-owned register can edit or replace its candidate rows in `BeforeWrite` and check the updated totals in `OnWrite`. Call `a_log_error` to roll back the whole set. One subscription may serve several registers. [Register write contracts](registers-and-queries.md) |
| Before write / before delete | Read and edit the typed candidate in `object_row`. Read any previous values from the locked row before writing. Before delete, use `old_data_rel`. Reject with `CALL a_log_error(result.msg, result.failed, '…')` and return. Warehouse checks document rights and closed periods here. |
| On write | Read the stored row from `object_row`. Posting replaces the recorder's existing movement set within the document transaction. Clearing Posted sends empty movements. A failure rolls back the write and the totals. |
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

### Lifetime of an object candidate

The typed, ID-JSON and positional entry points all pass a single row of the published table type to the writer. Each save has its own row and state, including nested saves of the same type. The writer creates no temporary table for the object candidate.

`BeforeWrite` receives the fourth argument as `INOUT object_row anyelement`. Assign it to a local variable of the table type, edit the fields and assign the row back. Each subscriber sees the previous subscriber's changes. The writer checks the returned row, reference and version after each call.

```sql
-- Inside the BeforeWrite procedure for demo_payment
DECLARE
    pay demo_payment := object_row;
BEGIN
    IF pay.is_deleted$ THEN pay.posted$ := false; END IF;
    pay.comment$ := coalesce(pay.comment$, '');
    object_row := pay;
END;
```

`OnWrite` and posting handlers receive the stored row as `IN object_row anyelement`. Undo posting receives the candidate before the physical write. Reassigning an input parameter affects only that handler. Load mode still runs both object write phases and skips posting and undo posting.

### Clear a blob during BeforeWrite

Use the physical attribute name of a blob on the current object. The writer owns the generation counter.

```sql
-- In a BeforeWrite handler for an object with a file$ attribute
IF NOT write_ctx.load_mode AND object_row.is_deleted$ THEN
    CALL a_clear_blob(write_ctx,'file$');
END IF;
```

A later subscriber sees the new generation if a stored file exists. Repeated clear requests in one save advance it once. Clearing an empty field leaves its generation unchanged. If the same save includes an upload for that attribute, the clear discards the upload and uses its reserved generation. Each nested save tracks its own requests. Refusal rolls the deletion back with the object. The writer rejects unknown fields and manual changes to a blob generation.

### Pass server state across object handlers

Each object save initializes `write_ctx.write_state` to an empty JSON object. A handler can add its own key. Later handlers in the same save see that value, including posting and undo posting. A nested save starts with its own empty object, even when it writes the same reference. The state is local to the procedure call. It never comes from the client's `params$` and is never returned to the client.

For an update, read any required previous fields in `BeforeWrite` while the writer holds the row lock. On insert there is no previous row. By `OnWrite` the new row is already stored. For example, the [sales invoice preparation](../solutions.demo/demo_typeser/triggers/demo_sales_invoice$prepare-before_write.sql) retains the date, warehouse, reference and posting flag needed for the [closed-period check](../solutions.demo/demo_typeser/triggers/demo_sales_invoice$post-on_write.sql).

```sql
-- Inside a BeforeWrite handler for demo_sales_invoice
IF write_ctx.operation = 'update' THEN
    SELECT p.warehouse$ INTO STRICT previous_warehouse
    FROM demo_sales_invoice p WHERE p.ref$ = write_ctx.ref;
    write_ctx.write_state := write_ctx.write_state
        || jsonb_build_object('previous_warehouse', previous_warehouse);
END IF;

-- Inside the matching OnWrite handler
IF write_ctx.operation = 'update' THEN
    previous_warehouse := (write_ctx.write_state->>'previous_warehouse')::uuid;
END IF;
```

Declare `previous_warehouse uuid` in both handlers. Check permissions on the server before using previous values. Keep unrelated state keys when adding your own. A handler that needs a full comparison can explicitly retain a complete row in its own key.

**Upgrading existing handlers.** Regenerate procedure headers with **Save to TS**. Replace reads of `write_ctx.candidate_data_rel` and `write_ctx.stored_data_rel` with `object_row`. Replace calls to `a_write_temp_replace_row` with an assignment to `object_row` in `BeforeWrite`. Move any reads of previous values from `old_data_rel` to a query in `BeforeWrite` as shown above. Object handlers propagate `write_state`. Posting handlers also pass the document's movement sets to the next handler. Publish the updated handlers with **Save to PG**. Object deletion still exposes `old_data_rel`.

## Document register sets

Declare `static posting_registers_$ = () => [stock, sales] as const` on the document. The sequence controls the write order. An explicit empty list enables posting and undo handlers for documents that only change independent registers or other objects. Give each recorder register a compatible `recorder$` domain and sites.

In `staticFieldValues$`, set `register_records_deletion$` and `register_records_writing_on_post$` to the required policies.

| Deletion policy | Post while inserting | Post an existing draft or repost | Undo |
| --- | --- | --- | --- |
| `AutoDelete` | Keep | Clear before Posting | Clear after UndoPosting |
| `AutoDeleteOnUnpost` | Keep | Keep | Clear after UndoPosting |
| `AutoDeleteOff` | Keep | Keep | Keep |

An explicit undo of a stored draft also runs UndoPosting. It receives the original false posting flag and any existing sets. The deletion policy still applies. For a new document, UndoPosting runs before the first insert. An automatic clear of a declared register then fails and rolls the write back because it has no stored recorder. With no automatic clear a new draft can be saved.

A clear writes an empty replacement through the normal register handlers, even when the set was empty. UndoPosting sees the old records before any automatic clear. It can replace sets explicitly. After this phase the writer discards staged rows and runs the document's OnWrite without a final collection write. To remove obsolete records under `AutoDeleteOff`, explicitly write the empty sets.

`BeforeWrite` receives the original posting flag and the effective `write_ctx.document_mode` on a document with a posting declaration. An earlier handler can assign `'save'`, `'post'` or `'undo'` to this field. Later handlers see the new command. Reserve the final subscriber for checking permissions, the period and locks on the final keys. Check `write_ctx.is_last` there. The writer rejects a mode or deletion mark change in that last check. A marked document cannot be posted. Load mode preserves the supplied flag and skips Posting and UndoPosting.

The same `write_ctx.sets` collection passes through all document handlers. Each entry starts empty, unselected and unmodified. Use the published register type when replacing rows. For example, a handler that always owns the entire stock set can clear it like this.

```sql
CALL a_document_set_records(write_ctx, ARRAY[]::stock[], true, true);
CALL a_write_document_sets(ctx, result, write_ctx);
IF result.failed THEN RETURN; END IF;
```

The last two arguments of `a_document_set_records` specify `selected` and `modified`. They default to false and true respectively. On ordinary save the writer flushes the collection after OnWrite. On post it first runs the posting handlers, then flushes. Guard preparation with `IF write_ctx.load_mode THEN RETURN; END IF;` in object write handlers when exchange supplies the records separately.

* `WriteSelected` writes selected sets, including empty or unchanged ones. A successful collection write resets both flags on those sets.
* `WriteModified` writes modified sets, then clears their modified flag. Selection survives.
* `CALL a_write_document_set(ctx, result, write_ctx, 'stock');` writes just that set regardless of either flag. It clears only the modified flag. Under `WriteSelected`, a still selected set will be written again at the next collection write.

To pass server state to one register, declare `i integer` and `item a_document_set` in the document handler. Look up the set by name so changing the publication order does not change the target.

```sql
i := a_document_set_index(write_ctx, 'stock');
item := write_ctx.sets[i];
item.write_state := item.write_state || '{"check_balance":true}'::jsonb;
write_ctx.sets[i] := item;
```

Each register handler sees that set's `write_ctx.write_state`. Read the updated entry from `write_ctx.sets[i]` after a successful explicit write. A refusal rolls back the entire document write including earlier registers, totals and nested writes.

## Register write handlers

Each handler receives `ctx`, `result`, `INOUT write_ctx` and the following arrays. Regenerate the header with **Save to TS** when upgrading. Use `write_ctx.write_state` for a JSON object shared across this set's BeforeWrite and OnWrite handlers. Standalone writes start with an empty object. Changes to other context fields stay local to the handler. The generated header uses `anyarray`. PostgreSQL binds it to the published register's row type on each call, so one subscription can serve several registers.

| Phase | Additional arguments | What the handler can change |
| --- | --- | --- |
| BeforeWrite | `IN old_rows`, `INOUT new_rows` | Edit, add, reorder or remove rows by assigning to `new_rows`. The next handler sees the returned array. |
| OnWrite | `IN old_rows`, `IN stored_rows`, `INOUT memory_rows` | Inspect the affected rows and updated totals. Recorder replacements and accounting appends supply a local editable copy in `memory_rows`. Changes to that copy leave persisted rows and totals unchanged. |

A point deletion passes SQL `NULL` for `new_rows`. Keep it null. An empty replacement passes an empty array and can be populated by a handler. For an independent register editor, preserve exactly one candidate on create and update. On deletion, `stored_rows` contains the rows removed by the write. Assigning to a local `IN` parameter cannot change the rows passed to later handlers.

Read a set with `SELECT ... FROM unnest(old_rows) AS r`. Keep input order when rebuilding an array, especially before accounting row numbers have been assigned. For example, a register with a text field `note$` can trim each value in BeforeWrite.

```sql
IF new_rows IS NOT NULL THEN
    new_rows := ARRAY(
        SELECT jsonb_populate_record(new_rows[i],
            jsonb_build_object('note$', btrim((new_rows[i]).note$)))
        FROM generate_subscripts(new_rows, 1) AS i
        ORDER BY i
    );
END IF;
```

To migrate, replace dynamic queries on `write_ctx.old_data_rel`, `candidate_data_rel`, `stored_data_rel` and `memory_data_rel` with the corresponding arrays above. Keep any temporary tables required for configuration-specific queries local to that configuration. Regenerate managed headers with **Save to TS**, install the updated runtime and run **Save to PG** for each configuration. Existing register procedures and dispatchers use incompatible signatures. [Posting document movements](registers-and-queries.md#document-movement-sets)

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

## Choosing a read predicate for a list

The application defines permissions, membership and inheritance. TypeSer executes the list under `r1_runtime`. A folder in a permission catalog confers no access unless the configuration explicitly implements that rule. Use the same trusted principal and effective grants for the list, the object and the write checks.

For an organization filter, compute the organizations the current user may read. A predicate that builds the whole set again for each document can dominate both page and total queries. Here are two alternatives for the body after `--MD>>` in a managed read policy. The first assumes a configuration helper returning `uuid[]`. The second assumes a source that exposes only the current user's allowed IDs.

```sql
USING (organization$ = ANY((SELECT allowed_organizations())::uuid[]));
```

```sql
USING (organization$ IN (SELECT organization_id FROM allowed_organization_rows));
```

Choose one predicate. An uncorrelated scalar subquery can become a PostgreSQL [InitPlan](https://www.postgresql.org/docs/18/using-explain.html). A page, a count and a lookup by key can each have their own plan. For a large set, test `IN` or `EXISTS` as well. Overlapping grants should not multiply rows or totals. Keep the grants themselves private, and authorize any helper or view separately.

Compare `EXPLAIN (ANALYZE, BUFFERS)` under the runtime role for narrow and broad access. Check loops, index conditions and rows removed by the filter. Verify page keys, totals, empty access and revocation in the next request. The [isolated SQL test](../src/test/postgres/check-list-rls-scopes.sql) exercises the list compiler and shows how to print the plans. It uses synthetic integer keys.

Save to PG can retain a matching generated `SELECT` policy with only `USING (true);` on an unchanged catalog or document. It verifies the actual table, role, command and expression. Changing or removing the declaration takes the normal policy update path. Use a scoped predicate whenever the business rule restricts rows. The reuse optimization never justifies granting additional access.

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
