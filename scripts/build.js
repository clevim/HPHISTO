#!/usr/bin/env node
/*
 * Build do frontend (sem bundler pesado):
 *  1. Compila os .jsx com esbuild e concatena na ordem original em public/dist/app.js
 *     (antes o Babel standalone compilava tudo no navegador a cada visita).
 *  2. Copia React (produção), Three.js e qrcode-generator para public/vendor/,
 *     eliminando a dependência do unpkg em runtime.
 */
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');

// Ordem importa: cada arquivo usa globais definidos pelos anteriores.
const JSX_ORDER = [
  'js/store/store.jsx',
  'js/ui/ui.jsx',
  'js/ui/buildviz.jsx',
  'js/ui/spool3d.jsx',
  'js/screens/detailed.jsx',
  'js/screens/calculator.jsx',
  'js/screens/manage.jsx',
  'js/screens/orders.jsx',
  'js/app/nfc-modal.jsx',
  'js/screens/calendar.jsx',
  'js/screens/catalog.jsx',
  'js/screens/clients.jsx',
  'js/screens/compare.jsx',
  'js/screens/dashboard.jsx',
  'js/screens/finance.jsx',
  'js/screens/history.jsx',
  'js/screens/quote.jsx',
  'js/screens/settings.jsx',
  'js/app/app.jsx',
  'js/app/cmdk.jsx',
  'js/app/main.jsx',
];

const VENDOR = [
  ['react/umd/react.production.min.js', 'react.production.min.js'],
  ['react-dom/umd/react-dom.production.min.js', 'react-dom.production.min.js'],
  ['three/build/three.module.min.js', 'three.module.min.js'],
  ['qrcode-generator/qrcode.js', 'qrcode.js'],
];

function build() {
  const distDir = path.join(PUB, 'dist');
  const vendorDir = path.join(PUB, 'vendor');
  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(vendorDir, { recursive: true });

  const parts = ['/* HΦSTO — gerado por scripts/build.js; não editar */'];
  for (const rel of JSX_ORDER) {
    const src = fs.readFileSync(path.join(PUB, rel), 'utf8');
    const out = esbuild.transformSync(src, {
      loader: 'jsx',
      jsx: 'transform',
      target: 'es2020',
      sourcefile: rel,
      minifyWhitespace: true,
      minifySyntax: true,
    });
    parts.push(`/* ${rel} */\n${out.code}`);
  }
  // Valida que o bundle concatenado é um script válido (pega globais duplicados)
  const bundle = parts.join('\n');
  try {
    new Function(bundle);
  } catch (e) {
    throw new Error(`Bundle inválido após concatenação: ${e.message}`);
  }
  fs.writeFileSync(path.join(distDir, 'app.js'), bundle);

  for (const [from, to] of VENDOR) {
    fs.copyFileSync(path.join(ROOT, 'node_modules', from), path.join(vendorDir, to));
  }

  const kb = (Buffer.byteLength(bundle) / 1024).toFixed(0);
  console.log(`[build] dist/app.js (${JSX_ORDER.length} arquivos, ${kb} KB) + ${VENDOR.length} libs em vendor/`);
}

if (require.main === module) {
  try {
    build();
  } catch (e) {
    console.error('[build] falhou:', e.message);
    process.exit(1);
  }
}

module.exports = { build, JSX_ORDER, VENDOR };
