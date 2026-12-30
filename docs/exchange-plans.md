# Exchange plans and server API

This specification covers the TypeSer 2.0.19 data exchange mechanism. It was checked with PostgreSQL 18. For the peer contract, see [Exchange protocol](exchange-protocol.md). Application tables, values and changes cross the boundary. Configuration source, database schemas, users, permissions and transport settings stay local.

## Model and units of change

Declare a persistent class derived from `md_exchange_plan`. In the configurator, edit **Content** and choose automatic or manual registration per type. In source, `static exchange_plan_binding_$()` returns an object with `content$`, an ordered array of distinct `{type$, auto_record$}` entries. Use the published application class and `sys_auto_change_record.allow$` or `.deny$`. Omission excludes a type. A reference to a type can require its identity in the dictionary without making its records exchangeable. Site projections omit the server binding.

| Member | One registration identifies | Outgoing state |
| --- | --- | --- |
| Catalog, document, characteristic type plan or chart of accounts | Object reference | Current complete transferable object including nested rows, or deletion by reference |
| Settings | Singleton reference | Current settings object |
| Independent information register | Values of all main filter dimensions and main period, when included | Complete replacement of the group |
| Recorder-based information, accumulation, turnover or accounting register | Recorder type and reference within that register | Complete set for that recorder, including an empty set after all its movements are removed |

Use `main_filter$` on dimensions and `main_filter_on_period$` for the period. A false flag excludes that component from the grouping key. A period in the key uses the declared precision. An empty main filter addresses the **entire register**, including when its current state has zero rows. A partial change can therefore send many rows. Changing a key can affect both old and new groups. Recorder inclusion is independent of document inclusion. Do not register individual nested rows. Nodes, enumerations, system data, logs and stand-alone field types are not content. Unsupported reachable fields such as blobs, trees or a list of field descriptors prevent publication. A local node can have attachments and can own a catalog item.

