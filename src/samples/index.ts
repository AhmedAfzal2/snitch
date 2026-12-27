/** Synthetic accounts. Loaded on demand as text, exactly as a user would paste them. */
export interface Sample {
  id: string
  title: string
  load: () => Promise<string>
}

const files = import.meta.glob<string>('./*.json', { query: '?raw', import: 'default' })

const sample = (id: string, title: string): Sample => ({ id, title, load: files[`./${id}.json`] })

export const SAMPLES: Sample[] = [
  sample('company', 'Small company, mixed risks'),
  sample('enterprise', 'Big company, long hidden chain'),
  sample('assume-role', 'Assume a role to become admin'),
  sample('lambda-passrole', 'Pass an admin role to Lambda'),
  sample('multi-hop', 'Three-step chain to admin'),
  sample('blocked-by-deny', 'Escalation blocked by a deny'),
  sample('safe', 'Safe account'),
  sample('single-policy', 'Single policy document'),
]
