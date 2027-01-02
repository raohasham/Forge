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
  await expect.poll(() => p.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  // A newly installed worker must handle lazy chunks even before the first reload.
  await btn(p, 'Pair editing').click()
  await expect(btn(p, 'Share with another tab')).toBeVisible()
  await btn(p, 'Close dialog').click()
  await btn(p, 'Source control').click()
  await expect(p.getByLabel('Commit message')).toBeVisible()
  await btn(p, 'Explorer').click()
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

test('typing follows file creation, Quick Open, rename and repeated search', async ({ page: p }) => {
  const editor = p.getByLabel('Code editor', { exact: true }).first()
  const dialog = p.locator('dialog input')
  async function quickOpen(name: string) {
    await p.keyboard.press('Control+p')
    await dialog.fill(name)
    await p.keyboard.press('Enter')
    await expect(p.locator('.filetab.current')).toHaveText(name)
    await expect(editor).toBeFocused()
  }
  await btn(p, 'New file').click()
  await dialog.fill('notes/work.txt')
  await p.keyboard.press('Enter')
  await expect(editor).toBeFocused()
  await p.keyboard.type('First draft')
  await quickOpen('App.tsx')
  await p.locator('.row button[title="notes/"]').click()
  await quickOpen('work.txt')
  await p.keyboard.type(' edited')
  await p.locator('.row.selected').click({ button: 'right' })
  await btn(p, 'Rename or move').click()
  await dialog.fill('notes/final.txt')
  await p.keyboard.press('Enter')
  await expect(editor).toBeFocused()
  await p.keyboard.press('Control+Shift+f')
  const search = p.getByPlaceholder('Find in files')
  await expect(search).toBeFocused()
  await p.keyboard.type('First draft')
  await p.locator('.result').first().click()
  await expect(editor).toBeFocused()
  await p.keyboard.press('Control+Shift+f')
  await expect(search).toBeFocused()
  await p.keyboard.type('edited')
  await expect(search).toHaveValue('edited')
  await expect(p.locator('.result').first()).toContainText('notes/final.txt:1')
  await p.keyboard.press('Control+s')
  await expect(p.locator('.local')).toContainText('Saved locally')
  await p.reload()
  await expect(p.locator('.filetab.current')).toHaveText('final.txt')
  await p.locator('.xterm-screen').click()
  await p.keyboard.type('cat notes/final.txt')
  await p.keyboard.press('Enter')
  await expect(terminal(p)).toContainText('First draft edited')
})

const million = ('123456789'.repeat(11) + '\n').repeat(10000)
async function loadZip(p: Page, name: string, buffer: Buffer) {
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: name + '.zip', mimeType: 'application/zip', buffer })
  await expect(btn(p, name)).toBeVisible()
  await expect(p.locator('.monaco-editor').first()).toBeVisible()
}
async function download(p: Page, action: string, name: string) {
  const event = p.waitForEvent('download')
  await btn(p, action).click()
  const file = await event
  expect(file.suggestedFilename()).toBe(name)
  return readFile(await file.path())
}
async function prepend(p: Page, text: string) {
  await p
    .locator('.monaco-editor')
    .first()
    .click({ position: { x: 110, y: 22 } })
  await p.keyboard.press('Control+Home')
  await p.keyboard.insertText(text)
  await p.keyboard.press('Control+s')
}
test('a one-character overflow survives reload, file creation, recovery and a ZIP round trip', async ({
  page: p,
}) => {
  await loadZip(p, 'boundary', Buffer.from(zipSync({ 'large.txt': strToU8(million) })))
  await expect(p.locator('.recovery')).toHaveCount(0)
  await prepend(p, 'X')
  await expect(p.locator('.recovery')).toContainText('large.txt exceeds')
  await expect(p.locator('.local')).toHaveText('Draft saved locally')
  await p.reload()
  await expect(p.locator('.recovery')).toContainText('ZIP export paused')
  await btn(p, 'boundary').click()
  await btn(p, 'Export ZIP').click()
  const raw = await download(p, 'Download affected file', 'large.txt')
  expect(raw.toString() === 'X' + million).toBe(true)
  await btn(p, 'New file').click()
  await p.locator('dialog input').fill('other.txt')
  await btn(p, 'Create').click()
  await expect(p.locator('.filetab.current')).toHaveText('other.txt')
  await btn(p, 'Recover draft').click()
  await btn(p, 'Open affected file').click()
  await expect(p.locator('.filetab.current')).toHaveText('large.txt')
  await p.keyboard.press('Control+Home')
  await p.keyboard.press('Delete')
  await p.keyboard.press('Control+s')
  await expect(p.locator('.recovery')).toHaveCount(0)
  await expect(p.locator('.local')).toHaveText('Saved locally')
  await btn(p, 'boundary').click()
  const zip = await download(p, 'Export ZIP', 'boundary.zip')
  const files = unzipSync(zip)
  expect(Buffer.from(files['large.txt']).toString() === million).toBe(true)
  expect(files['other.txt']).toHaveLength(0)
  await loadZip(p, 'restored', zip)
  await expect(p.locator('.row button[title="other.txt"]')).toBeVisible()
  await expect(p.locator('.recovery')).toHaveCount(0)
})

