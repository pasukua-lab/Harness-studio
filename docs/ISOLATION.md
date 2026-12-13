# Sandbox & Container / VM Isolation Architecture

## What Is Enforced In-Process (`SANDBOX_DIR`)

Harness Studio enforces strict workspace-level confinement inside `SANDBOX_DIR` (default `./sandbox`):

1. **Path Confinement & Symlink Protection**: Every file operation (`read_file`, `apply_diff`, `grep_search`) normalizes paths via `path.resolve`, verifies the trailing `path.sep` boundary inside `SANDBOX_DIR`, and resolves `fs.realpathSync` to block symlink escapes.
2. **Environment Scrubbing**: Sensitive server-side API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `CUSTOM_LLM_API_KEY`) are stripped from child `bash` process environments.
3. **Bounded Per-Command Timeouts**: FreeHand Mode requires `timeout_seconds` per `bash` invocation (1–120s), terminating stalled process trees via `SIGTERM` followed by `SIGKILL`.
4. **Structured Mode Safety Guardrails**: Blocks destructive shell commands (`rm -rf`, `git reset --hard`, `chmod 777`, disk formatters, remote shell pipes, and explicit escapes to `/etc`, `/usr`, `/root`).

## Critical Warning: OS-Level Isolation Required for Untrusted Workloads

**In-process directory confinement is NOT a security boundary against arbitrary code execution.**

In FreeHand Mode, a frontier model can run arbitrary `bash` commands (including `node`, `python`, or compiled binaries) inside `SANDBOX_DIR`. A child process running on the host OS without container/VM isolation shares the host kernel, network interfaces, and host filesystem permissions outside Node's path helper.

For multi-tenant, untrusted repositories, or production deployment, always run `SANDBOX_DIR` inside an OS/hypervisor sandbox:

### Recommended Production Isolation Layers

- **Hardened Docker / OCI Container** (baseline):
  ```bash
  docker run --rm -it \
    --cap-drop=ALL \
    --security-opt=no-new-privileges \
    --read-only \
    --tmpfs /tmp:rw,noexec,nosuid,size=256m \
    -v "$(pwd)/sandbox:/workspace:rw" \
    --memory=1g --cpus=1 --pids-limit=64 \
    --network=none \
    node:22-alpine
  ```
- **gVisor (`runsc`)** or **Kata Containers / Firecracker microVM** (recommended for multi-tenant SaaS): intercepts syscalls in user-space or runs a dedicated guest kernel per task so kernel exploits and lateral network movement are prevented.
- **Egress Firewall**: Use `--network=none` or an explicit allowlist proxy inside the sandbox so model-executed scripts cannot exfiltrate workspace code or probe internal metadata endpoints (`169.254.169.254`).
