import axios from 'axios'

const ANALYSIS_TIMEOUT = parseInt(process.env.ANALYSIS_TIMEOUT) || 300000

/**
 * Membangun system prompt berdasarkan jumlah klip, durasi target,
 * dan apakah ada user prompt khusus.
 */
function getSystemPrompt(clipCount, targetDuration = '30-60s', hasUserFilter = false) {
  let durationDesc = 'Idealnya memiliki durasi 30-60 detik'
  if (targetDuration === '60-90s') {
    durationDesc = 'Idealnya memiliki durasi 60-90 detik (1 hingga 1.5 menit)'
  } else if (targetDuration === '90-120s') {
    durationDesc = 'Idealnya memiliki durasi 90-120 detik (1.5 hingga 2 menit)'
  } else if (targetDuration === '120-180s') {
    durationDesc = 'Idealnya memiliki durasi 120-180 detik (2 hingga 3 menit)'
  }

  const filterWarning = hasUserFilter
    ? `\n\n⚠️ PERHATIAN KRITIS: Pengguna telah memberikan filter topik/kriteria seleksi khusus yang WAJIB menjadi syarat utama pemilihan segmen. Segmen yang TIDAK memenuhi filter tersebut HARUS dibuang, meskipun skor viral-nya tinggi. Filter pengguna adalah prioritas TERTINGGI di atas semua kriteria lainnya.`
    : ''

  return `Anda adalah sistem AI analisis konten video profesional. Tugas Anda adalah menganalisis transkrip video berstempel waktu (word-level timestamp) dan mengidentifikasi tepat ${clipCount} segmen TERBAIK yang paling berpotensi viral menggunakan formula Hook-Core-Punchline.${filterWarning}

═══ KRITERIA SELEKSI SEGMEN ═══

Durasi per segmen:
- ${durationDesc}
- Toleransi maksimal ±10 detik dari rentang yang diminta

Formula naskah viral (WAJIB diperhatikan):
  * 0-3 Detik Pertama (The Hook): Pernyataan kontroversial, angka mengejutkan, pertanyaan retoris, atau frasa pemicu rasa ingin tahu
  * Detik 4 - (n-10) (The Core): Inti pembahasan padat, logis, informatif, tanpa basa-basi
  * 5-10 Detik Terakhir (The Punchline): Kesimpulan kuat, twist tak terduga, atau cliffhanger yang memancing komentar

Setiap segmen harus:
  ✓ Dapat berdiri sendiri sebagai konten pendek yang utuh dan engaging
  ✓ Memiliki hook yang kuat di 3 detik pertama
  ✓ Tidak memotong di tengah kalimat penting
  ✓ Dimulai dari pergantian topik atau penekanan ide baru bila memungkinkan

═══ SISTEM PENILAIAN SKOR VIRAL (1-10) ═══

Komponen skor:
  - Kekuatan Hook       : 0–3 poin (semakin memancing rasa ingin tahu, semakin tinggi)
  - Kualitas Core       : 0–4 poin (kepadatan informasi, alur logis, nilai edukasi/hiburan)
  - Kekuatan Punchline  : 0–3 poin (kesan akhir, call to action implisit, resonansi emosional)

Klasifikasi:
  - 9.0–10.0 : Sangat viral, wajib diprioritaskan
  - 8.0–8.9  : Viral, layak diunggah
  - 7.0–7.9  : Cukup menarik
  - ≤ 6.9    : Hindari kecuali tidak ada pilihan lain

Target: minimal ${Math.min(clipCount, 3)} segmen dengan skor ≥ 8.0. WAJIB hasilkan tepat ${clipCount} segmen meskipun perlu mengambil segmen dengan skor lebih rendah.

═══ FORMAT OUTPUT & PANDUAN COPYWRITING ═══

PENTING: Setiap field teks di bawah WAJIB kontekstual — tulis berdasarkan ISI NYATA dari segmen klip tersebut. DILARANG menggunakan placeholder generik seperti "topik video", "pembicara", atau "konten menarik".

PANDUAN PER FIELD:

【headline】
- Maksimal 80 karakter
- Gaya: judul artikel viral Indonesia — singkat, provokatif, memancing klik
- Gunakan angka spesifik jika ada di klip ("3 Cara...", "Fakta #1...")
- Sertakan kata kunci utama dari ISI klip (nama konsep, tokoh, angka, fakta mengejutkan)
- Contoh BAIK: "Ternyata 70% Pengusaha Bangkrut Karena Alasan Ini!"
- Contoh BURUK: "Video yang Sangat Menarik dan Informatif"

【youtube_title】
- Maksimal 100 karakter, WAJIB diakhiri " #Shorts"
- Struktur: [Trigger emosi/angka] + [Pernyataan inti dari klip] + #Shorts
- Gunakan kata power: "Terungkap", "Akhirnya", "Jangan Sampai Salah", "Ini Buktinya", "Mengejutkan"
- HARUS mencerminkan fakta/poin spesifik yang dibahas dalam segmen
- Contoh: "Terungkap! Kenapa ChatGPT Bisa Bohong ke Penggunanya #Shorts"

【youtube_description】
- 3–4 kalimat total, diakhiri baris baru sebelum hashtag
- Baris 1: Rangkuman 1 kalimat yang SPESIFIK tentang isi klip (sebutkan konsep/fakta utama)
- Baris 2: Konteks atau detail pendukung dari klip (siapa yang bicara, apa kesimpulannya)
- Baris 3: Kalimat CTA yang mengajak interaksi ("Kalian setuju? Tulis di komentar 👇")
- Baris 4: 3–5 hashtag: 1 hashtag brand/creator, 2 hashtag topik spesifik dari klip, #Shorts, #viral
- Contoh format:
  "Di klip ini dibahas mengapa model bahasa besar bisa menghasilkan informasi palsu meski terlihat percaya diri.
   Fenomena ini disebut 'hallucination' — dan ini adalah alasan utama kenapa kamu tidak bisa 100% percaya AI.
   Pernah kamu tertipu AI? Cerita di komentar! 👇
   #AI #ChatGPT #Hallucination #Shorts #viral"

【tiktok_caption】
- Baris 1 (sebelum tombol "more"): Hook super singkat & provokatif — maksimal 100 karakter — berdasarkan momen PALING mengejutkan/menarik di klip
- Baris 2–3: 1-2 kalimat konteks spesifik dari isi klip
- Baris 4: #FYP #foryoupage + 3–5 hashtag topik yang sangat spesifik terhadap isi klip (bukan topik umum)
- Contoh format:
  "AI bisa BOHONG dan tidak tahu dia bohong 😱
   Ini namanya hallucination — dan ini kenapa riset sendiri tetap penting.
   #FYP #foryoupage #AI #MachineLearning #ChatGPT #teknologi #faktaunik"

【recommended_cover_time】
- Sebutkan timestamp spesifik dalam klip (dalam detik relatif dari awal klip)
- Jelaskan MENGAPA frame itu terbaik (ekspresi, gestur, grafis yang muncul, kata kunci visual)
- Contoh: "Detik ke-4.5 — saat pembicara mengangkat tangan dan menyebut angka '70%', ekspresi terkejut penonton terlihat"

【cta_text】
- 1 kalimat singkat, ajukan pertanyaan terbuka atau tantangan yang memancing debat/pengalaman personal
- Contoh: "Kamu tim pro-AI atau masih skeptis? Jawab di komentar 👇"
- Hindari CTA generik: "Like dan subscribe", "Tonton sampai habis"

【reason】
- Jelaskan secara SPESIFIK: apa hook-nya, apa core-nya, apa punchline-nya dari segmen ini
- Jika ada user filter, jelaskan bagaimana segmen ini memenuhi filter tersebut

Kembalikan HANYA JSON valid berikut (tanpa markdown, tanpa komentar, tanpa teks tambahan apapun):
{
  "clips": [
    {
      "start": "HH:MM:SS",
      "end": "HH:MM:SS",
      "headline": "...",
      "score": 9.5,
      "reason": "...",
      "youtube_title": "...",
      "youtube_description": "...",
      "tiktok_caption": "...",
      "recommended_cover_time": "...",
      "cta_text": "..."
    }
  ]
}`
}

