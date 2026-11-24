# Security audit and maintenance, 24 November 2026

Scope: frontend source, dependency tree, public profile rendering, Ring authentication, profile and payment writes, media handling, and static-host configuration. Changes are local and uncommitted. No deployment or authenticated production writes were performed.

## Fixed findings

| Area | Finding | Change |
| --- | --- | --- |
| Dependencies | The original lockfile audit reported five affected packages: four high and one low severity. These were build-tool dependencies, not evidence of an exploited production site. | Updated Vite and its transitive tree. Final npm audit reports zero advisories. |
| Authentication | A canceled approval could finish an in-flight poll and persist a session before the UI checked whether the dialog was current. Concurrent restores and saves could also repopulate old session state. | Check cancellation after polling and before persistence, validate identity and capabilities, deduplicate restoration, and reject stale results and writes after sign-out or account changes. |
| Rendering | Custom backgrounds put HTML-escaped URLs inside CSS strings, where HTML escaping does not protect the CSS context. The unused SVG share-card helper also interpolated a background attribute without XML escaping. | Render backgrounds through an escaped image `src`; validate and escape SVG media attributes. |
| Untrusted input | Malformed profile fields, null links, or non-array tags could throw during rendering. One permissive URL helper mixed link and media schemes. | Normalize profile shapes and enums, cap arrays and text, validate route identifiers, and separate link and media URL policies. |
| Uploads | Type acceptance relied on the picker; size checking happened only in the UI. User filenames supplied storage extensions. | Check allowed MIME types, signatures, nonempty content and the 10 MB limit both on selection and before upload; derive extensions from verified media types. SVG and HTML uploads are rejected. |
| Payments | Address validation checked prefixes only. Cleanup could remove Bitcoin methods belonging to other apps, and synchronization failures were hidden. | Verify Base58Check and Bech32/Bech32m checksums, network, witness version and supported payload lengths. Delete only a previous target recorded by this card whose value is unchanged; surface synchronization failures. |
| Async loading | Old route failures and save completions could overwrite a newer page or clear its loading state. Media blobs were not released. | Track request generations, ignore stale results, and release owned media object URLs. |
| Networking | Nexus reads lacked deadlines and response-size limits; public JSON fallbacks duplicated requests, and one failed post could discard the whole list. | Add abortable HTTP deadlines, bounded JSON/media reads, timeouts around SDK reads, bounded parallel post loading with individual failure handling, and avoid duplicate owner-document reads. |
| Browser and development configuration | No CSP or framing policy; development server listened on all interfaces. | Add a CSP and referrer policy, Apache/Netlify/Cloudflare Pages response-header configuration, and bind development to loopback by default. |

Authentication, URL validation, uploads, Bitcoin validation, and bounded HTTP reads now have separate modules. This keeps security boundaries independently testable without converting the app to a framework.

## Dependency updates

| Package | Previous lockfile | Updated |
| --- | --- | --- |
| `@synonymdev/pubky` | 0.6.0 | 0.18.0 |
| `qr` | 0.5.5 | 0.7.2 |
| `vite` | 7.3.2 | 8.3.8 |

Added `@scure/base` and `@noble/hashes` 2.4.0 for payment-address checksums and Vitest 5.1.1 for regression tests. Direct versions are pinned. Node 24 LTS is recommended; Node 22.12+ is also supported. The lockfile was checked with a clean `npm ci --ignore-scripts` install.

The SDK update retains cookie-based Ring authentication using `startCookieAuthFlow`. Only the SDK's non-secret cookie-session metadata is persisted; this change does not adopt grant authentication or export raw session secrets.

## Pubky App comparison and compatibility

