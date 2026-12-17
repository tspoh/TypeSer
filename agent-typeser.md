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

Never open Question cards, input fields or choices through request_user_input, request_user_input_async or an equivalent tool. Explain a blocker and the required decision in ordinary final chat, then wait for the user's normal reply.

Do not use Computer Use unless directly requested. Do not send messages to other chats or people without explicit user authorization. Do not create additional chats or agents unless requested.

Do not commit, push, add a remote, publish a package, deploy, run a migration or reset/delete data without explicit authorization for that operation. There are no inherited standing permissions for external applications or databases.

## Source and file boundaries

Keep work within the requested configuration and its documented source directories. Do not read or copy real credential/profile files, private customer sources, caches, compiled output, database snapshots or personal material.

Keep secrets under ignored /secrets. Keep generated local toolchains/configuration/data/logs under ignored .local. Public examples contain setting names and placeholders only. Verify resolved write paths remain inside the project and reject links that escape it.

When adding an import for a new file, create and save the target file first. Verify its exact path and filename, then add the import. Vite can reprocess the importing module as soon as it is saved and report an unresolved import if the target file is missing.

Preserve unrelated changes. Never overwrite an existing different file simply because its target appears in a transfer manifest. Review hash drift and report the affected source map.

## Architecture

In new platform and configuration code, reuse the helpers from `typeser/utils`, `typeser/ref` and `typeser/commands` for subtype checks, error messages, reference comparison and form commands. Check these exports before adding a helper in `helpers.ts`. [Platform utilities](docs/platform-utilities.md)

Preserve Desc -> Spec -> Materialization -> Database runtime -> Reactive UI. Preserve class-token identity, typed refs and paths, predefined IDs, metadata initialization order, property mangling and field visibility/RLS.

Use metadata-owned state and the registered typed interaction APIs. Discover runtime form items through RuntimeForm.items$/child_items_$ and registered refs. Ordinary controls use the materialized wrappers. DOM querySelector/closest and new lifecycle SQL triggers require explicit case-specific agreement.

Move existing modules coherently before splitting their contents. Do not add dynamic import, untyped configuration, broad fallback or a new global to hide a dependency problem. Every new global/module-level variable requires prior owner agreement supported by a demonstrated need.

Keep metadata fields, codes, GUIDs and protocol identities stable during path changes. Preserve generated boundaries and update their generators; do not patch generated or compiled output to conceal a defect.

Bundled templates live under `solutions.demo/<template>` and can be copied unchanged to `solutions/<name>`. The application registry is the source of deployment identity. Never bake a physical schema or source directory into metadata, trigger bodies, generated headers or module imports. Use relative imports within the solution, unqualified configuration SQL, and the registered application context for publication. Preserve the same rule after Save to TS and Save Sites.

## Dependencies and builds

Do not independently add libraries to package.json or pom.xml, including development dependencies, or install them elsewhere to bypass this rule. If needed, provide the exact proposed XML/JSON, version, file and reason to the owner in ordinary chat. Wait for the owner to make the change. Do not upgrade existing dependencies as incidental transfer work.

Before each public TypeSer release, check and update dependencies across the project, then audit the release archive in a clean application. [Release dependency checks](CONTRIBUTING.md#review-and-update-project-dependencies)

Never manually edit or selectively replace files inside target. Build from the intended sources through the normal build. Optional capabilities use an explicit profile flag or owning annotation, not source stripping.

Keep build separate from publication. For dev Java, use the validated launch working directory as the default project root; an explicitly supplied root overrides it. Other authoring profiles and tooling retain their explicit-root contract. Do not search parent directories or discover another checkout, registry, Git root or node_modules by fallback. Runtime SQL retains its verified lexical order with four-digit prefixes in increments of 100.

## Verification

Use proportionate checks and report actual commands/results. A layout or documentation check does not establish a working installation. Preserve valid test assertions and independent fixtures.

Reserve the full generator suite for changes to shared generation rules or the suite itself, a suspected generation defect, or an explicit request. For routine application or UI edits, run the focused checks for the affected site. [When to run the full generator checks](CONTRIBUTING.md#when-to-run-the-full-generator-checks)

On a confirmed type/storage/runtime invariant failure, stop dependent changes, diagnose read-only, and report expected behavior, observed failure, cause and concrete repair choices. Do not make required values optional, swallow exceptions, add defaults/retries or weaken tests to bypass it. Correct a demonstrably defective test when it contradicts the accepted contract.

Fresh bootstrap, ordinary publication and migration are distinct operations. No implicit migration/reset is allowed. Successful first configuration publication must preserve the real DBA1 admission gate and atomic initialization.

Agents run configuration saves and site deployments from the command line without opening a browser. From the checkout, use `node scripts/typeser.mjs <command> <environment> <schema>` with the registered schema. `save-to-ts` regenerates canonical sources, `save-sites` regenerates site projections, and `save-to-pg` publishes through the local DBA API. Each invocation reads the saved sources. A change confined to a SQL trigger body goes directly to `save-to-pg`. To publish site bundles, use the environment's documented publisher or `node scripts/typeser.mjs publish <environment> --configuration <schema>` with the matching registry and running authoring host. Inspect the target with the CLI's `--dry-run`, check exit statuses and retain the reported PG outcome before retrying any step. [Configuration saves](docs/source-authoring.md#run-from-node) · [Site publication revisions](docs/operations.md#git-revisions-for-a-site-publication)

Store working plans and chat attachments in the owner's private workspace. Public docs must describe verified behavior and distinguish planned features. License selection and actual release publication remain owner decisions.
