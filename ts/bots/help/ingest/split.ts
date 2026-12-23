/** Splits text into parts of up to `limit` characters, only ever at `separator` */
export function split(text: string, separator: string, limit: number): string[] {
    const parts: string[] = [];
    for (const piece of text.split(separator)) {
        const last = parts[parts.length - 1];
        if (last !== undefined && last.length + separator.length + piece.length <= limit) {
            parts[parts.length - 1] = last + separator + piece;
        } else {
            parts.push(piece);
        }
    }
    return parts.map((part) => part.trim()).filter((part) => part !== "");
}
