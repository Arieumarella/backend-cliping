import { Router } from 'express'
import axios from 'axios'
import { getDb } from '../db/index.js'
import { encrypt } from '../services/encryption.js'

const router = Router()

// ========================
// CREDENTIAL HELPERS
// ========================

async function getGoogleCreds() {
  const envId = process.env.GOOGLE_CLIENT_ID
  const envSecret = process.env.GOOGLE_CLIENT_SECRET
  if (envId && envSecret) {
    return { clientId: envId, clientSecret: envSecret, redirectUri: process.env.GOOGLE_REDIRECT_URI }
  }
  try {
    const db = getDb()
    const [rows] = await db.execute(`SELECT client_id, client_secret FROM app_credentials WHERE platform = 'google'`)
    if (rows.length > 0) {
      return { clientId: rows[0].client_id, clientSecret: rows[0].client_secret, redirectUri: `${process.env.PORT ? `http://localhost:${process.env.PORT || 3001}` : 'http://localhost:3001'}/api/auth/google/callback` }
    }
  } catch {}
  return null
}

async function getTikTokCreds() {
  const envKey = process.env.TIKTOK_CLIENT_KEY
  const envSecret = process.env.TIKTOK_CLIENT_SECRET
  if (envKey && envSecret) {
    return { clientKey: envKey, clientSecret: envSecret, redirectUri: process.env.TIKTOK_REDIRECT_URI }
  }
  try {
    const db = getDb()
    const [rows] = await db.execute(`SELECT client_id, client_secret FROM app_credentials WHERE platform = 'tiktok'`)
    if (rows.length > 0) {
      return { clientKey: rows[0].client_id, clientSecret: rows[0].client_secret, redirectUri: `${process.env.PORT ? `http://localhost:${process.env.PORT || 3001}` : 'http://localhost:3001'}/api/auth/tiktok/callback` }
    }
  } catch {}
  return null
}

// ========================
// CREDENTIAL MANAGEMENT
// ========================

router.get('/credentials-status', async (_req, res) => {
  try {
    const db = getDb()
    const [rows] = await db.execute(`SELECT platform FROM app_credentials`)
    const configured = {}
    for (const row of rows) {
      configured[row.platform] = true
    }
    res.json({
      googleConfigured: !!configured.google || !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      tiktokConfigured: !!configured.tiktok || !!(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

router.post('/credentials', async (req, res) => {
  try {
    const { platform, clientId, clientSecret } = req.body
    if (!platform || !clientId || !clientSecret) {
      return res.status(400).json({ error: 'platform, clientId, dan clientSecret wajib diisi' })
    }
    if (!['google', 'tiktok'].includes(platform)) {
      return res.status(400).json({ error: 'Platform harus google atau tiktok' })
    }

    const db = getDb()
    await db.execute(
      `INSERT INTO app_credentials (platform, client_id, client_secret)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE client_id = VALUES(client_id), client_secret = VALUES(client_secret), updated_at = NOW()`,
      [platform, clientId, clientSecret]
    )

    res.json({ success: true, message: `Kredensial ${platform} berhasil disimpan` })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ========================
// GOOGLE / YOUTUBE OAUTH
// ========================

router.get('/google', async (req, res) => {
  const creds = await getGoogleCreds()
  if (!creds) {
    return res.json({
      error: 'KREDENSIAL_BELUM_DIKONFIGURASI',
      message: 'Google Client ID dan Client Secret belum dikonfigurasi. Silakan isi di halaman Integrasi Akun.',
    })
  }

  const url =
    'https://accounts.google.com/o/oauth2/v2/auth?' +
    new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: creds.redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload',
      access_type: 'offline',
      prompt: 'consent',
    }).toString()

  res.json({ redirectUrl: url })
})

router.get('/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query
    if (!code) {
      return res.redirect('/auth/callback?platform=google&success=false&error=Kode%20otorisasi%20tidak%20ditemukan')
    }

    const creds = await getGoogleCreds()
    if (!creds) {
      return res.redirect('/auth/callback?platform=google&success=false&error=Kredensial%20Google%20tidak%20ditemukan')
    }

    const tokenRes = await axios.post('https://oauth2.googleapis.com/token', null, {
      params: {
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: creds.redirectUri,
        grant_type: 'authorization_code',
      },
      timeout: 15000,
    })

    const { refresh_token } = tokenRes.data
    if (!refresh_token) {
      return res.redirect('/auth/callback?platform=google&success=false&error=Tidak%20mendapatkan%20refresh_token')
    }

    const userSessionId = req.query.state || 'default'
    const db = getDb()
    const encrypted = encrypt(refresh_token)

    await db.execute(
      `INSERT INTO user_tokens (user_session_id, google_refresh_token)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE google_refresh_token = VALUES(google_refresh_token), updated_at = NOW()`,
      [userSessionId, encrypted]
    )

    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/auth/callback?platform=google&success=true`)
  } catch (err) {
    console.error('[Auth Google] Error:', err.response?.data || err.message)
    res.redirect(`/auth/callback?platform=google&success=false&error=${encodeURIComponent(err.message)}`)
  }
})

// ========================
// TIKTOK OAUTH
// ========================

router.get('/tiktok', async (req, res) => {
  const creds = await getTikTokCreds()
  if (!creds) {
    return res.json({
      error: 'KREDENSIAL_BELUM_DIKONFIGURASI',
      message: 'TikTok Client Key dan Client Secret belum dikonfigurasi. Silakan isi di halaman Integrasi Akun.',
    })
  }

  const url =
    'https://www.tiktok.com/v2/auth/authorize/?' +
    new URLSearchParams({
      client_key: creds.clientKey,
      redirect_uri: creds.redirectUri,
      response_type: 'code',
      scope: 'video.upload,video.publish',
    }).toString()

  res.json({ redirectUrl: url })
})

router.get('/tiktok/callback', async (req, res) => {
  try {
    const { code, state } = req.query
    if (!code) {
      return res.redirect('/auth/callback?platform=tiktok&success=false&error=Kode%20otorisasi%20tidak%20ditemukan')
    }

    const creds = await getTikTokCreds()
    if (!creds) {
      return res.redirect('/auth/callback?platform=tiktok&success=false&error=Kredensial%20TikTok%20tidak%20ditemukan')
    }

    const tokenRes = await axios.post(
      'https://open.tiktokapis.com/v2/oauth/token/',
      null,
      {
        params: {
          client_key: creds.clientKey,
          client_secret: creds.clientSecret,
          code,
          redirect_uri: creds.redirectUri,
          grant_type: 'authorization_code',
        },
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cache-Control': 'no-cache',
        },
        timeout: 15000,
      }
    )

    const { refresh_token } = tokenRes.data
    if (!refresh_token) {
      return res.redirect('/auth/callback?platform=tiktok&success=false&error=Tidak%20mendapatkan%20refresh_token')
    }

    const userSessionId = state || 'default'
    const db = getDb()
    const encrypted = encrypt(refresh_token)

    await db.execute(
      `INSERT INTO user_tokens (user_session_id, tiktok_refresh_token)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE tiktok_refresh_token = VALUES(tiktok_refresh_token), updated_at = NOW()`,
      [userSessionId, encrypted]
    )

    res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/auth/callback?platform=tiktok&success=true`)
  } catch (err) {
    console.error('[Auth TikTok] Error:', err.response?.data || err.message)
    res.redirect(`/auth/callback?platform=tiktok&success=false&error=${encodeURIComponent(err.message)}`)
  }
})

// ========================
// CHECK AUTH STATUS
// ========================

router.get('/status', async (req, res) => {
  try {
    const userSessionId = req.query.session || 'default'
    const db = getDb()
    const [rows] = await db.execute(
      `SELECT google_refresh_token IS NOT NULL as google_linked,
              tiktok_refresh_token IS NOT NULL as tiktok_linked
       FROM user_tokens WHERE user_session_id = ?`,
      [userSessionId]
    )

    if (rows.length === 0) {
      return res.json({ googleLinked: false, tiktokLinked: false })
    }

    res.json({
      googleLinked: !!rows[0].google_linked,
      tiktokLinked: !!rows[0].tiktok_linked,
    })
  } catch (err) {
    console.error('[Auth Status] Error:', err.message)
    res.status(500).json({ error: err.message })
  }
})

export default router
