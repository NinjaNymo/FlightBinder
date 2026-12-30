import { comboId } from '../dcs/combos.ts'
import type { Action, Binding, Bindings, Combo } from '../shared/dcs.ts'
import type { Control, ControlInput, HardwareDevice, Layout, Marker, View } from '../shared/hardware.ts'

/** One action reached through one input of a physical control. */
export type Assignment = { input: ControlInput; action: Action; binding: Binding; heldModifiers: string[] }

/**
 * A layout input covers a binding if it sends the whole combination, like a
 * macropad key, or just its main key. The remaining modifiers must then be held.
 */
export function heldModifiers(input: ControlInput, binding: Combo): string[] | undefined {
  if (!input.combo) return undefined
  if (comboId(input.combo) === comboId(binding)) return []
  return !input.combo.modifiers?.length && input.combo.key === binding.key ? (binding.modifiers ?? []) : undefined
}

export const dcsDeviceId = (layout: Pick<Layout, 'dcsDevice'>, data: Bindings) =>
  data.devices.find((device) => device.dcsName === layout.dcsDevice)?.id

/** Every assignment on a device for the selected aircraft, by control. */
export function assignmentsByControl(device: Pick<Layout, 'dcsDevice' | 'controls'>, data: Bindings): Map<string, Assignment[]> {
  const dcsId = dcsDeviceId(device, data)
  const byKey = new Map<string, { action: Action; binding: Binding }[]>()
  if (dcsId) {
    for (const action of data.actions) {
      for (const binding of action.bindings) {
        if (binding.device === dcsId) byKey.set(binding.key, [...(byKey.get(binding.key) ?? []), { action, binding }])
      }
    }
  }
  return new Map(device.controls.map((control) => [control.id, control.inputs.flatMap((input) =>
    (input.combo ? (byKey.get(input.combo.key) ?? []) : []).flatMap(({ action, binding }) => {
      const held = heldModifiers(input, binding)
      return held ? [{ input, action, binding, heldModifiers: held }] : []
    }))]))
}

export type Location = { device: HardwareDevice; control: Control; input: ControlInput }

/** Where a binding is on the pilot's hardware. Empty if its place is not known. */
export function locate(binding: Binding, data: Bindings, devices: HardwareDevice[]): Location[] {
  const dcsName = data.devices.find(({ id }) => id === binding.device)?.dcsName
  return devices.filter((device) => device.dcsDevice === dcsName).flatMap((device) =>
    device.controls.flatMap((control) =>
      control.inputs.filter((input) => heldModifiers(input, binding)).map((input) => ({ device, control, input }))))
}

/** The inputs to press for an action, and those that must be held with them. */
export function highlightsFor(action: Action, data: Bindings, devices: HardwareDevice[]) {
  const main = new Set<string>()
  const held = new Set<string>()
  for (const binding of action.bindings) {
    for (const { input } of locate(binding, data, devices)) {
      main.add(input.id)
      for (const key of heldModifiers(input, binding)!) {
        // A keyboard modifier is a key on the same DCS device. Custom modifiers have no known place yet.
        for (const location of locate({ key, device: binding.device }, data, devices)) held.add(location.input.id)
      }
    }
  }
  return { main, held }
}

/** The inputs an area stands for: one direction, or all without an area of their own. */
export function inputsOfMarker(marker: Marker, view: View, controls: Control[]): ControlInput[] {
  const inputs = controls.find(({ id }) => id === marker.control)?.inputs ?? []
  if (marker.input) return inputs.filter(({ id }) => id === marker.input)
  const separate = new Set(view.markers.filter(({ control }) => control === marker.control).map(({ input }) => input))
  return inputs.filter(({ id }) => !separate.has(id))
}

export const inputLabel = (control: Control, input?: ControlInput) => [control.name, input?.name].filter(Boolean).join(' · ')

/** Reads what a pilot types: `LCtrl + 7`, `joy_btn12`, or just `12` for a joystick button. */
export function parseInputText(text: string, joystick: boolean): Combo | undefined {
  const parts = text.split(/\s+\+\s+/).map((part) => part.trim()).filter(Boolean)
  let key = parts.pop()
  if (!key) return undefined
  if (/^joy_/i.test(key)) key = key.toUpperCase()
  else if (joystick && /^\d+$/.test(key)) key = `JOY_BTN${Number(key)}`
  return parts.length ? { key, modifiers: parts } : { key }
}
