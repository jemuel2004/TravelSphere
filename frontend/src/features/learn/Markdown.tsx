import { useMemo } from 'react';
import MarkdownIt from 'markdown-it';

// Raw HTML is disabled, so article bodies cannot inject markup or scripts; markdown-it also rejects
// javascript:/vbscript:/data: link targets by default.
const md = new MarkdownIt({ html: false, linkify: true, typographer: true, breaks: false });
const defaultLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  const href = String(token.attrGet('href') ?? '');
  if (/^https?:\/\//i.test(href)) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};

export function Markdown({ source, className }: { source: string; className?: string }) {
  const html = useMemo(() => md.render(source), [source]);
  // Safe: markdown-it output with HTML input disabled (see above).
  return <div className={className ?? 'prose-ts'} dangerouslySetInnerHTML={{ __html: html }} />;
}
