import { describe, expect, it } from "vitest";

import { renderChatMessageContent, renderMarkdown } from "./markdown";

describe("renderer markdown", () => {
  it("renders assistant chat Markdown through the safe subset", () => {
    const html = renderChatMessageContent(
      "assistant",
      "## 结论\n\n**重点**\n\n- 证据\n\n<script>alert(1)</script>"
    );

    expect(html).toContain("<h2>结论</h2>");
    expect(html).toContain("<strong>重点</strong>");
    expect(html).toContain("<ul><li>证据</li></ul>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });

  it("keeps user chat messages as escaped plain text", () => {
    const html = renderChatMessageContent(
      "user",
      "**不要加粗** <script>alert(1)</script>"
    );

    expect(html).toBe(
      "**不要加粗** &lt;script&gt;alert(1)&lt;/script&gt;"
    );
  });

  it("renders common analysis markdown without allowing raw html", () => {
    const html = renderMarkdown(
      [
        "# 结论",
        "",
        "**高置信度**：他在意你。",
        "",
        "1. 证据 A",
        "2. `证据 B`",
        "",
        "[来源](https://example.com/report?a=1&b=2)",
        "",
        "- 反证",
        "",
        "<script>alert(1)</script>"
      ].join("\n")
    );

    expect(html).toContain("<h1>结论</h1>");
    expect(html).toContain("<strong>高置信度</strong>");
    expect(html).toContain("<ol><li>证据 A</li><li><code>证据 B</code></li></ol>");
    expect(html).toContain(
      '<a href="https://example.com/report?a=1&amp;b=2" target="_blank" rel="noreferrer">来源</a>'
    );
    expect(html).toContain("<ul><li>反证</li></ul>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });
});
