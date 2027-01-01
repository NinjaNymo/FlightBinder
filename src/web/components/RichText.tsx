import { NodeSelection } from '@tiptap/pm/state'
import { Editor, EditorContent, Extension, Node, useEditor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { AtSign, Bold, Italic, List, ListOrdered, Pencil } from 'lucide-react'
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { choiceOf, marksLost, marksMessages, marksProblem, targetOf } from '../../cockpit/marks.ts'
import { allPictures, chosenPicture, type PictureChoice, type Shown } from '../../cockpit/pictures.ts'
import { expectedState, lostParts, mentionPicture, resolveReference, type Target } from '../../procedures/document.ts'
import type { Action } from '../../shared/dcs.ts'
import type { Annotation, Block, Content, Line, Reference } from '../../shared/procedures.ts'
import { MentionPlaces, placesIn } from '../lib/mention-places.ts'
import { blocksFromDoc, blocksToDoc, lineFromDoc, lineToDoc, mentionAttributes, type Resolve } from '../lib/rich-text.ts'
import { cn } from '../lib/utils.ts'
import { AnnotateMention } from './AnnotateMention.tsx'
import { MentionPictures } from './MentionPictures.tsx'
import { PictureSelect } from './PictureSelect.tsx'
import { ReferenceSearch } from './ReferenceSearch.tsx'
import { Button } from './ui/button.tsx'

export type ReferenceTools = {
  aircraftId: string
  actions: Action[]
  content: Pick<Content, 'cockpit' | 'actionImages' | 'cockpitViews'>
  /** Lets the pilot create a cockpit item. Gives nothing if they cancel. */
  create: (name: string) => Promise<{ id: string; name: string } | undefined>
}
export const ReferenceContext = createContext<ReferenceTools>({ aircraftId: '', actions: [], content: { cockpit: [], actionImages: [] }, create: async () => undefined })

/** A mention is one unit in the text. It holds the link and its current name. */
const ReferenceNode = Node.create({
  name: 'reference',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    reference: { default: null, rendered: false },
    label: { default: '', rendered: false },
    missing: { default: false, rendered: false },
    lost: { default: false, rendered: false },
  }),
  renderHTML: ({ node }) => {
    const { reference, label, missing, lost } = node.attrs as { reference: Reference; label: string; missing: boolean; lost: boolean }
    return ['span', { class: missing || lost ? 'mention mention-missing' : 'mention', title: missing ? 'No longer available' : lost ? 'Something chosen for this mention was removed or replaced' : '' }, `${label}${reference.state ? ` → ${reference.state}` : ''}`]
  },
  renderText: ({ node }) => node.attrs.label,
})

const plain = { blockquote: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false, hardBreak: false, heading: false, horizontalRule: false, link: false, strike: false, trailingNode: false, underline: false } as const
const LineDocument = Node.create({ name: 'doc', topNode: true, content: 'paragraph' })
const FlatListItem = Node.create({ name: 'listItem', content: 'paragraph', defining: true, parseHTML: () => [{ tag: 'li' }], renderHTML: () => ['li', 0] })
const lineExtensions = [LineDocument, StarterKit.configure({ ...plain, document: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false }), ReferenceNode, MentionPlaces]
const blockExtensions = [
  StarterKit.configure({ ...plain, listItem: false }),
  FlatListItem.extend({
    addKeyboardShortcuts() {
      return { Enter: () => this.editor.commands.splitListItem('listItem') }
    },
  }),
  Extension.create({
    name: 'newLine',
    addKeyboardShortcuts() {
      return { 'Shift-Enter': () => this.editor.commands.enter() }
    },
  }),
  ReferenceNode,
  MentionPlaces,
]

type Common = { label: string; placeholder?: string; autoFocus?: boolean }
type Props = Common & (
  | { kind: 'line'; value: Line; onChange: (value: Line) => void; onEnter?: () => void }
  | { kind: 'blocks'; value: Block[]; onChange: (value: Block[]) => void; onEnter?: undefined }
)
/** `host` is the window that holds the editor. The list must be inside it, because a window keeps the focus and clicks to itself. */
type Picker = { left: number; top: number; replace?: number; host?: HTMLElement }

