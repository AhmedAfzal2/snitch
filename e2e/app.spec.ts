import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

const sample = (name: string) => readFileSync(new URL(`../src/samples/${name}.json`, import.meta.url), 'utf8')
const findings = (page: Page) => page.getByRole('region', { name: 'Findings' })
const details = (page: Page) => page.getByRole('region', { name: 'Details' })
const paste = (page: Page, text: string) => page.getByRole('textbox', { name: 'Policy JSON' }).fill(text)

let foreign: string[]
let problems: string[]

test.beforeEach(async ({ page }) => {
  foreign = []
  problems = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/^(http|ws)/.test(url.protocol) && url.host !== 'localhost:4173') foreign.push(request.url())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  await page.goto('/')
})

// Policies must never leave the browser, whatever the user does.
test.afterEach(() => {
  expect(foreign).toEqual([])
  expect(problems).toEqual([])
})

test('traces a finding back to the JSON and clears it when fixed', async ({ page }) => {
  await page.getByLabel('Load a sample').selectOption('assume-role')
  await findings(page).getByRole('button', { name: /alice → DeployRole → Account admin/ }).click()

  await expect(details(page)).toContainText('sts:AssumeRole')
  await expect(page.locator('.cm-evidence').first()).toBeVisible()
  await expect(page.locator('.cm-evidence').filter({ hasText: 'AssumeDeploy' })).toHaveCount(1)
  await expect(page.locator('.react-flow__node')).not.toHaveCount(0)
  await expect(page.locator('.react-flow__edge').filter({ hasText: '1 technique' })).toHaveCount(1)

  const account = JSON.parse(sample('assume-role'))
  account.UserDetailList[0].UserPolicyList = []
  await paste(page, JSON.stringify(account, null, 2))
  await expect(findings(page)).toContainText('No escalation routes found')
})

test('jumps to a statement from the details', async ({ page }) => {
  await page.getByLabel('Load a sample').selectOption('company')
  await findings(page).getByRole('button', { name: /^Critical dev-dana → LambdaAdminRole/ }).click()
  await expect(page.locator('.cm-evidence').first()).toBeInViewport()
  await details(page).getByRole('button', { name: /ship-functions, statement 2/ }).first().click()
  await expect(page.locator('.cm-line', { hasText: 'PassAnyRole' })).toBeInViewport()
})

test('keeps the view still and the other nodes visible when a node is clicked', async ({ page }) => {
  await page.getByLabel('Load a sample').selectOption('enterprise')
  const chain = findings(page).getByRole('button', { name: /casey-contractor → ContractorPortalRole/ })
  await chain.click()
  const nodes = page.locator('.react-flow__node')
  const role = nodes.filter({ hasText: 'DataLakeReaderRole' })
  await expect(role).toBeInViewport()
  await page.waitForTimeout(800)

  const viewport = page.locator('.react-flow__viewport')
  const before = await viewport.getAttribute('style')
  const count = await nodes.count()
  await role.click()
  await expect(role.locator('.ring-2')).toBeVisible()
  await page.waitForTimeout(800)
  expect(await viewport.getAttribute('style')).toBe(before)
  expect(await nodes.count()).toBe(count)
  await expect(page.locator('.react-flow__node .opacity-40').first()).toBeVisible()

  // Choosing something outside the graph still brings it into view.
  await findings(page).getByRole('button', { name: /TagComplianceRole → Account admin/ }).first().click()
  await expect(viewport).not.toHaveAttribute('style', before!)
})

test('zooms quickly towards the pointer when pinching', async ({ page }) => {
  await page.getByLabel('Load a sample').selectOption('enterprise')
  const node = page.locator('.react-flow__node').filter({ hasText: 'TagComplianceRole' })
  await expect(node).toBeInViewport()
  await page.waitForTimeout(800)
  const before = (await node.boundingBox())!
  const pointer = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
  await page.mouse.move(pointer.x, pointer.y)
  // A pinch arrives as small wheel steps with ctrl held.
  await page.keyboard.down('Control')
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 5)
  await page.keyboard.up('Control')
  await expect.poll(async () => (await node.boundingBox())!.width / before.width).toBeCloseTo(2 ** -0.5, 1)
  const after = (await node.boundingBox())!
  expect(Math.abs(after.x + after.width / 2 - pointer.x)).toBeLessThan(3)
  expect(Math.abs(after.y + after.height / 2 - pointer.y)).toBeLessThan(3)
})

test('answers who can do something', async ({ page }) => {
  await page.getByLabel('Load a sample').selectOption('company')
  await expect(page.getByRole('status')).toHaveText('Up to date')
  await page.getByLabel('Who can').fill('s3:PutObject')
  await page.getByLabel('on', { exact: true }).fill('arn:aws:s3:::acme-staging/x')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(details(page)).toContainText('StagingRole')
  await expect(details(page)).not.toContainText('analyst-ana')

  await page.getByLabel('Who can').fill('s3:Nope')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(page.getByRole('alert')).toContainText('not a known AWS action')
  await expect(page.getByRole('alert')).toBeHidden({ timeout: 8000 })
})

test('explains broken input', async ({ page }) => {
  await paste(page, '{"UserDetailList": [}')
  await expect(page.getByRole('list', { name: 'Problems' })).toContainText('Invalid JSON')
  await expect(page.getByRole('status')).toHaveText('Needs attention')
})

test('explains the limits of a single policy', async ({ page }) => {
  await paste(page, sample('single-policy'))
  await expect(page.getByRole('list', { name: 'Problems' })).toContainText('single policy')
  await expect(findings(page)).toContainText('Holder of this policy → Account admin')
})
