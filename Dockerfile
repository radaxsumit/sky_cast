# syntax=docker/dockerfile:1

# ---- Build: install dependencies and create the production bundle in dist/ ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- Run: a tiny Node server that serves dist/ and the /api routes (no node_modules needed) ----
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/api ./api
COPY --from=build /app/src/lib ./src/lib
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
# WEATHER_API_KEY is provided at run time (Dokploy → Environment). It is never baked into the image.
CMD ["node", "server/index.js"]
