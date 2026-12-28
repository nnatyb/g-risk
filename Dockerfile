# CYPHER-Risk container image. No packages are installed: CYPHER-Risk uses only Node.js built-in modules.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js LICENSE ./
COPY src ./src
COPY public ./public
COPY methodologies ./methodologies
COPY libraries ./libraries
COPY scripts ./scripts
RUN mkdir -p /data /app/certs && chown node:node /data
USER node
ENV CYPHER_RISK_HOST=0.0.0.0 \
    CYPHER_RISK_PORT=4380 \
    CYPHER_RISK_DATA=/data
EXPOSE 4380
VOLUME ["/data"]
# Works over HTTP and HTTPS (the certificate may be self-signed).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "src/server/healthcheck.js"]
CMD ["node", "server.js"]
