// `/ask <question>`: posts a placeholder, finds the answer, then replaces the placeholder with it
import {
    BadRequestError,
    argumentsInvalid,
    type BotClient,
    type BotClientFactory,
    type Message,
} from "@open-ic/openchat-botclient-ts";
import type { Request, Response } from "express";
import type { Answer, Answerer } from "./answer";
import type { Budget } from "./budget";
import type { Chunk } from "./corpus";
import { MAX_QUESTION_LENGTH, PLACEHOLDER } from "./definition";
import { formatAnswer } from "./format";
import type { RateLimiter, Seen } from "./limits";

export type Deps = {
    factory: BotClientFactory;
    answerer: Answerer;
    budget: Budget;
    limiter: RateLimiter;
    seen: Seen;
};

export async function executeCommand(req: Request, res: Response, deps: Deps): Promise<void> {
    // OpenChat sends the command's token in a header; older versions sent it as the body
    const header = req.headers["x-oc-jwt"];
    const jwt = typeof header === "string" ? header : typeof req.body === "string" ? req.body : "";
    let client: BotClient;
    try {
        client = deps.factory.createClientFromCommandJwt(jwt);
    } catch (err) {
        if (!(err instanceof BadRequestError)) throw err;
        res.status(400).send(err.message);
        return;
    }
    if (client.commandName !== "ask") {
        res.status(400).send("CommandNotFound");
        return;
    }
    const question = client.stringArg("question")?.trim();
    const user = client.initiator;
    if (!question || user === undefined) {
        res.status(400).send(argumentsInvalid());
        return;
    }
    if (question.length > MAX_QUESTION_LENGTH) {
        const text = `Please keep your question under ${MAX_QUESTION_LENGTH} characters.`;
        res.json(await ephemeral(client, text));
        return;
    }

    const placeholder = await textMessage(client, PLACEHOLDER, false);
    // The same command sent again: it's being answered, and answering it twice would cost twice.
    // Its claims, not the whole token, as a signature can be rewritten and still be good.
    if (!deps.seen.add(jwt.split(".")[1])) {
        res.json({ message: placeholder.toResponse() });
        return;
    }
    if (!deps.limiter.allow(user)) {
        const text = "You've asked a lot of questions in a short time. Please try again later.";
        res.json(await ephemeral(client, text));
        return;
    }

    // To everyone else in the chat, and to the user, who needn't wait for OpenChat to store it
    const posted = send(client, placeholder);
    res.json({ message: placeholder.toResponse() });
    await answer(client, question, posted, deps);
}

async function answer(client: BotClient, question: string, posted: Promise<void>, deps: Deps) {
    const started = Date.now();
    const found = await deps.answerer.answer(question);
    logAnswer(client, question, found, Date.now() - started, deps.budget);
    const message = await textMessage(client, formatAnswer(found, client.chatScope), true);
    // Or the placeholder could arrive last
    await posted;
    await send(client, message);
}

/**
 * One line of JSON for each question, to trace a bad answer to what was retrieved for it, and to
 * find new questions for the evals. The alarms count its `outcome`s. It doesn't say who asked.
 */
function logAnswer(client: BotClient, question: string, found: Answer, ms: number, budget: Budget) {
    const ids = (chunks: Chunk[]) => chunks.map((chunk) => chunk.id);
    const detail =
        found.kind === "pages"
            ? { outcome: `pages_${found.reason}`, pages: ids(found.pages) }
            : { outcome: found.kind, retrieved: ids(found.retrieved), cited: ids(found.citations) };
    const { dayUsd, monthUsd } = budget.spent;
    const messageId = client.messageId?.toString();
    console.log(JSON.stringify({ event: "question", messageId, question, ...detail, ms, dayUsd, monthUsd }));
}

/** Posts a message, or on failure logs it: by now there's no one to tell */
async function send(client: BotClient, message: Message): Promise<void> {
    try {
        const response = await client.sendMessage(message);
        if (response.kind !== "success") console.error("Couldn't post a message:", response);
    } catch (err) {
        console.error("Couldn't post a message:", err);
    }
}

async function textMessage(client: BotClient, text: string, finalised: boolean): Promise<Message> {
    return (await client.createTextMessage(text))
        .setFinalised<Message>(finalised)
        .setBlockLevelMarkdown(true);
}

/** A message only the command's user sees, which isn't sent to OpenChat */
async function ephemeral(client: BotClient, text: string): Promise<{ message: unknown }> {
    const message = (await client.createTextMessage(text)).makeEphemeral<Message>();
    return { message: message.toResponse() };
}
