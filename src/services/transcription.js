import { readFileSync, existsSync, unlinkSync } from 'fs'
import { spawn } from 'child_process'

const TRANSCRIPTION_TIMEOUT = parseInt(process.env.TRANSCRIPTION_TIMEOUT) || 600000

export function getAudioDuration(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath
    ])
    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (d) => { stdout += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })
    proc.on('close', (code) => {
      if (code === 0) {
        const duration = parseFloat(stdout.trim())
        if (!isNaN(duration)) resolve(duration)
        else reject(new Error('Invalid duration from ffprobe'))
      } else {
        reject(new Error(`ffprobe failed (code ${code}): ${stderr}`))
      }
    })
    proc.on('error', (err) => reject(err))
  })
}

function sliceAudio(inputPath, start, duration, outputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-y',
      '-ss', String(start),
      '-i', inputPath,
      '-t', String(duration),
      '-acodec', 'copy',
      outputPath
    ])
    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })
    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else reject(new Error(`FFmpeg audio slice failed (code ${code}): ${stderr.slice(-200)}`))
    })
    proc.on('error', (err) => reject(err))
  })
}

async function transcribeChunk(audioPath, apiKey, transcriptionEngine = 'openai') {
  const audioBuffer = readFileSync(audioPath)
  const blob = new Blob([audioBuffer], { type: 'audio/mpeg' })

  const formData = new FormData()
  formData.append('file', blob, 'audio.mp3')
  
  const isGroq = transcriptionEngine === 'groq'
  formData.append('model', isGroq ? 'whisper-large-v3' : 'whisper-1')
  formData.append('response_format', 'verbose_json')

  const endpoint = isGroq
    ? 'https://api.groq.com/openai/v1/audio/transcriptions'
    : 'https://api.openai.com/v1/audio/transcriptions'

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData,
    signal: AbortSignal.timeout(180000), // 3 minutes timeout per chunk is extremely safe
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    const engineName = isGroq ? 'Groq' : 'OpenAI'
    throw new Error(`${engineName} API error ${res.status}: ${errText}`)
  }

  return await res.json()
}

function processTranscriptionData(data) {
  const segments = data.segments || []

  for (const seg of segments) {
    if (seg.words && seg.words.length > 0) {
      seg._words = seg.words.map(w => ({ word: w.word, start: w.start, end: w.end }))
    } else {
      const words = seg.text.trim().split(/\s+/)
      const dur = (seg.end - seg.start) / words.length
      seg._words = words.map((w, i) => ({ word: w, start: seg.start + i * dur, end: seg.start + (i + 1) * dur }))
    }
  }

  const allWords = segments.flatMap(s => s._words)

  return {
    text: data.text,
    segments,
    words: allWords,
  }
}

export async function transcribeAudio(audioPath, apiKey, transcriptionEngine = 'openai') {
  let duration = 0
  try {
    duration = await getAudioDuration(audioPath)
  } catch (err) {
    console.warn(`[Transcription] Gagal mendapatkan durasi audio dengan ffprobe, mencoba transkripsi langsung: ${err.message}`)
    const data = await transcribeChunk(audioPath, apiKey, transcriptionEngine)
    return processTranscriptionData(data)
  }

  const CHUNK_SIZE_SECONDS = 600 // 10 minutes
  if (duration <= CHUNK_SIZE_SECONDS) {
    // Audio berdurasi pendek, langsung diproses tanpa chunking
    const data = await transcribeChunk(audioPath, apiKey, transcriptionEngine)
    return processTranscriptionData(data)
  }

  console.log(`[Transcription] Durasi audio (${duration.toFixed(1)}s) melebihi 10 menit. Memulai chunking...`)
  const numChunks = Math.ceil(duration / CHUNK_SIZE_SECONDS)
  const chunksData = []
  const tempFiles = []

  try {
    for (let i = 0; i < numChunks; i++) {
      const start = i * CHUNK_SIZE_SECONDS
      const chunkDuration = Math.min(CHUNK_SIZE_SECONDS, duration - start)
      const chunkPath = audioPath.replace('.mp3', `-chunk-${i}.mp3`)
      tempFiles.push(chunkPath)

      console.log(`[Transcription] Slicing chunk ${i + 1}/${numChunks} (Mulai: ${start}s, Durasi: ${chunkDuration.toFixed(1)}s)...`)
      await sliceAudio(audioPath, start, chunkDuration, chunkPath)

      console.log(`[Transcription] Mengirim transkripsi chunk ${i + 1}/${numChunks} (${transcriptionEngine})...`)
      const data = await transcribeChunk(chunkPath, apiKey, transcriptionEngine)
      chunksData.push({ data, offset: start })
    }
  } finally {
    // Bersihkan file chunk sementara
    for (const file of tempFiles) {
      try {
        if (existsSync(file)) {
          unlinkSync(file)
        }
      } catch (e) {
        console.error(`[Transcription] Gagal menghapus file sementara ${file}:`, e.message)
      }
    }
  }

  // Gabungkan hasil transkripsi
  let mergedText = ''
  const mergedSegments = []

  for (const { data, offset } of chunksData) {
    if (data.text) {
      mergedText = (mergedText + ' ' + data.text).trim()
    }

    const segments = data.segments || []
    for (const seg of segments) {
      const offsetSeg = {
        ...seg,
        start: seg.start + offset,
        end: seg.end + offset
      }
      if (seg.words) {
        offsetSeg.words = seg.words.map(w => ({
          ...w,
          start: w.start + offset,
          end: w.end + offset
        }))
      }
      mergedSegments.push(offsetSeg)
    }
  }

  return processTranscriptionData({
    text: mergedText,
    segments: mergedSegments
  })
}
