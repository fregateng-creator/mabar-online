# 🎮 Mabar Online — Library JS Murni untuk Main Bareng di Jaringan Lokal

Library **privat** untuk mabar (main bareng) online di **jaringan lokal (LAN/WiFi yang sama)** — ditulis dengan **JavaScript murni**, tanpa framework, tanpa `npm install`, tanpa server pihak ketiga. Room dilindungi **kode 4–9 digit** dan tidak ada daftar room publik (hanya yang tahu kode yang bisa masuk).

## ✨ Fitur

- 🔒 **Privat & lokal** — server mendengarkan di jaringan lokal; data tidak keluar dari LAN.
- 🔢 **Kode room 4–9 digit** (angka saja, unik, dibuat otomatis).
- ⚡ **Realtime** — memakai *Server-Sent Events* (SSE) + HTTP POST, murni modul bawaan Node.js.
- 📦 **JS murni, nol dependency** — hanya butuh Node.js (v14+).
- 🧩 **Modular** — dipecah jadi beberapa file `.js` (protokol, core, room, server, client).
- 🕹️ **Migrasi host otomatis** — jika host keluar, pemain tertua jadi host.
- 🧹 **Auto-clean** — room kosong dihapus otomatis.

## 📁 Struktur File

```
mabar-online/
├── mabar-protocol.js   # Tipe pesan + validasi kode (dipakai server & klien)
├── mabar-core.js       # EventEmitter + utilitas (acak kode, ID, sanitasi nama)
├── mabar-room.js       # Kelas Ruang & ManajerRuang (sisi server)
├── mabar-server.js     # Server HTTP + SSE + static file (Node.js murni)
├── mabar-client.js     # Library klien browser (fetch + EventSource)
├── index.html          # Halaman arahan server
├── uji-server.js       # Uji otomatis library/server
└── uji-game-e2e.js     # Uji end-to-end simulasi pertandingan
```

## 🚀 Cara Menjalankan

```bash
node mabar-server.js
# atau ganti port:
PORT=8080 node mabar-server.js
```

Server akan menampilkan alamat yang bisa diakses, contoh:

```
Lokal      : http://localhost:3000
Jaringan   : http://192.168.1.10:3000   <-- bagikan alamat ini ke teman satu WiFi
```

Semua pemain membuka alamat **Jaringan** tersebut di browser (HP/laptop) yang tersambung ke **WiFi/jaringan lokal yang sama**.

## 🕹️ Memakai Library di Game Kamu

Taruh folder game di dalam folder ini (satu-satunya subfolder yang diizinkan), lalu di HTML:

```html
<script src="../mabar-core.js"></script>
<script src="../mabar-protocol.js"></script>
<script src="../mabar-client.js"></script>
<script src="game-kamu.js"></script>
```

Contoh kode klien:

```js
const klien = new MabarClient();               // default: server asal halaman ini

klien.on('state', (s) => { /* daftar pemain terbaru */ });
klien.on('sync', (pesan) => {
  // pesan = { dari, dariNama, data, waktu } — data bebas bentuknya (milik game-mu)
});
klien.on('pemainMasuk', (d) => { /* ada yang gabung */ });
klien.on('pemainKeluar', (d) => { /* ada yang keluar */ });

// Host: buat room (kode otomatis 6 digit, bisa diatur 4–9 via panjangKode)
await klien.buatRoom({ nama: 'Andi', maxPemain: 2, panjangKode: 6 });

// Teman: gabung pakai kode
await klien.gabungRoom('123456', { nama: 'Budi' });

// Kirim data game ke semua pemain lain di room
klien.kirim({ aksi: 'pilih', pilihan: 'batu' });

// Keluar
await klien.keluar();
```

## 🌐 API Server

| Endpoint | Metode | Isi | Balasan |
|---|---|---|---|
| `/api/buat-room` | POST | `{ nama, maxPemain, panjangKode }` | `{ kode, pemainId, host, state }` |
| `/api/gabung` | POST | `{ kode, nama }` | `{ kode, pemainId, host, state }` |
| `/api/events` | GET (SSE) | `?kode=&pemainId=` | stream: `room:state`, `game:sync`, `chat:pesan`, `room:masuk`, `room:keluar` |
| `/api/kirim` | POST | `{ kode, pemainId, tipe, data }` | relay `data` ke pemain lain |
| `/api/keluar` | POST | `{ kode, pemainId }` | `{ ok }` |

Kode room divalidasi ketat: **hanya angka, minimal 4 digit, maksimal 9 digit**.

## ✅ Menjalankan Uji

```bash
node uji-server.js     # 14 pemeriksaan: room, SSE, broadcast, validasi kode
node uji-game-e2e.js   # 20 pemeriksaan: simulasi pertandingan penuh + keamanan
```

## 🔐 Catatan Privasi

- Tidak ada akun, tidak ada database, tidak ada layanan cloud — semua data hanya di memori server LAN dan hilang saat server dimatikan.
- Tidak ada daftar room publik: satu-satunya cara masuk adalah tahu kodenya.
- Server hanya untuk jaringan tepercaya (WiFi rumah/kantor/hotspot HP). Jangan diekspos ke internet terbuka tanpa proteksi tambahan.
