import { ProviderRegistry } from '../core/provider'
import { awsProvider } from './aws'

/** Add new clouds here. */
export const registry = new ProviderRegistry([awsProvider])
