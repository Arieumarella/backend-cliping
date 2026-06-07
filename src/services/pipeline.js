import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { existsSync } from 'fs'
import { getDb } from '../db/index.js'
import { downloadYoutube } from './youtube.js'
import {
  extractAudio, fastSliceVideo, captureFrame, blurImageForBackground,
  generateThumbnail, generateSubtitle, selectRandomBacksound,
  renderFinalClip, timeToSeconds, getFaceTrackingCropExpr,
  generateIntroVideo, concatVideos,
} from './renderer.js'
import { transcribeAudio, getAudioDuration } from './transcription.js'
import { generateSpeech } from './tts.js'
import { analyzeTranscript } from './analyzer.js'
import { detectSceneCuts } from './scene_detector.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const UPLOAD_DIR = join(__dirname, '..', '..', 'uploads')

async function updateJobStatus(jobId, status, errorMsg = null) {
  const db = getDb()
  if (errorMsg) {
    await db.execute(
      `UPDATE jobs SET status = ?, error_message = ?, updated_at = NOW() WHERE id = ?`,
      [status, errorMsg, jobId]
    )
  } else {
    await db.execute(
      `UPDATE jobs SET status = ?, updated_at = NOW() WHERE id = ?`,
      [status, jobId]
    )
  }
}

