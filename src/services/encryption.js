import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

const ALGORITHM = 'aes-256-gcm'
const KEY = Buffer.from(process.env.ENCRYPTION_KEY || 'cliper-default-key-32-chars!!', 'utf-8')

function padKey(key) {
  if (key.length === 32) return key
  if (key.length > 32) return key.slice(0, 32)
  return Buffer.concat([key, Buffer.alloc(32 - key.length, 0)])
}

const ENCRYPTION_KEY = padKey(KEY)

export function encrypt(text) {
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, ENCRYPTION_KEY, iv)
  let encrypted = cipher.update(text, 'utf-8', 'hex')
  encrypted += cipher.final('hex')
  const authTag = cipher.getAuthTag().toString('hex')
  return `${iv.toString('hex')}:${authTag}:${encrypted}`
}

export function decrypt(encoded) {
  const parts = encoded.split(':')
  if (parts.length !== 3) throw new Error('Format encrypted tidak valid')
  const [ivHex, authTagHex, encryptedText] = parts
  const iv = Buffer.from(ivHex, 'hex')
  const authTag = Buffer.from(authTagHex, 'hex')
  const decipher = createDecipheriv(ALGORITHM, ENCRYPTION_KEY, iv)
  decipher.setAuthTag(authTag)
  let decrypted = decipher.update(encryptedText, 'hex', 'utf-8')
  decrypted += decipher.final('utf-8')
  return decrypted
}