test('an older oversized save can be recovered even when another file is active', async ({
  page: p,
}) => {
  // Seed the exact legacy IndexedDB shape without going through the new editor.
  await p.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('forge-v1')
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('projects', 'readwrite')
          const store = tx.objectStore('projects')
          const read = store.getAll()
          read.onsuccess = () => {
            const w = read.result[0]
            w.files['legacy.txt'] = 'L' + ('123456789'.repeat(11) + '\n').repeat(10000)
            store.put(w)
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
        request.onerror = () => reject(request.error)
      }),
  )
  await p.reload()
  await expect(p.locator('.local')).toHaveText('Draft saved locally')
  await expect(p.locator('.recovery')).toContainText('legacy.txt')
  await btn(p, 'Recover draft').click()
  const raw = await download(p, 'Download affected file', 'legacy.txt')
  expect(raw.toString() === 'L' + million).toBe(true)
  await btn(p, 'Recover draft').click()
  await btn(p, 'Open affected file').click()
  await expect(p.locator('.filetab.current')).toHaveText('legacy.txt')
  await typeCode(p, 'recovered')
  await p.reload()
  await expect(p.locator('.recovery')).toHaveCount(0)
  await expect(p.locator('.view-lines').first()).toContainText('recovered')
})

test('a stale tab can download all unsaved text over the workspace limit', async ({
  page: p,
  context,
}) => {
  const files: Record<string, Uint8Array> = { 'notes.txt': strToU8('') }
  for (let i = 0; i < 5; i++) files[i + '.txt'] = strToU8(million)
  await loadZip(p, 'full', Buffer.from(zipSync(files)))
  const stale = await context.newPage()
  await stale.goto('/')
  await expect(stale.locator('.filetab.current')).toHaveText('notes.txt')
  await expect(stale.locator('.monaco-editor').first()).toBeVisible()
  await p.locator('.row button[title="1.txt"]').click()
  await expect(p.locator('.local')).toHaveText('Saved locally')
  await prepend(stale, 'unsaved')
  await expect(stale.locator('.toast')).toContainText('Another tab saved changes')
  await expect(stale.locator('.recovery')).toContainText('Workspace exceeds 5 million')
  await btn(stale, 'Recover draft').click()
  const raw = await download(stale, 'Download all files as JSON', 'full-files.json')
  const saved = JSON.parse(raw.toString())
  expect(saved['notes.txt']).toBe('unsaved')
  expect(saved['4.txt'] === million).toBe(true)
  await stale.close()
  await p.reload()
  await expect(p.locator('.filetab.current')).toHaveText('1.txt')
  await expect(p.locator('.recovery')).toHaveCount(0)
})

