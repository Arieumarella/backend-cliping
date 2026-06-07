import { spawn } from 'child_process'
import { timeToSeconds } from './renderer.js'

function esc(p) { return p.replace(/\\/g, '/') }

/**
 * Memparsing output PySceneDetect dari stdout untuk mengekstrak daftar timecode cut.
 * Mendukung dua format output: "Comma-separated timecode list:" dan baris CSV scene list.
 *
 * @param {string} stdout - Output stdout dari proses PySceneDetect
 * @returns {string[]} - Array timecode string mentah (format HH:MM:SS.mmm)
 */
function parseSceneOutput(stdout) {
  const lines = stdout.split(/\r?\n/)

  // --- Metode 1: Cari baris "Comma-separated timecode list:" ---
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('Comma-separated timecode list:')) {
      const timecodesLine = (lines[i + 1] || '').trim()
      if (timecodesLine) {
        return timecodesLine.split(',').map((t) => t.trim()).filter(Boolean)
      }
    }
  }

  // --- Metode 2: Cari baris CSV scene yang mengandung timecode (HH:MM:SS.mmm) ---
  const timecodeRegex = /(\d{2}:\d{2}:\d{2}[.,]\d{3})/g
  const found = new Set()
  for (const line of lines) {
    // Lewati baris header dan baris kosong
    if (!line.trim() || line.startsWith('Scene') || line.startsWith('---') || line.startsWith('[')) continue
    const matches = line.match(timecodeRegex)
    if (matches) {
      for (const m of matches) {
        // Normalisasi koma ke titik untuk konsistensi
        found.add(m.replace(',', '.'))
      }
    }
  }
  if (found.size > 0) {
    return [...found]
  }

  return []
}

/**
 * Deduplikasi dan urutkan daftar cut. Cut yang terlalu berdekatan (< minInterval detik)
 * digabung ke yang paling awal untuk menghindari jitter false positive.
 *
 * @param {number[]} cuts - Array timestamp cut dalam detik
 * @param {number} minInterval - Jarak minimum antar cut (detik)
 * @returns {number[]}
 */
function deduplicateCuts(cuts, minInterval = 0.5) {
  if (cuts.length === 0) return []
  const sorted = [...cuts].sort((a, b) => a - b)
  const deduped = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - deduped[deduped.length - 1] >= minInterval) {
      deduped.push(sorted[i])
    }
  }
  return deduped
}

/**
 * Menjalankan PySceneDetect dengan metode dan threshold tertentu.
 * Mengembalikan array timestamp cut dalam detik, atau array kosong jika gagal.
 *
 * @param {string} videoPath
 * @param {string} method - 'detect-content' | 'detect-threshold' | 'detect-adaptive'
 * @param {number} threshold - Nilai threshold untuk metode deteksi
 * @param {number|null} startTime
 * @param {number|null} endTime
 * @returns {Promise<number[]>}
 */
function runSceneDetect(videoPath, method, threshold, startTime, endTime) {
  return new Promise((resolve) => {
    const args = ['-i', esc(videoPath)]

    if (startTime !== null && endTime !== null) {
      args.push('time', '--start', Number(startTime).toFixed(3), '--end', Number(endTime).toFixed(3))
    }

    args.push(method, '--threshold', String(threshold), 'list-scenes', '-n')

    const proc = spawn('scenedetect', args)

    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (d) => { stdout += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code !== 0) {
        console.warn(`[SceneDetector] ${method} (threshold=${threshold}) gagal (kode ${code}): ${stderr.trim().slice(-200)}`)
        return resolve([])
      }
      try {
        const timecodes = parseSceneOutput(stdout)
        if (timecodes.length === 0) return resolve([])
        const cuts = deduplicateCuts(
          timecodes.map((t) => timeToSeconds(t)).filter((s) => !isNaN(s) && s > 0)
        )
        resolve(cuts)
      } catch (err) {
        console.warn(`[SceneDetector] Gagal memparsing output ${method}: ${err.message}`)
        resolve([])
      }
    })

    proc.on('error', () => resolve([]))
  })
}

/**
 * Deteksi scene cut dengan strategi multi-pass yang lebih tajam:
 *   Pass 1 → detect-adaptive (threshold 3.0) — paling akurat, tidak terlalu sensitif
 *   Pass 2 → detect-content  (threshold 25)  — fallback jika adaptive tidak menghasilkan cut
 *   Pass 3 → detect-content  (threshold 15)  — fallback agresif jika content masih kosong
 *
 * Mengembalikan cut yang ditemukan pada pass pertama yang menghasilkan hasil > 0.
 *
 * @param {string} videoPath - Path absolut ke video
 * @param {number|null} startTime - Waktu mulai pencarian (detik)
 * @param {number|null} endTime - Waktu akhir pencarian (detik)
 * @returns {Promise<number[]>}
 */
export async function detectSceneCuts(videoPath, startTime = null, endTime = null) {
  const rangeLabel = (startTime !== null && endTime !== null)
    ? `${Number(startTime).toFixed(3)}s → ${Number(endTime).toFixed(3)}s`
    : 'seluruh video'

  console.log(`[SceneDetector] Memulai deteksi scene cut untuk: ${videoPath} (${rangeLabel})`)

  // Pass 1: detect-adaptive — paling presisi untuk konten umum
  let cuts = await runSceneDetect(videoPath, 'detect-adaptive', 3.0, startTime, endTime)
  if (cuts.length > 0) {
    console.log(`[SceneDetector] ✓ Pass 1 (adaptive/3.0): ${cuts.length} cut → [${cuts.map(c => c.toFixed(3)).join(', ')}]`)
    return cuts
  }

  // Pass 2: detect-content dengan threshold tajam (25) — lebih strict dari default
  cuts = await runSceneDetect(videoPath, 'detect-content', 25, startTime, endTime)
  if (cuts.length > 0) {
    console.log(`[SceneDetector] ✓ Pass 2 (content/25): ${cuts.length} cut → [${cuts.map(c => c.toFixed(3)).join(', ')}]`)
    return cuts
  }

  // Pass 3: detect-content dengan threshold lebih rendah (15) — fallback agresif
  cuts = await runSceneDetect(videoPath, 'detect-content', 15, startTime, endTime)
  if (cuts.length > 0) {
    console.log(`[SceneDetector] ✓ Pass 3 (content/15): ${cuts.length} cut → [${cuts.map(c => c.toFixed(3)).join(', ')}]`)
    return cuts
  }

  console.log(`[SceneDetector] Tidak ada scene cut terdeteksi pada semua pass untuk rentang ${rangeLabel}.`)
  return []
}
