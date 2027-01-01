import BackupWorker from './backup.worker?worker'
import type { Workspace } from '../model'

export function backup(input: File): Promise<Workspace>
export function backup(input: Workspace): Promise<Blob>
export async function backup(input: Workspace | File) {
  const worker = new BackupWorker()
  let timeout: number | undefined
  try {
    return await new Promise<Workspace | Blob>((resolve, reject) => {
      timeout = window.setTimeout(() => reject(Error('ZIP operation timed out.')), 30_000)
      worker.onerror = () => reject(Error('The ZIP worker failed. Please try again.'))
      worker.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error))
        else resolve(data.value)
      }
      worker.postMessage(input)
    })
  } finally {
    clearTimeout(timeout)
    worker.terminate()
  }
}
