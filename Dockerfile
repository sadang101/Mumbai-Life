# Mumbai Life: the whole game (server + built client + map) in one container, one port.
# Build:  docker build -t mumbai-life .
# First time only, set the two passcodes BEFORE the first start (production refuses to start without them;
# they land in /data/config, outside the image), with one-off containers on the same volume:
#         docker run --rm -it -v mumbai-data:/data mumbai-life npm run passcode -- sarang <passcode>
#         docker run --rm -it -v mumbai-data:/data mumbai-life npm run passcode -- anna <passcode>
# Run:    docker run -d --name mumbai-life -p 127.0.0.1:2567:2567 -e TRUST_PROXY=1 -v mumbai-data:/data --restart unless-stopped mumbai-life
#         (127.0.0.1: only Caddy on this machine can reach the game port; the world goes through HTTPS)
# Restore (the server must be stopped, or it saves over the restore):
#         docker stop mumbai-life
#         docker run --rm -v mumbai-data:/data mumbai-life npm run restore -- <snapshot id>
#         docker start mumbai-life
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY --from=build /app /app
ENV NODE_ENV=production \
    PORT=2567 \
    WORLD_ALWAYS_RUNNING=1 \
    STORE=sqlite \
    DATA_DIR=/data \
    CONFIG_DIR=/data/config \
    NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:2567/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
