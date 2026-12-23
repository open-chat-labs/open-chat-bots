// Finding the chunks nearest a question. A few hundred chunks need no vector database: comparing a
// question with every one takes under a millisecond or so.
import type { Chunk, Vectors } from "./corpus";

/** By meaning. The better of the two, but the question has to be embedded, which costs money. */
export class DenseIndex {
    #entries: { chunk: Chunk; vector: Float32Array }[];

    constructor(chunks: Chunk[], vectors: Vectors) {
        this.#entries = chunks.map((chunk) => {
            const vector = vectors.get(chunk.text);
            if (vector === undefined) {
                throw new Error(`${chunk.id} has no embedding: run \`npm run embed\``);
            }
            return { chunk, vector: normalised(vector) };
        });
    }

    search(question: Float32Array, k: number): Chunk[] {
        const q = normalised(question);
        return top(
            this.#entries.map(({ chunk, vector }) => ({ chunk, score: dot(q, vector) })),
            k,
        );
    }
}

const K1 = 1.5;
const B = 0.75;
const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** By shared words (Okapi BM25). Needs nothing but the chunks, so it still works with no budget. */
export class WordIndex {
    #docs: { chunk: Chunk; counts: Map<string, number>; length: number }[];
    #averageLength: number;
    #idf = new Map<string, number>();

    constructor(chunks: Chunk[]) {
        const docFrequency = new Map<string, number>();
        this.#docs = chunks.map((chunk) => {
            const counts = new Map<string, number>();
            const all = words(`${chunk.title} ${chunk.text}`);
            for (const word of all) counts.set(word, (counts.get(word) ?? 0) + 1);
            for (const word of counts.keys()) {
                docFrequency.set(word, (docFrequency.get(word) ?? 0) + 1);
            }
            return { chunk, counts, length: all.length };
        });
        this.#averageLength = this.#docs.reduce((sum, d) => sum + d.length, 0) / chunks.length;
        for (const [word, n] of docFrequency) {
            this.#idf.set(word, Math.log(1 + (chunks.length - n + 0.5) / (n + 0.5)));
        }
    }

    search(question: string, k: number): Chunk[] {
        const query = words(question);
        const scored = this.#docs.map(({ chunk, counts, length }) => {
            let score = 0;
            for (const word of query) {
                const count = counts.get(word);
                if (count === undefined) continue;
                const norm = 1 - B + (B * length) / this.#averageLength;
                score += (this.#idf.get(word)! * count * (K1 + 1)) / (count + K1 * norm);
            }
            return { chunk, score };
        });
        return top(
            scored.filter(({ score }) => score > 0),
            k,
        );
    }
}

function top(scored: { chunk: Chunk; score: number }[], k: number): Chunk[] {
    return scored
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map(({ chunk }) => chunk);
}

function dot(a: Float32Array, b: Float32Array): number {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

function normalised(v: Float32Array): Float32Array {
    const length = Math.sqrt(dot(v, v));
    return v.map((x) => x / length);
}
