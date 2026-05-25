import { readFileSync } from 'fs'

export async function transcribeAudio(audioPath, apiKey) {
  const audioBuffer = readFileSync(audioPath)
  const blob = new Blob([audioBuffer], { type: 'audio/mpeg' })

  const formData = new FormData()
  formData.append('file', blob, 'audio.mp3')
  formData.append('model', 'whisper-large-v3-turbo')
  formData.append('response_format', 'verbose_json')

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData,
    signal: AbortSignal.timeout(120000),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Groq API error ${res.status}: ${errText}`)
  }

  const data = await res.json()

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
