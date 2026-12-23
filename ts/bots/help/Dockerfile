# Builds HelpBot with the SDK beside it. Build from the `ts` directory:
#   docker build -f bots/help/Dockerfile -t help-bot .
FROM node:22-alpine AS build
WORKDIR /src

# The SDK first, so that its install and build are cached while the bot changes
COPY library/package.json library/package-lock.json library/
RUN cd library && npm ci --no-audit --no-fund --ignore-scripts
COPY library/ library/
RUN cd library && npm run build

# The bot's install runs the SDK's `prepare`, which builds it again, so the SDK keeps its dev
# dependencies until the bot's built, and then both lose theirs
COPY bots/help/package.json bots/help/package-lock.json bots/help/
RUN cd bots/help && npm ci --no-audit --no-fund
COPY bots/help/ bots/help/
RUN cd bots/help && npm run build && npm prune --omit=dev --ignore-scripts \
    && cd ../../library && npm prune --omit=dev --ignore-scripts

FROM node:22-alpine
ENV NODE_ENV=production PORT=3200
WORKDIR /app
# The SDK, which the bot's node_modules link to as ../../library
COPY --from=build /src/library/package.json library/
COPY --from=build /src/library/lib/ library/lib/
COPY --from=build /src/library/node_modules/ library/node_modules/
COPY --from=build /src/bots/help/package.json bots/help/
COPY --from=build /src/bots/help/node_modules/ bots/help/node_modules/
COPY --from=build /src/bots/help/dist/ bots/help/dist/
COPY --from=build /src/bots/help/corpus/ bots/help/corpus/
USER node
EXPOSE 3200
WORKDIR /app/bots/help
CMD ["node", "dist/server.js"]
