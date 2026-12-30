import { formatCombo, isKeyboardModifier } from '../../dcs/combos.ts'
import type { Combo as ComboValue } from '../../shared/dcs.ts'

export function Combo({ combo }: { combo: ComboValue }) {
  return (
    <kbd className="inline-block rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-xs whitespace-nowrap">
      {formatCombo(combo)}
    </kbd>
  )
}

/** Alternatives are joined by "or" so they never read as one simultaneous press. */
export function Alternatives({ combos, none = 'none' }: { combos: ComboValue[]; none?: string }) {
  if (!combos.length) return <span className="text-muted">{none}</span>
  return combos.map((combo, index) => (
    <span key={index}>
      {index > 0 && <span className="text-muted"> or </span>}
      <Combo combo={combo} />
    </span>
  ))
}

export const customModifiers = (combo: ComboValue) => (combo.modifiers ?? []).filter((name) => !isKeyboardModifier(name))
