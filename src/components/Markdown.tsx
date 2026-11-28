import type { ReactNode } from 'react';

/** Bold (**text**) inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : part,
  );
}

/** Just enough Markdown for Claude's coaching replies: headings, bullet lists, paragraphs and bold. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>);
    if (bullets.length) blocks.push(<ul key={blocks.length}>{bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}</ul>);
    para = [];
    bullets = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    const bullet = /^[-*•]\s+(.*)$/.exec(line) ?? /^\d+[.)]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (heading) { flush(); blocks.push(<h3 key={blocks.length} className="md-h">{inline(heading[1])}</h3>); }
    else if (bullet) { if (para.length) { const p = para; para = []; blocks.push(<p key={blocks.length}>{inline(p.join(' '))}</p>); } bullets.push(bullet[1]); }
    else if (bullets.length) bullets[bullets.length - 1] += ` ${line}`;
    else para.push(line);
  }
  flush();
  return <div className="md">{blocks}</div>;
}
