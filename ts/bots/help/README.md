# HelpBot

Answers questions about OpenChat. `/ask <question>` posts "Looking that up ...", then replaces it
with an answer and links to the pages it came from. In a direct chat with the bot, any message is a
question. Reply to one of its answers, and it answers that too, without `/ask`.

## How it answers

1. It embeds the question with `text-embedding-3-large`, and finds the 5 nearest of the corpus's 204
   chunks. The corpus's embeddings are in git, so this is a loop over an array, with no database.
2. A small model answers from those 5 alone. It first decides whether to answer, to ask what was
   meant, or to say it doesn't know.
3. The bot drops any citation of a chunk the model wasn't shown, then links to the pages of the rest.

`src/answer.ts` has the model, its effort and the prompt.

### Replies

OpenChat sends the bot, at `/notify`, every message in the groups and public channels where it's allowed
to read messages. It drops all but replies to its own answers, without logging or keeping them. For a
reply, it follows the messages back through OpenChat, for up to 3 questions and answers, and gives those
to the model with the reply. It says nothing to one that needs no answer, such as thanks.

- OpenChat sends bots nothing from a community's private channels, so there it only answers `/ask`.
- In a direct chat every message is a command, which doesn't say what it replies to, so the bot keeps the
  last question and answer in memory for 10 minutes.
- It has to know its own user id, `BOT_ID`, to know its own messages.
- Whoever installed it before this has to allow it to read messages, or install it again.

### The budget

`BUDGET_DAY_USD` and `BUDGET_MONTH_USD` can't be passed. Before each call to OpenAI, the bot takes the
most that call could cost from both, and writes that to disk. It gives back what wasn't used when the
call's done. If the record can't be read or written, no calls are made.

Once either is spent, or when OpenAI fails, the bot doesn't leave people with an error. It finds pages
by the words they share with the question, which costs nothing, says it can't write an answer, and
links to the closest 3.

The costs come from the prices in `src/openai.ts`. If OpenAI raises its prices, change them there.
Set a budget on the OpenAI project as well.

### What else it does

- It checks OpenChat signed the command, with the SDK, and answers each command once.
- It allows each user 10 questions in 10 minutes. Over that, only they see a message saying so, or,
  for a reply, nothing.
- It logs a line of JSON for each question: what was retrieved and cited, how it ended, how long it
  took and what's been spent. It doesn't log who asked.

## The corpus

| File | From |
|---|---|
| `faq`, `blog`, `guidelines`, `terms`, `privacy` | OpenChat's own pages, by `npm run ingest` |
| `help` | 9 answers from the help channel, each picked and approved by a person |
| `manual` | 3 answers written by hand, with `npm run add-answer` |

### Adding an answer

`npm run refused` prints the questions the bot said it didn't know, from its logs of the last 30 days.
To answer one:

```bash
npm run add-answer -- --question "Can I change my username?" \
  --answer "Yes, in your profile settings." --url "https://oc.app/faq"
```

If it belongs in OpenChat's own FAQ, put it there instead, so the website has it too.

### Keeping it up to date

The *Refresh HelpBot's corpus* workflow runs each Monday, or by hand. If OpenChat's pages have
changed, it opens a PR with the new text, and the results of the tests and the answer eval in its
description. Merge it, then run *Deploy HelpBot*. While one of its PRs is open, it doesn't open
another. It needs the repo secret `HELP_BOT_OPENAI_API_KEY`.

It can't tell when a page is itself wrong, and `help` and `manual` come from no page, so read those
through now and then.

To do the same by hand:

```bash
npm run ingest -- ../../../../open-chat   # then look over the diff
npm run embed                             # embeds only what's changed; the lot costs about a cent
npm test                                  # with the retrieval eval
npm run eval                              # the answer eval, about $0.15
```

## The evals

`evals/golden.jsonl` has 97 questions: ones it should answer, refuse or ask about, replies to its
answers, replies that need no answer, and ones that try to talk it out of its rules. Retrieval and answers are measured apart, so a wrong answer can be put down
to one or the other.

