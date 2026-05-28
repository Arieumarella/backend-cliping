import { spawn } from 'child_process'
import { timeToSeconds } from './renderer.js'

function esc(p) { return p.replace(/\\/g, '/') }

/**
 * Runs PySceneDetect CLI on the given video and returns an array of scene cut timestamps (in seconds).
 * Returns an empty array if PySceneDetect is not installed, fails, or finds no cuts.
 * 
 * @param {string} videoPath - Absolute path to the video file
 * @param {number|null} startTime - Optional start time in seconds
 * @param {number|null} endTime - Optional end time in seconds
 * @returns {Promise<number[]>} - Array of scene cut timestamps in seconds
 */
export function detectSceneCuts(videoPath, startTime = null, endTime = null) {
  return new Promise((resolve) => {
    const args = ['-i', esc(videoPath)]

    if (startTime !== null && endTime !== null) {
      // Pastikan ada desimal (.000) agar dikenal sebagai detik, bukan frame oleh PySceneDetect
      const startSec = Number(startTime).toFixed(3)
      const endSec = Number(endTime).toFixed(3)
      args.push('time', '--start', startSec, '--end', endSec)
      console.log(`[SceneDetector] Menjalankan PySceneDetect untuk: ${videoPath} (rentang waktu: ${startSec}s s/d ${endSec}s)...`)
    } else {
      console.log(`[SceneDetector] Menjalankan PySceneDetect untuk seluruh video: ${videoPath}...`)
    }

    args.push('detect-content', 'list-scenes', '-n')

    const proc = spawn('scenedetect', args)

    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (d) => { stdout += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code !== 0) {
        console.warn(`[SceneDetector] PySceneDetect gagal (kode keluar ${code}). Error: ${stderr.trim()}`)
        return resolve([])
      }

      try {
        const lines = stdout.split(/\r?\n/)
        let timecodesLine = ''
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].includes('Comma-separated timecode list:')) {
            if (i + 1 < lines.length) {
              timecodesLine = lines[i + 1].trim()
            }
            break
          }
        }

        if (!timecodesLine) {
          console.log('[SceneDetector] Tidak ada cut adegan yang terdeteksi atau di-parsing.')
          return resolve([])
        }

        const timecodes = timecodesLine
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)

        const cuts = timecodes.map((t) => timeToSeconds(t))
        console.log(`[SceneDetector] Berhasil mendeteksi ${cuts.length} cut adegan: ${cuts.map(c => c.toFixed(3)).join(', ')}`)
        resolve(cuts)
      } catch (err) {
        console.warn(`[SceneDetector] Gagal memparsing output PySceneDetect: ${err.message}`)
        resolve([])
      }
    })

    proc.on('error', (err) => {
      console.warn(`[SceneDetector] Gagal mengeksekusi perintah scenedetect: ${err.message}. Pastikan PySceneDetect terinstal dan terdaftar di PATH.`)
      resolve([])
    })
  })
}
