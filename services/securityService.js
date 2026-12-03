let rateLimit = null;
try { rateLimit = require('express-rate-limit'); } catch (e) {}
let winston = null;
try { winston = require('winston'); } catch (e) {}

// Structured logger with size-capped rotation (max 10MB per file, max 5 files = 50MB ceiling)
const logger = winston ? winston.createLogger({
  level: 'info',
  format: winston.format.json(),
  defaultMeta: { service: 'ai-scanner' },
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({
      filename: 'logs/scan-errors.log',
      maxsize: 10 * 1024 * 1024, // 10 MB per file
      maxFiles: 5,               // keep at most 5 rotated files
      tailable: true
    })
  ]
}) : {
  info: (...args) => console.log('[INFO]', ...args),
  warn: (...args) => console.warn('[WARN]', ...args),
  error: (...args) => console.error('[ERROR]', ...args)
};

// Rate limiter for scan endpoints
const scanLimiter = rateLimit ? rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { success: false, error: 'Rate limit exceeded. Max 30 scans per 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false
}) : (req, res, next) => next();

// File upload sanitizer
function sanitizeFileName(name) {
  if (!name) return 'upload';
  return name.replace(/[^a-zA-Z0-9_.-]/g, '').substring(0, 200);
}

module.exports = { logger, scanLimiter, sanitizeFileName };
