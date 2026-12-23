// The retrieval eval, run with the tests as it's free: the embeddings it needs are in git. A change
// to the corpus or to retrieval which finds the right chunks less often fails here.
import { expect, it } from "vitest";
import { Vectors } from "../src/corpus";
import { DenseIndex, WordIndex } from "../src/retrieval";
import { CHUNK_VECTORS, QUESTION_VECTORS, cases, corpus } from "./cases";
import { recallAt } from "./retrieval";

it("finds the chunks that answer a question", () => {
    const dense = new DenseIndex(corpus(), Vectors.load(CHUNK_VECTORS));
    const questions = Vectors.load(QUESTION_VECTORS);
    const search = (question: string) => {
        const vector = questions.get(question);
        if (vector === undefined) throw new Error("A new case: run `npm run embed`");
        return dense.search(vector, 10);
    };
    const recall = recallAt(5, cases(), search);
    console.log(`dense recall@5 ${recall.toFixed(3)}`);
    expect(recall).toBeGreaterThanOrEqual(0.95);
});

it("finds most of them by words alone, for when the budget's spent", () => {
    const words = new WordIndex(corpus());
    const recall = recallAt(3, cases(), (question) => words.search(question, 10));
    console.log(`words recall@3 ${recall.toFixed(3)}`);
    expect(recall).toBeGreaterThanOrEqual(0.75);
});
