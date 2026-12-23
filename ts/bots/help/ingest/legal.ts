// The guidelines, terms and privacy notice. A legal answer is only worth having if it says which
// clause it's from, so clauses keep their numbers, and are only ever split between.
import type { Chunk } from "../src/corpus";
import { split } from "./split";

type Block =
    | { kind: "para"; text: string }
    | { kind: "bullets"; items: string[] }
    | { kind: "definitions"; items: { term: string; meaning: string }[] }
    | { kind: "clauses"; items: Clause[] };
type Clause = { number: string; title?: string; body: Block[] };
export type LegalDoc = {
    intro?: string[];
    sections: { id: string; title: string; blocks?: Block[] }[];
};

const NAMES = { guidelines: "Guidelines", terms: "Terms of use", privacy: "Privacy notice" };
const MAX_LENGTH = 2_000;

export const absoluteLinks = (text: string): string =>
    text.replace(/\]\((\/[^)\s]*)\)/g, "](https://oc.app$1)");

export function legalChunks(source: keyof typeof NAMES, doc: LegalDoc): Chunk[] {
    const chunks: Chunk[] = [];
    const add = (id: string, section: string, title: string, text: string) =>
        split(text, "\n", MAX_LENGTH).forEach((part, i) =>
            chunks.push({
                id: `${source}:${id}${i === 0 ? "" : `.${i}`}`,
                source,
                title,
                text: `${title}\n\n${part}`,
                url: `https://oc.app/${source}?section=${section}`,
            }),
        );

    if (doc.intro !== undefined) {
        add("0:intro", "0", `${NAMES[source]} > Preamble`, absoluteLinks(doc.intro.join("\n\n")));
    }
    for (const { id, title, blocks = [] } of doc.sections) {
        if (source === "guidelines") {
            add(id, id, `Guidelines > ${id}. ${title}`, blocks.map(render).join("\n\n"));
            continue;
        }
        for (const group of clauseGroups(blocks)) {
            const slug = (group.title ?? "intro")
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "_")
                .replace(/^_|_$/g, "")
                .slice(0, 40);
            const breadcrumb = [NAMES[source], title, group.title].filter(Boolean).join(" > ");
            add(`${id}:${slug}`, id, breadcrumb, group.text);
        }
    }
    return chunks;
}

/** Each titled clause with all that follows it up to the next, after whatever comes before them */
export function clauseGroups(blocks: Block[]): { title?: string; text: string }[] {
    const groups: { title?: string; lines: string[] }[] = [{ lines: [] }];
    const last = () => groups[groups.length - 1];
    const walk = (blocks: Block[]) => {
        for (const block of blocks) {
            if (block.kind !== "clauses") {
                last().lines.push(`${render(block)}\n`);
                continue;
            }
            for (const clause of block.items) {
                if (clause.title === undefined) {
                    last().lines.push(renderClause(clause));
                } else {
                    groups.push({ title: clause.title, lines: [] });
                    walk(clause.body);
                }
            }
        }
    };
    walk(blocks);
    return groups
        .filter(({ lines }) => lines.length > 0)
        .map(({ title, lines }) => ({ title, text: lines.join("\n").trim() }));
}

function render(block: Block): string {
    switch (block.kind) {
        case "para":
            return absoluteLinks(block.text);
        case "bullets":
            return block.items.map((item) => `- ${absoluteLinks(item)}`).join("\n");
        case "definitions":
            return block.items
                .map(({ term, meaning }) => `${term}: ${absoluteLinks(meaning)}`)
                .join("\n\n");
        case "clauses":
            return block.items.map(renderClause).join("\n");
        default:
            // Left out, it'd be legal text that the bot doesn't know is missing
            throw new Error(`Unknown block: ${JSON.stringify(block).slice(0, 100)}`);
    }
}

function renderClause({ number, title, body }: Clause): string {
    return `${number} ${title === undefined ? "" : `${title}\n`}${body.map(render).join("\n")}`;
}
