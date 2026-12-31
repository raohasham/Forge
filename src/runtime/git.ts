import FS from '@isomorphic-git/lightning-fs'
import git from 'isomorphic-git'
import { Buffer } from 'buffer'
import type { Files } from '../model'

globalThis.Buffer = Buffer
const fs = new FS('forge-git')
async function repo(id: string) {
  const args = { fs, dir: '/' + id }
  await git.init({ ...args, defaultBranch: 'main' })
  return args
}
export async function log(id: string) {
  const args = await repo(id)
  if (!(await git.listBranches(args)).includes('main')) return []
  return (await git.log({ ...args, depth: 50 })).map(({ oid, commit }) => ({
    oid,
    message: commit.message.trim(),
    time: commit.author.timestamp * 1000,
  }))
}
export async function read(id: string, oid: string) {
  const args = await repo(id)
  const files: Files = {}
  for (const filepath of await git.listFiles({ ...args, ref: oid })) {
    files[filepath] = new TextDecoder().decode((await git.readBlob({ ...args, oid, filepath })).blob)
  }
  return files
}
// Build Git trees directly. IndexedDB stays the single working copy.
export async function commit(id: string, files: Files, message: string) {
  const args = await repo(id)
  async function tree(prefix: string): Promise<string> {
    const entries: Parameters<typeof git.writeTree>[0]['tree'] = []
    const dirs = new Set<string>()
    for (const [path, content] of Object.entries(files)) {
      if (!path.startsWith(prefix) || path.endsWith('/')) continue
      const tail = path.slice(prefix.length)
      if (tail.includes('/')) dirs.add(tail.split('/')[0])
      else
        entries.push({
          path: tail,
          mode: '100644',
          type: 'blob',
          oid: await git.writeBlob({ ...args, blob: new TextEncoder().encode(content) }),
        })
    }
    for (const path of dirs)
      entries.push({ path, type: 'tree', mode: '040000', oid: await tree(prefix + path + '/') })
    return git.writeTree({ ...args, tree: entries })
  }
  return git.commit({
    ...args,
    message,
    tree: await tree(''),
    author: { name: 'Forge', email: 'local@forge.invalid' },
  })
}
