# Cliper Backend

**Cliper** adalah API backend berbasis Node.js dan Express yang secara otomatis mengubah video YouTube atau video unggahan pengguna menjadi klip pendek siap-viral untuk TikTok, YouTube Shorts, dan Instagram Reels.

Memanfaatkan AI (OpenAI Whisper + DeepSeek) untuk mentranskripsi, menganalisis, dan memilih segmen terbaik, kemudian merendernya dengan subtitle bergaya, musik latar, dan thumbnail kustom.

---

## Fitur

- **Dua sumber video**: YouTube URL (`/api/process/youtube`) atau unggahan file (`/api/process/upload`)
- **Pipeline AI otomatis**: Download → Ekstrak audio → Transkripsi (OpenAI Whisper) → Analisis segmen viral (DeepSeek) → Render klip
- **6 gaya subtitle**: tiktok-yellow, neon-green, cyberpunk, classic-white, hot-pink, hormozi-box
- **5 gaya thumbnail**: glass-dark, split-tag, cyberpunk-neon, gradient-indigo, clean-overlay
- **3 rasio aspek**: 9:16 (TikTok/Shorts/Reels), 16:9, 1:1
- **3 kualitas video**: 480p, 720p, 1080p
- **Skor virality (1-10)** pada tiap klip dengan alasan pemilihan
- **Auto-ducking background music** (suara musik mengecil saat ada ucapan)
- **Scheduled cleanup** otomatis untuk file lama
- **Validasi API key** (OpenAI & DeepSeek)
- **Job-based async processing** — respon instan dengan `jobId`, proses berjalan di latar belakang

---

## Teknologi

| Teknologi | Kegunaan |
|---|---|
| **Node.js** (ES Modules) | Runtime |
| **Express 5** | HTTP framework |
| **MySQL 2** | Database dengan connection pooling |
| **yt-dlp** | Download video YouTube |
| **FFmpeg** | Slicing, encoding, rendering video |
| **OpenAI API** (Whisper-1) | Transkripsi audio |
| **DeepSeek API** | Analisis dan skoring segmen viral |
| **Sharp** | Pemrosesan gambar (thumbnail, blur) |
| **Multer** | Upload file video |
| **node-cron** | Penjadwalan cleanup |
| **uuid** | ID job unik |
| **dotenv** | Konfigurasi environment |

---

## Prasyarat

