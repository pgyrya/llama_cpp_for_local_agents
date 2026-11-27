# Small Node image: no browser, no Playwright. Page fetching is plain HTTP +
# Readability; search is delegated to the SearXNG container (see docker-compose.yml).
FROM node:22-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

ENV NODE_ENV=production \
    MCP_HOST=0.0.0.0 \
    MCP_PORT=5005

USER node
EXPOSE 5005
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:5005/health || exit 1
CMD ["node", "src/server.mjs"]
