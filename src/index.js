import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { execSync } from 'child_process'
import { initDb } from './db/index.js'
import { startCleanupJob } from './services/cleanup.js'
import processRouter from './routes/process.js'
import jobsRouter from './routes/jobs.js'
import testKeyRouter from './routes/testKey.js'
import cookiesRouter from './routes/cookies.js'
import authRouter from './routes/auth.js'
import publishRouter from './routes/publish.js'

const PORT = parseInt(process.env.PORT) || 3001

function checkDependency(name, cmd) {
  try {
    const arg = cmd === 'ffmpeg' ? '-version' : '--version'
    execSync(`${cmd} ${arg}`, { stdio: 'ignore', timeout: 5000 })
    return true
  } catch {
    return false
  }
}

async function main() {
  console.log('[Check] Memeriksa dependensi sistem...')

  const ffmpegOk = checkDependency('ffmpeg', 'ffmpeg')
  const ytdlpOk = checkDependency('yt-dlp', 'yt-dlp')

  if (!ffmpegOk) console.warn('[WARN] FFmpeg tidak ditemukan. Install: winget install FFmpeg')
  else console.log('[OK] FFmpeg tersedia')

  if (!ytdlpOk) console.warn('[WARN] yt-dlp tidak ditemukan. Install: winget install yt-dlp')
  else console.log('[OK] yt-dlp tersedia')

  await initDb()
  console.log('[DB] Database siap')

  const app = express()

  app.use(cors())
  app.use(express.json())

  app.use('/api/cookies', cookiesRouter)
  app.use('/api/test-key', testKeyRouter)
  app.use('/api/process', processRouter)
  app.use('/api/jobs', jobsRouter)
  app.use('/api/auth', authRouter)
  app.use('/api/publish', publishRouter)

  app.use((err, _req, res, _next) => {
    console.error('[Error]', err)
    res.status(500).json({ error: err.message || 'Terjadi kesalahan server' })
  })

  startCleanupJob()

  app.listen(PORT, () => {
    console.log(`[Server] Berjalan di http://localhost:${PORT}`)
    console.log(`[Server] Endpoints:`)
    console.log(`  POST /api/process/youtube`)
    console.log(`  POST /api/process/upload`)
    console.log(`  GET  /api/jobs/:id/status`)
    console.log(`  GET  /api/jobs/:id/result`)
    console.log(`  GET  /api/jobs/:id/download/:clip`)
    console.log(`  GET  /api/jobs/:id/thumbnail/:clip`)
    console.log(`  GET  /api/cookies`)
    console.log(`  POST /api/cookies`)
    console.log(`  POST /api/test-key/openai`)
    console.log(`  POST /api/test-key/deepseek`)
    console.log(`  GET  /api/auth/google`)
    console.log(`  GET  /api/auth/google/callback`)
    console.log(`  GET  /api/auth/tiktok`)
    console.log(`  GET  /api/auth/tiktok/callback`)
    console.log(`  GET  /api/auth/status`)
    console.log(`  POST /api/publish/share`)
    console.log(`  GET  /api/publish/status/:clipId`)
    console.log(`  GET  /api/publish/progress/:clipId`)
    console.log(`  GET  /api/publish/history`)
  })
}

main().catch((err) => {
  console.error('[Fatal]', err)
  process.exit(1)
})
