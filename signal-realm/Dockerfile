# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS dependencies
WORKDIR /realm
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY tsconfig.json vite.config.ts ./
COPY shared/ shared/
COPY game-client/ game-client/
COPY game-server/src/ game-server/src/
RUN npm run build:all

FROM dependencies AS runtime-dependencies
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim AS game-server
WORKDIR /realm
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787
COPY --from=runtime-dependencies /realm/node_modules ./node_modules
COPY --from=build /realm/game-server/dist/index.mjs ./game-server/dist/index.mjs
USER node
EXPOSE 8787
CMD ["node","game-server/dist/index.mjs"]

FROM caddy:2-alpine AS caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /realm/game-client/dist/ /srv/realm/

