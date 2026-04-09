'use strict';

const fs = require('fs');
const prompts = require('prompts');
const { log } = require('./logger');
const { hasEncryptedKeys, hasPlainKeys, loadPlainKeys, promptPasswordWithRetry, migrateAndEncrypt } = require('./encryption');
const { processWallet } = require('./api');
const { saveResult, computeStats } = require('./results');

const BOLD = '\x1b[1m';
const R = '\x1b[0m';
const GREEN = '\x1b[32m';
const CYAN = '\x1b[36m';
const YELLOW = '\x1b[33m';
const GRAY = '\x1b[90m';
const MAGENTA = '\x1b[35m';

// Ctrl+C хэндлер для prompts
const onCancel = () => {
  console.log('\n\nПрерывание...');
  log.info('До свидания!');
  process.exit(0);
};

// ─── Загрузка ключей ──────────────────────────────────────────────────────────
async function loadKeys() {
  if (hasEncryptedKeys()) {
    log.info('Найдены зашифрованные ключи. Введите пароль:');
    return promptPasswordWithRetry();
  }
  if (hasPlainKeys()) {
    log.warn('keys.txt найден (незашифрован). Рекомендуется зашифровать через меню.');
    return loadPlainKeys();
  }
  log.error('Не найдены ключи! Создайте keys.txt или зашифруйте через меню.');
  process.exit(1);
}

// ─── Загрузка прокси ─────────────────────────────────────────────────────────
function loadProxies() {
  if (!fs.existsSync('proxy.txt')) {
    log.warn('proxy.txt не найден, работаем без прокси');
    return [];
  }
  return fs.readFileSync('proxy.txt', 'utf8')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
}

function randomProxy(proxies) {
  if (!proxies.length) return null;
  return proxies[Math.floor(Math.random() * proxies.length)];
}

// ─── Задержка ────────────────────────────────────────────────────────────────
function sleep(minMs, maxMs) {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, ms));
}

// ─── Запуск ───────────────────────────────────────────────────────────────────
async function runRedeem(keys, proxies, delayConfig) {
  log.divider();
  log.info(`Запуск: ${keys.length} кошельков | задержка ${delayConfig.minMs / 1000}–${delayConfig.maxMs / 1000}с`);
  log.divider();

  const sessionResults = [];
  let idx = 0;

  for (const key of keys) {
    idx++;
    log.info(`Кошелёк ${idx}/${keys.length}`);

    const proxy = randomProxy(proxies);
    const result = await processWallet(key, proxy || '', delayConfig);
    result.timestamp = new Date().toISOString();
    sessionResults.push(result);

    // сохраняем сразу после каждого кошелька
    saveResult(result);

    if (idx < keys.length) {
      const waitSec = (Math.random() * (delayConfig.maxMs - delayConfig.minMs) + delayConfig.minMs) / 1000;
      log.step(`Ожидание ${waitSec.toFixed(1)}с...`);
      await sleep(delayConfig.minMs, delayConfig.maxMs);
    }
  }

  // Подбить итоги сессии
  log.divider();
  const ok = sessionResults.filter(r => r.success);
  const redeemed = sessionResults.reduce((s, r) => s + r.tickets_redeemed, 0);
  log.success(`Сессия завершена: ${ok.length}/${keys.length} успешно, ${redeemed} яиц открыто`);

  // Призы за сессию
  const sessionPrizes = {};
  for (const r of sessionResults) {
    for (const p of (r.prizes || [])) {
      if (!p.error && p.type && p.amount != null) {
        sessionPrizes[p.type] = (sessionPrizes[p.type] || 0) + p.amount;
      }
    }
  }
  if (Object.keys(sessionPrizes).length > 0) {
    console.log(`\n  ${BOLD}${MAGENTA}Призы за сессию:${R}`);
    for (const [type, amount] of Object.entries(sessionPrizes)) {
      console.log(`    ${YELLOW}${type}${R}:  ${GREEN}${BOLD}${amount}${R}`);
    }
  }

  log.divider();
}

