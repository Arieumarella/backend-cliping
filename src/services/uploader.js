import { readFileSync, statSync, existsSync } from 'fs'
import axios from 'axios'
import { getDb } from '../db/index.js'
import { decrypt } from './encryption.js'

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const TIKTOK_TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/'
const TIKTOK_UPLOAD_URL = 'https://open.tiktokapis.com/v2/video/upload/'
const TIKTOK_PUBLISH_URL = 'https://open.tiktokapis.com/v2/video/publish/'

// --- In-memory progress store ---
const progressStore = new Map()

function getProgressKey(clipId, platform) {
  return `${clipId}_${platform}`
}

export function getUploadProgress(clipId) {
  const yt = progressStore.get(getProgressKey(clipId, 'youtube'))
  const tt = progressStore.get(getProgressKey(clipId, 'tiktok'))
  return {
    youtube: yt || { phase: '', percent: 0, status: 'idle' },
    tiktok: tt || { phase: '', percent: 0, status: 'idle' },
  }
}

function setProgress(clipId, platform, data) {
  progressStore.set(getProgressKey(clipId, platform), data)
}

function clearProgress(clipId, platform) {
  progressStore.delete(getProgressKey(clipId, platform))
}

// --- Credential helpers ---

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

async function getStoredTokens(userSessionId) {
  const db = getDb()
  const [rows] = await db.execute(
    `SELECT google_refresh_token, tiktok_refresh_token FROM user_tokens WHERE user_session_id = ?`,
    [userSessionId]
  )
  if (rows.length === 0) return { googleRefreshToken: null, tiktokRefreshToken: null }
  const row = rows[0]
  return {
    googleRefreshToken: row.google_refresh_token ? decrypt(row.google_refresh_token) : null,
    tiktokRefreshToken: row.tiktok_refresh_token ? decrypt(row.tiktok_refresh_token) : null,
  }
}

async function refreshGoogleAccessToken(refreshToken) {
  const creds = await getGoogleCreds()
  if (!creds) throw new Error('Kredensial Google (Client ID / Secret) belum dikonfigurasi')
  const res = await axios.post(GOOGLE_TOKEN_URL, null, {
    params: {
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    },
    timeout: 15000,
  })
  return res.data.access_token
}

