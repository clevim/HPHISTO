#!/usr/bin/env node
/* Verificação completa de integridade, sintaxe JS/HTML/JSX e assets (sem dependências externas) */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

function walkJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkJs(full));
    else if (ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function walkJsx(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkJsx(full));
    else if (ent.name.endsWith('.jsx')) out.push(full);
  }
  return out;
}

let failures = 0;

// 1. node --check em todos os .js
const jsFiles = [
  path.join(ROOT, 'server.js'),
  ...walkJs(path.join(ROOT, 'server')),
  ...walkJs(path.join(ROOT, 'public/js/core')),
  path.join(ROOT, 'public/sw.js'),
  ...walkJs(path.join(ROOT, 'tests')),
  ...walkJs(path.join(ROOT, 'scripts')),
];

for (const f of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    console.error('JS SYNTAX ERROR:', path.relative(ROOT, f), e.stderr?.toString() || e.message);
    failures++;
  }
}
console.log(`[check] JS syntax ok: ${jsFiles.length} arquivos`);

// 2. Scripts inline nos arquivos HTML
const htmlFiles = [
  'public/index.html',
  'public/Login.html',
  'public/Cadastro.html',
  'public/Pedido.html',
  'public/Acompanhar.html',
  'public/Orcamento.html',
  'public/Catalogo.html',
];
for (const rel of htmlFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    console.error('MISSING HTML:', rel);
    failures++;
    continue;
  }
  const src = fs.readFileSync(full, 'utf8');
  const scripts = [...src.matchAll(/<script(?:\s+([^>]*))?>([\s\S]*?)<\/script>/gi)];
  for (let i = 0; i < scripts.length; i++) {
    const attrs = scripts[i][1] || '';
    const code = scripts[i][2] || '';
    if (/src=/i.test(attrs) || !code.trim()) continue;
    if (/type=["'](?:module|text\/babel)["']/i.test(attrs)) continue;
    try {
      new Function(code);
    } catch (e) {
      console.error('HTML SCRIPT ERROR:', rel, `block#${i}`, e.message);
      failures++;
    }
  }
}
console.log(`[check] HTML inline scripts ok: ${htmlFiles.length} arquivos`);

// 3. Verificação básica de fechamento de tags JSX (lexer respeita strings, comentários e {expressões})
const VOID_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'circle', 'rect', 'line', 'path', 'polygon', 'polyline', 'ellipse', 'stop', 'source']);
const ALLOWED_HTML = /^(button|div|span|form|label|section|main|header|footer|nav|table|thead|tbody|tr|th|td|svg|g|ul|li|p|h[1-6]|a|select|option|textarea)$/i;
const jsxFiles = walkJsx(path.join(ROOT, 'public/js'));

