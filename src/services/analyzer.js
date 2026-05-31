import axios from 'axios'

const ANALYSIS_TIMEOUT = parseInt(process.env.ANALYSIS_TIMEOUT) || 300000

function getSystemPrompt(clipCount, targetDuration = '30-60s') {
  let durationDesc = 'Idealnya memiliki durasi 30-60 detik'
  if (targetDuration === '60-90s') {
    durationDesc = 'Idealnya memiliki durasi 60-90 detik (1 hingga 1.5 menit)'
  } else if (targetDuration === '90-120s') {
    durationDesc = 'Idealnya memiliki durasi 90-120 detik (1.5 hingga 2 menit)'
  } else if (targetDuration === '120-180s') {
    durationDesc = 'Idealnya memiliki durasi 120-180 detik (2 hingga 3 menit)'
  }

  return `Anda adalah AI analisis konten video ahli. Tugas Anda adalah menganalisis transkrip video dan mengidentifikasi ${clipCount} segmen TERBAIK yang paling berpotensi viral menggunakan formula Hook-Core-Punchline.

Setiap segmen:
- ${durationDesc}
- Mengikuti formula naskah viral bila memungkinkan:
  * 0-3 Detik Pertama (The Hook): Pernyataan kontroversial, pertanyaan retoris, atau kalimat penggugah rasa penasaran
  * Detik 4-45 (The Core): Inti pembahasan logis tanpa penjelasan bertele-tele
  * 5 Detik Terakhir (The Punchline): Kesimpulan yang kuat atau bagian menggantung (cliffhanger) untuk memicu interaksi komentar
- Dapat berdiri sendiri sebagai video pendek yang engaging

WAJIB cari ${clipCount} segmen. Jika hanya menemukan beberapa segmen yang bagus, tetap hasilkan ${clipCount} dengan mengambil segmen tambahan yang paling mendekati kriteria.

Beri skor kelayakan viral 1-10 untuk setiap segmen berdasarkan:
- Kekuatan hook (0-3 poin)
- Kualitas inti pembahasan (0-4 poin)
- Kekuatan punchline (0-3 poin)

Skor 8+ = sangat layak, 6-7 = cukup layak, 5 kebawah = tidak layak.
Usahakan minimal 3 segmen dengan skor >= 8.

Kembalikan JSON dengan format:
{
  "clips": [
    {
      "start": "HH:MM:SS",
      "end": "HH:MM:SS",
      "headline": "Judul clickbait yang menarik dalam bahasa Indonesia",
      "score": 9.5,
      "reason": "Alasan mengapa segmen ini dipilih",
      "youtube_title": "Judul YouTube Shorts memikat max 100 karakter, ringkas, bikin penasaran, dan wajib menyisipkan hashtag #Shorts",
      "youtube_description": "Deskripsi singkat YouTube Shorts berisi rangkuman menarik, 2-3 hashtag relevan dengan topik, dan kalimat CTA interaktif",
      "tiktok_caption": "Caption TikTok memikat dengan hook baris pertama sebelum tombol 'more', penjelasan singkat, hashtag umum (#FYP, #foryoupage), dan hashtag topik spesifik",
      "recommended_cover_time": "Rekomendasi detik/milidetik frame terbaik di dalam klip ini untuk dijadikan cover/thumbnail (misal: 'Detik ke-3.5 saat ekspresi pembicara paling terkejut/ekspresif')",
      "cta_text": "Kalimat Call to Action singkat di akhir video atau kolom komentar yang memancing interaksi/diskusi penonton"
    }
  ]
}

Hanya kembalikan JSON, tanpa markdown atau teks lain.`
}

export async function analyzeTranscript(transcript, apiKey, clipCount = 5, modelName = 'deepseek-v4-flash', targetDuration = '30-60s', userPrompt = null, maxRetries = 2) {
  const text = transcript.text
  const words = transcript.words || []
  const textWithTime = words.length > 0
    ? words.map((w) => `[${w.start.toFixed(1)}s] ${w.word}`).join(' ')
    : text

  let lastError = null

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const systemPrompt = getSystemPrompt(clipCount, targetDuration)
      let userMsgContent = `Berikut adalah transkrip video dengan timestamp:\n\n${textWithTime}\n\nAnalisis dan berikan segmen terbaik untuk video pendek viral menggunakan formula Hook-Core-Punchline. Beri skor 1-10 untuk setiap segmen dan hanya sertakan yang bernilai >= 8.`
      if (userPrompt && userPrompt.trim()) {
        userMsgContent += `\n\nKriteria Tambahan Pengguna (WAJIB DIPENUHI):\n${userPrompt.trim()}`
      }

      const res = await axios.post(
        'https://api.deepseek.com/chat/completions',
        {
          model: modelName,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMsgContent },
          ],
          temperature: 0.7,
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: ANALYSIS_TIMEOUT,
        }
      )

      let content = res.data.choices?.[0]?.message?.content
      if (!content) throw new Error('Respon DeepSeek kosong')

      content = content.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim()
      const parsed = JSON.parse(content)

      if (!parsed.clips || !Array.isArray(parsed.clips) || parsed.clips.length === 0) {
        throw new Error('Format JSON tidak valid: clips tidak ditemukan')
      }

      const allClips = parsed.clips.map((clip) => ({
        start: clip.start,
        end: clip.end,
        headline: clip.headline || 'Video Menarik',
        score: clip.score || 0,
        reason: clip.reason || '',
        youtube_title: clip.youtube_title || '',
        youtube_description: clip.youtube_description || '',
        tiktok_caption: clip.tiktok_caption || '',
        recommended_cover_time: clip.recommended_cover_time || '',
        cta_text: clip.cta_text || '',
      }))

      let clips = allClips.filter((c) => c.score >= 8)
      if (clips.length < 2) {
        clips = allClips.filter((c) => c.score >= 7)
      }
      if (clips.length === 0) {
        clips = allClips
      }

      clips.sort((a, b) => (b.score || 0) - (a.score || 0))

      if (clips.length === 0) {
        throw new Error('Tidak ada segmen yang ditemukan')
      }

      // Potong hasil klip maksimal sesuai clipCount
      clips = clips.slice(0, clipCount)

      return { clips }
    } catch (err) {
      lastError = err
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
      }
    }
  }

  throw new Error(`Gagal menganalisis konten setelah ${maxRetries + 1} percobaan: ${lastError.message}`)
}
