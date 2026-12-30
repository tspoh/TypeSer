# Current limitations

- **Installation.** The local initializer can provision a project cluster or connect to a prepared local development database. Windows x64 and Linux x64 have passed the installation scenarios in the [release acceptance report](release-acceptance.md). [Installation and supported tools](https://github.com/tspoh/TypeSer/blob/main/packages/create-typeser/README.md)
- **Storage changes.** Save to PG publishes the current model. Existing schemas from incompatible storage revisions may require a separately planned migration. Keep a backup before applying storage changes to data you need.
- **Exchange plans and accounting registers.** Existing installations require [ordered PostgreSQL 18 enum checks and upgrades](operations.md#add-accounting-register-support) before Save to PG, even without plans or registers. The standard Java compatibility check rejects the extended layout with `md_shared_scalar`. Keep the matching custom installer for that layout. The upgrade runs separately for each schema during a maintenance window. A full rollback requires restoring the previous backup and application versions.
- **Registration journal.** The Java host writes observed registration events to files. An end-to-end viewer for those file events is still pending. User messages have their own response channel.
- **Integrations.** The demo ships typed MCP operations and draft-fill playback. End-to-end acceptance with an external MCP client and live identity-provider credentials is still open.
- **Distribution.** The npm distribution uses `typeser`, `create-typeser` and the separately versioned binary host `@typeser/java-host` under the Apache License 2.0. The platform pins its host in `typeserHost`. Check configuration peers and template capabilities in the actual archives. The [startup table](https://github.com/tspoh/TypeSer/blob/main/packages/create-typeser/README.md#choose-a-starting-point) distinguishes local candidate features from tagged releases. [Release procedure](https://github.com/tspoh/TypeSer/blob/main/CONTRIBUTING.md#prepare-the-npm-release)

[Release verification](release-acceptance.md)

| 2.0 scope | Later work |
| --- | --- |
| Programmable register queries, list settings, print previews, XLSX and exchange plans | General report designer |
| Warehouse reference application and a blank starter | Production-ready industry configurations |
| Shared-schema workspace, portal and integration projections | Additional independently shipped vertical solutions |
