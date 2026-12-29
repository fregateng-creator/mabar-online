/**
 * mabar-protocol.js
 * Protokol pesan untuk library Mabar Online (JS murni).
 * Dipakai bersama oleh server (Node.js) dan klien (browser).
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.MabarProtocol = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSI = '1.0.0';

  /** Tipe pesan yang dikenali server & klien */
  var TIPE_PESAN = {
    STATE: 'room:state',        // server -> klien : keadaan room terbaru
    SYNC: 'game:sync',          // klien -> server -> klien lain : data game
    CHAT: 'chat:pesan',         // klien -> server -> klien lain : obrolan
    PEMAIN_MASUK: 'room:masuk', // server -> klien : ada pemain bergabung
    PEMAIN_KELUAR: 'room:keluar',// server -> klien : ada pemain keluar
    ERROR: 'room:error'         // server -> klien : kesalahan
  };

  /** Kode room hanya boleh angka, minimal 4 digit, maksimal 9 digit */
  var KODE_MIN_DIGIT = 4;
  var KODE_MAX_DIGIT = 9;

  function validasiKode(kode) {
    if (typeof kode !== 'string' && typeof kode !== 'number') return false;
    var s = String(kode).trim();
    if (!/^[0-9]+$/.test(s)) return false;
    return s.length >= KODE_MIN_DIGIT && s.length <= KODE_MAX_DIGIT;
  }

  function normalisasiKode(kode) {
    return String(kode).trim();
  }

  return {
    VERSI: VERSI,
    TIPE_PESAN: TIPE_PESAN,
    KODE_MIN_DIGIT: KODE_MIN_DIGIT,
    KODE_MAX_DIGIT: KODE_MAX_DIGIT,
    validasiKode: validasiKode,
    normalisasiKode: normalisasiKode
  };
});
