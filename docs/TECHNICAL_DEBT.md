# Technical debt

Track open product and infrastructure decisions in [Decisions](DECISIONS.md) and planned work in the [roadmap](../ROADMAP.md).

| Item | Impact | Follow-up and target milestone |
| --- | --- | --- |
| Upcoming Next.js security release | The maintainers announced a December 15, 2026 patch on the 16.5.x line. Affected versions and full advisories are pending. The M1-02 registry audit found no known vulnerabilities in the current lockfile. | Review the [Next.js security notice](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026) and the published advisories, then upgrade under the existing pnpm policies before beta deployment. |
| Manual UI accessibility review | Chromium covers navigation, focus, theme behavior, and responsive widths. | Review with assistive technology, device safe areas, browser zoom, and non-Chromium browsers before beta. |
| Hosted task smoke test | Required CI uses a fictional fixture server. Hosted persistence, lifecycle and two-account isolation for M3-01 still need the owner-assisted [hosted task smoke test](../README.md#hosted-task-smoke-test). | Run before M3-01 merge approval and record results in the pull request. |
| Text-only concurrent task edits | The database advances task revisions only for status, priority, deadline, subject and removal changes. Two concurrent edits that change only the title or description resolve as last write wins. | Review whether text edits should advance the revision before beta. A change requires a reviewed migration. |
| Hosted Auth email verification | The development password smoke test uses an administratively confirmed fictional account. The built-in hosted sender restricts recipients and throughput. | Verify invitation and recovery delivery with approved recipients or an approved sender before beta. |
