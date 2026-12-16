# create-typeser

The wizard installs the matching TypeSer version as a normal dependency. To create an application with the Warehouse demo from npm, run `npm create typeser my-app -- --with-demo`. `--platform-version` accepts an exact version or npm tag. Use `--platform` for a local archive.

## Configuration packages

Choose one or more trusted TypeSer configuration packages when creating a project. Replace the example names with published npm packages.

~~~sh
npm create typeser my-app -- --with-demo --with=@example/orders@latest --with=@example/shop@1.2.3
cd my-app
npm run dev
~~~

In Windows PowerShell use `npm.cmd create`. Repeat `--with=` once per package, using a scoped or unscoped name and an optional npm tag or exact version. The default tag is `latest`. When you pass any `--with=` options, the wizard includes Warehouse only if you also pass `--with-demo`. With no demo or package options, the wizard asks about Warehouse as usual.

The wizard installs the selected packages with your application dependencies, records the resolved versions in `package-lock.json` and writes one project registry in `typeser-apps.json`. Each configuration gets its own schema and site addresses. The application in `solutions/` stays editable. Installed configurations are read-only in the Configurator. Package code and SQL run locally during setup, so review the publisher and version before installing.

For an existing project, maintain the dependencies and registry yourself. `--setup` uses the existing project files and rejects creation options. Starting the dev server never adds packages to the registry. [Package format and manual registration](https://github.com/tspoh/TypeSer/blob/main/docs/source-authoring.md#configuration-packages)

## Try the unpublished packages

Run `npm run pack:create` and `npm run pack:release` in the checkout. For binary mode also run `npm run pack:host`. Keep the matching `typeser-java-host-<version>.tgz` beside the local platform archive. Source mode only needs the initializer and platform archives.

In a separate npm project, install the local initializer once. The following example assumes that this project and the TypeSer checkout are siblings.

~~~sh
npm install --no-save ../TypeSer/.local/npm-release/create-typeser-2.0.1.tgz
npm create typeser ../my-typeser-app -- --with-demo --platform ../TypeSer/.local/npm-release/typeser-2.0.1.tgz
~~~

Use the unversioned initializer name for the local test. From npm, `npm create typeser` (or `npm create typeser@latest`) selects the published initializer. Omit the directory to enter it at the prompt. Pass a local archive with `--platform`. Without that flag the wizard downloads the matching platform version from npm.

On Windows PowerShell use `npm.cmd` to forward the arguments after `--`. Choose a configuration identifier and whether to connect the Warehouse demo, or supply `--with-demo` / `--no-demo`. The optional demo uses the copy in the platform dependency and its own PostgreSQL schema. The QR module is included with it; MCP dependencies are optional and selected separately.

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
- **Existing `.local` skips setup:** if `.local` already exists as a directory — including an empty directory, an existing cluster, a completed plan, or files left by an interrupted `--setup` run — `--setup` prints `Setup skipped because .local already exists.` and exits with code `0` without reading plans or secrets, prompting, running npm or touching the database.
- Setup reads the database name and development configurator schemas from `typeser-apps.json`. It reuses a valid `secrets/dev-secrets.json` without overwriting it or asking for connection details. Its PostgreSQL URL must point to a loopback host and the registered database. With saved secrets, choose `existing` or choose `new` to initialize a cluster on an available port at `127.0.0.1`. The `server` mode provisions its own login and requires a clone without saved dev secrets.
- In `new` and `server` modes, setup runs a source-preserving first **Save to PG** for each registered `dev` configurator schema. The project's `typeser` dependency must support `save-to-pg --first-publication-only`. In `existing` mode, setup checks the prepared database. Run `npm run save:pg` explicitly when you want to publish or synchronize Dynamic View fields with the form sources.
- **Custom Java modules:** if `package.json` declares `typeser.javaModules.dev` JARs that are absent after cloning, install dependencies and build those JARs first (for example `mvn package` in `java/` with JDK 21–26) before running `--setup`.

Source builds on minimal Linux require `unzip` for the checksummed Maven distribution. On Windows choose a project path without apostrophes or closing parentheses. After stopping all project hosts and builds, run the wrapper’s `clean` goal from `java/` to clear cached builds and receipts.
