import { Router } from 'express'
import { writeFileSync, existsSync, readFileSync } from 'fs'
import { COOKIES_PATH } from '../services/youtube.js'

const router = Router()

router.get('/', (_req, res) => {
  if (!existsSync(COOKIES_PATH)) {
    return res.json({ exists: false })
  }
  const size = readFileSync(COOKIES_PATH).length
  res.json({ exists: true, size })
})

router.post('/', async (req, res, next) => {
  try {
    const { content } = req.body
    if (!content || typeof content !== 'string') {
      return res.status(400).json({ error: 'Konten cookies tidak boleh kosong' })
    }

    writeFileSync(COOKIES_PATH, content.trim(), 'utf-8')
    console.log('[Cookies] Disimpan', COOKIES_PATH)

    res.json({ success: true, message: 'cookies.txt berhasil disimpan' })
  } catch (err) {
    next(err)
  }
})

export default router
