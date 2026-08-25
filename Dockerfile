FROM node:20-bookworm

WORKDIR /app

# Server deps (cached separately so source edits don't invalidate this layer)
COPY server/package*.json server/
RUN npm --prefix server install --omit=dev

# Client deps + production build
COPY client/package*.json client/
RUN npm --prefix client install
COPY client client
RUN npm --prefix client run build

# Server source (added after deps so the install layers stay cached)
COPY server server

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "server/index.js"]
