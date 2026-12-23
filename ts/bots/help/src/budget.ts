// What the bot may spend on OpenAI. Every call takes the most it could cost before it's made, and
// gives back what it didn't use once it's done, so the limits can't be passed: not by a slow call,
// by several at once, or by a restart, as each change is on disk before the call goes out.
import fs from "node:fs";

export type Limits = { dayUsd: number; monthUsd: number };
type Spend = { day: string; dayUsd: number; month: string; monthUsd: number };

export class BudgetSpentError extends Error {
    constructor(readonly period: "day" | "month") {
        super(`The ${period}'s budget is spent`);
    }
}

export class Budget {
    #spend: Spend;

    /** Kept in `file`, or only in memory without one, for the evals and tests */
    constructor(
        private readonly limits: Limits,
        private readonly file?: string,
        private readonly now: () => Date = () => new Date(),
    ) {
        this.#spend = { day: "", dayUsd: 0, month: "", monthUsd: 0 };
        if (file !== undefined && fs.existsSync(file)) {
            // One that can't be read stops the bot starting, as taking it for nothing spent would
            // give out the month's budget again
            const spend = JSON.parse(fs.readFileSync(file, "utf8")) as Spend;
            if (!Number.isFinite(spend.dayUsd) || !Number.isFinite(spend.monthUsd)) {
                throw new Error(`${file} isn't a record of what's been spent`);
            }
            this.#spend = spend;
        }
    }

    /** What's been spent in this day and month, in UTC */
    get spent(): Spend {
        const iso = this.now().toISOString();
        const [day, month] = [iso.slice(0, 10), iso.slice(0, 7)];
        const { dayUsd, monthUsd } = this.#spend;
        return {
            day,
            dayUsd: this.#spend.day === day ? dayUsd : 0,
            month,
            monthUsd: this.#spend.month === month ? monthUsd : 0,
        };
    }

    /** Takes `maxUsd`, and returns what to call with the real cost once it's known */
    take(maxUsd: number): (actualUsd: number) => void {
        const { day, dayUsd, month, monthUsd } = this.spent;
        if (monthUsd + maxUsd > this.limits.monthUsd) throw new BudgetSpentError("month");
        if (dayUsd + maxUsd > this.limits.dayUsd) throw new BudgetSpentError("day");
        this.#save({ day, dayUsd: dayUsd + maxUsd, month, monthUsd: monthUsd + maxUsd });
        return (actualUsd) => {
            const unused = maxUsd - actualUsd;
            const current = this.spent;
            // Only to the day and month it was taken from, if they're not over
            this.#save({
                ...current,
                dayUsd: current.dayUsd - (current.day === day ? unused : 0),
                monthUsd: current.monthUsd - (current.month === month ? unused : 0),
            });
        };
    }

    #save(spend: Spend): void {
        if (this.file !== undefined) {
            fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(spend));
            fs.renameSync(`${this.file}.tmp`, this.file);
        }
        this.#spend = spend;
    }
}
