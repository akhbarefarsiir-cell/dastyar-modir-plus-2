# Multi-stage production Dockerfile for Dastyar Modir Plus (TypeScript / React / Express)
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json bun.lock* package-lock.json* ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV STORAGE_DRIVER=file

# Optional ffmpeg for video/image watermarking
RUN apk add --no-cache ffmpeg

# Run as non-root user for security
RUN addgroup -S dastyar && adduser -S dastyar -G dastyar && mkdir -p /app/data && chown -R dastyar:dastyar /app

COPY --from=builder --chown=dastyar:dastyar /app/package.json ./
COPY --from=builder --chown=dastyar:dastyar /app/node_modules ./node_modules
COPY --from=builder --chown=dastyar:dastyar /app/dist ./dist
COPY --from=builder --chown=dastyar:dastyar /app/firebase-applet-config.json ./

USER dastyar

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health/ready || exit 1

CMD ["node", "dist/server/server.js"]