For [accounting registers](registers-and-queries.md#accounting-registers), a set can arrive before its document. A nonempty reference of an allowed recorder type is required. When deleting an account or analytical dimension kind, resolve dependent entries by the end of the transaction or incoming exchange batch. The check includes entries hidden by access rules and registers outside the plan. A remaining dependency prevents the deletion.

### Nodes and visibility

Each plan stores local objects with `ref$`, `version$`, `predefined_name$`, `code$`, `description$`, `is_deleted$`, `sent_no$`, `received_no$` and `exchange_date$`. Additional attributes and tables stay local. The predefined `this_node$` represents this database. Its initial code and description may be empty. Populate the agreed address before opening a channel. The other side needs its own local object for this address.

Apply ordinary site membership, SELECT policy, capability and row visibility rules. Configure `include_in_interface$`, subsystem, `navigation_text$`, list and object captions as needed. In **All functions**, search **Exchange plans** by the plan's metadata name or list caption. Only plans visible on the current site under the user's capabilities appear. Row policies can leave a visible plan's list empty. The default presentation uses the description, with `<>` for a saved node without a description. Explicit presentation templates take precedence. Copy creates a draft with a fresh identity on save. Assign a new code. The draft carries no previous channel, predefined identity, exchange counters, date or deletion mark. Nodes have no folder operations.

```text
a_exchange_this_node(p text) → uuid
a_exchange_node_by_code(p text, code text) → uuid
a_exchange_find_by_code(ctx a_ctx,p text,code text) → uuid
a_exchange_node_status(p text,node uuid) → jsonb
```

All signatures below describe **server** calls in the configuration schema. `CALL` denotes a procedure. An arrow gives a function's return type. Unmarked parameters are inputs. Supply every parameter unless a default is shown. SQL callers supply an output placeholder for `OUT`, PL/pgSQL callers supply a variable. `INOUT` takes the current value and returns its replacement. SQL `NULL` is distinct from JSON `null`. Unless described otherwise supply non-null inputs. Use the authenticated `a_ctx` of the current dispatch for `ctx` and its `a_result` with `failed = false` for `result`. Use local table names for `p` and `target` and local node UUIDs for `node`, `sender` and `peer`. A cycle is the UUID of one channel incarnation.

- `this_node` checks the stored identity. `node_by_code` requires one exact stored code and raises `exchange_unknown_node` for no match or ambiguity. These are trusted lookups. Never use them to bypass a user's visibility.
- `find_by_code` checks the current and real principals, site and SELECT access and searches visible rows using Unicode lowercasing after removing trailing spaces. It returns the typed empty UUID on a miss and fails on ambiguity. A null code is invalid. A search match does not establish an address.
- `node_status` locks the correspondent and returns `sent`, `received`, `version`, `remaining`, `state`, `channel` and `ack`. The last two may be null. `remaining` measures the distance to the next version maximum. Versions advance from 2,147,483,647 to 0. Use the version actually read when updating. The unique code index compares lowercased values after trimming trailing spaces. A blank code therefore also occupies a unique slot.

Protect local identity, the local node and all channel bindings. An ordinary write cannot mark the local node. A free peer can be edited subject to the standard rights, address and reference checks. An active pair owns its addresses, counters and exchange timestamp. An active peer can be marked but cannot be directly deleted. A trusted load can even mark or delete the local node. Physical deletion makes the channel unusable until the identity is restored. Direct deletion of a free peer removes its registrations and dependent records on master dimensions. Other references can survive. A mapped node can remain protected by another open channel. A mark and a permanent deletion are separate operations. Use the reference search and deletion check before deleting an eligible node. Never update channel or queue tables directly.

A trusted load can restore a deleted local peer with its original UUID and address in a plan that has no content, configured contract, contract history, channels, node mappings or access grants. The retired peer must have no channel ID. Validation keeps the retired address reserved until the object is stored. An ordinary save cannot restore the retired UUID.

## Provisioning and authorization

```text
CALL a_exchange_configure(p text, contract text, own_code text, peer_code text, numbers text, names jsonb DEFAULT '{}')
CALL a_exchange_grant(p text, peer_code text, email text, site_no integer, rights text[])
CALL a_exchange_suspend(ctx a_ctx,p text,node uuid,cycle uuid, email text,capability text,suspended boolean)
CALL a_exchange_set_number_mode(ctx a_ctx,p text,node uuid,cycle uuid,mode text)
```

Run `configure` in trusted publication code, normally OnConfigurationSaved. Use a stable nonempty contract ID, distinct nonempty local and default peer codes, a receive mode (`next`, `greater` or `any`), and optional aliases as defined in the protocol. This defines a binding. Create the corresponding local rows and provision privileges separately. Configure both sides with reversed addresses. An open agreement pins the contract and local address. The configured default partner does not authorize access to other peers.

`grant` adds an ACL entry for an existing user email, site number, exact peer address and plan. A conflict leaves the existing entry unchanged. Use only the rights needed for this role. A live operation checks identity again, requires the actual principal without substitution, and checks the plan site, the pair and its visibility. The exchange ACL supplements database access, site membership, SELECT and row policies. A publication or rights change can make a saved request fail.

| Right | Use |
| --- | --- |
| `configure` | Set up or extend a channel, change its receive mode or suspend access |
| `close` | Estimate the number budget and coordinate closure |
| `record` | Register explicitly, check a registration, add a recipient, attach pending work or send back |
| `erase` | Remove registrations independently of a receipt |
| `export`, `import` | Issue or select changes and receive changes respectively |
| `read`, `write` | Access member data and apply permitted changes |
| `absent` | Access an absent key where required by the runtime |
| `scope` | Reserved ACL token. It grants no bypass of row policies |
| `ack` | Process an acknowledgment or an empty message |
| `any` | Read on a channel configured for any number, even with a stricter read request |
| `send_back` | Request reverse registration, together with `record` |

Use a site administrator with the corresponding grant for channel administration. `suspend` toggles one granted capability of another user for this peer and site on an active channel. `set_number_mode` changes the active local receive policy. Neither call changes the peer's policy. Use the new policy on the next request.

### Opening, extension and closure

```text
a_exchange_setup(ctx a_ctx,p text,node uuid,cycle uuid,operation_id uuid, action text,remote jsonb DEFAULT NULL) → jsonb
a_exchange_extend(ctx a_ctx,p text,node uuid,cycle uuid,remote jsonb DEFAULT NULL) → jsonb
a_exchange_close(ctx a_ctx,p text,node uuid,cycle uuid,op uuid,purpose text, action text,remote jsonb DEFAULT NULL) → jsonb
a_exchange_budget(ctx a_ctx,p text,node uuid,cycle uuid, sends bigint,reads bigint,restart boolean DEFAULT false) → jsonb
```

Both peers call `setup`. Agree out of band on fresh nonzero `cycle` and `operation_id` values and use those same two UUIDs on both sides. Persist each successful output and pass it as `remote` to the other side's next step. Commit each local step before sending its output.

| Action on each side | Input | Local stage after success |
| --- | --- | --- |
| `offer` | SQL NULL, free or closed peer | `preparing` |
| `agree` | Opposite `preparing` offer | `prepared` |
| `commit` | Opposite `prepared` response | `committed` |
| `open` | Opposite `committed` response | `active` |
| `cancel` | SQL NULL while preparing or prepared | `cancelling` |
| `cancelled` | Opposite `cancelling` response | `cancelled`, restoring previous peer state |

Verify both sides are active before issuing data. A first open adopts the local peer counters. Reopening after closure resets them. Open binds unassigned registrations to the new channel. Never attach a previous channel's queue. Retry the same step with the same input after a lost response. Once committed, complete the opening sequence. Do not improvise a unilateral rollback.

**Active channel during an upgrade.** Keep the channel, contract ID and existing mappings. An older offer can include extra dependencies. While offers differ, use only common types with compatible shapes, domains and address mappings. Check pending files against the current content and receive policy. The tested case covered a compatible object, its archived bytes, a message in transit and a delayed acknowledgment. A version number alone cannot establish compatibility for other data. A mismatch on `extend` leaves the channel active. Once both configurations are compatible, call `extend` on each side without `remote` to obtain fresh active offers. Compare the [normalized descriptors and domain names](exchange-protocol.md#agreement-descriptor). Pass each offer to the other side's `extend` on the same channel. This can add domains. Existing IDs and address mappings stay fixed. A new identity for a mapped address requires coordinated closure and a new cycle.

**Before a new setup.** Review both published configurations with their administrators. Compare each plan's shared name, contract ID, content, reachable types, field definitions, aliases and UUID domain names using the [descriptor rules](exchange-protocol.md#agreement-descriptor). The same domain name can have different local UUID suffixes. Use `this_node`, `node_by_code` and `node_status` to check local identities, reversed addresses and readiness on each side. The public API has no read-only operation to compare the two setup offers in advance. If compatibility is uncertain, defer setup until the administrators have aligned the configurations. Calling `setup` with `offer` records the operation and reserves the peer. Repeating it can return the original offer even after publication.

**Recovering an unfinished setup.** An `agree` failure such as `exchange_contract_mismatch` leaves the local offer in `preparing`. Check both peers separately. A successful `agree` on one peer leaves it `prepared` even if the other peer refused. A local `cancel` records `cancelling`. No failure automatically releases either peer.

**Before publishing an upgrade**, check whether either peer has already completed `agree` in this cycle. A peer in `cancelling` may have reached that stage from either `preparing` or `prepared`. Check the recorded steps. If either peer agreed and you are cancelling, finish cancellation on both peers before a publication that changes the [agreement descriptor](exchange-protocol.md#agreement-descriptor). An upgrade from 2.0.17 can change the set of reachable types even when the contract ID stays the same.

1. Stop advancing setup on both sides. Confirm that **neither** side has committed to opening. If either has reached `committed`, complete the opening sequence. Preserve the original cycle, operation ID and responses. If neither peer completed `agree` and incompatible offers stalled setup on 2.0.17, publish the corrected runtime on both peers, keeping the same nodes, addresses and contract.
2. On each `preparing` or `prepared` side call `setup` with the original IDs, action `cancel` and SQL NULL for `remote`. Commit locally and save the `cancelling` response. For an already `cancelling` side use the saved response. If lost, recover it by repeating that same `cancel`. A saved response may contain the old descriptor or dictionary.
3. On each side still `cancelling` call `setup` with `cancelled` and the **other** side's original `cancelling` response. Commit each successful step. If one side already finished, keep its original `cancel` output for the other side. A lost completion response can be recovered with the same `cancelled` input. If a peer that completed `agree` reports `exchange_contract_mismatch` after publication, stop and compare the saved descriptor and bindings with the [cancellation checks](exchange-protocol.md#establishing-and-changing-a-channel). Repeating `cancel` returns the original response. Keep the responses intact and resolve the incompatibility before retrying.
4. Confirm `cancelled` for the old cycle on **both** sides and verify each peer's restored `local` or `closed` state. The previous closed channel, counters, history and local registrations are retained. Align the configurations before trying again. Start `offer` through `open` with fresh shared cycle and operation UUIDs on the same nodes. Verify the first delivery and acknowledgment for pending changes.

`budget` checks proposed `sends` and `reads`, each from 0 through 9,999,999,999, against the file number ceiling. It returns node status plus `needed` (sum plus one if `restart`) and `sufficient` (number capacity in both directions). Schedule a new cycle before exhaustion.

For `close` choose one fresh operation UUID `op` shared by both sides and a fixed `purpose` of `disconnect`, `rotate` or `emergency`. Both issue `drain` with SQL NULL to enter closing. Stop new issuance by agreement, finish pending work, then both `inspect` with SQL NULL. Exchange each preceding receipt for `freeze`, `approve` and `finish`, in that order. Inspect is repeatable while closing. Freeze checks crossed counters except for emergency closure. Approval and finish check both frozen checkpoints. No data reconciliation occurs on emergency closure. Finish returns the remaining queue to local unnumbered state and preserves channel history.

## Write and registration API

```text
a_exchange_write_context() → jsonb
CALL a_exchange_auto_fill(enabled boolean)
CALL a_exchange_recipient(p text, node uuid, include boolean DEFAULT true)
CALL a_exchange_clear_recipients()
CALL a_exchange_set_sender(ctx a_ctx,p text,node uuid)
```

These calls use the current server write scope. Each nested write has its own scope. `write_context` reports `load_mode`, `sender`, `sender_plan`, `auto_fill`, `recipients`, `replacement` and `filter`. During BeforeWrite, automatic membership starts with the non-retired peers of eligible plans. `auto_fill(false)` reduces the current list to explicit additions. Enabling the flag alone need not reconstruct a cleared list. `recipient` adds or removes one peer of a plan containing the type. `clear_recipients` empties both lists. `set_sender` establishes an authorized import source for an eligible local write. An incoming item already has a bound sender and scope. It cannot be redirected by a nested callback.

A write can register for other plans and peers. The sender is excluded from ordinary forwarding. Independent register replacement has its own pending-change semantics described below. In load mode a child can refer to a missing parent and movements can refer to a missing document, including without any plan. These objects need never arrive. Write zones, acceptance, routing and collision policy belong to the configuration.

```text
CALL a_exchange_record_changes(ctx a_ctx,p text,node_refs uuid[],target text DEFAULT NULL, keys jsonb DEFAULT NULL)
a_exchange_is_change_recorded(ctx a_ctx,p text,node uuid,target text,key_data jsonb) → boolean
CALL a_exchange_delete_change_records(ctx a_ctx,p text,node_refs uuid[],target text DEFAULT NULL, keys jsonb DEFAULT NULL,up_to_message_no bigint DEFAULT NULL)
```

`node_refs` is a one-dimensional UUID array without null elements. Peers are deduplicated. For a single target, supply `keys` as one local key object or a nonempty array of them. Use local names and values, before wire conversion.

| Key family | Object fields |
| --- | --- |
| Reference | `ref` with the typed reference |
| Independent | `filter` with the main column names and values, or `{}` as its value for whole-register replacement |
| Recorder | `recorder_type` with the local document table name and `recorder` with its local reference |

Supply all key components for registration. Independent record, erase and probe operations ignore non-main dimensions supplied alongside the key. Selection only accepts main fields and can match a partial key. A probe with a missing required key component returns false. SQL NULL for `keys` selects all current keys of the target for registration, or all its queued keys for removal. Omitting both target and keys requires one peer and covers the plan. Use that operation explicitly to seed preexisting data. A second write replaces the change identity and clears the first issue number for the affected key. `is_change_recorded` tests one key under the current reader's access. A missing registration returns false. It does not create a queue entry.

For removal by number pass exactly one peer, null target and keys, and `up_to_message_no`. Only numbered entries through that number in the matching queue qualify. In the same read, with identical context, plan, sender and header ACK, this uses the receipt right. Otherwise it is an independent erase. Local removal accepts negative integers and uses the low 32 bits. Zero removes a zero-stamped registration and leaves unnumbered work pending.

### Content changes and history

A switch from automatic to manual preserves pending entries and their numbers. Changing order affects subsequent selection. Leaving a plan removes this plan/type pair's registrations across peers, including issued entries. It leaves other plans and archived messages intact. Returning a type does not register existing data. A probe for an excluded historical member can return false after authorization and key checks. New registration requires membership.

Keep the contract ID for compatible participation changes. The server preserves the agreed shapes and names of historical members. A formerly unnecessary domain can remain pinned in an existing dictionary. First use of a new domain requires compatible publication on both sides and extension. If `exchange_contract_changed` identifies an incompatible type, restore its original shape or close the pair and coordinate a new contract and cycle. Silencing validation or deleting the old dictionary loses the ability to interpret old messages.

A plan in use cannot simply be dropped. Coordinate closure, settle outstanding work, preserve history and remove the plan through publication. Removing the whole plan invalidates active grants and suspensions. Recreating a name with a fresh metadata ID creates a distinct plan. Reusing an archived ID with a different peer identity can fail with `exchange_peer_mismatch`. Provision new permissions explicitly.

If 2.0.17 removed a plan before the upgrade, grants for future addresses can survive without a binding. When publication creates a missing binding, it clears grants and suspensions for that metadata ID before OnConfigurationSaved can grant access. This applies even if an intervening publication contained no plans. A continuing binding retains its permissions. If 2.0.17 already recreated the plan, review the active grants and suspensions against the intended policy. The upgrade cannot distinguish inherited permissions from deliberate assignments in that case.

## Dispatch and transaction boundary

Use trusted configuration SQL. The API does not grant client roles direct EXECUTE on private helpers. A remote application enters through a published `CustomTrigger` marked with `exchange_operation$` equal to `sys_exchange_operation.export$` or `sys_exchange_operation.import$`. Declare one memory input type and one memory output type with the following exact fields. Bind the trigger and both types to the intended site. Apply request admission and authentication before dispatch.

| Operation | Input fields | Output |
| --- | --- | --- |
| Export | `node_code$` sys_string, `expected_channel_id$` sys_uuid, `export_id$` sys_uuid, `retry_message_no$` sys_exchange_number | `message_json$` sys_string |
| Import | `message_json$` sys_string, `allowed_mode$` sys_string | `result_json$` sys_string |

```text
CALL a_exchange_require_entry(ctx a_ctx,direction text)
```

At entry, pass the exact direction `export` or `import`. This checks the linked operation, principal, dispatch target and ready phase. Use the exact input code to resolve the peer. Require a nonzero channel UUID. For a new export or retry by ID require a nonzero export UUID and zero or omitted retry number. For a numbered retry normalize an omitted or zero ID to SQL NULL. On import, map an omitted mode to SQL NULL. A supplied mode must match the configured one. Do not add a generic request `operation_id`. The server verifies the returned string against the finished operation and rejects extra output, an unfinished call or an altered body.

A trusted non-trigger caller also needs an authenticated context. Keep the entire local send or receive sequence on one connection in one transaction. Finish or cancel it before starting another. The private phase machinery, queue, work tables, admission, entry validation performed by dispatch and codec functions are implementation details. Only a **committed** result can leave the process. A failure, refusal, serialization error or interrupted transaction requires rollback. Cancellation clears operation state, without undoing SQL effects already performed. Roll back the transaction or a prior savepoint to undo those effects. A linked request still needs a completed operation before returning. No automatic delivery, retry, convergence or conflict resolution service is provided.

### Selecting and issuing

```text
CALL a_exchange_select_changes(IN p text,IN peer uuid,IN n bigint,OUT items jsonb, IN in_filter jsonb DEFAULT NULL,IN expected_dictionary uuid DEFAULT NULL,IN handler regprocedure DEFAULT NULL)
CALL a_exchange_select_changes(IN ctx a_ctx,IN p text,IN peer uuid,IN n bigint,OUT items jsonb, IN in_filter jsonb DEFAULT NULL,IN handler regprocedure DEFAULT NULL)
CALL a_exchange_begin_write(IN ctx a_ctx,IN p text,IN peer uuid,IN expected_channel_id uuid, IN export_id uuid,OUT header jsonb)
CALL a_exchange_end_write(p text,peer uuid,n bigint,wire_text text)
CALL a_exchange_cancel_write(p text,peer uuid)
CALL a_exchange_export_message(IN ctx a_ctx,INOUT result a_result,IN p text,IN peer uuid, IN expected_channel_id uuid,IN export_id uuid,OUT message_text text,IN in_filter jsonb DEFAULT NULL, IN retry_no bigint DEFAULT 0,IN expected_dictionary uuid DEFAULT NULL,IN handler regprocedure DEFAULT NULL)
```

The overload with `ctx` performs local selection. It accepts nonnegative `n`, uses the low 32 bits including zero and returns an item array without issuing a channel message. Free peer counters likewise use unsigned 32-bit normalization within the input type's range. Local selection can stamp registrations. Do not use it as a read-only preview.

For normal file issuance call `export_message`. It returns the exact text to transmit. Pass SQL NULL for the default filter, dictionary and handler. A positive `retry_no` requests the archived message of that number with no filter. Repeating an export UUID checks the original actor, site, contract, filter request and applicable dictionary. The server rechecks current permissions, source queues and disclosed data. Never recompute an already issued body as a substitute for a retry.

For retry identity see [TypeSer selection identity](exchange-protocol.md#typeser-selection-identity). A key permutation inside one filter can match the saved request. Reversing distinct selection parts cannot.

For a new file the lower-level sequence is `begin_write`, zero or more selections **without** `ctx`, then `end_write`. Begin returns the header. Pass its `message_no` for normal selection. End requires the destination, that same number and the exact PostgreSQL JSONB text of the protocol object with the accumulated item array, empty if no selection occurred. It archives the body and advances the counter. Call `cancel_write` in the writing or selected phase to abandon the sequence.

- One filter is a JSON array of objects containing local `type` and optionally `keys` (nonempty array of local key objects). Use all type entries or all key entries. Key selection cannot mix reference and register families. Repeated type entries combine their keys. SQL NULL and an explicit empty outer filter `[]` both cover the plan. Dictionary and retry checks distinguish these two requests. With any supplied file filter pass the current `(a_exchange_plan(p)).dictionary` UUID as `expected_dictionary`.
- The file wrapper also accepts a sequence of filter arrays or parts with exactly `source` (peer UUID), `number` (nonnegative integer) and `filter` (one filter or JSON null). Selection may read another peer's queue under both sets of permissions. Its stamp can differ from the file number and then uses the low 32 bits. The header always addresses the destination. Preserve part order.
- A first selection stamps only unnumbered changes. Subsequent selection can include them again without changing their first stamp. Selection and stamping precede the send decision, including `ignore`. A later write creates a new unnumbered registration.

### Reading, applying and acknowledging

```text
CALL a_exchange_read_message(IN ctx a_ctx,IN p text,IN message_text text, OUT session jsonb,IN allowed_mode text DEFAULT NULL,IN reserve_receipt boolean DEFAULT false, IN read_mode text DEFAULT NULL)
CALL a_exchange_begin_read(IN ctx a_ctx,IN p text,IN header jsonb, OUT session jsonb,IN allowed_mode text DEFAULT NULL,IN read_mode text DEFAULT NULL)
CALL a_exchange_apply_items(IN ctx a_ctx,INOUT result a_result,IN p text,IN sender uuid, IN items jsonb,OUT stats jsonb,IN handler regprocedure DEFAULT NULL,IN source_role text DEFAULT 'universal')
CALL a_exchange_end_read(p text,sender uuid,n bigint)
CALL a_exchange_cancel_read(p text,sender uuid)
```

1. Prefer `read_message` with the original JSON string. It validates the envelope, opens the header and prepares the complete item list. `session` contains `sender` (local peer UUID), `number` and `ack`. Pass `reserve_receipt = true` when planning to remove acknowledged registrations so the affected keys are included in lock acquisition. Reservation itself removes nothing. `allowed_mode` asserts the configured policy. `read_mode` can narrow the read as defined in the protocol.
2. A trusted caller handling an already validated header can use `begin_read` instead. This leaves the operation in the reading phase. `apply_items` then performs preparation. Do not call both begin variants.
3. If application policy accepts the receipt, call `delete_change_records` explicitly using the session sender and ACK, normally before application. Receipt context is available in reading, prepared and applied phases. Only use the acknowledgment for the agreed cycle. Removing registrations does not release archived bodies.
4. Pass the original `items` array, same authenticated context and sender to `apply_items`. The output has `status` = `accepted`, `number`, `ack`, `removed`, `applied`, `deleted`, `deleted_noop`, `ignore` and `send_back`. Counts describe this application, including decisions to skip a change. The sender's role is a local configuration input.
5. Call `end_read` with the sender and message number. A prepared empty list may go straight to end, which performs empty application. End records acceptance, advances the receive high-water mark and handles body release. Return the verified summary as JSONB text. Commit before acknowledging success. `cancel_read` works in reading, prepared and applied phases, subject to the transaction rule above.

### Decisions and failure recovery

Pass a schema-local `regprocedure` for an invoker-rights function `(a_ctx, jsonb) → jsonb` returning one value. It must not grant EXECUTE to `r1_runtime`. The event contains `plan`, `node`, `number`, `direction` (`send` or `receive`), `source_role` (null on send), `target`, internal `key`, `kind`, original `item`, proposed `data`, visible `local` rows and `registration`. The last is null or an object with `id`, `number` and `channel`, with nullable number and channel. Use the event to decide. Do not rewrite the packet.

| Result | Effect |
| --- | --- |
| `{}` or `action` = `auto` | Send the selected state. Receive as accept, except when `source_role` is `slave`, a pending local registration exists and the item is not a deletion. That case is ignored. `universal` is the default. `master` is also supported. |
| `ignore` | Skip sending or applying this item. An accepted packet can contain ignored items. |
| `refuse` | Fail the operation. |
| `delete` on send | Send a deletion for an ordinary object or empty `rows` for a register set. Settings remain an object. Requesting deletion of a predefined object fails the operation. |
| `accept` on receive | Apply under current rights and write checks. An absent object deletion can complete as a no-op. |
| `send_back` boolean on receive | Independently request registration toward the sender, including after ignore. |

The object's own identity determines eligibility for [deletion](exchange-protocol.md#data-message). An ordinary object may have attributes that refer to predefined records. For a predefined identity the sender raises `exchange_protected_deletion` internally. The public `CustomTrigger` returns `exchange_refused`. The entire selection fails, including earlier items. No file, number or acknowledgment is issued. Correct the handler and retry with the unused `export_id`. This check applies to new selections. It cannot repair an invalid file already issued. Preserve its archived bytes.

Return only `action` and, on receive, optional `send_back`. Applying an object, actual deletion or recorder set can consume a pending sender registration. An independent set keeps its separate registration. With send-back, create a registration when the previous one was consumed or absent. An applied independent set under `master` or `slave` also refreshes it. A concurrent change invalidating the observed decision can fail the transaction.

On access denial, restore the intended grant or configuration before reattempting. Never bypass hidden rows by replacing them with an empty set. On a gap, recover the missing file or explicitly coordinate a different permitted policy. On a lost export response reuse its original identity. On a changed fingerprint or address, stop processing that packet and verify the channel and original bytes. On a failed phase roll back all local effects. Explicitly restart from a fresh snapshot after a serialization failure when application policy permits it.
