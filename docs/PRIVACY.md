# Privacy statement

Zoveli is a local-first assistant. It has no account system, no telemetry, and
no Zoveli-operated cloud. Your memory, vault, audit history, and local tool
output stay on the machine where you run it.

This page is the standalone privacy statement. [Trust & Transparency](TRUST.md)
is the technical companion: it documents the audit chain, network guards, and
update integrity checks behind these statements.

_Last updated: 2026-12-05._

## Summary

- **No telemetry.** The application does not send usage analytics, crash
  reports, advertising identifiers, or background pings.
- **Local by default.** Chat can run against local Ollama or another local
  OpenAI-compatible server with no cloud provider involved.
- **Network access is opt-in and feature-specific.** Cloud models, web
  research, update checks, email login codes, and remote MCP each have their own
  switch. Nothing else leaves your machine.
- **We never receive your data.** Zoveli does not operate a service that
  collects prompts, files, telemetry, or backups.

## Data stored on your machine

| Data | Default location | Notes |
| --- | --- | --- |
| Memory database | `~/.zoveli/memory.db` (`ZOVELI_MEMORY_DB`) | SQLite is authoritative; the Markdown vault is a readable mirror. |
| Knowledge vault | `./knowledge-vault` (`ZOVELI_VAULT_PATH`) | Local notes and files. Never uploaded by Zoveli. |
| Math audit chain | `~/.mathcore/audit.jsonl` (`MATHCORE_AUDIT`) | Hash-chained certificates for verified or withheld math. |
| Sessions | `~/.zoveli/sessions` (`ZOVELI_SESSION_PATH`) | Local CLI/desktop session state. |
| Login codes | `~/.zoveli/auth.json` (`ZOVELI_AUTH_DIR`) | Email addresses and **hashed** one-time codes with expiry and rate-limit timestamps. |
| Session signing secret | `~/.zoveli/.session-secret` | Machine-local secret for signed auth cookies; generated on first use. |
| Backups | `~/.zoveli/backups` | Pre-upgrade backups are kept until you prune them. |
| Evaluation output | `eval/report.json`, `website/trust.html` | Written only when you run `zoveli eval`. |
| Tool-call trace | Path in `ZOVELI_TRACE_LOG` | Off unless you explicitly set the variable. |

Provider API keys are read from environment variables. They are not written
into the vault or copied into memory records.

Deleting local data is immediate: stop Zoveli, then remove the paths above.
`zoveli backups prune --keep N` is the only command that deletes automatic
backups; see [Trust & Transparency](TRUST.md#vault-and-memory-handling) for the
full backup policy.

## When data leaves your machine

These are the only runtime flows that can send data off the device. Each is
opt-in or user-initiated.

| Action | Data sent | Destination |
| --- | --- | --- |
| Chat with a cloud model (opt-in) | The prompt, conversation history, and tool results needed for the turn | The model provider whose key you configured |
| Local model chat (Ollama, llama.cpp, LM Studio, vLLM) | The prompt and conversation history | The endpoint you configured (`ZOVELI_OLLAMA_URL`, loopback by default, or `ZOVELI_LOCAL_URL`, whatever host you set) |
| Web research tool | The requested URL or query and redirect-validated page requests | The target websites; private/reserved destinations are blocked |
| Email login code (opt-in via `ZOVELI_SMTP_URL`) | The recipient email address and the one-time login code | The SMTP server you configured (for example Proton Bridge on `127.0.0.1`); if unset, the code is printed to the local console and no email is sent |
| Update check or install (`zoveli update`) | A request for the latest release; your IP address and standard HTTP headers are visible to GitHub | `api.github.com` and GitHub release hosts over HTTPS; the archive is verified against its published SHA-256 |
| Remote MCP client (opt-in) | Allowlisted math tool names, arguments, and results | The remote MCP server you chose to connect to; the desktop app does not use this server by default |
| Local MCP / stdio bridge | Nothing | Stays in the local process or loopback desktop server |

Cloud providers and SMTP operators apply their own retention and training
policies to what you send them; Zoveli cannot override those policies. If you do
not want a provider to see chat text, use a local model server. If you do not
want email sent, leave `ZOVELI_SMTP_URL` unset.

The memory brief is included in cloud chat only when you set
`ZOVELI_MEMORY_TO_CLOUD=1`. The math audit log, SQLite database, and Markdown
vault are otherwise never sent to a model provider.

### Development and release tooling

Working on the source tree is separate from using the app. Commands such as
`pnpm install`, `pnpm exec playwright install`, and the release scripts contact
package registries and browser-download hosts. CI workflows run on GitHub
Actions. These developer flows send build metadata and download requests, not
your vault, memory, or chat history.

## What Zoveli never does

- It does not run background telemetry or "phone home" for usage statistics.
- It does not train models on your data or sell data.
- It does not upload the vault, memory database, or audit chain unless you
  explicitly connect a feature that does so (for example, pasting content into
  a cloud chat).
- It does not accept bearer tokens in URLs or log secrets in remote MCP mode.

## Retention and deletion

Local data remains until you delete it. Uninstalling keeps backups by design;
see [backups and restore](runbooks/backup-restore.md) before removing anything.
Data held by a cloud model provider, SMTP operator, or remote MCP operator is
governed by that operator's policy and must be deleted through them.

## Changes to this statement

Material changes are recorded in the [changelog](../CHANGELOG.md). The date at
the top of this page tracks the last substantive revision.

## Contact

Security reports: follow [SECURITY.md](../SECURITY.md). General questions and
corrections: open an issue on the
[Zoveli repository](https://github.com/blessandy9104-hue/zoveli-ai/issues).
