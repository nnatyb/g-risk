# G-Risk container image. No packages are installed: G-Risk uses only Node.js built-in modules.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js LICENSE ./
COPY src ./src
COPY public ./public
COPY methodologies ./methodologies
RUN mkdir -p /data && chown node:node /data
USER node
ENV GRISK_HOST=0.0.0.0 \
    GRISK_PORT=4380 \
    GRISK_DATA=/data
EXPOSE 4380
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4380/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
