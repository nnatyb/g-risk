# G-Risk container image. No packages are installed: G-Risk uses only Node.js built-in modules.
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js LICENSE ./
COPY src ./src
COPY public ./public
COPY methodologies ./methodologies
COPY scripts ./scripts
RUN mkdir -p /data /app/certs && chown node:node /data
USER node
ENV GRISK_HOST=0.0.0.0 \
    GRISK_PORT=4380 \
    GRISK_DATA=/data
EXPOSE 4380
VOLUME ["/data"]
# Works over HTTP and HTTPS (the certificate may be self-signed).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "const s=process.env.GRISK_TLS_CERT||process.env.GRISK_TLS_PFX?'https':'http';require(s).get(s+'://127.0.0.1:4380/api/health',{rejectUnauthorized:false},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "server.js"]
