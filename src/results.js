'use strict';

const fs = require('fs');
const path = require('path');

const RESULTS_FILE = path.join(__dirname, '..', 'results.json');

function loadResults() {
  if (!fs.existsSync(RESULTS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function saveResult(entry) {
  const results = loadResults();
  results.push(entry);
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
}

function saveResults(entries) {
  const results = loadResults();
  results.push(...entries);
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
}

/**
 * Считает агрегированную статистику из results.json
 */
function computeStats() {
  const results = loadResults();
  if (!results.length) return null;

  // группируем по адресу
  const wallets = {};
  for (const r of results) {
    if (!wallets[r.address]) wallets[r.address] = [];
    wallets[r.address].push(r);
  }

  let totalRuns = 0;
  let successRuns = 0;
  let totalTickets = 0;
  let totalRedeemed = 0;
  const prizesByType = {};  // { points: 1500, usdsc: 200 }
  const walletStats = [];

  for (const [address, runs] of Object.entries(wallets)) {
    let walletTickets = 0;
    let walletRedeemed = 0;
    const walletPrizes = {};
    let walletSuccess = 0;

    for (const run of runs) {
      totalRuns++;
      if (run.success) {
        successRuns++;
        walletSuccess++;
      }
      walletTickets += run.tickets_found || 0;
      walletRedeemed += run.tickets_redeemed || 0;
      totalTickets += run.tickets_found || 0;
      totalRedeemed += run.tickets_redeemed || 0;

      for (const prize of (run.prizes || [])) {
        if (!prize.error && prize.type && prize.amount != null) {
          prizesByType[prize.type] = (prizesByType[prize.type] || 0) + prize.amount;
          walletPrizes[prize.type] = (walletPrizes[prize.type] || 0) + prize.amount;
        }
      }
    }

    walletStats.push({
      address,
      runs: runs.length,
      successRuns: walletSuccess,
      ticketsFound: walletTickets,
      ticketsRedeemed: walletRedeemed,
      prizes: walletPrizes,
      lastRun: runs[runs.length - 1]?.timestamp || '—',
    });
  }

  return {
    totalRuns,
    successRuns,
    totalTickets,
    totalRedeemed,
    prizesByType,
    wallets: walletStats,
    firstRun: results[0]?.timestamp || '—',
    lastRun: results[results.length - 1]?.timestamp || '—',
  };
}

module.exports = { loadResults, saveResult, saveResults, computeStats };