test('Quick Open moves through matches and resets the selection on a new filter', async ({
  page: p,
}) => {
  await p.keyboard.press('Control+p')
  const query = p.getByRole('dialog').locator('input')
  await query.fill('.tsx')
  await query.press('ArrowDown')
  await expect(p.locator('dialog [aria-current]')).toHaveText('src/main.tsx')
  await query.press('ArrowDown')
  await query.press('Enter')
  await expect(p.locator('.filetab.current')).toHaveText('Planet.tsx')
  await p.keyboard.press('Control+p')
  await query.press('ArrowUp')
  await query.fill('App.tsx')
  await query.press('Enter')
  await expect(p.locator('.filetab.current')).toHaveText('App.tsx')
})

test('Database can browse saved and restored tables without running the open SQL file', async ({
  page: p,
}) => {
  await btn(p, 'orbit').click()
  await btn(p, 'New workspace').click()
  await p.locator('dialog select').selectOption('SQLite')
  await p.locator('dialog input').fill('Notebook')
  await btn(p, 'Create workspace').click()
  await expect(btn(p, 'Notebook')).toBeVisible()
  await btn(p, 'Run').click()
  const saturn = p.getByRole('cell', { name: 'Saturn' })
  await expect(saturn).toBeVisible()
  await btn(p, 'Database').click()
  await btn(p, 'New SQL file').click()
  await expect(p.locator('dialog input')).toHaveValue('query-2.sql')
  await btn(p, 'Create').click()
  await expect(p.locator('.filetab.current')).toHaveText('query-2.sql')
  await typeCode(p, 'DROP TABLE planets;')
  await p.reload()
  await btn(p, 'Database').click()
  const table = btn(p, 'planets · table')
  await table.click()
  await expect(saturn).toBeVisible()
  await expect(p.locator('.filetab.current')).toHaveText('query-2.sql')
  await btn(p, 'History').click()
  await btn(p, 'Save snapshot').click()
  await p.locator('dialog input').fill('Planets intact')
  await p.getByRole('dialog').getByRole('button', { name: 'Save snapshot' }).click()
  await expect(p.getByText('Planets intact')).toBeVisible()
  await btn(p, 'Run').click()
  await btn(p, 'Database').click()
  await expect(p.getByText('No tables or views yet.')).toBeVisible()
  await btn(p, 'History').click()
  await p.getByText('Planets intact').click()
  await btn(p, 'Restore').click()
  await expect(p.locator('.row.selected')).toContainText('query-2.sql')
  await btn(p, 'Database').click()
  await table.click()
  await expect(saturn).toBeVisible()
})

test('a pair edits one draft concurrently, applies it explicitly and can restore the original', async ({
  page: p,
  context,
}) => {
  test.setTimeout(120000)
  const guest = await context.newPage()
  guest.on('pageerror', (e) => {
    throw e
  })
  await guest.goto('/')
  await btn(p, 'Pair editing').click()
  await btn(p, 'Share with another tab').click()
  const code = await p.getByLabel('Invitation', { exact: true }).inputValue()
  expect(code).toMatch(/^forge-tab-/)
  await btn(guest, 'Pair editing').click()
  await guest.getByLabel('Paste invitation').fill(code)
  await btn(guest, 'Join session').click()
  for (const page of [p, guest]) {
    await expect(page.locator('.pairLine .connected')).toHaveText('Connected')
    await expect(page.locator('.pairLine strong')).toHaveText('App.tsx')
    await expect(page.locator('.sharedEditor .monaco-editor')).toBeVisible()
  }
  await expect(btn(guest, 'Apply to file')).toHaveCount(0)
  await guest
    .locator('.sharedEditor .monaco-editor')
    .first()
    .click({ position: { x: 121, y: 21 } })
  await guest.keyboard.press('Control+a')
  const source = 'export default () => <h1>Paired</h1>'
  await guest.keyboard.insertText(source)
  await expect(p.locator('.sharedEditor .view-lines')).toContainText('Paired')
  await p
    .locator('.sharedEditor .monaco-editor')
    .first()
    .click({ position: { x: 121, y: 21 } })
  await p.keyboard.press('Control+Home')
  await guest.keyboard.press('Control+End')
  await Promise.all([p.keyboard.insertText('/*host*/'), guest.keyboard.insertText('/*guest*/')])
  const final = '/*host*/' + source + '/*guest*/'
  for (const page of [guest, p]) {
    await expect(page.locator('.sharedEditor .view-lines')).toContainText('/*host*/')
    await expect(page.locator('.sharedEditor .view-lines')).toContainText('/*guest*/')
    expect((await download(page, 'Download draft', 'App.tsx')).toString()).toBe(final)
  }
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
  await btn(p, 'Apply to file').click()
  await expect(guest.getByText('Disconnected', { exact: true })).toBeVisible()
  await guest.close()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.locator('.preview iframe')).toHaveCount(0)
  await p.reload()
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Paired')
  await btn(p, 'History').click()
  await p.getByText('Before pair editing src/App.tsx').click()
  await btn(p, 'Restore').click()
  await expect(p.locator('.row.selected')).toContainText('App.tsx')
  await btn(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
})

