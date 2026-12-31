# Checkpoint: upstream Silo sync, 31 Dec 2026

`upstream/main` at `e97518e28` (770 commits since merge base `76be4b251`) merged into Beta's
`f8975de6` with one merge commit. All 109 custom commits stay in the history; nothing was
rebased or squashed. `git show f8975de6:checkpoints/CURRENT.md` has the previous sync's notes.

## How it was merged

- 123 conflicts. Generated files were taken from upstream and regenerated:
  `make route-inventory apiv2-openapi apiv2-web-types apiv2-fixtures`, and `cmd/settingsgen`
  for `keys.go` and `settingsContract.ts`.
- `make settings-bindings` also writes into sibling Android and Apple checkouts. Set
  `SILO_ANDROID_DIR` and `SILO_APPLE_DIR` to a missing path when syncing only the server.
- Locale catalogs: take upstream's, then `make brand-translations`.
- Settings contract is revision **40** (upstream 39 plus the fork's `hero.trailers_enabled`,
  `admin_lock` and `admin_default`).

## Fork layers to keep next time

- **Card badges**: upstream reserves the top-right corner for watch status. The fork keeps
  badges there, and the status steps aside on a card that has one. Custom overlays convert
  between the server's `right-edge` and the shown `top-right`.
- **SectionRow**: upstream's `sectionRowShape` sizes rows; the fork's ranked, featured and
  expanding widths sit on top. `--carousel-featured-card-w-*` in `app.css` must match
  `featuredCarouselCardWidthClasses`.
- **Title pages**: seasons and episodes now open inside the series page. Media locations stay
  last there, and the hero poster is hidden from `lg` up.
- **Brand script**: `profiles.farm.silo` is a picture of a grain silo and stays unbranded.
- **Settings text**: `lib/settingsText.ts` changes "Silo" to "WeFlix" in the manifest's English.
- **Requests**: `can_request_4k` has a row in `capabilityMembers`; `requested_qualities` is
  stored beside upstream's app-grant columns.
- **Installed apps**: WeFlix apps built up to December 2026 read a card's `availability` as text,
  the member upstream now uses for a badge object. `internal/apiv2/weflix_app_compat.go` sends
  the old text to any client named `weflix …`. When the apps move to `anticipated_availability`,
  give the new builds a way to be told apart before removing this.
- **Hero clips** launch FFmpeg through `fspath.CommandContext`, which upstream now requires.

## What an upgrade does

- 155 migrations on top of Beta's schema. Startup first dumps the database and stops if the
  dump fails. Before going back to an older image, restore that dump or the Coolify backup.
- Live TV is off until an admin turns it on. Silo Direct is on unless an admin saved it off.
- Update proxy nodes with the server. Existing transcode nodes still connect; rebuild them
  from the same commit.

## Verification

- Web: type check clean, all 3,836 tests pass, production build within budget.
- Server: build and `go vet` clean. All package tests pass except
  `TestRealFFmpegKeepsTheCaptionsOfHEVC/common` in `internal/livetv/hls`. That package has no
  fork changes. The test ran on FFmpeg 6.1; the FFmpeg in the image skips it because it has no
  H.265 software encoder. Live TV captions from H.265 channels are therefore unconfirmed.
- The database contract suite (`make test-db-pins`) was not run in full; `heroclips`,
  `requests`, `anticipated` and `sections` ran against a migrated PostgreSQL 18.
- Generated contracts, fixtures and migrations verify as current. The size ratchet reports
  files over 800 lines, which arrive with the merge.
- Trial upgrade: Beta's schema, then the merged build. 155 migrations, no errors.
- Rendered check on a trial server: login, Home, movie, series, settings, admin, phone Home.

## Still open

- Phones show the top bar and the old mobile header together. Beta did this before the merge.
- `silo-android` and `silo-apple` have not been synced with upstream since 8 Dec.
