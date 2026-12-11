# create-typeser

The wizard installs the matching TypeSer version as a normal dependency. To create an application with the Warehouse demo from npm, run `npm create typeser my-app -- --with-demo`. `--platform-version` accepts an exact version or npm tag. Use `--platform` for a local archive.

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
| `new` | Let the project initialize and manage a cluster under `.local/pgdata/`. | Automatic for the application and the selected demo. |
| `server` | Create a dedicated database on a running local PostgreSQL 18+ service. | Automatic for the application and the selected demo. |
| `existing` | Attach to a prepared TypeSer development database using its application login. | Run explicitly when needed. |

On Windows, `new` starts `postgres.exe` directly as your desktop user during setup and `npm run dev`. Run both commands from a non-elevated terminal. The server and its workers share one console and write their output to `.local/postgres.log`. TypeSer waits for the project cluster on its configured port. If you already started the cluster, TypeSer reuses it and leaves it running when you exit.

For **server** and **existing**, the selected directory only needs the PostgreSQL 18+ client (`psql`). In **server** mode, enter the loopback host, port (usually `5432`), an unused database name and the administrator login and password (press Enter for trust authentication). On macOS the default login is the OS user; elsewhere it is `postgres`. The wizard creates the database and a dedicated application login, provisions or verifies the shared `r1_runtime` role, and runs the bootstrap as the application login. The plan retains the administrator login for retries. The administrator password is discarded after provisioning. The PostgreSQL service keeps running when the wizard or development session exits.

If setup is interrupted, rerun the same command in the parent directory and supply the administrator password again. The wizard recognizes its own database and skips committed publications. A project already created in another database mode keeps that choice. To try `server` after an interrupted `new` setup, choose a fresh project directory.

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

Run the three save commands in a second terminal while the development host is running. The browser build works with the host stopped. For an interrupted setup, run the same local `npm create typeser` command again with the same project directory.

Source builds on minimal Linux require `unzip` for the checksummed Maven distribution. On Windows choose a project path without apostrophes or closing parentheses. After stopping all project hosts and builds, run the wrapper’s `clean` goal from `java/` to clear cached builds and receipts.
