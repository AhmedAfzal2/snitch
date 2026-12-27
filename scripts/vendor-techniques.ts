/**
 * Regenerates metadata.json from Datadog's pathfinding.cloud (Apache-2.0).
 * Usage: npm run vendor:techniques
 */
import { writeFile } from 'node:fs/promises'
import { parse } from 'yaml'
import { RULES } from '../src/providers/aws/escalation/rules.ts'

const COMMIT = 'f1155e64c81dda60a3f5f3c0aac1e41633a30cd6'
const BASE = `https://raw.githubusercontent.com/DataDog/pathfinding.cloud/${COMMIT}`
const OUT = new URL('../src/providers/aws/escalation/', import.meta.url)

async function get(path: string): Promise<string> {
  const response = await fetch(`${BASE}/${path}`)
  if (!response.ok) throw new Error(`${response.status} for ${path}`)
  return response.text()
}

const entries = await Promise.all(
  RULES.map(async ({ id }) => {
    const service = id.replace(/-\d+$/, '')
    const data = parse(await get(`data/paths/aws/${service}/${id}.yaml`))
    return [
      id,
      {
        id,
        name: data.name,
        description: data.description.trim(),
        recommendation: data.recommendation.trim(),
        references: [
          { title: 'pathfinding.cloud', url: `https://github.com/DataDog/pathfinding.cloud/blob/${COMMIT}/data/paths/aws/${service}/${id}.yaml` },
          ...(data.references ?? []).map(({ title, url }: { title: string; url: string }) => ({ title, url })),
        ],
      },
    ]
  }),
)
await writeFile(new URL('metadata.json', OUT), JSON.stringify(Object.fromEntries(entries), null, 2) + '\n')
await writeFile(new URL('metadata.LICENSE', OUT), `metadata.json is adapted from https://github.com/DataDog/pathfinding.cloud\nat commit ${COMMIT}. Only selected entries and fields are included.\n\n${await get('LICENSE')}`)
console.log(`Wrote ${entries.length} techniques`)
