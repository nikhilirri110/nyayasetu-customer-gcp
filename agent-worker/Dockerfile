# LISA agent worker — Cloud Run container.
#
# The Claude Agent SDK ships a bundled platform binary it spawns as a
# subprocess, and its built-in tools (Read/Glob/Grep/Bash) need a real shell +
# writable filesystem. Use the Debian-slim Node image (NOT alpine) so the
# bundled binary and `bash`/`grep` are present.
FROM node:20-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm install --legacy-peer-deps
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

FROM node:20-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

# bash + ripgrep/grep are needed by the agent's Bash/Grep tools. python3 +
# python-docx power the `docx` skill, which authors professional .docx files.
# unzip lets the agent inspect a .docx container by hand when diagnosing one;
# the edit path itself goes through jszip (see lib/docx-file.ts).
# poppler-utils gives the agent pdftotext/pdfinfo for materialized PDFs; lxml is
# python-docx's XML engine (pulled in explicitly so the legal_docx helper's raw
# OOXML paths — footnotes, numbering, line numbers — never hit a pure-python
# fallback); openpyxl lets the agent read spreadsheets from the vault.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git ripgrep unzip poppler-utils python3 python3-pip \
  && pip3 install --no-cache-dir --break-system-packages "python-docx>=1.1" lxml openpyxl \
  && rm -rf /var/lib/apt/lists/*

# Sanity-check the docx toolkit at build time so a broken image never ships:
# builds a small document with footnotes/numbering and runs the linter on it.
COPY skills/docx/scripts /tmp/docx-check
RUN cd /tmp/docx-check && python3 legal_docx.py /tmp/docx-check/demo.docx && python3 lint_docx.py /tmp/docx-check/demo.docx && rm -rf /tmp/docx-check

COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps

COPY --from=build /app/dist ./dist
# Bundled Claude Skills (one folder per SKILL.md). Copied into the per-run
# workspace at runtime so the agent discovers them via settingSources.
COPY skills ./skills

# Writable workspace for per-run cwd + .claude/sessions. Cloud Run gives a
# writable /tmp; we keep the workspace under it.
ENV WORKSPACE_ROOT=/tmp/runs
ENV SKILLS_SRC_DIR=/app/skills

# Cloud Run injects PORT; the server reads it.
EXPOSE 8080
CMD ["node", "dist/server.js"]
