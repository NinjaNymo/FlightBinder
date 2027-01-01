import type { Node } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { Extension } from '@tiptap/react'
import { showsPicture } from '../../procedures/document.ts'
import type { Line } from '../../shared/procedures.ts'

/** Where the pictures of one line are shown while it is edited. React fills `element`, which is never part of the text. */
type Place = { id: number; element: HTMLElement; line: Line; start: number; end: number }
type Places = { places: Place[]; decorations: DecorationSet }

const key = new PluginKey<Places>('mentionPlaces')
let nextId = 1

function createElement() {
  const element = document.createElement('div')
  element.className = 'cursor-default select-none'
  // Pressing a picture must not move the cursor or start dragging the picture into the text. A click still enlarges it.
  element.addEventListener('mousedown', (event) => event.preventDefault())
  return element
}

/** One place below every line that has a mention with a shown picture. `earlier` keeps the elements of lines that were there before. */
function findPlaces(doc: Node, earlier: Map<number, Place>): Places {
  const places: Place[] = []
  doc.descendants((node, start) => {
    if (!node.isTextblock) return true
    const line: Line = []
    node.forEach(({ type, attrs }) => {
      if (type.name === 'reference' && showsPicture(attrs.reference)) line.push({ reference: { ...attrs.reference, label: attrs.label } })
    })
    if (line.length) {
      const { id, element } = earlier.get(start) ?? { id: nextId++, element: createElement() }
      places.push({ id, element, line, start, end: start + node.nodeSize })
    }
    return false
  })
  const widgets = places.map(({ id, element, end }) => Decoration.widget(end, element, { key: `pictures-${id}`, side: -1, stopEvent: () => true }))
  return { places, decorations: DecorationSet.create(doc, widgets) }
}

/** Moves the cursor past pictures between two lines, because browsers do not agree on how arrow keys cross them. */
function crossPictures(view: EditorView, event: KeyboardEvent) {
  const directions: Record<string, 'up' | 'down' | 'left' | 'right' | undefined> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
  const direction = directions[event.key]
  if (!direction || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || view.composing) return false
  const { doc, selection, tr } = view.state
  const vertical = direction === 'up' || direction === 'down'
  const forward = direction === 'down' || direction === 'right'
  if (!selection.empty && !(vertical && selection instanceof NodeSelection)) return false
  const from = forward ? selection.$to : selection.$from
  if (!from.parent.isTextblock || !view.endOfTextblock(direction)) return false
  const edge = forward ? from.after() : from.before()
  const next = Selection.findFrom(doc.resolve(edge), forward ? 1 : -1, true)
  if (!next) return false
  const [first, last] = forward ? [edge, next.from] : [next.to, edge]
  if (!key.getState(view.state)?.places.some(({ end }) => end >= first && end <= last)) return false
  let target = next
  if (vertical) {
    // Stays in the same column where the other line is on the screen.
    const line = view.coordsAtPos(next.head)
    const at = view.posAtCoords({ left: view.coordsAtPos(selection.head).left, top: (line.top + line.bottom) / 2 })
    if (at && at.pos >= next.$head.start() && at.pos <= next.$head.end()) target = TextSelection.create(doc, at.pos)
  }
  view.dispatch(tr.setSelection(target).scrollIntoView())
  return true
}

/** Keeps a place for pictures below each line. The places are only shown, so they are never saved, copied or undone. */
export const MentionPlaces = Extension.create({
  name: 'mentionPlaces',
  addProseMirrorPlugins: () => [
    new Plugin<Places>({
      key,
      state: {
        init: (_, { doc }) => findPlaces(doc, new Map()),
        apply: (tr, value) => (tr.docChanged ? findPlaces(tr.doc, new Map(value.places.map((place) => [tr.mapping.map(place.start), place]))) : value),
      },
      props: {
        decorations: (state) => key.getState(state)?.decorations,
        handleKeyDown: crossPictures,
      },
    }),
  ],
})

export const placesIn = (state: EditorState): Place[] => key.getState(state)?.places ?? []
