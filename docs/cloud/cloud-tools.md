# Install the cloud demo toolchain

For an explicit cloud demo deployment, check the browser's connection to the task first. These instructions target Ubuntu or Debian with Bash, a full JDK 26, Maven 3.9, Node.js LTS with npm, and a writable PostgreSQL 18 or later. The project compiles for Java 21. JDK 27.0.1.1 fails during compilation with `com.sun.tools.javac.tree.EndPosTable`. Use a JDK 26 patch for this checkout. [Cloud browser check](cloud-demo.md#check-the-browser-before-installing-anything)

## Set up the tool paths

From the checkout root as the deployment user, save these paths for later shells. The build, database and restart commands source this file. If `pg_config --bindir` points to a directory containing PostgreSQL 18+ `postgres`, `initdb` and `pg_ctl`, and `jq` is available, go straight to [Build tools](#build-tools). Otherwise choose the installation below that matches your access.

```bash
mkdir -p .local/cloud-tools
cat > .local/cloud-tools/env.sh <<'ENV'
if [[ -x "$PWD/.local/cloud-tools/jdk/bin/javac" ]]; then export JAVA_HOME="$PWD/.local/cloud-tools/jdk"; fi
if [[ -d "$PWD/.local/cloud-tools/node-libs" ]]; then export LD_LIBRARY_PATH="$PWD/.local/cloud-tools/node-libs${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"; fi
export PATH="$PWD/.local/cloud-tools/node/bin:$PWD/.local/cloud-tools/jdk/bin:$PWD/.local/cloud-tools/maven/bin:$PWD/.local/cloud-tools/postgres/bin:$PATH"
ENV
source .local/cloud-tools/env.sh
```

## System packages

Run this block from an administrative shell or a user with passwordless sudo on the cloud computer. The PostgreSQL project's apt repository supplies the current stable server and tools. On a pre-equipped machine, check `pg_config --bindir` and the `postgres --version` in that directory. The demo creates its own cluster. [PostgreSQL apt packages](https://www.postgresql.org/download/linux/ubuntu/)

```bash
set -euo pipefail
admin=()
if (( EUID != 0 )); then admin=(sudo -n); fi
"${admin[@]}" apt-get update -qq
"${admin[@]}" env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  ca-certificates curl git jq xz-utils libatomic1 postgresql-common
"${admin[@]}" /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
"${admin[@]}" env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postgresql
"$(pg_config --bindir)/postgres" --version
```

## Install PostgreSQL without sudo

On a managed Linux machine with `curl`, `sha256sum` and outbound HTTPS, run this block from the checkout root as the deployment user. It installs the PostgreSQL server, clients, `jq` and `xz` into a user-owned prefix. The [database step](cloud-demo.md#create-the-local-database-once) creates the cluster separately under `.local/cloud-demo`. [Micromamba releases](https://github.com/mamba-org/micromamba-releases/releases/tag/2.10.0-0) · [PostgreSQL on conda-forge](https://anaconda.org/conda-forge/postgresql)

```bash
set -euo pipefail
source .local/cloud-tools/env.sh
tools="$PWD/.local/cloud-tools"
case "$(uname -m)" in
  x86_64) file=micromamba-linux-64 ;;
  aarch64|arm64) file=micromamba-linux-aarch64 ;;
  *) echo "Choose an x86_64 or ARM64 Linux machine" >&2; exit 1 ;;
esac
mkdir -p "$tools/downloads"
(
  cd "$tools/downloads"
  base=https://github.com/mamba-org/micromamba-releases/releases/download/2.10.0-0
  curl -fsSLO "$base/$file"
  curl -fsSLO "$base/$file.sha256"
  printf '%s  %s\n' "$(cat "$file.sha256")" "$file" | sha256sum -c -
  chmod u+x "$file"
  MAMBA_ROOT_PREFIX="$tools/mamba" "./$file" --no-rc create --yes \
    --override-channels -c conda-forge -p "$tools/postgres" 'postgresql>=18' jq xz
)
"$(pg_config --bindir)/postgres" --version
jq --version
```

## Build tools

Run the following block as the desktop user in the checkout root. On a clean machine it installs the latest Node.js LTS, Temurin JDK 26 and Maven 3.9.x under `.local/cloud-tools`. It checks each archive against the distributor's checksum. If compatible tools are already on `PATH`, continue directly to the build. [Node.js releases](https://nodejs.org/dist/) · [Temurin API](https://api.adoptium.net/) · [Apache Maven distributions](https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/)

```bash
set -euo pipefail
source .local/cloud-tools/env.sh
tools="$PWD/.local/cloud-tools"
case "$(uname -m)" in
  x86_64) node_arch=x64; jdk_arch=x64 ;;
  aarch64|arm64) node_arch=arm64; jdk_arch=aarch64 ;;
  *) echo "Choose an x86_64 or ARM64 Linux machine" >&2; exit 1 ;;
esac
mkdir -p "$tools"/{downloads,node,jdk,maven}
(
  cd "$tools/downloads"
  curl -fsSLo node.json https://nodejs.org/dist/index.json
  node_version=$(jq -er 'first(.[] | select(.lts != false)) | .version' node.json)
  file="node-$node_version-linux-$node_arch.tar.xz"
  curl -fsSLO "https://nodejs.org/dist/$node_version/$file"
  curl -fsSLo node.sha256 "https://nodejs.org/dist/$node_version/SHASUMS256.txt"
  awk -v f="$file" '$2 == f' node.sha256 | sha256sum -c -
  tar -xJf "$file" --strip-components=1 -C "$tools/node"
  if [[ -r "$tools/postgres/lib/libatomic.so.1" ]] && ldd "$tools/node/bin/node" | grep -F 'libatomic.so.1 => not found' >/dev/null; then
    mkdir -p "$tools/node-libs"
    ln -sfn "$tools/postgres/lib/libatomic.so.1" "$tools/node-libs/libatomic.so.1"
  fi

  curl -fsSLo jdk.json "https://api.adoptium.net/v3/assets/latest/26/hotspot?architecture=$jdk_arch&image_type=jdk&os=linux&vendor=eclipse"
  curl -fsSLo jdk.tar.gz "$(jq -er '.[0].binary.package.link' jdk.json)"
  jq -er '.[0].binary.package.checksum + "  jdk.tar.gz"' jdk.json | sha256sum -c -
  tar -xzf jdk.tar.gz --strip-components=1 -C "$tools/jdk"

  base=https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven
  curl -fsSLo maven.xml "$base/maven-metadata.xml"
  mvn_version=$(sed -nE 's/.*<version>(3\.9\.[0-9]+)<\/version>.*/\1/p' maven.xml | sort -V | tail -1)
  url="$base/$mvn_version/apache-maven-$mvn_version-bin.tar.gz"
  curl -fsSLo maven.tar.gz "$url"
  curl -fsSLo maven.sha512 "$url.sha512"
  printf '%s  maven.tar.gz\n' "$(cat maven.sha512)" | sha512sum -c -
  tar -xzf maven.tar.gz --strip-components=1 -C "$tools/maven"
)
source "$tools/env.sh"
node --version
npm --version
javac -version
mvn --version
```

Continue with [Build the checkout](cloud-demo.md#build-the-checkout).

## Maven behind a managed proxy

Maven reads its proxy and mirror configuration from Maven settings. If the provider supplies `~/.m2/settings.xml`, the build uses it automatically. For a provider-supplied settings file elsewhere, export `CLOUD_MAVEN_SETTINGS` with its absolute path before running the build. The following fallback takes the shell's proxy URL and host exclusions and writes a per-checkout settings file with owner-only permissions. The build picks it up on retry. For a network with port-specific or CIDR exclusions, use the provider's Maven settings. [Maven proxy settings](https://maven.apache.org/guides/mini/guide-proxies.html)

```bash
set -euo pipefail
umask 077
mkdir -p secrets
python3 - <<'PY'
import os
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET

url = next((os.environ[k] for k in ("https_proxy", "HTTPS_PROXY", "http_proxy", "HTTP_PROXY")
            if os.environ.get(k)), "")
p = urlsplit(url)
if p.scheme not in ("http", "https") or not p.hostname:
    raise SystemExit("Use the cloud provider's Maven proxy settings")
settings = ET.Element("settings")
proxy = ET.SubElement(ET.SubElement(settings, "proxies"), "proxy")
bypass = ["localhost", "127.0.0.1", "[::1]"]
for host in (os.getenv("no_proxy") or os.getenv("NO_PROXY", "")).split(","):
    host = host.strip()
    if host.startswith("."):
        bypass.extend([host[1:], "*" + host])
    elif host:
        bypass.append(host)
fields = {"id": "cloud", "active": "true", "protocol": p.scheme, "host": p.hostname,
          "port": str(p.port or (443 if p.scheme == "https" else 80)),
          "nonProxyHosts": "|".join(dict.fromkeys(bypass))}
for key, value in (("username", p.username), ("password", p.password)):
    if value is not None:
        fields[key] = unquote(value)
for key, value in fields.items():
    ET.SubElement(proxy, key).text = value
with Path("secrets/cloud-maven-settings.xml").open("xb") as f:
    ET.ElementTree(settings).write(f, encoding="utf-8", xml_declaration=True)
PY
```

For a `PKIX path building failed` error, use the provider's trusted CA store. On Debian or Ubuntu, the block below selects the system Java truststore when available. On an image with only the system PEM bundle, it converts its trusted CA certificates into a checkout-local Java truststore. Run it with the build JDK on `PATH` to keep TLS verification enabled. [Java truststore settings](https://docs.oracle.com/en/java/javase/26/security/java-secure-socket-extension-jsse-reference-guide.html)

```bash
set -euo pipefail
source .local/cloud-tools/env.sh
truststore=/etc/ssl/certs/java/cacerts
if [[ ! -r "$truststore" ]]; then
  truststore=.local/cloud-tools/maven-cacerts
  cat > .local/cloud-tools/CloudTrust.java <<'JAVA'
import java.nio.file.*;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;

class CloudTrust {
    public static void main(String[] args) throws Exception {
        var store = KeyStore.getInstance("JKS");
        store.load(null, null);
        try (var input = Files.newInputStream(Path.of(args[0]))) {
            var certs = CertificateFactory.getInstance("X.509").generateCertificates(input);
            if (certs.isEmpty()) throw new IllegalArgumentException("No trusted CA certificates");
            int i = 0;
            for (var cert : certs) store.setCertificateEntry("ca-" + ++i, cert);
        }
        try (var output = Files.newOutputStream(Path.of(args[1]))) {
            store.store(output, "changeit".toCharArray());
        }
    }
}
JAVA
  java .local/cloud-tools/CloudTrust.java /etc/ssl/certs/ca-certificates.crt "$truststore"
fi
printf 'export MAVEN_OPTS="${MAVEN_OPTS:-} -Djavax.net.ssl.trustStore=%s"\n' "$truststore" \
  > .local/cloud-tools/maven-env.sh
```

Repeat [Build the checkout](cloud-demo.md#build-the-checkout) from the checkout root. Its Maven invocation loads the saved proxy and trust settings.
