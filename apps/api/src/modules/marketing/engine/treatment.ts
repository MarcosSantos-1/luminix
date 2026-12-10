/**
 * The treatment's name for a piece: without the area or the way it is charged ("Depilação a
 * laser: axilas", "Remoção a laser por sessão" → the treatment only).
 */
export const treatmentName = (value: string) =>
  value
    .split(/\s*[:(|–—]\s*|\s+-\s+/)[0]!
    .replace(/\s+(por|a)\s+(sess[aã]o|[aá]rea|regi[aã]o|unidade|aplica[cç][aã]o)$/i, '')
    .trim() || value.trim()

/** At most `max` characters, never in the middle of a word nor ending on a loose connective. */
export function clipWords(value: string, max: number) {
  const text = value.trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max + 1)
  return cut
    .slice(0, Math.max(cut.lastIndexOf(' '), 0) || max)
    .replace(/(\s+(a|à|o|e|de|da|do|em|na|no|para|por|com))+$/i, '')
    .trim()
}
