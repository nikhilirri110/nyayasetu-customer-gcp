# Lisa's browser (CouncilGPT OS v5). A real, headed Chrome per lawyer on a
# virtual display (Xvfb), driven by the engine through Playwright and shown
# live in the app, where the lawyer can take over. Build context: repository root.
FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /app/browser
COPY browser/package*.json ./
RUN npm install --no-audit --no-fund
COPY browser/tsconfig.json ./
COPY browser/src ./src
ENV NODE_ENV=production BROWSER_PORT=8795 BROWSER_PROFILES=/profiles
EXPOSE 8795
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8795/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENV DISPLAY=:99
# Runs as pwuser (the image's unprivileged user): entrypoint.sh fixes the
# ownership of the profiles volume as root, then drops to pwuser for Xvfb,
# Node and Chrome. Chrome keeps its sandbox on, which needs the seccomp
# profile in deploy/browser-seccomp.json (docker-compose.prod.yml sets it).
COPY browser/entrypoint.sh /app/browser/entrypoint.sh
RUN chmod 755 /app/browser/entrypoint.sh && mkdir -p /profiles && chown pwuser:pwuser /profiles && chmod 700 /profiles
CMD ["sh", "/app/browser/entrypoint.sh"]
