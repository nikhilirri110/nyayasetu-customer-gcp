# Lisa execution engine (CouncilGPT OS v5) — local container.
# Build context: repository root (needs demo/real/caselaw for the offline
# CourtListener cache). The Claude Agent SDK bundles its own CLI binary; it
# authenticates with the host's Claude Code login mounted at /root/.claude.
FROM node:22-slim
WORKDIR /app/engine
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY engine/package*.json ./
RUN npm install --no-audit --no-fund
COPY engine/tsconfig.json ./
COPY engine/src ./src
COPY engine/scripts ./scripts
COPY demo/real/caselaw /app/demo/real/caselaw
# Firm library source (58 clauses) for scripts/seed-library.ts
COPY agent-worker/skills/clause-library /app/agent-worker/skills/clause-library
ENV NODE_ENV=production ENGINE_PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "tsx", "src/index.ts"]
