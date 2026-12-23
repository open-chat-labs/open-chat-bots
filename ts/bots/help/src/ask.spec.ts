// The command from OpenChat's request to the messages posted, with real tokens and the SDK's own
// checks of them. Only the calls out are faked: posting to OpenChat, and OpenAI's answers.
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { BotClient, BotClientFactory, type Message } from "@open-ic/openchat-botclient-ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Answer, Answerer } from "./answer";
import { createApp } from "./app";
import { Budget } from "./budget";
import { DirectChats, type Turn } from "./conversation";
import type { Chunk } from "./corpus";
import { PLACEHOLDER } from "./definition";
import { UNKNOWN_IN_HELP_CHANNEL } from "./format";
import { RateLimiter, Seen } from "./limits";

const openchatKey = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const botKey = crypto.generateKeyPairSync("ec", { namedCurve: "secp256k1" });
const pem = (key: crypto.KeyObject, type: "spki" | "sec1") =>
    key.export({ type: type as "spki", format: "pem" }).toString();

// Principals' bytes, which is how a token has them
const USER = [0, 0, 0, 0, 0, 0, 0, 1, 1, 1];
const HELP_COMMUNITY = principalBytes("dgegb-daaaa-aaaar-arlhq-cai");

function principalBytes(text: string): number[] {
    const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
    const bits = [...text.replace(/-/g, "")]
        .map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0"))
        .join("");
    const bytes = bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2));
    return bytes.slice(4); // after the checksum
}

let messageId = 1;
type CommandOptions = { question?: string; chat?: unknown; key?: crypto.KeyObject };

function command({ question = "How do I buy CHAT?", chat, key }: CommandOptions = {}): string {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = `${encode({ alg: "ES256" })}.${encode({
        exp: Math.floor(Date.now() / 1000) + 300,
        claim_type: "BotActionByCommand",
        bot: USER,
        bot_api_gateway: "rrkah-fqaaa-aaaaa-aaaaq-cai",
        granted_permissions: { message: 1 },
        scope: { Chat: { chat: chat ?? { Group: USER }, message_id: messageId++ } },
        command: {
            name: "ask",
            args: [{ name: "question", value: { String: question } }],
            initiator: USER,
        },
    })}`;
    const signature = crypto.sign("sha256", Buffer.from(unsigned), {
        key: key ?? openchatKey.privateKey,
        dsaEncoding: "ieee-p1363",
    });
    return `${unsigned}.${signature.toString("base64url")}`;
}

const CHUNK: Chunk = {
    id: "faq:buychat",
    source: "faq",
    title: "How do I buy CHAT tokens?",
    text: "On an exchange.",
    url: "https://oc.app/faq?q=buychat",
};
const ANSWER: Answer = {
    kind: "answer",
    text: "On an exchange.",
    citations: [CHUNK],
    retrieved: [CHUNK],
};

const ask = vi.fn(async (_question: string, _turns?: Turn[]): Promise<Answer> => ANSWER);
let posted: { text?: string; finalised: boolean }[];
let base: string;
let close: () => void;

beforeEach(async () => {
    posted = [];
    ask.mockReset().mockResolvedValue(ANSWER);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(BotClient.prototype, "sendMessage").mockImplementation(async (message: Message) => {
        posted.push({ text: message.text, finalised: message.toResponse().finalised });
        return { kind: "success" } as Awaited<ReturnType<BotClient["sendMessage"]>>;
    });
    const factory = new BotClientFactory({
        openchatPublicKey: pem(openchatKey.publicKey, "spki"),
        identityPrivateKey: pem(botKey.privateKey, "sec1"),
        icHost: "https://icp-api.io",
        openStorageCanisterId: "rturd-qaaaa-aaaaf-aabaq-cai",
    });
    const limiter = new RateLimiter(3, 60_000);
    const answerer = { answer: ask } as unknown as Answerer;
    const budget = new Budget({ dayUsd: 1, monthUsd: 1 });
    const [seen, directChats] = [new Seen(60_000), new DirectChats(60_000)];
    const deps = { factory, answerer, budget, limiter, seen, directChats };
    const server = createApp(deps).listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => server.close();
});

afterEach(() => {
    close();
    vi.restoreAllMocks();
});

const execute = (jwt: string) =>
    fetch(`${base}/execute_command`, { method: "POST", headers: { "x-oc-jwt": jwt } });

const finalMessage = () =>
    vi.waitFor(() => {
        const message = posted.find((m) => m.finalised);
        expect(message).toBeDefined();
        return message!.text;
    });

it("answers with a placeholder, then the answer and its sources", async () => {
    const response = await execute(command());
    expect(response.status).toBe(200);
    const { message } = (await response.json()) as {
        message: { content: { Text: { text: string } }; finalised: boolean };
    };
    expect(message.content.Text.text).toBe(PLACEHOLDER);
    expect(message.finalised).toBe(false);

    expect(await finalMessage()).toBe(
        "On an exchange.\n\n**Sources**\n" +
            "- [How do I buy CHAT tokens?](https://oc.app/faq?q=buychat)",
    );
    expect(posted.map((m) => m.finalised)).toEqual([false, true]);
});

it("refuses a command that OpenChat didn't sign", async () => {
    const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    expect((await execute(command({ key: privateKey }))).status).toBe(400);
    expect(ask).not.toHaveBeenCalled();
});

it("answers a command once, however often it's sent", async () => {
    const jwt = command();
    await execute(jwt);
    expect((await execute(jwt)).status).toBe(200);
    await finalMessage();
    expect(ask).toHaveBeenCalledTimes(1);
});

it("stops paying for answers to a user who's over the limit", async () => {
    for (let i = 0; i < 3; i++) await execute(command());
    const { message } = (await (await execute(command())).json()) as {
        message: { ephemeral: boolean };
    };
    expect(message.ephemeral).toBe(true);
    expect(ask).toHaveBeenCalledTimes(3);
});

it("links to the closest pages when the budget's spent", async () => {
    ask.mockResolvedValue({ kind: "pages", pages: [CHUNK], reason: "month" });
    await execute(command());
    const text = await finalMessage();
    expect(text).toContain("limit for writing answers this month");
    expect(text).toContain(`[${CHUNK.title}](${CHUNK.url})`);
});

it("doesn't send someone in the help channel to the help channel", async () => {
    ask.mockResolvedValue({ kind: "refuse", text: "Ask there", citations: [], retrieved: [] });
    await execute(command({ chat: { Channel: [HELP_COMMUNITY, 3798400021] } }));
    expect(await finalMessage()).toBe(UNKNOWN_IN_HELP_CHANNEL);
});

it("takes a message in a direct chat with the one before it, and one in a group alone", async () => {
    const answered = (times: number) =>
        vi.waitFor(() => expect(posted.filter((m) => m.finalised)).toHaveLength(times));
    await execute(command({ chat: { Direct: USER } }));
    await answered(1);
    await execute(command({ question: "And ICP?", chat: { Direct: USER } }));
    await answered(2);
    const before = [{ question: "How do I buy CHAT?", answer: "On an exchange." }];
    expect(ask).toHaveBeenLastCalledWith("And ICP?", before);

    await execute(command());
    await answered(3);
    expect(ask).toHaveBeenLastCalledWith("How do I buy CHAT?", []);
});

it("can't be made to notify everyone", async () => {
    ask.mockResolvedValue({ kind: "clarify", text: "Hi @everyone", citations: [], retrieved: [] });
    await execute(command());
    expect(await finalMessage()).not.toContain("@everyone");
});
