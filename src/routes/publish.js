import { Router } from 'express'
import { getDb } from '../db/index.js'
import { uploadToYouTube, uploadToTikTok, getUploadProgress } from '../services/uploader.js'

const router = Router()

router.post('/share', async (req, res) => {
  try {
    const { clipId, platform, privacyStatus, customCaption } = req.body
    const openaiKey = req.headers['x-openai-api-key']
    const deepseekKey = req.headers['x-deepseek-api-key']

    if (!clipId) {
      return res.status(400).json({ error: 'clipId wajib diisi' })
    }

    const db = getDb()
    const [clipRows] = await db.execute(
      `SELECT c.*, j.type as job_type FROM clips c JOIN jobs j ON c.job_id = j.id WHERE c.id = ?`,
      [clipId]
    )

    if (clipRows.length === 0) {
      return res.status(404).json({ error: 'Klip tidak ditemukan' })
    }

    const clip = clipRows[0]

    if (!clip.video_path) {
      return res.status(400).json({ error: 'File video klip belum tersedia' })
    }

    const userSessionId = req.query.session || 'default'
    const privacy = ['public', 'unlisted', 'private'].includes(privacyStatus) ? privacyStatus : 'public'

    const results = []

    if (platform === 'youtube' || platform === 'all') {
      // Cegah double upload: jika sedang processing atau sudah success, tolak
      if (clip.youtube_upload_status === 'processing') {
        return res.status(400).json({ error: 'Video sedang dalam proses upload ke YouTube' })
      }
      if (clip.youtube_upload_status === 'success') {
        return res.status(400).json({ error: 'Video sudah berhasil diupload ke YouTube sebelumnya' })
      }

      await db.execute(
        `UPDATE clips SET youtube_upload_status = 'processing' WHERE id = ?`,
        [clipId]
      )
      uploadToYouTube(clipId, userSessionId, privacy, customCaption)
        .then((result) => {
          console.log(`[Publish] YouTube sukses untuk clip ${clipId}:`, result)
        })
        .catch((err) => {
          console.error(`[Publish] YouTube gagal untuk clip ${clipId}:`, err.message)
        })
      results.push({ platform: 'youtube', status: 'processing' })
    }

    if (platform === 'tiktok' || platform === 'all') {
      if (clip.tiktok_upload_status === 'processing') {
        return res.status(400).json({ error: 'Video sedang dalam proses upload ke TikTok' })
      }
      if (clip.tiktok_upload_status === 'success') {
        return res.status(400).json({ error: 'Video sudah berhasil diupload ke TikTok sebelumnya' })
      }

      await db.execute(
        `UPDATE clips SET tiktok_upload_status = 'processing' WHERE id = ?`,
        [clipId]
      )
      uploadToTikTok(clipId, userSessionId, privacy, customCaption)
        .then((result) => {
          console.log(`[Publish] TikTok sukses untuk clip ${clipId}:`, result)
        })
        .catch((err) => {
          console.error(`[Publish] TikTok gagal untuk clip ${clipId}:`, err.message)
        })
      results.push({ platform: 'tiktok', status: 'processing' })
    }

    res.json({
      success: true,
      message: 'Proses pengunggahan klip ke platform target berhasil masuk antrean server.',
      uploadLog: results,
    })
  } catch (err) {
    console.error('[Publish] Error:', err.message)
    res.status(500).json({ error: err.message || 'Terjadi kesalahan saat memproses publish' })
  }
})

// Progress upload realtime
router.get('/progress/:clipId', (req, res) => {
  const { clipId } = req.params
  res.json(getUploadProgress(parseInt(clipId)))
})

// Riwayat semua upload
router.get('/history', async (req, res) => {
  try {
    const db = getDb()
    const [rows] = await db.execute(`
      SELECT
        c.id, c.clip_index, c.start_time, c.end_time, c.headline,
        c.video_path, c.thumbnail_path,
        c.youtube_upload_status, c.tiktok_upload_status,
        c.youtube_video_id_callback, c.tiktok_video_id_callback,
        c.created_at,
        j.id as job_id, j.type as job_type, j.status as job_status
      FROM clips c
      JOIN jobs j ON c.job_id = j.id
      WHERE c.youtube_upload_status != 'idle' OR c.tiktok_upload_status != 'idle'
      ORDER BY c.created_at DESC
    `)

    const history = rows.map((row) => ({
      id: row.id,
      jobId: row.job_id,
      clipIndex: row.clip_index,
      headline: row.headline,
      startTime: row.start_time,
      endTime: row.end_time,
      createdAt: row.created_at,
      youtube: {
        status: row.youtube_upload_status,
        videoId: row.youtube_video_id_callback,
        url: row.youtube_video_id_callback
          ? `https://www.youtube.com/shorts/${row.youtube_video_id_callback}`
          : null,
      },
      tiktok: {
        status: row.tiktok_upload_status,
        videoId: row.tiktok_video_id_callback,
      },
    }))

    res.json({ history })
  } catch (err) {
    console.error('[Publish History] Error:', err.message)
    res.status(500).json({ error: err.message })
  }
})

// Check upload status for a clip
router.get('/status/:clipId', async (req, res) => {
  try {
    const { clipId } = req.params
    const db = getDb()
    const [rows] = await db.execute(
      `SELECT youtube_upload_status, tiktok_upload_status,
              youtube_video_id_callback, tiktok_video_id_callback
       FROM clips WHERE id = ?`,
      [clipId]
    )

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Klip tidak ditemukan' })
    }

    res.json({
      youtube: {
        status: rows[0].youtube_upload_status,
        videoId: rows[0].youtube_video_id_callback,
        url: rows[0].youtube_video_id_callback
          ? `https://www.youtube.com/shorts/${rows[0].youtube_video_id_callback}`
          : null,
      },
      tiktok: {
        status: rows[0].tiktok_upload_status,
        videoId: rows[0].tiktok_video_id_callback,
      },
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

export default router
