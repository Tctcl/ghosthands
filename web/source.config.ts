import { defineConfig } from 'fumadocs-mdx/config';
import { remarkDirectiveAdmonition } from 'fumadocs-core/mdx-plugins/remark-directive-admonition';
import remarkDirective from 'remark-directive';

export default defineConfig({
  mdxOptions: {
    // site/ uses Starlight's :::note and :::caution boxes.
    remarkPlugins: (plugins) => [remarkDirective, remarkDirectiveAdmonition, ...plugins],
  },
});
