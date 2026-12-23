// The answering service (github.com/julianjelfs/openchat_help_cli), which finds the answers. The
// bot only passes questions on and posts what comes back.
export type Citation = { url: string; title: string };
export type Answer = { answer: string; citations: Citation[]; refused: boolean };
export type AskService = (question: string, requestId: string) => Promise<Answer>;

// The command's token, which the answer is posted with, lasts 5 minutes. An answer usually takes
// about 7 seconds, and the service gives up on its own calls well within this.
const TIMEOUT_MS = 90_000;

export function answersClient(url: string, timeoutMs = TIMEOUT_MS): AskService {
    return async (question, requestId) => {
        const response = await fetch(`${url}/ask`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question, request_id: requestId }),
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
            throw new Error(`The answering service responded ${response.status}`);
        }
        const body = (await response.json()) as Answer;
        if (typeof body.answer !== "string" || !Array.isArray(body.citations)) {
            throw new Error("The answering service's response isn't an answer");
        }
        return body;
    };
}
