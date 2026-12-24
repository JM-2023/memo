# README demo notebook

[`notebook.json`](notebook.json) contains 96 fictional memos and two fictional
Trash entries. All prose was written for the screenshots; it contains no personal
notebook data. It uses the app's `memo-backup` version 1 format and can be imported
through **My MEMO → Settings → General → Import data** in a separate local instance.

The notes follow a small reading-corner project, cooking, gardening, reading and
everyday observations. They include a pinned checklist, nested and pinned tags,
Markdown tables, math, code, a link and a bilingual entry. Dates span October 2025
through September 10, 2026.

## Local instance

Build with `npm run build`. Use a temporary directory containing copies of
`dist/`, `functions/`, `src/` and `migrations/`. In that directory, create this
local-only `wrangler.toml`:

```toml
name = "memo-readme-demo"
pages_build_output_dir = "dist"
compatibility_date = "2026-06-22"

[[d1_databases]]
binding = "DB"
database_name = "memo-readme-demo"
database_id = "00000000-0000-0000-0000-000000000000"
```

Create a `.dev.vars` file there with a random `SESSION_SECRET`. From the repository
root, replace `<demo-dir>` below with that temporary directory:

```sh
npx wrangler d1 migrations apply DB --local --config <demo-dir>/wrangler.toml --persist-to <demo-dir>/state
npx wrangler pages dev --cwd <demo-dir> --ip 127.0.0.1 --port 8792 --persist-to <demo-dir>/state
```

Open `http://127.0.0.1:8792`, create a local passcode, then import `notebook.json`.
The placeholder database and separate state directory keep this demo isolated.

## Capture settings

The images use the production build of **v3.1.0**, served locally from the Worker or the
Pages Functions with D1; `hero.png`, `recovery-code.png` and the `tile-*.png` close-ups of
memos are from v3.0.0, and what they show has not changed. Chromium renders the actual
application without mocked API responses or edited interface text.

- Before importing, remove the Chinese line from the bilingual entry in a copy of
  `notebook.json`, so that the pictures are in English throughout.
- Locale: English; time zone: `Asia/Shanghai`.
- Clock: September 10, 2026, 10:30. With Playwright, use
  `page.clock.setFixedTime(new Date("2026-09-10T02:30:00Z"))` before navigation.
  Timers and UI animations continue to run.
- Device scale factor 2. Desktop: 1280 × 800, taller for Markdown (960), tags and daily
  review (880) and statistics (1000). The month heatmap is selected.
- Mobile: 390 × 844. Recovery code: 760 × 560.
- Wait for fonts and entrance animations to settle before each capture. Move the
  pointer into an empty margin; retain editor focus for tag autocomplete.
- Semantic search stays off. Capture keyword search for `fruit`, and the Semantic search
  section of Settings before downloading. No model inference is used for these images.
- Save as palette PNGs to keep the repository small, and check that the small coloured
  icons keep their hue.

The Markdown image selects `work/notebook`; the tag image selects `life/cooking`.
Daily review uses its default ten-note sample. The share image uses the quote
beginning “Leave a little space”, with cream paper and the dateline enabled.
The composer draft is “A small plan for Sunday”, followed by a market plan and
`#life/` to open tag suggestions.

`ai-access.png` is the form for a new access key, taken in a 540-pixel window tall enough
to show all of it (1348) and cut below the sheet's handle. It is filled in but not saved:
the page after it shows a working key, so never publish a picture of that one. The code in
`recovery-code.png` belongs to a throwaway notebook.

The `tile-*.png` images are close-ups for the README, 640 × 440 at scale factor 2: the same
views in a 640-pixel window (statistics: 760), cut to the part that matters. `tile-phone.png`
sets the light and dark mobile captures side by side.

`hero.png` sets memo cards from the app beside the `created_at` and `content` columns of the
same rows in the local D1 database. `logo.png` is a separate brand asset.
