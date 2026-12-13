import type { ArticleCategory } from '@shared/constants';

/** Travel advisories (typhoons, closures, rules) stand out from the guides. */
export const categoryTone = (c: ArticleCategory) => (c === 'advisory' ? 'warning' : 'accent');
