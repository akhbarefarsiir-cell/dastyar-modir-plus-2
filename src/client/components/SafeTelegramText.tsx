import React from "react";
import { safeExternalUrl } from "../../shared/studio";

interface SafeTelegramTextProps {
  text: string;
  parseMode: "HTML" | "plain";
}

const TAG_REGEX =
  /<(b|strong|i|em|u|ins|s|strike|del|code)(?:\s[^>]*)?>([\s\S]*?)<\/\1>|<a\s+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i;

function renderInlineNodes(input: string, keyPrefix: string, depth = 0): React.ReactNode[] {
  if (!input || depth > 4) {
    return [input];
  }

  const nodes: React.ReactNode[] = [];
  let remaining = input;
  let index = 0;

  while (remaining.length > 0) {
    const match = TAG_REGEX.exec(remaining);
    if (!match || match.index === undefined) {
      nodes.push(remaining);
      break;
    }

    if (match.index > 0) {
      nodes.push(remaining.slice(0, match.index));
    }

    const key = `${keyPrefix}-${index++}`;
    const simpleTag = match[1]?.toLowerCase();
    const simpleBody = match[2];
    const href = match[3];
    const linkBody = match[4];

    if (simpleTag && simpleBody !== undefined) {
      const children = renderInlineNodes(simpleBody, key, depth + 1);
      if (simpleTag === "b" || simpleTag === "strong") {
        nodes.push(
          <strong key={key} className="font-bold">
            {children}
          </strong>
        );
      } else if (simpleTag === "i" || simpleTag === "em") {
        nodes.push(
          <em key={key} className="italic">
            {children}
          </em>
        );
      } else if (simpleTag === "u" || simpleTag === "ins") {
        nodes.push(
          <span key={key} className="underline underline-offset-2">
            {children}
          </span>
        );
      } else if (simpleTag === "s" || simpleTag === "strike" || simpleTag === "del") {
        nodes.push(
          <span key={key} className="line-through opacity-80">
            {children}
          </span>
        );
      } else if (simpleTag === "code") {
        nodes.push(
          <code
            key={key}
            className="rounded bg-slate-900/10 px-1 py-0.5 font-mono text-[0.84em]"
          >
            {simpleBody}
          </code>
        );
      }
    } else if (href !== undefined && linkBody !== undefined) {
      const verified = safeExternalUrl(href);
      const children = renderInlineNodes(linkBody, key, depth + 1);
      if (verified) {
        nodes.push(
          <a
            key={key}
            href={verified}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sky-700 underline decoration-sky-700/40 underline-offset-2 hover:text-sky-800"
          >
            {children}
          </a>
        );
      } else {
        nodes.push(<span key={key}>{children}</span>);
      }
    }

    remaining = remaining.slice(match.index + match[0].length);
  }

  return nodes;
}

export const SafeTelegramText: React.FC<SafeTelegramTextProps> = ({ text, parseMode }) => {
  if (!text) {
    return (
      <p className="text-[13px] text-slate-400">
        متن نهایی خالی است. متن نمونه را ویرایش کنید یا برخی قواعد پاکسازی را خاموش نمایید.
      </p>
    );
  }

  const lines = text.split("\n");
  return (
    <div className="space-y-0.5 break-words text-[13.5px] leading-[1.68] text-slate-900">
      {lines.map((line, i) => (
        <div key={i} className={line === "" ? "h-2.5" : undefined}>
          {parseMode === "plain" ? line : renderInlineNodes(line, `l${i}`)}
        </div>
      ))}
    </div>
  );
};