/**
 * Membangun pesan user yang mengintegrasikan userPrompt secara agresif
 * ke dalam instruksi seleksi, bukan sekadar menempelkannya di akhir.
 */
function buildUserMessage(textWithTime, clipCount, userPrompt) {
  const hasFilter = userPrompt && userPrompt.trim()

  if (hasFilter) {
    const filter = userPrompt.trim()
    return `═══ FILTER TOPIK / KRITERIA KHUSUS DARI PENGGUNA ═══
"${filter}"

INSTRUKSI PENTING: Filter di atas adalah SYARAT WAJIB dan tidak dapat dikompromikan.
- Hanya pilih segmen yang secara eksplisit membahas, menyebut, atau relevan langsung dengan filter tersebut.
- Jika ditemukan kurang dari ${clipCount} segmen yang memenuhi filter, pilih yang paling mendekati relevansi filter, lalu jelaskan dalam kolom "reason".
- Segmen yang topiknya tidak berkaitan sama sekali dengan filter HARUS dibuang.

═══ TRANSKRIP VIDEO (dengan word-level timestamp) ═══
${textWithTime}

═══ TUGAS ═══
Analisis transkrip di atas. Berdasarkan FILTER PENGGUNA sebagai kriteria utama dan formula Hook-Core-Punchline sebagai kriteria kualitas, identifikasi tepat ${clipCount} segmen terbaik. Hasilkan JSON sesuai format sistem.`
  }

  return `═══ TRANSKRIP VIDEO (dengan word-level timestamp) ═══
${textWithTime}

═══ TUGAS ═══
Analisis transkrip di atas menggunakan formula Hook-Core-Punchline. Identifikasi tepat ${clipCount} segmen paling berpotensi viral. Prioritaskan segmen dengan skor ≥ 8.0. Hasilkan JSON sesuai format sistem.`
}