- **Retrieval** runs with the tests. They fail if the top 5 chunks have under 95% of those expected,
  or if the search by words alone finds under 75% in its top 3.
- **Answers** are graded by a stronger model on whether they're grounded, correct, cited, and refused
  only when they should be. `npm run eval` exits 1 if any is too low. To try another model, add its
  price to `src/openai.ts`, then `npm run eval -- --model <model> --effort <effort>`. Results are
  written to `evals/results`.

On 23 December 2026, retrieval found 96.8% of the expected chunks in its top 5. The answers, on all 88
questions, with `gpt-6-luna` answering and `gpt-6.1-terra` grading:

| Effort | Runs | Grounded | Correct | Cited | Right to answer, ask or refuse | Per answer | |
|---|---|---|---|---|---|---|---|
| `low` | 3 | 0.95 to 0.98 | 0.95 to 0.98 | 0.98 to 1 | 0.93 to 0.95 | $0.00025, 1.4s | all passed |
| `none` | 2 | 0.94 | 0.94 to 0.95 | 0.98 to 1 | 0.94 to 0.95 | $0.00025, 1.3s | both failed |
| `medium` | 1 | 0.97 | 0.98 | not comparable | 0.91 | $0.00028, 1.7s | failed |

`medium` was run before the grader was told that citations are shown apart from the answer's text, so
its score for them is too low. It fails without that, for refusing and asking too often.

The results are against the first pass marks: 0.95 for grounded, correct and cited, and 0.92 for the
last. `low` met those so narrowly that a run would often fail by chance, as the first on GitHub did, at
0.94 for grounded. So they're now 0.9, but for cited, still 0.95. That catches something breaking, not
a small drop, and `none` and `medium` would pass too. To choose between models or prompts, compare
several runs of each. If a run does fail, see which questions did before blaming a change. The ones that fail nearly every time are g047, g055, g073 and g083.

That was before the outdated help channel answers were rewritten or removed, which left 87 questions.
`low` passed all 3 runs after it too: grounded 0.95, correct 0.95 to 0.97, cited 0.98 to 1, and right
to answer, ask or refuse 0.94 to 0.95.

Then came replies, 9 more questions, and rules against asking back when it has no answer anyway: on its
first day it was asked about the roadmap three ways, and each time asked what was meant. All 4 runs
passed: grounded 0.91 to 0.96, correct 0.91 to 0.99, cited 1, and right to answer, ask or refuse 0.95 to
0.96. Retrieval finds 97.0%. The grader is now told the help channel's address too, which it had been
marking as unsupported.

Then OpenChat's FAQs were brought up to date, and "When is the Android app coming?" got a question back
every time, though the FAQ now says it's out. The prompt now has the model see if it can answer before it
considers asking, and cover each kind of phone rather than ask which. 3 of 4 runs passed: right to answer,
ask or refuse rose to 0.96 to 0.98, with grounded 0.90 to 0.96, correct 0.91 to 0.96 and cited 0.99 to 1.
The other run missed for grounded by a hair, at 0.899.

The *Check HelpBot* workflow runs the tests on each PR, and the answer eval when the prompt, model,
retrieval, corpus or evals change. It needs the repo secret `HELP_BOT_OPENAI_API_KEY`.

