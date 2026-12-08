/* Gerador de QR Code Pix estático padrão EMVCo / BCB (BR Code) com CRC16-CCITT (0x1021) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HphistoPix = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  function stripAscii(str, maxLen, fallback) {
    const clean = String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const out = clean || (fallback || '');
    return maxLen ? out.slice(0, maxLen) : out;
  }

  function tlv(id, val) {
    const s = String(val ?? '');
    const len = String(s.length).padStart(2, '0');
    return id + len + s;
  }

  function crc16Ccitt(payload) {
    const str = String(payload || '');
    let crc = 0xFFFF;
    for (let i = 0; i < str.length; i++) {
      crc ^= (str.charCodeAt(i) & 0xFF) << 8;
      for (let b = 0; b < 8; b++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
        crc &= 0xFFFF;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function sanitizeTxid(raw) {
    const alnum = String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 25);
    return alnum || '***';
  }

  function buildBrCode(opts) {
    const key = String(opts?.key || '').trim();
    if (!key) return '';

    const name = stripAscii(opts?.name, 25, 'HPHISTO STUDIO');
    const city = stripAscii(opts?.city, 15, 'SAO PAULO');
    const txid = sanitizeTxid(opts?.txid);
    const numAmt = Number(opts?.amount);

    const mai = tlv('00', 'br.gov.bcb.pix') + tlv('01', key.slice(0, 77));
    const parts = [
      tlv('00', '01'),
      tlv('26', mai),
      tlv('52', '0000'),
      tlv('53', '986'),
    ];
    if (Number.isFinite(numAmt) && numAmt > 0) {
      parts.push(tlv('54', numAmt.toFixed(2)));
    }
    parts.push(tlv('58', 'BR'));
    parts.push(tlv('59', name));
    parts.push(tlv('60', city));
    parts.push(tlv('62', tlv('05', txid)));

    const withoutCrc = parts.join('') + '6304';
    return withoutCrc + crc16Ccitt(withoutCrc);
  }

  return { crc16Ccitt, buildBrCode, tlv };
});
