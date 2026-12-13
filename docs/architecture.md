# Harness Studio Architecture

Harness Studio uses a dual-mode routing architecture designed around how different tiers of models perform in agentic coding loops. It gives frontier models maximum autonomy while keeping smaller models reliable through strict guardrails.

## Dual-mode routing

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

## Routing modes

### FreeHand Mode — Frontier Models

- Uses a minimal runtime prompt to preserve model autonomy.
- Runs through a single bash-oriented agent loop.
- Lets the model manage its own working context and coding strategy.

### Structured Mode — Mid-sized and Smaller Models

- Uses typed file and edit tools instead of unrestricted operations.
- Enforces each step with schemas and explicit tool contracts.
- Runs automated validation to catch mistakes early and keep execution predictable.

## Escalation Bridge

When Structured Mode becomes stuck or encounters repeated errors, the Escalation Bridge transfers the current task state to a frontier model. The handoff should include the task objective, relevant context, files changed, tool results, validation output, and recent errors so the frontier model can continue without restarting the task.

## Task Router responsibilities

The Task Router selects a mode using the available model capability information and task complexity. Routing should consider the model tier, task scope, tool support, and the reliability requirements of the requested change.

> **Implementation note:** This document describes the intended architecture. Runtime routing, typed tools, validation, and escalation are only operational once they are implemented and wired into the Harness Studio application.
