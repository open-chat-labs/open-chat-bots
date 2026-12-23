// `npm run ingest -- [path to the open-chat repo]`: remakes the corpus from OpenChat's own pages,
// which are data in its repo. corpus/help.jsonl isn't remade: a person picked its answers from the
// help channel. Afterwards, look over the diff, then `npm run embed`, `npm test` and `npm run eval`.
//
// The whitepaper and the roadmap are left out on purpose: they describe communities and the native
// apps as still to come.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Chunk, Source } from "../src/corpus";
import { CORPUS_DIR } from "../evals/cases";
import { absoluteLinks, legalChunks, type LegalDoc } from "./legal";
import { postChunks, type Post } from "./posts";

const LEARN = "frontend/app/src/web/features/marketing/learn";

async function main(): Promise<void> {
    const repo = path.resolve(process.argv[2] ?? "../../../../open-chat");
    const load = async <T>(file: string, name: string): Promise<T> => {
        const module = await import(pathToFileURL(path.join(repo, file)).href);
        const value = (module[name] ?? module.default?.[name]) as T | undefined;
        if (value === undefined) throw new Error(`${file} doesn't export ${name}`);
        return value;
    };
    const legal = (name: string) => load<LegalDoc>(`${LEARN}/legal/${name}.ts`, name);

    write("faq", faqChunks(repo, await load("frontend/openchat-shared/src/domain/faq.ts", "allQuestions")));
    write("blog", (await load<Post[]>(`${LEARN}/posts.ts`, "posts")).flatMap(postChunks));
    write("guidelines", legalChunks("guidelines", await legal("guidelines")));
    write("terms", legalChunks("terms", await legal("terms")));
    write("privacy", legalChunks("privacy", await legal("privacy")));
}

function faqChunks(repo: string, keys: readonly string[]): Chunk[] {
    const file = path.join(repo, "frontend/app/src/i18n/en.json");
    const { faq } = JSON.parse(fs.readFileSync(file, "utf8")) as { faq: Record<string, string> };
    return keys.map((key) => {
        const [question, answer] = [faq[`${key}_q`], faq[`${key}_a`]];
        if (!question || !answer) throw new Error(`The FAQ ${key} has no question or no answer`);
        const title = fromHtml(question);
        return {
            id: `faq:${key}`,
            source: "faq",
            title,
            // The question's in the text as people's questions look more like it than its answer
            text: `${title}\n\n${fromHtml(answer)}`,
            url: `https://oc.app/faq?q=${key}`,
        };
    });
}

/** The FAQs are HTML: links become markdown, table cells and list items are kept apart */
function fromHtml(html: string): string {
    const text = html
        .replace(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gis, "[$2]($1)")
        .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, " | ")
        .replace(/<(br|li|tr|p|ul|ol|table)\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/[ \t]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n");
    return absoluteLinks(text.trim());
}

function write(source: Source, chunks: Chunk[]): void {
    // Fail, rather than have the bot quietly stop knowing a whole page
    if (chunks.length === 0) throw new Error(`Nothing was found for ${source}`);
    const file = path.join(CORPUS_DIR, `${source}.jsonl`);
    fs.writeFileSync(file, chunks.map((chunk) => `${JSON.stringify(chunk)}\n`).join(""));
    console.log(`${source}: ${chunks.length} chunks`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
