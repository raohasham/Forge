import { strToU8, zipSync, unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const preview = (p: Page) => p.frameLocator('iframe[title="Project preview"]')
const terminal = (p: Page) => p.locator('.xterm-rows')
async function typeCode(p: Page, code: string) {
  await p
    .locator('.monaco-editor')
    .first()
    .click({ position: { x: 110, y: 22 } })
  await p.keyboard.press('Control+a')
  await p.keyboard.insertText(code)
  await p.keyboard.press('Control+s')
  await expect(p.locator('.local')).toContainText('Saved locally')
}
async function add(p: Page, path: string, code: string) {
  await btn(p, 'New file').click()
  await p.getByRole('dialog').locator('input').fill(path)
  await btn(p, 'Create').click()
  await expect(p.locator('.filetab.current')).toHaveText(path.split('/').at(-1)!)
  await typeCode(p, code)
}
test.beforeEach(async ({ page: p }) => {
  p.on('pageerror', (err) => {
    throw err
  })
  await p.goto('/')
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
})
test('runs the real preview, rebuilds after edits, catches syntax errors and recovers', async ({
  page: p,
}) => {
  const isolated = await preview(p)
    .locator('body')
    .evaluate(() => {
      try {
        return !window.parent.document
      } catch (error) {
        return error instanceof DOMException && error.name === 'SecurityError'
      }
    })
  expect(isolated).toBe(true)
  await preview(p).getByLabel('Next planet').click()
  await expect(preview(p).locator('h1')).toHaveText('Uranus')
  await typeCode(p, 'export default function App(){return <h1>New preview</h1>}')
  await expect(preview(p).locator('h1')).toHaveText('New preview')
  await typeCode(p, 'export default ! ! ;')
  await expect(p.locator('.problem')).toBeVisible()
  await typeCode(p, 'export default function App(){console.log("local log");return <h1>Fixed</h1>}')
  await expect(preview(p).locator('h1')).toHaveText('Fixed')
  await expect(p.locator('.problem')).toHaveCount(0)
  await p.getByRole('button', { name: /^Console/ }).click()
  await expect(p.locator('.output')).toContainText('local log')
  await p.reload()
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Fixed')
})
test('runs Python in a worker, captures output and cancels a runaway script', async ({ page: p }) => {
  await add(p, 'main.py', 'print(6 * 7)')
  await btn(p, 'Run').click()
  await expect(terminal(p)).toContainText('42')
  await expect(terminal(p)).toContainText('Finished')
  await typeCode(p, 'while True: pass')
  await btn(p, 'Run').click()
  await btn(p, 'Stop').click()
  await expect(btn(p, 'Run')).toBeVisible()
})
test('SQLite survives reload and failed statements leave saved data intact', async ({ page: p }) => {
  await add(p, 'demo.sql', 'CREATE TABLE t(i); INSERT INTO t VALUES (123); SELECT * FROM t')
  await btn(p, 'Run').click()
  await expect(p.getByRole('cell')).toHaveText('123')
  await typeCode(p, 'DELETE FROM t; SELECT bad FROM t')
  await btn(p, 'Run').click()
  await expect(terminal(p)).toContainText('no such column')
  await typeCode(p, 'SELECT * FROM t')
  await p.reload()
  await btn(p, 'Run').click()
  await expect(p.getByRole('cell')).toHaveText('123')
})
test('saves, reads and restores actual Git commits', async ({ page: p }) => {
  await btn(p, 'Source control').click()
  await p.getByLabel('Commit message').fill('First version')
  await btn(p, 'Commit all to main').click()
  await expect(p.getByText('First version')).toBeVisible()
  await typeCode(p, 'export default () => <h1>Changed</h1>')
  await expect(p.getByText('1 change')).toBeVisible()
  await btn(p, 'Compare src/App.tsx').click()
  await expect(p.locator('.diff .monaco-diff-editor')).toBeVisible()
  await btn(p, 'Close dialog').click()
  await p.reload()
  await btn(p, 'Source control').click()
  await p.getByText('First version').click()
  await btn(p, 'Restore').click()
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
})
test('offline reload can compile the workspace and run Python without a server', async ({
  page: p,
  context,
}) => {
  await p.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await p.reload()
  await expect(p.getByText('Offline', { exact: true })).toBeVisible()
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
  await typeCode(p, 'export default () => <h1>Rebuilt offline</h1>')
  await expect(preview(p).locator('h1')).toHaveText('Rebuilt offline')
  await add(p, 'offline.py', 'print("offline ok")')
  await btn(p, 'Run').click()
  await expect(terminal(p)).toContainText('offline ok')
})
test('deletion creates a recovery snapshot and search opens the restored file', async ({ page: p }) => {
  await add(p, 'path/notes.md', 'Recoverable text')
  await p.locator('.row.selected').click({ button: 'right' })
  await btn(p, 'Delete').click()
  await btn(p, 'Delete').click()
  await expect(p.locator('.row').getByText('notes.md')).toHaveCount(0)
  await btn(p, 'History').click()
  await p.getByText('Before deleting path/notes.md').click()
  await btn(p, 'Restore').click()
  await btn(p, 'Search').click()
  await p.getByPlaceholder('Find in files').fill('Recoverable')
  await p.locator('.result').click()
  await expect(p.locator('.filetab.current')).toHaveText('notes.md')
})
test('blocks stale writes from a second tab', async ({ page: p, context }) => {
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.locator('.filetab.current')).toHaveText('App.tsx')
  await typeCode(p, 'export default () => <h1>First tab</h1>')
  await other.locator('.filetab').getByText('styles.css').click()
  await expect(other.locator('.toast')).toContainText('Another tab saved changes')
  await other.close()
  await p.reload()
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('First tab')
})
test('exports and imports a fresh copy without executing imported code on open', async ({ page: p }) => {
  await btn(p, 'orbit').click()
  const download = p.waitForEvent('download')
  await btn(p, 'Export ZIP').click()
  const file = await download
  await p.locator('input[type=file]').setInputFiles({
    name: 'copy.zip',
    mimeType: 'application/zip',
    buffer: await readFile(await file.path()),
  })
  await expect(btn(p, 'copy')).toBeVisible()
  await expect(p.locator('.preview iframe')).toHaveCount(0)
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
})
test('opens the built-in JavaScript template and shows a narrow preview', async ({ page: p }) => {
  await btn(p, 'orbit').click()
  await btn(p, 'New workspace').click()
  await p.locator('dialog select').selectOption({ label: 'HTML + JavaScript' })
  await btn(p, 'Create workspace').click()
  await expect(btn(p, 'my-project')).toBeVisible()
  await expect(preview(p).locator('h1')).toHaveText('Hello, Forge!')
  await p.setViewportSize({ width: 390, height: 844 })
  await btn(p, 'Close preview').click()
  await btn(p, 'Explorer').click()
  await p.locator('.row').getByText('style.css').click()
  await expect(p.locator('.filetab.current')).toHaveText('style.css')
  await btn(p, 'Toggle preview').click()
  await expect(preview(p).locator('h1')).toHaveText('Hello, Forge!')
})
test('WebContainer starts Node.js and serves an HTTP response on the same device', async ({
  page: p,
}) => {
  test.skip(!process.env.TEST_NODE, 'Requires WebContainer network and browser support')
  await btn(p, 'Run options').click()
  await btn(p, 'Start Node.js shell').click()
  await expect(p.getByTitle('Pull Node.js files into workspace')).toBeVisible({ timeout: 30000 })
  await p.locator('.xterm-screen').click()
  await p.keyboard.type(
    "node -e \"require('node:http').createServer((req,res)=>res.end('Hello Node')).listen(3000)\"",
  )
  await p.keyboard.press('Enter')
  await btn(p, 'HTTP response').click()
  await expect(p.locator('dialog pre')).toHaveText('Hello Node')
})

