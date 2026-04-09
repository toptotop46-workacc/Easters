'use strict';

const { ProxyAgent } = require('undici');
const { privateKeyToAccount } = require('viem/accounts');
const { log } = require('./logger');

const DYNAMIC_ENV_ID = '740c1c57-7fa3-4da0-99f7-bae832bfe159';
const DYNAMIC_BASE = `https://app.dynamicauth.com/api/v0/sdk/${DYNAMIC_ENV_ID}`;
const API_BASE = 'https://api-app.startale.com/api/v1';
const ORIGIN = 'https://app.startale.com';
const CHAIN_ID = '1868';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';

// ─── Proxy ────────────────────────────────────────────────────────────────────
function parseProxy(line) {
  // format: host:port:user:pass
  const parts = line.trim().split(':');
  if (parts.length < 4) return null;
  const [host, port, user, pass] = parts;
  return `http://${user}:${pass}@${host}:${port}`;
}

function makeDispatcher(proxyUrl) {
  return new ProxyAgent(proxyUrl);
}

// ─── HTTP ─────────────────────────────────────────────────────────────────────
async function apiRequest(url, opts = {}, dispatcher) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/plain, */*',
    'Origin': ORIGIN,
    'Referer': ORIGIN + '/',
    'User-Agent': UA,
    ...opts.headers,
  };

  const fetchOpts = {
    method: opts.method || 'GET',
    headers,
    dispatcher,
  };
  if (opts.body) fetchOpts.body = JSON.stringify(opts.body);

  const res = await fetch(url, fetchOpts);
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, data });
  return data;
}

// ─── SIWE ─────────────────────────────────────────────────────────────────────
function buildSIWEMessage(address, nonce) {
  return [
    `app.startale.com wants you to sign in with your Ethereum account:`,
    address,
    ``,
    `Welcome to Startale. Signing is the only way we can truly know that you are the owner of the wallet you are connecting. Signing is a safe, gas-less transaction that does not in any way give Startale permission to perform any transactions with your wallet.`,
    ``,
    `URI: ${ORIGIN}/log-in`,
    `Version: 1`,
    `Chain ID: ${CHAIN_ID}`,
    `Nonce: ${nonce}`,
    `Issued At: ${new Date().toISOString()}`,
    `Request ID: ${DYNAMIC_ENV_ID}`,
  ].join('\n');
}

async function authenticate(privateKey, dispatcher) {
  const account = privateKeyToAccount(privateKey);

  // 1. Get nonce
  const { nonce } = await apiRequest(`${DYNAMIC_BASE}/nonce`, {}, dispatcher);

  // 2. Connect
  await apiRequest(`${DYNAMIC_BASE}/connect`, {
    method: 'POST',
    body: {
      address: account.address,
      chain: 'EVM',
      provider: 'browserExtension',
      walletName: 'metamask',
      authMode: 'connect-and-sign',
    },
  }, dispatcher);

  // 3. Sign SIWE
  const messageToSign = buildSIWEMessage(account.address, nonce);
  const signedMessage = await account.signMessage({ message: messageToSign });

  // 4. Verify → JWT
  const resp = await apiRequest(`${DYNAMIC_BASE}/verify`, {
    method: 'POST',
    body: {
      signedMessage,
      messageToSign,
      publicWalletAddress: account.address,
      chain: 'EVM',
      walletName: 'metamask',
      walletProvider: 'browserExtension',
      network: CHAIN_ID,
      additionalWalletAddresses: [],
    },
  }, dispatcher);

  const jwt = resp.jwt || resp.token;
  if (!jwt) throw new Error('JWT не получен: ' + JSON.stringify(resp));

  return { jwt, address: account.address };
}

// ─── Easter API ───────────────────────────────────────────────────────────────
async function getTickets(jwt, dispatcher) {
  const data = await apiRequest(`${API_BASE}/ticket`, {
    headers: { Authorization: `Bearer ${jwt}` },
  }, dispatcher);
  return data.tickets || [];
}

async function redeemTicket(ticketId, jwt, dispatcher) {
  return apiRequest(`${API_BASE}/ticket/${ticketId}/redeem`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${jwt}` },
  }, dispatcher);
}

// ─── Main wallet runner ───────────────────────────────────────────────────────
function randomDelay(minMs, maxMs) {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(r => setTimeout(r, ms));
}

/**
 * Обрабатывает один кошелёк: авторизация + redeem всех тикетов
 * @param {object} [delayConfig] - { minMs, maxMs } задержка между тикетами
 * @returns {{ address, success, tickets_found, tickets_redeemed, prizes, error }}
 */
async function processWallet(privateKey, proxyLine, delayConfig = null) {
  const proxyUrl = parseProxy(proxyLine);
  const dispatcher = proxyUrl ? makeDispatcher(proxyUrl) : undefined;
  const proxyHost = proxyLine.split(':')[0];

  let address = '?';
  try {
    const account = privateKeyToAccount(privateKey);
    address = account.address;

    log.step(`[${address.slice(0, 10)}...] Авторизация (прокси: ${proxyHost})`);
    const { jwt } = await authenticate(privateKey, dispatcher);

    const tickets = await getTickets(jwt, dispatcher);
    const unused = tickets.filter(t => !t.is_used);
    const used = tickets.filter(t => t.is_used).length;

    log.info(`[${address.slice(0, 10)}...] Тикеты: всего ${tickets.length}, новых ${unused.length}, использованных ${used}`);

    if (unused.length === 0) {
      return { address, success: true, tickets_found: 0, tickets_redeemed: 0, prizes: [], error: null };
    }

    const prizes = [];
    for (const ticket of unused) {
      try {
        const result = await redeemTicket(ticket.id, jwt, dispatcher);
        const prize = result.ticket || result;
        prizes.push({
          ticketId: ticket.id,
          amount: prize.amount,
          type: prize.type || 'unknown',
          hasClaimed: prize.hasClaimed || false,
        });
        log.egg(`[${address.slice(0, 10)}...] Тикет #${ticket.id} → ${prize.amount} ${prize.type}`);

        // случайная задержка между тикетами
        if (delayConfig && ticket !== unused[unused.length - 1]) {
          await randomDelay(delayConfig.minMs, delayConfig.maxMs);
        }
      } catch (err) {
        log.error(`[${address.slice(0, 10)}...] Ошибка редима тикета #${ticket.id}: ${err.message}`);
        prizes.push({ ticketId: ticket.id, amount: null, type: null, hasClaimed: false, error: err.message });
      }
    }

    const redeemed = prizes.filter(p => !p.error).length;
    if (redeemed > 0) {
      log.success(`[${address.slice(0, 10)}...] Готово! Открыто яиц: ${redeemed}/${unused.length}`);
    } else if (unused.length > 0) {
      log.warn(`[${address.slice(0, 10)}...] Яиц открыто: 0/${unused.length}`);
    }

    return {
      address,
      success: true,
      tickets_found: unused.length,
      tickets_redeemed: redeemed,
      prizes,
      error: null,
    };
  } catch (err) {
    log.error(`[${address.slice(0, 10)}...] Ошибка: ${err.message}`);
    return { address, success: false, tickets_found: 0, tickets_redeemed: 0, prizes: [], error: err.message };
  }
}

module.exports = { processWallet, parseProxy };
