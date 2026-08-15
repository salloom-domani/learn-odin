export function rehypeOverviewHeadings({ ids }) {
  return function transformer(tree) {
    let index = 0;

    function visit(node) {
      if (node?.type === "element" && /^h[2-5]$/.test(node.tagName)) {
        const id = ids[index++];
        if (id) {
          node.properties ||= {};
          node.properties.id = id;
          node.children.push(
            { type: "text", value: " " },
            {
              type: "element",
              tagName: "a",
              properties: {
                className: ["text-decoration-none"],
                href: `#${id}`,
                ariaLabel: `Link to this section`,
              },
              children: [{ type: "text", value: "#" }],
            },
          );
        }
      }

      if (Array.isArray(node?.children)) node.children.forEach(visit);
    }

    visit(tree);

    if (index !== ids.length) {
      throw new Error(`Overview heading metadata mismatch: expected ${ids.length}, found ${index}.`);
    }
  };
}
