#!/bin/sh
set -eu

# create-typeser derives the dev ports from the absolute project path.
cd /var/lib/postgresql
ready=false
if [ -f my-app/.local/create-typeser.json ]; then
    ready=$(node -p 'require("./my-app/.local/create-typeser.json").ready === true')
fi
if [ "$ready" != true ]; then
    if [ "$TYPESER_VERSION" != latest ]; then
        export npm_config_prefer_offline=true
    fi
    # Schema, JDK, PostgreSQL binaries, cluster mode, default port/name/user, random password.
    printf '%s\n' my_app "$JAVA_HOME" "$(pg_config --bindir)" new '' '' '' \
        "$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')" |
        npm create --yes "typeser@$TYPESER_VERSION" my-app -- --with-demo --with-mcp --java-host binary
fi

cd my-app
# Run the same CLI as npm run dev, directly under Docker's init for SIGTERM.
exec node --import /opt/typeser/ports.mjs node_modules/typeser/bin/typeser.mjs dev
