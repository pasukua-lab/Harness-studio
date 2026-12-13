# Harness Studio

Hybrid agentic coding harness and task router written in **TypeScript** (`React + TypeScript + Vite + Express`), free for public use with **Bring-Your-Own-Key (BYOK)** API keys, local `.env` configuration, and locally authenticated CLI subscriptions (**Codex CLI**, **Claude Code CLI**, **Gemini CLI**).

## BYOK, Subscriptions & Local Offline Setup

Harness Studio has no trial gates, paywalls, or developer-side billing barriers. You bring your own credentials or run locally offline using any of these methods:

1. **Browser BYOK Keys & Custom `BASE_URL` (Zero Server Env Required)**: Open **Configure BYOK & Subscriptions** and paste your Gemini, OpenAI-compatible, or Anthropic API key, or supply a custom `BASE_URL` (e.g. `http://localhost:11434/v1` for Ollama or `http://127.0.0.1:8080/v1` for llama.cpp). When a local loopback `BASE_URL` is configured, any placeholder string such as `local` (or blank) is accepted without cloud key format checks. Keys stay strictly in browser `localStorage` (`harness_studio_byok_v1`) and are sent per-request via headers.
2. **Local `.env` / Environment Variables**: Copy `.env.example` to `.env` and set `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `CUSTOM_LLM_API_KEY` (and optional `FRONTIER_*` / `STRUCTURED_*` overrides). Browser-entered keys take precedence when provided; otherwise `.env` keys are used automatically (`STRICT_BYOK="true"` disables server `.env` fallback on shared deployments).
3. **User-Authenticated CLI Subscriptions**: Select `codex-cli` (ChatGPT/Codex login), `claude-cli` (Claude subscription), or `gemini-cli` (Google login) to execute through your own locally signed-in CLI session. Harness Studio scrubs API key env vars from spawned CLI processes (`shell: false`) and never reads, logs, or exports `~/.codex`, `~/.claude`, or `~/.gemini` credentials.
4. **Offline Local Models & Installable PWA**: Run 100% offline using **Ollama** (`http://localhost:11434/v1`), **LM Studio** (`http://localhost:1234/v1`), or **llama.cpp** (`http://localhost:8080/v1`), enabled automatically in local development. The web workbench is also an installable **PWA** with service worker caching and offline `localStorage` fallback for the router preview, workspace file inspector, and `history.md` editor.

## Core Hybrid Modes & Clean-Room Agentic Upgrades

### 1. FreeHand Mode (Frontier Models)
- **Lean System Prompt (~185 words)** so frontier models operate without heavy scaffolding.
- **Single `bash` Tool** where the model specifies a per-command `timeout_seconds` (1–120s).
- **Self-Managed Memory (`history.md`)**: Lives in `SANDBOX_DIR`. The model can read, append, and prune `history.md` to manage its own context window across steps.
- **Live Step Telemetry**: Tracks input/output tokens, estimated USD cost, step duration, and cumulative totals per step.

### 2. Structured Mode (Mid & Small Models)
- **Explicit 5-Step Workflow**: Locate -> Plan -> Patch -> Verify -> Report.
- **Typed/Scoped Tools**: `read_file`, `apply_diff`, `grep_search`, `run_tests`, plus a **guarded `bash`** tool.
- **Bounded Retries (`MAX_RETRIES`, default `2`)**: Tracks normalized error signatures across tool/test failures and halts cleanly with a structured handoff package when stuck.

### 3. Router & Resilient Escalation Bridge
- **Task Classifier**: Routes multi-file refactors, architectural edits, and open-ended debugging to **FreeHand Mode**, and routes scoped edits, unit tests, and routine fixes to **Structured Mode**.
- **Automatic Escalation & Offline Fallback**: When Structured Mode hits `MAX_RETRIES` failures on the same normalized error, the router captures the workspace diff, error log, and summary, and hands execution over to **FreeHand Mode**. If no cloud frontier key or internet connection is available, the bridge automatically falls back to a configured secondary local model (`fallbackLocalModel`) or pauses cleanly with a non-fatal handoff summary and checkpoint reference.

### 4. Repository Context Loader (`HARNESS.md` / `AGENTS.md`)
- Automatically inspects `SANDBOX_DIR` for `HARNESS.md`, `AGENTS.md`, or `.harness/HARNESS.md` (with symlink boundary verification and character budgeting) and injects project-specific build, test, and style instructions into both FreeHand and Structured prompts.

### 5. Three-Tier Permissions & Pre/Post Command Hooks
- **`auto-safe`** *(default)*: Auto-approves read-only inspection and workspace tests (`npm test`, `vitest`, `pytest`), while pausing for confirmation on mutating shell writes or network commands.
- **`ask`**: Prompts for explicit user approval in the UI or CLI before modifying files or running mutating/test commands.
- **`strict`**: Read-only analysis mode that blocks `apply_diff` and mutating/test shell execution.
- **Pre/Post Command Hooks**: Hard pre-command guardrails block dangerous patterns (`rm -rf` outside workspace, `git push --force`, `git reset --hard`, `chmod 777`, remote script pipes) across every mode, and post-command hooks scrub accidental secret patterns from outputs.

### 6. Workspace Checkpoints & Smart Context Compaction
- **Automatic Checkpoints**: Before non-strict runs (or manually via the UI/CLI), Harness Studio saves workspace snapshots in `.harness/checkpoints/` for deterministic one-click rollback.
- **Smart Context Compaction**: Summarizes stale intermediate tool logs when context exceeds `COMPACTION_THRESHOLD_TOKENS` while preserving the original task, `HARNESS.md` / `AGENTS.md` rule digest, active workspace diff, and recent unresolved errors.

*(All agentic modules in `src/harness/` are 100% original, clean-room TypeScript implementations with zero proprietary dependencies.)*

## Running the App & CLI

```bash
npm install
npm run dev
```

For CLI execution (reads your own local `.env` keys, local `BASE_URL`, or CLI subscription):

```bash
# Auto-route a task with default auto-safe permissions
npm run harness -- "Add unit tests for negative quantities in tests/pricing.test.mjs"

# Force mode and permission tier
npm run harness -- "Refactor pricing and inventory to share a Currency module" --mode freehand --permission ask
npm run harness -- "Audit pricing.mjs for edge cases" --permission strict
npm run harness -- "Fix coupon calculation" --mode structured --max-retries 2 --yes

# Manage checkpoints & sandbox
npm run harness -- checkpoints
npm run harness -- rollback <checkpoint-id>
npm run harness -- reset-sandbox
```

## Security & Sandbox Isolation Warning

See [`docs/ISOLATION.md`](docs/ISOLATION.md). In-process path confinement and environment scrubbing are **not** a substitute for OS-level isolation (Docker with `--cap-drop=ALL --network=none`, gVisor, or Firecracker microVMs) when running untrusted code.
