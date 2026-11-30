# syntax=docker/dockerfile:1.7

FROM ubuntu:24.04

ENV CI=true

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates \
    build-essential \
    make \
    git \
    curl wget xz-utils \
    imagemagick librsvg2-bin optipng cairosvg zopfli \
  && rm -rf /var/lib/apt/lists/*

# Ubuntu's own nodejs package is too old (Mocha needs Node 20.19+), so install an official Node LTS build
ARG NODE_VERSION=v26.13.1
RUN set -eux; \
    case "$(dpkg --print-architecture)" in \
      amd64) arch=x64 ;; \
      arm64) arch=arm64 ;; \
      *) echo "Unsupported architecture" >&2; exit 1 ;; \
    esac; \
    file="node-${NODE_VERSION}-linux-${arch}.tar.xz"; \
    cd /tmp; \
    curl -fsSLO "https://nodejs.org/dist/${NODE_VERSION}/${file}"; \
    curl -fsSLO "https://nodejs.org/dist/${NODE_VERSION}/SHASUMS256.txt"; \
    grep " ${file}\$" SHASUMS256.txt | sha256sum -c -; \
    tar -xJf "${file}" -C /usr/local --strip-components=1 --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md; \
    rm "${file}" SHASUMS256.txt; \
    node --version

RUN wget -qO- https://get.pnpm.io/install.sh | ENV="$HOME/.bashrc" \
                                               SHELL="$(which bash)" \
                                               PNPM_VERSION="12.23.0" bash -

RUN SHELL="$(which bash)" /root/.local/share/pnpm/bin/pnpm setup

ENV PATH "$PATH:/root/.local/share/pnpm/bin"
