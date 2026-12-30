# CouncilGPT OS (v5) web app — local container.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund
COPY . .
# /pb: PocketBase through this site, so one image serves any hostname (Nyaya Setu).
ARG NEXT_PUBLIC_NS_DOMAIN_ROOT=
ENV NEXT_PUBLIC_NS_DOMAIN_ROOT=$NEXT_PUBLIC_NS_DOMAIN_ROOT
ARG NEXT_PUBLIC_OS_PB_URL=/pb
ARG NEXT_PUBLIC_DEMO_MODE=0
# Static pages (titles, metadata) take the country at build time: Nyaya Setu builds with IN.
ARG COUNTRY_CODE=US
# Where /voice/ws is proxied (next.config rewrites are fixed at build time).
ARG VOICE_UPSTREAM=http://voice:8790
ENV COUNTRY_CODE=$COUNTRY_CODE NEXT_PUBLIC_OS_PB_URL=$NEXT_PUBLIC_OS_PB_URL NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE VOICE_UPSTREAM=$VOICE_UPSTREAM NEXT_TELEMETRY_DISABLED=1
RUN npx next build

FROM node:22-slim
WORKDIR /app
# ffmpeg: converts long or video recordings for transcription (lib/os/transcribe.ts).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY --from=build /app ./
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
