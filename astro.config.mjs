// @ts-check
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import { unified } from "@astrojs/markdown-remark";
import { rehypeHighlightCodeBlocks } from "@tanstack/highlight/rehype";
import { highlighter } from "./src/lib/highlight.mjs";
import { rehypeOverviewHeadings } from "./src/lib/rehype-overview-headings.mjs";
import overviewHeadingIds from "./src/content/odin-overview-headings.json" with { type: "json" };

const tanstackRehype = /** @type {any} */ (rehypeHighlightCodeBlocks);

export default defineConfig({
  integrations: [mdx()],
  markdown: {
    syntaxHighlight: false,
    processor: unified({
      rehypePlugins: [
        [rehypeOverviewHeadings, { ids: overviewHeadingIds }],
        [tanstackRehype, { highlighter }],
      ],
    }),
  },
});