test('a slash cannot delete a file from the rename dialog', async ({ page: p }) => {
  const source = p.locator('.row button[title="src/App.tsx"]')
  await source.click({ button: 'right' })
  await btn(p, 'Rename or move').click()
  await p.getByRole('dialog').locator('input').fill('/')
  await btn(p, 'Rename').click()
  await expect(p.locator('.toast')).toContainText('Enter a path')
  await expect(source).toBeVisible()
  await p.reload()
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
})

test('a source BOM survives importing, editing, Git restore and ZIP export', async ({ page: p }) => {
  const path = 'hello.txt'
  await p.locator('input[type=file]').setInputFiles({
    name: 'source.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ [path]: strToU8('\uFEFFHello') })),
  })
  await expect(btn(p, 'source')).toBeVisible()
  await typeCode(p, 'Changed')
  await btn(p, 'Source control').click()
  await p.getByLabel('Commit message').fill('BOM checkpoint')
  await btn(p, 'Commit all to main').click()
  await expect(p.getByText('BOM checkpoint')).toBeVisible()
  await typeCode(p, 'Overwritten')
  await p.getByText('BOM checkpoint').click()
  await btn(p, 'Restore').click()
  await expect(p.locator('.row.selected')).toContainText(path)
  await btn(p, 'source').click()
  const download = p.waitForEvent('download')
  await btn(p, 'Export ZIP').click()
  const files = unzipSync(await readFile(await (await download).path()))
  expect(Array.from(files[path])).toEqual(Array.from(strToU8('\uFEFFChanged')))
})
test('rejects a damaged database and round trips a real SQLite backup', async ({ page: p }) => {
  const upload = (name: string, bytes: Uint8Array) =>
    p.locator('input[type=file]').setInputFiles({
      name,
      mimeType: 'application/zip',
      buffer: Buffer.from(bytes),
    })
  await upload('bad.zip', zipSync({ '.forge-db.sqlite': strToU8('SQLite format 3\0damaged') }))
  await expect(p.locator('.toast')).toContainText('Invalid database')
  await expect(btn(p, 'orbit')).toBeVisible()
  await add(
    p,
    'query.sql',
    'CREATE TABLE sample(i); INSERT INTO sample VALUES (589); SELECT * FROM sample',
  )
  await btn(p, 'Run').click()
  await expect(p.getByRole('cell')).toHaveText('589')
  await typeCode(p, 'SELECT * FROM sample')
  await btn(p, 'orbit').click()
  const download = p.waitForEvent('download')
  await btn(p, 'Export ZIP').click()
  const archive = await readFile(await (await download).path())
  await upload('restored.zip', archive)
  await expect(btn(p, 'restored')).toBeVisible()
  await p.locator('.row button[title="query.sql"]').click()
  await btn(p, 'Run').click()
  await expect(p.getByRole('cell')).toHaveText('589')
})
