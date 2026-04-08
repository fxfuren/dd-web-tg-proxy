FROM node:24-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app

ENV PORT=8080
ENV STATIC_ROOT=/app/dist
ENV RUNTIME_ROOT=/app/runtime
ENV PROXY_PRIVATE_STORE_PATH=/app/private/proxies.json

COPY --from=build /app/dist ./dist
COPY public/runtime ./runtime
COPY server ./server

EXPOSE 8080

CMD ["node", "server/probe-server.mjs"]
