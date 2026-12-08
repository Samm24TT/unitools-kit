# Technical debt

Track open product and infrastructure decisions in [Decisions](DECISIONS.md) and planned work in the [roadmap](../ROADMAP.md).

| Item | Impact | Follow-up and target milestone |
| --- | --- | --- |
| Upcoming Next.js security release | The maintainers announced a December 15, 2026 patch on the 16.5.x line. Affected versions and full advisories are pending. The M1-02 registry audit found no known vulnerabilities in the current lockfile. | Review the [Next.js security notice](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026) and the published advisories, then upgrade under the existing pnpm policies before beta deployment. |
| Default-branch workflow activation | The M1-03 pull request introduces the Verify workflow. Push and manual-dispatch verification on the default branch depend on the workflow reaching main. | Confirm the default-branch run after the approved merge. |
