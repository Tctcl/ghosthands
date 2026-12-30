import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentMarkdown } from "./AgentMarkdown";
import { parseMarkdown, safeExternalUrl } from "./markdown";

function render(text: string): string {
  return renderToStaticMarkup(createElement(AgentMarkdown, { text }));
}

describe("Markdown for agent answers", () => {
  it("renders paragraphs and line breaks", () => {
    const html = render("First line\nSecond line\n\nNext paragraph");
    expect(html).toBe(
      '<div class="agent-markdown"><p>First line<br/>Second line</p><p>Next paragraph</p></div>',
    );
  });

  it("renders bold, italic and inline code", () => {
    const html = render("**17 x 23 = 391**, *roughly* and _also_ with `adb devices`.");
    expect(html).toContain("<strong>17 x 23 = 391</strong>");
    expect(html).toContain("<em>roughly</em>");
    expect(html).toContain("<em>also</em>");
    expect(html).toContain("<code>adb devices</code>");
    expect(html).not.toContain("**");
  });

  it("renders headings and code blocks", () => {
    const html = render("## What I did\n\n```js\nconst answer = 42;\n```");
    expect(html).toContain("<h2>What I did</h2>");
    expect(html).toContain("<pre><code>const answer = 42;</code></pre>");
  });

  it("renders bulleted and numbered lists, including nested lists", () => {
    const bullets = render("- One\n- Two\n  - Nested");
    expect(bullets).toContain("<ul><li>One</li><li>Two<ul><li>Nested</li></ul></li></ul>");
    const numbers = render("3. Third\n4. Fourth");
    expect(numbers).toContain('<ol start="3"><li>Third</li><li>Fourth</li></ol>');
  });

  it("renders a simple table in a sideways scrolling wrapper", () => {
    const html = render("| Name | Count |\n| --- | ---: |\n| App | 2 |\n| Browser | 10 |");
    expect(html).toContain('class="agent-markdown-table"');
    expect(html).toContain("<table>");
    expect(html).toContain("<th>Name</th>");
    expect(html).toContain('<th style="text-align:right">Count</th>');
    expect(html).toContain("<td>App</td>");
    expect(html).toContain('<td style="text-align:right">10</td>');
  });

  it("makes only http and https links, opening them like other outside links", () => {
    const html = render("[Example](https://example.com/a?b=1) and [Plain](http://example.com)");
    expect(html).toContain(
      '<a href="https://example.com/a?b=1" target="_blank" rel="noreferrer" title="https://example.com/a?b=1">Example</a>',
    );
    expect(html).toContain(
      '<a href="http://example.com" target="_blank" rel="noreferrer" title="http://example.com">Plain</a>',
    );
    const unsafe = render("[Bad](javascript:alert(1)) and [Local](file:///etc/passwd)");
    expect(unsafe).not.toContain("<a");
    expect(unsafe).toContain("[Bad](javascript:alert(1))");
    expect(unsafe).toContain("[Local](file:///etc/passwd)");
    expect(safeExternalUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeExternalUrl("file:///etc/passwd")).toBeUndefined();
  });

  it("keeps HTML tags and images as plain text", () => {
    const html = render("<script>alert(1)</script> <img src=x onerror=alert(1)> ![alt](https://example.com/x.png)");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<em>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("![alt](https://example.com/x.png)");
  });

  it("keeps unfinished streaming syntax as plain text", () => {
    expect(render("**bold")).toContain("**bold");
    expect(render("**bold")).not.toContain("<strong");
    expect(render("*italic")).not.toContain("<em");
    expect(render("`code")).toBe('<div class="agent-markdown"><p>`code</p></div>');
    expect(render("A paragraph\n| Name | Count |\n| --- |")).toContain("| Name | Count |");
    expect(render("```\nstill streaming")).toContain("<pre><code>still streaming</code></pre>");
  });

  it("does not take long on 50,000 asterisks", () => {
    const text = "*".repeat(50_000);
    const started = performance.now();
    const blocks = parseMarkdown(text);
    const elapsed = performance.now() - started;
    expect(blocks).toHaveLength(1);
    expect(elapsed).toBeLessThan(500);
  });

  it("does not take long on many marks that never close", () => {
    const started = performance.now();
    parseMarkdown(" _a".repeat(17_000));
    parseMarkdown(" __a".repeat(13_000));
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
