// OpenChat's events. The bot is sent every message in the public channels and groups it can read,
// and answers replies to its own answers. It drops the rest without reading, logging or keeping them.
import {
    handleNotification,
    type BotChatEvent,
    type BotClient,
} from "@open-ic/openchat-botclient-ts";
import type { Request, Response } from "express";
import { logAnswer, send, textMessage, type Deps } from "./ask";
import { isText, turnsBefore } from "./conversation";
import { MAX_QUESTION_LENGTH, autonomousPermissions } from "./definition";
import { formatAnswer } from "./format";

export async function notify(req: Request, res: Response, deps: Deps): Promise<void> {
    const signature = req.headers["x-oc-signature"];
    if (typeof signature !== "string" || !Buffer.isBuffer(req.body)) {
        res.status(400).send("Missing signature or body");
        return;
    }
    await handleNotification(
        signature,
        req.body,
        deps.factory,
        async (client, event) => {
            // Now, as OpenChat sends an event again if it isn't told soon that this one arrived
            res.status(200).json({});
            if (event.kind === "bot_chat_event") await reply(client, event, deps);
        },
        () => {
            res.status(400).send("Invalid event");
        },
        autonomousPermissions,
    );
}

async function reply(client: BotClient, event: BotChatEvent, deps: Deps): Promise<void> {
    const { event: message, thread, eventIndex } = event;
    const { botId, seen, limiter, answerer, budget } = deps;
    if (botId === undefined || message.kind !== "message" || !isText(message)) return;
    // `senderContext` is only on bots' and webhooks' messages. Two bots could reply to each other
    // for ever.
    if (message.repliesTo === undefined || message.senderContext !== undefined) return;

    const started = Date.now();
    const turns = await turnsBefore(client, botId, message.repliesTo, thread);
    if (turns.length === 0) return;
    if (!seen.add(`message ${message.messageId}`)) return;
    // Silently, as only a command's reply can be shown to one person
    if (!limiter.allow(message.sender)) return;

    const question = message.content.text.trim().slice(0, MAX_QUESTION_LENGTH);
    const found = await answerer.answer(question, turns);
    logAnswer(message.messageId, question, found, Date.now() - started, budget, turns.length);
    // "Thanks", say
    if (found.kind === "none") return;
    const text = formatAnswer(found, client.chatScope);
    await send(client, textMessage(text, true).setThread(thread).setRepliesTo(eventIndex));
}
