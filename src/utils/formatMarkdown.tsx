import React from 'react';

interface FormatOptions {
  boldClassName?: string;
  codeClassName?: string;
}

/**
 * Parses inline markdown tokens (**bold**, *italic*, `code`) into React elements
 * without dangerouslySetInnerHTML.
 */
export function formatInlineMarkdown(
  text: string,
  options: FormatOptions = {}
): React.ReactNode[] {
  const boldClass = options.boldClassName || 'font-bold text-slate-950';
  const codeClass =
    options.codeClassName ||
    'px-1 py-0.5 rounded bg-slate-200/80 font-mono text-[11px] text-slate-900';

  const tokenRegex = /(\*\*[^*\n]+?\*\*|`[^`\n]+?`|\*[^*\n]+?\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className={boldClass}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={`c-${keyIdx++}`} className={codeClass}>
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`i-${keyIdx++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

/**
 * Renders multi-line AI markdown text cleanly (paragraphs, headings, bullets,
 * numbered items, and dark bold **emphasis**) as React elements.
 */
export function renderFormattedMarkdown(
  content: string,
  options: FormatOptions = {}
): React.ReactNode {
  if (!content) return null;

  const lines = content.split(/\r?\n/);

  return (
    <div className="space-y-1.5 break-words">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={`sp-${idx}`} className="h-1" />;
        }

        const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
          return (
            <div key={`h-${idx}`} className="font-bold text-slate-950 pt-0.5">
              {formatInlineMarkdown(headingMatch[1], options)}
            </div>
          );
        }

        const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={`ul-${idx}`} className="flex items-start gap-1.5 pl-1">
              <span className="text-slate-500 font-bold leading-relaxed select-none">•</span>
              <span className="flex-1">{formatInlineMarkdown(bulletMatch[1], options)}</span>
            </div>
          );
        }

        const numMatch = line.match(/^\s*(\d+\.)\s+(.+)$/);
        if (numMatch) {
          return (
            <div key={`ol-${idx}`} className="flex items-start gap-1.5 pl-1">
              <span className="font-bold text-slate-900 shrink-0">{numMatch[1]}</span>
              <span className="flex-1">{formatInlineMarkdown(numMatch[2], options)}</span>
            </div>
          );
        }

        return <div key={`p-${idx}`}>{formatInlineMarkdown(line, options)}</div>;
      })}
    </div>
  );
}
