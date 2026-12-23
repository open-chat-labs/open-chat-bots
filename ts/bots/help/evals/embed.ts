// `npm run embed`: embeds what's new in the corpus and the eval's questions, and drops what's gone.
// Run it after changing either. The whole corpus costs about a cent.
import "dotenv/config";
import fs from "node:fs";
import { searchText } from "../src/answer";
import { Budget } from "../src/budget";
import { Vectors } from "../src/corpus";
import { EMBEDDING_MODEL, OpenAI } from "../src/openai";
import { CHUNK_VECTORS, QUESTION_VECTORS, cases, corpus } from "./cases";

const BATCH = 50;
// At a token a byte, the budget's worst case, the corpus would be 5 cents
const budget = new Budget({ dayUsd: 0.25, monthUsd: 0.25 });

async function update(file: string, texts: string[], openai: OpenAI): Promise<void> {
    const old = fs.existsSync(`${file}.json`) ? Vectors.load(file) : undefined;
    const vectors = new Vectors(EMBEDDING_MODEL);
    const missing: string[] = [];
    for (const text of texts) {
        const vector = old?.model === EMBEDDING_MODEL ? old.get(text) : undefined;
        if (vector === undefined) missing.push(text);
        else vectors.set(text, vector);
    }
    for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH);
        (await openai.embed(batch)).forEach((vector, j) => vectors.set(batch[j], vector));
    }
    vectors.save(file);
    console.log(`${file}: ${missing.length} embedded, ${texts.length - missing.length} kept`);
}

async function main(): Promise<void> {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error("OPENAI_API_KEY must be set");
    const openai = new OpenAI(key, budget);
    await update(CHUNK_VECTORS, corpus().map((chunk) => chunk.text), openai);
    await update(QUESTION_VECTORS, cases().map((c) => searchText(c.question, c.turns)), openai);
    console.log(`$${budget.spent.dayUsd.toFixed(4)}`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
