/**
 * mabar-client.js
 * Klien browser untuk library Mabar Online. JS murni (memakai fetch + EventSource).
 * Menyambungkan game ke server Mabar di jaringan lokal.
 *
 * Contoh pemakaian:
 *   const klien = new MabarClient({ baseUrl: 'http://192.168.1.10:3000' });
 *   klien.on('state', (s) => {...});
 *   klien.on('sync', (pesan) => {...});
 *   await klien.buatRoom({ nama: 'Andi' });
 *   await klien.gabungRoom('123456', { nama: 'Budi' });
 *   klien.kirim({ aksi: 'pilih', pilihan: 'batu' });
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('./mabar-core.js'), require('./mabar-protocol.js'));
  } else {
    root.MabarClient = factory(root.MabarCore, root.MabarProtocol);
  }
})(typeof self !== 'undefined' ? self : this, function (Core, Protokol) {
  'use strict';

  function MabarClient(opsi) {
    opsi = opsi || {};
    Core.EventEmitter.call(this);
    // default: asal yang sama dengan halaman ini
    this.baseUrl = (opsi.baseUrl || (typeof location !== 'undefined' ? location.origin : '')).replace(/\/$/, '');
    this.kode = null;
    this.pemainId = null;
    this.nama = null;
    this.host = false;
    this.state = null;
    this._es = null;
    this._connected = false;
  }

  MabarClient.prototype = Object.create(Core.EventEmitter.prototype);
  MabarClient.prototype.constructor = MabarClient;

  MabarClient.prototype._post = function (rute, body) {
    return fetch(this.baseUrl + rute, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
        return data;
      });
    });
  };

  /** Buat room baru. opsi: { nama, maxPemain, panjangKode } */
  MabarClient.prototype.buatRoom = function (opsi) {
    opsi = opsi || {};
    var self = this;
    return this._post('/api/buat-room', {
      nama: opsi.nama,
      maxPemain: opsi.maxPemain || 2,
      panjangKode: opsi.panjangKode || 6
    }).then(function (hasil) {
      self.nama = Core.sanitasiNama(opsi.nama);
      self._simpanSesi(hasil);
      self._bukaStream();
      return hasil;
    });
  };

  /** Gabung room dengan kode 4-9 digit. opsi: { nama } */
  MabarClient.prototype.gabungRoom = function (kode, opsi) {
    opsi = opsi || {};
    var self = this;
    if (!Protokol.validasiKode(kode)) {
      return Promise.reject(new Error(
        'Kode harus ' + Protokol.KODE_MIN_DIGIT + '-' + Protokol.KODE_MAX_DIGIT + ' digit angka'
      ));
    }
    return this._post('/api/gabung', {
      kode: Protokol.normalisasiKode(kode),
      nama: opsi.nama
    }).then(function (hasil) {
      self.nama = Core.sanitasiNama(opsi.nama);
      self._simpanSesi(hasil);
      self._bukaStream();
      return hasil;
    });
  };

  MabarClient.prototype._simpanSesi = function (hasil) {
    this.kode = hasil.kode;
    this.pemainId = hasil.pemainId;
    this.host = !!hasil.host;
    this.state = hasil.state;
  };

  MabarClient.prototype._bukaStream = function () {
    var self = this;
    this.tutupStream();
    var src = this.baseUrl + '/api/events?kode=' + encodeURIComponent(this.kode) +
              '&pemainId=' + encodeURIComponent(this.pemainId);
    this._es = new EventSource(src);

    this._es.onopen = function () {
      self._connected = true;
      self.emit('terhubung');
    };
    this._es.onerror = function () {
      if (self._connected) {
        self._connected = false;
        self.emit('terputus');
      }
    };

    this._es.addEventListener(Protokol.TIPE_PESAN.STATE, function (ev) {
      var s = JSON.parse(ev.data);
      self.state = s;
      // perbarui status host bila terjadi migrasi
      for (var i = 0; i < s.pemain.length; i++) {
        if (s.pemain[i].id === self.pemainId) self.host = !!s.pemain[i].host;
      }
      self.emit('state', s);
    });

    this._es.addEventListener(Protokol.TIPE_PESAN.SYNC, function (ev) {
      self.emit('sync', JSON.parse(ev.data));
    });

    this._es.addEventListener(Protokol.TIPE_PESAN.CHAT, function (ev) {
      self.emit('chat', JSON.parse(ev.data));
    });

    this._es.addEventListener(Protokol.TIPE_PESAN.PEMAIN_MASUK, function (ev) {
      self.emit('pemainMasuk', JSON.parse(ev.data));
    });

    this._es.addEventListener(Protokol.TIPE_PESAN.PEMAIN_KELUAR, function (ev) {
      self.emit('pemainKeluar', JSON.parse(ev.data));
    });
  };

  MabarClient.prototype.tutupStream = function () {
    if (this._es) {
      try { this._es.close(); } catch (e) { /* abaikan */ }
      this._es = null;
    }
    this._connected = false;
  };

  /** Kirim data game ke pemain lain di room yang sama */
  MabarClient.prototype.kirim = function (data) {
    if (!this.kode || !this.pemainId) return Promise.reject(new Error('Belum masuk room'));
    return this._post('/api/kirim', {
      kode: this.kode,
      pemainId: this.pemainId,
      tipe: Protokol.TIPE_PESAN.SYNC,
      data: data
    });
  };

  /** Kirim pesan obrolan */
  MabarClient.prototype.kirimChat = function (teks) {
    if (!this.kode || !this.pemainId) return Promise.reject(new Error('Belum masuk room'));
    return this._post('/api/kirim', {
      kode: this.kode,
      pemainId: this.pemainId,
      tipe: Protokol.TIPE_PESAN.CHAT,
      data: { teks: String(teks).slice(0, 300) }
    });
  };

  /** Daftar pemain (dari state terakhir) */
  MabarClient.prototype.daftarPemain = function () {
    return this.state ? this.state.pemain : [];
  };

  /** Lawan main (pemain selain diri sendiri) — untuk game 2 pemain */
  MabarClient.prototype.lawan = function () {
    var self = this;
    var list = this.daftarPemain().filter(function (p) { return p.id !== self.pemainId; });
    return list[0] || null;
  };

  MabarClient.prototype.keluar = function () {
    var self = this;
    if (!this.kode || !this.pemainId) { this.bersihkan(); return Promise.resolve(); }
    return this._post('/api/keluar', {
      kode: this.kode,
      pemainId: this.pemainId
    }).catch(function () { /* abaikan */ }).then(function () {
      self.bersihkan();
    });
  };

  MabarClient.prototype.bersihkan = function () {
    this.tutupStream();
    this.removeAllListeners();
    this.kode = null;
    this.pemainId = null;
    this.host = false;
    this.state = null;
  };

  return MabarClient;
});