/** Edits an instruction or the details of a step. Typing @ opens the list of items to mention. */
export function RichTextEditor(props: Props) {
  const tools = useContext(ReferenceContext)
  const latest = useRef({ props, tools })
  latest.current = { props, tools }
  const [picker, setPicker] = useState<Picker>()
  const [selected, setSelected] = useState<{ position: number; reference: Reference; missing: boolean }>()
  const [, redraw] = useState(0)

  const resolve: Resolve = (reference) => {
    const target = resolveReference(reference, tools.actions, tools.content)
    const lost = lostParts(reference, target)
    return { label: target?.name ?? reference.label, missing: !target, lost: lost.state || lost.picture || marksLost(reference, target), state: expectedState(reference, target) }
  }
  const [initial] = useState<JSONContent>(() => (props.kind === 'line' ? lineToDoc(props.value, resolve) : blocksToDoc(props.value, resolve)))
  const openPicker = (editor: Editor, replace?: number) => {
    const at = editor.view.coordsAtPos(editor.state.selection.from)
    const host = editor.view.dom.closest<HTMLElement>('[role=dialog]')
    if (host) {
      const box = host.getBoundingClientRect()
      const below = at.bottom + 340 <= box.bottom || at.top - 330 < box.top
      setPicker({
        host,
        left: Math.max(8, Math.min(at.left - box.left, host.clientWidth - 424)),
        top: host.scrollTop - box.top + (below ? at.bottom + 6 : at.top - 330),
        replace,
      })
    } else setPicker({ left: Math.min(at.left, innerWidth - 440), top: at.bottom + 340 > innerHeight ? Math.max(8, at.top - 330) : at.bottom + 6, replace })
  }

  const editorRef = useRef<Editor>(null)
  const editor = useEditor({
    extensions: props.kind === 'line' ? lineExtensions : blockExtensions,
    content: initial,
    editorProps: {
      attributes: { 'aria-label': props.label, role: 'textbox', 'aria-multiline': String(props.kind === 'blocks'), class: cn('px-3 py-1.5 outline-none', props.kind === 'line' ? 'min-h-9' : 'min-h-28') },
      handleTextInput: (_view, _from, _to, text) => {
        if (text !== '@') return false
        openPicker(editorRef.current!)
        return true
      },
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Enter' || latest.current.props.kind !== 'line' || event.isComposing) return false
        latest.current.props.onEnter?.()
        return true
      },
    },
    onUpdate: ({ editor: current }) => {
      const { props: now } = latest.current
      if (now.kind === 'line') now.onChange(lineFromDoc(current.getJSON()))
      else now.onChange(blocksFromDoc(current.getJSON()))
    },
    onTransaction: ({ editor: current }) => {
      const { selection } = current.state
      const node = selection instanceof NodeSelection && selection.node.type.name === 'reference' ? selection.node : undefined
      setSelected(node && { position: selection.from, reference: node.attrs.reference, missing: node.attrs.missing })
      redraw((count) => count + 1)
    },
  })
  editorRef.current = editor
  // Focus is always set with view.focus(). Tiptap's own focus command and option wait for the next
  // redraw, which would lose the first letters typed after Enter or after choosing a mention.
  useLayoutEffect(() => {
    if (!props.autoFocus) return
    editor.commands.setTextSelection(editor.state.doc.content.size)
    editor.view.focus()
  }, [])

  function insert(item: { kind: Reference['kind']; id: string; name: string }) {
    const attrs = { reference: { kind: item.kind, id: item.id, label: item.name }, label: item.name, missing: false, lost: false }
    const at = picker?.replace
    setPicker(undefined)
    editor.view.focus()
    if (at === undefined) editor.chain().insertContent({ type: 'reference', attrs }).run()
    else editor.chain().command(({ tr }) => { tr.setNodeMarkup(at, undefined, attrs); return true }).setTextSelection(at + 1).run()
  }
  const cancel = () => {
    setPicker(undefined)
    editor.view.focus()
  }
  function change(reference: Reference) {
    if (!selected) return
    const { position } = selected
    editor.chain().command(({ tr }) => {
      tr.setNodeMarkup(position, undefined, mentionAttributes(reference, resolve))
      tr.setSelection(NodeSelection.create(tr.doc, position))
      return true
    }).run()
  }

  const target = selected && resolveReference(selected.reference, tools.actions, tools.content)
  const tool = 'size-7 [&_svg]:size-3.5'
  return (
    <div>
      <div className="flex rounded border border-line bg-canvas focus-within:border-accent">
        <div className="relative min-w-0 flex-1">
          {editor.isEmpty && props.placeholder && <p className="pointer-events-none absolute px-3 py-1.5 text-muted">{props.placeholder}</p>}
          <EditorContent editor={editor} className="rich-text" />
          {placesIn(editor.state).map(({ id, element, line }) => createPortal(<MentionPictures line={line} aircraftId={tools.aircraftId} content={tools.content} />, element, String(id)))}
        </div>
        <div className="flex shrink-0 items-start gap-0.5 p-1" role="toolbar" aria-label={`Formatting for ${props.label}`}>
          <Button variant="ghost" size="icon" className={tool} aria-label="Insert reference" title="Insert reference (@)" onMouseDown={(event) => event.preventDefault()} onClick={() => openPicker(editor)}><AtSign aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" className={cn(tool, editor.isActive('bold') && 'bg-raised text-accent')} aria-label="Bold" aria-pressed={editor.isActive('bold')} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><Bold aria-hidden="true" /></Button>
          <Button variant="ghost" size="icon" className={cn(tool, editor.isActive('italic') && 'bg-raised text-accent')} aria-label="Italic" aria-pressed={editor.isActive('italic')} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic aria-hidden="true" /></Button>
          {props.kind === 'blocks' && (
            <>
              <Button variant="ghost" size="icon" className={cn(tool, editor.isActive('bulletList') && 'bg-raised text-accent')} aria-label="Bullet list" aria-pressed={editor.isActive('bulletList')} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBulletList().run()}><List aria-hidden="true" /></Button>
              <Button variant="ghost" size="icon" className={cn(tool, editor.isActive('orderedList') && 'bg-raised text-accent')} aria-label="Numbered list" aria-pressed={editor.isActive('orderedList')} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered aria-hidden="true" /></Button>
            </>
          )}
        </div>
      </div>
      {selected && (
        <MentionOptions
          key={selected.position}
          aircraftId={tools.aircraftId}
          reference={selected.reference}
          target={target}
          onChange={change}
          onReplace={() => openPicker(editor, selected.position)}
          onRemove={() => { editor.view.focus(); editor.commands.deleteSelection() }}
        />
      )}
      {picker && createPortal(
        <div className={cn('inset-0 z-50', picker.host ? 'absolute' : 'fixed')} onMouseDown={(event) => { if (event.target === event.currentTarget) cancel() }}>
          <div role="dialog" aria-label="Insert reference" className="absolute w-[26rem] rounded-lg border border-line bg-panel p-2 shadow-2xl" style={{ left: picker.left, top: picker.top }}>
            <ReferenceSearch
              actions={tools.actions}
              cockpit={tools.content.cockpit}
              onPick={insert}
              onCancel={cancel}
              onCreate={(name) => void tools.create(name).then((created) => (created ? insert({ kind: 'cockpit', id: created.id, name: created.name }) : cancel()))}
            />
          </div>
        </div>,
        picker.host ?? document.body,
      )}
    </div>
  )
}

