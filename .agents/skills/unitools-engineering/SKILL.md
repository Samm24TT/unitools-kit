---
name: unitools-engineering
description: Plan, implement, or review scoped UniTools Kit feature and maintenance changes across application and server boundaries.
---

# UniTools Kit engineering

Use the [roadmap](../../../ROADMAP.md) and [product requirements](../../../docs/PRODUCT_REQUIREMENTS.md) to establish scope and acceptance criteria. Consult [architecture](../../../docs/ARCHITECTURE.md), [security](../../../docs/SECURITY.md), and [decisions](../../../docs/DECISIONS.md) for the relevant constraints.

- Make the smallest maintainable change that meets the approved milestone. Reuse existing modules and preserve the Next.js App Router modular monolith and strict TypeScript. Consult the bundled Next.js guides before changing App Router conventions or using a framework API.
- Use pnpm exclusively for packages and project scripts. Prefer existing capabilities. Review approved dependency changes for stable releases, provenance, compatibility, transitive dependencies, and the existing release-age and build-script controls. Preserve lockfile and CI supply-chain safeguards.
- Validate untrusted inputs and derive identity and authorization on the server. Enforce record ownership and same-owner references with RLS and database constraints where applicable. Keep privileged credentials server-only.
- Preserve server-side preview isolation. Require the preview flag at the server, use only fictional data in preview routes, and retain the default 404 behavior.
- Use the protected GitHub pull-request workflow and required Verify application check. Obtain explicit authorization before merging, deploying, performing destructive operations, provisioning, or incurring expenses.
