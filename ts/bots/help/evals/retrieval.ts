import { searchText } from "../src/answer";
import type { Chunk } from "../src/corpus";
import type { Case } from "./cases";

/** Of the chunks that the cases expect, the share in the first `k` found, averaged over the cases */
export function recallAt(k: number, cases: Case[], search: (question: string) => Chunk[]): number {
    const scored = cases.filter((c) => c.expected_chunk_ids.length > 0);
    const recalls = scored.map((c) => {
        const found = new Set(search(searchText(c.question, c.turns)).slice(0, k).map((chunk) => chunk.id));
        const hits = c.expected_chunk_ids.filter((e) => [e].flat().some((id) => found.has(id)));
        return hits.length / c.expected_chunk_ids.length;
    });
    return recalls.reduce((sum, recall) => sum + recall, 0) / recalls.length;
}
