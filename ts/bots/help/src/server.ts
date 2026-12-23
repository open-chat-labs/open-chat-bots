// HelpBot's entry point: reads the config, wires the pieces up and listens
import "dotenv/config";
import path from "node:path";
import { BotClientFactory } from "@open-ic/openchat-botclient-ts";
import { Answerer } from "./answer";
import { createApp } from "./app";
import { Budget } from "./budget";
import { configFromEnv } from "./config";
import { DirectChats } from "./conversation";
import { Vectors, loadChunks } from "./corpus";
import { RateLimiter, Seen } from "./limits";
import { OpenAI } from "./openai";
import { DenseIndex, WordIndex } from "./retrieval";

const MINUTE = 60_000;

const config = configFromEnv();
const chunks = loadChunks(config.corpusDir);
const vectors = Vectors.load(path.join(config.corpusDir, "embeddings"));
const budget = new Budget(config.limits, config.spendFile);

const app = createApp({
    factory: new BotClientFactory({
        openchatPublicKey: config.openchatPublicKey,
        icHost: config.icHost,
        identityPrivateKey: config.identityPrivateKey,
        openStorageCanisterId: config.openStorageCanisterId,
        // The sources are links to OpenChat's own pages: a card for each would bury the answer
        autoFetchOgPreviews: false,
    }),
    answerer: new Answerer({
        dense: new DenseIndex(chunks, vectors),
        words: new WordIndex(chunks),
        openai: new OpenAI(config.openaiKey, budget),
    }),
    budget,
    limiter: new RateLimiter(10, 10 * MINUTE),
    // Longer than a command's token lasts, which is 5 minutes
    seen: new Seen(10 * MINUTE),
    directChats: new DirectChats(10 * MINUTE),
    botId: config.botId,
});

app.listen(config.port, () => {
    if (config.botId === undefined) console.log("BOT_ID isn't set, so replies won't be answered");
    console.log(`HelpBot listening on port ${config.port}, with ${chunks.length} chunks`);
});

// An alarm goes off when these stop
const heartbeat = () => console.log(JSON.stringify({ event: "heartbeat", ...budget.spent }));
heartbeat();
setInterval(heartbeat, 5 * MINUTE);

// Node as a container's first process ignores these otherwise, so stopping would take the full wait
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
