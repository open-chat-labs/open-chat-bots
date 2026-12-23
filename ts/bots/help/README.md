# HelpBot

Answers questions about OpenChat. `/ask <question>` posts "Looking that up ...", then replaces it
with an answer and links to the pages it came from. In a direct chat with the bot, any message is a
question.

The answers come from a separate Python service,
[openchat_help_cli](https://github.com/julianjelfs/openchat_help_cli), which holds the corpus, the
prompts and the evals. The bot has none of that. It does the parts that belong to OpenChat:

- It checks OpenChat signed the command, with the SDK.
- It answers each command once, however often it's sent.
- It allows each user 10 questions in 10 minutes. Over that, only they see a message saying so.
- When the service fails or takes over 90 seconds, it says it couldn't look the answer up.
- When the answer is "I don't know", the service suggests the help channel. In the help channel
  itself, the bot says someone there may be able to help.
- It passes the command's message id to the service, which logs it with the question and what was
  retrieved, so a bad answer can be traced.

## Running it locally

With a local OpenChat running, start the service from its own repo:

```bash
OPENAI_API_KEY=sk-... uv run serve-ocqa
```

Then the bot, having built the SDK once with `npm ci` in `ts/library`:

```bash
cp .env.example .env   # then fill it in; `../open-chat/scripts/get-public-key.sh` prints OC_PUBLIC
npm install
npm run dev
```

It prints its principal as it starts. Register it at `http://localhost:3200` with `/register_bot`,
install it in a group, and run `/ask`.

`npm test` runs the command from OpenChat's request to the messages posted, with only the calls to
OpenChat and the service faked. `npm run check` type-checks it.

## Config

| Variable | |
|---|---|
| `PORT` | The port to listen on, 3200 if not set. |
| `OC_PUBLIC` | OpenChat's public key, from the UserIndex's `public_key`. |
| `IC_HOST` | The IC: `http://127.0.0.1:8080` locally, `https://icp-api.io` on mainnet. |
| `IDENTITY_PRIVATE` | The bot's identity, a secp256k1 private key in PEM. |
| `STORAGE_INDEX_CANISTER` | OpenChat's StorageIndex canister. |
| `ANSWERS_URL` | The answering service. |

## Deploying

Both run on the EC2 instance `i-0198f9d466e519454` in us-east-1, beside the bridges and MiniGameBot:

| Container | Port | Logs | Deployed by |
|---|---|---|---|
| `oc-help-bot` | 8085, through CloudFront | `/oc/help-bot` | the *Deploy HelpBot* workflow, run by hand from `main` |
| `oc-help-answers` | none on the host, only the docker network `oc-help` | `/oc/help-answers` | `scripts/push-image.sh --restart` in its own repo |

The workflow installs the systemd units and start scripts of both, from [`aws/`](aws).

### Setting it up

Once, by hand, before the first deploy, with credentials for the OpenChat AWS account:

1. **ECR and logs:**

   ```bash
   export AWS_REGION=us-east-1
   aws ecr create-repository --repository-name oc-help-bot
   aws ecr create-repository --repository-name oc-help-answers
   aws logs create-log-group --log-group-name /oc/help-bot
   aws logs create-log-group --log-group-name /oc/help-answers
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
   ```

3. **The host's role,** `oc-discord-bridge`, from this folder:

   ```bash
   aws iam put-role-policy --role-name oc-discord-bridge --policy-name oc-help-bot \
     --policy-document file://aws/instance-role-policy.json
   ```

4. **The host's port.** Its security group admits only CloudFront, by the rule
   `sgr-00f8bcacba0e7ed49`. Widen that rule to end at 8085, in the console, as a second rule with
   CloudFront's prefix list is over the group's limit.

5. **Public URL.** A CloudFront distribution of its own in front of the host's 8085, copied from
   MiniGameBot's: HTTP to the origin, HTTPS only to viewers, every method, caching disabled, and all
   the viewer's headers but `Host` forwarded. Then:

   ```bash
   aws ssm put-parameter --name /oc-help-bot/PUBLIC_URL --type String --value https://<id>.cloudfront.net
   ```

6. **The deploy role,** `GitHubActions-DeployHelpBot`: a copy of `GitHubActions-DeployMiniGameBot`,
   with the ECR repository `oc-help-bot` and the parameter `/oc-help-bot/PUBLIC_URL` in place of
   MiniGameBot's. Its trust policy is the same.

7. **Deploy.** Push the answering service's image first, with `./scripts/push-image.sh` in its repo,
   then run *Deploy HelpBot* from `main`.

8. **Register the bot** with `/register_bot`: its endpoint is the `PUBLIC_URL`, and its principal is
   the one it logs as it starts. Install it in a private group and try it there before the help
   channel. After a deploy that changes the definition, run `/update_bot`.
