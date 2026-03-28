# RowBot Desktop

Scaffold awal desktop app lokal untuk chat internal Tuan dengan RowBot.

## Status saat ini

- Frontend: React + TypeScript + Vite
- UI: chat minimalis siap dikembangkan
- Backend OpenClaw: belum disambungkan
- Desktop shell (Tauri): belum diaktifkan karena toolchain Rust/Tauri belum terpasang di mesin ini

## Jalankan UI sekarang

```bash
cd projects/rowbot-desktop
npm install
npm run dev
```

Lalu buka URL lokal dari Vite di browser.

## Target tahap berikutnya

1. Pasang Rust toolchain
2. Inisialisasi Tauri
3. Sambungkan UI ke backend OpenClaw lokal
4. Tambahkan packaging Ubuntu desktop app

## Catatan

Project ini sengaja dibuat minimalis dulu: fokus ke pengalaman chat sebelum sidebar/history/settings dikerjakan.
