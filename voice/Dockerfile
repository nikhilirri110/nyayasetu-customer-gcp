# Lisa voice gateway (CouncilGPT OS v5). Build context: repository root, since
# the tool declarations live in lib/os/voice-tools.ts (shared with the app).
# Google credentials are mounted at runtime (never copied into the image).
FROM node:22-slim
WORKDIR /app/voice
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY voice/package*.json ./
RUN npm install --no-audit --no-fund
COPY voice/tsconfig.json ./
COPY voice/src ./src
COPY lib/os/voice-tools.ts lib/os/phone-tools.ts lib/os/client-call-voice.ts /app/lib/os/
ENV NODE_ENV=production VOICE_PORT=8790
EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8790/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "tsx", "src/index.ts"]
