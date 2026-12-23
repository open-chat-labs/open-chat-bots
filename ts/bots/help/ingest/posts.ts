// The blog. A post is a list of paragraphs, with its headings those that are all bold.
import type { Chunk } from "../src/corpus";
import { absoluteLinks } from "./legal";
import { split } from "./split";

export type Post = { slug: string; title: string; body: string[] };

const MAX_LENGTH = 1_500;
// A section shorter than this says too little to be found by itself, so it's joined to the next
const MIN_LENGTH = 250;

export function postChunks({ slug, title, body }: Post): Chunk[] {
    const sections: { heading?: string; text: string }[] = [{ text: "" }];
    for (const para of body) {
        if (/^!\[[^\]]*\]\([^)]*\)$/.test(para)) continue; // a picture
        const heading = /^\*\*([^*]+)\*\*$/.exec(para)?.[1];
        const last = sections[sections.length - 1];
        if (heading !== undefined) sections.push({ heading, text: "" });
        else last.text = `${last.text}\n\n${absoluteLinks(para)}`.trim();
    }
    const joined: typeof sections = [];
    for (const section of sections.filter(({ text }) => text !== "")) {
        const last = joined[joined.length - 1];
        if (last !== undefined && last.text.length < MIN_LENGTH) {
            if (last.heading === undefined) last.heading = section.heading;
            else last.text += `\n\n${section.heading}`;
            last.text += `\n\n${section.text}`;
        } else {
            joined.push(section);
        }
    }
    return joined.flatMap(({ heading, text }, i) =>
        split(text, "\n\n", MAX_LENGTH).map((part, j) => {
            const breadcrumb = heading === undefined ? title : `${title} > ${heading}`;
            return {
                id: `blog:${slug}:${i}${j === 0 ? "" : `.${j}`}`,
                source: "blog" as const,
                title: breadcrumb,
                text: `${breadcrumb}\n\n${part}`,
                url: `https://oc.app/blog/${slug}`,
            };
        }),
    );
}
