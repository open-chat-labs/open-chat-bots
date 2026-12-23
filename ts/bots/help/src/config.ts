export type Config = {
    port: number;
    openchatPublicKey: string;
    icHost: string;
    identityPrivateKey: string;
    openStorageCanisterId: string;
    /** The answering service, which only the bot can reach */
    answersUrl: string;
};

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): Config {
    const required = (name: string): string => {
        const value = env[name];
        if (value === undefined || value === "") {
            throw new Error(`${name} must be set`);
        }
        return value;
    };
    return {
        port: Number(env.PORT || 3200),
        openchatPublicKey: required("OC_PUBLIC"),
        icHost: required("IC_HOST"),
        identityPrivateKey: required("IDENTITY_PRIVATE"),
        openStorageCanisterId: required("STORAGE_INDEX_CANISTER"),
        answersUrl: required("ANSWERS_URL").replace(/\/$/, ""),
    };
}
