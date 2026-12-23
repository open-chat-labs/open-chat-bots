import type { ChatActionScope } from "@open-ic/openchat-botclient-ts";
import type { Answer } from "./answers";

// OpenChat's own help channel, where the service sends people it can't answer
const HELP_COMMUNITY = "dgegb-daaaa-aaaar-arlhq-cai";
const HELP_CHANNEL = 3798400021n;

// OpenChat refuses a message over 10,000 characters
const MAX_ANSWER_LENGTH = 8_000;

export const FAILED = "Sorry, I couldn't look that up just now. Please try again in a minute.";
export const UNKNOWN_IN_HELP_CHANNEL =
    "I don't know the answer to that one, but someone here may be able to help.";

export function inHelpChannel(scope: ChatActionScope | undefined): boolean {
    const chat = scope?.chat;
    return (
        chat !== undefined &&
        chat.isChannel() &&
        chat.communityId === HELP_COMMUNITY &&
        chat.channelId === HELP_CHANNEL
    );
}

export function formatAnswer(answer: Answer, scope: ChatActionScope | undefined): string {
    // The service's own words point at the help channel, which is no use to someone in it
    if (answer.refused && inHelpChannel(scope)) return UNKNOWN_IN_HELP_CHANNEL;

    // The question can steer the answer's words, so it mustn't be able to notify a whole chat
    let text = answer.answer.replace(/@(?=everyone\b)/gi, "@\u200b");
    if (text.length > MAX_ANSWER_LENGTH) text = `${text.slice(0, MAX_ANSWER_LENGTH)} ...`;

    // Several parts of one page can be cited, and blog posts only link to the page
    const titles = new Map<string, string>();
    for (const { url, title } of answer.citations) {
        if (!titles.has(url)) titles.set(url, title);
    }
    if (titles.size === 0) return text;
    const sources = [...titles].map(([url, title]) => `- [${title.replace(/[[\]]/g, "")}](${url})`);
    return `${text}\n\n**Sources**\n${sources.join("\n")}`;
}
