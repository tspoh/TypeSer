# Data exchange protocol `typeser-exchange/2`

This specifies the file format and peer state machine implemented by TypeSer 2.0.18. See [Exchange plans and server API](exchange-plans.md) for local procedures, permissions and application decisions. The parties agree application data definitions, identities and mapping out of band. This protocol moves data. It does not install a configuration, select a transport, authenticate a remote party, reconcile databases or guarantee delivery.

## Conventions

Send UTF-8 JSON. Field names and string identifiers are case-sensitive. Unless a table says otherwise, every listed field is required, appears exactly once and cannot be null. Do not add extension fields. Arrays preserve order. A missing member, an empty string, an empty array and JSON null are distinct. A sender must never repeat an object key, including in nested objects. TypeSer checks unique keys on the raw message. Control calls take parsed JSONB, where duplicate keys may already have collapsed. Validate control input before conversion. A receiver must never rely on an unknown control field being preserved.

| Term | Encoding |
| --- | --- |
| UUID | String with 32 lowercase hexadecimal digits in groups of 8, 4, 4, 4 and 12 separated by hyphens. Nonzero unless a scalar field explicitly permits zero |
| Name | Wire name from the agreed dictionary. TypeSer aliases match `^[a-z][a-z0-9_$]*$` and occupy at most 63 bytes. Preserve trailing dollar signs |
| Address | Exact nonblank plan node code as a JSON string. No case conversion or trimming when comparing. Sender and destination differ |
| Number | JSON integer from 1 through 9,999,999,999. Use plain decimal digits, no quotes, fraction or exponent. An ACK or high-water mark may also be 0 |
| Mode | One of `next`, `greater` and `any` |
| Contract | Nonblank identifier string agreed by both parties for the plan |

The transport carries an intact message string or a control object. Routing, framing, storage, authentication, caller identity, permission checks and trigger input and output are separate. A transport may wrap these values but must unwrap them before protocol processing. In particular `export_id`, `retry_message_no$`, `allowed_mode$`, source role, selection criteria, dictionary version UUID, handlers and receipt reservation are local parameters. They are absent from the data message.

## Dictionary and domains

