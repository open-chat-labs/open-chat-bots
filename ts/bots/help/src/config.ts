import type { Limits } from "./budget";

export type Config = {
    port: number;
    openchatPublicKey: string;
    icHost: string;
    identityPrivateKey: string;
    openStorageCanisterId: string;
    openaiKey: string;
    limits: Limits;
    /** Where what's been spent is kept between restarts */
    spendFile: string;
    corpusDir: string;
    /** The bot's user id, which it has once it's registered */
    botId?: string;
};

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): Config {
    const required = (name: string): string => {
        const value = env[name];
        if (value === undefined || value === "") {
            throw new Error(`${name} must be set`);
        }
        return value;
    };
    // Not a default, so that how much can be spent is always someone's decision
    const usd = (name: string): number => {
        const value = Number(required(name));
        if (!(value >= 0)) throw new Error(`${name} must be a number of dollars`);
        return value;
    };
    return {
        port: Number(env.PORT || 3200),
        openchatPublicKey: required("OC_PUBLIC"),
        icHost: required("IC_HOST"),
        identityPrivateKey: required("IDENTITY_PRIVATE"),
        openStorageCanisterId: required("STORAGE_INDEX_CANISTER"),
        openaiKey: required("OPENAI_API_KEY"),
        limits: { dayUsd: usd("BUDGET_DAY_USD"), monthUsd: usd("BUDGET_MONTH_USD") },
        spendFile: required("SPEND_FILE"),
        corpusDir: env.CORPUS_DIR || "./corpus",
        botId: env.BOT_ID || undefined,
    };
}