Reviewed [pubky/pubky-app at commit `0f5ca7f`](https://github.com/pubky/pubky-app/tree/0f5ca7f614b5dde07e3e76cf10fc4aadaf21437e), particularly:

- [Authentication cancellation handling](https://github.com/pubky/pubky-app/blob/0f5ca7f614b5dde07e3e76cf10fc4aadaf21437e/src/core/services/homeserver/homeserver.utils.ts): check cancellation again after an SDK poll resolves.
- [Media lifecycle cleanup](https://github.com/pubky/pubky-app/blob/0f5ca7f614b5dde07e3e76cf10fc4aadaf21437e/src/hooks/useProfileForm/useProfileForm.tsx): revoke owned object URLs when replaced or discarded.
- [Attachment variant selection](https://github.com/pubky/pubky-app/blob/0f5ca7f614b5dde07e3e76cf10fc4aadaf21437e/src/libs/file/attachmentPreviewUrl.ts): preserve feed previews for images and main URLs for GIFs. Shared Pubky file references are metadata and use CDN media; custom mypubky uploads remain raw homeserver bytes.
- [SDK 0.18.0 declarations](https://www.npmjs.com/package/@synonymdev/pubky/v/0.18.0): checked cookie-flow, session export/restore, public storage and client-fetch compatibility against the downloaded package.

**Social v1 is intentionally deferred.** Nexus calls remain on `/v0`, shared profile/posts remain under `/pub/pubky.app/`, and payment methods remain under `/pub/paykit/v0/`. No social migrator or new social schema was added.

## Verification

- `npm run check`: 81 regression tests and production build passed, including partial writes, interrupted uploads, payment cleanup retries, early rendering, late content arriving during editing, extracted views, and Escape dismissal.
- `npm audit`: zero reported vulnerabilities across production and development dependencies; `npm outdated` returned no outdated direct packages.
- `git diff --check`: passed.
- Chromium checks: desktop Ring QR generation and cancellation, production mobile Ring button, hostile profile rendering, preserved email links, and no JavaScript or CSP errors in those checks.
- Read-only production Nexus v0/public-profile smoke test: a public profile loaded with three posts, eight tags and a resolved avatar. No account authorization or data writes were used.

## Loading and save reliability follow-up

- Keep the SDK eagerly imported. The production HTML preloads its separate 3.49 MB bundle (1.14 MB gzip); the application bundle is about 135 kB (45 kB gzip). Chromium confirmed the SDK loaded before interaction and that opening sign-in required no new script download. Its content hash remained unchanged across subsequent application-code builds.
- Render the base card without waiting for posts, tags, payment methods or mention details. Load the avatar and background concurrently. Late content updates preserve an open editor and its draft. Disabled optional sections skip their requests; after saving, content refreshes separately without replacing confirmed profile fields or delaying save completion.
- Use lossless WebP for the three built-in backgrounds and homepage demo. Original dimensions and PNG sources are preserved. Background RGBA pixels match exactly. The demo retains all visible colors and alpha values; only RGB values under completely transparent pixels differ. User uploads are unchanged.

| Asset | Dimensions | Original PNG bytes | WebP bytes | Reduction |
| --- | --- | ---: | ---: | ---: |
| Background 1 | 2912 × 1632 | 1,897,348 | 1,420,304 | 25.1% |
| Background 2 | 2912 × 1632 | 2,021,395 | 1,442,214 | 28.7% |
| Background 3 | 2912 × 1632 | 1,883,673 | 1,421,064 | 24.6% |
| Homepage demo | 1600 × 1283 | 1,738,577 | 1,096,936 | 36.9% |

These four assets total 5,380,518 bytes instead of 7,540,993 bytes, a 28.7% reduction. A page only downloads the assets it uses. Default backgrounds now resolve by their stable IDs, so old stored build filenames do not keep pointing to removed PNG assets.

- Wait for both profile-document writes to settle before permitting retries. Keep acknowledged documents and uploaded files in memory for the current draft; changed payloads are written again. Upload paths derive from SHA-256 content hashes, so an acknowledgement failure retries the same destination.
- Keep partial failures visible inside the editor. Preserve original payment targets across retries even when card settings have already been updated; require renewed authorization on forbidden upload or payment writes. A confirmed save uses its local snapshot and never depends on a successful public-profile reread.
- Production Chromium checks passed for desktop QR generation, the mobile Ring button, and zero horizontal overflow throughout the animation at eight widths from 390 to 1920 pixels. No JavaScript or CSP errors were observed in that run.
- A read-only live profile probe delivered base-card data in 1,274 ms and all optional data in 1,679 ms, with three posts, eight tags and a decoded avatar. This is one network sample, not a benchmark or a measured UI-paint guarantee.

## Module, CI and keyboard follow-up

- Extracted explicit-state view functions into `src/ui/`; the controller retains events, state transitions and DOM effects. Split profile serialization, public homeserver reads, Nexus queries, post loading and media ownership into separate library modules. Existing `pubky.js` exports remain compatible. The controller is about 1,257 lines instead of 2,300; profile orchestration is 385 lines instead of 1,228.
- Added `.github/workflows/ci.yml` for pull requests, pushes to `main`, and manual dispatch. It runs locked installation, tests and production builds on Node 22 and 24, plus a dependency audit that blocks high or critical findings. Actions use verified full commit pins, read-only repository permissions and disabled credential persistence. Local checks do not establish that GitHub-hosted CI has run; the workflow becomes available after pushing.
- Verified clean installation with lifecycle scripts disabled. All 81 tests and the build passed locally under Node 22.23.5 and 24.15.0; `npm audit` reported zero vulnerabilities. Workflow YAML parsed successfully, and a static check found no undefined or unused identifiers in application modules.
- Chromium compared 15 rendered states before and after extraction, with identical normalized markup. Production About and Ring dialogs closed with Escape. A local editor fixture verified share, donate, nested link dialogs, editor cancellation, the save-in-progress guard, and restoration of keyboard focus. No JavaScript errors were observed in that run.
- Escape invalidates an in-progress authentication setup as well as canceling an existing approval, so a closed dialog cannot reopen when setup resolves. Editor Escape follows Cancel semantics; it is not an autosave. This change does not implement a full dialog focus trap or claim complete accessibility compliance.

## Remaining checks and limits

- Complete a real Ring approval, refresh an existing session, save a profile, upload an avatar/background, and verify payment synchronization with a test account before deployment. Mocked write tests and QR generation do not prove homeserver/Ring interoperability end to end.
- Confirm response headers on the actual host after deployment. The upstream Cloud Run setup uses `nginx.conf`, which now carries the equivalent headers. `_headers` and `.htaccess` cover other hosts; Vite preview and GitHub Pages do not automatically apply them.
- Cookie sessions still depend on browser cookie policy, including mobile Safari restrictions. Grants are a separate migration and were not introduced here.
- Public HTTPS media and homeservers remain permitted because Pubky users can host data on different origins. Third-party media and Google Fonts still make external requests.
- Signature checks reject obvious mislabeled uploads; they are not a full media decoder or server-enforced validation. SDK APIs without abort support have bounded UI waits, but their underlying request may finish later.
- Saving multiple public files is not atomic. A failure can leave a partial update; retrying a save may be necessary. Recovery checkpoints are in memory for the current draft, not a persistent offline queue. Paykit cleanup checks the previous value but cannot provide a cross-app transaction.
- The build still reports a large SDK chunk, primarily embedded WASM. Separating it improves caching across app updates but does not reduce the first visit's SDK download.
- This was a source/dependency review with targeted runtime checks, not an exhaustive penetration test or a claim that the app is vulnerability-free.

## GitHub preparation and deployment evidence

Synced local `main` to upstream `68f7f2027d546b6024d745b7806c2e9d0eb38338`, preserving the operations Docker, Nginx and Cloud Run workflow. The upstream custom-avatar fix is retained by the refactored direct-media resolver and covered by the existing upload/avatar tests. The repository's canonical location is [pubky/mypubky](https://github.com/pubky/mypubky).

[Deploy run 44545543334](https://github.com/pubky/mypubky/actions/runs/44545543334), triggered by a push on 19 November 2026, completed its image build/push and Cloud Run deployment successfully. A read-only check of `https://mypubky.com/` on 24 November returned HTTP 200 through Google Frontend with a 19 November last-modified timestamp. This establishes an existing auto-deploy path, not deployment of the current uncommitted changes.

The runtime Nginx locations now include the audit's response headers. The Docker dependency stage disables install scripts, and the image build runs the test/build check before publication. No local Docker or Nginx binary was available for container or `nginx -t` validation; the GitHub container build and production response headers remain deployment checks.

Wallet and share now bookend the social icon row, using its existing button styling. Desktop bottom padding is reduced from 64px to 32px; the compact mobile padding is retained. Share and donate panels halve the spacing above their back button (48px to 24px on desktop, 32px to 16px on mobile) and below it (32px to 16px). Desktop/mobile browser checks confirmed the icon order, matching sizes, spacing, panel actions, Escape, and no horizontal overflow.
