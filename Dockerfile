FROM node:22-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages/integration-core/package.json packages/integration-core/package.json
COPY packages/odoo-client/package.json packages/odoo-client/package.json
COPY packages/odoo-mcp/package.json packages/odoo-mcp/package.json
RUN pnpm install --frozen-lockfile
COPY packages/integration-core packages/integration-core
COPY packages/odoo-client packages/odoo-client
COPY packages/odoo-mcp packages/odoo-mcp
RUN pnpm --filter @openbeatz/integration-core build \
 && pnpm --filter @openbeatz/odoo-client build \
 && pnpm --filter @openbeatz/odoo-mcp build \
    && pnpm --filter @openbeatz/odoo-mcp deploy --legacy --prod /runtime

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN groupadd --system openbeatz && useradd --system --gid openbeatz --create-home openbeatz
COPY --from=build --chown=openbeatz:openbeatz /runtime ./
USER openbeatz
EXPOSE 3000
CMD ["node", "dist/bridge.js"]
