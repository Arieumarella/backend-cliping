import { Router } from 'express'

const router = Router()

router.post('/openai', async (req, res) => {
  const apiKey = req.headers['x-openai-api-key']
  if (!apiKey) {
    return res.status(400).json({ valid: false, error: 'API key tidak ditemukan di header' })
  }

  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    })

    res.json({ valid: response.ok })
  } catch {
    res.json({ valid: false, error: 'Gagal terhubung ke OpenAI' })
  }
})

router.post('/deepseek', async (req, res) => {
  const apiKey = req.headers['x-deepseek-api-key']
  if (!apiKey) {
    return res.status(400).json({ valid: false, error: 'API key tidak ditemukan di header' })
  }

  try {
    const response = await fetch('https://api.deepseek.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    })

    res.json({ valid: response.ok })
  } catch {
    res.json({ valid: false, error: 'Gagal terhubung ke DeepSeek' })
  }
})

router.post('/groq', async (req, res) => {
  const apiKey = req.headers['x-groq-api-key']
  if (!apiKey) {
    return res.status(400).json({ valid: false, error: 'API key tidak ditemukan di header' })
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    })

    res.json({ valid: response.ok })
  } catch {
    res.json({ valid: false, error: 'Gagal terhubung ke Groq' })
  }
})

router.post('/google-tts', async (req, res) => {
  const apiKey = req.headers['x-google-tts-api-key']
  if (!apiKey) {
    return res.status(400).json({ valid: false, error: 'API key tidak ditemukan di header' })
  }

  try {
    const response = await fetch(`https://texttospeech.googleapis.com/v1/voices?key=${apiKey}`, {
      signal: AbortSignal.timeout(10000),
    })

    res.json({ valid: response.ok })
  } catch {
    res.json({ valid: false, error: 'Gagal terhubung ke Google TTS' })
  }
})

export default router
