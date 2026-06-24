# Panduan Deploy SPP-ADTEC ke Render.com

## Langkah 1: Setup Neon.tech (PostgreSQL Database)

1. Pergi ke https://neon.tech
2. Sign up dengan GitHub
3. Klik "New Project"
4. Namakan project: `spp-adtec-db`
5. Pilih region terdekat (Singapore/Asia)
6. Klik "Create Project"
7. Copy **Connection String** yang tertera (format: `postgresql://user:pass@host/db`)

## Langkah 2: Setup Render.com

1. Pergi ke https://render.com
2. Sign up dengan GitHub
3. Klik "New +" → "Web Service"
4. Connect GitHub repository anda
5. Configure:
   - **Name**: `spp-adtec`
   - **Region**: Singapore (atau terdekat)
   - **Branch**: `main`
   - **Root Directory**: (kosongkan)
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: `Free`

6. Tambah Environment Variables:
   - Klik "Environment Variables"
   - Tambah:
     - `DATABASE_URL` = (paste connection string dari Neon)
     - `NODE_ENV` = `production`
     - `SESSION_SECRET` = (generate random string, contoh: `mysecretkey123xyz`)

7. Klik "Create Web Service"

## Langkah 3: Seed Database

Selepas deployment selesai:

1. Buka Shell di Render dashboard
2. Jalankan: `npm run seed`

Atau jalankan secara local dengan DATABASE_URL:
```bash
DATABASE_URL="postgresql://..." npm run seed
```

## Langkah 4: Akses Aplikasi

URL aplikasi anda: `https://spp-adtec.onrender.com`

**Akaun Demo:**
- Admin: `admin` / `123456`
- Pelajar: `S001` / `123456`
- Pensyarah: `L001` / `123456`

## Nota Penting

- **Free tier Render.com**: Server akan "sleep" selepas 15 minit tidak aktif. Request pertama akan ambil ~30 saat untuk "wake up".
- **Neon.tech free tier**: 0.5GB storage, cukup untuk demo.
- **Session**: Menggunakan memory store. Session akan hilang bila server restart. Untuk production, guna Redis.
- **File uploads**: Disimpan di `/public/uploads`. File akan hilang bila server restart di Render free tier.

## Troubleshooting

### Database connection error
- Pastikan DATABASE_URL betul formatnya
- Check Neon dashboard untuk memastikan database aktif

### Server tak start
- Check logs di Render dashboard
- Pastikan semua environment variables dah set

### Seed gagal
- Pastikan database empty (atau drop semua tables dulu)
- Check connection string ada SSL mode yang betul

## Upgrade ke Production

Untuk penggunaan sebenar:
1. Upgrade Render ke paid plan ($7/bulan) - tiada sleep
2. Upgrade Neon ke paid plan untuk lebih storage
3. Setup Redis untuk session management
4. Setup cloud storage (S3/Cloudinary) untuk file uploads
5. Setup email service untuk notifications
