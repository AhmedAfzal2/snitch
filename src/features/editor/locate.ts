import { findNodeAtLocation, parseTree, type Node } from 'jsonc-parser'
import type { JsonPath } from '../../core/model'

export interface Range {
  from: number
  to: number
}

/** Finds a JSON path in the text, or its closest existing ancestor. */
export function locate(tree: Node | undefined, path: JsonPath): Range | undefined {
  if (!tree) return undefined
  for (let length = path.length; length >= 0; length--) {
    const node = findNodeAtLocation(tree, path.slice(0, length))
    if (node) return { from: node.offset, to: node.offset + node.length }
  }
  return undefined
}

export const parseText = (text: string) => (text.trim() ? parseTree(text) : undefined)
