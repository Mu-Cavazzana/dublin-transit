# The images of docker-compose.prod.yml:
#   api   the API, which also runs the database migrations and the timetable import
#   web   the web app

FROM node:24-alpine AS base
WORKDIR /app

# Only what npm needs, so a change in the code does not install everything again.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY packages/contract/package.json packages/contract/
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma

FROM manifests AS dependencies
RUN --mount=type=cache,target=/root/.npm npm ci
COPY packages packages

FROM dependencies AS build-api
COPY apps/api apps/api
RUN npm run build -w apps/api

FROM dependencies AS build-web
COPY apps/web apps/web
# Caddy serves the API under /api at the address of the web app, so the image works at any address.
ENV NEXT_PUBLIC_API_URL=/api NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w apps/web

FROM manifests AS api
ENV NODE_ENV=production
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev -w apps/api
COPY --from=build-api /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
# The import downloads the timetable here.
RUN mkdir data && chown node:node data
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]

FROM base AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3001 NEXT_TELEMETRY_DISABLED=1
COPY --from=build-web --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build-web --chown=node:node /app/apps/web/.next/static apps/web/.next/static
COPY --from=build-web --chown=node:node /app/apps/web/public apps/web/public
USER node
EXPOSE 3001
CMD ["node", "apps/web/server.js"]
