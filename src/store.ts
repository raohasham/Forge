import { openDB, type DBSchema } from 'idb'
import type { Workspace } from './model'
import { starter } from './templates'

export interface Snapshot {
  id: string
  label: string
  time: number
  workspace: Workspace
}
interface ForgeDB extends DBSchema {
  projects: { key: string; value: Workspace }
  snapshots: { key: string; value: Snapshot; indexes: { project: string } }
}
const storage = () =>
  openDB<ForgeDB>('forge-v1', 1, {
    upgrade(db) {
      db.createObjectStore('projects', { keyPath: 'id' })
      db.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('project', 'workspace.id')
    },
  })
let connection: ReturnType<typeof storage>
const db = () => (connection ??= storage())
export async function load() {
  const tx = (await db()).transaction('projects', 'readwrite')
  const projects = await tx.store.getAll()
  let initial = false
  if (!projects.length) {
    const w = starter()
    await tx.store.add(w)
    projects.push(w)
    initial = true
  }
  await tx.done
  const current = projects.find((p) => p.id === localStorage.getItem('current')) ?? projects[0]
  initial = initial || sessionStorage.getItem('start') === current.id
  sessionStorage.removeItem('start')
  return { current, initial, projects: projects.map(({ id, name }) => ({ id, name })) }
}
export async function getProject(id: string) {
  const w = await (await db()).get('projects', id)
  if (!w) throw Error('Workspace unavailable. Reload Forge.')
  return w
}
export async function save(w: Workspace) {
  const tx = (await db()).transaction('projects', 'readwrite')
  const existing = await tx.store.get(w.id)
  if (existing && existing.revision !== w.revision)
    throw Error('Another tab saved changes. Export your work before reloading.')
  const next = { ...w, revision: w.revision + 1 }
  await tx.store.put(next)
  await tx.done
  return next.revision
}
export async function snapshots(id: string) {
  return (await (await db()).getAllFromIndex('snapshots', 'project', id)).sort((a, b) => b.time - a.time)
}
export async function capture(workspace: Workspace, label: string) {
  const tx = (await db()).transaction('snapshots', 'readwrite')
  const items = await tx.store.index('project').getAll(workspace.id)
  const oldest = items.sort((a, b) => b.time - a.time).slice(19)
  for (const item of oldest) await tx.store.delete(item.id)
  await tx.store.add({ workspace, label, time: Date.now(), id: crypto.randomUUID() })
  await tx.done
}
