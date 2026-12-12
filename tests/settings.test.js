const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSettings } = require('../server/settings');

test('validateSettings aceita configurações padrão e valores vindos de inputs', () => {
  assert.equal(validateSettings({}), null);
  assert.equal(validateSettings({ laborRate: 35, defaultMargin: '80', minPrice: '', soundOn: true, channels: [], moonkobra: {} }), null);
  assert.equal(validateSettings({ algoNovo: { x: 1 } }), null, 'chaves desconhecidas são aceitas');
});

test('validateSettings rejeita tipos que corrompem o cálculo', () => {
  assert.match(validateSettings([]), /objeto/);
  assert.match(validateSettings({ laborRate: { a: 1 } }), /laborRate/);
  assert.match(validateSettings({ energyTariff: 'abc' }), /energyTariff/);
  assert.match(validateSettings({ energyTariff: NaN }), /energyTariff/);
  assert.match(validateSettings({ soundOn: 'sim' }), /soundOn/);
  assert.match(validateSettings({ pixKey: 123 }), /pixKey/);
  assert.match(validateSettings({ channels: {} }), /channels/);
  assert.match(validateSettings({ moonkobra: 'x' }), /moonkobra/);
  assert.match(validateSettings({ cardFeePct: 100 }), /cardFeePct/);
});
