FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production FLIGHTBINDER_PORT=8765 FLIGHTBINDER_DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src/cockpit/panels.ts src/cockpit/pictures.ts src/cockpit/regions.ts ./src/cockpit/
COPY src/dcs ./src/dcs
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY --from=build /app/dist ./dist

# /data is deliberately neither created nor declared as a volume. If the mapping
# is missing, FlightBinder reports it instead of saving inside the container.

# Unraid's standard nobody:users identity. Override with: --user <uid>:<gid>
USER 99:100
EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.FLIGHTBINDER_PORT}/api/health`).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/server/main.ts"]