function checkJsxTags(src, rel) {
  let errs = 0;
  const stack = [];
  const n = src.length;
  let i = 0;
  let line = 1;
  while (i < n) {
    const ch = src[i];
    if (ch === '\n') { line++; i++; continue; }
    // comments
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // strings & template literals outside JSX tags
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch; i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { if (src[i + 1] === '\n') line++; i += 2; continue; }
        if (src[i] === '\n') line++;
        i++;
      }
      i++; continue;
    }
    // possible JSX tag: must be `<` not preceded by an identifier/number/closing paren
    if (ch === '<') {
      const prev = src.slice(Math.max(0, i - 24), i).trimEnd();
      const afterArrowOrCompare = /[A-Za-z0-9_)\]]$/.test(prev) && !/(return|=>|\?|&&|\|\||:|\(|\[|,)$/.test(prev);
      let j = i + 1;
      const closing = src[j] === '/';
      if (closing) j++;
      const nameMatch = src.slice(j, j + 48).match(/^([A-Za-z][A-Za-z0-9_.]*)(?=[\s/>])/);
      if (nameMatch && (closing || !afterArrowOrCompare)) {
        const tag = nameMatch[1];
        const tagLine = line;
        j += tag.length;
        let braceDepth = 0;
        let q = null;
        let selfClose = false;
        let validTag = true;
        while (j < n) {
          const c = src[j];
          if (c === '\n') line++;
          if (q) {
            if (c === '\\') { if (src[j + 1] === '\n') line++; j += 2; continue; }
            if (c === q) q = null;
            j++; continue;
          }
          if (c === "'" || c === '"' || c === '`') { q = c; j++; continue; }
          if (c === '{') { braceDepth++; j++; continue; }
          if (c === '}') { if (braceDepth > 0) braceDepth--; j++; continue; }
          if (braceDepth === 0) {
            if (c === '/' && src[j + 1] === '>') { selfClose = true; j += 2; break; }
            if (c === '>') { j++; break; }
            if (c === ';') { validTag = false; break; }
          }
          j++;
        }
        if (validTag && j <= n) {
          const isTag = /^[A-Z]/.test(tag) || ALLOWED_HTML.test(tag);
          if (isTag && !selfClose && !VOID_TAGS.has(tag.toLowerCase())) {
            if (!closing) {
              stack.push({ tag, line: tagLine });
            } else if (stack.length > 0) {
              const top = stack[stack.length - 1];
              if (top.tag === tag) {
                stack.pop();
              } else if (top.tag.toLowerCase() === tag.toLowerCase()) {
                console.error(`JSX CASE MISMATCH em ${rel}:${tagLine}: aberto <${top.tag}> (linha ${top.line}) e fechado </${tag}>`);
                errs++;
                stack.pop();
              } else {
                const matchIdx = stack.findLastIndex(x => x.tag === tag);
                if (matchIdx >= 0) {
                  const orphan = stack[stack.length - 1];
                  console.error(`JSX UNCLOSED/ORDER em ${rel}:${tagLine}: aberto <${orphan.tag}> (linha ${orphan.line}) antes de fechar </${tag}>`);
                  errs++;
                  stack.length = matchIdx;
                }
              }
            }
          }
          i = j;
          continue;
        }
      }
    }
    i++;
  }
  return errs;
}

for (const f of jsxFiles) {
  const rel = path.relative(ROOT, f);
  const src = fs.readFileSync(f, 'utf8');
  failures += checkJsxTags(src, rel);
}
console.log(`[check] JSX sanity ok: ${jsxFiles.length} arquivos`);

// 4. Build do frontend (gera dist/ e vendor/) + todo .jsx precisa estar no bundle
const { build, JSX_ORDER } = require('./build');
try {
  build();
} catch (e) {
  console.error('BUILD ERROR:', e.message);
  failures++;
}
const NOT_BUNDLED = new Set(['public/js/app/tweaks-app.jsx', 'public/js/ui/tweaks-panel.jsx']); // painel de tweaks não é carregado pelo app
for (const f of jsxFiles) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  if (!NOT_BUNDLED.has(rel) && !JSX_ORDER.includes(rel.replace(/^public\//, ''))) {
    console.error('JSX FORA DO BUNDLE (adicione em scripts/build.js):', rel);
    failures++;
  }
}
for (const rel of htmlFiles) {
  if (/https:\/\/unpkg\.com/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8'))) {
    console.error('CDN EXTERNO em', rel, '— use public/vendor/ via scripts/build.js');
    failures++;
  }
}

// 5. SW ASSETS e index.html script tags existem em disco
const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
const assetMatch = swSrc.match(/ASSETS\s*=\s*\[([\s\S]*?)\]/);
const assets = assetMatch ? [...assetMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map(x => x[1]) : [];
for (const a of assets) {
  const target = a === '/' ? path.join(ROOT, 'public/index.html') : path.join(ROOT, 'public', a.replace(/^\//, ''));
  if (!fs.existsSync(target)) {
    console.error('MISSING SW ASSET:', a);
    failures++;
  }
}

const idxSrc = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const localScripts = [...idxSrc.matchAll(/src=['"]([^'"]+)['"]/g)].map(x => x[1]).filter(s => !/^https?:/i.test(s));
for (const s of localScripts) {
  const target = path.join(ROOT, 'public', s.replace(/^\//, ''));
  if (!fs.existsSync(target)) {
    console.error('MISSING INDEX SCRIPT:', s);
    failures++;
  }
}
console.log(`[check] Assets ok: ${assets.length} SW assets, ${localScripts.length} index scripts`);

if (failures > 0) {
  console.error(`\n[check] FALHOU com ${failures} erro(s).`);
  process.exit(1);
}
console.log('[check] Tudo ok!');
