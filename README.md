# Learn Odin

A focused reader for the official [Odin language Overview](https://odin-lang.org/docs/overview/).

The Overview is maintained as MDX in `src/content/odin-overview.mdx`. The reader adds navigation and study tools around it:

- Full-text search (`Cmd/Ctrl+K` or `/`)
- Hierarchical, scroll-aware contents
- TanStack Highlight syntax highlighting with a custom Odin tokenizer
- One-click code copying
- Persistent highlights and personal notes
- Reading progress
- Odin's official light and dark theme
- Responsive navigation and notes panels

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
