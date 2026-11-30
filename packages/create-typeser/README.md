# create-typeser

The wizard installs the matching TypeSer version as a normal dependency. The release-candidate command is `npm create typeser@next my-app -- --with-demo` after the `next` tag has been published. `--platform-version` accepts an exact version or npm tag. Use `--platform` for a local archive.

## Try the unpublished packages

Run `npm run pack:create` in the TypeSer checkout. If you also need a platform archive, run `npm run pack:release`. Both archives land in `.local/npm-release/`.

In a separate npm project, install the local initializer once. The following example assumes that this project and the TypeSer checkout are siblings.

~~~sh
npm install --no-save ../TypeSer/.local/npm-release/create-typeser-2.0.0-rc.1.tgz
npm create typeser ../my-typeser-app -- --with-demo --platform ../TypeSer/.local/npm-release/typeser-2.0.0-rc.1.tgz
~~~

Use the unversioned initializer name for the local test. After public release, `npm create typeser@latest` will select the published initializer. Omit the directory to enter it at the prompt. Pass a local archive with `--platform`. Without that flag the wizard downloads the matching platform version from npm.

On Windows PowerShell use `npm.cmd` to forward the arguments after `--`. Choose a configuration identifier and whether to connect the Warehouse demo, or supply `--with-demo` / `--no-demo`. The optional demo uses the copy in the platform dependency and its own PostgreSQL schema. QR and MCP modules are included with it.

For QR graphics, pass `--with-qr` after `--`. For MCP tools, pass `--with-mcp`. The wizard also offers both choices in an interactive terminal. Each module defaults to off and takes its dependency versions from the selected platform archive.

## Local setup

Choose the project directory, JDK 25/26 and PostgreSQL 18+ directories, database port, name, login and password. Press Enter to reuse a detected installation or enter **install** to install a project-local copy under `.local/toolchains/`. Automatic downloads support Windows x64 and Linux x64/arm64. Windows uses the checkout's checksummed OpenJDK and PostgreSQL distributions. Linux uses a checksummed micromamba release and conda-forge packages. Run the wizard as your own OS user.

**new** creates an isolated loopback cluster under `.local/pgdata/`, bootstraps the database with the installed platform SQL and runs the first Save to PG through the development host. **existing** verifies the login and checks a prepared local TypeSer development database. Choose a database dedicated to this application with its infrastructure schema and runtime role already provisioned. Its first configuration save remains explicit.

Edit your metadata, app entry, forms and SQL handlers in `solutions/<configuration>/`. The registry and optional `java/pom.xml` belong to your project. On macOS the wizard detects Homebrew and system JDKs. If needed, run `brew install openjdk@25 postgresql@18` and retry.

The application owns `java/pom.xml`. When adding a Java extension, create its sources under `java/src/main/java/`. Run `mvn package` in `java/` and add the resulting JAR path to `typeser.javaModules.dev` in the application's `package.json`. The POM inherits from the installed platform Maven parent.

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
