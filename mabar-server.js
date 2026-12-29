/**
 * mabar-server.js
 * Server Mabar Online — JS murni (Node.js bawaan, tanpa npm install).
 * Fitur:
 *  - Jaringan lokal (LAN): mendengarkan di 0.0.0.0 sehingga perangkat lain
 *    dalam satu WiFi/jaringan lokal bisa bergabung.
 *  - Room privat dengan kode 4-9 digit (tanpa daftar room publik).
 *  - Realtime memakai Server-Sent Events (SSE) + HTTP POST.
 *  - Sekalian menyajikan file statis (HTML/CSS/JS) game.
 *
 * Jalankan: node mabar-server.js
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const url = require('url');

const Protokol = require('./mabar-protocol.js');
const Core = require('./mabar-core.js');
const { ManajerRuang } = require('./mabar-room.js');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0'; // 0.0.0.0 = dapat diakses dari jaringan lokal
const DIR_STATIS = process.env.DIR_STATIS || __dirname; // sajikan file dari folder ini

const manajer = new ManajerRuang();

const TIPE_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2'
};

/** Kirim balasan JSON */
function kirimJSON(res, kodeStatus, data) {
  const body = JSON.stringify(data);
  res.writeHead(kodeStatus, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

/** Baca body request (dibatasi 64 KB) */
function bacaBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let ukuran = 0;
    req.on('data', (chunk) => {
      ukuran += chunk.length;
      if (ukuran > 65536) {
        reject(new Error('Body terlalu besar'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); }
      catch (e) { reject(new Error('JSON tidak valid')); }
    });
    req.on('error', reject);
  });
}

/** Broadcast sebuah event ke semua pemain di sebuah ruang (kecuali `kecualiId`) */
function siarkan(ruang, event, data, kecualiId) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  ruang.pemain.forEach((p) => {
    if (p.id === kecualiId) return;
    const list = ruang.klien[p.id] || [];
    list.forEach((res) => {
      try { res.write(payload); } catch (e) { /* koneksi mungkin sudah tertutup */ }
    });
  });
}

/** Kirim event ke satu pemain saja */
function kirimKePemain(ruang, idPemain, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const list = ruang.klien[idPemain] || [];
  list.forEach((res) => {
    try { res.write(payload); } catch (e) { /* abaikan */ }
  });
}

function setSSEHeaders(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });
  res.write('retry: 3000\n\n');
}

/** Tangani semua endpoint /api/* */
async function tanganiAPI(req, res, parsed) {
  const rute = parsed.pathname;

  // Izinkan preflight CORS (berguna saat klien membuka dari asal berbeda)
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  // GET /api/events?kode=&pemainId=  -> stream SSE
  if (req.method === 'GET' && rute === '/api/events') {
    const kode = parsed.query.kode;
    const pemainId = parsed.query.pemainId;
    const ruang = manajer.dapatkan(kode);
    if (!ruang) return kirimJSON(res, 404, { error: 'Room tidak ditemukan' });
    const pemain = ruang.dapatkanPemain(pemainId);
    if (!pemain) return kirimJSON(res, 403, { error: 'Pemain tidak valid' });

    setSSEHeaders(res);
    pemain.terhubung = true;
    pemain.terakhirAktif = Core.sekarang();
    ruang.tambahKlien(pemainId, res);

    // kirim state awal ke pemain ini
    kirimKePemain(ruang, pemainId, Protokol.TIPE_PESAN.STATE, ruang.state());
    // kabari yang lain bahwa pemain ini terhubung
    siarkan(ruang, Protokol.TIPE_PESAN.STATE, ruang.state(), pemainId);

    const keepAlive = setInterval(() => {
      try { res.write(': ping\n\n'); } catch (e) { /* abaikan */ }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      ruang.hapusKlien(pemainId, res);
      // jika pemain menutup semua koneksinya, anggap terputus sementara
      if ((ruang.klien[pemainId] || []).length === 0) {
        const p = ruang.dapatkanPemain(pemainId);
        if (p) {
          p.terhubung = false;
          siarkan(ruang, Protokol.TIPE_PESAN.STATE, ruang.state());
        }
      }
    });
    return; // jangan res.end(), biarkan stream terbuka
  }

  if (req.method !== 'POST') {
    return kirimJSON(res, 405, { error: 'Metode tidak diizinkan' });
  }

  let body;
  try { body = await bacaBody(req); }
  catch (e) { return kirimJSON(res, 400, { error: e.message }); }

  // POST /api/buat-room { nama, maxPemain, panjangKode }
  if (rute === '/api/buat-room') {
    const ruang = manajer.buat({
      maxPemain: body.maxPemain,
      panjangKode: body.panjangKode
    });
    const pemain = ruang.tambahPemain(body.nama);
    return kirimJSON(res, 200, {
      kode: ruang.kode,
      pemainId: pemain.id,
      host: pemain.host,
      state: ruang.state()
    });
  }

  // POST /api/gabung { kode, nama }
  if (rute === '/api/gabung') {
    if (!Protokol.validasiKode(body.kode)) {
      return kirimJSON(res, 400, {
        error: `Kode harus ${Protokol.KODE_MIN_DIGIT}-${Protokol.KODE_MAX_DIGIT} digit angka`
      });
    }
    const ruang = manajer.dapatkan(body.kode);
    if (!ruang) return kirimJSON(res, 404, { error: 'Room tidak ditemukan' });
    if (ruang.penuh()) return kirimJSON(res, 409, { error: 'Room sudah penuh' });

    const pemain = ruang.tambahPemain(body.nama);
    siarkan(ruang, Protokol.TIPE_PESAN.PEMAIN_MASUK,
      { pemainId: pemain.id, nama: pemain.nama }, pemain.id);
    siarkan(ruang, Protokol.TIPE_PESAN.STATE, ruang.state());
    return kirimJSON(res, 200, {
      kode: ruang.kode,
      pemainId: pemain.id,
      host: pemain.host,
      state: ruang.state()
    });
  }

  // POST /api/kirim { kode, pemainId, tipe, data }
  if (rute === '/api/kirim') {
    const ruang = manajer.dapatkan(body.kode);
    if (!ruang) return kirimJSON(res, 404, { error: 'Room tidak ditemukan' });
    const pemain = ruang.dapatkanPemain(body.pemainId);
    if (!pemain) return kirimJSON(res, 403, { error: 'Pemain tidak valid' });

    pemain.terakhirAktif = Core.sekarang();
    const tipe = body.tipe === Protokol.TIPE_PESAN.CHAT ? Protokol.TIPE_PESAN.CHAT : Protokol.TIPE_PESAN.SYNC;
    siarkan(ruang, tipe, {
      dari: pemain.id,
      dariNama: pemain.nama,
      data: body.data,
      waktu: Core.sekarang()
    }, pemain.id);
    return kirimJSON(res, 200, { ok: true });
  }

  // POST /api/keluar { kode, pemainId }
  if (rute === '/api/keluar') {
    const ruang = manajer.dapatkan(body.kode);
    if (!ruang) return kirimJSON(res, 404, { error: 'Room tidak ditemukan' });
    const dihapus = ruang.hapusPemain(body.pemainId);
    if (dihapus) {
      siarkan(ruang, Protokol.TIPE_PESAN.PEMAIN_KELUAR, { pemainId: dihapus.id, nama: dihapus.nama });
      siarkan(ruang, Protokol.TIPE_PESAN.STATE, ruang.state());
      if (ruang.jumlahPemain() === 0) manajer.hapus(ruang.kode);
    }
    return kirimJSON(res, 200, { ok: true });
  }

  return kirimJSON(res, 404, { error: 'Endpoint tidak dikenal' });
}

