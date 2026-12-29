/**
 * mabar-room.js
 * Pengelolaan room untuk Mabar Online (sisi server). JS murni.
 * Menyimpan pemain, memvalidasi kode 4-9 digit, dan membersihkan room kosong.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./mabar-core.js'), require('./mabar-protocol.js'));
  } else {
    root.MabarRoom = factory(root.MabarCore, root.MabarProtocol);
  }
})(typeof self !== 'undefined' ? self : this, function (Core, Protokol) {
  'use strict';

  var MAKS_PEMAIN_DEFAULT = 2;
  var UMUR_ROOM_KOSONG_MS = 60 * 1000; // room kosong dihapus setelah 1 menit

  function Ruang(kode, opsi) {
    opsi = opsi || {};
    this.kode = kode;
    this.maxPemain = Math.max(2, Math.min(8, parseInt(opsi.maxPemain, 10) || MAKS_PEMAIN_DEFAULT));
    this.pemain = [];            // [{ id, nama, host, terhubung, terakhirAktif }]
    this.klien = Object.create(null); // idPemain -> array response SSE
    this.dibuatPada = Core.sekarang();
    this.kosongSejak = null;
  }

  Ruang.prototype.tambahPemain = function (nama) {
    if (this.pemain.length >= this.maxPemain) return null;
    var pemain = {
      id: Core.buatIdPemain(),
      nama: Core.sanitasiNama(nama),
      host: this.pemain.length === 0,
      terhubung: true,
      terakhirAktif: Core.sekarang()
    };
    this.pemain.push(pemain);
    this.kosongSejak = null;
    return pemain;
  };

  Ruang.prototype.hapusPemain = function (id) {
    var idx = -1;
    for (var i = 0; i < this.pemain.length; i++) {
      if (this.pemain[i].id === id) { idx = i; break; }
    }
    if (idx === -1) return null;
    var pemain = this.pemain.splice(idx, 1)[0];
    this.tutupKlien(id);
    // migrasi host ke pemain paling awal yang masih ada
    if (pemain.host && this.pemain.length > 0) this.pemain[0].host = true;
    if (this.pemain.length === 0) this.kosongSejak = Core.sekarang();
    return pemain;
  };

  Ruang.prototype.dapatkanPemain = function (id) {
    for (var i = 0; i < this.pemain.length; i++) {
      if (this.pemain[i].id === id) return this.pemain[i];
    }
    return null;
  };

  Ruang.prototype.penuh = function () {
    return this.pemain.length >= this.maxPemain;
  };

  Ruang.prototype.jumlahPemain = function () {
    return this.pemain.length;
  };

  /** Daftarkan koneksi SSE milik seorang pemain */
  Ruang.prototype.tambahKlien = function (id, res) {
    if (!this.klien[id]) this.klien[id] = [];
    this.klien[id].push(res);
  };

  Ruang.prototype.hapusKlien = function (id, res) {
    var list = this.klien[id];
    if (!list) return;
    this.klien[id] = list.filter(function (r) { return r !== res; });
  };

  Ruang.prototype.tutupKlien = function (id) {
    var list = this.klien[id] || [];
    list.forEach(function (res) {
      try { res.end(); } catch (e) { /* abaikan */ }
    });
    delete this.klien[id];
  };

  /** Keadaan room yang aman dibagikan ke semua pemain */
  Ruang.prototype.state = function () {
    return {
      kode: this.kode,
      maxPemain: this.maxPemain,
      dibuatPada: this.dibuatPada,
      pemain: this.pemain.map(function (p) {
        return { id: p.id, nama: p.nama, host: p.host, terhubung: p.terhubung };
      })
    };
  };

  function ManajerRuang() {
    this.ruang = Object.create(null); // kode -> Ruang
  }

  ManajerRuang.prototype.buat = function (opsi) {
    var kode;
    var panjang = parseInt(opsi && opsi.panjangKode, 10) || 6;
    // pastikan kode unik
    do {
      kode = Core.buatKodeRoom(panjang);
    } while (this.ruang[kode]);
    var ruang = new Ruang(kode, opsi);
    this.ruang[kode] = ruang;
    return ruang;
  };

  ManajerRuang.prototype.dapatkan = function (kode) {
    if (!Protokol.validasiKode(kode)) return null;
    return this.ruang[Protokol.normalisasiKode(kode)] || null;
  };

  ManajerRuang.prototype.hapus = function (kode) {
    var ruang = this.ruang[kode];
    if (ruang) {
      ruang.pemain.slice().forEach(function (p) { ruang.tutupKlien(p.id); });
      delete this.ruang[kode];
    }
  };

  /** Bersihkan room kosong / basi secara berkala */
  ManajerRuang.prototype.bersihkan = function () {
    var self = this;
    var kini = Core.sekarang();
    Object.keys(this.ruang).forEach(function (kode) {
      var ruang = self.ruang[kode];
      if (ruang.jumlahPemain() === 0) {
        if (ruang.kosongSejak && kini - ruang.kosongSejak > UMUR_ROOM_KOSONG_MS) {
          self.hapus(kode);
        } else if (!ruang.kosongSejak) {
          ruang.kosongSejak = kini;
        }
      } else {
        ruang.kosongSejak = null;
      }
    });
  };

  return { Ruang: Ruang, ManajerRuang: ManajerRuang };
});
