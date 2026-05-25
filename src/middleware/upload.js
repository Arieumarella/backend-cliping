import multer from 'multer'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { existsSync, mkdirSync } from 'fs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const UPLOAD_DIR = join(__dirname, '..', '..', 'uploads', 'raw_videos')

if (!existsSync(UPLOAD_DIR)) {
  mkdirSync(UPLOAD_DIR, { recursive: true })
}

const ALLOWED_MIMES = ['video/mp4', 'video/x-matroska', 'video/quicktime']
const ALLOWED_EXTS = ['.mp4', '.mkv', '.mov']

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = file.originalname.match(/\.\w+$/)?.[0] || '.mp4'
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`)
  },
})

const fileFilter = (_req, file, cb) => {
  const ext = file.originalname.toLowerCase().match(/\.\w+$/)?.[0]
  if (ALLOWED_MIMES.includes(file.mimetype) || ALLOWED_EXTS.includes(ext)) {
    cb(null, true)
  } else {
    cb(new Error('Format file tidak didukung. Gunakan .mp4, .mkv, atau .mov'))
  }
}

export const uploadVideo = multer({
  storage,
  fileFilter,
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 524288000 },
})
