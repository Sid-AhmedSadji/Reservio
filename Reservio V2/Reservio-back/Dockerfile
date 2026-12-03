FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
ARG SERVICE=gateway
ENV NODE_ENV=production SERVICE_NAME=${SERVICE} PORT=3000
COPY --chown=node:node shared ./shared
COPY --chown=node:node services/${SERVICE} ./services/${SERVICE}
COPY --chown=node:node start.js ./start.js
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "start.js"]
