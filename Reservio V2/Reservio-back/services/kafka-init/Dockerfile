FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node shared ./shared
COPY --chown=node:node services/kafka-init ./services/kafka-init
ENV NODE_ENV=production PORT=3000
USER node
CMD ["node", "services/kafka-init/server.js"]
