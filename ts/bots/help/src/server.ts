// HelpBot's entry point: reads the config, wires the pieces up and listens
import "dotenv/config";
import { BotClientFactory } from "@open-ic/openchat-botclient-ts";
import { answersClient } from "./answers";
import { createApp } from "./app";
import { configFromEnv } from "./config";
import { RateLimiter, Seen } from "./limits";

const MINUTE = 60_000;

const config = configFromEnv();
const app = createApp({
    factory: new BotClientFactory({
        openchatPublicKey: config.openchatPublicKey,
        icHost: config.icHost,
        identityPrivateKey: config.identityPrivateKey,
        openStorageCanisterId: config.openStorageCanisterId,
        // The sources are links to OpenChat's own pages: a card for each would bury the answer
        autoFetchOgPreviews: false,
    }),
    ask: answersClient(config.answersUrl),
    limiter: new RateLimiter(10, 10 * MINUTE),
    // Longer than a command's token lasts, which is 5 minutes
    seen: new Seen(10 * MINUTE),
});

app.listen(config.port, () => console.log(`HelpBot listening on port ${config.port}`));
