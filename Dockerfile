FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Run unit tests (all mocked, no DB required) — fails build if any test breaks
RUN node node_modules/.bin/jest
# Compile TypeScript
RUN node node_modules/typescript/bin/tsc -p tsconfig.build.json

FROM node:20-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["node", "dist/main.js"]
