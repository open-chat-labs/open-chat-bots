// `npm run refused`: prints the questions the bot said it didn't know, the most asked first, with
// what it found for each. They're what to write answers for. Reads CloudWatch, with your AWS
// credentials, or a file of the bot's logs.
//   npm run refused -- --days 30
//   npm run refused -- bot.log
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { parseArgs } from "node:util";

type Refused = { question: string; retrieved: string[] };

function main(): void {
    const { values, positionals } = parseArgs({
        options: { days: { type: "string", default: "30" } },
        allowPositionals: true,
    });
    const days = Number(values.days);
    if (!(days > 0)) throw new Error("--days must be a number above 0");
    const lines =
        positionals.length > 0
            ? fs.readFileSync(positionals[0], "utf8").split("\n")
            : fromCloudWatch(days);

    const asked = new Map<string, Refused & { times: number }>();
    for (const { question, retrieved } of lines.flatMap(refused)) {
        const key = question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const times = (asked.get(key)?.times ?? 0) + 1;
        asked.set(key, { question, retrieved, times });
    }
    for (const { question, retrieved, times } of [...asked.values()].sort((a, b) => b.times - a.times)) {
        // As JSON, so that nothing in a question can control the terminal
        console.log(`${times} x ${JSON.stringify(question)}\n    found ${retrieved.join(", ")}`);
    }
    console.log(`${asked.size} different questions refused`);
}

/** A line's question, if it's of one that was refused. The bot logs other things too. */
function refused(line: string): Refused[] {
    try {
        const entry = JSON.parse(line);
        return entry?.event === "question" && entry.outcome === "refuse" ? [entry] : [];
    } catch {
        return [];
    }
}

function fromCloudWatch(days: number): string[] {
    const args = [
        ...["logs", "filter-log-events", "--region", "us-east-1"],
        ...["--log-group-name", "/oc/help-bot", "--filter-pattern", '{ $.outcome = "refuse" }'],
        ...["--start-time", String(Date.now() - days * 86_400_000)],
        ...["--query", "events[].message", "--output", "json"],
    ];
    const json = execFileSync("aws", args, { encoding: "utf8", maxBuffer: 100 * 1024 * 1024 });
    return JSON.parse(json) ?? [];
}

try {
    main();
} catch (err) {
    console.error((err as Error).message);
    process.exit(1);
}
