# HΦSTO — Node + Express + SQLite (multi-stage, non-root)
FROM node:22-alpine AS builder

RUN apk add --no-cache python3 make g++
WORKDIR /app

COPY package*.json ./
RUN npm ci

# Compila o JSX e copia React/Three/QR para public/ (sem Babel no navegador nem CDN)
COPY public ./public
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime

RUN apk add --no-cache su-exec

WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY package*.json ./
COPY server.js ./
COPY server ./server
COPY --from=builder /app/public ./public
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh

RUN chmod +x /usr/local/bin/entrypoint.sh \
  && mkdir -p /data/uploads \
  && chown -R node:node /app /data

ENV NODE_ENV=production
ENV PORT=2346
ENV DB_PATH=/data/hphisto.db

EXPOSE 2346

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD sh -c 'wget -qO- "http://127.0.0.1:${PORT:-2346}/api/health" >/dev/null 2>&1 || exit 1'

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "server.js"]
