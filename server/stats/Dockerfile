# Stats server image. Build from the repository root, not from this folder:
#   docker build -f server/stats/Dockerfile -t ghosthands-stats .
# The image holds only the stats server and the shared usage format. It is not the desktop app.
FROM node:26.15.0-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    DATA_DIR=/data \
    KEEP_DAYS=90

WORKDIR /app

# Node runs the TypeScript sources directly. The "type" field makes them ES modules.
# The only package the stats server needs is zod. Keep this version equal to the one in
# pnpm-lock.yaml (zod@4.6.7) and change both together.
RUN printf '{"type":"module","private":true}\n' > package.json \
 && npm install --omit=dev --no-audit --no-fund --no-package-lock zod@4.6.7 \
 && mkdir -p /data \
 && chown node:node /data

COPY src/shared ./src/shared
COPY server/stats ./server/stats

USER node

VOLUME ["/data"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || '8787') + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "server/stats/main.ts"]
