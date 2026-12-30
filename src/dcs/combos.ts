import type { Combo } from '../shared/dcs.ts'

/** Modifiers that DCS defines itself. Any other name is a custom modifier. */
const KEYBOARD_MODIFIERS = new Set(['LShift', 'RShift', 'LCtrl', 'RCtrl', 'LAlt', 'RAlt', 'LWin', 'RWin'])
export const isKeyboardModifier = (name: string) => KEYBOARD_MODIFIERS.has(name)

/**
 * Reads a report's Combos cell. `; ` separates alternatives and ` - ` joins a
 * combination. Both characters are also keys: `RShift - -` and `LAlt - ;`.
 */
export function parseCombos(cell: string): Combo[] {
  const alternatives = [...cell.matchAll(/(?:^|; )(.+?)(?=; |$)/g)].map((match) => match[1]!)
  return alternatives.map((text) => {
    const parts = text.split(' - ')
    const key = parts.pop()!
    return parts.length ? { key, modifiers: parts } : { key }
  })
}

/** Equal for the same input and modifiers, in any modifier order. Tuning is ignored. */
export const comboId = ({ key, modifiers = [] }: Combo) => JSON.stringify([key, [...modifiers].sort()])

export const formatCombo = ({ key, modifiers = [] }: Combo) => [...modifiers, key].join(' + ')

export function sameCombos(a: Combo[], b: Combo[]) {
  const ids = (combos: Combo[]) => JSON.stringify(combos.map(comboId).sort())
  return ids(a) === ids(b)
}

/** DCS headings end with an identifier in braces, which is noise in everyday use. */
export const shortDeviceName = (dcsName: string) => dcsName.replace(/\s*\{[0-9A-Fa-f-]{36}\}\s*$/, '').trim() || dcsName