- **Node.js** v18+
- **MySQL** 8+
- **FFmpeg** (termasuk `ffmpeg` dan `ffprobe` di PATH)
- **yt-dlp** (di PATH)
- **API key OpenAI** (https://platform.openai.com)
- **API key DeepSeek** (https://platform.deepseek.com)

---

## Instalasi

```bash
# Clone repository
git clone https://github.com/<username>/cliper-backend.git
cd cliper-backend

# Install dependencies
npm install

# Salin file env dan sesuaikan konfigurasi
cp .env.example .env
```

Edit `.env`:
```env
PORT=3001

# MySQL Database
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password_anda
DB_NAME=cliper

UPLOAD_DIR=./uploads
MAX_FILE_SIZE=524288000        # 500MB
CLEANUP_INTERVAL=0 */6 * * *   # setiap 6 jam
```

Buat database MySQL:
```sql
CREATE DATABASE cliper;
```

Jalankan server:
```bash
npm run dev    # development (dengan --watch)
# atau
npm start      # production
```

---

## API Endpoints

### Proses Video

#### `POST /api/process/youtube`
Proses video dari YouTube.

**Headers:** `x-openai-api-key`, `x-deepseek-api-key`

**Body (JSON):**
```json
{
  "url": "https://youtube.com/watch?v=...",
  "aspectRatio": "9:16",
  "clipCount": 5,
  "useSubtitle": true,
  "deepseekModel": "deepseek-v4-flash",
  "targetDuration": "30-60s",
  "videoQuality": "720p",
  "subtitleStyle": "tiktok-yellow",
  "thumbnailStyle": "glass-dark",
  "userPrompt": "fokus pada bagian tutorial"
}
```

**Response:** `{ "jobId": "uuid" }`

#### `POST /api/process/upload`
Proses video dari unggahan file.

**Headers:** `x-openai-api-key`, `x-deepseek-api-key`

**Body (multipart/form-data):**
| Field | Type | Keterangan |
|---|---|---|
| `video` | file (mp4/mkv/mov, max 500MB) | **wajib** |
| `aspectRatio` | string | opsional |
| `clipCount` | number | opsional |
| `useSubtitle` | boolean | opsional |
| `deepseekModel` | string | opsional |
| `targetDuration` | string | opsional |
| `videoQuality` | string | opsional |
| `subtitleStyle` | string | opsional |
| `thumbnailStyle` | string | opsional |
| `userPrompt` | string | opsional |

### Status & Hasil

#### `GET /api/jobs/:jobId/status`
Cek status pipeline.

**Response:**
```json
{
  "status": "downloading",
  "step": "Mendownload video...",
  "error": null
}
```

#### `GET /api/jobs/:jobId/result`
Ambil hasil klip setelah selesai.

**Response:**
```json
{
  "clips": [
    {
      "start": "00:01:23",
      "end": "00:02:15",
      "headline": "RAHASIA INI AKAN MENGGUNCANG ANDA!",
      "score": 9.5,
      "reason": "Hook kuat di detik 83",
      "videoUrl": "/api/jobs/<id>/download/0",
      "thumbnailUrl": "/api/jobs/<id>/thumbnail/0"
    }
  ]
}
```

#### `GET /api/jobs/:jobId/download/:clipIndex`
Download file video klip (video/mp4).

#### `GET /api/jobs/:jobId/thumbnail/:clipIndex`
Ambil gambar thumbnail klip.

### Cookies YouTube

#### `GET /api/cookies`
Cek apakah file cookies tersedia.

#### `POST /api/cookies`
Simpan cookies YouTube (format Netscape).

### Validasi API Key

#### `POST /api/test-key/openai`
Validasi key OpenAI.

#### `POST /api/test-key/deepseek`
Validasi key DeepSeek.

---

## Pipeline

Setiap job melewati 7 tahap:

```
pending → downloading → extracting → transcribing → analyzing → rendering → complete
```

1. **downloading** — Download video via yt-dlp (YouTube) atau gunakan file yang sudah diunggah
2. **extracting** — Ekstrak audio ke MP3 (16kHz mono, 24kbps)
3. **transcribing** — Transkripsi ke OpenAI Whisper dengan timestamp per kata
4. **analyzing** — Analisis ke DeepSeek untuk mencari segmen viral menggunakan formula **Hook-Core-Punchline**
5. **rendering** — Slice video, buat subtitle ASS (karaoke style), komposit dengan blurred background + background music, buat thumbnail

---

## Database

Dua tabel dibuat otomatis saat pertama kali server dijalankan:

### `jobs`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | VARCHAR(36) PK | UUID job |
| `type` | ENUM('youtube','upload') | Sumber video |
| `status` | ENUM | Status pipeline |
| `aspect_ratio` | VARCHAR(10) | Rasio aspek |
| `clip_count` | INT | Jumlah klip |
| `use_subtitle` | TINYINT | Aktifkan subtitle |
| `deepseek_model` | VARCHAR(50) | Model AI |
| `target_duration` | VARCHAR(20) | Durasi target |
| `video_quality` | VARCHAR(10) | Kualitas output |
| `subtitle_style` | VARCHAR(50) | Gaya subtitle |
| `thumbnail_style` | VARCHAR(50) | Gaya thumbnail |
| `user_prompt` | TEXT | Prompt kustom |
| `error_message` | TEXT | Error jika gagal |

### `clips`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | INT AUTO_INCREMENT PK | ID klip |
| `job_id` | VARCHAR(36) FK | Parent job |
| `start_time` | VARCHAR(10) | Mulai (HH:MM:SS) |
| `end_time` | VARCHAR(10) | Selesai (HH:MM:SS) |
| `headline` | TEXT | Judul clickbait |
| `score` | DECIMAL(3,1) | Skor virality |
| `reason` | TEXT | Alasan pemilihan |
| `video_path` | TEXT | Path file video |
| `thumbnail_path` | TEXT | Path file thumbnail |
| `subtitle_path` | TEXT | Path file subtitle |

---

## Lisensi

MIT
