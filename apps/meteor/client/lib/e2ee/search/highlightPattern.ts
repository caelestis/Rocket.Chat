import { escapeRegExp } from '@rocket.chat/tools';

/**
 * The pattern that marks the matches of a local search in a rendered message: the words
 * of the query taken literally, so anything the viewer types is safe to compile.
 */
export const highlightPatternOf = (query: string): string => query.split(/\s+/).filter(Boolean).map(escapeRegExp).join('|');
