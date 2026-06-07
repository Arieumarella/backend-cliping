import { writeFileSync } from 'fs'
import { EdgeTTS } from 'edge-tts-universal'

/**
 * Generate Speech (Voice Over) file from text.
 * @param {string} text - Text to synthesize.
 * @param {string} engine - Engine to use ('edge', 'openai', 'google').
 * @param {object} keys - Object containing API keys { openaiKey, googleTtsKey }.
 * @param {string} outputPath - Path to save the resulting .mp3 file.
 */
export async function generateSpeech(text, engine = 'edge', gender = 'male', keys = {}, outputPath) {
  const isFemale = gender === 'female'

  if (engine === 'openai') {
    const openaiKey = keys.openaiKey
    if (!openaiKey) {
      throw new Error('API Key OpenAI tidak ditemukan. Harap isi di pengaturan API.')
    }

    const voice = isFemale ? 'nova' : 'alloy' // 'nova' (female), 'alloy' (male/neutral)

    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: text,
        voice: voice,
      }),
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      throw new Error(`OpenAI TTS API error ${response.status}: ${errText}`)
    }

    const arrayBuffer = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    writeFileSync(outputPath, buffer)
    return outputPath

  } else if (engine === 'google') {
    const googleTtsKey = keys.googleTtsKey
    if (!googleTtsKey) {
      throw new Error('API Key Google TTS tidak ditemukan. Harap isi di pengaturan API.')
    }

    const voiceName = isFemale ? 'id-ID-Wavenet-D' : 'id-ID-Wavenet-B' // D is Female, B is Male

    const response = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${googleTtsKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        input: { text },
        voice: {
          languageCode: 'id-ID',
          name: voiceName,
        },
        audioConfig: {
          audioEncoding: 'MP3',
        },
      }),
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      throw new Error(`Google Cloud TTS API error ${response.status}: ${errText}`)
    }

    const json = await response.json()
    if (!json.audioContent) {
      throw new Error('Google Cloud TTS tidak mengembalikan audioContent.')
    }

    const buffer = Buffer.from(json.audioContent, 'base64')
    writeFileSync(outputPath, buffer)
    return outputPath

  } else {
    // Default: 'edge'
    const voiceName = isFemale ? 'id-ID-GadisNeural' : 'id-ID-ArdiNeural' // Gadis is Female, Ardi is Male
    const tts = new EdgeTTS(text, voiceName)
    const result = await tts.synthesize()
    const arrayBuffer = await result.audio.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    writeFileSync(outputPath, buffer)
    return outputPath
  }
}
