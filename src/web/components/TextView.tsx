import { marksLost } from '../../cockpit/marks.ts'
import { expectedState, lineText, lostParts, resolveReference } from '../../procedures/document.ts'
import type { Bindings } from '../../shared/dcs.ts'
import type { Block, Content, Line, Reference } from '../../shared/procedures.ts'
import { cn } from '../lib/utils.ts'

type Shared = { content: Content; data?: Bindings; onOpen?: (reference: Reference) => void }

/** One line of text. Its mentions open their item if `onOpen` is given. */
export function LineView({ line, content, data, onOpen }: { line: Line } & Shared) {
  if (!lineText(line).trim()) return <span className="text-muted italic">No instruction yet</span>
  return line.map((item, index) => {
    if (!('reference' in item)) return <span key={index} className={cn(item.bold && 'font-semibold', item.italic && 'italic')}>{item.text}</span>
    const { reference } = item
    const target = resolveReference(reference, data?.actions ?? [], content)
    const state = expectedState(reference, target)
    const text = `${target?.name ?? reference.label}${state ? ` → ${state}` : ''}`
    const lost = lostParts(reference, target)
    const marks = marksLost(reference, target)
    const look = cn('mention', (!target || lost.state || lost.picture || marks) && 'mention-missing')
    const title = target
      ? [target.fullName, target.type, lost.state && 'the chosen state was removed', lost.picture && 'the chosen picture was removed', marks && 'its marks can no longer be shown'].filter(Boolean).join(' · ')
      : 'No longer available'
    if (!onOpen || !target) return <span key={index} className={look} title={title}>{text}{!target && <span className="sr-only"> (no longer available)</span>}</span>
    return <button key={index} type="button" title={title} onClick={(event) => { event.stopPropagation(); onOpen(reference) }} className={cn(look, 'cursor-pointer hover:bg-raised')}>{text}</button>
  })
}

/** Paragraphs and lists, such as the details of a step or the description of an action. */
export const BlocksView = ({ blocks, ...rest }: { blocks: Block[] } & Shared) => (
  <div className="rich-text space-y-2 text-sm">
    {blocks.map((block, index) => {
      // An empty paragraph is the pilot's blank line.
      const line = (content: Line) => lineText(content).trim() !== '' && <LineView line={content} {...rest} />
      if ('paragraph' in block) return <p key={index} className="min-h-4">{line(block.paragraph)}</p>
      const items = block.items.map((item, position) => <li key={position}>{line(item)}</li>)
      return block.list === 'bullet' ? <ul key={index}>{items}</ul> : <ol key={index}>{items}</ol>
    })}
  </div>
)
