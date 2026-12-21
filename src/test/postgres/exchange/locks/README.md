# PostgreSQL concurrency checks

Run from the project root in the isolated exchange test environment. The normal
`node src/test/postgres/check-exchange-plan.mjs` run includes `concurrentWrites`.
To run just that group, append `concurrentWrites` to the command.

## Requirements

Use the existing exchange test cluster on PostgreSQL 18, with both dev
configurations published, local session settings and a working
`node src/test/postgres/check-exchange-plan.mjs --preflight`. See
[stand.mjs](../stand.mjs) for the identity, role, database, environment,
registry and snapshot checks. The test cluster needs durable commits,
full-page writes and `wal_level=replica`. Never redirect a run to a normal
development or production database. Stop on an identity mismatch.

Each suite checks the catalog before and after the run. It creates and
publishes disposable models and checks ownership before dropping them. Run
one suite at a time. For timings, leave the machine otherwise idle.
All fixtures, including the reference operation classes, live in the test
tree. No external reference platform or archived measurements are required.

## Complete comparison

The driver uses a new directory for every invocation. A result already on
disk cannot be overwritten by repeating the command. The following example
uses PowerShell. Change the prefix for a fresh run.

```powershell
$driver = 'src/test/postgres/check-exchange-locks.mjs'
$verify = 'src/test/postgres/exchange/locks/verify.mjs'
$base = @(
    'matrix','load','independent','traffic','durable','numbering','replacement',
    'moves','periodic','multi','turns','selection','topology','cascaded',
    'queries','fixed','overlapping'
)
$additional = @(
    'masters','occupied','explicit','slices','snapshot','paths','identity',
    'decision','packets','dynamic','slots','isolation','boundaries','revoked','parents'
)
$prefix = 'current-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')
$names = @()
foreach ($suite in ($base + $additional)) {
    $name = "$prefix-$suite"
    node $driver $name $suite
    if ($LASTEXITCODE) { throw "Failed $name" }
    $names += $name
}
node $verify after @names
if ($LASTEXITCODE) { throw 'Incomplete or inconsistent results' }
```

Use `node $verify before @names` only to read archived measurements from
the earlier runner and its 17 original base suites. The current server
uses different calls, filters and receipt handling. The offline verifier
checks a single SQL digest, PostgreSQL version and pair of persistent
schema OIDs per stage. A partial or diagnostic run cannot substitute for
a full series.

To isolate selected matrix cases, for example, run
`node src/test/postgres/check-exchange-locks.mjs sample matrix Q02 Q05`.
`--quick` shortens the matrix holds and some larger test groups for debugging.

## Reading evidence

The directory `.local/exchange-locks/<name>/` contains setup and end records,
observations in JSON Lines and scenario-specific snapshots. A missing end
record means the run did not finish. Keep failed runs separately.

- `matrix` holds A after its operation for 400, 900 and 1400 ms, then rolls
  both transactions back. The middle series runs in reverse. `P` requires
  the end of B's transaction before release of A begins. `W` requires a
  matching waiter, blocker and granted/requested lock, with B returning
  after release. Server timestamps are Unix microseconds. `waitLowerUs`
  measures observed waiting through the last matching sample. It is a lower
  bound. The observer checks both PostgreSQL advisory key formats as well as
  database lock waits. Keep every matching grant in `samples`. A holder can
  own both share and exclusive locks on the same resource. Only a conflicting
  mode in a sample with that waiter and blocker qualifies as `seen`. The
  offline reader checks the selected grant against the original sample.
  `durable` repeats the key cases with B committing or
  reporting a stale version, verifies both outcomes of A and settles delivery.
- `selection`, `turns`, `decision`, `identity`, `packets` and `topology` cover
  selection, numbering, receipt, replay, recipient changes and order at
  rollback. `multi` and `dynamic` distinguish ordered batches from keys
  discovered later. Test gates hold only the participants expected at the
  gate. In a gated A/B race, the observer checks the separate B → A edge.
- `selection` also tests a concurrent document deletion starting from
  either the document or its recorder set. `deletion-checks` records the
  first result, actual lock modes, versions, archive, acknowledgements and
  final data on both sides. `deletion-entry` exercises the ordinary trigger.
  `deletion-scope` covers another document before and after numbering.
  A document and each set can be selected separately. The packet must
  respect its filter, read the current value of each selected key after a
  wait and preserve every unselected registration. Check the resulting
  rows and queue after each acknowledgement. A stale snapshot must roll
  back before an explicit new transaction. A numbered but unrelated
  document stays outside a filter for another key.
- `numbering`, `paths`, `snapshot` and `slots` check saved codes, shared
  series, hierarchy, version checks, audit and parent or owner dependencies.
  `parents` races a cascade against a descendant edit, a reference replacement
  and an export whose keys sort in reverse tree order. It also checks queue
  registration, explicit data locks, duplicate codes allowed in load mode,
  dependent register groups and movements on a shared stock dimension.
  Both sides exchange the results and acknowledge the changes.
  `independent`, `replacement`, `moves`, `periodic`, `slices`, `explicit`,
  `masters`, `occupied` and `cascaded` cover register writers and editors,
  imports, derived rows, data locks, cascades and nested operations.
- `fixed`, `overlapping`, `isolation`, `boundaries` and `revoked` distinguish
  stale snapshots, native serializable failures, permission changes,
  publication and reference operations. The isolation tests also register
  an entire type or plan after an unregistered write and exercise a separate
  type and an empty export as controls. A fresh attempt is always a separate
  transaction with its own outcome.
- `load` measures 84 rounds, 7,296 individual commits and 12 deliveries of
  128 objects. `traffic` measures separate batches with automatic registration
  and register handlers. The event tuple is `[writer, entry, start, end, done]`.
  Use `end - start` for the operation and `done - entry` for the transaction.
  Throughput uses the first entry and last completion in each round. `queries`
  saves actual plans, buffer use, rows and loops from disposable schemas,
  including filtered selection, first numbering, archive access,
  authorization history, acknowledgement and register access. An
  observed file extension alone is not evidence of a shared logical key.
