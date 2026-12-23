// Events as OpenChat sends them, signed and encoded, to what the bot does. Only the calls out are
// faked: reading and posting messages, and OpenAI's answers.
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import {
    BotClient,
    BotClientFactory,
    GroupChatIdentifier,
    type ChatEventsCriteria,
    type Message,
} from "@open-ic/openchat-botclient-ts";
import { Packr } from "msgpackr";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Answer, Answerer } from "./answer";
import { createApp } from "./app";
import { Budget } from "./budget";
import { DirectChats, type Turn } from "./conversation";
import { RateLimiter, Seen } from "./limits";

const openchatKey = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const botKey = crypto.generateKeyPairSync("ec", { namedCurve: "secp256k1" });

const GROUP = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
const USER = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 2, 1, 1]);
const BOT = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 3, 1, 1]);
const BOT_ID = principalText(BOT);
const USER_ID = principalText(USER);

function principalText(bytes: Uint8Array): string {
    let crc = ~0;
    for (const byte of bytes) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(~crc >>> 0);
    const bits = [...checksum, ...bytes].map((b) => b.toString(2).padStart(8, "0")).join("");
    const letters = bits
        .match(/.{1,5}/g)!
        .map((five) => "abcdefghijklmnopqrstuvwxyz234567"[parseInt(five.padEnd(5, "0"), 2)]);
    return letters.join("").match(/.{1,5}/g)!.join("-");
}

// The chat so far: a question by `/ask`, its answer, and a reply which the bot answered in turn
const said = (sender: string, text: string, more: object = {}) => ({
    kind: "message",
    sender,
    content: { kind: "text_content", text },
    ...more,
});
const replyTo = (eventIndex: number) => ({ repliesTo: { kind: "reply_context", eventIndex } });
const ASKED = { name: "ask", args: [{ kind: "string", name: "question", value: "Roadmap?" }] };
const CHAT: Record<number, object> = {
    10: said(BOT_ID, "Which part?\n\n**Sources**\n- [Home](https://oc.app)", {
        senderContext: { kind: "bot", finalised: true, command: ASKED },
    }),
    11: said(USER_ID, "All of it", replyTo(10)),
    12: said(BOT_ID, "I don't know.", {
        senderContext: { kind: "bot", finalised: true },
        ...replyTo(11),
    }),
    13: said(USER_ID, "Hello all"),
};

const ANSWER: Answer = { kind: "answer", text: "See the FAQ.", citations: [], retrieved: [] };
const ask = vi.fn(async (_question: string, _turns?: Turn[]): Promise<Answer> => ANSWER);
let posted: Message[];
let log: ReturnType<typeof vi.spyOn>;
let base: string;
let close: () => void;

beforeEach(async () => {
    posted = [];
    ask.mockReset().mockResolvedValue(ANSWER);
    vi.spyOn(console, "error").mockImplementation(() => {});
    log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(BotClient.prototype, "sendMessage").mockImplementation(async (message: Message) => {
        posted.push(message);
        return { kind: "success" } as Awaited<ReturnType<BotClient["sendMessage"]>>;
    });
    vi.spyOn(BotClient.prototype, "chatEvents").mockImplementation(async (criteria) => {
        const { eventIndexes } = criteria as ChatEventsCriteria & { eventIndexes: number[] };
        const events = eventIndexes.map((index) => ({ index, event: CHAT[index] }));
        return { kind: "success", events } as unknown as Awaited<
            ReturnType<BotClient["chatEvents"]>
        >;
    });
    const app = createApp({
        factory: new BotClientFactory({
            openchatPublicKey: openchatKey.publicKey
                .export({ type: "spki", format: "pem" })
                .toString(),
            identityPrivateKey: botKey.privateKey
                .export({ type: "sec1", format: "pem" })
                .toString(),
            icHost: "https://icp-api.io",
            openStorageCanisterId: "rturd-qaaaa-aaaaf-aabaq-cai",
        }),
        answerer: { answer: ask } as unknown as Answerer,
        budget: new Budget({ dayUsd: 1, monthUsd: 1 }),
        limiter: new RateLimiter(3, 60_000),
        seen: new Seen(60_000),
        directChats: new DirectChats(60_000),
        botId: BOT_ID,
    });
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => server.close();
});

