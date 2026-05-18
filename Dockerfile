FROM node:24-alpine

WORKDIR /app

COPY package.json ./
COPY server ./server

RUN mkdir -p /data

ENV HOST=0.0.0.0
ENV PORT=3000
ENV CONFIG_PATH=/data/local-config.json

EXPOSE 3000

CMD ["node", "server/app.js"]
