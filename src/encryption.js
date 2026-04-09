'use strict';

const crypto = require('crypto');
const fs = require('fs');
const { log } = require('./logger');

const ALGORITHM = 'aes-256-cbc';
const ENCRYPTED_FILE = 'keys.encrypted';
const SALT_FILE = 'keys.salt';

function deriveKey(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
}

function encryptKeys(privateKeys, password) {
  const salt = crypto.randomBytes(32);
  const key = deriveKey(password, salt);
  const iv = crypto.randomBytes(16);

  const data = privateKeys.join('\n');
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(data, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  fs.writeFileSync(ENCRYPTED_FILE, iv.toString('hex') + ':' + encrypted);
  fs.writeFileSync(SALT_FILE, salt.toString('hex'));
}

function decryptKeys(password) {
  if (!fs.existsSync(ENCRYPTED_FILE) || !fs.existsSync(SALT_FILE)) {
    throw new Error('Зашифрованные файлы не найдены');
  }
  try {
    const salt = Buffer.from(fs.readFileSync(SALT_FILE, 'utf8'), 'hex');
    const key = deriveKey(password, salt);
    const raw = fs.readFileSync(ENCRYPTED_FILE, 'utf8');
    const [ivHex, enc] = raw.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    let decrypted = decipher.update(enc, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted.split('\n').filter(k => k.trim());
  } catch {
    throw new Error('WRONG_PASSWORD');
  }
}

function hasEncryptedKeys() {
  return fs.existsSync(ENCRYPTED_FILE) && fs.existsSync(SALT_FILE);
}

function hasPlainKeys() {
  return fs.existsSync('keys.txt');
}

function loadPlainKeys() {
  const content = fs.readFileSync('keys.txt', 'utf8');
  const keys = [];
  for (const line of content.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const k = t.startsWith('0x') ? t : '0x' + t;
    if (/^0x[a-fA-F0-9]{64}$/.test(k)) keys.push(k);
  }
  if (!keys.length) throw new Error('Не найдено валидных ключей в keys.txt');
  return keys;
}

// Скрытый ввод пароля в терминале
function promptPasswordHidden(message) {
  return new Promise((resolve) => {
    let password = '';
    let resolved = false;

    const sigintHandler = () => {
      if (!resolved) {
        resolved = true;
        cleanup();
        process.stdout.write('\n');
        log.info('До свидания!');
        process.exit(0);
      }
    };

    const keyHandler = (char) => {
      if (resolved) return;
      if (char === '\u0003') { sigintHandler(); return; }
      if (char === '\r' || char === '\n') {
        process.stdout.write('\n');
        cleanup();
        if (!resolved) { resolved = true; resolve(password); }
        return;
      }
      if (char === '\u007f' || char === '\b') {
        if (password.length > 0) { password = password.slice(0, -1); process.stdout.write('\b \b'); }
        return;
      }
      if (char.length === 1) {
        const code = char.charCodeAt(0);
        if (code >= 32 && code < 127) { password += char; process.stdout.write('*'); }
      }
    };

    const cleanup = () => {
      process.removeListener('SIGINT', sigintHandler);
      process.stdin.removeListener('data', keyHandler);
      if (process.stdin.isRaw) process.stdin.setRawMode(false);
    };

    process.prependListener('SIGINT', sigintHandler);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdout.write(message);
    process.stdin.on('data', keyHandler);
  });
}

async function promptPasswordWithConfirm() {
  const pass1 = await promptPasswordHidden('  Введите пароль: ');
  const pass2 = await promptPasswordHidden('  Подтвердите пароль: ');
  if (pass1 !== pass2) throw new Error('Пароли не совпадают');
  if (pass1.length < 6) throw new Error('Пароль должен быть не менее 6 символов');
  return pass1;
}

async function promptPasswordWithRetry() {
  while (true) {
    try {
      const pass = await promptPasswordHidden('  Введите пароль: ');
      const keys = decryptKeys(pass);
      return keys;
    } catch (err) {
      if (err.message === 'WRONG_PASSWORD') {
        log.warn('Неверный пароль. Попробуйте снова.');
        continue;
      }
      throw err;
    }
  }
}

async function migrateAndEncrypt() {
  const keys = loadPlainKeys();
  log.info(`Найдено ${keys.length} ключей в keys.txt`);
  const pass = await promptPasswordWithConfirm();
  encryptKeys(keys, pass);
  log.success(`Ключи зашифрованы → ${ENCRYPTED_FILE}`);
  log.warn('Удалите keys.txt вручную для безопасности');
}

module.exports = {
  encryptKeys,
  decryptKeys,
  hasEncryptedKeys,
  hasPlainKeys,
  loadPlainKeys,
  promptPasswordHidden,
  promptPasswordWithRetry,
  promptPasswordWithConfirm,
  migrateAndEncrypt,
};
