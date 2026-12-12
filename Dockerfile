FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Browser-safe build-time values (Railway passes service variables as build args only when declared).
# Unset values keep the legacy-only build. Never declare server secrets here.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_ONBOARDING
ARG VITE_TELEGRAM_BOT_USERNAME
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 DATA_DIR=/data
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/utils ./src/utils
COPY --from=build /app/src/types ./src/types
COPY --from=build /app/public/assets/fonts ./public/assets/fonts
EXPOSE 3001
CMD ["node", "server/index.mjs"]
