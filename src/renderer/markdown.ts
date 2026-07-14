import type { RuntimeChatRole } from "../shared/types";

export function renderChatMessageContent(
  role: RuntimeChatRole,
  content: string
): string {
  return role === "assistant" ? renderMarkdown(content) : escapeHtml(content);
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  const paragraphLines: string[] = [];
  const listItems: string[] = [];
  let listTag: "ul" | "ol" | null = null;
  let codeFence: { language: string; lines: string[] } | null = null;

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) {
      return;
    }

    html.push(`<p>${renderInlineMarkdown(paragraphLines.join(" "))}</p>`);
    paragraphLines.length = 0;
  };

  const flushList = (): void => {
    if (!listTag || listItems.length === 0) {
      return;
    }

    html.push(`<${listTag}>${listItems.map((item) => `<li>${item}</li>`).join("")}</${listTag}>`);
    listItems.length = 0;
    listTag = null;
  };

  for (const line of lines) {
    const fenceMatch = /^```(\S*)\s*$/.exec(line);

    if (fenceMatch) {
      if (codeFence) {
        const languageClass = codeFence.language
          ? ` class="language-${escapeAttribute(codeFence.language)}"`
          : "";
        html.push(
          `<pre><code${languageClass}>${escapeHtml(codeFence.lines.join("\n"))}</code></pre>`
        );
        codeFence = null;
      } else {
        flushParagraph();
        flushList();
        codeFence = {
          language: fenceMatch[1] ?? "",
          lines: []
        };
      }
      continue;
    }

    if (codeFence) {
      codeFence.lines.push(line);
      continue;
    }

    if (line.trim().length === 0) {
      flushParagraph();
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      flushParagraph();
      flushList();
      const headingMarker = headingMatch[1] ?? "#";
      const level = headingMarker.length;
      html.push(`<h${level}>${renderInlineMarkdown(headingMatch[2] ?? "")}</h${level}>`);
      continue;
    }

    const unorderedMatch = /^\s*[-*]\s+(.+)$/.exec(line);
    if (unorderedMatch) {
      flushParagraph();
      if (listTag !== "ul") {
        flushList();
        listTag = "ul";
      }
      listItems.push(renderInlineMarkdown(unorderedMatch[1] ?? ""));
      continue;
    }

    const orderedMatch = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (orderedMatch) {
      flushParagraph();
      if (listTag !== "ol") {
        flushList();
        listTag = "ol";
      }
      listItems.push(renderInlineMarkdown(orderedMatch[1] ?? ""));
      continue;
    }

    const quoteMatch = /^\s*>\s+(.+)$/.exec(line);
    if (quoteMatch) {
      flushParagraph();
      flushList();
      html.push(`<blockquote>${renderInlineMarkdown(quoteMatch[1] ?? "")}</blockquote>`);
      continue;
    }

    paragraphLines.push(line.trim());
  }

  if (codeFence) {
    html.push(`<pre><code>${escapeHtml(codeFence.lines.join("\n"))}</code></pre>`);
  }
  flushParagraph();
  flushList();

  return html.join("");
}

function renderInlineMarkdown(value: string): string {
  const inlineTokens: string[] = [];
  const makeToken = (html: string): string => {
    const token = `\u0000${inlineTokens.length}\u0000`;
    inlineTokens.push(html);
    return token;
  };

  const withPlaceholders = value
    .replace(/`([^`]+)`/g, (_match, code: string) =>
      makeToken(`<code>${escapeHtml(code)}</code>`)
    )
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      (_match, label: string, href: string) =>
        makeToken(
          `<a href="${escapeAttribute(href)}" target="_blank" rel="noreferrer">${renderInlineMarkdown(label)}</a>`
        )
    );
  let html = escapeHtml(withPlaceholders);

  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  for (const [index, tokenHtml] of inlineTokens.entries()) {
    const token = `\u0000${index}\u0000`;
    html = html.split(token).join(tokenHtml);
  }

  return html;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#096;");
}
