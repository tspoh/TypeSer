# Run TypeSer in Docker

Start a writable application and one demo with Docker Compose. The default demo is Warehouse. Node.js 24, JDK 21 and PostgreSQL 18 run in one Linux container. The default setup mounts no host directories. Docker keeps the project, database and generated credentials together in the `typeser-dev_workspace` volume.

## Start

Use Docker with Linux containers and the Compose plugin.

### From Git

In an empty directory, run

~~~sh
git clone https://github.com/tspoh/TypeSer.git .
docker compose up -d --wait
~~~

### Docker Hub

~~~sh
docker compose -f oci://docker.io/typeser/demo:latest up -d --wait
~~~

### Open in your browser

Both commands wait until the sites are ready. The first start can take a few minutes.

~~~text
// Warehouse demo Configurator — saving is disabled
open browser http://localhost:19551/?token=1

// Warehouse demo
open browser http://localhost:19571/home?token=1
~~~

The local shortcut `?token=1` signs you in as the development administrator. Keep these ports private.

### Try a larger dataset

In the local demo, choose **Warehouse → Initial setup → Load large pack**. You can also open [Initial setup](http://localhost:19571/warehouse-setup?token=1) directly. The pack adds 3,600 SKUs, 10,000 trading documents, payments and 6,300 minimum stock documents. Use **Pause** to stop between batches and **Load large pack** to resume.

Follow the **Sales and gross profit** link in **Initial setup** to see the first month of generated sales. The pack starts on March 1, 2025 or the day after the latest stock document, whichever is later. The January walkthrough stays unchanged.

### First start

Both commands use a prebuilt Linux image for AMD64 or ARM64. It includes the release's initializer, platform and Java host archives. The first start downloads application dependencies from npm. The initializer creates a private PostgreSQL cluster and runs the first **Save to PG** for `my_app` and the selected demo. To follow progress, run `docker compose logs -f dev` in the checkout.

### Choose a configuration

Set `TYPESER_DEMO_PACKAGE` to one trusted [configuration package](source-authoring.md#configuration-packages) before the first start. Replace `@example/orders@latest` with a package available to npm in the container. You can pin an exact version. If you omit the version, npm uses `latest`.

From a checkout in a POSIX shell, run

~~~sh
TYPESER_DEMO_PACKAGE='@example/orders@latest' docker compose -p typeser-orders up -d --wait
~~~

From Docker Hub in PowerShell, run

~~~powershell
$env:TYPESER_DEMO_PACKAGE = '@example/orders@latest'
docker compose -p typeser-orders -f oci://docker.io/typeser/demo:latest up -d --wait
Remove-Item Env:TYPESER_DEMO_PACKAGE
~~~

Both Compose commands accept the same variable in either shell. Open the [selected app](http://localhost:19571/?token=1), its [Configurator](http://localhost:19551/?token=1) or the [editable app](http://localhost:19521/?token=1). The sign-in site uses port 19561. The initializer leaves `demo_typeser` out of the registry and database. The package can provide up to three additional sites on 19581, 19591 and 19601. Use [npm](getting-started.md#npm) for more sites or multiple packages.

Keep using the same project name (`-p typeser-orders`) to restart with the installed version, even after clearing the variable. To try another package or version, stop the previous project to free its ports and choose a new project name. Compose keeps the previous volume. A conflicting selection on an existing volume stops startup with an error. An unavailable or invalid package also stops startup.

### Docker Hub releases

The Docker Hub command loads a [Compose configuration from the registry](https://docs.docker.com/compose/how-tos/oci-artifact/) pinned to the image digest for that release. Both methods use the `typeser-dev` project and the same volume. Without a checkout, keep the `-f oci://docker.io/typeser/demo:latest` option after `docker compose` in the commands below.

## Which version is running?

The first start installs TypeSer from npm into the volume. Check the installed version with the following command.

~~~sh
docker compose exec -w /var/lib/postgresql/my-app dev node -p "require('./node_modules/typeser/package.json').version"
~~~

The [January trading walkthrough](https://typeser.com/home) requires TypeSer 2.0.10 or later. Version 2.0.9 includes the stock demo. Rebuilding the image preserves the installed version. To try a newer release while keeping your work, [start a separate Compose project](#stop-restart-or-try-a-new-release).

## Browser and hot reload ports

Use the links below to open each site. To sign in, start from the application. Each site also needs a second port for Vite's hot module replacement (HMR) WebSocket. Compose publishes all nine pairs on `127.0.0.1` only.

| Site | Browser | Vite / HMR |
| --- | --- | --- |
| New application | [19521](http://localhost:19521/?token=1) | 19520 |
| Application Configurator | [19501](http://localhost:19501/?token=1) | 19500 |
| Application sign-in | 19511 | 19510 |
| Warehouse workspace | [19571](http://localhost:19571/home?token=1) | 19570 |
| Warehouse Configurator | [19551](http://localhost:19551/?token=1) | 19550 |
| Warehouse sign-in | 19561 | 19560 |
| Integration and MCP | [19581](http://localhost:19581/?token=1) | 19580 |
| Warehouse Portal | [19591](http://localhost:19591/?token=1) | 19590 |
| Public workspace | [19601](http://localhost:19601/?token=1) | 19600 |

Java and Vite listen on container loopback. A TCP relay forwards just these site pairs from the container network interface. The Java root (19532), PostgreSQL (19540) and static bundle ports stay internal.

### Port conflicts and local access

No inbound network access is needed. Leave the firewall in place. If Docker reports `port is already allocated`, `address already in use` or a port binding error, even one busy or reserved port can prevent the whole container from starting. The initializer has not run yet. Keep your volume.

1. Check `docker ps` for a running TypeSer project. Use that instance or stop it before starting another. A different Compose project name changes the volume name but leaves the ports unchanged.
2. Look up the port in the error. For example, run `Get-NetTCPConnection -State Listen -LocalPort 19570` in PowerShell, `ss -ltnp 'sport = :19570'` on Linux or `lsof -nP -iTCP:19570 -sTCP:LISTEN` on macOS. On Windows, also check `netsh interface ipv4 show excludedportrange protocol=tcp`.
3. Retry once the port is available. If it must stay in use, the [npm setup](getting-started.md#npm) selects a free block on your machine. Changing just the Docker mappings can direct sign-in or hot reload to another instance.

If Compose reports `healthy` but Warehouse does not open, try `curl -I http://127.0.0.1:19571/` and `curl -I http://127.0.0.1:19570/@vite/client` on the host (use `curl.exe` in PowerShell). The container health check cannot see host proxy or firewall rules. If only the second port is blocked, the page can load while live reload fails. Check local access and WebSocket rules with your administrator.

## Edit the application

Use the [my-app Configurator](http://localhost:19501/?token=1) to edit and save your own configuration. You can try edits in the Warehouse Configurator, but its sources are installed in `node_modules`, so you cannot save model changes there. You can still create and post documents in Warehouse.

Attach a container-aware editor to the running `dev` service and open `/var/lib/postgresql/my-app`. Try changing the title in `solutions/my_app/forms/empty_home.tsx` and watch the application reload. The Warehouse sources come from the installed `typeser` package. Edits to the platform checkout on the host have no effect on this project.

To run development commands, open a shell in the project.

~~~sh
docker compose exec -w /var/lib/postgresql/my-app dev sh
npm run typecheck
exit
~~~

## Stop, restart or try a new release

~~~sh
docker compose stop
docker compose up -d --wait
~~~

The volume preserves the installed version, sources and database across stops and container rebuilds. To try the latest Docker release in a separate volume, stop the first project to free its ports, then use a new Compose project name.

~~~sh
docker compose stop
docker compose -p typeser-next up --pull always -d --wait
~~~

Use the same `-p typeser-next` for subsequent commands on that project. To switch back, run `docker compose -p typeser-next stop` and then `docker compose up -d --wait`.

## Remove the environment

`docker compose down` removes the container and network and keeps the volume. To copy just the editable sources to a new host directory before removal, run the following while the container still exists. This copy excludes the database and credentials.

~~~sh
docker compose cp dev:/var/lib/postgresql/my-app/solutions ./my-sources
~~~

**The following command permanently deletes the default project's volume, including the database and any source edits inside it.** It also removes the container and network.

~~~sh
docker compose down --volumes --rmi local
~~~
