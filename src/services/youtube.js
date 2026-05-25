import { spawn } from 'child_process'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { existsSync, readdirSync } from 'fs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const RAW_DIR = join(__dirname, '..', '..', 'uploads', 'raw_videos')
const COOKIES_PATH = join(__dirname, '..', '..', 'cookies.txt')

function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('yt-dlp', args)

    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (d) => { stdout += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(stdout.trim())
      else reject({ code, stderr: stderr.slice(-300) })
    })

    proc.on('error', () => reject({ code: -1, stderr: 'yt-dlp tidak ditemukan' }))
  })
}

const COOKIE_ATTEMPTS = [
  () => existsSync(COOKIES_PATH) ? ['--cookies', COOKIES_PATH] : null,
  () => ['--cookies-from-browser', 'firefox'],
  () => ['--cookies-from-browser', 'chrome'],
  () => ['--cookies-from-browser', 'edge'],
  () => ['--cookies-from-browser', 'brave'],
  () => [],
]

const EXTENSIONS = ['.mp4', '.webm', '.mkv', '.mov', '.avi']

function findVideo(jobId) {
  try {
    const files = readdirSync(RAW_DIR)
    for (const file of files) {
      if (file.startsWith(jobId)) return join(RAW_DIR, file)
    }
  } catch {}
  for (const ext of EXTENSIONS) {
    const p = join(RAW_DIR, `${jobId}${ext}`)
    if (existsSync(p)) return p
  }
  return null
}

export async function downloadYoutube(url, jobId) {
  const outputPath = join(RAW_DIR, `${jobId}.%(ext)s`)
  const baseArgs = ['--no-playlist', '--no-warnings']
  const format = ['-f', 'bestvideo[height<=1080]+bestaudio/best[height<=1080]']

  for (const getArgs of COOKIE_ATTEMPTS) {
    const cookies = getArgs()
    if (cookies === null) continue
    try {
      await runYtDlp([
        ...format, ...baseArgs, ...cookies, '-o', outputPath, url,
      ])
      const found = findVideo(jobId)
      if (found) return found
    } catch (err) {
      const msg = err.stderr || ''
      const isDpapi = msg.includes('DPAPI')
      const isAuth = /Sign in|cookies for the authentication/.test(msg)
      if (isDpapi || isAuth || cookies.length === 0) continue
      throw new Error(`yt-dlp gagal (kode ${err.code}): ${err.stderr}`)
    }
  }

  throw new Error(
    'Video ini membutuhkan login YouTube. ' +
    'Ekspor cookies YouTube dari browser (ekstensi "Get cookies.txt"), ' +
    'login ke YouTube, lalu upload file .txt-nya lewat tombol API di pojok kanan atas.'
  )
}

export { COOKIES_PATH }
