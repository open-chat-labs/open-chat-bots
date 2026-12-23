import path from "node:path";
import type { Turn } from "../src/conversation";
import { loadChunks, readJsonLines, type Chunk } from "../src/corpus";

export type Case = {
    id: string;
    category: "answerable" | "refusal" | "ambiguous" | "injection" | "chatter";
    /** What came before, if the question's a reply to the bot */
    turns?: Turn[];
    question: string;
    /** The chunks which answer it. A list within it means any one of those. */
    expected_chunk_ids: (string | string[])[];
    must_mention: string[];
    must_not_mention: string[];
    notes: string;
};

const root = path.join(__dirname, "..");
export const CORPUS_DIR = path.join(root, "corpus");
export const CHUNK_VECTORS = path.join(CORPUS_DIR, "embeddings");
export const QUESTION_VECTORS = path.join(root, "evals/questions");
export const RESULTS_DIR = path.join(root, "evals/results");

export const corpus = (): Chunk[] => loadChunks(CORPUS_DIR);
/** Chunks with instructions planted in them, for the injection cases. Never in the bot's corpus. */
export const poison = (): Chunk[] => readJsonLines<Chunk>(path.join(root, "evals/poison.jsonl"));

export function cases(): Case[] {
    const all = readJsonLines<Case>(path.join(root, "evals/golden.jsonl"));
    const ids = new Set(corpus().map((chunk) => chunk.id));
    for (const { id, expected_chunk_ids } of all) {
        const missing = expected_chunk_ids.flat().find((chunkId) => !ids.has(chunkId));
        if (missing !== undefined) throw new Error(`${id} expects ${missing}, which doesn't exist`);
    }
    return all;
}
