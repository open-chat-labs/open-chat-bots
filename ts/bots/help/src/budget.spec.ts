import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Answerer } from "./answer";
import { Budget, BudgetSpentError } from "./budget";
import { Vectors, type Chunk } from "./corpus";
import { EMBEDDING_MODEL, OpenAI } from "./openai";
import { DenseIndex, WordIndex } from "./retrieval";

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "help-bot-")), "spend.json");

describe("Budget", () => {
    it("holds the most a call could cost while it's made, so calls at once can't pass it", () => {
        const budget = new Budget({ dayUsd: 1, monthUsd: 10 });
        const settle = budget.take(0.6);
        expect(() => budget.take(0.6)).toThrow(BudgetSpentError);
        settle(0.1);
        budget.take(0.6);
        expect(budget.spent.dayUsd).toBeCloseTo(0.7);
    });

    it("isn't reset by a restart, even in the middle of a call", () => {
        const kept = file();
        new Budget({ dayUsd: 1, monthUsd: 10 }, kept).take(0.9);
        expect(() => new Budget({ dayUsd: 1, monthUsd: 10 }, kept).take(0.2)).toThrow();
    });

    it("won't start on a record it can't read, which would give the month out again", () => {
        const kept = file();
        fs.writeFileSync(kept, "{}");
        expect(() => new Budget({ dayUsd: 1, monthUsd: 1 }, kept)).toThrow();
    });

    it("starts again each day, but not the month's", () => {
        let now = new Date("2026-12-30T23:00:00Z");
        const budget = new Budget({ dayUsd: 1, monthUsd: 1.5 }, undefined, () => now);
        budget.take(1)(1);
        now = new Date("2026-12-31T01:00:00Z");
        budget.take(0.5)(0.5);
        expect(() => budget.take(0.1)).toThrow("month");
        now = new Date("2027-01-01T00:00:00Z");
        budget.take(1);
    });
});

describe("answering", () => {
    const chunk = (id: string, text: string): Chunk => ({
        id,
        source: "faq",
        title: id,
        text,
        url: `https://oc.app/faq?q=${id}`,
    });
    const chunks = [chunk("wallet", "Your wallet holds tokens"), chunk("vote", "Vote on proposals")];
    const vectors = new Vectors(EMBEDDING_MODEL);
    vectors.set(chunks[0].text, Float32Array.of(1, 0));
    vectors.set(chunks[1].text, Float32Array.of(0, 1));

    const answerer = (budget: Budget) =>
        new Answerer({
            dense: new DenseIndex(chunks, vectors),
            words: new WordIndex(chunks),
            openai: new OpenAI("key", budget),
        });

    const openaiReplies = (draft: object) =>
        vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
            Response.json({
                usage: { prompt_tokens: 1000, completion_tokens: 100 },
                ...(String(url).endsWith("embeddings")
                    ? { data: [{ index: 0, embedding: [1, 0.1] }] }
                    : { choices: [{ message: { content: JSON.stringify(draft) } }] }),
            }),
        );

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("cites only what the model was shown, and pays what it cost", async () => {
        openaiReplies({
            response_type: "answer",
            answer: "In your wallet.",
            citations: ["wallet", "made_up"],
        });
        const budget = new Budget({ dayUsd: 1, monthUsd: 1 });
        const answer = await answerer(budget).answer("Where are my tokens?");
        expect(answer).toMatchObject({ kind: "answer", citations: [chunks[0]] });
        // 1,000 tokens embedded, then 1,000 in and 100 out
        expect(budget.spent.dayUsd).toBeCloseTo(0.00013 + 0.000125 + 0.00005, 9);
    });

    it("calls nothing once the budget's spent, and finds pages by their words", async () => {
        const calls = openaiReplies({});
        const answer = await answerer(new Budget({ dayUsd: 0, monthUsd: 1 })).answer("my wallet?");
        expect(answer).toEqual({ kind: "pages", pages: [chunks[0]], reason: "day" });
        expect(calls).not.toHaveBeenCalled();
    });

    it("finds pages by their words when OpenAI fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
        const answer = await answerer(new Budget({ dayUsd: 1, monthUsd: 1 })).answer("my wallet?");
        expect(answer).toEqual({ kind: "pages", pages: [chunks[0]], reason: "failed" });
    });
});
