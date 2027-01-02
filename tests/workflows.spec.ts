import { expect, test, type Page } from '@playwright/test'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { readFile } from 'node:fs/promises'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const preview = (p: Page) => p.frameLocator('iframe[title="Project preview"]')
const project = (p: Page) => p.locator('header .project')

async function upload(p: Page, name: string, files: Record<string, string>) {
  const archive = zipSync(
    Object.fromEntries(Object.entries(files).map(([key, value]) => [key, strToU8(value)])),
  )
  await p.locator('input[type=file]').setInputFiles({
    name: name + '.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(archive),
  })
  await expect(project(p)).toHaveText(name)
  await expect(p.locator('.preview iframe')).toHaveCount(0)
}
async function command(p: Page, value: string) {
  await button(p, 'Terminal').click()
  await p.locator('.xterm-screen').click()
  await p.keyboard.type(value)
  await p.keyboard.press('Enter')
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (err) => {
    throw err
  })
  await page.goto('/')
  await expect(preview(page).locator('h1')).toHaveText('Saturn')
})

test('import a wrapped website, navigate pages offline, refresh and export the original paths', async ({
  page: p,
  context,
}) => {
  const files = {
    'cart-main/': '',
    'cart-main/README.md': 'Run the shop',
    'cart-main/index.html':
      '<link rel="stylesheet" href="./main.css?v=2"><h1>Cart</h1><img alt="Shop" src="./logo%20mark.svg"><a href="./docs/">Guide</a><script type="module" src="/src/main.js"></script>',
    'cart-main/main.css': 'h1{color:#002aff}',
    'cart-main/logo mark.svg':
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="24" height="16" /></svg>',
    'cart-main/src/main.js':
      'import {total} from "./total.js"; document.querySelector("h1").textContent="Cart: "+total',
    'cart-main/src/total.js': 'export const total=54',
    'cart-main/docs/index.html':
      '<h1>Loading</h1><a href="/">Shop</a><script type="module">import {total} from "../src/total.js";document.querySelector("h1").textContent="Guide "+total</script>',
  }
  await upload(p, 'cart-main', files)
  await expect(p.locator('.filetab.current')).toHaveText('README.md')
  await expect.poll(() => p.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await button(p, 'Run').click()
  const frame = preview(p)
  await expect(frame.locator('h1')).toHaveText('Cart: 54')
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(0, 42, 255)')
  await expect
    .poll(() => frame.getByAltText('Shop').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(24)
  await frame.getByRole('link', { name: 'Guide' }).click()
  await expect(frame.locator('h1')).toHaveText('Guide 54')
  await expect(p.locator('.address')).toContainText('cart-main/docs/index.html')
  await button(p, 'Refresh preview').click()
  await expect(button(p, 'Run')).toBeVisible()
  await expect(frame.locator('h1')).toHaveText('Guide 54')
  await frame.getByRole('link', { name: 'Shop' }).click()
  await expect(frame.locator('h1')).toHaveText('Cart: 54')
  await p.locator('.row [title="cart-main/docs/index.html"]').click()
  await button(p, 'Run').click()
  await expect(frame.locator('h1')).toHaveText('Guide 54')
  await project(p).click()
  const event = p.waitForEvent('download')
  await button(p, 'Export ZIP').click()
  const result = unzipSync(await readFile(await (await event).path()))
  expect(Object.keys(result).sort()).toEqual(Object.keys(files).sort())
  for (const [name, value] of Object.entries(files))
    expect(Buffer.from(result[name]).toString()).toBe(value)
})

test('run a TypeScript utility from a web project, refresh it and return to the app', async ({
  page: p,
}) => {
  await upload(p, 'shop', {
    'index.html': '<h1>Shop</h1><script>console.log("Web project")</script>',
    'tools/sum.ts': 'import {price} from "./prices";console.log("Total",price * 3)',
    'tools/prices.ts': 'export const price:number=17',
  })
  await button(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Shop')
  await command(p, 'run tools/sum.ts')
  await expect(p.locator('.output')).toHaveText('Total 51')
  await expect(p.locator('.address')).toContainText('/tools/sum.ts')
  await expect(preview(p).locator('h1')).toHaveCount(0)
  await button(p, 'Refresh preview').click()
  await expect(button(p, 'Run')).toBeVisible()
  await expect(p.locator('.output')).toHaveText('Total 51')
  await expect(p.locator('.problem')).toHaveCount(0)
  await p.locator('.row [title="tools/sum.ts"]').click()
  await button(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('Shop')
  await button(p, 'Run options').click()
  await button(p, 'Run active file').click()
  await expect(p.locator('.output')).toHaveText('Total 51')
})

test('a Python script uses its sibling helper and reads workspace data', async ({ page: p }) => {
  await upload(p, 'reports', {
    'tools/report.py':
      'import sys, prices\nfrom pathlib import Path\nprint("Total",prices.amount(int(Path("quantity.txt").read_text())))\nprint(sys.argv[0] == __file__)',
    'tools/prices.py': 'def amount(n): return n * 22',
    'prices.py': 'def amount(n): return 0',
    'quantity.txt': '4',
  })
  await button(p, 'Run').click()
  const terminal = p.locator('.xterm-rows')
  await expect(terminal).toContainText('Total 88')
  await expect(terminal).toContainText('True')
  await expect(terminal).toContainText('Finished')
})

test('tabs keep separate projects on reload while a new tab opens the most recent project', async ({
  page: p,
  context,
}) => {
  const original = await context.newPage()
  await original.goto('/')
  await expect(project(original)).toHaveText('orbit')
  await upload(p, 'coursework', { 'index.html': '<h1>My notebook</h1>' })
  await original.reload()
  await expect(project(original)).toHaveText('orbit')
  await expect(original.locator('.filetab.current')).toHaveText('App.tsx')
  await original.close()
  await p.reload()
  await expect(project(p)).toHaveText('coursework')
  const recent = await context.newPage()
  await recent.goto('/')
  await expect(project(recent)).toHaveText('coursework')
  await recent.close()
  await button(p, 'Run').click()
  await expect(preview(p).locator('h1')).toHaveText('My notebook')
})
