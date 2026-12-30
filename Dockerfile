# One image for every part of the platform; each component picks its command
# (see .do/app.yaml): web, API, worker, and the migration job.
FROM node:26-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.31.0
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@foroz/api --filter=@foroz/web

FROM node:26-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.31.0
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000 3001
# Default: the web app. Override per component.
CMD ["sh", "-c", "cd apps/web && exec node_modules/.bin/next start --port ${PORT:-3000}"]
