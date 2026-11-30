# Launcher commands

Run these from the checkout root.

| Command | Result |
| --- | --- |
| `node scripts/typeser.mjs check` | Validates the application registry |
| `node scripts/typeser.mjs inspect dev` | Lists resolved routes in the development environment |
| `node scripts/typeser.mjs save-to-ts dev empty_template` | Regenerates the canonical configuration sources from disk |
| `node scripts/typeser.mjs save-sites dev empty_template` | Recreates the generated sites and forms |
| `node scripts/typeser.mjs save-to-pg dev empty_template` | Publishes the saved configuration to the registered PostgreSQL schema |
| `npm run start-all -- --dry-run` | Lists the sites the daily development command would start |
| `npm run start-all` | Starts the dev Vite sites alongside an already running Java host |

All three save commands accept `--dry-run` to print the selected environment, database, schema and DBA origin. For the warehouse demo use `demo_typeser` as the schema. `save-sites` writes projections to the checkout. A hosted site deployment uploads the built bundles using `publish` after PG publication. [Headless authoring](../docs/source-authoring.md#run-from-node) · [Develop from an IDE](../docs/operations.md#run-java-from-an-ide)

Maintainers verifying a pinned Windows x64 toolchain can use `scripts/toolchains/checkout.ps1` with Windows PowerShell 5.1. [Version manifest](toolchains/windows-x64.json) · [Toolchain script](toolchains/checkout.ps1) · [Contributor checks](../CONTRIBUTING.md#check-a-focused-change)
