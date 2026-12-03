FROM node:24-slim

# Install DejaVu fonts (includes crisp sans/mono & playing card suit glyphs for Resvg PNG rendering)
RUN apt-get update \
  && apt-get install -y --no-install-recommends fonts-dejavu-core fontconfig \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY assets ./assets
COPY src ./src
RUN npm run build && npm prune --omit=dev

RUN mkdir -p /app/data

ENV NODE_ENV=production
CMD ["node", "dist/index.js"]