async function refreshTikTokAccessToken(refreshToken) {
  const creds = await getTikTokCreds()
  if (!creds) throw new Error('Kredensial TikTok (Client Key / Secret) belum dikonfigurasi')
  const res = await axios.post(TIKTOK_TOKEN_URL, null, {
    params: {
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
    timeout: 15000,
  })
  return res.data.access_token
}

// ============================================================
//  YOUTUBE UPLOAD
// ============================================================

export async function uploadToYouTube(clipId, userSessionId, privacyStatus = 'public', customCaption = null) {
  const db = getDb()

  setProgress(clipId, 'youtube', { phase: 'Memeriksa data klip...', percent: 0, status: 'processing' })

  const [clipRows] = await db.execute(
    `SELECT video_path, thumbnail_path, youtube_title, youtube_description FROM clips WHERE id = ?`,
    [clipId]
  )
  if (clipRows.length === 0) throw new Error('Klip tidak ditemukan')

  const clip = clipRows[0]
  if (!clip.video_path) throw new Error('File video klip tidak ditemukan')

  await db.execute(
    `UPDATE clips SET youtube_upload_status = 'processing' WHERE id = ?`,
    [clipId]
  )

  try {
    setProgress(clipId, 'youtube', { phase: 'Mendapatkan token akses...', percent: 5, status: 'processing' })

    const { googleRefreshToken } = await getStoredTokens(userSessionId)
    if (!googleRefreshToken) throw new Error('Akun YouTube belum ditautkan')

    const accessToken = await refreshGoogleAccessToken(googleRefreshToken)

    const title = customCaption || clip.youtube_title || 'Video Pendek #Shorts'
    const description = clip.youtube_description || ''

    setProgress(clipId, 'youtube', { phase: 'Membaca file video...', percent: 10, status: 'processing' })

    const fileBuffer = readFileSync(clip.video_path)
    const fileSize = fileBuffer.length

    const boundary = `----WebKitFormBoundary${Math.random().toString(36).slice(2, 10)}`
    const metadata = JSON.stringify({
      snippet: { title: `${title} #Shorts`, description },
      status: { privacyStatus, selfDeclaredMadeForKids: false },
    })

    let body = ''
    body += `--${boundary}\r\n`
    body += 'Content-Type: application/json; charset=UTF-8\r\n'
    body += `Content-Disposition: form-data; name="metadata"\r\n\r\n`
    body += `${metadata}\r\n`
    body += `--${boundary}\r\n`
    body += 'Content-Type: video/mp4\r\n'
    body += `Content-Disposition: form-data; name="media"\r\n\r\n`

    const bodyBuffer = Buffer.concat([
      Buffer.from(body, 'utf-8'),
      fileBuffer,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf-8'),
    ])

    setProgress(clipId, 'youtube', { phase: 'Mengunggah video ke YouTube...', percent: 15, status: 'processing' })

    const uploadRes = await axios.post(
      'https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=multipart',
      bodyBuffer,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary="${boundary}"`,
          'Content-Length': String(bodyBuffer.length),
        },
        timeout: 300000,
        onUploadProgress: (e) => {
          if (e.total) {
            const pct = Math.min(85, Math.round((e.loaded / e.total) * 70) + 15)
            setProgress(clipId, 'youtube', { phase: 'Mengunggah video ke YouTube...', percent: pct, status: 'processing' })
          }
        },
      }
    )

    const videoId = uploadRes.data.id
    setProgress(clipId, 'youtube', { phase: 'Mengunggah thumbnail...', percent: 90, status: 'processing' })

    // Upload thumbnail
    let thumbUploaded = false
    if (clip.thumbnail_path && existsSync(clip.thumbnail_path)) {
      try {
        const thumbBuffer = readFileSync(clip.thumbnail_path)
        const thumbSize = thumbBuffer.length
        console.log(`[Uploader] Mengupload thumbnail (${thumbSize} bytes) untuk video ${videoId} dari ${clip.thumbnail_path}`)

        await axios.post(
          `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}&uploadType=media`,
          thumbBuffer,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'image/jpeg',
              'Content-Length': String(thumbSize),
            },
            timeout: 30000,
          }
        )
        thumbUploaded = true
        console.log(`[Uploader] Thumbnail berhasil diupload untuk video ${videoId}`)
      } catch (thumbErr) {
        const thumbErrMsg = thumbErr.response?.data?.error?.message || thumbErr.message
        console.error(`[Uploader] Gagal upload thumbnail untuk video ${videoId}: ${thumbErrMsg}`)
        if (thumbErr.response) {
          console.error(`[Uploader] Detail error thumbnail:`, JSON.stringify(thumbErr.response.data))
        }
      }
    } else {
      console.log(`[Uploader] Thumbnail tidak ditemukan atau path null: ${clip.thumbnail_path}`)
    }

    setProgress(clipId, 'youtube', { phase: 'Finalisasi...', percent: 98, status: 'processing' })

    await db.execute(
      `UPDATE clips SET youtube_upload_status = 'success', youtube_video_id_callback = ? WHERE id = ?`,
      [videoId, clipId]
    )

    setProgress(clipId, 'youtube', { phase: 'Selesai', percent: 100, status: 'success' })
    setTimeout(() => clearProgress(clipId, 'youtube'), 60000)

    return { platform: 'youtube', videoId, url: `https://www.youtube.com/shorts/${videoId}` }
  } catch (err) {
    const errMsg = err.response?.data?.error?.message || err.message
    await db.execute(
      `UPDATE clips SET youtube_upload_status = 'failed' WHERE id = ?`,
      [clipId]
    )
    setProgress(clipId, 'youtube', { phase: `Gagal: ${errMsg}`, percent: 0, status: 'failed' })
    setTimeout(() => clearProgress(clipId, 'youtube'), 60000)
    throw new Error(`YouTube upload gagal: ${errMsg}`)
  }
}

// ============================================================
//  TIKTOK UPLOAD
// ============================================================

export async function uploadToTikTok(clipId, userSessionId, privacyStatus = 'public', customCaption = null) {
  const db = getDb()

  setProgress(clipId, 'tiktok', { phase: 'Memeriksa data klip...', percent: 0, status: 'processing' })

  const [clipRows] = await db.execute(
    `SELECT video_path, tiktok_caption FROM clips WHERE id = ?`,
    [clipId]
  )
  if (clipRows.length === 0) throw new Error('Klip tidak ditemukan')

  const clip = clipRows[0]
  if (!clip.video_path) throw new Error('File video klip tidak ditemukan')

  await db.execute(
    `UPDATE clips SET tiktok_upload_status = 'processing' WHERE id = ?`,
    [clipId]
  )

  try {
    setProgress(clipId, 'tiktok', { phase: 'Mendapatkan token akses...', percent: 5, status: 'processing' })

    const { tiktokRefreshToken } = await getStoredTokens(userSessionId)
    if (!tiktokRefreshToken) throw new Error('Akun TikTok belum ditautkan')

    const accessToken = await refreshTikTokAccessToken(tiktokRefreshToken)
    const caption = customCaption || clip.tiktok_caption || ''

    setProgress(clipId, 'tiktok', { phase: 'Inisialisasi upload...', percent: 10, status: 'processing' })

    const initRes = await axios.post(
      `${TIKTOK_UPLOAD_URL}init/`,
      { source: 'FILE_UPLOAD' },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    )

    const { upload_url, publish_id } = initRes.data.data

    setProgress(clipId, 'tiktok', { phase: 'Mengunggah video...', percent: 20, status: 'processing' })

    const fileBuffer = readFileSync(clip.video_path)

    await axios.put(upload_url, fileBuffer, {
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': String(fileBuffer.length),
      },
      timeout: 300000,
      onUploadProgress: (e) => {
        if (e.total) {
          const pct = Math.min(85, Math.round((e.loaded / e.total) * 65) + 20)
          setProgress(clipId, 'tiktok', { phase: 'Mengunggah video...', percent: pct, status: 'processing' })
        }
      },
    })

    setProgress(clipId, 'tiktok', { phase: 'Mempublikasikan video...', percent: 90, status: 'processing' })

    const publishRes = await axios.post(
      `${TIKTOK_PUBLISH_URL}publish/`,
      { publish_id, privacy_level: privacyStatus === 'private' ? 'PRIVATE' : 'PUBLIC', title: caption },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    )

    const videoId = publishRes.data.data?.video_id || publish_id

    await db.execute(
      `UPDATE clips SET tiktok_upload_status = 'success', tiktok_video_id_callback = ? WHERE id = ?`,
      [videoId, clipId]
    )

    setProgress(clipId, 'tiktok', { phase: 'Selesai', percent: 100, status: 'success' })
    setTimeout(() => clearProgress(clipId, 'tiktok'), 60000)

    return { platform: 'tiktok', videoId }
  } catch (err) {
    const errMsg = err.response?.data?.error?.message || err.response?.data?.message || err.message
    await db.execute(
      `UPDATE clips SET tiktok_upload_status = 'failed' WHERE id = ?`,
      [clipId]
    )
    setProgress(clipId, 'tiktok', { phase: `Gagal: ${errMsg}`, percent: 0, status: 'failed' })
    setTimeout(() => clearProgress(clipId, 'tiktok'), 60000)
    throw new Error(`TikTok upload gagal: ${errMsg}`)
  }
}