/** Sajikan file statis dengan proteksi traversal */
function sajikanStatis(req, res, parsed) {
  let rel = decodeURIComponent(parsed.pathname);
  if (rel === '/') rel = '/index.html';

  // cegah keluar dari folder statis
  const full = path.join(DIR_STATIS, path.normalize(rel));
  if (!full.startsWith(DIR_STATIS)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 Terlarang');
  }

  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) {
      // fallback ke index.html (mendukung SPA / reload)
      const index = path.join(DIR_STATIS, 'index.html');
      if (fs.existsSync(index)) {
        res.writeHead(200, { 'Content-Type': TIPE_MIME['.html'] });
        return fs.createReadStream(index).pipe(res);
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Tidak ditemukan');
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': TIPE_MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(full).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  try {
    if (parsed.pathname.startsWith('/api/')) {
      await tanganiAPI(req, res, parsed);
    } else {
      sajikanStatis(req, res, parsed);
    }
  } catch (e) {
    if (!res.headersSent) kirimJSON(res, 500, { error: 'Kesalahan server' });
    else res.end();
  }
});

// bersihkan room kosong tiap 15 detik
setInterval(() => manajer.bersihkan(), 15000);

/** Ambil daftar IP jaringan lokal untuk ditampilkan */
function dapatkanIPLokal() {
  const hasil = [];
  const iface = os.networkInterfaces();
  Object.keys(iface).forEach((nama) => {
    iface[nama].forEach((info) => {
      if (info.family === 'IPv4' && !info.internal) hasil.push(info.address);
    });
  });
  return hasil;
}

server.listen(PORT, HOST, () => {
  const ipList = dapatkanIPLokal();
  console.log('==============================================');
  console.log('  Server Mabar Online aktif (JS murni)');
  console.log('==============================================');
  console.log(`  Lokal      : http://localhost:${PORT}`);
  if (ipList.length) {
    ipList.forEach((ip) => console.log(`  Jaringan   : http://${ip}:${PORT}`));
  } else {
    console.log('  Jaringan   : (tidak ada IP lokal terdeteksi)');
  }
  console.log('  Bagikan alamat "Jaringan" ke pemain lain di WiFi/LAN yang sama.');
  console.log('  Tekan Ctrl+C untuk berhenti.');
  console.log('==============================================');
});

process.on('SIGINT', () => {
  console.log('\nServer dihentikan.');
  process.exit(0);
});

module.exports = server;
