FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production
ENV PORT=4000
ENV DB_PATH=/app/storage/auction.sqlite
RUN mkdir -p /app/storage
EXPOSE 4000
CMD ["node", "server/index.js"]
