# Learn Odin

A focused reader for the official [Odin language Overview](https://odin-lang.org/docs/overview/).

The Overview is maintained as MDX in `src/content/odin-overview.mdx`. The reader adds navigation and study tools around it:

- Full-text search (`Cmd/Ctrl+K` or `/`)
- Hierarchical, scroll-aware contents with per-section annotation counts
- TanStack Highlight syntax highlighting with a custom Odin tokenizer
- One-click code copying
- Reading progress
- Odin's official light and dark theme

## Note taking

Select any passage to get a toolbar: pick a colour to highlight it instantly, write a note, or copy the text.

- Highlighted text is clickable — clicking it opens the same small editor used everywhere, with the note, its colour, and delete in one place.
- Every annotation gets a margin marker; a dot for a highlight, a page glyph for a note.
- The notes panel docks beside the text on screens wider than 1200px (its open state is remembered) and slides over the text on narrower ones. It filters, searches, and sorts in document order.
- The card for the annotation you are reading past highlights itself as you scroll.
- Notes are saved to `localStorage`, and can be copied as Markdown or exported/imported as JSON.

Keyboard: `Alt+H` highlight the selection · `Alt+M` note the selection · `Alt+N` notes panel · `Alt+C` contents · `Alt+T` theme · `Ctrl/⌘+Enter` save · `Esc` close.

## Run locally

```sh
bun install
bun dev
```

The site is available at `http://localhost:4321`.

## Content

Edit the Overview directly:

```text
src/content/odin-overview.mdx
```

The original section IDs are kept in `src/content/odin-overview-headings.json` so existing fragment links remain stable.

## Syntax highlighting

Code fences are highlighted at build time with `@tanstack/highlight`.

- Highlighter and custom Odin language: `src/lib/highlight.mjs`
- Rehype integration: `astro.config.mjs`
- Theme: TanStack Highlight's adaptive GitHub Light and GitHub Dark themes

## Build

```sh
bun run build
bun run preview
```

The production site is static and generated in `dist/`.