// ─── Статистика ───────────────────────────────────────────────────────────────
function showStats() {
  const stats = computeStats();

  if (!stats) {
    log.warn('Нет данных. Сначала запустите redeem.');
    return;
  }

  log.divider();
  console.log(`${BOLD}${CYAN}  📊 СТАТИСТИКА${R}`);
  log.divider();

  console.log(`  ${BOLD}Всего запусков:${R}      ${stats.totalRuns}  (успешных: ${GREEN}${stats.successRuns}${R})`);
  console.log(`  ${BOLD}Уникальных кошельков:${R} ${stats.wallets.length}`);
  console.log(`  ${BOLD}Тикетов найдено:${R}     ${stats.totalTickets}`);
  console.log(`  ${BOLD}Яиц открыто:${R}         ${GREEN}${stats.totalRedeemed}${R}`);
  console.log(`  ${BOLD}Первый запуск:${R}        ${GRAY}${stats.firstRun}${R}`);
  console.log(`  ${BOLD}Последний запуск:${R}     ${GRAY}${stats.lastRun}${R}`);

  if (Object.keys(stats.prizesByType).length > 0) {
    console.log(`\n  ${BOLD}${MAGENTA}Призы суммарно:${R}`);
    for (const [type, amount] of Object.entries(stats.prizesByType)) {
      console.log(`    ${YELLOW}${type}${R}:  ${GREEN}${BOLD}${amount}${R}`);
    }
  }

  if (stats.wallets.length > 0) {
    console.log(`\n  ${BOLD}По кошелькам:${R}`);
    const header = `  ${'Адрес'.padEnd(44)} ${'Запусков'.padEnd(9)} ${'Яиц'.padEnd(6)} Призы`;
    console.log(`${GRAY}${header}${R}`);
    console.log(`${GRAY}  ${'─'.repeat(80)}${R}`);
    for (const w of stats.wallets) {
      const prizesStr = Object.entries(w.prizes).map(([t, a]) => `${a} ${t}`).join(', ') || '—';
      const status = w.ticketsRedeemed > 0 ? GREEN : GRAY;
      console.log(
        `  ${w.address.padEnd(44)} ${String(w.runs).padEnd(9)} ${status}${String(w.ticketsRedeemed).padEnd(6)}${R} ${prizesStr}`
      );
    }
  }

  log.divider();
}

// ─── Главное меню ─────────────────────────────────────────────────────────────
async function showMainMenu() {
  while (true) {
    console.log('');
    const { action } = await prompts({
      type: 'select',
      name: 'action',
      message: 'Выберите действие:',
      choices: [
        { title: '🥚  Запустить redeem яиц',        value: 'run',      description: 'Авторизация + открытие яиц для всех кошельков' },
        { title: '📊  Статистика',                   value: 'stats',    description: 'Просмотр результатов из results.json' },
        { title: '🔐  Зашифровать keys.txt',          value: 'encrypt',  description: 'Зашифровать приватные ключи паролем' },
        { title: '❌  Выход',                        value: 'exit',     description: 'Завершить программу' },
      ],
    }, { onCancel });

    if (!action) { onCancel(); return; }

    if (action === 'run') {
      await handleRun();
    } else if (action === 'stats') {
      showStats();
    } else if (action === 'encrypt') {
      await handleEncrypt();
    } else if (action === 'exit') {
      log.info('До свидания!');
      process.exit(0);
    }
  }
}

async function handleRun() {
  const { minDelay } = await prompts({
    type: 'number',
    name: 'minDelay',
    message: 'Мин. задержка между яйцами (сек):',
    initial: 1,
    min: 0,
    max: 300,
  }, { onCancel });

  const { maxDelay } = await prompts({
    type: 'number',
    name: 'maxDelay',
    message: 'Макс. задержка между яйцами (сек):',
    initial: Math.max((minDelay || 1), 3),
    min: minDelay || 0,
    max: 300,
  }, { onCancel });

  const delayConfig = {
    minMs: (minDelay || 0) * 1000,
    maxMs: (maxDelay || 3) * 1000,
  };

  const keys = await loadKeys();
  const proxies = loadProxies();

  log.info(`Кошельков: ${keys.length} | Прокси: ${proxies.length}`);

  const { confirm } = await prompts({
    type: 'confirm',
    name: 'confirm',
    message: `Запустить redeem на ${keys.length} кошельках?`,
    initial: true,
  }, { onCancel });

  if (!confirm) {
    log.info('Отменено.');
    return;
  }

  await runRedeem(keys, proxies, delayConfig);
}

async function handleEncrypt() {
  if (!hasPlainKeys()) {
    log.error('Файл keys.txt не найден');
    return;
  }
  if (hasEncryptedKeys()) {
    const { overwrite } = await prompts({
      type: 'confirm',
      name: 'overwrite',
      message: 'Зашифрованные ключи уже существуют. Перезаписать?',
      initial: false,
    }, { onCancel });
    if (!overwrite) return;
  }
  try {
    await migrateAndEncrypt();
  } catch (err) {
    log.error(`Ошибка шифрования: ${err.message}`);
  }
}

module.exports = { showMainMenu };
