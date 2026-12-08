const { test } = require('node:test');
const assert = require('node:assert/strict');
const PIX = require('../public/js/core/pix');

test('crc16Ccitt valida vetor oficial EMVCo (123456789 -> 29B1)', () => {
  assert.equal(PIX.crc16Ccitt('123456789'), '29B1');
});

test('buildBrCode gera payload BCB válido com acentos removidos, clamping e CRC final', () => {
  assert.equal(PIX.buildBrCode({ key: '' }), '');

  const payload = PIX.buildBrCode({
    key: 'pix@forja.com.br',
    name: 'Estúdio Forja São Paulo Muito Grande Mesmo',
    city: 'São Paulo Capital Extra',
    amount: 42.5,
    txid: 'OS-1001!',
  });

  assert.ok(payload.startsWith('000201'));
  assert.ok(payload.includes('br.gov.bcb.pix'));
  assert.ok(payload.includes('0116pix@forja.com.br'));
  assert.ok(payload.includes('540542.50'));
  assert.ok(payload.includes('5802BR'));
  assert.ok(payload.includes('5925Estudio Forja Sao Paulo M'));
  assert.ok(payload.includes('6015Sao Paulo Capit'));
  assert.ok(payload.includes('62100506OS1001'));
  assert.ok(payload.includes('6304'));

  const bodyWithoutCrc = payload.slice(0, -4);
  const actualCrc = payload.slice(-4);
  assert.equal(actualCrc, PIX.crc16Ccitt(bodyWithoutCrc));
});
