# Deploy the Warehouse demo on a cloud computer

Use this runbook for a request such as **“Deploy https://github.com/tspoh/TypeSer on this cloud computer.”** The default is the bundled `demo_typeser` in `dev`. A complete interactive handoff shows the populated Warehouse demo and its configurator in the browser the user can actually open.

## Check the browser before installing anything

A browser resolves `localhost` within its own network environment. A shell in a task VM and a browser displayed beside that task can have different loopback interfaces. An HTTP 200 from the shell establishes only that the shell can reach the server.

**Returning to a running demo?** Leave the processes and database in place. Open the [two application URLs](#start-the-sites-and-open-both-pages) in the intended browser and check the rendered content. If only the shell can reach them, use the private access options below with the existing services. Restoring browser access requires no further Save to PG.

**On a fresh machine**, start this temporary probe in a separate terminal or background job **in the session that will run Java**. It uses an existing Python 3 interpreter, serves only a random marker and exits after five minutes. If Python is absent, use an already available HTTP server bound to `127.0.0.1` serving only a fresh marker from an empty directory.

```bash
python3 -u - <<'PY'
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from secrets import token_hex
from threading import Event, Thread

marker = token_hex(8)

class Probe(BaseHTTPRequestHandler):
    def do_GET(self):
        body = f"TypeSer {marker} port {self.server.server_port}\n".encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

with ExitStack() as stack:
    for port in (15321, 15301, 15311):  # Add 15331 when testing the integration site.
        server = stack.enter_context(ThreadingHTTPServer(("127.0.0.1", port), Probe))
        Thread(target=server.serve_forever, daemon=True).start()
        print(f"http://localhost:{port}/  ->  TypeSer {marker} port {port}")
    try:
        Event().wait(300)
    except KeyboardInterrupt:
        pass
PY
```

In the **handoff browser**, visit the three printed URLs. Match the marker **and port** on each page. They cover Warehouse (15321), its configurator (15301) and sign-in (15311). Stop this probe with Ctrl+C or end its own job before starting Java. If a port is already occupied, identify the existing service before doing anything with it.

If the markers are missing, first select a browser on the same VM and network as the shell. Alternatively, if the provider offers SSH and allows port forwarding to that exact session, run this command **on the browser's machine**. Replace `your-cloud-ssh-profile` with the provider's configured SSH profile. Keep the connection open. On a fresh machine, repeat the marker check. For an already running demo, reopen the two application URLs directly. To include the optional integration site, add `-L 127.0.0.1:15331:127.0.0.1:15331` before the profile name. [OpenSSH local forwarding](https://man.openbsd.org/ssh#L)

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:15321:127.0.0.1:15321 -L 127.0.0.1:15301:127.0.0.1:15301 -L 127.0.0.1:15311:127.0.0.1:15311 your-cloud-ssh-profile
```

Keep the TypeSer dev servers bound to loopback. A provider's private HTTPS preview changes the browser origin. A marker can load there while a sign-in redirect still goes to the registry's `http://localhost:15311`. Use a same-machine browser or port-preserving private forwarding for the bundled configuration. The Java root (15002) and PostgreSQL (15432) serve internal checks.

When choosing a fresh machine for an interactive demo, select one with a desktop the user can view. If the available session has no working browser route, tell the user before installing the toolchain and select a reachable environment when available. If the request also calls for deployment on that specific machine, complete the terminal steps there and keep its services running. Report the saved PG version, shell HTTP results and the two browser pages individually.

### Choosing a browser in a hosted task

- **OpenAI Dot and Codex Cloud.** A Dot can start a coding task in a Codex Cloud environment that has already been set up. When Browser Use and Desktop are available in that task, open both tabs there. Its browser shares the task VM's `localhost`. For a browser outside the VM, supported environments offer **HTTP Previews**. Add each port under that setting, choose **Apply** and **Apply to this chat**, then open its private HTTPS link from the task. Only the initiating user can open that link. The bundled TypeSer sign-in still expects the localhost origins above. [Dot tasks](https://learn.chatgpt.com/docs/dots/tasks-and-memory) · [Cloud browser](https://learn.chatgpt.com/docs/browser) · [HTTP Previews and SSH](https://learn.chatgpt.com/docs/environments/cloud-environments#preview-an-app-or-connect-over-ssh)
- **Anthropic Claude Cowork and Claude Code.** Cowork's built-in browser runs in Claude Desktop even when the task runs in the cloud. Check whether that desktop can reach the task. Claude Code Desktop supports several local preview servers through `.claude/launch.json`. For a session on an SSH host, Anthropic documents forwarding the required ports from the desktop computer. [Cowork browser](https://support.claude.com/en/articles/16607400-use-the-built-in-browser-in-claude-cowork) · [Claude Code previews](https://code.claude.com/docs/en/desktop#configure-preview-servers) · [Remote port forwarding](https://code.claude.com/docs/en/desktop#reach-a-port-on-the-remote-machine)

## Get the checkout

Use Ubuntu or Debian with Bash and outbound HTTPS. Run the deployment blocks as an unprivileged user in the checkout root. A machine without sudo can use [PostgreSQL in a user-owned directory](cloud-tools.md#install-postgresql-without-sudo). On a root-only image run the [system package block](cloud-tools.md#system-packages) as root, then switch to the desktop user. On a fresh image without one, `useradd -m -s /bin/bash typeser-demo` and `runuser -l typeser-demo` create and select an account that can run PostgreSQL.

If the agent already has this checkout, use its root. Otherwise clone with Git when available. The same command uses the shell's existing GitHub read access for a private repository and works anonymously once the repository is public. The demo generates its own local credentials.

```bash
GIT_TERMINAL_PROMPT=0 git clone https://github.com/tspoh/TypeSer.git && cd TypeSer
```

If shell Git lacks credentials and the agent's GitHub connection can read private `main`, use that connection to obtain a complete archive of one commit. With an authenticated GitHub CLI, run this from the parent directory.

```bash
set -euo pipefail
rev=$(gh api repos/tspoh/TypeSer/commits/main --jq .sha)
mkdir TypeSer
gh api "repos/tspoh/TypeSer/tarball/$rev" | tar -xz --strip-components=1 -C TypeSer
cd TypeSer
test -f pom.xml && test -f package-lock.json && test -f common-resources/typeser-demo-apps.json
printf 'Source revision %s\n' "$rev"
```

If access lives in a GitHub connector, use its checkout or archive export for that revision. A connector with tree and blob access can instead restore the full tracked tree at that commit, including binary files and executable modes. For a public repository, `curl -fL "https://api.github.com/repos/tspoh/TypeSer/tarball/$rev"` can supply the archive to the same `tar` command, with `rev` set to the commit SHA shown on GitHub. The local dev build and first Save to PG work from this snapshot. A Git checkout is required for workflows that publish a Git-stamped hosted bundle. [GitHub repository archives](https://docs.github.com/en/rest/repos/contents#download-a-repository-archive-tar)

Install any missing [cloud tools](cloud-tools.md) now. Use the checkout's `common-resources/typeser-demo-apps.json`. All configuration and site sources are included in `solutions.demo/demo_typeser`.

## Build the checkout

```bash
set -euo pipefail
umask 077
if [[ -f .local/cloud-tools/env.sh ]]; then source .local/cloud-tools/env.sh; fi
npm ci --cache "$PWD/.local/npm-cache" --no-audit --no-fund
maven_settings=()
if [[ -n ${CLOUD_MAVEN_SETTINGS:-} || -f secrets/cloud-maven-settings.xml ]]; then
  maven_settings=(-s "${CLOUD_MAVEN_SETTINGS:-$PWD/secrets/cloud-maven-settings.xml}")
fi
if [[ -f .local/cloud-tools/maven-env.sh ]]; then source .local/cloud-tools/maven-env.sh; fi
mvn "${maven_settings[@]}" -B -ntp -Dmaven.repo.local="$PWD/.local/m2" -DskipTests package
node scripts/typeser.mjs check
node scripts/typeser.mjs save-to-pg dev demo_typeser --dry-run
```

The dry run should name database `typeser`, schema `demo_typeser`, application `demo_typeser.dba` and origin `http://localhost:15301`.

If Maven Central requires the cloud computer's proxy or Maven reports a certificate-chain error, apply the [Maven proxy and CA settings](cloud-tools.md#maven-behind-a-managed-proxy) and repeat the build.

## Create the local database once

Use a fresh checkout for this step. It creates a dedicated PostgreSQL cluster under `.local/cloud-demo`, listening on loopback port 15432. It generates a database password and a deploy token in the ignored `secrets/dev-secrets.json`. If returning to this demo, go to [Restart](#restart).

```bash
set -euo pipefail
umask 077
if [[ -f .local/cloud-tools/env.sh ]]; then source .local/cloud-tools/env.sh; fi
state="$PWD/.local/cloud-demo"
pgbin="$(pg_config --bindir)"
test "$(id -u)" -ne 0
test ! -e secrets/dev-secrets.json
test ! -e "$state/pgdata"
mkdir -p secrets "$state/socket"
node --input-type=module -e '
  import {randomBytes} from "node:crypto";
  import {writeFileSync} from "node:fs";
  import {userInfo} from "node:os";
  const password = randomBytes(32).toString("hex");
  const settings = {
    TYPESER_DATABASE_URL: "jdbc:postgresql://127.0.0.1:15432/typeser",
    TYPESER_DATABASE_USER: userInfo().username,
    TYPESER_DATABASE_PASSWORD: password,
    TYPESER_DEPLOY_TOKEN: randomBytes(32).toString("hex")
  };
  writeFileSync("secrets/dev-secrets.json", JSON.stringify(settings), {flag:"wx", mode:0o600});
  process.stdout.write(password + "\n");
' | "$pgbin/initdb" -D "$state/pgdata" --pwfile=/dev/stdin \
      --auth-local=peer --auth-host=scram-sha-256 --encoding=UTF8 --locale=C.UTF-8 \
      -c max_locks_per_transaction=128
"$pgbin/pg_ctl" -D "$state/pgdata" -l "$state/postgres.log" \
  -o "-h 127.0.0.1 -p 15432 -k '$state/socket'" -w start
psql=("$pgbin/psql" -X -w -h "$state/socket" -p 15432 -v ON_ERROR_STOP=1)
"${psql[@]}" -d postgres -c 'CREATE ROLE r1_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
"${psql[@]}" -d postgres -c 'CREATE DATABASE typeser'
"${psql[@]}" -d typeser -f src/sql/bootstrap/0100-app.sql
```

## Start Java and publish the demo

From the checkout root, start the dev host and wait for its registered DBA entry to appear. Java registers the bundled applications, prepares their new schemas and seeds the real local DBA. The first Save to PG signs in as `1@localhost` and creates the demo data.

```bash
set -euo pipefail
if [[ -f .local/cloud-tools/env.sh ]]; then source .local/cloud-tools/env.sh; fi
state="$PWD/.local/cloud-demo"
nohup java -Dtypeser.project-root="$PWD" -jar target/typeser-host.jar \
  --spring.profiles.active=dev --server.address=127.0.0.1 \
  >"$state/java.log" 2>&1 </dev/null &
java_pid=$!
echo "$java_pid" >"$state/java.pid"
curl -fsS --retry 40 --retry-connrefused --retry-delay 1 --max-time 5 \
  http://localhost:15002/api/health-status -o "$state/health.json"
kill -0 "$java_pid"
pg=$(jq -er '.apps["15300"].pg | tonumber' "$state/health.json")
if (( pg == 0 )); then
  node scripts/typeser.mjs save-to-pg dev demo_typeser >"$state/save-pg.json"
  jq -e '.publication_outcome == "committed"' "$state/save-pg.json"
fi
```

The repository ships the canonical sources and generated site projections. This first run uses them as checked in. For a later configuration change, use the [three Node save commands](../source-authoring.md#run-from-node). On an ambiguous PG outcome or a failure after commit, check the current PG version before retrying.

## Start the sites and open both pages

```bash
set -euo pipefail
if [[ -f .local/cloud-tools/env.sh ]]; then source .local/cloud-tools/env.sh; fi
state="$PWD/.local/cloud-demo"
nohup node scripts/typeser.mjs start dev --group demo_typeser \
  >"$state/sites.log" 2>&1 </dev/null &
echo "$!" >"$state/sites.pid"
for port in 15321 15301; do
  curl -fsS --retry 40 --retry-all-errors --retry-delay 1 --max-time 5 \
    "http://localhost:$port/@vite/client" -o "$state/vite-$port.js"
  grep -q 'createHotContext' "$state/vite-$port.js"
done
curl -fsS http://localhost:15002/api/health-status | \
  jq -e '(.apps["15300"].pg | tonumber) > 0 and .apps["15300"].pg == .apps["15320"].pg'
"$(pg_config --bindir)/psql" -X -w -h "$state/socket" -p 15432 -d typeser \
  -c 'SELECT description$ FROM demo_typeser.demo_warehouse WHERE NOT is_group$ ORDER BY description$'
```

A fresh run includes **North warehouse** and **South warehouse**. The development sites use Vite. The health field `pg` identifies the saved configuration. The hosted bundle fields `jsPg` and `ready` apply to uploaded bundles.

Open these two tabs in the browser that passed the marker check. On a shared Linux desktop, `xdg-open 'http://localhost:15321/?token=1'` and `xdg-open 'http://localhost:15301/?token=1'` request the tabs. Confirm the rendered content below in that browser. Keep Java, Vite and PostgreSQL running after handoff.

| Tab | What to verify |
| --- | --- |
| [Warehouse demo](http://localhost:15321/?token=1) | Open **Warehouse → Catalogs → Warehouses**, expand **Operations** and find **North warehouse** and **South warehouse**. |
| [Warehouse configurator](http://localhost:15301/?token=1) | The configurator opens for `demo_typeser` and shows **Metadata**. |

The integration site also runs at [localhost:15331](http://localhost:15331/?token=1). If only terminal checks passed, report the confirmed PG version, warehouse names and responding ports, plus which browser still needs a route. Keep the running services available for that handoff.

## Restart

If the pages already respond and show the saved demo, reopen the two tabs. After a machine restart, return to the same checkout and start its existing database.

```bash
set -euo pipefail
state="$PWD/.local/cloud-demo"
if [[ -f .local/cloud-tools/env.sh ]]; then source .local/cloud-tools/env.sh; fi
pgbin="$(pg_config --bindir)"
if ! "$pgbin/pg_ctl" -D "$state/pgdata" status >/dev/null; then
  "$pgbin/pg_ctl" -D "$state/pgdata" -l "$state/postgres.log" \
    -o "-h 127.0.0.1 -p 15432 -k '$state/socket'" -w start
fi
```

Run the [Java](#start-java-and-publish-the-demo) and [site](#start-the-sites-and-open-both-pages) sections for the stopped processes. They reuse the existing configuration version. Inspect `postgres.log`, `java.log` or `sites.log` under `.local/cloud-demo/` if a service fails to start. A port owned by another checkout requires a separate machine or isolated network for this demo.
