# create-typeser

Start a custom business application or internal tool with [TypeSer](https://github.com/tspoh/TypeSer) and Node.js 24+. For a blank project with the released wizard, run `npm create typeser my-app -- --no-demo`. Choose **new** for a local cluster, then run `cd my-app` and `npm run dev`.

## Choose a starting point

Use a fresh directory for each example. Edit the model in `solutions/<schema>/md.tsx`, forms in `forms/` and handlers in `triggers/` under that schema. Leave generated `sites/` and installed files under `node_modules/` untouched. The table assumes the suggested schema and **new** for interactive database setup. **New** initializes PostgreSQL and runs the first Save to PG for each schema. [Other database modes](#local-setup)

**Versions.** `create-typeser` 2.0.17 installs `typeser` 2.0.17 by default. Restaurant 0.0.3 requires `typeser` 2.0.14. Its three examples pin the platform with `--platform-version=2.0.14` and use the same 2.0.17 wizard. Use these commands once your registry serves those versions. Until then, [try the local archives](#try-the-unpublished-packages).

| Start | Command | Editable schema / installed references | Initial data and accounts | Database and next check |
| --- | --- | --- | --- | --- |
| Blank | `npm create typeser@2.0.17 orders -- --no-demo` | `orders` only | DBA1, no examples | New. Run `npm run dev` and open the blank app. |
| Warehouse | `npm create typeser@2.0.17 training -- --with-demo` | `training` plus read-only `demo_typeser` | Warehouse sample and demo users, QR enabled | New for both. Open the Warehouse site printed by `npm run dev`. |
| Installed package | `npm create typeser@2.0.17 explore -- --platform-version=2.0.14 --with=@typeser/restaurant@0.0.3` | Editable `explore` plus read-only `restaurant` in `node_modules` | Blank app and a separate Restaurant with The Quay and preview accounts | New for both. Check the two source paths in `typeser-apps.json`. |
| Editable template | `npm create typeser@2.0.17 cafe -- --platform-version=2.0.14 --template=@typeser/restaurant@0.0.3` | `solutions/cafe/` with the MIT license | The Quay and preview accounts | New. Run `npm run verify -- --stage dataset,server` in this learning copy. |
| Clean template | `npm create typeser@2.0.17 shop -- --platform-version=2.0.14 --template=@typeser/restaurant@0.0.3 --clean` | `solutions/shop/` with the MIT license | DBA1 and starter references, no The Quay or preview accounts | New. Sign in as DBA1 and add your first catalog entry. |
| Preview | `npm create typeser@2.0.17 preview -- --schema=orders_app --dry-run --json` | Proposed `orders_app`, no files written | None | No database. Review the paths, tools and provisional ports. |
| Sources only | `npm create typeser@2.0.17 draft -- --no-demo --sources-only --json` | `draft`, npm dependencies installed | No rows or accounts created | Deferred. Run `npm run typecheck`, then use setup inside the project. |
| Local setup | `npm create typeser@2.0.17 . -- --setup` | Existing files and registered dependencies | Uses the project's initializers for a new database | Interactive. Review the [existing .local rule](#set-up-a-cloned-application), then run `npm run dev`. |
| Automated setup | `npm create typeser@2.0.17 depot -- --with-demo --db-mode=new --non-interactive --json` | `depot` plus read-only Warehouse | Warehouse sample and demo users | New using installed tools. Check for `ready` and run `npm run dev`. |

## Preview and automation

For an agent, start with this request.

> Run `npm create typeser@2.0.17 preview -- --schema=orders_app --dry-run --json` with a registry that serves 2.0.17. Report the editable folder, exact versions, intended database actions and any missing tools. Stop after preview.

In Windows PowerShell use `npm.cmd` to forward arguments after `--`. Use the executable directly or npm's silent mode to parse stdout.

~~~powershell
npm.cmd --silent create typeser@2.0.17 preview -- --schema=orders_app --dry-run --json
~~~

`--dry-run` resolves versions and checks package archives and provisional ports. It can contact npm and use its cache. It removes its temporary archives and creates no project, dependencies, toolchains, database or publication. A new invocation resolves tags again and checks ports again. A plan cannot prove that a project will build or start. In an existing application `npm run save:pg -- --dry-run` shows only the publication target.

`--json` implies `--non-interactive`. The initializer emits one JSON object with `format: 1`, `status`, `project`, `packages`, `tools`, `database` and `actions` for a project plan. Check for `planned`, `sources-ready` or `ready`. A nonzero exit with `failed` includes `error.code`, `step`, `reason` and `fix`. npm can print its own banners and errors outside the initializer.

Automatic creation needs a directory. Defaults are a blank app without Warehouse, binary Java host, sample mode for a template and MCP off. Preview shows an undecided database mode as `choose`. For a full run, pass `--db-mode=new` with JDK 21–26 and PostgreSQL 18+ already installed. The wizard generates the local password and uses the normal ignored secrets file. Choose **server** or **existing** in the interactive wizard. `--sources-only` installs project dependencies and prepares the selected Java host files without requiring Java or PostgreSQL. It creates neither `.local` nor `secrets`. Do not combine it with `--db-mode`. Use `--dry-run --sources-only` to preview that workflow.

After preparing sources, run `npm run typecheck` and make any edits. You can run `npm run build` before setup. Before `npm run dev`, choose tools and database access interactively with `npm create typeser@2.0.17 . -- --setup`. Use a wizard whose `--help` mentions the build manifest. The original 2.0.14 wizard skipped any existing `.local`. The updated wizard recognizes a 2.0.14 build without reinstalling the platform.

The wizard records the selected platform version, starting template and sample or clean choice in `typeser.origin` in `package.json`. A registry request keeps its original tag alongside the resolved version. The dependency itself stays pinned. A platform archive is recorded by SHA-512 without its local path. A local template is identified by SHA-512 so another checkout can recognize the same archive at a different path. After setup, preview the same directory with `--dry-run --json`. For older clones without a recorded origin, `project.data` is `unknown`. This describes the original selection and does not inspect the current rows.

## Start from a configuration template

`--template=<package>[@<version or tag>]` or `--template-archive <config.tgz>` copies a configuration into your schema. Class names, `code$` identities and license notices are preserved. The project shares one TypeSer installation. Choose `--clean` only if the package declares a clean initializer. A sample verification script is offered only in sample mode.

## Configuration packages

Use `--with=<package>[@<version or tag>]` once per read-only reference. With a template or package, include Warehouse explicitly with `--with-demo`. With no selection, the interactive wizard asks. Each package keeps its declared schema. If the folder is `restaurant` and an installed package declares that schema, the candidate suggests `restaurant_app`, then `restaurant_app_2`. An explicit `--schema` conflict stops setup. The name `node_modules` is reserved for dependencies. For a `node-modules` folder the wizard suggests `node_modules_app`. Change the package selection if two packages claim the same application or schema.

Review publishers before running package code or SQL. For the platform, `--platform-version` accepts an exact version, `latest` or `next`. A package tag defaults to `latest`. The wizard checks exact TypeSer peers and npm ranges such as `>=2 <4`, `2.x`, `^2.0.0`, `~2.0.0` and alternatives joined with `||`. A number after a wildcard, as in `2.x.1`, or an unrecognized range stops resolution as unverifiable. Installation pins the selected versions. A repeat with the original tag resumes the recorded selection without fetching the current tag. An explicit `--platform` must point to the recorded archive with matching contents. For older projects the wizard can verify it using a matching SHA-512 entry in `package-lock.json`. If the file or its verification details are missing, omit the flag to resume the installed project. Omit creation flags to resume unchanged or choose a separate directory to change a saved option. For existing projects manage dependencies and registration explicitly. [Package format and manual registration](https://github.com/tspoh/TypeSer/blob/main/docs/source-authoring.md#configuration-packages)

## Try the unpublished packages

Build the platform and wizard in the same checkout with `npm run pack:release` and `npm run pack:create`. For binary mode, place the matching `typeser-java-host-2.0.5.tgz` beside the platform or build it with `npm run pack:host`. Source mode compiles the host locally.

For the Restaurant 0.0.3 learning copy, use the new wizard with the published 2.0.14 platform. Run `npm pack typeser@2.0.14 @typeser/restaurant@0.0.3 @typeser/java-host@2.0.4 --pack-destination .local/npm-release` in the checkout with an empty output directory or one containing only your new wizard and platform archives. In a separate empty npm project next to the TypeSer checkout, run the following commands.

~~~sh
npm install --no-save ../TypeSer/.local/npm-release/create-typeser-2.0.17.tgz
npm create typeser ../cafe -- --platform ../TypeSer/.local/npm-release/typeser-2.0.14.tgz --template-archive ../TypeSer/.local/npm-release/typeser-restaurant-0.0.3.tgz --sources-only --json
~~~

The unversioned `npm create typeser` here uses the wizard installed from the local archive. Expect `sources-ready` in the JSON output. To prepare a clean copy instead, change `../cafe` to `../shop` and add `--clean`. For isolated registry tests, see the installation matrix in the checkout’s `CONTRIBUTING.md`. [Release checks](https://github.com/tspoh/TypeSer/blob/main/CONTRIBUTING.md#prepare-the-npm-release)

For QR graphics, pass `--with-qr` after `--`. For MCP dependencies (`@modelcontextprotocol/client`, `@modelcontextprotocol/core` and `@modelcontextprotocol/ext-apps`), pass `--with-mcp`. In an interactive terminal the wizard asks `Add MCP dependencies (@modelcontextprotocol)? (y/N)` separately — including after selecting `demo_typeser` — and saves the choice in the setup plan for retries. Without an interactive terminal and without `--with-mcp`, MCP defaults to off. Each optional module takes its dependency versions from the selected platform archive. When MCP is disabled, the rest of the project and Warehouse demo build and run normally, while opening a registered MCP site or calling its MCP API returns an explicit disabled error.

## Java host

Choose `binary` (default) for the prebuilt `@typeser/java-host` or `source` to compile the platform and your own Java code. For a source installation with the Warehouse demo, run `npm create typeser@latest my-app -- --java-host source --with-demo`. The first Save to PG uses the selected host. `npm run dev` uses it again.

In source mode add classes to `java/src/main/java/` and resources to `java/src/main/resources/`. The project owns its Maven POM. Its Maven Wrapper verifies the Maven distribution with SHA-256. The first build downloads Maven and its dependencies. The launcher compiles into `.local/java-host/` and starts `p.App` from the classpath. Restart after Java changes.

## Local setup

Choose the project directory, JDK 21–26 and PostgreSQL 18+ directories, database port, name, login and password. Press Enter to reuse a detected installation or enter **install** to install a project-local copy under `.local/toolchains/`. Automatic downloads support Windows x64 and Linux x64/arm64. Windows uses the checkout's checksummed OpenJDK and PostgreSQL distributions. Linux uses a checksummed micromamba release and conda-forge packages. Run the wizard as your own OS user.

When you select **install**, choose the download for each tool separately. **verified** uses the bundled pin. **latest** checks stable JDK 26 or PostgreSQL 18 builds and shows the exact version before download. If discovery is unavailable or finds no newer build, setup uses the verified version. The project saves the version, checksum and archive URL or exact conda build in `.local/create-typeser.json` for retries. Existing installations follow their selected directories.

| Database mode | When to choose it | First Save to PG |
| --- | --- | --- |
| `new` | Let the project initialize and manage a cluster under `.local/pgdata/` with `max_locks_per_transaction = 128`. | Automatic for the application and every selected configuration. |
| `server` | Create a dedicated database on a running local PostgreSQL 18+ service. | Automatic for the application and every selected configuration. |
| `existing` | Attach to a prepared TypeSer development database using its application login. | Run explicitly when needed. |

On Windows, `new` starts `postgres.exe` directly as your desktop user during setup and `npm run dev`. Run both commands from a non-elevated terminal. The server and its workers share one console and write their output to `.local/postgres.log`. TypeSer waits for the project cluster on its configured port. If you already started the cluster, TypeSer reuses it and leaves it running when you exit.

For **server** and **existing**, the selected directory only needs the PostgreSQL 18+ client (`psql`). In **server** mode, enter the loopback host, port (usually `5432`), an unused database name and the administrator login and password (press Enter for trust authentication). On macOS the default login is the OS user; elsewhere it is `postgres`. The wizard creates the database and a dedicated application login, provisions or verifies the shared `r1_runtime` role, and runs the bootstrap as the application login. The plan retains the administrator login for retries. The administrator password is discarded after provisioning. The PostgreSQL service keeps running when the wizard or development session exits.

If ordinary project creation is interrupted, rerun the creation command in the parent directory and supply the administrator password again if prompted. The wizard recognizes its own database, skips committed publications and keeps the database mode it recorded. For a cloned project's `--setup`, see [the existing `.local` rule below](#set-up-a-cloned-application).

Edit your metadata, app entry, forms and SQL handlers in `solutions/<configuration>/`. The registry and optional `java/pom.xml` belong to your project. On macOS the wizard detects Homebrew and system JDKs. If needed, run `brew install openjdk@21 postgresql@18` and retry.

In binary mode the application owns `java/pom.xml`. When adding a Java extension, create its sources under `java/src/main/java/`. Run `mvn package` in `java/` and add the resulting JAR path to `typeser.javaModules.dev` in the application's `package.json`. The POM inherits from the installed platform Maven parent.

~~~sh
cd ../my-typeser-app
npm run dev
~~~

The development command starts the project database, Java host and three Vite sites for your configuration (nine sites in total when the demo is included). Open the printed application or configurator URL. Press **q** and Enter or Ctrl+C to stop the processes started by that session. An existing database stays running.

| Command | Result |
| --- | --- |
| `npm run save:ts` | Saves the canonical configuration and form sources. |
| `npm run save:sites` | Generates the per-site configuration and forms under `sites/`. |
| `npm run save:pg` | Publishes the configuration to the registered development schema. |
| `npm run build` | Builds the browser application into the project's `dist/` directory. |

Run the three save commands in a second terminal while the development host is running. The browser build works with the host stopped.

## Set up a cloned application

Because `/.local/` and `/secrets/` are ignored by Git, a fresh clone needs a one-time local setup before `npm run dev`. Run `--setup` inside the cloned directory (or pass its path from the parent directory):

~~~sh
git clone <repo-url> my-app
cd my-app
npm create typeser . -- --setup
npm run dev
~~~

On Windows PowerShell use `npm.cmd create typeser . -- --setup` to forward `--setup` past `--`. The command works both before and after `npm install`.

- **Project files:** `--setup` keeps `typeser-apps.json`, `package.json`, `solutions/`, `tsconfig.json`, `java/` and `.gitignore` unchanged. When dependencies are not installed yet, `npm install` may create or update `package-lock.json`.
- **After a build.** Interactive setup can start when `.local` is absent or contains only a regular `typeser-dist-files.json` with a valid version 2 manifest for a registered application. Keep this file for subsequent builds.
- **Protected state.** For other existing directories, including an empty directory, a cluster, a setup plan or a build in progress, interactive setup skips with code 0 before reading plans or secrets, prompting or running npm. A skip preserves data. Inspect the directory if setup was interrupted. A file, link or junction in place of `.local` is a path error.
- **Automation.** With `--setup --json` or `--setup --non-interactive`, only a completed local plan returns `skipped` and code 0. This does not check server availability. Otherwise the exit code is 1. For `status: "failed"`, use `error.kind` to distinguish `SETUP_REQUIRED` (run interactive setup), `SETUP_PROTECTED` (inspect unknown or incomplete state) and `SETUP_BUSY` (check for an active or interrupted operation). The wizard never selects a database automatically for `--setup`.
- Setup reads the database name and development configurator schemas from `typeser-apps.json`. It reuses a valid `secrets/dev-secrets.json` without overwriting it or asking for connection details. Its PostgreSQL URL must point to a loopback host and the registered database. With saved secrets, choose `existing` or choose `new` to initialize a cluster on an available port at `127.0.0.1`. The `server` mode provisions its own login and requires a clone without saved dev secrets.
- In `new` and `server` modes, setup runs a source-preserving first **Save to PG** for each registered `dev` configurator schema. The project's `typeser` dependency must support `save-to-pg --first-publication-only`. In `existing` mode, setup checks the prepared database. Run `npm run save:pg` explicitly when you want to publish or synchronize Dynamic View fields with the form sources.
- **Custom Java modules:** if `package.json` declares `typeser.javaModules.dev` JARs that are absent after cloning, install dependencies and build those JARs first (for example `mvn package` in `java/` with JDK 21–26) before running `--setup`.

Source builds on minimal Linux require `unzip` for the checksummed Maven distribution. On Windows choose a project path without apostrophes or closing parentheses. After stopping all project hosts and builds, run the wrapper’s `clean` goal from `java/` to clear cached builds and receipts.
