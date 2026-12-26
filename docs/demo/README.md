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
`dist/`, `functions/`, `mcp/`, `src/`, `sw/` and `migrations/`, and a link to the repository's
`node_modules/`. In that directory, create this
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

The images use the production build of **v3.2.0**, with the alignment fixes made after it, served
locally from the Pages Functions with D1; `recovery-code.png` is from v3.0.0, and what it shows
has not changed. Chromium renders the actual
application without mocked API responses or edited interface text.

- Before importing, remove the Chinese line from the bilingual entry in a copy of
  `notebook.json`, so that the pictures are in English throughout.
- Locale: English; time zone: `Asia/Shanghai`.
- Clock: September 10, 2026, 10:30. With Playwright, use
  `page.clock.setFixedTime(new Date("2026-09-10T02:30:00Z"))` before navigation.
  Timers and UI animations continue to run.
- Device scale factor 2. Desktop: 1280 × 800, taller for tags and daily review (880)
  and for Markdown and statistics (1000). The month heatmap is selected.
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
to show all of it (1354) and cut below the sheet's handle. It is filled in but not saved:
the page after it shows a working key, so never publish a picture of that one. The code in
`recovery-code.png` belongs to a throwaway notebook.

The `tile-*.png` images are close-ups for the README's folded rows, 640 × 440 at scale factor 2: the same
views in a 640-pixel window (statistics: 760), cut to the part that matters. The cuts of the
statistics (700 pixels wide) and the share dialog (478) are scaled to fit.
`tile-phone.png` sets the light and dark mobile captures side by side.

`logo.png` is a separate brand asset.

## README pictures

The README's own pictures are in [`docs/readme/`](../readme/). Everything in them that looks
like data came out of a local instance with this notebook in it:

- `hero.svg`: the headline, saved as a memo, beside the `content` its row held afterwards. The
  folded rows in the README were made the same way: each is a memo with exactly the text it
  opens to. Change that text and the ciphertext no longer belongs to it.
- `answers.svg`: what `search_memos` returned for `reading corner` with three access keys (for
  the write-only key, which has no such tool, a line of `memo_access_info`), and the stored
  `content` of the memo `demo-table`. The assistants' replies are written by hand.
- `keys.svg`: one dot per memo, oldest first, filled when the key's rules open it. The counts
  match those on the access key form: 0, 16, 19 and 84 of 96.
- `server-view.svg`: `created_at` against the length of `content` for the 96 memos.
- `receipt.svg`: the bars are the bits of a ciphertext.
- `tour.webp`: a recording of the app at 1120 × 700 and scale factor 1.5, sped up by an eighth,
  with a drawn pointer. The clock of the browser and of the local server is set as above. It
  sends a memo, so it needs a copy of the state directory, not the one for the images.

The SVGs have their lettering as outlines, because GitHub shows them as images and a font inside
an image may load late or not at all. The faces are
[Bricolage Grotesque](https://github.com/ateliertriay/bricolage) and
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), both under the SIL Open Font
License. Their motion stops when the reader's system asks for less of it.
