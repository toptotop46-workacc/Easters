'use strict';

const { log } = require('./src/logger');
const { showMainMenu } = require('./src/menu');

process.on('SIGINT', () => {
  console.log('\n');
  log.info('До свидания!');
  process.exit(0);
});

process.on('SIGTERM', () => {
  log.info('До свидания!');
  process.exit(0);
});

async function main() {
  log.banner();
  await showMainMenu();
}

main().catch(err => {
  log.error(`Критическая ошибка: ${err.message}`);
  process.exit(1);
});
