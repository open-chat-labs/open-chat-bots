// `npm run add-answer`: adds an answer written by hand to corpus/manual.jsonl, and embeds it. If it
// belongs in OpenChat's own FAQ, put it there instead, and it'll come with the next ingest.
//   npm run add-answer -- --question "Can I change my username?" \
//     --answer "Yes, in your profile settings." --url "https://oc.app/faq"
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Chunk } from "../src/corpus";
import { CORPUS_DIR, corpus } from "../evals/cases";

function main(): void {
    const { values } = parseArgs({
        options: {
            question: { type: "string" },
            answer: { type: "string" },
            url: { type: "string" },
        },
    });
    const chunk = manualChunk(values.question, values.answer, values.url);
    if (corpus().some(({ id }) => id === chunk.id)) {
        throw new Error(`${chunk.id} is already there: edit it in corpus/manual.jsonl`);
    }
    fs.appendFileSync(path.join(CORPUS_DIR, "manual.jsonl"), `${JSON.stringify(chunk)}\n`);
    console.log(`Added ${chunk.id} to corpus/manual.jsonl`);
    try {
        execFileSync("npm", ["run", "-s", "embed"], { stdio: "inherit" });
    } catch {
        throw new Error("It's added, but not embedded. Run `npm run embed` before anything else.");
    }
    console.log(
        `Now give evals/golden.jsonl a question it answers, expecting ${chunk.id}, and see if a ` +
            "`refusal` there is now `answerable`. Then `npm run embed`, `npm test` and `npm run eval`.",
    );
}

function manualChunk(question = "", answer = "", url = ""): Chunk {
    const [title, text] = [question.trim(), answer.trim()];
    // Short, as the model has to copy it to cite it, and miscopies long ones
    const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "")
        .slice(0, 30)
        .replace(/_$/, "");
    if (slug === "" || text === "") throw new Error("It needs a --question and an --answer");
    // It's what's shown as the source of the answer
    if (!url.startsWith("https://")) throw new Error("It needs a --url, starting https://");
    return { id: `manual:${slug}`, source: "manual", title, text: `${title}\n\n${text}`, url };
}

try {
    main();
} catch (err) {
    console.error((err as Error).message);
    process.exit(1);
}