This began as a Python project, [openchat_help_cli](https://github.com/julianjelfs/openchat_help_cli),
which has the experiments behind these choices and the results of each.

## Running it locally

With a local OpenChat running, and having built the SDK once with `npm ci` in `ts/library`:

```bash
cp .env.example .env   # then fill it in; `../open-chat/scripts/get-public-key.sh` prints OC_PUBLIC
npm install
npm run dev
```

It prints its principal as it starts. Register it at `http://localhost:3200` with `/register_bot`,
install it in a group, and run `/ask`.

`npm test` runs the command from OpenChat's request to the messages posted, with only the calls to
OpenChat and OpenAI faked. `npm run check` type-checks it.

## Config

| Variable | |
|---|---|
| `PORT` | The port to listen on, 3200 if not set. |
| `OC_PUBLIC` | OpenChat's public key, from the UserIndex's `public_key`. |
| `IC_HOST` | The IC: `http://127.0.0.1:8080` locally, `https://icp-api.io` on mainnet. |
| `IDENTITY_PRIVATE` | The bot's identity, a secp256k1 private key in PEM. |
| `STORAGE_INDEX_CANISTER` | OpenChat's StorageIndex canister. |
| `OPENAI_API_KEY` | |
| `BUDGET_DAY_USD`, `BUDGET_MONTH_USD` | The most to spend on OpenAI in a day and a month, in UTC. |
| `SPEND_FILE` | Where what's been spent is kept. |
| `BOT_ID` | The bot's user id, from when it's registered. Without it, replies aren't answered. |

## Deploying

It runs on the EC2 instance `i-0198f9d466e519454` in us-east-1, beside the bridges, MiniGameBot and
OnicaiBot, on port 8086 behind CloudFront. The *Deploy HelpBot* workflow, run by hand from `main`, pushes its image
and installs its systemd unit and start script from [`aws/`](aws). It logs to `/oc/help-bot`.

### Setting it up

Once, by hand, before the first deploy, with credentials for the OpenChat AWS account:

1. **ECR and logs:**

   ```bash
   export AWS_REGION=us-east-1
   aws ecr create-repository --repository-name oc-help-bot
   aws logs create-log-group --log-group-name /oc/help-bot
   ```

2. **Config.** From the `open-chat` repo, for its public key. Keep `help-bot.pem` out of git, and
   delete it once it's stored:

   ```bash
   openssl ecparam -name secp256k1 -genkey -noout -out help-bot.pem
   aws ssm put-parameter --name /oc-help-bot/IDENTITY_PRIVATE --type SecureString --value file://help-bot.pem
   ./scripts/get-public-key.sh ic > oc-public.pem   # check it's a whole PEM
   aws ssm put-parameter --name /oc-help-bot/OC_PUBLIC --type String --value file://oc-public.pem
   read -rs KEY   # paste the OpenAI key: a key of its own, with a monthly budget set
   aws ssm put-parameter --name /oc-help-bot/OPENAI_API_KEY --type SecureString --value "$KEY"
   aws ssm put-parameter --name /oc-help-bot/BUDGET_DAY_USD --type String --value 0.25
   aws ssm put-parameter --name /oc-help-bot/BUDGET_MONTH_USD --type String --value 2
   ```

3. **The host's role,** `oc-discord-bridge`, from this folder:

   ```bash
   aws iam put-role-policy --role-name oc-discord-bridge --policy-name oc-help-bot \
     --policy-document file://aws/instance-role-policy.json
   ```

4. **The host's port.** Its security group admits only CloudFront, by the rule
   `sgr-00f8bcacba0e7ed49`. Widen that rule to end at 8086, in the console, as a second rule with
   CloudFront's prefix list is over the group's limit.

5. **Public URL.** A CloudFront distribution of its own in front of the host's 8086, copied from
   MiniGameBot's: HTTP to the origin, HTTPS only to viewers, every method, caching disabled, and all
   the viewer's headers but `Host` forwarded. Then:

   ```bash
   aws ssm put-parameter --name /oc-help-bot/PUBLIC_URL --type String --value https://<id>.cloudfront.net
   ```

6. **The deploy role,** `GitHubActions-DeployHelpBot`: a copy of `GitHubActions-DeployMiniGameBot`,
   with the ECR repository `oc-help-bot` and the parameter `/oc-help-bot/PUBLIC_URL` in place of
   MiniGameBot's. Its trust policy is the same.

7. **Deploy.** Run *Deploy HelpBot* from `main`.

8. **Register the bot** with `/register_bot`: its endpoint is the `PUBLIC_URL`, and its principal is
   the one it logs as it starts. Install it in a private group and try it there before the help
   channel. After a deploy that changes the definition, run `/update_bot`. Then store its user id, for
   it to answer replies, and deploy again:

   ```bash
   aws ssm put-parameter --name /oc-help-bot/BOT_ID --type String --value <user id>
   ```

9. **Alarms,** for when it's down, OpenAI's failing or the budget's spent: `./aws/alarms.sh <email>`.
