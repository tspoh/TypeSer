FROM node:24-bookworm-slim AS node
FROM eclipse-temurin:21-jdk-noble AS jdk
FROM postgres:18-trixie

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
COPY --from=jdk /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk PATH="/opt/java/openjdk/bin:${PATH}"
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && node --version && npm --version && java --version && javac --version

COPY start.sh ports.mjs workspace.mjs /opt/typeser/
ARG TYPESER_VERSION=latest
ENV TYPESER_VERSION=${TYPESER_VERSION}
LABEL org.opencontainers.image.source="https://github.com/tspoh/TypeSer" \
      org.opencontainers.image.title="TypeSer development environment" \
      org.opencontainers.image.version="${TYPESER_VERSION}" \
      org.opencontainers.image.licenses="Apache-2.0"
RUN mkdir /opt/typeser/npm-cache && chown postgres:postgres /opt/typeser/npm-cache
USER postgres
WORKDIR /var/lib/postgresql
# Hub images carry the matching npm archives. Local builds resolve latest at first start.
ENV npm_config_cache=/opt/typeser/npm-cache
RUN if [ "$TYPESER_VERSION" != latest ]; then \
        set -eu; \
        host=$(npm view "typeser@$TYPESER_VERSION" typeserHost); \
        test -n "$host"; \
        for package in "create-typeser@$TYPESER_VERSION" "typeser@$TYPESER_VERSION" "@typeser/java-host@$host"; do \
            npm cache add "$package"; \
        done; \
    fi
STOPSIGNAL SIGTERM
ENTRYPOINT ["sh", "/opt/typeser/start.sh"]
