FROM oven/bun:1-alpine

WORKDIR /app

# Tools to fetch vendored assets at build time
RUN apk add --no-cache curl

COPY package.json bun.lockb* ./
RUN bun install --frozen-lockfile || bun install

# Vendor Plyr + node-vibrant pinned to specific versions so the build is reproducible.
# (We avoid a runtime CDN dep so the share page keeps working if a CDN goes dark.)
RUN mkdir -p public/vendor && \
    curl -sSL -o public/vendor/plyr.css 'https://cdn.plyr.io/3.7.8/plyr.css' && \
    curl -sSL -o public/vendor/plyr.js  'https://cdn.plyr.io/3.7.8/plyr.polyfilled.js' && \
    curl -sSL -o public/vendor/plyr.svg 'https://cdn.plyr.io/3.7.8/plyr.svg' && \
    curl -sSL -o public/vendor/vibrant.js 'https://cdn.jsdelivr.net/npm/node-vibrant@3.1.6/dist/vibrant.min.js' && \
    curl -sSL -o public/vendor/matter.min.js 'https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js' && \
    mkdir -p public/vendor/inter && \
    curl -sSL -o public/vendor/inter/InterVariable.woff2 'https://rsms.me/inter/font-files/InterVariable.woff2' && \
    curl -sSL -o public/vendor/inter/InterVariable-Italic.woff2 'https://rsms.me/inter/font-files/InterVariable-Italic.woff2'

COPY src ./src
COPY public/ ./public/

ENV NODE_ENV=production
EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/-/healthz || exit 1

CMD ["bun", "run", "src/server.ts"]