test('pairing rejects an invalid invitation and leaves the local file alone', async ({ page: p }) => {
  await btn(p, 'Pair editing').click()
  await p.getByLabel('Paste invitation').fill('incomplete')
  await btn(p, 'Join session').click()
  await expect(p.locator('.pair [role=alert]')).toContainText('complete Forge invitation')
  await btn(p, 'Close dialog').click()
  await expect(p.locator('.filetab.current')).toHaveText('App.tsx')
  await expect(preview(p).locator('h1')).toHaveText('Saturn')
})

test('direct WebRTC pairing between separate browser profiles transfers only the selected file', async ({
  page: host,
  browser,
}) => {
  test.setTimeout(120000)
  const text = '\uFEFFhello\r\nfrom Forge'
  await loadZip(
    host,
    'private',
    Buffer.from(zipSync({ 'shared.txt': strToU8(text), 'other.txt': strToU8('Private note') })),
  )
  await btn(host, 'Pair editing').click()
  await btn(host, 'Share with another device').click()
  const invitation = host.getByLabel('Invitation', { exact: true })
  const unavailable = host.locator('.pair [role=alert]')
  await expect(invitation.or(unavailable)).toBeVisible()
  if (await unavailable.isVisible()) {
    await expect(unavailable).toContainText('no direct network route')
    await expect(btn(host, 'Share with another tab')).toBeVisible()
    test.skip(true, 'No WebRTC candidates in this browser')
  }
  const guest = await browser.newPage()
  try {
    guest.on('pageerror', (err) => {
      throw err
    })
    await guest.goto('/')
    await expect(preview(guest).locator('h1')).toHaveText('Saturn')
    await btn(guest, 'Pair editing').click()
    await guest.getByLabel('Paste invitation').fill(await invitation.inputValue())
    await btn(guest, 'Join session').click()
    const reply = await guest.getByLabel('Reply', { exact: true }).inputValue()
    await host.getByLabel('Partner reply').fill(reply)
    await btn(host, 'Connect').click()
    await expect(guest.locator('.pairLine .connected')).toHaveText('Connected')
    await expect(guest.locator('.pairLine strong')).toHaveText('shared.txt')
    await expect(guest.locator('.sharedEditor .view-lines')).toContainText('hello')
    await guest
      .locator('.sharedEditor .monaco-editor')
      .first()
      .click({ position: { x: 110, y: 21 } })
    await guest.keyboard.press('Control+End')
    await guest.keyboard.insertText(' 🪐')
    await expect(host.locator('.sharedEditor .view-lines')).toContainText('🪐')
    expect((await download(host, 'Download draft', 'shared.txt')).toString()).toBe(text + ' 🪐')
    await btn(host, 'Apply to file').click()
    await expect(host.getByRole('dialog')).toHaveCount(0)
    await expect(guest.getByText('Disconnected', { exact: true })).toBeVisible()
    expect((await download(guest, 'Download draft', 'shared.txt')).toString()).toBe(text + ' 🪐')
    await btn(guest, 'Close dialog').click()
    await expect(btn(guest, 'orbit')).toBeVisible()
    await expect(guest.locator('.row').filter({ hasText: /other\.txt|shared\.txt/ })).toHaveCount(0)
    await expect(preview(guest).locator('h1')).toHaveText('Saturn')
  } finally {
    await guest.close()
  }
})
