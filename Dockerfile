FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY src ./src
COPY public ./public
COPY sample_docs ./sample_docs

ENV MODEL_CACHE=/app/.cache/models
ENV AUDIT_LOG=/app/logs/audit.jsonl
ENV PORT=3000

RUN mkdir -p /app/logs /app/.cache/models \
  && node --input-type=module -e "import { embedTexts } from './src/embeddings.js'; await embedTexts(['warmup']);"

EXPOSE 3000

CMD ["node", "src/server.js"]