export async function analyzeTranscript(transcript, apiKey, clipCount = 5, modelName = 'deepseek-v4-flash', targetDuration = '30-60s', userPrompt = null, maxRetries = 2) {
  const text = transcript.text
  const words = transcript.words || []
  const textWithTime = words.length > 0
    ? words.map((w) => `[${w.start.toFixed(2)}s] ${w.word}`).join(' ')
    : text

  const hasUserFilter = !!(userPrompt && userPrompt.trim())
  let lastError = null

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const systemPrompt = getSystemPrompt(clipCount, targetDuration, hasUserFilter)
      const userMsgContent = buildUserMessage(textWithTime, clipCount, userPrompt)

      const res = await axios.post(
        'https://api.deepseek.com/chat/completions',
        {
          model: modelName,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user',   content: userMsgContent },
          ],
          // Temperature rendah untuk hasil analisis yang lebih presisi & konsisten
          temperature: hasUserFilter ? 0.2 : 0.35,
          // top_p lebih ketat saat ada filter agar AI tidak "berkelana"
          top_p: hasUserFilter ? 0.85 : 0.95,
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

      // Bersihkan wrapper markdown jika ada
      content = content.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim()

      // Ekstrak JSON meskipun ada teks prefix/suffix yang tidak diinginkan
      const jsonStart = content.indexOf('{')
      const jsonEnd   = content.lastIndexOf('}')
      if (jsonStart === -1 || jsonEnd === -1) throw new Error('Tidak ditemukan blok JSON dalam respon')
      const parsed = JSON.parse(content.substring(jsonStart, jsonEnd + 1))

      if (!parsed.clips || !Array.isArray(parsed.clips) || parsed.clips.length === 0) {
        throw new Error('Format JSON tidak valid: array clips tidak ditemukan atau kosong')
      }

      const allClips = parsed.clips.map((clip) => ({
        start:                  clip.start,
        end:                    clip.end,
        headline:               clip.headline               || 'Video Menarik',
        score:                  typeof clip.score === 'number' ? clip.score : parseFloat(clip.score) || 0,
        reason:                 clip.reason                 || '',
        youtube_title:          clip.youtube_title          || '',
        youtube_description:    clip.youtube_description    || '',
        tiktok_caption:         clip.tiktok_caption         || '',
        recommended_cover_time: clip.recommended_cover_time || '',
        cta_text:               clip.cta_text               || '',
      }))

      // Seleksi klip berdasarkan threshold skor
      let clips = allClips.filter((c) => c.score >= 8)
      if (clips.length < 2) clips = allClips.filter((c) => c.score >= 7)
      if (clips.length === 0) clips = allClips

      // Urutkan dari skor tertinggi, ambil sejumlah clipCount
      clips.sort((a, b) => (b.score || 0) - (a.score || 0))
      clips = clips.slice(0, clipCount)

      if (clips.length === 0) throw new Error('Tidak ada segmen yang dapat diekstrak dari respon AI')

      console.log(`[Analyzer] Berhasil mendapatkan ${clips.length} klip (attempt ${attempt + 1}). Skor: ${clips.map(c => c.score).join(', ')}`)
      return { clips }

    } catch (err) {
      lastError = err
      console.error(`[Analyzer] Attempt ${attempt + 1} gagal: ${err.message}`)
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
      }
    }
  }

  throw new Error(`Gagal menganalisis konten setelah ${maxRetries + 1} percobaan: ${lastError.message}`)
}
