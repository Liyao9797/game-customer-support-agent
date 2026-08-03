FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && npm ci --omit=dev && apt-get purge -y python3 make g++ && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

COPY --chown=node:node server ./server
COPY --chown=node:node app ./app
COPY --chown=node:node data ./data
COPY --chown=node:node scripts ./scripts

USER node
EXPOSE 3000
CMD ["npm", "start"]
