/**
 * For `import('…').catch(partMissing)`: a message people can act on, instead of the browser's own. Used where a
 * reload could lose something. Whole pages reload by themselves: components/lazyPage.tsx.
 */
export function partMissing(): never {
  throw new Error('Part of the app couldn’t load. Refresh the page and try again.')
}
