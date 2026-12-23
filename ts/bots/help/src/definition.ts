// The bot's definition, which OpenChat fetches when the bot is registered, and shows when it's
// installed
import { Permissions, type BotDefinition } from "@open-ic/openchat-botclient-ts";

export const MAX_QUESTION_LENGTH = 500;
export const PLACEHOLDER = "Looking that up ...";

/** What it can do without being asked by a command: read messages for replies to it, and answer */
const AUTONOMOUS = Permissions.encodePermissions({
    community: [],
    chat: ["ReadMessages"],
    message: ["Text"],
});
export const autonomousPermissions = new Permissions(AUTONOMOUS);

export const definition: BotDefinition = {
    description:
        "Answers questions about OpenChat from its FAQs, blog, guidelines, terms, privacy notice " +
        "and past answers in the help channel, with links to where each answer came from. It says " +
        "so when it doesn't know. Reply to an answer to ask more. Questions and replies to it are sent " +
        "to OpenAI to be answered, and kept to improve the answers, so don't include anything " +
        "private. It's sent the chat's other messages too, to find replies, but ignores them.",
    autonomous_config: { permissions: AUTONOMOUS },
    default_subscriptions: { community: [], chat: ["Message"] },
    commands: [
        {
            name: "ask",
            description: "Ask a question about OpenChat",
            placeholder: PLACEHOLDER,
            params: [
                {
                    name: "question",
                    description: "What you'd like to know about OpenChat",
                    placeholder: "How do I buy CHAT?",
                    required: true,
                    param_type: {
                        StringParam: {
                            min_length: 3,
                            max_length: MAX_QUESTION_LENGTH,
                            choices: [],
                            multi_line: false,
                        },
                    },
                },
            ],
            permissions: Permissions.encodePermissions({
                community: [],
                chat: [],
                message: ["Text"],
            }),
            default_role: "Participant",
            // In a direct chat with the bot, a message is a question without typing /ask
            direct_messages: true,
        },
    ],
};
