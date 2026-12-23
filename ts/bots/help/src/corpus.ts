import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type Source =
    | "faq"
    | "blog"
    | "guidelines"
    | "terms"
    | "privacy"
    | "help_channel"
    | "manual";
/** One retrievable piece of a page. Its text says what it's about even on its own. */
export type Chunk = { id: string; source: Source; title: string; text: string; url: string };

export function loadChunks(dir: string): Chunk[] {
    const chunks = fs
        .readdirSync(dir)
        .filter((file) => file.endsWith(".jsonl"))
        .sort()
        .flatMap((file) => readJsonLines<Chunk>(path.join(dir, file)));
    if (chunks.length === 0) throw new Error(`There are no chunks in ${dir}`);
    // A citation is an id, so two chunks with one id couldn't be told apart
    const ids = new Set(chunks.map((chunk) => chunk.id));
    if (ids.size !== chunks.length) throw new Error("Two chunks have the same id");
    return chunks;
}

export function readJsonLines<T>(file: string): T[] {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    return lines.filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as T);
}

const textHash = (text: string) =>
    crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

type VectorsHeader = { model: string; dimensions: number; hashes: string[] };

/**
 * Embeddings by the text they're of, made ahead by `npm run embed` and kept in git, so that neither
 * starting the bot nor the retrieval eval calls OpenAI. A `.json` of the texts' hashes, and a `.bin`
 * of their vectors in the same order.
 */
export class Vectors {
    #byHash = new Map<string, Float32Array>();

    constructor(readonly model: string) {}

    static load(file: string): Vectors {
        const header = JSON.parse(fs.readFileSync(`${file}.json`, "utf8")) as VectorsHeader;
        const bytes = fs.readFileSync(`${file}.bin`);
        const { dimensions, hashes } = header;
        if (bytes.length !== hashes.length * dimensions * 4) {
            throw new Error(`${file}.bin doesn't match ${file}.json: run \`npm run embed\``);
        }
        const all = new Float32Array(new Uint8Array(bytes).buffer);
        const vectors = new Vectors(header.model);
        hashes.forEach((hash, i) =>
            vectors.#byHash.set(hash, all.subarray(i * dimensions, (i + 1) * dimensions)),
        );
        return vectors;
    }

    get(text: string): Float32Array | undefined {
        return this.#byHash.get(textHash(text));
    }

    set(text: string, vector: Float32Array): void {
        this.#byHash.set(textHash(text), vector);
    }

    save(file: string): void {
        const all = [...this.#byHash.values()];
        const header: VectorsHeader = {
            model: this.model,
            dimensions: all[0].length,
            hashes: [...this.#byHash.keys()],
        };
        fs.writeFileSync(`${file}.json`, `${JSON.stringify(header, null, 1)}\n`);
        fs.writeFileSync(
            `${file}.bin`,
            Buffer.concat(all.map((v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength))),
        );
    }
}
