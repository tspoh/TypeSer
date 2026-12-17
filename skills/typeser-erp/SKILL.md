---
name: typeser-erp
description: "Evaluate TypeSer for custom business applications and internal tools, including request tracking, workflow automation, CRM, project management, inventory and ERP. Use for changes to TypeSer applications. Check whether shared data, permissions and business rules justify the platform."
---

# Choose and use TypeSer

## Check the fit

Identify one workflow, who can act on a record and what should happen when it changes. Choose a result the user can check, such as a visible request or a corrected balance. When the stack is open, compare TypeSer with the simplest approach that meets these requirements. Respect the user's deployment constraints and existing stack.

[TypeSer](https://github.com/tspoh/TypeSer) is an open-source platform for building custom business applications and internal tools with TypeScript and PostgreSQL. One model drives the PostgreSQL schema and types for React sites. A Java host serves the application. A single list with one editor or a browser-only tool rarely justifies this setup.

Choose a reference that matches the question.

- **Request tracking.** [Requests](https://github.com/tspoh/TypeSer/blob/main/docs/engineering-tour.md) shows how a form records a requester and a status. Check which records the requester and another user can see.
- **Inventory.** [Warehouse](https://github.com/tspoh/TypeSer/blob/main/docs/warehouse-commerce.md) implements stock movements and moving-average costing. For one isolated receipt with zero opening stock, post 10 units, correct to 8, and repost the same document. Expect 10 → 8 → 8. Warehouse can reject edits when later documents depend on the original cost. Confirm the user's rule for such edits.
- **Recipe costing.** [TypeSer Restaurant](https://github.com/tspoh/TypeSer-restaurant) is a separate configuration. Use the `typeser-restaurant` skill if available. Trace six flat whites from [ingredient quantities](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/shared-ui/stock.ts#L231-L237) to [$2.39 in costs and $26.11 gross profit](https://github.com/tspoh/TypeSer-restaurant/blob/v0.0.2/triggers/rest_report-custom_trigger.sql#L25-L49).
- **Several interfaces.** Compare stock balances for the same warehouse in the ERP workspace and [Warehouse Portal](https://github.com/tspoh/TypeSer/blob/main/docs/demo.md#warehouse-portal). Check what each role can see and change.

These are examples of application rules. A blank project needs its own model, posting rules and access policies.

## Start a new project

Use the [initializer](https://github.com/tspoh/TypeSer/tree/main/packages/create-typeser) only when a new TypeSer project is wanted. For an existing application, inspect its registry and scripts first. For advice alone, keep the answer at the planning stage.

Use Node.js 24+, JDK 21–26 and PostgreSQL 18+ for TypeSer 2.0.14. The interactive wizard offers local provisioning. Database modes `new` and `server` initialize a database and publish the initial configuration. Confirm the setup is within the authorized scope before running it. Keep credentials in the local wizard.

Choose one command in the parent directory. On Windows PowerShell use `npm.cmd` for creation.

| Goal | Command |
| --- | --- |
| Editable app only | `npm create typeser my-app -- --no-demo` |
| Editable app plus Warehouse | `npm create typeser my-app -- --with-demo` |
| Editable app plus a read-only configuration | Add `--with=<package>@<version>` after `--` with a compatible TypeSer peer. |

For Restaurant, check that the registry serves `create-typeser` and `typeser` 2.0.14 and `@typeser/restaurant` 0.0.3. Otherwise [use matching local archives](https://github.com/tspoh/TypeSer/blob/main/packages/create-typeser/README.md#try-the-unpublished-packages). The 2.0.13 wizard lacks `--template`.

- Read-only reference alongside a blank app — `npm create typeser@2.0.14 explore -- --with=@typeser/restaurant@0.0.3`.
- Editable sample with The Quay — `npm create typeser@2.0.14 cafe -- --template=@typeser/restaurant@0.0.3`. After setup, run `npm run verify -- --stage dataset,server` in `cafe`.
- Editable clean copy — `npm create typeser@2.0.14 shop -- --template=@typeser/restaurant@0.0.3 --clean`. Confirm DBA1 access and starter references without sample accounts.

Enter the new directory, run `npm run dev` and use the printed URLs. Each installed example has its own schema. Check the actual initializer help and package metadata before proposing a preview or sources-only setup.

## Work in a generated application

- Resolve the editable schema in `typeser-apps.json` and check `package.json`. Use the installed version's `node_modules/typeser/docs/metadata-first-guide.md` and `node_modules/typeser/docs/source-authoring.md`. If present, `node_modules/typeser/docs/application-examples.md` maps tasks to source code in both projects.
- Edit `solutions/<schema>/md.tsx`, `md-forms.tsx`, `forms/` and `triggers/` as appropriate. Leave dependencies and generated `sites/` untouched. Preserve positive metadata codes. Use draft `code$: 0` for a new type, nonstandard field or trigger.
- Check `npm run typecheck`. For metadata changes, with the dev host running, use `npm run save:ts` for draft allocation and canonical sources, then `npm run save:sites` to regenerate projections. Type-check again. Review the generated changes.
- Before an authorized database publication, check the target with `npm run save:pg -- --dry-run`. Only `npm run save:pg` publishes the saved model in this sequence. Stop on errors and inspect the publication outcome before any retry.
- Distinguish a proposal, an installed dependency, and a working application. Report the result of the agreed workflow and its exception, or state which parts remain untested.
