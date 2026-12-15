# UniTools Kit — Claude Code Instructions

@AGENTS.md

## Shared Project Instructions

AGENTS.md is the authoritative source of engineering rules.
Do not duplicate or contradict its instructions.

## Project Skills

Read and follow the relevant skill files before implementation:

- Engineering: `.agents/skills/unitools-engineering/SKILL.md`
- Testing: `.agents/skills/unitools-testing/SKILL.md`
- UI design: `.agents/skills/unitools-ui-design/SKILL.md`

## Project Context

Read README.md, ROADMAP.md, and relevant documentation
under docs/ before starting a milestone.

## Agent Handover

This repository is shared between Codex and Claude Code.

- Inspect Git status and existing changes before working.
- Preserve unfinished work from other agents.
- Continue the approved milestone.
- Do not restart completed implementations.
- Report incomplete work and blockers clearly.

## Engineering Workflow

- Use pnpm exclusively.
- Preserve dependency and supply-chain policies.
- Follow the existing design system.
- Protect credentials and student data.
- Run pnpm verify before requesting engineering review.
- Never bypass branch protection.
- Never merge, deploy, or apply hosted migrations without approval.

## Security

Preserve all documented security gates.
Do not expose credentials or perform unauthorized
infrastructure changes.
