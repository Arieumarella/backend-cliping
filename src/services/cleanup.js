import cron from 'node-cron'
import { existsSync, unlinkSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { getDb } from '../db/index.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const UPLOAD_DIR = join(__dirname, '..', '..', 'uploads')

export function startCleanupJob() {
  const interval = process.env.CLEANUP_INTERVAL || '0 */6 * * *'

  cron.schedule(interval, () => {
    cleanup().catch((err) => console.error('[Cleanup] Error:', err.message))
  })

  console.log(`[Cleanup] Jadwal pembersihan: ${interval}`)
}

async function cleanup() {
  try {
    const db = getDb()

    const [oldJobs] = await db.execute(`
      SELECT id, type FROM jobs
      WHERE (status = 'complete' OR status = 'failed')
        AND updated_at < NOW() - INTERVAL 24 HOUR
    `)

    if (oldJobs.length === 0) return

    for (const job of oldJobs) {
      const [clips] = await db.execute(
        `SELECT video_path, thumbnail_path, subtitle_path FROM clips WHERE job_id = ?`,
        [job.id]
      )

      for (const clip of clips) {
        for (const p of [clip.video_path, clip.thumbnail_path, clip.subtitle_path]) {
          if (p && existsSync(p)) {
            try { unlinkSync(p) } catch {}
          }
        }
      }

      await db.execute(`DELETE FROM clips WHERE job_id = ?`, [job.id])
      await db.execute(`DELETE FROM jobs WHERE id = ?`, [job.id])
    }

    console.log(`[Cleanup] ${oldJobs.length} job lama dibersihkan`)
  } catch (err) {
    console.error('[Cleanup] Error:', err.message)
  }
}
