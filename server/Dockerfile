FROM node:24.24.0-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
RUN mkdir data && chown node:node data
USER node
ENV NODE_ENV=production DB_PATH=/app/data/last-one.db
EXPOSE 8787
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "src/main.ts"]