async function addClip(jobId, index, start, end, headline, score, reason, videoPath, thumbPath, subPath, youtubeTitle, youtubeDescription, tiktokCaption, recommendedCoverTime, ctaText) {
  const db = getDb()
  await db.execute(
    `INSERT INTO clips (job_id, clip_index, start_time, end_time, headline, score, reason, video_path, thumbnail_path, subtitle_path, youtube_title, youtube_description, tiktok_caption, recommended_cover_time, cta_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [jobId, index, start, end, headline, score, reason, videoPath, thumbPath, subPath, youtubeTitle, youtubeDescription, tiktokCaption, recommendedCoverTime, ctaText]
  )
}

export async function processJob(jobId, type, sourcePath, openaiKey, deepseekKey, googleTtsKey) {
  const audioDir = join(UPLOAD_DIR, 'audios')
  const clipsDir = join(UPLOAD_DIR, 'clips')
  const thumbsDir = join(UPLOAD_DIR, 'thumbnails')
  const subsDir = join(UPLOAD_DIR, 'subtitles')

  try {
    const db = getDb()
    const [rows] = await db.execute(
      `SELECT aspect_ratio, clip_count, use_subtitle, use_scene_cut, deepseek_model, target_duration, video_quality, subtitle_style, thumbnail_style, reframe_mode, user_prompt, transcription_engine, use_cover_intro, cover_intro_duration, tts_engine, tts_gender FROM jobs WHERE id = ?`,
      [jobId]
    )
    if (rows.length === 0) {
      throw new Error(`Pekerjaan dengan ID ${jobId} tidak ditemukan`)
    }

    const job = rows[0]
    const aspectRatio = job.aspect_ratio || '9:16'
    const clipCount = job.clip_count || 5
    const useSubtitle = job.use_subtitle === undefined ? true : !!job.use_subtitle
    const useSceneCut = job.use_scene_cut === undefined ? true : !!job.use_scene_cut
    const deepseekModel = job.deepseek_model || 'deepseek-v4-flash'
    const targetDuration = job.target_duration || '30-60s'
    const videoQuality = job.video_quality || '720p'
    const subtitleStyle = job.subtitle_style || 'tiktok-yellow'
    const thumbnailStyle = job.thumbnail_style || 'glass-dark'
    const reframeMode = job.reframe_mode || 'blur+face'
    const userPrompt = job.user_prompt || null
    const useCoverIntro = job.use_cover_intro === undefined ? false : !!job.use_cover_intro
    const coverIntroDuration = parseInt(job.cover_intro_duration) || 3
    const ttsEngine = job.tts_engine || 'edge'
    const ttsGender = job.tts_gender || 'male'

    let width = 720
    let height = 1280

    if (videoQuality === '480p') {
      if (aspectRatio === '16:9') {
        width = 852
        height = 480
      } else if (aspectRatio === '1:1') {
        width = 480
        height = 480
      } else {
        width = 480
        height = 852
      }
    } else if (videoQuality === '1080p') {
      if (aspectRatio === '16:9') {
        width = 1920
        height = 1080
      } else if (aspectRatio === '1:1') {
        width = 1080
        height = 1080
      } else {
        width = 1080
        height = 1920
      }
    } else {
      // 720p (default)
      if (aspectRatio === '16:9') {
        width = 1280
        height = 720
      } else if (aspectRatio === '1:1') {
        width = 720
        height = 720
      } else {
        width = 720
        height = 1280
      }
    }

    await updateJobStatus(jobId, 'downloading')

    let masterVideo = sourcePath

    if (type === 'youtube') {
      masterVideo = await downloadYoutube(sourcePath, jobId)
    }

    await updateJobStatus(jobId, 'extracting')

    if (!existsSync(masterVideo)) {
      throw new Error(`File video tidak ditemukan: ${masterVideo}`)
    }

    const audioBase = `audio-${jobId}.mp3`
    const audioPath = join(audioDir, audioBase)
    await extractAudio(masterVideo, audioPath)

    await updateJobStatus(jobId, 'transcribing')

    const transcriptionEngine = job.transcription_engine || 'openai'
    const transcript = await transcribeAudio(audioPath, openaiKey, transcriptionEngine)

    await updateJobStatus(jobId, 'analyzing')

    const analysis = await analyzeTranscript(transcript, deepseekKey, clipCount, deepseekModel, targetDuration, userPrompt)

    const backsoundPath = selectRandomBacksound()

    await updateJobStatus(jobId, 'rendering')

    for (let i = 0; i < analysis.clips.length; i++) {
      const clip = analysis.clips[i]
      const clipStart = timeToSeconds(clip.start)
      const clipEnd = timeToSeconds(clip.end)

      const clipWords = transcript.words.filter(
        (w) => w.start < clipEnd && w.end > clipStart
      )

      let sliceStart = clipStart
      let sliceEnd = clipEnd

      if (clipWords.length > 0) {
        const firstWordStart = clipWords[0].start
        const lastWordEnd = clipWords[clipWords.length - 1].end
        sliceStart = Math.max(0, firstWordStart - 0.3)
        sliceEnd = lastWordEnd + 0.3
      }

      // Selaraskan waktu potong (sliceStart) dengan scene cut terdekat menggunakan rentang waktu lokal
      if (useSceneCut) {
        try {
          // Window diperlebar: cari cut dari 4 detik sebelum hingga 2.5 detik setelah sliceStart
          const windowStart = Math.max(0, sliceStart - 4.0)
          const windowEnd = sliceStart + 2.5
          const localCuts = await detectSceneCuts(masterVideo, windowStart, windowEnd)

          if (localCuts.length > 0) {
            // Pisahkan cut yang ada sebelum dan sesudah sliceStart
            const cutsBeforeStart = localCuts.filter(c => c <= sliceStart && c >= sliceStart - 4.0)
            const cutsAfterStart  = localCuts.filter(c => c >  sliceStart && c <= sliceStart + 1.5)

            let bestCut = null

            if (cutsBeforeStart.length > 0) {
              // Prioritas utama: cut terdekat SEBELUM sliceStart (lebih alami — klip dimulai pas pergantian adegan)
              bestCut = cutsBeforeStart.reduce((prev, cur) =>
                Math.abs(cur - sliceStart) < Math.abs(prev - sliceStart) ? cur : prev
              )
            } else if (cutsAfterStart.length > 0) {
              // Fallback: cut terdekat SETELAH sliceStart jika tidak ada yang sebelumnya
              bestCut = cutsAfterStart.reduce((prev, cur) =>
                Math.abs(cur - sliceStart) < Math.abs(prev - sliceStart) ? cur : prev
              )
            }

            // Terapkan snap: pastikan sisa durasi klip minimal 5.0 detik setelah diselaraskan
            if (bestCut !== null && bestCut < sliceEnd - 5.0) {
              console.log(`[Pipeline] Klip ${i + 1}: Snap sliceStart ${sliceStart.toFixed(3)}s → scene cut ${bestCut.toFixed(3)}s (selisih: ${(bestCut - sliceStart).toFixed(3)}s)`)
              sliceStart = bestCut
            } else if (bestCut !== null) {
              console.log(`[Pipeline] Klip ${i + 1}: Scene cut di ${bestCut.toFixed(3)}s diabaikan — durasi tersisa terlalu pendek (< 5 detik).`)
            }
          }
        } catch (err) {
          console.error(`[Pipeline] Deteksi scene cut gagal untuk klip ${i + 1}:`, err.message)
        }
      }

      const slicedClipPath = join(clipsDir, `clip-${jobId}-${i}-sliced.mp4`)
      const finalClipPath = join(clipsDir, `clip-${jobId}-${i}.mp4`)
      const thumbPath = join(thumbsDir, `thumb-${jobId}-${i}.jpg`)
      const framePath = join(thumbsDir, `frame-${jobId}-${i}.jpg`)
      const bgBlurPath = join(thumbsDir, `bg-${jobId}-${i}.jpg`)
      const subPath = join(subsDir, `sub-${jobId}-${i}.ass`)

      /* TAHAP 1: Fast Slicing - potong instan tanpa encoding ulang */
      await fastSliceVideo(masterVideo, sliceStart, sliceEnd, slicedClipPath)

      /* TAHAP 2: Clip Editing */
      const clipDuration = sliceEnd - sliceStart

      const mappedWords = clipWords.map((w) => ({
        ...w,
        start: Math.max(0, w.start - sliceStart - 0.15),
        end: Math.max(0, w.end - sliceStart - 0.15),
      }))
      generateSubtitle(mappedWords, subPath, width, height, subtitleStyle, clip.headline || '', clipDuration, clip.cta_text || '')

      const captureTime = clipDuration >= 2 ? 1 : (clipDuration / 2)
      await captureFrame(slicedClipPath, captureTime, framePath)
      await blurImageForBackground(framePath, bgBlurPath, width, height)

      let cropFilter = ''
      let zoomIntervals = []
      if ((reframeMode === 'face' || reframeMode === 'blur+face') && aspectRatio === '9:16') {
        try {
          console.log(`[Pipeline] Menjalankan pelacakan wajah untuk klip ${i+1}/${analysis.clips.length}...`)
          const detectionRes = await getFaceTrackingCropExpr(slicedClipPath)
          cropFilter = detectionRes.ffmpeg_filter
          zoomIntervals = detectionRes.zoom_intervals || []
          console.log(`[Pipeline] Deteksi wajah selesai untuk klip ${i+1}. Filter crop: ${cropFilter}, jumlah interval zoom: ${zoomIntervals.length}`)
        } catch (err) {
          console.error(`[Pipeline] Deteksi wajah gagal pada klip ${i+1}, menggunakan fallback center-crop:`, err.message)
          cropFilter = `crop='trunc(min(in_w,in_h*9/16)/2)*2':in_h:'(in_w-out_w)/2':0`
          zoomIntervals = []
        }
      }

      let renderTargetPath = finalClipPath
      if (useCoverIntro) {
        renderTargetPath = join(clipsDir, `clip-${jobId}-${i}-temp.mp4`)
      }

      try {
        await renderFinalClip(slicedClipPath, bgBlurPath, subPath, backsoundPath, clipDuration, renderTargetPath, width, height, useSubtitle, reframeMode, cropFilter, zoomIntervals)
      } catch (renderErr) {
        if ((reframeMode === 'face' || reframeMode === 'blur+face') && cropFilter) {
          console.error(`[Pipeline] Render ${reframeMode} gagal pada klip ${i+1}, fallback ke blur mode: ${renderErr.message}`)
          await renderFinalClip(slicedClipPath, bgBlurPath, subPath, backsoundPath, clipDuration, renderTargetPath, width, height, useSubtitle, 'blur', '', [])
        } else {
          throw renderErr
        }
      }

      // Selalu buat thumbnail sampul
      await generateThumbnail(framePath, clip.headline, thumbPath, width, height, thumbnailStyle)

      if (useCoverIntro) {
        const ttsPath = join(clipsDir, `tts-${jobId}-${i}.mp3`)
        const introPath = join(clipsDir, `intro-${jobId}-${i}.mp4`)

        try {
          console.log(`[Pipeline] Menghasilkan Voice Over (TTS) via ${ttsEngine} untuk klip ${i+1}...`)
          await generateSpeech(clip.headline, ttsEngine, ttsGender, { openaiKey, googleTtsKey }, ttsPath)

          const ttsDuration = await getAudioDuration(ttsPath)
          const introDuration = Math.max(coverIntroDuration, ttsDuration)

          console.log(`[Pipeline] Menghasilkan video intro cover (${introDuration.toFixed(1)} detik) untuk klip ${i+1}...`)
          await generateIntroVideo(thumbPath, ttsPath, introDuration, introPath, width, height)

          console.log(`[Pipeline] Menggabungkan video intro dengan video klip utama untuk klip ${i+1}...`)
          await concatVideos(introPath, renderTargetPath, finalClipPath)
        } catch (introErr) {
          console.error(`[Pipeline] Proses pembuatan cover intro gagal pada klip ${i+1}, menggunakan video utama saja:`, introErr.message)
          // Fallback: salin video utama saja ke finalClipPath
          const { copyFileSync } = await import('fs')
          copyFileSync(renderTargetPath, finalClipPath)
        } finally {
          // Bersihkan file-file sementara
          const { existsSync, unlinkSync } = await import('fs')
          if (existsSync(ttsPath)) {
            try { unlinkSync(ttsPath) } catch {}
          }
          if (existsSync(introPath)) {
            try { unlinkSync(introPath) } catch {}
          }
          if (existsSync(renderTargetPath)) {
            try { unlinkSync(renderTargetPath) } catch {}
          }
        }
      }

      await addClip(
        jobId, i, clip.start, clip.end, clip.headline,
        clip.score, clip.reason, finalClipPath, thumbPath, subPath,
        clip.youtube_title || null,
        clip.youtube_description || null,
        clip.tiktok_caption || null,
        clip.recommended_cover_time || null,
        clip.cta_text || null
      )
    }

    await updateJobStatus(jobId, 'complete')
  } catch (err) {
    await updateJobStatus(jobId, 'failed', err.message)
    console.error(`[Pipeline] Job ${jobId} gagal:`, err)
  }
}
