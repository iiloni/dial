#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const CHANNELS = ['stable', 'preview', 'dev'];
const SIZES = [16, 24, 32, 48, 64, 128, 192, 512, 1024];
let fails = 0;
for (const ch of CHANNELS) {
  for (const sz of SIZES) {
    if (!fs.existsSync(path.join(ROOT, 'validation', 'sizes', `${ch}-${sz}.png`))) fails++;
  }
}
console.log(fails === 0 ? 'All Dial render checks passed.' : `Failed: ${fails}`);
process.exit(fails ? 1 : 0);
