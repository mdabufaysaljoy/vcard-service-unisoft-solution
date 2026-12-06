# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f
ARG MONGO_IMAGE=mongo:8.0@sha256:9441accde1ef1963cd2c03f8b375d0e68fd0eec1ee087fb5735a4a688023e4f4
FROM ${MONGO_IMAGE} AS database-tools
FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/card-renderer/package.json packages/card-renderer/package.json
COPY packages/qr-engine/package.json packages/qr-engine/package.json
RUN npm ci --ignore-scripts

FROM dependencies AS build
COPY tsconfig*.json ./
COPY apps apps
COPY packages packages
COPY scripts scripts
# These are validation-only build origins, never credentials or deployed host claims.
ENV NEXT_TELEMETRY_DISABLED=1 PUBLIC_BASE_URL=https://build.invalid INTERNAL_API_URL=http://api:4000
RUN npm run build

FROM dependencies AS api-dependencies
RUN npm prune --omit=dev --ignore-scripts

FROM ${NODE_IMAGE} AS api
ARG APP_UID=1000
ARG APP_GID=1000
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=4000 UPLOAD_DIR=/var/lib/vcard/media
WORKDIR /app
COPY --from=api-dependencies /app/node_modules ./node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/packages/qr-engine/package.json ./packages/qr-engine/package.json
COPY --from=build /app/packages/qr-engine/dist ./packages/qr-engine/dist
COPY --from=build /app/packages/qr-engine/assets ./packages/qr-engine/assets
COPY --from=build /app/package.json ./package.json
COPY scripts/runtime-secrets.mjs ./scripts/runtime-secrets.mjs
RUN if [ "$APP_GID" != "1000" ]; then groupmod -o -g "$APP_GID" node; fi && if [ "$APP_UID" != "1000" ]; then usermod -o -u "$APP_UID" -g "$APP_GID" node; fi && mkdir -p /var/lib/vcard/media && chown -R node:node /var/lib/vcard/media
USER node
EXPOSE 4000
CMD ["node", "--import", "./scripts/runtime-secrets.mjs", "apps/api/dist/server.js"]

FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]

FROM build AS tools
ARG APP_UID=1000
ARG APP_GID=1000
RUN apt-get update && apt-get install -y --no-install-recommends libgssapi-krb5-2 ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production UPLOAD_DIR=/var/lib/vcard/media
COPY --from=database-tools /usr/bin/mongodump /usr/local/bin/mongodump
COPY --from=database-tools /usr/bin/mongorestore /usr/local/bin/mongorestore
RUN if [ "$APP_GID" != "1000" ]; then groupmod -o -g "$APP_GID" node; fi && if [ "$APP_UID" != "1000" ]; then usermod -o -u "$APP_UID" -g "$APP_GID" node; fi && mkdir -p /backups/.staging /var/lib/vcard/media && chown -R node:node /backups /var/lib/vcard/media
USER node
ENTRYPOINT ["node", "--import", "./scripts/runtime-secrets.mjs", "--import", "tsx"]
