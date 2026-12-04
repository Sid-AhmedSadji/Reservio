FROM node:22-bookworm-slim
WORKDIR /app
# Installer les dependances avant le code pour reutiliser le cache Docker.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
# Compose fournit SERVICE_NAME pour choisir le service a demarrer.
COPY --chown=node:node event ./event
ENV SERVICE_NAME=gateway NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=120s --retries=12 CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "event/start.js"]
