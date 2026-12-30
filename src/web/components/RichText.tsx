import { NodeSelection } from '@tiptap/pm/state'
import { Editor, EditorContent, Extension, Node, useEditor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { AtSign, Bold, Italic, List, ListOrdered } from 'lucide-react'
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { resolveReference, type Target } from '../../procedures/document.ts'
import type { Action } from '../../shared/dcs.ts'
import type { Block, CockpitEntry, Content, Line, Reference } from '../../shared/procedures.ts'
import { blocksFromDoc, blocksToDoc, lineFromDoc, lineToDoc, type Resolve } from '../lib/rich-text.ts'
import { cn } from '../lib/utils.ts'
import { ReferenceSearch } from './ReferenceSearch.tsx'
import { Button } from './ui/button.tsx'

export type ReferenceTools = {
  actions: Action[]
  content: Pick<Content, 'cockpit' | 'actionImages'>
  /** Lets the pilot create a cockpit item. Gives nothing if they cancel. */
  create: (kind: CockpitEntry['kind'], name: string) => Promise<{ id: string; name: string } | undefined>
}
export const ReferenceContext = createContext<ReferenceTools>({ actions: [], content: { cockpit: [], actionImages: [] }, create: async () => undefined })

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
  }),
  renderHTML: ({ node }) => {
    const { reference, label, missing } = node.attrs as { reference: Reference; label: string; missing: boolean }
    return ['span', { class: missing ? 'mention mention-missing' : 'mention', title: missing ? 'No longer available' : '' }, `${label}${reference.state ? ` → ${reference.state}` : ''}`]
  },
  renderText: ({ node }) => node.attrs.label,
})

const plain = { blockquote: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false, hardBreak: false, heading: false, horizontalRule: false, link: false, strike: false, trailingNode: false, underline: false } as const
const LineDocument = Node.create({ name: 'doc', topNode: true, content: 'paragraph' })
const FlatListItem = Node.create({ name: 'listItem', content: 'paragraph', defining: true, parseHTML: () => [{ tag: 'li' }], renderHTML: () => ['li', 0] })
const lineExtensions = [LineDocument, StarterKit.configure({ ...plain, document: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false }), ReferenceNode]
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
]

type Common = { label: string; placeholder?: string; autoFocus?: boolean }
type Props = Common & (
  | { kind: 'line'; value: Line; onChange: (value: Line) => void; onEnter?: () => void }
  | { kind: 'blocks'; value: Block[]; onChange: (value: Block[]) => void; onEnter?: undefined }
)
type Picker = { left: number; top: number; replace?: number }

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
    return { label: target?.name ?? reference.label, missing: !target }
  }
  const [initial] = useState<JSONContent>(() => (props.kind === 'line' ? lineToDoc(props.value, resolve) : blocksToDoc(props.value, resolve)))
  const openPicker = (editor: Editor, replace?: number) => {
    const at = editor.view.coordsAtPos(editor.state.selection.from)
    setPicker({ left: Math.min(at.left, innerWidth - 440), top: at.bottom + 340 > innerHeight ? Math.max(8, at.top - 330) : at.bottom + 6, replace })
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
    const attrs = { reference: { kind: item.kind, id: item.id, label: item.name }, label: item.name, missing: false }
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
      tr.setNodeMarkup(position, undefined, { ...tr.doc.nodeAt(position)!.attrs, reference })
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
          reference={selected.reference}
          target={target}
          onChange={change}
          onReplace={() => openPicker(editor, selected.position)}
          onRemove={() => { editor.view.focus(); editor.commands.deleteSelection() }}
        />
      )}
      {picker && createPortal(
        <div className="fixed inset-0 z-50" onMouseDown={(event) => { if (event.target === event.currentTarget) cancel() }}>
          <div role="dialog" aria-label="Insert reference" className="absolute w-[26rem] rounded-lg border border-line bg-panel p-2 shadow-2xl" style={{ left: picker.left, top: picker.top }}>
            <ReferenceSearch
              actions={tools.actions}
              cockpit={tools.content.cockpit}
              onPick={insert}
              onCancel={cancel}
              onCreate={(kind, name) => void tools.create(kind, name).then((created) => (created ? insert({ kind: 'cockpit', id: created.id, name: created.name }) : cancel()))}
            />
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

function MentionOptions({ reference, target, onChange, onReplace, onRemove }: { reference: Reference; target?: Target; onChange: (reference: Reference) => void; onReplace: () => void; onRemove: () => void }) {
  const lost = reference.image && !target?.images.some(({ id }) => id === reference.image)
  const set = (part: { state?: string; image?: string }) => {
    const { state, image, ...rest } = { ...reference, ...part }
    onChange({ ...rest, ...(state && { state }), ...(image && { image }) })
  }
  const field = 'h-8 rounded border border-line bg-canvas px-2'
  return (
    <div role="group" aria-label={`Reference to ${reference.label}`} className="mt-1 flex flex-wrap items-center gap-3 rounded border border-line bg-panel px-3 py-2 text-sm">
      <span className="min-w-0 break-words">
        <strong>{target?.name ?? reference.label}</strong>{target?.fullName && <span className="text-muted"> · {target.fullName}</span>}
        <span className={target ? 'text-muted' : 'text-warning'}> · {target?.type ?? 'no longer available'}</span>
      </span>
      <label className="flex items-center gap-2">Expected state
        <input value={reference.state ?? ''} maxLength={300} placeholder="ON, 3000 RPM…" onChange={(event) => set({ state: event.target.value })} className={cn(field, 'w-36')} />
      </label>
      {(!!target?.images.length || lost) && (
        <label className="flex items-center gap-2">Picture
          <select
            value={reference.image ?? ''}
            onChange={(event) => {
              const image = event.target.value
              set({ image, state: reference.state || target?.images.find(({ id }) => id === image)?.state })
            }}
            className={field}
          >
            <option value="">None</option>
            {lost && <option value={reference.image}>Removed picture</option>}
            {target?.images.map((image, index) => <option key={image.id} value={image.id}>{image.state || image.caption || `Picture ${index + 1}`}</option>)}
          </select>
        </label>
      )}
      {lost && <span className="text-warning">The chosen picture was removed.</span>}
      <span className="ml-auto flex gap-2">
        <Button variant="outline" className="h-8" onClick={onReplace}>{target ? 'Replace' : 'Choose another'}</Button>
        <Button variant="outline" className="h-8" onClick={onRemove}>Remove</Button>
      </span>
    </div>
  )
}
