import * as Comlink from 'comlink'
import { computeLayout } from '../features/graph/layout'

const api = { layout: computeLayout }

export type LayoutApi = typeof api
Comlink.expose(api)
