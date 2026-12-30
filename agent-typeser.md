# Agent instructions for TypeSer

## Workspace and scope

Work locally in this project. Start with [the README](README.md) and [the platform model](docs/architecture.md). Use the [documentation index](docs/README.md) to find the current public contracts.

The public checkout is the source for platform development and contributions. Application projects depend on `typeser`. The maintainer can link the checkout for daily development and build a tarball to test a release. Package the independent `create-typeser` wizard with `npm run pack:create`. Distribute the minimal empty configuration and the Warehouse demo (`demo_typeser`) with its sites, Warehouse, MCP operations and draft-fill playback. Preserve independent platform tests as standalone fixtures. [Distribution and development](docs/source-authoring.md#three-ways-to-work-with-typeser)

## Writing technical pages for typeser.com

Write each technical page for a business owner and their AI coding agent. The owner should be able to decide what to try and check the result without reading code.

- Use a neutral editorial voice. Address the reader as “you” and name the platform or application when explaining what it does. Reserve first-person language for quoted prompts, interviews and personal accounts.
- Describe TypeSer as an open-source platform for building custom business applications and internal tools with TypeScript and PostgreSQL. Use ERP, inventory and other specific domains in examples, topical guides and relevant keywords. Distinguish applications people can build from examples they can open today.
- Directly below the title, invite the owner to share the page with their agent even if they have no programming experience. Explain what they can achieve together.
- Show a short, copyable prompt tailored to the page. On the website, include the page's canonical URL in the prompt and a **Copy prompt** button that copies the visible text. Keep the prompt readable without JavaScript.
- Start with a business question and a worked example. Explain the decision the owner needs to make, include an exception such as a correction or return, and show the expected result in terms the owner can verify.
- Give the agent links to the relevant demo, source and platform guide. Include the commands and checks needed for the task. Distinguish example-specific rules from platform behavior and proposed work from tested results.
- Before publishing, check the links and copied prompt. Verify that someone reading the page alone can identify the next step and tell whether it worked.

## Communication and authority

If a decision is needed, explain what is blocked and what needs approval. Use the user’s preferred communication channel.

Obtain explicit permission before controlling the user’s desktop or sending messages to other people or chats. Create additional chats or delegate work only when requested.

Do not commit, push, add a remote, publish a package, deploy, run a migration or reset/delete data without explicit authorization for that operation. There are no inherited standing permissions for external applications or databases.

## Source and file boundaries

Keep work within the requested configuration and its documented source directories. Do not read or copy real credential/profile files, private customer sources, caches, compiled output, database snapshots or personal material.

Keep secrets under ignored /secrets. Keep generated local toolchains/configuration/data/logs under ignored .local. Public examples contain setting names and placeholders only. Verify resolved write paths remain inside the project and reject links that escape it.

When adding an import for a new file, create and save the target file first. Verify its exact path and filename, then add the import. Vite can reprocess the importing module as soon as it is saved and report an unresolved import if the target file is missing.

Preserve unrelated changes. When copying or moving files, compare the source with any existing destination. If they differ, report both paths and resolve the conflict before overwriting the destination.

## Architecture

In new platform and configuration code, reuse the helpers from `typeser/utils`, `typeser/ref` and `typeser/commands` for subtype checks, error messages, reference comparison and form commands. Check these exports before adding a helper in `helpers.ts`. [Platform utilities](docs/platform-utilities.md)

Preserve Desc -> Spec -> Materialization -> Database runtime -> Reactive UI. Preserve class-token identity, typed refs and paths, predefined IDs, metadata initialization order, property mangling and field visibility/RLS.

Use metadata-owned state and the registered typed interaction APIs. Discover runtime form items through RuntimeForm.items$/child_items_$ and registered refs. Ordinary controls use the materialized wrappers. DOM querySelector/closest and new lifecycle SQL triggers require explicit case-specific agreement.

Move existing modules coherently before splitting their contents. Do not add dynamic import, untyped configuration, broad fallback or a new global to hide a dependency problem. Every new global/module-level variable requires prior owner agreement supported by a demonstrated need.

Keep metadata fields, codes, GUIDs and protocol identities stable during path changes. Preserve generated boundaries and update their generators; do not patch generated or compiled output to conceal a defect.

Bundled templates live under `solutions.demo/<template>` and can be copied unchanged to `solutions/<name>`. The application registry is the source of deployment identity. Never bake a physical schema or source directory into metadata, trigger bodies, generated headers or module imports. Use relative imports within the solution, unqualified configuration SQL, and the registered application context for publication. Preserve the same rule after Save to TS and Save Sites.

## Dependencies and builds

Obtain explicit approval before adding a runtime or development dependency. Specify the package, version, target manifest and reason. Do not bypass approval by installing the package elsewhere. Keep unrelated dependency upgrades out of the change.

Before each public TypeSer release, check and update dependencies across the project, then audit the release archive in a clean application. [Release dependency checks](CONTRIBUTING.md#review-and-update-project-dependencies)

Never manually edit or selectively replace files inside target. Build from the intended sources through the normal build. Optional capabilities use an explicit profile flag or owning annotation, not source stripping.

Keep build separate from publication. For dev Java, use the validated launch working directory as the default project root; an explicitly supplied root overrides it. Other authoring profiles and tooling retain their explicit-root contract. Do not search parent directories or discover another checkout, registry, Git root or node_modules by fallback. Runtime SQL retains its verified lexical order with four-digit prefixes in increments of 100.

## Verification

Use proportionate checks and report actual commands/results. A layout or documentation check does not establish a working installation. Preserve valid test assertions and independent fixtures.

Reserve the full generator suite for changes to shared generation rules or the suite itself, a suspected generation defect, or an explicit request. For routine application or UI edits, run the focused checks for the affected site. [When to run the full generator checks](CONTRIBUTING.md#when-to-run-the-full-generator-checks)

When a type, storage or runtime invariant fails, identify the cause and compare the observed behavior with the documented contract. For a review, report the discrepancy and propose a fix. If edits are authorized and the expected behavior is clear, fix the cause within scope and rerun the permitted checks. If the contract is unclear or the fix would change it, explain the options and seek clarification before proceeding. Follow the project’s approval requirements. Do not hide a failure by making required values optional, suppressing errors, adding defaults or retries, or weakening tests. Change a failing test only when evidence shows that it contradicts the contract.

Fresh bootstrap, ordinary publication and migration are distinct operations. No implicit migration/reset is allowed. Successful first configuration publication must preserve the real DBA1 admission gate and atomic initialization.

The checkout CLI can save configurations and deploy sites without a browser. From the checkout, use `node scripts/typeser.mjs <command> <environment> <schema>` with the registered schema. `save-to-ts` regenerates canonical sources, `save-sites` regenerates site projections, and `save-to-pg` publishes through the local DBA API. Each invocation reads the saved sources. If the only change is to the saved SQL body after a trigger’s `--MD>>` marker, you can skip `save-to-ts` and `save-sites`. Run `save-to-pg` only with explicit approval to publish to the selected environment and schema. To publish site bundles, use the environment's documented publisher or `node scripts/typeser.mjs publish <environment> --configuration <schema>` with the matching registry and running authoring host. Use `--dry-run` to confirm the target. It does not validate or publish the change. Check each exit status and the reported PostgreSQL outcome. Stop on failure and never retry publication automatically. [Configuration saves](docs/source-authoring.md#run-from-node) · [Site publication revisions](docs/operations.md#git-revisions-for-a-site-publication)

Keep private working notes and chat attachments out of public contributions. Describe verified behavior in public documentation and label planned features clearly. Changes to the TypeSer license and publication of a release require the project owner’s approval.
