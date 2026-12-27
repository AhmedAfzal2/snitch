import { parse, printParseErrorCode, type ParseError } from 'jsonc-parser'
import type { Diagnostic } from './model'
import type { OpenResult, ProviderRegistry } from './provider'

const STRICT_JSON = { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false }

/** Splits "PropertyNameExpected" into "Property name expected". */
function describe(error: ParseError): string {
  const words = printParseErrorCode(error.error).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function openText(text: string, registry: ProviderRegistry): OpenResult {
  const errors: ParseError[] = []
  const json: unknown = parse(text, errors, STRICT_JSON)
  if (errors.length > 0) {
    const diagnostics = errors.map(
      (error): Diagnostic => ({
        severity: 'error',
        message: `Invalid JSON: ${describe(error)}`,
        range: { from: error.offset, to: error.offset + error.length },
      }),
    )
    return { ok: false, diagnostics }
  }
  const provider = registry.find(json)
  if (!provider) {
    return {
      ok: false,
      diagnostics: [
        {
          severity: 'error',
          message: `Unrecognized input. Supported: ${registry.names.join(', ')}. For AWS, paste the output of "aws iam get-account-authorization-details" or a single policy document.`,
          path: [],
        },
      ],
    }
  }
  return provider.open(json)
}
