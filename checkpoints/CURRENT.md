# Checkpoint — beta-sync (upstream Silo sync)

Branch: `beta-sync`, cut from `Beta` and merged with `upstream/main` (`76be4b251`, 1300
commits since the 2026-11-12 merge base). Every custom commit is kept; the merge is a
`git merge`, never a rebase.

## What was merged

- All 86 conflicts resolved; `git diff --diff-filter=U` is empty.
- **Generated artifacts** taken from upstream and regenerated with the repo's own tools:
  `contracts/api/v2/openapi.json` (`make apiv2-openapi`), `route-inventory.json`
  (`make route-inventory`), the v2 fixtures, `internal/api/testdata/media_routes.txt`,
  `web/src/api/v2/{schema,operations}.ts`, `internal/settingskeys/keys.go`,
  `web/src/lib/settingsContract.ts`, `web/src/lib/settingsConformance.json`.
- **Settings contract**: upstream’s manifest/conformance kept, the fork’s two settings
  re-added. Final revision **34**, 80 definitions (`hero.trailers_enabled`, `admin_lock`
  on the two episode-spoiler settings, `admin_default` on `nav.primary_menu`).
- **Feature merges** (upstream structure + fork layer): HeroBanner (upstream’s
  holds/choice/advancing machine, plus the trailer/clip layer and the anticipated
  “Coming Soon” slide), SectionRow, SectionItemCard, MediaCarousel, AppSidebar, Layout,
  ActionBar, uiCustomization, userSettingsNav.
- **Copy**: upstream’s `t(...)` keys restored on the files the merge touched; the fork’s
  brand-in-the-component substitutions were reverted where they broke tests.

## Resolutions worth remembering

- Upstream added `Availability` (an object) on the handler section item and the v2
  `CatalogItem`, colliding with the fork’s anticipated-availability **string**. The fork’s
  field is now `AnticipatedAvailability` / `anticipated_availability` (Go and web).
- `available` (upstream) stays the series/season `{have,total}` object.
- Carousel width lookup falls back to the standard table for an unknown poster size.
- The WeFlix theme gained `--destructive-base` and upstream’s `--input-base` value so the
  high-contrast check measures it like the built-in theme.

## Verification

- `go build ./...`, `go vet` on the touched packages: pass (Linux, cgo, libvips).
- `go test` on the touched packages: pass, including the regenerated apiv2 artifact tests.
- Web `tsc`: pass. Web `vitest`: the merge-introduced failures are fixed; the two
  remaining failures (`bookContentSecurity`, `rangeReader`) also fail on plain upstream.
- Real migration runner on a throwaway `pgvector:pg18`: Beta’s schema (673 migrations),
  then `beta-sync` on top (119 applied) — clean. The runner sets
  `goose.WithAllowOutofOrder(true)`, so the fork’s older-timestamped migrations still
  apply; no name clashes with upstream.
- `eslint` (whole tree): 327 inherited errors (the fork’s `Beta` has 441; upstream `main`
  is clean). Not merge-introduced; `make lint-changed` is the CI gate.

## Top-bar shell fix (after the merge)

The merge carried upstream's sidebar offset onto `<main>` as an unconditional
`lg:ms-[260px]` class, so the WeFlix top-bar shell kept a 260px empty column at the start of
every page even though that shell hides the sidebar. `Layout.tsx` now derives
`mainOffsetClass` and applies the offset only while the sidebar is the shell; under the top
bar main is flush at the start edge. `Layout.test.tsx` switches its mocked theme to `weflix`
and asserts main carries no sidebar margin, and that the rail shell still reserves one.

Committed as `9a1391aeb` and pushed to `origin/beta-sync`; the push triggers Coolify's
redeploy of `beta.weflix.me`.

## Still open

- The two post-merge commits (`9a1391aeb` fix, `24101e4cf` gitignore) carry no AI-disclosure
  trailer, unlike the branch's earlier agent commits. Add one on request.
- The whole-tree eslint debt above (inherited from the fork).
- A Mac build/test for the two client repos is still pending (this host is Windows).
- `silo-android` and `silo-apple` syncs are not started.
