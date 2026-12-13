# Harness Studio

Hybrid agentic coding harness and task router written in **TypeScript** (`React + TypeScript + Vite + Express`), free for public use with **Bring-Your-Own-Key (BYOK)** API keys, local `.env` configuration, and locally authenticated CLI subscriptions (**Codex CLI**, **Claude Code CLI**, **Gemini CLI**).

## Architecture

Harness Studio uses a dual-mode routing architecture designed around how different tiers of models perform in agentic coding loops—giving frontier models maximum autonomy while keeping smaller models reliable with strict guardrails.

```text
                        ┌──────────────────────┐
                        │     Task Router      │
                        │ (Model & Complexity) │
                        └──────────┬───────────┘
                                   │
             ┌─────────────────────┴─────────────────────┐
             ▼                                           ▼
┌─────────────────────────┐                 ┌─────────────────────────┐
│     FreeHand Mode       │                 │     Structured Mode     │
│   (Frontier Models)     │                 │   (Mid / Small Models)  │
├─────────────────────────┤                 ├─────────────────────────┤
│ • Minimal runtime prompt│                 │ • Typed file/edit tools │
│ • Single bash loop      │                 │ • Schema-enforced steps │
│ • Self-managed context  │                 │ • Automated validation  │
└────────────┬────────────┘                 └────────────┬────────────┘
             │                                           │
             │              ┌────────────────────────────┘
             │              ▼  (Stuck / Repeated Errors)
             │    ┌───────────────────┐
             └───►│ Escalation Bridge │──► Hands off state to Frontier
                  └───────────────────┘
```

### FreeHand Mode (Frontier Models)
- Minimal runtime prompt and a single bash loop.
- The model manages its own context and coding strategy.

### Structured Mode (Mid / Small Models)
- Typed file/edit tools and schema-enforced steps.
- Automated validation and bounded retries help keep execution reliable.

### Escalation Bridge
- When Structured Mode gets stuck or encounters repeated errors, it packages the current task state and hands it to a frontier model.
- The handoff should preserve the task objective, relevant context, workspace changes, tool results, validation output, and recent errors.

### Task Router
- Selects the execution mode based on model tier and task complexity.
- Routes work to the mode whose autonomy and guardrails best fit the task.

## BYOK & Authentication Setup

Harness Studio has no trial gates, paywalls, or developer-side billing barriers. You bring your own credentials using any of three supported methods:

1. **Browser BYOK Keys (Zero Server Env Required)**: Open **Configure BYOK & Subscriptions** in the top bar and paste your own Gemini, OpenAI-compatible, or Anthropic API key. Keys are stored only in browser `localStorage` (`harness_studio_byok_v1`) and sent strictly per-request via `X-BYOK-*-Key` headers.
2. **Local `.env` / Environment Variables**: Copy `.env.example` to `.env` and set `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `CUSTOM_LLM_API_KEY` (and optional `FRONTIER_*` / `STRUCTURED_*` overrides). Browser-entered keys take precedence when provided; otherwise `.env` keys are used automatically (`STRICT_BYOK="true"` disables server `.env` fallback on shared deployments).
3. **User-Authenticated CLI Subscriptions**: Select `codex-cli` (ChatGPT/Codex login), `claude-cli` (Claude subscription), or `gemini-cli` (Google login) to execute through your own locally signed-in CLI session. Harness Studio scrubs API key env vars from spawned CLI processes (`shell: false`) and never reads, logs, or exports `~/.codex`, `~/.claude`, or `~/.gemini` credentials.
4. **Offline Local Models & Installable PWA**: Run 100% offline with zero internet using **Ollama** (`http://localhost:11434/v1`), **LM Studio** (`http://localhost:1234/v1`), or **llama.cpp** (`http://localhost:8080/v1`), which are enabled automatically in local development. The web workbench is also an installable **PWA** with service worker caching and offline `localStorage` fallback for the router preview, workspace file inspector, and `history.md` editor.

## Execution Modes

### 1. FreeHand Mode (Frontier Models)
- **Lean System Prompt (~185 words)** so frontier models operate without heavy scaffolding.
- **Single `bash` Tool** where the model specifies a per-command `timeout_seconds` (1–120s).
- **Self-Managed Memory (`history.md`)**: Lives in `SANDBOX_DIR`. The model can read, append, and prune `history.md` to manage its own context window across steps.
- **Live Step Telemetry**: Tracks input/output tokens, estimated USD cost, step duration, and cumulative totals per step.

### 2. Structured Mode (Mid & Small Models)
- **Explicit 5-Step Workflow**: Locate -> Plan -> Patch -> Verify -> Report.
- **Typed/Scoped Tools**: `read_file`, `apply_diff`, `grep_search`, `run_tests`, plus a **guarded `bash`** tool.
- **Safety Checks**: Blocks destructive operations (`rm -rf`, `git reset --hard`, `chmod 777`, remote shell pipes, escapes outside `SANDBOX_DIR`).
- **Rolling Context Compaction**: Summarizes earlier turns automatically when message token estimates exceed `COMPACTION_THRESHOLD_TOKENS`.
- **Bounded Retries (`MAX_RETRIES`, default `2`)**: Tracks normalized error signatures across tool/test failures and halts cleanly with a structured handoff package when stuck.

### 3. Router & Automatic Escalation
- **Task Classifier**: Routes multi-file refactors, architectural edits, and open-ended debugging to **FreeHand Mode**, and routes scoped edits, unit tests, and routine fixes to **Structured Mode**.
- **Automatic Escalation**: When Structured Mode hits `MAX_RETRIES` failures on the same normalized error, the router captures the workspace diff, error log, and summary, and hands execution over to **FreeHand Mode** to finish the task.

## Running the App & CLI

```bash
npm install
npm run dev
```

For CLI execution (reads your own local `.env` keys or CLI subscription):

```bash
# Auto-route a task
npm run harness -- "Add unit tests for negative quantities in tests/pricing.test.mjs"

# Force FreeHand or Structured mode
npm run harness -- "Refactor pricing and inventory to share a Currency module" --mode freehand
npm run harness -- "Fix coupon calculation" --mode structured --max-retries 2

# Reset sandbox starter files
npm run harness -- reset-sandbox
```

## Security & Sandbox Isolation Warning

See [`docs/ISOLATION.md`](docs/ISOLATION.md). In-process path confinement and environment scrubbing are **not** a substitute for OS-level isolation (Docker with `--cap-drop=ALL --network=none`, gVisor, or Firecracker microVMs) when running untrusted code.