Maintain a bijection per plan from each local table or type name to a shared name. Within each owner map local column names to shared names. Map predefined member names within each type separately. Use the forward map to send and the inverse map to receive. Unmapped names retain their spelling. A field alias on a stored row changes the corresponding JSON key, including when used in a filter. Synthetic union fields follow the [union encoding rules](#field-encoding). It never changes protocol field names such as `type` or `ref`. Map nested fields in the declaring type's scope.

TypeSer takes a local settings object with optional `types` (local type → name), `fields` (local owner → local field → name) and `predefined` (local owner → local member → name). The default is `{}`. Reject nonexistent entries, collisions in one scope, and reserved wire type names starting with `a_` or `pg_` or equal to `md_dynamic_view` or `sys_event_log_entry`. For example, a local rename on one side can keep the previous shared name. The other side retains the previous spelling. Agree both directions before transferring data.

### Agreement descriptor

Build the same current descriptor on each side. An independent peer may provision the agreed descriptor verbatim from its configuration contract. Check it against the locally supported fields and domains. The offer carries a structural description for comparison. It cannot reconstruct a database or its business logic. The descriptor is an object containing `plan` (shared plan name) and `types` (object keyed by shared type name). Set the plan name independently. Seed the type graph with content members only. The plan itself appears in the type map only if reached as a dependency. Follow transferable field types of members, nested structures, union branches and allowed type choices. An ordinary reference alone registers identity. Do not recurse into fields or type lists of an out-of-plan referenced table. Keep separately the history of agreed names and shapes.

| Type property | Value and presence |
| --- | --- |
| `kind` | Exact metadata class name, e.g. `md_catalog`, `md_document`, `md_exchange_plan`, `md_number` or `md_independent_info_register` |
| `storage` | One-letter string. `t` for a table, `d` for a scalar domain, `u` for a reference union, `c` for a composite, `s` for a nested structure with a row definition. Reference and row helper types are represented by their application types |
| `content` | Only on a current member. `ref` for an object or singleton, `info_key` for an independent set or `recorder` for a recorder set |
| `period` | Declared register periodicity string when present. Preserve the exact published token |
| `base`, `constraints` | For scalar domains, declared PostgreSQL base type string and array of check-expression strings, including an empty array when defined. Compare as data. Never execute received expressions |
| `predefined` | Sorted array of mapped predefined names when present |
| `members` | Sorted array of shared reference target names for a reference family when present |
| `fields` | Object keyed by shared column name for content and structured values with fields, absent on an identity-only table |

Use UTF-8 byte order for sorted name arrays. Omit absent descriptor properties, including null properties after recursive null stripping. Each field definition is a value object with the following properties as applicable.

| Property | Definition |
| --- | --- |
| `kind`, `role` | One-letter storage role and the metadata role string when present. Preserve the exact pair. Codes include `s` for standard fields and scalar/reference branches, `a` for attributes, `d` for dimensions, `i` for information resources, `r` for register resources, `e` for system enumerations, `t` for arrays and `q` for type tokens. For a list the declared target describes an element |
| `target` | Shared name of the declared scalar, table, union or nested type when named. A direct reference names its table |
| `main_filter` | Boolean on published attributes. True for included dimensions or period of an independent register. False for other attributes. A synthetic branch of a scalar/reference union can omit both `role` and `main_filter` |
| `use_for` | Published applicability token when present. `for_item` and `for_folder` limit the field to that object variant. `for_folder_and_item` allows both |
| `semantic` | Original standard name for the published date, hierarchy, owner, posting, movement, period and other semantic columns where present. Posting uses `posted$`. Keep this token when aliasing the column |
| `members`, `choices` | Sorted arrays of allowed shared reference targets or type-token targets respectively when defined |
| `system_enum`, `values` | Mapped system enumeration name and sorted array of allowed symbolic value names when defined |

For `md_scalar_ref_union` (storage `c`), `fields` describes the available branches. The standard local names `b`, `n`, `s` and `t` identify scalar branches by their `target` domain. The `r` field lists the permitted reference types in `members`. A field alias can change a synthetic key in this descriptor. Retain the mapping to the local branch when encoding and decoding. For `md_ref_union` (storage `u`), `members` belongs directly to the type and only references are allowed. Type aliases apply to the shared names in `target` and `members`.

Compare JSONB structures, including arrays. In the received descriptor TypeSer removes local type properties `numbering`, `auto_numbering`, `check_unique` and `series` and field properties `required` and `master` before comparing. Those properties do not authorize local writes. Unknown remaining descriptor properties can prevent agreement. Content order and automatic registration are local decisions.

## Establishing and changing a channel

Before reserving a new peer, compare the [published configurations](exchange-plans.md#opening-extension-and-closure) using the descriptor rules above. Verify reversed destination codes, contract, normalized types and UUID domain names. TypeSer has no separate public setup comparison call. Defer setup when compatibility is uncertain. A local `offer` changes state. Only an active pair can obtain an extension offer without starting a new setup.

Either party may coordinate. Agree a new channel UUID and setup operation UUID out of band. Allocate both only once. A is the initiator for coordination, B its counterpart. The protocol is symmetric. Both sides create local offers before processing the opposite offer. Commit each successful step locally, keep its exact response for recovery and exchange it with the other side.

| Setup or extension field | Required value |
| --- | --- |
| `channel`, `operation` | Shared UUIDs for this incarnation and setup operation |
| `stage` | State string produced by the step below |
| `node` | UUID of the sending database's own plan node. Stable for the channel. Do not rewrite its suffix |
| `from`, `to` | Sending address and receiving address in that order |
| `contract`, `numbers` | Contract identifier and sender's configured receive mode. Each endpoint enforces its own policy |
| `descriptor` | Agreement descriptor at the time the response was first generated |
| `domains` | The sender's saved mapping from shared catalog, document and characteristic type plan names to four lowercase hexadecimal UUID suffix digits. Values are unique within this map. For agreement the two sides must have the same keys. Suffixes can differ |
| `addresses` | Object mapping shared plan names to arrays of distinct, exact nonblank node codes. TypeSer emits the available local and non-retired peer addresses in byte order |

| Step by A and by B | Required prior local state and remote input | Output stage |
| --- | --- | --- |
| `offer` | Free or closed, no remote input | `preparing` |
| `agree` | Preparing and opposite preparing offer | `prepared` |
| `commit` | Prepared and opposite prepared offer | `committed` |
| `open` | Committed and opposite committed offer | `active` |
| `cancel` | Preparing or prepared, no remote input | `cancelling` |
| `cancelled` | Cancelling and original opposite `cancel` response | `cancelled` for this cycle, peer restored to `local` or `closed` |

For `agree`, `commit` and `open` check the reversed addresses, same contract, channel, operation, normalized descriptor, matching domain names and expected stage. At `agree` bind the remote node UUID and dictionary. For each plan bind the intersection of the two address lists to the corresponding local references. The pair's two addresses must both resolve. Later steps retain the bound node and domains. Wait for both open confirmations before exchanging files.

**Retries.** Keep the original responses and IDs. Repeating a completed setup step with the same input returns its recorded result. TypeSer compares the input as JSONB. Whitespace and object member order can change without changing that value. A different input fails. Once cancellation starts, earlier opening steps are stale. Publication does not refresh a saved `offer` or `cancel`. In particular, a newly generated `cancel` can contain a current descriptor alongside the dictionary saved at `offer`.

**Bilateral cancellation.** Check each endpoint separately. A rejected `agree` leaves that side `preparing`. Its peer may already be `prepared`. Stop advancing and confirm that neither side has committed before either issues `cancel`. After commitment complete the opening sequence. Each side records `cancel` locally and sends its `cancelling` response to the other side as input to `cancelled`. Relay only committed outputs from the intended peer over a trusted transport. The response carries no independent proof of origin.

- Check the required response fields, `cancelling` stage, reversed addresses, contract, channel, operation, nonzero node UUID and valid number mode. The address list for the declared plan must include both codes. Check the structure of the domain map and [descriptor](#agreement-descriptor), including nested fields. When present, `members` and `choices` are arrays of names, `target` is a name string and `main_filter` is a boolean. Omit absent properties. Explicit JSON null is invalid for these properties. Extra setup envelope properties are outside the contract.
- Before a successful **local** `agree` the receiver has no bound remote node or domain dictionary. Differences in the offered type graph or domain names do not prevent cancellation. No mapping is established. After local agreement the receiver still checks the normalized descriptor, domain names, bound remote UUID and exact dictionary.
- If either side completed `agree`, finish mutual cancellation before publishing a different descriptor. A bound peer checks the saved response against its **current** normalized descriptor. A mismatch returns `exchange_contract_mismatch` even if the UUID dictionary still matches. Replaying `cancel` cannot refresh the descriptor in that response.
- The `cancelled` response confirms local completion. The opposite side needs the original `cancelling` response even if this side finished first. If the remaining peer had no successful local `agree` and an older runtime rejected the incompatible offers during cancellation, update that peer and resubmit the saved input. Recover missing outputs by replaying the original step. Follow the [recovery sequence](exchange-plans.md#opening-extension-and-closure) and wait for both confirmations before using a fresh cycle and setup operation.

For an extension, keep the active channel. Check the published configurations, then obtain fresh `extend` offers from both sides after alignment. Each side generates an active offer with the existing operation, channel, node, descriptor and previous domains plus new ones. Each processes the opposite offer, retaining every previously bound domain. Extension does not replace peer identity or the address map. A type leaving content may remain reachable by reference. Reentry must respect its historical definition. A new incompatible wire shape, name or domain requires a coordinated transition to a new contract after closing affected channels. Deliver outstanding files first.

## Data message

| Object | Fields |
| --- | --- |
| Root | `protocol` string exactly `typeser-exchange/2`, `header` object, `items` ordered array, possibly empty |
| Header | `exchange_plan` shared plan name, `from` and `to` exact addresses, `channel_id` channel UUID, `contract_id` contract string, `message_no` number, `received_no` ACK |

The root and header are closed objects. Check the inbound address against the local node, the sender against the bound peer and all other identifiers against the live agreement. Each channel has two independent sequences, one per direction. Each item contains `type` (current content's shared table name), `kind` (string from the following table) and `change_id` (nonzero UUID), plus exactly the listed fields.

| `kind` | Additional fields | Meaning |
| --- | --- | --- |
| `object` | `ref` nonempty reference, `data` row | Insert or replace the object's transferable state by identity |
| `deletion` | `ref` ordinary nonempty reference string | Delete that object if present. A missing object can be a no-op. Special and predefined references cannot be deleted this way |
| `info_register_set` | `filter` main key object, `rows` array of complete rows | Replace the group, retaining all groups outside this key |
| `recorder_register_set` | `recorder_type` shared document type, `recorder` nonempty reference, `rows` array of complete rows | Replace this register's movements for this recorder |

Require current membership and the correct key family. Reject unrecognized fields, missing fields, repeated change IDs within one packet and different encodings of the same resolved key. Multiple entries with matching key fields and distinct change IDs can occur in one ordered message. TypeSer compares their item objects excluding `kind`, `data`, `rows` and `change_id` for this check. Apply decisions in message order. A change ID is not a cross-message deduplication key.

### Rows, sets and order

Use one object containing every applicable dictionary column plus explicit null for every inapplicable column. Use the mapped name, never a numeric field ID. The identity is separate. Exclude `ref$`, `predefined_name$`, `version$` and the physical tree helper `parent_id$`. For settings omit `description$` and preserve it locally. Settings must already exist. Include other transferable standard fields, including deletion marks and posting state where declared. A marked row is still an object. A deletion item has no row.

The independent `filter` contains exactly the main dimensions and main period, when declared. The value `{}` selects the entire register when no fields participate. Rows include **all** dimensions and the period where applicable, even if excluded from the filter. Supply values at the declared period boundary. TypeSer truncates row periods to the start of their second, day, month, quarter or year as applicable. Use a full unique dimension key per row after normalization. Never use null as a dimension or period. Recorder rows carry the recorder and positive strictly increasing `rn$`. The recorder must be an allowed document type. In both set forms `rows` equal to `[]` removes all rows in the specified group. A missing document or parent can remain missing indefinitely.

TypeSer emits independent rows in ascending period-first order followed by all dimensions in declaration order. Compare the following tuples lexicographically. Category comes first, then the union member's UTF-8 bytes if present, then numeric value and finally UTF-8 bytes. Absent components compare equal to one another and sort last. The reference UUID suffix is excluded from comparison.

| Category | Sort value |
| --- | --- |
| 0 | Null |
| 1, 2 | Boolean as 0 or 1, then decimal numbers in their own category |
| 3 | String, temporal string or first 32 characters of a reference UUID |
| 4, 5 | Predefined name, then enumeration member name in its own category, empty name for empty enumeration |
| 6, 7, 8 | Node code or empty string, type name, settings singleton respectively |

Resources and attributes do not contribute to group order. Keep the agreed dimension order outside JSON object key order. The file generator appends selection parts in call order. Within a part its main priority is settings, characteristic plans, catalogs, documents and then registers. It uses content position, requested key position where applicable, first selection number and reference/key order as tie breakers. It compares UUID text by characters 20 through 36, 15 through 18, 10 through 13 and 1 through 8, concatenated using one-based positions. Receivers preserve the supplied sequence.

## Field encoding

Use the descriptor of the declaring type. A string is never a substitute for a number or boolean. No implicit rounding, truncation, missing-field default or conversion of JSON null to an empty string is portable. Require lossless conversion to the destination domain and enforce its constraints.

| Value | JSON representation |
| --- | --- |
| Boolean | `true` or `false` |
| Integer | Integral JSON number in the signed 32-bit range |
| Decimal `numeric(p,s)` | Finite decimal JSON number. Precision p at most 15, at most s fractional digits after trailing zeros are removed, absolute value strictly below `10^(p-s)`. Preserve scale on replay. Use decimal arithmetic |
| String | JSON string including possibly `""`. Respect the declared character limit. PostgreSQL text excludes U+0000 |
| Scalar UUID | UUID string including the all-zero value. Keep all digits unchanged |
| Temporal | Exactly `YYYY-MM-DDTHH:mm:ss.sssZ` with literal T and Z, four-digit year 0001–9999, valid calendar and clock, millisecond precision. Encode the stored timestamp components with no local time offset. A date uses `YYYY-MM-DDT00:00:00.000Z`. A time without a date uses `0001-01-01THH:mm:ss.000Z` with whole seconds. A date and time can include nonzero milliseconds. Respect any further domain constraints |
| Application enum | Object with `$enum` equal to the shared enum name and `$value` equal to a mapped symbolic name. For empty use `$empty` equal to true instead of `$value` |
| System enum | Object with `$sysEnum` equal to the mapped system name and `$value` one of the declared member strings |
| Type token | Object with just `$typeName`, the shared type name or empty string for no type. A nonempty token must be an allowed table or scalar domain in `choices` |
| Reference union | Object containing `$type` (allowed shared member name) and `$ref` (the corresponding reference encoding), or null for no branch |
| Scalar and reference union | Reference union form, or `$type` equal to `boolean`, `number`, `string` or `temporal` with `$value` holding the non-null scalar of the declared branch. Null denotes no branch. Only one branch can be selected |
| Embedded structure | Recursive row object. Storage `s` permits a null structure. Other ordinary applicable values cannot be null unless the union rule permits it |
| List, nested table, list of types | Array of the corresponding element encoding in stored order. `[]` is empty. Null cannot replace an array. Preserve repeated elements where the application allows them |

For `md_scalar_ref_union` choose one declared branch. The table uses the standard local keys before field aliases. The encoded object has exactly the two keys shown for that branch.

| Branch | `$type` | Other key and value |
| --- | --- | --- |
| `b` | `"boolean"` | `$value` holds a JSON boolean |
| `n` | `"number"` | `$value` holds a JSON number within the target domain |
| `s` | `"string"` | `$value` holds a JSON string |
| `t` | `"temporal"` | `$value` holds the temporal string for the target domain |
| `r` | Shared type name from the branch's `members` | `$ref` holds the [reference encoding](#references-and-address-binding) for that type |

For `md_ref_union` use the last row with the type's own `members`. In either union, JSON `null` means no branch. A typed empty reference selects a member and retains both `$type` and its typed empty `$ref`. A type alias changes the member name in `$type` and any corresponding type name inside the reference. Aliasing a synthetic field such as `n` to `quantity` leaves the scalar tag `"number"` unchanged. The keys `$type`, `$value` and `$ref` are fixed.

Write null for an item-only field on a folder and for a folder-only field on an item. The group discriminator uses the wire name of `is_group$`. Only supported scalar, reference, declared union, type, list and structure fields participate. Do not serialize attachments, tree storage, embedded persistent objects, memory unions, data paths, dynamic views or lists of field descriptors. Do not infer support from an empty choice list.

### References and address binding

| Target | Encoding |
| --- | --- |
| Ordinary catalog, document or characteristic plan object | Sender-domain UUID string |
| Predefined object | Single property `$predefined` containing its mapped member name, verified against the agreed type and local binding |
| Settings singleton | Exactly `{"$settings":true}` |
| Node | Exactly one `$node` property whose value has `plan` (mapped target plan name) and `code` (agreed address). The empty form uses `plan` and `$empty` equal to true |
| Enum | The application enum form above |

For an ordinary reference identify the target from the field, union arm, recorder type or object type. Verify the final four hexadecimal characters against the **sender's** domain for that shared type. Preserve the first 32 characters, including hyphens. Replace characters 33–36 with the **receiver's** four digits for that same shared type. The reverse direction swaps the dictionaries and preserves the same first 28 hexadecimal digits. Never replace an earlier occurrence of the suffix.

A prefix of 28 zero hex digits is the typed empty reference. Permit it as a field value where allowed, never as the identity of a transmitted object or recorder. Other UUIDs starting with 23 zero hex digits belong to the reserved space. Reject a raw UUID that resolves to a predefined identity. References to ordinary absent records retain the translated identity. A missing mapped node, mismatched source suffix or unknown symbolic member is an error. Do not rewrite node codes, scalar UUIDs, change IDs or channel IDs.

## Issuance, replay and acknowledgment

Use durable state per channel and direction. Keep the sent high-water mark, received high-water mark, highest released ACK, export identities, outgoing bodies pending confirmation, accepted incoming messages and fingerprints. Also retain sufficient evidence to recheck access at replay and process late receipts. A first channel can adopt existing counters. A fresh cycle after closure starts at zero. File numbering continues past 4,294,967,295 and fails at exhaustion. Local registration numbers can wrap modulo 2³² and can be zero. They do not extend the file range.

| Event | Required behavior |
| --- | --- |
| New export | Allocate the next sent number, include the current received high-water mark as `received_no` and retain the exact serialized body and request identity atomically. Only transmit after commit |
| Retry by export UUID | Use the same actor, site, contract, channel, selection and applicable dictionary. TypeSer compares the normalized filter, aggregating repeated type entries and sorting keys for identity. It preserves part order. An empty filter is distinct from an omitted filter |
| Retry by number | Request a positive number on the original channel without a filter. If an export UUID is also supplied it must agree. Return saved bytes subject to authorization and availability |
| Successful read | Validate and stage the complete packet. Apply decisions in order and persist the fingerprint, incoming body and outcome in one transaction. Advance received to the larger of the previous value and this number |
| New valid ACK | If the ACK exceeds the highest released ACK and does not exceed local sent, release the outgoing bodies through that ACK on this channel and update visibility evidence. Retain identifiers, fingerprints and history |
| Old, duplicate or future ACK | No additional body release. Do not apply it to another incarnation. A configuration that explicitly erases by receipt number must separately decide whether to trust that number |

Issue an empty `items` array to convey an acknowledgment without new data. It still consumes a number. A positive ACK or an empty packet requires ACK privileges. An ACK is cumulative in this channel. It does not assert delivery of individually skipped numbers. Acknowledging a packet and removing queue registrations are independent. Explicit receipt removal takes only qualifying numbered entries through the specified number. Rewriting a key clears its number and prevents a late receipt from removing the new registration.

### TypeSer selection identity

The [issuing API](exchange-plans.md#selecting-and-issuing) distinguishes absent SQL NULL from an explicit empty selection array `[]`. Both select the plan. Local selection needs no dictionary argument. On first **file** issue any non-null selection, including an empty array or a sequence with an explicit filter, needs the current local dictionary UUID. A missing or stale UUID causes `exchange_dictionary_changed`. A retry by export UUID with a supplied filter needs the original recorded dictionary UUID. Changing it or omitting it causes `exchange_export_mismatch`. With no filter the dictionary argument does not affect retry identity. Reordering the keys of one filter is allowed. Interchanging two distinct parts changes the request. For retry by number omit the filter. Both replay paths recheck current rights, including the original disclosure scope and any separate source peer. A denied replay neither issues another number nor removes registrations.

### Acceptance policy

| Configured policy | Permitted effective policy | Condition on incoming number N and prior received R |
| --- | --- | --- |
| `next` | `next` | N = R + 1 |
| `greater` | `greater` or `next` | Greater accepts N > R, next requires N = R + 1 |
| `any` | `any`, `greater` or `next` | Any permits an earlier, equal or later positive number. Narrower policies keep their conditions |

An absent per-call mode means the configured policy. Under `any` the extra right is required even if the call narrows the check. An already accepted number under `any` with the same fingerprint is processed again, including application callbacks. It does not lower the high-water mark. Reject a changed fingerprint for the same incoming number. Under the other modes an old number is rejected before replay application.

### Serialization and comparison

PostgreSQL 18 emits UTF-8 `jsonb::text`. To reproduce the fingerprint, parse the complete message losslessly, reject duplicate keys and render the parsed object recursively. Order object keys by increasing UTF-8 byte length and then unsigned byte order. Use comma followed by one space between members or elements, colon followed by one space after a member name, and no other whitespace outside strings. Empty containers have adjacent delimiters. Preserve array order. Escape quotes, backslashes and the standard short control escapes. Use lowercase four-digit Unicode escapes for remaining control characters below U+0020. Leave ordinary non-ASCII characters and slashes intact. Use lowercase boolean and null literals. Expand decimal exponents like PostgreSQL numeric output, retaining the resulting fractional scale. Negative zero loses its sign. Compute SHA-256 over those UTF-8 bytes and render lowercase hexadecimal. Compare the normalized **whole** packet including header and item order. Whitespace and key order can change without changing this digest. Changing decimal scale can change it. For an outgoing retry preserve the saved original string.

## Closure receipts

Use a fresh shared close operation UUID, one purpose and the channel being closed. Each reply is a closed object containing `request` (operation UUID), `step` (string below), `channel` (channel UUID), `contract` (contract identifier), `from`, `to`, `plan` (shared plan name) and `payload` (object). Verify crossed addresses and every other identity. The purpose in `mode` is `disconnect`, `rotate` or `emergency`. A checkpoint has exactly `mode`, `sent`, `received` and `ack`, all three numbers nonnegative.

| Step on each side | Opposite input | Reply payload and resulting local state |
| --- | --- | --- |
| `close_drain` | None | `mode` and `state`, with state `closing`. The active channel becomes closing |
| `close_inspect` | None | Current checkpoint. The channel stays closing. Repeat after draining files |
| `close_freeze` | Inspect receipt | Own checkpoint plus `peer`, the 64-character lowercase hexadecimal digest of the opposite checkpoint. Enter frozen |
| `close_approve` | Freeze receipt | Same checkpoint and `peer`. Record approval while frozen |
| `close_finish` | Approve receipt | `mode` and `state` with state `closed`. Detach remaining registrations from the channel and clear their issue numbers |

Hash checkpoints using the same serialization as for messages. At freeze each sent count must equal the opposite received count except in emergency mode. Save both checkpoints. At approval and finish require an unchanged local checkpoint and the stored opposite checkpoint extended by the digest of the local one. Finish requires local approval. While closing, coordinate any final traffic before freeze. Frozen permits an authorized saved export retry, no new file. Repeating a completed transition requires the original input. A new cycle never adopts a receipt from an old one.

## Failures and recovery

| Condition | Receiver or sender action |
| --- | --- |
| Invalid JSON, header, identity, type, field, precision or order | Reject the packet atomically. Correct the origin or agreement before reissuing. Never edit an already accepted file |
| `exchange_number_gap` | Preserve local state and request the expected missing file. Do not advance under `next` |
| `exchange_old_number` | Check the accepted channel and number. Recover the existing acknowledgment. Do not assume the payload was compared |
| `message_mismatch` | Stop and recover the original packet. The same number names different normalized content |
| `exchange_export_mismatch`, `exchange_no_archive` or `export_released` | Check original request identity and history. A released body cannot be obtained by reusing the ID |
| `exchange_access_denied` | Recheck site, principal, rights, row scope and current membership. An archive grants no read privilege |
| `exchange_out_of_plan` | Reject the entire message. A recipient with the old compatible membership may still accept the issued file. Restore compatible membership to process it in sequence when needed |
| `exchange_contract_mismatch` during `agree` or `cancelled` | Check both stages and original responses. Apply the [bilateral cancellation rules](#establishing-and-changing-a-channel) before commitment. Preserve any existing bindings |
| `exchange_stale_setup` or `exchange_setup_unavailable` | Check the current cycle and recorded step. Recover the original input. A reserved peer cannot start a second setup |
| Contract, address, channel or dictionary mismatch on an active channel | Stop the failed transition and preserve the active channel. Check mappings and pending files. Exchange fresh `extend` offers after compatible publication on both sides |
| Application refusal, stale version or transaction failure | Roll back, including receipt effects. Resume only after resolving the cause and determining whether the original operation committed |

A content change does not close the channel. Removed types lose their pending registrations locally. Issued history remains. A later restoration does not backfill rows. Repeating a previously accepted packet under `any` can have new application effects under current membership and policy. Each party must decide which side may edit a record, accept or ignore a change, register a response and resolve conflicting data.
