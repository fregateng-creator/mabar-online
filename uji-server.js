'use strict';
// Uji cepat server Mabar (JS murni). Jalankan: node uji-server.js
const http = require('http');
const { spawn } = require('child_process');

const PORT = 3999;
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
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); }
        catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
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

(async () => {
  const server = spawn('node', ['mabar-server.js'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' } });
  let lulus = 0, gagal = 0;
  const cek = (nama, syarat) => { if (syarat) { lulus++; console.log('  ✓', nama); } else { gagal++; console.log('  ✗', nama); } };

  await new Promise((r) => setTimeout(r, 700));

  try {
    console.log('Uji: buat room');
    const buat = await post('/api/buat-room', { nama: 'Host', maxPemain: 2, panjangKode: 6 });
    cek('status 200', buat.status === 200);
    cek('kode 6 digit', /^[0-9]{6}$/.test(buat.body.kode));
    cek('dapat pemainId', !!buat.body.pemainId);
    cek('jadi host', buat.body.host === true);

    const kode = buat.body.kode;
    const hostId = buat.body.pemainId;

    // SSE host
    const pesanHost = [];
    const sseHost = await bukaSSE(kode, hostId, (ev, data) => pesanHost.push({ ev, data }));
    await new Promise((r) => setTimeout(r, 300));

    console.log('Uji: gabung room');
    const gabung = await post('/api/gabung', { kode, nama: 'Tamu' });
    cek('status 200', gabung.status === 200);
    cek('bukan host', gabung.body.host === false);
    const tamuId = gabung.body.pemainId;

    const pesanTamu = [];
    const sseTamu = await bukaSSE(kode, tamuId, (ev, data) => pesanTamu.push({ ev, data }));
    await new Promise((r) => setTimeout(r, 400));

    console.log('Uji: state & broadcast');
    const stateTamu = pesanTamu.find((p) => p.ev === 'room:state');
    cek('state diterima tamu', !!stateTamu);
    cek('state berisi 2 pemain', stateTamu && stateTamu.data.pemain.length === 2);

    await post('/api/kirim', { kode, pemainId: tamuId, tipe: 'game:sync', data: { aksi: 'pilih', pilihan: 'batu' } });
    await new Promise((r) => setTimeout(r, 300));
    const syncHost = pesanHost.find((p) => p.ev === 'game:sync');
    cek('host terima sync tamu', !!syncHost);
    cek('isi sync benar', syncHost && syncHost.data.data.pilihan === 'batu');

    console.log('Uji: validasi kode');
    const pendek = await post('/api/gabung', { kode: '123', nama: 'X' });
    cek('tolak kode <4 digit', pendek.status === 400);
    const nonAngka = await post('/api/gabung', { kode: '12ab56', nama: 'X' });
    cek('tolak kode non-angka', nonAngka.status === 400);

    console.log('Uji: room penuh');
    const penuh = await post('/api/gabung', { kode, nama: 'Ketiga' });
    cek('tolak pemain ke-3 (max 2)', penuh.status === 409);

    console.log('Uji: keluar');
    await post('/api/keluar', { kode, pemainId: tamuId });
    await new Promise((r) => setTimeout(r, 300));
    const keluar = pesanHost.find((p) => p.ev === 'room:keluar');
    cek('host dapat notif keluar', !!keluar);

    sseHost.destroy();
    sseTamu.destroy();
  } catch (e) {
    gagal++;
    console.error('  ✗ Error tak terduga:', e.message);
  }

  server.kill();
  console.log(`\nHasil: ${lulus} lulus, ${gagal} gagal`);
  process.exit(gagal ? 1 : 0);
})();
