// `/ask <question>`: posts a placeholder, asks the answering service, then replaces the placeholder
// with the answer
import {
    BadRequestError,
    argumentsInvalid,
    type BotClient,
    type BotClientFactory,
    type Message,
} from "@open-ic/openchat-botclient-ts";
import type { Request, Response } from "express";
import type { AskService } from "./answers";
import { MAX_QUESTION_LENGTH, PLACEHOLDER } from "./definition";
import { FAILED, formatAnswer } from "./format";
import type { RateLimiter, Seen } from "./limits";

export type Deps = {
    factory: BotClientFactory;
    ask: AskService;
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
    let text: string;
    try {
        const found = await deps.ask(question, String(client.messageId ?? ""));
        text = formatAnswer(found, client.chatScope);
    } catch (err) {
        console.error("Couldn't get an answer:", err);
        text = FAILED;
    }
    const message = await textMessage(client, text, true);
    // Or the placeholder could arrive last
    await posted;
    await send(client, message);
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