function MentionOptions({ aircraftId, reference, target, onChange, onReplace, onRemove }: { aircraftId: string; reference: Reference; target?: Target; onChange: (reference: Reference) => void; onReplace: () => void; onRemove: () => void }) {
  const lost = lostParts(reference, target)
  const states = target?.states ?? []
  const choice = chosenPicture(reference)
  const [annotating, setAnnotating] = useState(false)
  const { marks } = reference
  const problem = marksProblem(reference, target)
  // Marks on another picture are dealt with first, so they are never replaced or moved unnoticed.
  const blocked = !!problem && problem !== 'outside'
  /** The picture that reading shows for this mention. */
  const shown = mentionPicture(reference, target)
  const set = (part: Partial<Omit<Reference, 'kind' | 'id' | 'label'>>) => {
    const { state, stateId, image, region, marks: own, showPicture, ...rest } = { ...reference, ...part }
    onChange({
      ...rest, ...(state && { state }), ...(stateId && { stateId }), ...(image && { image }), ...(region && { region }), ...(own && { marks: own }), ...(showPicture && { showPicture }),
    })
  }
  /** Shows exactly this picture from now on, even if the entry gets another default. */
  const pin = (picture: PictureChoice) => ('image' in picture ? { image: picture.image, region: undefined } : { image: undefined, region: picture.region })
  function annotate(picture: Shown, annotations: Annotation[]) {
    const at = targetOf(picture)
    set({ ...pin(choiceOf(at)), marks: annotations.length ? { target: at, annotations } : undefined })
  }
  function setState(id: string) {
    const state = states.find((item) => item.id === id)
    // Without a named state, its text stays as the start of the pilot's own.
    if (!state) set({ stateId: undefined })
    // A picture chosen before may show another state.
    else set({ stateId: state.id, state: state.name, image: undefined, region: undefined })
  }
  function setPicture(picture?: PictureChoice) {
    const image = picture && 'image' in picture ? picture.image : undefined
    const region = picture && 'region' in picture ? picture.region : undefined
    // Choosing a picture first also fills in the state it shows.
    const named = states.find((state) => state.images.some(({ id }) => id === image))
    const shown = named ? { stateId: named.id, state: named.name } : { state: target?.images.find(({ id }) => id === image)?.state }
    set({ image, region, ...(!reference.state && !reference.stateId && shown) })
  }
  const field = 'h-8 rounded border border-line bg-canvas px-2'
  return (
    <div role="group" aria-label={`Reference to ${reference.label}`} className="mt-1 flex flex-wrap items-center gap-3 rounded border border-line bg-panel px-3 py-2 text-sm">
      <span className="min-w-0 break-words">
        <strong>{target?.name ?? reference.label}</strong>{target?.fullName && <span className="text-muted"> · {target.fullName}</span>}
        {target?.type && <span className="text-muted"> · {target.type}</span>}
        {!target && <span className="text-warning"> · no longer available</span>}
      </span>
      {(states.length > 0 || lost.state) && (
        <label className="flex items-center gap-2">Named state
          <select value={reference.stateId ?? ''} onChange={(event) => setState(event.target.value)} className={cn(field, 'max-w-48')}>
            <option value="">None, or my own text</option>
            {lost.state && <option value={reference.stateId}>Removed: {reference.state}</option>}
            {states.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      )}
      {!reference.stateId && (
        <label className="flex items-center gap-2">Expected state
          <input value={reference.state ?? ''} maxLength={300} placeholder="ON, 3000 RPM…" onChange={(event) => set({ state: event.target.value })} className={cn(field, 'w-36')} />
        </label>
      )}
      {target && (allPictures(target).length > 0 || !!target.closeUps?.length || choice) && (
        <PictureSelect
          label="Picture" none={reference.kind === 'cockpit' ? 'Automatic' : 'None'} value={choice} closeUps={target.closeUps} onChange={setPicture}
          groups={[{ title: 'Pictures', pictures: target.images }, ...states.map(({ name, images }) => ({ title: `State ${name}`, pictures: images }))]}
        />
      )}
      {reference.kind === 'cockpit' && (
        <label className="flex cursor-pointer items-center gap-2" title="Shows the picture of this mention below its line, without selecting the mention">
          <input type="checkbox" checked={!!reference.showPicture} onChange={(event) => set({ showPicture: event.target.checked || undefined })} />Show picture
        </label>
      )}
      {lost.state && <span className="text-warning">The chosen state was removed.</span>}
      {lost.picture && <span className="text-warning">The chosen picture was removed.</span>}
      {shown && !blocked && (
        <Button variant="outline" className="h-8" title="Draw on the picture for this mention only" onClick={() => setAnnotating(true)}>
          <Pencil aria-hidden="true" />{marks ? `Edit annotations (${marks.annotations.length})` : 'Annotate for this mention'}
        </Button>
      )}
      {problem && <span className="text-warning">{marksMessages[problem]}</span>}
      {marks && problem === 'other' && <Button variant="outline" className="h-8" onClick={() => set(pin(choiceOf(marks.target)))}>Use the annotated picture</Button>}
      {marks && <Button variant="outline" className="h-8" title="Removes only the annotations of this mention" onClick={() => set({ marks: undefined })}>Clear annotations</Button>}
      {annotating && shown && !blocked && (
        <AnnotateMention aircraftId={aircraftId} shown={shown} annotations={marks?.annotations ?? []} onChange={(annotations) => annotate(shown, annotations)} onClose={() => setAnnotating(false)} />
      )}
      <span className="ml-auto flex gap-2">
        <Button variant="outline" className="h-8" onClick={onReplace}>{target ? 'Replace' : 'Choose another'}</Button>
        <Button variant="outline" className="h-8" onClick={onRemove}>Remove</Button>
      </span>
    </div>
  )
}
