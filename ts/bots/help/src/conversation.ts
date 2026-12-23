// What was said before a message, so that a reply to an answer can be answered in turn
import {
    ChatActionScope,
    type BotClient,
    type ChatEventsCriteria,
    type MessageEvent,
    type ReplyContext,
    type TextContent,
} from "@open-ic/openchat-botclient-ts";
import { withoutSources } from "./format";

/** A question the bot was asked, and what it said */
export type Turn = { question: string; answer: string };

// Enough to follow what's meant. Each is up to two calls to OpenChat, and more to pay OpenAI for.
const MAX_TURNS = 3;

/**
 * The turns that led to a reply, oldest first, by following each message back to the one it
 * replies to. None if the reply isn't to one of the bot's answers. They're read from OpenChat each
 * time, so the bot keeps no messages.
 */
export async function turnsBefore(
    client: BotClient,
    botId: string,
    reply: ReplyContext | undefined,
    thread: number | undefined,
): Promise<Turn[]> {
    const turns: Turn[] = [];
    while (reply !== undefined && turns.length < MAX_TURNS) {
        const answer = await repliedTo(client, reply, thread);
        if (answer === undefined || answer.sender !== botId) break;
        // `/ask`'s question is with the answer. A reply's is the message that the bot replied to.
        const context = answer.senderContext;
        const command = context?.kind === "bot" ? context.command : undefined;
        const arg = command?.args.find((a) => a.name === "question");
        let question = arg?.kind === "string" ? arg.value : undefined;
        reply = undefined;
        if (question === undefined && answer.repliesTo !== undefined) {
            const asked = await repliedTo(client, answer.repliesTo, thread);
            question = asked?.content.text;
            reply = asked?.repliesTo;
        }
        if (question === undefined) break;
        turns.unshift({ question, answer: withoutSources(answer.content.text) });
    }
    return turns;
}

type TextEvent = MessageEvent<TextContent>;

/** The message replied to, if it's text and in the same chat */
async function repliedTo(
    client: BotClient,
    reply: ReplyContext,
    thread: number | undefined,
): Promise<TextEvent | undefined> {
    // A message can quote one from another chat, which isn't for this chat to see
    if (reply.sourceContext !== undefined) return undefined;
    const criteria: ChatEventsCriteria = {
        kind: "chat_events_by_index",
        eventIndexes: [reply.eventIndex],
    };
    const response = await client.chatEvents(criteria, thread);
    if (response.kind !== "success") throw new Error("Couldn't read the message replied to");
    const event = response.events.find((e) => e.index === reply.eventIndex)?.event;
    return event?.kind === "message" && isText(event) ? event : undefined;
}

export function isText(message: MessageEvent): message is TextEvent {
    return message.content.kind === "text_content";
}

/**
 * The last turn of each direct chat, as every message there is a command, which doesn't say what it
 * replies to. Kept in memory, for `ttlMs`.
 */
export class DirectChats {
    #last = new Map<string, { turn: Turn; expiry: number }>();

    constructor(private readonly ttlMs: number) {}

    before(client: BotClient, now = Date.now()): Turn[] {
        const last = isDirect(client) ? this.#last.get(client.initiator ?? "") : undefined;
        return last !== undefined && last.expiry > now ? [last.turn] : [];
    }

    add(client: BotClient, turn: Turn, now = Date.now()): void {
        for (const [user, { expiry }] of this.#last) if (expiry <= now) this.#last.delete(user);
        if (isDirect(client) && client.initiator !== undefined) {
            this.#last.set(client.initiator, { turn, expiry: now + this.ttlMs });
        }
    }
}

const isDirect = (client: BotClient) =>
    client.scope instanceof ChatActionScope && client.scope.chat.isDirectChat();
