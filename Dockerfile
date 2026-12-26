FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production BOARD_MODE=cloud DATA_DIR=/var/lib/goose HOST=0.0.0.0 PORT=3500
RUN mkdir -p /var/lib/goose && chown node:node /var/lib/goose
COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node public ./public
COPY --chown=node:node scripts/restore.mjs ./scripts/
USER node
EXPOSE 3500
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:3500/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server/index.mjs"]
