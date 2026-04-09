'use strict';

const R = '\x1b[0m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const GRAY = '\x1b[90m';
const BOLD = '\x1b[1m';
const MAGENTA = '\x1b[35m';

function ts() {
  return new Date().toISOString().replace('T', ' ').split('.')[0];
}

const log = {
  info:    (msg) => console.log(`${GRAY}${ts()}${R} ${BOLD}INFO${R}    ${msg}`),
  success: (msg) => console.log(`${GRAY}${ts()}${R} ${GREEN}${BOLD}✓ OK${R}    ${msg}`),
  error:   (msg) => console.log(`${GRAY}${ts()}${R} ${RED}${BOLD}✗ ERR${R}   ${msg}`),
  warn:    (msg) => console.log(`${GRAY}${ts()}${R} ${YELLOW}${BOLD}WARN${R}    ${msg}`),
  step:    (msg) => console.log(`${GRAY}${ts()}${R} ${CYAN}${BOLD}STEP${R}    ${msg}`),
  egg:     (msg) => console.log(`${GRAY}${ts()}${R} ${MAGENTA}${BOLD}🥚 EGG${R}  ${msg}`),
  divider: ()    => console.log(`${GRAY}${'─'.repeat(70)}${R}`),
  banner:  ()    => {
    console.log(`\n${CYAN}${BOLD}`);
    console.log(`  ███████╗ █████╗ ███████╗████████╗███████╗██████╗`);
    console.log(`  ██╔════╝██╔══██╗██╔════╝╚══██╔══╝██╔════╝██╔══██╗`);
    console.log(`  █████╗  ███████║███████╗   ██║   █████╗  ██████╔╝`);
    console.log(`  ██╔══╝  ██╔══██║╚════██║   ██║   ██╔══╝  ██╔══██╗`);
    console.log(`  ███████╗██║  ██║███████║   ██║   ███████╗██║  ██║`);
    console.log(`  ╚══════╝╚═╝  ╚═╝╚══════╝   ╚═╝   ╚══════╝╚═╝  ╚═╝`);
    console.log(`${R}`);
    console.log(`  ${BOLD}${MAGENTA}🥚 Startale Easter Egg Bot${R}  ${GRAY}v1.0${R}\n`);
  },
};

module.exports = { log };
