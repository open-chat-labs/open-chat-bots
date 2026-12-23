import type { ChatActionScope } from "@open-ic/openchat-botclient-ts";
import { HELP_CHANNEL_URL, type Answer } from "./answer";
import type { Chunk } from "./corpus";

// OpenChat refuses a message over 10,000 characters
const MAX_ANSWER_LENGTH = 8_000;

export const UNKNOWN_IN_HELP_CHANNEL =
    "I don't know the answer to that one, but someone here may be able to help.";

const SOURCES = "\n\n**Sources**\n";

const NO_ANSWER = {
    day: "I've reached my limit for writing answers today.",
    month: "I've reached my limit for writing answers this month.",
    failed: "I can't write an answer right now.",
};

export function inHelpChannel(scope: ChatActionScope | undefined): boolean {
    const chat = scope?.chat;
    return (
        chat !== undefined &&
        chat.isChannel() &&
        HELP_CHANNEL_URL.endsWith(`/community/${chat.communityId}/channel/${chat.channelId}`)
    );
}

export function formatAnswer(answer: Answer, scope: ChatActionScope | undefined): string {
    const here = inHelpChannel(scope);
    if (answer.kind === "pages") {
        const why = NO_ANSWER[answer.reason];
        const ask = here
            ? "Someone here may be able to help too."
            : `You can also ask in the [help channel](${HELP_CHANNEL_URL}).`;
        if (answer.pages.length === 0) return `${why} ${ask}`;
        return `${why} These pages look closest to your question:\n\n${links(answer.pages)}\n\n${ask}`;
    }
    // The model's own words point at the help channel, which is no use to someone in it
    if (answer.kind === "refuse" && here) return UNKNOWN_IN_HELP_CHANNEL;

    // The question can steer the answer's words, so it mustn't be able to notify a whole chat
    let text = answer.text.replace(/@(?=everyone\b)/gi, "@\u200b");
    if (text.length > MAX_ANSWER_LENGTH) text = `${text.slice(0, MAX_ANSWER_LENGTH)} ...`;
    if (answer.citations.length === 0) return text;
    return `${text}${SOURCES}${links(answer.citations)}`;
}

/** An answer as the model wrote it */
export const withoutSources = (text: string) => text.split(SOURCES)[0];

/** A link to each page once: several parts of one can be cited, and a blog post has one link */
function links(chunks: Chunk[]): string {
    const titles = new Map<string, string>();
    for (const { url, title } of chunks) {
        if (!titles.has(url)) titles.set(url, title);
    }
    return [...titles]
        .map(([url, title]) => `- [${title.replace(/[[\]]/g, "")}](${url})`)
        .join("\n");
}
