import { Fragment } from "react";

/**
 * Minimal markdown renderer for AI output.
 *
 * Deliberately not a markdown library: model output only ever uses bold,
 * bullets, numbered lists and inline code, and parsing exactly that subset
 * ourselves means no HTML is ever constructed from model text — every node here
 * is a React element with the content passed as a child, so injection is not
 * possible by construction.
 */

function renderInline(text: string, keyPrefix: string) {
  // Split on **bold** and `code`, keeping the delimiters.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

export function Markdownish({ text, className }: { text: string; className?: string }) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];

  let listBuffer: string[] = [];
  let listOrdered = false;

  const flushList = (key: string) => {
    if (!listBuffer.length) return;
    const items = listBuffer;
    listBuffer = [];
    const ListTag = listOrdered ? "ol" : "ul";
    blocks.push(
      <ListTag key={key}>
        {items.map((item, i) => (
          <li key={i}>{renderInline(item, `${key}-${i}`)}</li>
        ))}
      </ListTag>,
    );
  };

  lines.forEach((raw, index) => {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•▸]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);

    if (bullet) {
      if (listOrdered && listBuffer.length) flushList(`l-${index}`);
      listOrdered = false;
      listBuffer.push(bullet[1]);
      return;
    }
    if (numbered) {
      if (!listOrdered && listBuffer.length) flushList(`l-${index}`);
      listOrdered = true;
      listBuffer.push(numbered[1]);
      return;
    }

    flushList(`l-${index}`);
    if (!line.trim()) return;

    // A line that is entirely bold acts as a section heading.
    const heading = /^\*\*(.+)\*\*:?$/.exec(line.trim());
    if (heading) {
      blocks.push(
        <p key={`h-${index}`}>
          <strong>{heading[1]}</strong>
        </p>,
      );
      return;
    }

    blocks.push(<p key={`p-${index}`}>{renderInline(line, `p-${index}`)}</p>);
  });

  flushList("l-end");

  return <div className={`tn-prose ${className ?? ""}`}>{blocks}</div>;
}
