# Guide

Everything the notebook can do. The pictures use a fictional [demo notebook](demo/README.md).

## Capture

The composer sits at the top of the feed and stays out of the way: on a phone it is
one line until you tap it, and a button brings it back from further down. Type, tag,
send. Tag autocomplete offers the paths you already use, so a notebook does not
quietly grow three spellings of the same idea.

![The composer, mid-note, with tag autocomplete offering #life/cooking, #life/garden and #life/running](screenshots/write.png)

Images arrive by picking, pasting, or dragging — up to nine per memo. Photos are
resized to 1600px on the longest edge and compressed to WebP (JPEG as a fallback)
in the browser before upload, so a photo costs kilobytes rather than megabytes; long
screenshots keep their width so the text stays legible. The feed draws a small
preview and keeps the full image for the lightbox. External image URLs are rendered
remotely and cost no storage at all.

A memo lands in the feed the moment you press Send, before the server has answered.
While it is on its way its card says so; if the connection drops it waits and retries
on its own, and if the server refuses it the card offers Retry or takes the text back
into the composer. Like the composer's draft, an unsent memo is held in memory only —
never in Web Storage or IndexedDB — so a refresh drops it the way it drops unsent text.

## Markdown that stays plain text

Memos render Markdown: `#`–`###` headings, bullet and numbered lists with
nesting, `- [ ]` task checkboxes you can tick from the card, `>` quotes, `---`
dividers, tables, and inline **bold**, *italic*, ~~strikethrough~~, ==highlight==,
`code`, and `[links](https://example.com)` — with `#tags` still clickable inside
styled text. Fenced code blocks preserve diagram spacing. Math supports `$…$`,
`\(…\)`, and single- or multi-line `$$…$$` / `\[…\]` formulas. Reference
links and tables with optional outer pipes also render in feed and share cards.
The original Markdown stays editable as plain text.

![Reading-corner notes rendering a Markdown table, highlighted text, a math formula, and a list](screenshots/markdown.png)

The composer helps you write it and then gets out of the way: <kbd>Enter</kbd>
continues a list (and exits on an empty item), tables are built row by row,
<kbd>Tab</kbd>/<kbd>Shift</kbd>+<kbd>Tab</kbd> indent lists and hop between table
cells, and <kbd>⌘B</kbd> / <kbd>⌘I</kbd> / <kbd>⌘E</kbd> / <kbd>⌘⇧S</kbd> /
<kbd>⌘⇧H</kbd> wrap the selection. What gets stored is still plain text, so nothing
about sync, search, or encryption has to know Markdown exists.

## Tags that behave like folders — without being folders

Write `#life/cooking` and the hierarchy appears. Navigate by breadcrumb, pin the
paths you use daily (they get a quiet rail in the margin rather than a badge in the
row), and rename or remove a tag everywhere at once — a bounded, resumable rewrite
that syncs to your other devices. It checks the whole notebook before its first
write: a change that would leave a memo empty or past the length limit is refused,
naming those memos, and nothing is half-renamed.

![The sidebar tag tree expanded, with #life/cooking selected and its memos in the feed](screenshots/tags.png)

## Select, batch and undo

Select mode picks any number of memos at once to tag, move to Trash, or restore; a
large selection is applied in bounded batches with visible progress. Most actions end
in a toast with **Undo**, and <kbd>⌘Z</kbd> (<kbd>Ctrl</kbd>+<kbd>Z</kbd> elsewhere)
undoes the newest one from anywhere outside a text field.

| Key | Action |
| --- | --- |
| <kbd>/</kbd> or <kbd>⌘K</kbd> | Search |
| <kbd>N</kbd> | Write a new memo |
| <kbd>⌘Z</kbd> | Undo the newest toast |
| <kbd>?</kbd> | List every shortcut, including the editor's |

App shortcuts never fire while you are typing, during IME composition, or on key
combinations the app does not own.

## Search: keyword first, meaning second

Space separates keywords (all must match); `"quotes"` match an exact phrase.
Structured filters narrow further — no tags, with images, with links, with open
tasks, plus a date range (four quick ranges, or Custom… for any span) — and any combination can be saved as a named filter.

![The filter panel: filter by no tags, with images, with links, with open tasks, plus a date range](screenshots/filters.png)

Keyword search finds the notes that contain **fruit**.

![Keyword search for "fruit", returning the kitchen and breakfast notes](screenshots/search.png)

Turn on the brain toggle beside the search box and the same query can also find
memos related by meaning, such as a market note about apples, pears and peaches
that never uses the word "fruit". The picture above is keyword search alone. With the
model on, a memo can also list the memos related to it.

The ranking is deliberately two-tier: a keyword hit scores `2 + similarity`, a
semantic-only hit scores its raw similarity, and results are sorted descending. A
memo you can name by its words can therefore **never** be pushed below a memo the
model merely likes. Similarity is cosine, floored at `0.74`, capped at 200 results,
and narrowed by whatever tag, day, or filter the view is already showing.

## The model lives on your device

The embedding model is IBM Granite Embedding 97M Multilingual R2 (52 languages, 384
dimensions), quantized to about 123 MB across four files. It is downloaded once from
a pinned Hugging Face revision, each file checked against a SHA-256 hash baked into
the app, and executed through same-origin WebAssembly.

![The Semantic search panel before download, with model details and download and local-import controls](screenshots/semantic-model.png)

The model sends no memo text anywhere. The vector index is derived from your memos, so
it is sealed with the same server-held key as the local snapshot; logging out deletes
both. For offline or air-gapped machines, the panel can export each verified file and
import it again on another device by content hash. Keyword search keeps working
throughout, whether the model is downloading, missing, or turned off.

## Daily review

A few memos from your own notebook, drawn once a day on the device. Memos written on this
date in earlier years come first, then those from a week, a month, six months or a year ago.
Chance fills the rest, and each card says why it is there.

Choose the scope (all, include or exclude tags, untagged), a time range, and how many memos to
draw. The day's draw stays the same until tomorrow. **Not again** sets a memo aside for good,
and the settings can bring those back.

![Daily review: ten memos to revisit, each marked with the anniversary it came back on](screenshots/daily-review.png)

## Statistics

The sidebar carries the running totals and a heatmap that follows the week / month /
year selector and pages backwards period by period. The full view takes one year
at a time: its memo count against the same stretch of the year before, active days,
the longest streak, characters and images; the year as a single strip of days;
memos by month with last year's months marked beside them; a weekday × hour
writing-rhythm grid; top tags; and all-time figures. Every figure drills into the
memos behind it.

![The statistics view: the year's figures, a strip of days, memos by month against last year, and the writing rhythm](screenshots/statistics.png)

All timestamps are stored in UTC and rendered in the reader's local time zone.

## Storage

A D1 database on the Free plan stops accepting writes at 500 MB, so **Settings →
Storage** shows how close it is. The figure is the size D1 itself
reports for the database file, set against the ceiling and split by what fills it:
images, memo text, Trash, and everything else (indexes and sync history). Text and
images are measured as stored — sealed memos count their ciphertext, attachments their
original plus feed preview — with `octet_length`, which reads sizes from the
record header, so opening the view costs one row read per memo and per image and
loads no image data.

Trash is the one share a single action gives back. The view names the memos that
have sat there for more than 30 days and how much they hold, and deletes exactly those
after a second click. Below it, every stored image is laid out as a wall, newest or
largest first, optionally only those in Trash; each tile shows what it costs and opens
the memo it belongs to, in Trash if that is where it is. The view also lists memos that look
like copies of each other: the same text, nearly the same, or the same link. Nothing is merged
for you. When a send is refused because
the database is full, its message leads straight here.

## Share a memo as a card

Portrait or landscape, cream or cool gray, typeset or handwritten, with or without
the dateline and seal. **Privacy** leaves out the wordmark and tags. The card is rendered in the browser — copy it to the clipboard
or save the PNG.

![The share dialog rendering a quote memo as a cream card with a dateline](screenshots/share-card.png)

## Settings and appearance

Everything there is to set is in one panel, opened from the notebook menu at the foot of
the sidebar: general, daily review, semantic search, security, AI access and storage. On a
phone it fills the screen, one section at a time.

Light, dark, or follow the system. English or Simplified Chinese, remembered per
browser. The layout collapses to a single column with a drawer on phones (swipe from
the edge to open it), search folds to an icon, and menus and dialogs come up from the
bottom edge. With *Reduce motion* turned on in the system, slides and morphs
become short dissolves rather than disappearing outright, so nothing changes without
a cue. Dialogs trap focus and return it, and results are announced to screen readers.

<p align="center">
  <img src="screenshots/feed-dark.png" width="74%" alt="The notebook in dark mode">
  &nbsp;
  <img src="screenshots/mobile.png" width="22%" alt="The notebook on a phone">
</p>

## Install it, and open it offline

MEMO installs like an app: *Install* in the address bar of Chrome or Edge, *Add to Dock* in
Safari on a Mac, *Share → Add to Home Screen* on an iPhone, where the installed app signs in
separately from Safari. Installed or not, a browser you have entered the passcode in also
opens without a network: the passcode unlocks the memos it last synced. What you write
offline waits in the open page and is sent when the connection returns, so keep the page open
until then. Logging out removes the offline copy, and needs a connection itself.
[What that means for a lost device →](security.md#opening-without-a-network)

## Trash, export and import

Deleting a memo moves it to Trash with its attachments intact; permanent deletion
leaves only a small tombstone so other devices learn about it. The whole notebook —
Trash, inline images, and pinned tags included — exports to a readable JSON file and
imports back, skipping ids that already exist. An export is one moment of the
notebook: if a memo changes while its pages are downloading, the export stops and
asks to be run again rather than mixing old and new versions.
