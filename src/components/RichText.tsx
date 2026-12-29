import { Fragment, type ReactNode } from 'react';

function inline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g).filter((p) => p.length > 0);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={`${keyPrefix}-b-${i}`}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={`${keyPrefix}-i-${i}`}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={`${keyPrefix}-t-${i}`}>{part}</Fragment>;
  });
}

interface RichTextProps {
  text: string;
}

export default function RichText({ text }: RichTextProps) {
  const lines = String(text || '').split('\n');
  const blocks: ReactNode[] = [];
  let listBuffer: ReactNode[] = [];
  let listKey = 0;

  const flushList = () => {
    if (!listBuffer.length) return;
    blocks.push(
      <div className="rt-list" key={`list-${listKey++}`}>
        {listBuffer}
      </div>,
    );
    listBuffer = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      return;
    }
    if (trimmed.startsWith('### ')) {
      flushList();
      blocks.push(
        <h4 className="rt-heading" key={`h-${index}`}>
          {inline(trimmed.slice(4), `h-${index}`)}
        </h4>,
      );
      return;
    }
    const bullet = trimmed.match(/^[-•]\s+(.*)$/);
    if (bullet) {
      listBuffer.push(
        <div className="rt-item" key={`li-${index}`}>
          <span className="rt-bullet">•</span>
          <span>{inline(bullet[1], `li-${index}`)}</span>
        </div>,
      );
      return;
    }
    const numbered = trimmed.match(/^(\d+)\.\s+(.*)$/);
    if (numbered) {
      listBuffer.push(
        <div className="rt-item" key={`nl-${index}`}>
          <span className="rt-bullet rt-num">{numbered[1]}.</span>
          <span>{inline(numbered[2], `nl-${index}`)}</span>
        </div>,
      );
      return;
    }
    flushList();
    blocks.push(
      <p className="rt-p" key={`p-${index}`}>
        {inline(trimmed, `p-${index}`)}
      </p>,
    );
  });
  flushList();

  return <div className="rich-text">{blocks}</div>;
}
