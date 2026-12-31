import type { JSONContent } from '@tiptap/react'
import type { Block, Inline, Line, Reference } from '../../shared/procedures.ts'

/**
 * Looks up a mention's current name and the current name of its state. `missing` marks an item that is no longer
 * available, and `lost` one whose chosen state or picture was removed.
 */
export type Resolve = (reference: Reference) => { label: string; missing: boolean; lost?: boolean; state?: string }

export function mentionAttributes(reference: Reference, resolve: Resolve) {
  const { state, ...rest } = resolve(reference)
  return { reference: state ? { ...reference, state } : reference, ...rest }
}

const paragraph = (line: Line, resolve: Resolve): JSONContent => ({
  type: 'paragraph',
  content: line.flatMap((item): JSONContent[] => {
    if ('reference' in item) return [{ type: 'reference', attrs: mentionAttributes(item.reference, resolve) }]
    if (!item.text) return []
    const marks = [...(item.bold ? [{ type: 'bold' }] : []), ...(item.italic ? [{ type: 'italic' }] : [])]
    return [{ type: 'text', text: item.text, ...(marks.length && { marks }) }]
  }),
})

export const lineToDoc = (line: Line, resolve: Resolve): JSONContent => ({ type: 'doc', content: [paragraph(line, resolve)] })

export const blocksToDoc = (blocks: Block[], resolve: Resolve): JSONContent => ({
  type: 'doc',
  content: (blocks.length ? blocks : [{ paragraph: [] }]).map((block) =>
    'paragraph' in block
      ? paragraph(block.paragraph, resolve)
      : {
          type: block.list === 'bullet' ? 'bulletList' : 'orderedList',
          content: (block.items.length ? block.items : [[]]).map((item) => ({ type: 'listItem', content: [paragraph(item, resolve)] })),
        }),
})

const lineFrom = (node: JSONContent | undefined): Line =>
  (node?.content ?? []).flatMap((item): Inline[] => {
    if (item.type === 'reference') return [{ reference: { ...item.attrs!.reference, label: item.attrs!.label } }]
    const has = (type: string) => item.marks?.some((mark) => mark.type === type)
    return item.text ? [{ text: item.text, ...(has('bold') && { bold: true as const }), ...(has('italic') && { italic: true as const }) }] : []
  })

export const lineFromDoc = (doc: JSONContent): Line => lineFrom(doc.content?.[0])

export function blocksFromDoc(doc: JSONContent): Block[] {
  const blocks = (doc.content ?? []).map((node): Block =>
    node.type === 'paragraph'
      ? { paragraph: lineFrom(node) }
      : { list: node.type === 'bulletList' ? 'bullet' : 'numbered', items: (node.content ?? []).map((item) => lineFrom(item.content?.[0])) })
  // An empty editor holds one empty paragraph, which is not content.
  return blocks.every((block) => 'paragraph' in block && !block.paragraph.length) ? [] : blocks
}
