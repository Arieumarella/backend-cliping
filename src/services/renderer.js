import { spawn } from 'child_process'
import { writeFileSync, copyFileSync, readdirSync, unlinkSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BACKSOUND_DIR = join(__dirname, '..', '..', 'uploads', 'backsounds')

function esc(p) { return p.replace(/\\/g, '/') }

function secondsToTime(s) {
  if (s === null || s === undefined || isNaN(s)) return '00:00:00.000'
  const rounded = Math.round(s * 1000) / 1000
  const h = Math.floor(rounded / 3600)
  const m = Math.floor((rounded % 3600) / 60)
  const sec = rounded % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.toFixed(3).padStart(6, '0')}`
}

export function timeToSeconds(t) {
  if (!t || typeof t !== 'string') return 0
  const parts = t.split(':').map(Number)
  if (parts.some(isNaN)) return 0
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2]
  } else if (parts.length === 2) {
    return parts[0] * 60 + parts[1]
  } else if (parts.length === 1) {
    return parts[0]
  }
  return 0
}

export function fastSliceVideo(inputPath, start, end, outputPath) {
  return new Promise((resolve, reject) => {
    const duration = end - start

    const proc = spawn('ffmpeg', [
      '-ss', secondsToTime(start),
      '-i', esc(inputPath),
      '-t', String(duration),
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '18',
      '-c:a', 'aac',
      '-ar', '44100',
      '-y',
      esc(outputPath),
    ])

    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else reject(new Error(`FFmpeg fast slice gagal (kode ${code}): ${stderr.slice(-200)}`))
    })

    proc.on('error', () => {
      reject(new Error('FFmpeg tidak ditemukan. Install: winget install FFmpeg'))
    })
  })
}

export function captureFrame(inputPath, atSeconds, outputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-ss', secondsToTime(atSeconds),
      '-i', esc(inputPath),
      '-vframes', '1',
      '-q:v', '2',
      '-y',
      esc(outputPath),
    ])

    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else reject(new Error(`FFmpeg frame capture gagal (kode ${code}): ${stderr.slice(-200)}`))
    })

    proc.on('error', () => {
      reject(new Error('FFmpeg tidak ditemukan. Install: winget install FFmpeg'))
    })
  })
}

export async function blurImageForBackground(inputPath, outputPath, width = 720, height = 1280) {
  await sharp(inputPath)
    .resize(width, height, { fit: 'cover' })
    .blur(30)
    .jpeg({ quality: 70 })
    .toFile(outputPath)
  return outputPath
}

function wrapText(text, maxChars = 24) {
  const words = text.split(' ')
  const lines = []
  let currentLine = ''

  for (const word of words) {
    if ((currentLine + ' ' + word).trim().length <= maxChars) {
      currentLine = (currentLine + ' ' + word).trim()
    } else {
      if (currentLine) lines.push(currentLine)
      currentLine = word
    }
  }
  if (currentLine) lines.push(currentLine)
  return lines
}

export async function generateThumbnail(framePath, headline, outputPath, width = 720, height = 1280, thumbnailStyle = 'glass-dark') {
  // 1. Generate blurred background
  const bgBuffer = await sharp(framePath)
    .resize(width, height, { fit: 'cover' })
    .blur(30)
    .jpeg({ quality: 60 })
    .toBuffer()

  // 2. Resize original frame for foreground (keep aspect ratio)
  let fgHeight = Math.round(height * 0.32)
  if (width > height) {
    fgHeight = Math.round(height * 0.7) // landscape
  } else if (width === height) {
    fgHeight = Math.round(height * 0.5) // square
  }

  const fgBuffer = await sharp(framePath)
    .resize(width, fgHeight, { fit: 'contain' })
    .toBuffer()

  const fgTop = Math.round((height - fgHeight) / 2)

  // 3. Render SVG overlay based on style
  let textSvg = ''

  let defs = `
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="#000000" flood-opacity="0.4"/>
    </filter>
  `
  let badgeY = fgTop - 35
  let badgeHtml = ''
  let videoFrameOutline = `<rect x="2" y="${fgTop}" width="${width - 4}" height="${fgHeight}" stroke="white" stroke-width="2" stroke-opacity="0.15" fill="none" />`

  // Play button overlay in the center of the video
  let playButton = `
    <circle cx="${width/2}" cy="${fgTop + fgHeight/2}" r="28" fill="rgba(0, 0, 0, 0.5)" stroke="white" stroke-width="2" stroke-opacity="0.8" />
    <polygon points="${width/2 - 8},${fgTop + fgHeight/2 - 12} ${width/2 + 14},${fgTop + fgHeight/2} ${width/2 - 8},${fgTop + fgHeight/2 + 12}" fill="white" />
  `

  if (thumbnailStyle === 'split-tag') {
    // Split tag layout (Alex Hormozi Style)
    const lines = wrapText(headline, 14).slice(0, 3)
    const totalHeight = lines.length * 70
    const startY = Math.round(height * 0.82) - Math.round(totalHeight / 2)
    
    // Badge above the video card
    badgeHtml = `
      <rect x="${width/2 - 50}" y="${badgeY}" width="100" height="24" rx="12" fill="#ff5500" />
      <text x="${width/2}" y="${badgeY + 16}" font-family="'Arial Black', 'Impact', sans-serif" font-weight="900" font-size="11" fill="white" text-anchor="middle">🔥 HOT TIPS</text>
    `
    
    let svgContent = `<svg width="${width}" height="${height}">
      <defs>${defs}</defs>
      ${videoFrameOutline}
      ${playButton}
      ${badgeHtml}
    `
    
    lines.forEach((line, idx) => {
      const lineY = startY + idx * 72
      const blockWidth = Math.min(width * 0.94, line.trim().length * 24 + 40)
      const blockX = Math.round((width - blockWidth) / 2)
      const isYellow = idx % 2 === 0
      
      const bgFill = isYellow ? '#ffff00' : '#111111'
      const textFill = isYellow ? '#000000' : '#ffffff'
      const strokeAttr = isYellow ? '' : 'stroke="white" stroke-width="2" stroke-opacity="0.3"'
      const rotation = (idx % 2 === 0 ? -2.5 : 2)
      
      svgContent += `
        <g transform="rotate(${rotation}, ${width/2}, ${lineY + 30})">
          <rect x="${blockX}" y="${lineY}" width="${blockWidth}" height="${58}" rx="8" fill="${bgFill}" ${strokeAttr} filter="url(#shadow)" />
          <text x="${Math.round(width * 0.5)}" y="${lineY + 41}" font-family="'Arial Black', 'Impact', sans-serif" font-weight="950"
                fill="${textFill}" font-size="30" text-anchor="middle" letter-spacing="1">
            ${escapeXml(line.toUpperCase())}
          </text>
        </g>
      `
    })
    svgContent += `</svg>`
    textSvg = svgContent
  } else {
    // Card-based layouts or full overlay
    const maxChars = thumbnailStyle === 'clean-overlay' ? 22 : 24
    const lines = wrapText(headline, maxChars).slice(0, 3)
    const cardHeight = Math.max(110, lines.length * 48 + 35)
    const cardY = Math.round(height * 0.81) - Math.round(cardHeight / 2)

    let defsBlock = defs
    let backgroundShape = ''
    let textAttrs = `fill="white" font-size="32" font-family="'Montserrat', 'Arial Black', sans-serif" font-weight="900" letter-spacing="0.5"`
    let textVignette = ''

    if (thumbnailStyle === 'cyberpunk-neon') {
      defsBlock += `
        <filter id="neonGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient id="cyberGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0b0214" stop-opacity="0.92"/>
          <stop offset="100%" stop-color="#020718" stop-opacity="0.96"/>
        </linearGradient>
      `
      backgroundShape = `
        <rect x="${Math.round(width * 0.05)}" y="${cardY}" width="${Math.round(width * 0.9)}" height="${cardHeight}" rx="16" 
              fill="url(#cyberGrad)" stroke="#ff007f" stroke-width="2.5" filter="url(#shadow)"/>
        <rect x="${Math.round(width * 0.05) + 2}" y="${cardY + 2}" width="${Math.round(width * 0.9) - 4}" height="${cardHeight - 4}" rx="14" 
              fill="none" stroke="#00f0ff" stroke-width="1.5" stroke-opacity="0.7" />
      `
      textAttrs = `fill="#00f0ff" font-size="32" font-family="'Trebuchet MS', 'Arial Black', sans-serif" font-weight="900" letter-spacing="1" filter="url(#neonGlow)"`
      badgeHtml = `
        <rect x="${width/2 - 55}" y="${badgeY}" width="110" height="24" rx="6" fill="#ff007f" />
        <text x="${width/2}" y="${badgeY + 16}" font-family="'Courier New', monospace" font-weight="900" font-size="11" fill="white" text-anchor="middle">⚡ CYBERPUNK</text>
      `
    } else if (thumbnailStyle === 'gradient-indigo') {
      defsBlock += `
        <linearGradient id="indigoGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.96"/>
          <stop offset="50%" stop-color="#6366f1" stop-opacity="0.96"/>
          <stop offset="100%" stop-color="#7c3aed" stop-opacity="0.96"/>
        </linearGradient>
      `
      backgroundShape = `<rect x="${Math.round(width * 0.05)}" y="${cardY}" width="${Math.round(width * 0.9)}" height="${cardHeight}" rx="18" 
            fill="url(#indigoGrad)" stroke="white" stroke-width="1.5" stroke-opacity="0.4" filter="url(#shadow)"/>`
      badgeHtml = `
        <rect x="${width/2 - 50}" y="${badgeY}" width="100" height="24" rx="12" fill="#fbbf24" />
        <text x="${width/2}" y="${badgeY + 16}" font-family="'Arial Black', sans-serif" font-weight="900" font-size="10" fill="#1e1b4b" text-anchor="middle">✨ BEST CLIP</text>
      `
      textAttrs = `fill="white" font-size="32" font-family="'Montserrat', 'Arial Black', sans-serif" font-weight="900"`
    } else if (thumbnailStyle === 'clean-overlay') {
      defsBlock += `
        <filter id="dropShadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="3" dy="5" stdDeviation="2" flood-color="#000000" flood-opacity="1"/>
        </filter>
        <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.95"/>
        </linearGradient>
      `
      textVignette = `<rect x="0" y="${Math.round(height * 0.55)}" width="${width}" height="${Math.round(height * 0.45)}" fill="url(#vignette)"/>`
      textAttrs = `font-size="35" font-family="'Impact', 'Arial Black', sans-serif" font-weight="950" filter="url(#dropShadow)" letter-spacing="1"`
      badgeHtml = `
        <rect x="${width/2 - 55}" y="${badgeY}" width="110" height="24" rx="12" fill="none" stroke="white" stroke-width="2" />
        <text x="${width/2}" y="${badgeY + 16}" font-family="'Arial Black', sans-serif" font-weight="900" font-size="10" fill="white" text-anchor="middle">🎯 MUST WATCH</text>
      `
    } else {
      // Default: glass-dark
      defsBlock += `
        <linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0f172a" stop-opacity="0.88"/>
          <stop offset="100%" stop-color="#020617" stop-opacity="0.96"/>
        </linearGradient>
        <linearGradient id="glassBorder" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#6366f1" stop-opacity="0.15"/>
        </linearGradient>
        <linearGradient id="indigoGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#6366f1"/>
          <stop offset="100%" stop-color="#a855f7"/>
        </linearGradient>
      `
      backgroundShape = `<rect x="${Math.round(width * 0.05)}" y="${cardY}" width="${Math.round(width * 0.9)}" height="${cardHeight}" rx="18" 
            fill="url(#cardGrad)" stroke="url(#glassBorder)" stroke-width="2" filter="url(#shadow)"/>`
      badgeHtml = `
        <rect x="${width/2 - 55}" y="${badgeY}" width="110" height="24" rx="12" fill="url(#indigoGrad)" />
        <text x="${width/2}" y="${badgeY + 16}" font-family="'Arial Black', sans-serif" font-weight="900" font-size="10" fill="white" text-anchor="middle">🔥 ANALYSIS</text>
      `
      textAttrs = `fill="white" font-size="32" font-family="'Montserrat', 'Arial Black', sans-serif" font-weight="900"`
    }

    textSvg = `
      <svg width="${width}" height="${height}">
        <defs>
          ${defsBlock}
        </defs>
        ${textVignette}
        ${videoFrameOutline}
        ${playButton}
        ${backgroundShape}
        ${badgeHtml}
        
        <!-- Multi-line wrapped text -->
        <text x="${Math.round(width * 0.5)}" y="${cardY + 45}" ${textAttrs} text-anchor="middle" dominant-baseline="auto">
          ${lines.map((line, idx) => {
            let fillAttr = ''
            if (thumbnailStyle === 'clean-overlay' && idx === 0) {
              fillAttr = 'fill="#ffff00"'
            } else if (thumbnailStyle === 'glass-dark' && idx === 0) {
              fillAttr = 'fill="#fbbf24"'
            }
            return `<tspan x="${Math.round(width * 0.5)}" dy="${idx === 0 ? 0 : 42}" ${fillAttr}>${escapeXml(line.toUpperCase())}</tspan>`
          }).join('')}
        </text>
      </svg>`
  }

  const overlayBuffer = Buffer.from(textSvg)

  // 4. Combine all layers
  await sharp(bgBuffer)
    .composite([
      { input: fgBuffer, top: fgTop, left: 0 },
      { input: overlayBuffer, top: 0, left: 0 }
    ])
    .jpeg({ quality: 85 })
    .toFile(outputPath)

  return outputPath
}

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/**
 * Membungkus teks panjang menjadi baris-baris ASS dengan hard line break (\N).
 * @param {string} text - Teks yang akan dibungkus
 * @param {number} maxChars - Maksimal karakter per baris
 * @param {number} maxLines - Maksimal jumlah baris
 */
function wrapAssText(text, maxChars = 30, maxLines = 2) {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
  const words = escaped.split(' ')
  const resultLines = []
  let currentLine = ''
  for (const word of words) {
    const test = currentLine ? `${currentLine} ${word}` : word
    if (test.length <= maxChars) {
      currentLine = test
    } else {
      if (currentLine) resultLines.push(currentLine)
      currentLine = word
    }
  }
  if (currentLine) resultLines.push(currentLine)
  return resultLines.slice(0, maxLines).join('\\N')
}

/**
 * Menghasilkan file subtitle ASS dengan karaoke kata per kata,
 * title card headline di awal klip, dan CTA overlay di akhir klip.
 *
 * @param {string[]} words - Array kata dengan timestamp
 * @param {string} outputPath - Path output file .ass
 * @param {number} width - Lebar video (px)
 * @param {number} height - Tinggi video (px)
 * @param {string} subtitleStyle - Preset gaya subtitle karaoke
 * @param {string} headline - Judul klip untuk title card (opsional)
 * @param {number} clipDuration - Durasi total klip dalam detik (opsional)
 * @param {string} ctaText - Teks CTA untuk overlay akhir (opsional)
 */
export function generateSubtitle(words, outputPath, width = 720, height = 1280, subtitleStyle = 'tiktok-yellow', headline = '', clipDuration = 0, ctaText = '') {
  let fontname = 'Montserrat-Bold'
  let fontsize = 36
  let primaryColour = '&H0000FFFF' // Highlight (warna karaoke saat kata diucapkan)
  let secondaryColour = '&H00FFFFFF' // Normal (warna dasar kata)
  let outlineColour = '&H00000000'
  let backColour = '&H80000000'
  let borderStyle = 1 // 1 = outline + shadow, 3 = opaque box background
  let outline = 3
  let shadow = 2

  if (subtitleStyle === 'neon-green') {
    fontname = 'Montserrat-Bold'
    fontsize = 36
    primaryColour = '&H0033FF33'
    secondaryColour = '&H00FFFFFF'
    outline = 3
    shadow = 2
  } else if (subtitleStyle === 'cyberpunk') {
    fontname = 'TrebuchetMS-Bold'
    fontsize = 36
    primaryColour = '&H00FFFF33' // Neon Cyan
    secondaryColour = '&H000088FF' // Neon Orange
    outlineColour = '&H00111111'
    outline = 3
    shadow = 1
  } else if (subtitleStyle === 'hormozi-box') {
    fontname = 'Arial'
    fontsize = 36
    primaryColour = '&H0000FFFF' // Yellow highlight
    secondaryColour = '&H00FFFFFF' // White normal
    backColour = '&HBB000000' // Semi-transparent black box background
    borderStyle = 3
    outline = 5
    shadow = 0
  } else if (subtitleStyle === 'classic-white') {
    fontname = 'Montserrat-Bold'
    fontsize = 34
    primaryColour = '&H00FFFFFF'
    secondaryColour = '&H00CCCCCC'
    outline = 2
    shadow = 1
  } else if (subtitleStyle === 'hot-pink') {
    fontname = 'Montserrat-Bold'
    fontsize = 36
    primaryColour = '&H00FF66FF'
    secondaryColour = '&H00FFFFFF'
    outline = 3
    shadow = 2
  }

  // Ukuran font dan margin untuk overlay kontekstual (proporsional terhadap resolusi)
  const titleFontSize  = Math.max(20, Math.round(width * 0.042))  // ~30px pada 720p
  const ctaFontSize    = Math.max(16, Math.round(width * 0.030))  // ~22px pada 720p
  const titleMarginV   = Math.max(25, Math.round(height * 0.038)) // ~49px dari atas pada 1280p
  const ctaMarginV     = Math.max(20, Math.round(height * 0.055)) // ~71px dari bawah pada 1280p
  const charsPerLine   = Math.max(20, Math.round(width / 22))     // ~33 chars pada 720p

  const lines = []
  lines.push('[Script Info]')
  lines.push('Title: Cliper Subtitles')
  lines.push('ScriptType: v4.00+')
  lines.push('WrapStyle: 0') // Smart word-wrap agar judul panjang tidak terpotong
  lines.push(`PlayResX: ${width}`)
  lines.push(`PlayResY: ${height}`)
  lines.push('')
  lines.push('[V4+ Styles]')
  lines.push('Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding')

  const marginV = Math.round(height * 0.25)
  // Style karaoke utama
  lines.push(`Style: Default,${fontname},${fontsize},${primaryColour},${secondaryColour},${outlineColour},${backColour},1,0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},2,40,40,${marginV},1`)
  // Style title card: atas-tengah, kotak gelap semi-transparan, teks putih tebal
  lines.push(`Style: Title,Arial,${titleFontSize},&H00FFFFFF,&H000000FF,&H00000000,&HA8000000,1,0,0,0,100,100,0.5,0,3,10,0,8,30,30,${titleMarginV},1`)
  // Style CTA: bawah-tengah, kotak indigo semi-transparan, teks kuning
  lines.push(`Style: CTA,Arial,${ctaFontSize},&H0000EEFF,&H000000FF,&H00000000,&H99000000,1,0,0,0,100,100,0,0,3,6,0,2,30,30,${ctaMarginV},1`)

  lines.push('')
  lines.push('[Events]')
  lines.push('Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text')

  // ─── Title Card Overlay (awal klip, fade in 400ms, fade out 600ms) ──────────
  if (headline && headline.trim() && clipDuration > 4) {
    const titleEnd = Math.min(3.8, clipDuration - 1.0)
    const wrappedTitle = wrapAssText(headline.trim(), charsPerLine, 2)
    lines.push(`Dialogue: 0,${secondsToAss(0.30)},${secondsToAss(titleEnd)},Title,,0,0,0,,{\\fad(400,600)}${wrappedTitle}`)
  }

  // ─── Karaoke Subtitle Events ─────────────────────────────────────────────────
  for (let i = 0; i < words.length; i += 3) {
    const group = words.slice(i, i + 3)
    const start = group[0].start
    const end = group[group.length - 1].end + 0.1

    let karaokeText = ''
    for (let j = 0; j < group.length; j++) {
      const w = group[j]
      let durationSeconds
      if (j < group.length - 1) {
        durationSeconds = group[j + 1].start - w.start
      } else {
        durationSeconds = w.end - w.start
      }
      const cs = Math.max(1, Math.round(durationSeconds * 100))
      karaokeText += `{\\kf${cs}}${escapeAss(w.word)} `
    }

    lines.push(`Dialogue: 0,${secondsToAss(start)},${secondsToAss(end)},Default,,0,0,0,,${karaokeText.trim()}`)
  }

  // ─── CTA Overlay (3 detik terakhir, fade in 500ms, fade out 400ms) ──────────
  if (ctaText && ctaText.trim() && clipDuration > 6) {
    const ctaStart = Math.max(clipDuration - 3.0, 0)
    const ctaEnd   = clipDuration - 0.15
    const wrappedCta = wrapAssText(ctaText.trim(), Math.round(charsPerLine * 1.1), 2)
    lines.push(`Dialogue: 0,${secondsToAss(ctaStart)},${secondsToAss(ctaEnd)},CTA,,0,0,0,,{\\fad(500,400)}${wrappedCta}`)
  }

  const content = lines.join('\r\n')
  writeFileSync(outputPath, content, 'utf-8')
  return outputPath
}

function secondsToAss(sec) {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return `${String(h).padStart(1, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`
}

function escapeAss(str) {
  return str.replace(/{/g, '\\{').replace(/}/g, '\\}')
}

export function selectRandomBacksound() {
  try {
    const files = readdirSync(BACKSOUND_DIR)
      .filter((f) => f.endsWith('.mp3') || f.endsWith('.wav') || f.endsWith('.m4a'))
    if (files.length === 0) return null
    return join(BACKSOUND_DIR, files[Math.floor(Math.random() * files.length)])
  } catch {
    return null
  }
}

export function getFaceTrackingCropExpr(videoPath) {
  return new Promise((resolve, reject) => {
    const pythonScript = join(__dirname, 'face_detector.py')
    const proc = spawn('python', [
      esc(pythonScript),
      '--video', esc(videoPath),
      '--sample_interval', '0.2'
    ])

    let stdout = ''
    let stderr = ''
    proc.stdout.on('data', (d) => { stdout += d.toString() })
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) {
        try {
          const startIdx = stdout.indexOf('{')
          const endIdx = stdout.lastIndexOf('}')
          if (startIdx === -1 || endIdx === -1) {
            throw new Error("Tidak menemukan objek JSON di output stdout")
          }
          const jsonStr = stdout.substring(startIdx, endIdx + 1)
          const res = JSON.parse(jsonStr)
          if (res.error) {
            reject(new Error(res.error))
          } else {
            resolve(res)
          }
        } catch (err) {
          reject(new Error(`Gagal parsing output detector wajah: ${err.message}. Output: ${stdout}`))
        }
      } else {
        reject(new Error(`Proses deteksi wajah gagal (kode ${code}): ${stderr}`))
      }
    })

    proc.on('error', (err) => {
      reject(new Error(`Gagal menjalankan python detector: ${err.message}`))
    })
  })
}

export function renderFinalClip(videoPath, bgImagePath, subPath, backsoundPath, duration, outputPath, width = 720, height = 1280, useSubtitles = true, reframeMode = 'blur+face', cropFilter = '', zoomIntervals = []) {
  return new Promise((resolve, reject) => {
    const workDir = dirname(outputPath)
    const subName = `sub_${Date.now()}.ass`
    const localSub = join(workDir, subName)
    if (useSubtitles) {
      copyFileSync(subPath, localSub)
    }

    const hasBacksound = !!backsoundPath
    const fadeOutStart = Math.max(0, duration - 0.5)

    // Tentukan apakah mode ini membutuhkan blur background sebagai input
    const needsBlurBg = reframeMode === 'blur' || reframeMode === 'blur+face'
    // Tentukan apakah mode ini membutuhkan face-tracked crop
    const needsFaceCrop = (reframeMode === 'face' || reframeMode === 'blur+face') && cropFilter

    let aspects = []
    let lastVideoLabel = '[0:v]'

    if (reframeMode === 'blur+face') {
      const finalCrop = cropFilter || `crop='trunc(min(in_w,in_h*9/16)/2)*2':in_h:'(in_w-out_w)/2':0`
      
      // Hitung interval full screen secara programmatik agar bergantian antara full screen (70%) dan blur (30%)
      const fullScreenIntervals = [[0.0, 3.0]] // Mulai dengan 3 detik awal full screen
      let t = 5.0; // Detik 3.0 ke 5.0 adalah widescreen blur (2 detik jeda)
      while (t < duration) {
        let end = t + 7.0; // 7 detik full screen
        if (end > duration) end = duration;
        if (end - t >= 0.5) {
          fullScreenIntervals.push([t, end]);
        }
        t = end + 2.0; // 2 detik widescreen blur
      }

      if (fullScreenIntervals.length > 0) {
        const enableExpr = fullScreenIntervals.map(([start, end]) => `between(t,${start.toFixed(2)},${end.toFixed(2)})`).join('+')
        aspects.push(
          // Layer zoom (full-screen crop wajah/tengah)
          `[0:v]${finalCrop},scale=${width}:${height}:flags=lanczos[fg_zoom]`,
          // Layer fit (video asli fit lebar)
          `[0:v]scale='min(${width},dar*${height})':'min(${height},${height}/dar)':force_original_aspect_ratio=decrease:flags=lanczos[fg_fit]`,
          // Overlay layer fit di atas blur background
          `[1:v][fg_fit]overlay=(W-w)/2:(H-h)/2[bg_fit]`,
          // Overlay layer zoom di atas layer fit hanya pada interval zoom
          `[bg_fit][fg_zoom]overlay=0:0:enable='${enableExpr}'[bgv]`
        )
        lastVideoLabel = '[bgv]'
      } else {
        // Fallback jika video terlalu pendek: selalu tampilkan mode blur fit
        aspects.push(
          `[0:v]scale='min(${width},dar*${height})':'min(${height},${height}/dar)':force_original_aspect_ratio=decrease:flags=lanczos[fg_fit]`,
          `[1:v][fg_fit]overlay=(W-w)/2:(H-h)/2[bgv]`
        )
        lastVideoLabel = '[bgv]'
      }
    } else if (reframeMode === 'face' && cropFilter) {
      // Mode FACE ONLY: crop wajah dinamis, scale ke canvas penuh, tanpa blur bg
      aspects.push(
        `[0:v]${cropFilter},scale=${width}:${height}:flags=lanczos[fg]`
      )
      lastVideoLabel = '[fg]'
    } else {
      // Mode BLUR (default) atau fallback: blur bg statis + center-crop video
      aspects.push(
        `[0:v]scale='min(${width},dar*${height})':'min(${height},${height}/dar)':force_original_aspect_ratio=decrease:flags=lanczos[fg]`,
        `[1:v][fg]overlay=(W-w)/2:(H-h)/2[bgv]`
      )
      lastVideoLabel = '[bgv]'
    }

    const subtitleFilter = useSubtitles ? `subtitles=${subName},` : ''
    aspects.push(
      `${lastVideoLabel}${subtitleFilter}fade=t=in:st=0:d=0.5,fade=t=out:st=${fadeOutStart}:d=0.5[outv]`
    )

    let audioFilter = `[0:a]afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOutStart}:d=0.5[afaded]`
    let audioMap = '[afaded]'

    // Indeks audio backsound: 1 jika face-only (tidak ada input bgImage), 2 jika ada bgImage
    const backsoundInputIdx = (reframeMode === 'face' && cropFilter) ? '1' : '2'

    if (hasBacksound) {
      aspects.push(
        `[${backsoundInputIdx}:a]volume=0.12[a_bg]`,
        `[afaded][a_bg]sidechaincompress=threshold=0.015:ratio=8:attack=3:release=50:makeup=1.5[outa]`,
      )
      audioFilter = `[0:a]afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOutStart}:d=0.5[afaded]`
      audioMap = '[outa]'
    }

    const args = [
      '-i', esc(videoPath),
    ]
    // Tambahkan bgImage sebagai input hanya jika mode memerlukan blur background
    if (needsBlurBg) {
      args.push('-i', esc(bgImagePath))
    }
    if (hasBacksound) args.push('-i', esc(backsoundPath))

    args.push(
      '-filter_complex', `${audioFilter};${aspects.join(';')}`,
      '-map', '[outv]',
      '-map', audioMap,
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '18',
      '-threads', '0',
      '-tune', 'fastdecode',
      '-r', '24',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-shortest',
      '-y',
      esc(outputPath),
    )

    const proc = spawn('ffmpeg', args, { cwd: workDir })

    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else {
        const errTail = stderr.slice(-800)
        reject(new Error(`FFmpeg render gagal (kode ${code}): ${errTail}`))
      }
    })

    proc.on('error', () => {
      reject(new Error('FFmpeg tidak ditemukan. Install: winget install FFmpeg'))
    })
  })
}

export function extractAudio(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-hide_banner',
      '-i', inputPath,
      '-vn',
      '-acodec', 'libmp3lame',
      '-ar', '16000',
      '-ac', '1',
      '-b:a', '24k',
      '-y',
      outputPath,
    ])

    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else reject(new Error(`Ekstraksi audio gagal (kode ${code}): ${stderr.slice(-200)}`))
    })

    proc.on('error', () => {
      reject(new Error('FFmpeg tidak ditemukan. Install: winget install FFmpeg'))
    })
  })
}

export function generateIntroVideo(imagePath, audioPath, duration, outputPath, width = 720, height = 1280) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-loop', '1',
      '-i', esc(imagePath),
      '-i', esc(audioPath),
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-tune', 'stillimage',
      '-t', String(duration),
      '-pix_fmt', 'yuv420p',
      '-r', '24',
      '-vf', `scale=${width}:${height}:flags=lanczos`,
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-shortest',
      '-y',
      esc(outputPath)
    ])

    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else reject(new Error(`FFmpeg intro render gagal (kode ${code}): ${stderr.slice(-200)}`))
    })

    proc.on('error', (err) => {
      reject(err)
    })
  })
}

export function concatVideos(video1, video2, outputPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-i', esc(video1),
      '-i', esc(video2),
      '-filter_complex', '[0:v][0:a][1:v][1:a] concat=n=2:v=1:a=1 [v][a]',
      '-map', '[v]',
      '-map', '[a]',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '18',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-y',
      esc(outputPath)
    ])

    let stderr = ''
    proc.stderr.on('data', (d) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code === 0) resolve(outputPath)
      else reject(new Error(`FFmpeg concat gagal (kode ${code}): ${stderr.slice(-200)}`))
    })

    proc.on('error', (err) => {
      reject(err)
    })
  })
}
