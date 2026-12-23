// The two OpenAI calls the bot makes. Each is paid for from the budget here, so there's no way to
// make one that isn't.
import type { Budget } from "./budget";

export const EMBEDDING_MODEL = "text-embedding-3-large";

// USD per million tokens, from developers.openai.com/api/docs/pricing on 23 December 2026. Input is
// at the rate for writing it to OpenAI's cache, the most it's charged at.
const PRICES: Record<string, { input: number; output: number }> = {
    [EMBEDDING_MODEL]: { input: 0.13, output: 0 },
    "gpt-6-luna": { input: 0.125, output: 0.5 },
    "gpt-6.1-terra": { input: 1.25, output: 5 },
};

export type Effort = "none" | "low" | "medium" | "high";
type Usage = { prompt_tokens: number; completion_tokens?: number };
type Completion = { choices: { message: { content: string | null } }[]; usage: Usage };
type Embeddings = { data: { index: number; embedding: number[] }[]; usage: Usage };

export type CompletionRequest = {
    model: string;
    effort: Effort;
    system: string;
    user: string;
    /** A strict JSON schema, which the reply will be in */
    schema: { name: string; schema: object };
    /** The most to write, thinking included */
    maxTokens: number;
};

export class OpenAI {
    constructor(
        private readonly apiKey: string,
        private readonly budget: Budget,
        private readonly timeoutMs = 30_000,
    ) {}

    async embed(texts: string[]): Promise<Float32Array[]> {
        const { data } = await this.#call<Embeddings>("embeddings", EMBEDDING_MODEL, 0, {
            model: EMBEDDING_MODEL,
            input: texts,
        });
        return data
            .sort((a, b) => a.index - b.index)
            .map(({ embedding }) => Float32Array.from(embedding));
    }

    /** The reply's JSON, unchecked */
    async complete(request: CompletionRequest): Promise<unknown> {
        const { model, effort, system, user, schema, maxTokens } = request;
        const response = await this.#call<Completion>("chat/completions", model, maxTokens, {
            model,
            reasoning_effort: effort,
            max_completion_tokens: maxTokens,
            messages: [
                { role: "system", content: system },
                { role: "user", content: user },
            ],
            response_format: { type: "json_schema", json_schema: { ...schema, strict: true } },
        });
        return JSON.parse(response.choices[0].message.content ?? "null");
    }

    async #call<T extends { usage: Usage }>(
        path: string,
        model: string,
        maxOutput: number,
        body: object,
    ): Promise<T> {
        const price = PRICES[model];
        if (price === undefined) throw new Error(`There's no price for ${model} in openai.ts`);
        const cost = (input: number, output: number) =>
            (input * price.input + output * price.output) / 1_000_000;

        const json = JSON.stringify(body);
        // A token is at least a byte, so this can't be too few
        const settle = this.budget.take(cost(Buffer.byteLength(json), maxOutput));

        // If this throws, eg. on a timeout, OpenAI may have done the work, so it's all kept as spent
        const response = await fetch(`https://api.openai.com/v1/${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
            body: json,
            signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) {
            settle(0);
            const detail = (await response.text()).slice(0, 500);
            throw new Error(`OpenAI responded ${response.status} to ${path}: ${detail}`);
        }
        const result = (await response.json()) as T;
        settle(cost(result.usage.prompt_tokens, result.usage.completion_tokens ?? 0));
        return result;
    }
}
