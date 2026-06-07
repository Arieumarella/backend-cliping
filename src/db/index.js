import mysql from 'mysql2/promise'

let pool = null

export async function initDb() {
  pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cliper',
    waitForConnections: true,
    connectionLimit: 10,
    timezone: '+07:00',
  })

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS jobs (
      id VARCHAR(36) PRIMARY KEY,
      type ENUM('youtube','upload') NOT NULL,
      source_url TEXT,
      original_filename VARCHAR(255),
      transcription_engine VARCHAR(20) DEFAULT 'openai',
      status ENUM('pending','downloading','extracting','transcribing','analyzing','rendering','complete','failed')
        NOT NULL DEFAULT 'pending',
      error_message TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `)

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS clips (
      id INT AUTO_INCREMENT PRIMARY KEY,
      job_id VARCHAR(36) NOT NULL,
      clip_index INT NOT NULL,
      start_time VARCHAR(10) NOT NULL,
      end_time VARCHAR(10) NOT NULL,
      headline TEXT NOT NULL,
      score DECIMAL(3,1) DEFAULT NULL,
      reason TEXT DEFAULT NULL,
      video_path TEXT,
      thumbnail_path TEXT,
      subtitle_path TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    )
  `)

  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN score DECIMAL(3,1) DEFAULT NULL AFTER headline`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN reason TEXT DEFAULT NULL AFTER score`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN youtube_title VARCHAR(255) DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN youtube_description TEXT DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN tiktok_caption TEXT DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN recommended_cover_time VARCHAR(255) DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN cta_text TEXT DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN aspect_ratio VARCHAR(10) DEFAULT '9:16'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN clip_count INT DEFAULT 5`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN use_subtitle TINYINT(1) DEFAULT 1`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN deepseek_model VARCHAR(50) DEFAULT 'deepseek-v4-flash'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN target_duration VARCHAR(20) DEFAULT '30-60s'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN video_quality VARCHAR(10) DEFAULT '720p'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN subtitle_style VARCHAR(50) DEFAULT 'tiktok-yellow'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN thumbnail_style VARCHAR(50) DEFAULT 'glass-dark'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN user_prompt TEXT DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN reframe_mode VARCHAR(20) DEFAULT 'blur'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN use_scene_cut TINYINT(1) DEFAULT 1`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN transcription_engine VARCHAR(20) DEFAULT 'openai'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN use_cover_intro TINYINT(1) DEFAULT 0`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN cover_intro_duration INT DEFAULT 3`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN tts_engine VARCHAR(20) DEFAULT 'edge'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE jobs ADD COLUMN tts_gender VARCHAR(10) DEFAULT 'male'`)
  } catch {}

  // === AUTO-UPLOAD SCHEMA ===
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS user_tokens (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_session_id VARCHAR(100) NOT NULL,
      google_refresh_token TEXT DEFAULT NULL,
      tiktok_refresh_token TEXT DEFAULT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY unique_session (user_session_id)
    )
  `)

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS app_credentials (
      id INT AUTO_INCREMENT PRIMARY KEY,
      platform VARCHAR(20) NOT NULL UNIQUE,
      client_id TEXT NOT NULL,
      client_secret TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `)

  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN youtube_upload_status ENUM('idle','processing','success','failed') DEFAULT 'idle'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN tiktok_upload_status ENUM('idle','processing','success','failed') DEFAULT 'idle'`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN youtube_video_id_callback VARCHAR(100) DEFAULT NULL`)
  } catch {}
  try {
    await pool.execute(`ALTER TABLE clips ADD COLUMN tiktok_video_id_callback VARCHAR(100) DEFAULT NULL`)
  } catch {}

  console.log('[DB] MySQL siap')
  return pool
}

export function getDb() {
  if (!pool) throw new Error('Database not initialized')
  return pool
}
