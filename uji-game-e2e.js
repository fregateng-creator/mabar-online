'use strict';
// Uji end-to-end: simulasi 2 pemain main Gunting-Batu-Kertas lewat server Mabar.
// Catatan: pemeriksaan "halaman game" butuh folder game-gunting-batu-kertas/
// berada di samping mabar-server.js (folder game tidak ikut repo ini).
const http = require('http');
const { spawn } = require('child_process');

const PORT = 3998;
const BASE = `http://127.0.0.1:${PORT}`;

function post(path, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request(BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let buf = '';
      res.on('data', (c) => buf += c);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }));
    });
    req.on('error', reject);
    req.write(data); req.end();
  });
}

function bukaSSE(kode, pemainId, onEvent) {
  return new Promise((resolve, reject) => {
    const req = http.get(`${BASE}/api/events?kode=${kode}&pemainId=${pemainId}`, (res) => {
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        const parts = buffer.split('\n\n');
        buffer = parts.pop();
        parts.forEach((blok) => {
          let event = 'message', data = '';
          blok.split('\n').forEach((line) => {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          });
          if (data) onEvent(event, JSON.parse(data));
        });
      });
      resolve(res);
    });
    req.on('error', reject);
  });
}

// salinan logika penilaian dari game.js untuk verifikasi
function nilaiHasil(saya, lawan) {
  if (saya === lawan) return 0;
  if ((saya === 'gunting' && lawan === 'kertas') ||
      (saya === 'batu' && lawan === 'gunting') ||
      (saya === 'kertas' && lawan === 'batu')) return 1;
  return -1;
}

const tunggu = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = spawn('node', ['mabar-server.js'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' } });
  let lulus = 0, gagal = 0;
  const cek = (nama, syarat) => { if (syarat) { lulus++; console.log('  ✓', nama); } else { gagal++; console.log('  ✗', nama); } };

  await tunggu(700);

  try {
    // Matriks penilaian gunting-batu-kertas
    console.log('Uji: logika penilaian');
    cek('gunting > kertas', nilaiHasil('gunting', 'kertas') === 1);
    cek('batu > gunting', nilaiHasil('batu', 'gunting') === 1);
    cek('kertas > batu', nilaiHasil('kertas', 'batu') === 1);
    cek('kertas < gunting', nilaiHasil('kertas', 'gunting') === -1);
    cek('seri batu-batu', nilaiHasil('batu', 'batu') === 0);

    // Simulasi pertandingan penuh
    console.log('Uji: alur pertandingan 2 pemain');
    const buat = await post('/api/buat-room', { nama: 'Andi', maxPemain: 2, panjangKode: 5 });
    const kode = buat.body.kode, andiId = buat.body.pemainId;
    cek('kode room 5 digit', /^[0-9]{5}$/.test(kode));

    const msgAndi = [], msgBudi = [];
    const sseAndi = await bukaSSE(kode, andiId, (ev, d) => msgAndi.push({ ev, d }));

    const gabung = await post('/api/gabung', { kode, nama: 'Budi' });
    const budiId = gabung.body.pemainId;
    const sseBudi = await bukaSSE(kode, budiId, (ev, d) => msgBudi.push({ ev, d }));
    await tunggu(300);

    // state: kedua pemain melihat 2 orang
    const stBudi = msgBudi.filter((m) => m.ev === 'room:state').pop();
    cek('state 2 pemain terlihat', stBudi && stBudi.d.pemain.length === 2);

    // Andi mulai game
    await post('/api/kirim', { kode, pemainId: andiId, tipe: 'game:sync', data: { t: 'mulai' } });
    await tunggu(200);
    cek('Budi terima mulai', msgBudi.some((m) => m.ev === 'game:sync' && m.d.data.t === 'mulai'));

    // Ronde 1: batu vs gunting (Andi menang)
    await post('/api/kirim', { kode, pemainId: andiId, tipe: 'game:sync', data: { t: 'pilih', ronde: 1, pilihan: 'batu' } });
    await post('/api/kirim', { kode, pemainId: budiId, tipe: 'game:sync', data: { t: 'pilih', ronde: 1, pilihan: 'gunting' } });
    await tunggu(250);
    const pilihanAndiDariBudi = msgBudi.find((m) => m.d.data && m.d.data.t === 'pilih' && m.d.data.ronde === 1);
    const pilihanBudiDariAndi = msgAndi.find((m) => m.d.data && m.d.data.t === 'pilih' && m.d.data.ronde === 1);
    cek('Budi terima pilihan Andi', pilihanAndiDariBudi && pilihanAndiDariBudi.d.data.pilihan === 'batu');
    cek('Andi terima pilihan Budi', pilihanBudiDariAndi && pilihanBudiDariAndi.d.data.pilihan === 'gunting');
    cek('Andi menang ronde 1 (batu>gunting)', nilaiHasil('batu', 'gunting') === 1);
    cek('pengirim tidak terima pesannya sendiri', !msgAndi.some((m) => m.d.data && m.d.data.pilihan === 'batu' && m.d.dari === andiId));

    // Rematch
    await post('/api/kirim', { kode, pemainId: budiId, tipe: 'game:sync', data: { t: 'rematch' } });
    await tunggu(200);
    cek('Andi terima rematch', msgAndi.some((m) => m.d.data && m.d.data.t === 'rematch'));

    // Pemain keluar -> host dapat notif + state baru
    await post('/api/keluar', { kode, pemainId: budiId });
    await tunggu(250);
    cek('Andi dapat notif keluar', msgAndi.some((m) => m.ev === 'room:keluar'));
    const stAkhir = msgAndi.filter((m) => m.ev === 'room:state').pop();
    cek('state akhir 1 pemain', stAkhir && stAkhir.d.pemain.length === 1);
    cek('Andi tetap host', stAkhir && stAkhir.d.pemain[0].host === true);

    // File statis: halaman game tersaji
    const halaman = await new Promise((resolve) => {
      http.get(`${BASE}/game-gunting-batu-kertas/index.html`, (res) => {
        let buf = ''; res.on('data', (c) => buf += c); res.on('end', () => resolve({ status: res.statusCode, buf }));
      });
    });
    cek('halaman game tersaji (200)', halaman.status === 200);
    cek('halaman memuat library', halaman.buf.includes('../mabar-client.js'));
    const lib = await new Promise((resolve) => {
      http.get(`${BASE}/mabar-client.js`, (res) => resolve(res.statusCode));
    });
    cek('library klien tersaji (200)', lib === 200);
    const traversal = await new Promise((resolve) => {
      http.get(`${BASE}/%2e%2e%2f%2e%2e%2f%2e%2e%2fetc%2fpasswd`, (res) => {
        let buf = ''; res.on('data', (c) => buf += c);
        res.on('end', () => resolve({ status: res.statusCode, buf }));
      });
    });
    cek('path traversal tidak membocorkan file sistem',
      !traversal.buf.includes('root:') && [200, 403, 404].includes(traversal.status));

    sseAndi.destroy(); sseBudi.destroy();
  } catch (e) {
    gagal++;
    console.error('  ✗ Error tak terduga:', e);
  }

  server.kill();
  console.log(`\nHasil: ${lulus} lulus, ${gagal} gagal`);
  process.exit(gagal ? 1 : 0);
})();
