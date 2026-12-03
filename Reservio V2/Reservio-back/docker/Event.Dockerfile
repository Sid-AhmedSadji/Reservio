FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node event ./event
ARG SERVICE=gateway
ENV SERVICE_NAME=${SERVICE} NODE_ENV=production PORT=3000
USER node
HEALTHCHECK --interval=10s --timeout=5s --start-period=120s --retries=12 CMD node -e "require('./event/shared/tls').tlsFetch('https://'+process.env.SERVICE_NAME+':3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "event/start.js"]