afterEach(() => {
    close();
    vi.restoreAllMocks();
});

let nextId = 1;
type Sent = { text?: string; repliesTo?: number; thread?: number; sender?: Uint8Array };

function event({ text = "And next year?", repliesTo, thread, sender = USER }: Sent) {
    const id = nextId++;
    return {
        api_gateway: GROUP,
        event: {
            Chat: {
                event: {
                    Message: {
                        message_index: 9,
                        message_id: BigInt(id),
                        sender,
                        content: { Text: { text } },
                        ...(sender === BOT && { sender_context: { Bot: { finalised: true } } }),
                        ...(repliesTo !== undefined && { replies_to: { event_index: repliesTo } }),
                    },
                },
                chat: { Group: GROUP },
                ...(thread !== undefined && { thread }),
                event_index: 20,
                latest_event_index: 20,
            },
        },
        timestamp: BigInt(Date.now()),
        notification_index: BigInt(id),
    };
}

function notify(body: object, key = openchatKey.privateKey): Promise<Response> {
    const bytes = new Packr({ useRecords: false }).pack(body);
    const signature = crypto.sign("sha256", bytes, { key, dsaEncoding: "ieee-p1363" });
    const headers = { "x-oc-signature": signature.toString("base64url") };
    return fetch(`${base}/notify`, { method: "POST", headers, body: new Uint8Array(bytes) });
}

/** An event which is answered, so that those sent before it have been dealt with */
async function answered(sent: Sent = { repliesTo: 10 }): Promise<Message> {
    const before = posted.length;
    expect((await notify(event(sent))).status).toBe(200);
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(before));
    return posted[posted.length - 1];
}

it("answers a reply to its answer, in light of what was said before", async () => {
    const message = await answered({ repliesTo: 12 });
    expect(ask).toHaveBeenCalledWith("And next year?", [
        { question: "Roadmap?", answer: "Which part?" },
        { question: "All of it", answer: "I don't know." },
    ]);
    expect(message.text).toBe("See the FAQ.");
    expect(message.repliesTo).toBe(20);
});

it("answers in the thread it was asked in", async () => {
    const message = await answered({ repliesTo: 10, thread: 4 });
    expect(vi.mocked(BotClient.prototype.chatEvents).mock.calls[0][1]).toBe(4);
    const chatId = new GroupChatIdentifier(principalText(GROUP));
    expect(message.toInputArgs({ kind: "autonomous", chatId }).thread).toBe(4);
});

it("neither answers nor logs messages that aren't replies to it, or are from a bot", async () => {
    await notify(event({ text: "secret one" }));
    await notify(event({ text: "secret two", repliesTo: 13 }));
    await notify(event({ text: "secret three", repliesTo: 10, sender: BOT }));
    await answered();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
});

it("refuses an event that OpenChat didn't sign", async () => {
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    expect((await notify(event({ repliesTo: 10 }), privateKey)).status).toBe(400);
    expect(ask).not.toHaveBeenCalled();
});

it("answers an event once, however often it's sent", async () => {
    const same = event({ repliesTo: 10 });
    await notify(same);
    await notify(same);
    await answered();
    expect(ask).toHaveBeenCalledTimes(2);
});

it("says nothing to a reply that needs no answer", async () => {
    ask.mockResolvedValueOnce({ kind: "none", text: "", citations: [], retrieved: [] });
    await notify(event({ text: "Thanks!", repliesTo: 10 }));
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    await answered();
    expect(posted).toHaveLength(1);
});

it("stops paying for answers to a user who's over the limit", async () => {
    for (let i = 0; i < 3; i++) await answered();
    await notify(event({ repliesTo: 10 }));
    await answered({ repliesTo: 10, sender: GROUP });
    expect(ask).toHaveBeenCalledTimes(4);
});
