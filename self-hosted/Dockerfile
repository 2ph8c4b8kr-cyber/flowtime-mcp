FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY self-hosted/source.mjs self-hosted/server.mjs self-hosted/check.mjs ./self-hosted/
USER node
CMD ["node", "self-hosted/server.mjs", "--container"]
