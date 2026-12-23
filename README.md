# Udupi Darshan frontend

Angular 21.2.25 application hosted on Firebase, using the secured Udupi Darshan backend.

## Develop and verify

Use Node.js **24.22.2** from `.nvmrc` (for example, `nvm use`). Then:

```sh
npm ci
npm run verify
```

`verify` runs the CI dependency audit, all Vitest tests and the production build. CI reports and temporarily allows [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) and its dependent findings until the lockfile can use a patched `picomatch` release. Run `npm run audit` for the strict audit. `npm start` serves the development app at `http://localhost:4200`; its backend URL is `http://localhost:8080`. Configure that local backend to allow `http://localhost:4200` in CORS.

Production builds use `https://udupi-darshan-be.onrender.com`. Firebase deploys `dist/udupi-darshan-fe`; the application builder explicitly keeps the browser output at that path. Public pages use clean paths such as `/nature`. Older hash bookmarks are converted before Angular starts.

## Release

Work on `release-v1`, push the complete change set and open a PR to `main`. Require the frontend verification workflow to pass. Merging into `main` triggers Firebase deployment using the existing service-account secret. After deployment, verify public pages, destination/story links, search and CORS on the hosted site.

See [VERIFICATION.md](VERIFICATION.md) for current results and release boundaries, and [AUTH_SETUP.md](AUTH_SETUP.md) for authentication behavior. Administrators can publish from the dashboard. The public Write to us form opens an email draft; the visitor sends it from their mail app.

### Browser verification

Run `npm run build`, `npx playwright install chromium`, and `npm run test:e2e`.
The tests serve the production build locally and intercept backend API traffic
with fixtures, including sign-in and admin-role responses. No production account
or email is used. Both PR and Firebase deploy workflows run the Chromium suite
and the PR workflow retains its reports under `test-results/`.

The admin sign-in, dashboard, and new-entry routes load on demand. The initial
production bundle dropped from about 1.00 MB to 958 kB; the build now fails
if it exceeds 1 MB.

### Public page performance

Destination lists load on their own pages. Search requests a compact public
index on demand, and full destination details load when opened. During a
staggered rollout, search falls back to the existing lists if the index route
is unavailable. Public section and detail routes load their code on navigation.
Firebase revalidates the HTML shell and caches only fingerprinted JS/CSS for
long-term reuse. Deploy the backend index first to get the smaller search
payload immediately.

## Visitor story submissions

Write to us opens a direct submission form, with a story title, credited name, private contact email, story text (up to 5,000 characters), and up to three optional JPEG/PNG photos (5 MiB each). Selected photos can be previewed and removed. The form retains the draft on failure and reuses a submission key for retries; no email app is opened.

Admins use Dashboard → **Review story submissions** (`/admindashboard/stories`) to view pending, published and rejected stories. The review page shows full content and private photo previews, then lets the admin publish or reject. Only published stories and their photos are visible publicly; contact email remains private. Direct admin story creation remains available separately.

Deploy the companion backend first: it provides the multipart submission API, protected moderation endpoints, and Flyway V4 durable photo storage in PostgreSQL. No Firebase Storage credentials are required. Verification for this change: 80 unit tests, 18 browser tests, dependency audit and production build passed; mobile modal actions remain visible while form fields scroll.

The story form shows field-specific errors after blur or submit, rejects whitespace-only text, validates email format and length limits, and focuses the first invalid field. Photo selection checks actual JPEG/PNG contents, successful image decoding, the 5 MiB file limit and 20-megapixel limit before adding previews. Invalid selections block submission until corrected or explicitly dismissed; existing selected photos and the written draft are preserved.

Admins can add photos to received stories while they are **Awaiting review**. Select images in **Add photos to this story**, preview/remove pending selections, and choose **Save photos** before publishing. Existing visitor photos are kept and the three-photo total still applies. Failed saves retain the selection and reuse the upload key on retry. Deploy the matching backend before exposing this UI.

## Visitor motion

Public pages share a lightweight motion layer: a brief cinematic homepage entrance, a slow image settle, staggered viewport reveals, a pointer-following hero light, responsive card/button feedback, and a thin reading-progress line. No animation library, extra image assets, autoplay carousel, scrolling override, or perpetual animation loop is added.

Motion uses passive, frame-throttled browser events outside Angular change detection. Observers/listeners are removed on navigation. Keyboard focus cancels an in-flight reveal, reduced-motion preference changes immediately cancel animations, and content stays visible when animation/observer APIs are unavailable. The admin workspace and submission workflow keep their existing interaction behaviour.
