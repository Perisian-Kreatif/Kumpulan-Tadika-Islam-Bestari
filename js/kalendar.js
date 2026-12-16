// Data kalendar Malaysia — cuti umum Persekutuan & Selangor serta cuti sekolah KPM.
// Sistem kalendar untuk halaman Takwim (takwim.html). Tiada API luar diperlukan.
//
// Sumber:
// - Cuti sekolah Kumpulan B: Kalendar Akademik KPM Sesi 2025/2026 (Surat Siaran
//   KPM Bil. 10/2024 & Bil. 13/2024), Tahun 2026 (Bil. 3/2025), Tahun 2027 (Bil. 1/2026).
// - Cuti umum: jadual Hari Kelepasan Am WA Persekutuan/Negeri (JPM) seperti disiarkan
//   untuk 2025–2027; 2028–2030 adalah anggaran (tarikh Islam tertakluk kepada
//   pengisytiharan Penyimpan Mohor Besar Raja-Raja) sehingga diwartakan.
// - Tarikh cuti penggal 2028–2030 belum diumumkan KPM — sengaja tidak disenaraikan.

const h = (tarikh, nama, pendek, liputan = 'Persekutuan', anggaran = false) =>
  ({ tarikh, nama, pendek, liputan, anggaran });

// Cuti sekolah Kumpulan B (termasuk cuti perayaan tambahan KPM) mengikut julat tarikh.
export const CUTI_SEKOLAH = [
  { from: '2025-01-01', to: '2025-02-16', title: 'Cuti Akhir Persekolahan Sesi 2024/2025', short: 'Cuti Akhir', type: 'cuti' },
  { from: '2025-03-31', to: '2025-04-04', title: 'Hari Raya Aidilfitri (termasuk cuti tambahan KPM)', short: 'Aidilfitri', type: 'umum' },
  { from: '2025-05-29', to: '2025-06-09', title: 'Cuti Penggal 1 Sesi 2025/2026', short: 'Cuti Penggal 1', type: 'cuti' },
  { from: '2025-09-13', to: '2025-09-21', title: 'Cuti Penggal 2 Sesi 2025/2026', short: 'Cuti Penggal 2', type: 'cuti' },
  { from: '2025-10-20', to: '2025-10-22', title: 'Deepavali (termasuk cuti tambahan KPM)', short: 'Deepavali', type: 'umum' },
  { from: '2025-12-20', to: '2026-01-11', title: 'Cuti Akhir Persekolahan Sesi 2025/2026', short: 'Cuti Akhir', type: 'cuti' },
  { from: '2026-02-16', to: '2026-02-20', title: 'Cuti Perayaan Tahun Baharu Cina (termasuk cuti tambahan KPM)', short: 'Tahun Baru Cina', type: 'umum' },
  { from: '2026-03-19', to: '2026-03-20', title: 'Cuti Tambahan KPM Hari Raya Aidilfitri', short: 'Aidilfitri', type: 'umum' },
  { from: '2026-03-21', to: '2026-03-29', title: 'Cuti Penggal 1', short: 'Cuti Penggal 1', type: 'cuti' },
  { from: '2026-05-23', to: '2026-06-07', title: 'Cuti Pertengahan Tahun', short: 'Cuti Tengah Tahun', type: 'cuti' },
  { from: '2026-08-29', to: '2026-09-06', title: 'Cuti Penggal 2', short: 'Cuti Penggal 2', type: 'cuti' },
  { from: '2026-11-10', to: '2026-11-10', title: 'Cuti Tambahan KPM Deepavali', short: 'Deepavali', type: 'umum' },
  { from: '2026-12-05', to: '2027-01-03', title: 'Cuti Akhir Persekolahan', short: 'Cuti Akhir', type: 'cuti' },
  { from: '2027-02-05', to: '2027-02-12', title: 'Cuti Perayaan Tahun Baharu Cina (termasuk cuti tambahan KPM)', short: 'Tahun Baru Cina', type: 'umum' },
  { from: '2027-03-06', to: '2027-03-14', title: 'Cuti Penggal 1', short: 'Cuti Penggal 1', type: 'cuti' },
  { from: '2027-05-17', to: '2027-05-21', title: 'Cuti Perayaan Hari Raya Korban & Hari Wesak (termasuk cuti tambahan KPM)', short: 'Korban & Wesak', type: 'umum' },
  { from: '2027-05-22', to: '2027-06-06', title: 'Cuti Pertengahan Tahun', short: 'Cuti Tengah Tahun', type: 'cuti' },
  { from: '2027-08-28', to: '2027-09-05', title: 'Cuti Penggal 2', short: 'Cuti Penggal 2', type: 'cuti' },
  { from: '2027-10-27', to: '2027-10-29', title: 'Deepavali (termasuk cuti tambahan KPM)', short: 'Deepavali', type: 'umum' },
  { from: '2027-12-04', to: '2028-01-02', title: 'Cuti Akhir Persekolahan', short: 'Cuti Akhir', type: 'cuti' },
];

// Cuti umum Persekutuan & Selangor (termasuk cuti gantian apabila jatuh pada hujung minggu).
export const CUTI_UMUM = [
  // ---- 2025 ----
  h('2025-01-01', 'Tahun Baru', 'Tahun Baru'),
  h('2025-01-29', 'Tahun Baru Cina', 'Tahun Baru Cina'),
  h('2025-01-30', 'Tahun Baru Cina (hari kedua)', 'Tahun Baru Cina'),
  h('2025-02-11', 'Thaipusam', 'Thaipusam', 'Selangor'),
  h('2025-03-18', 'Nuzul Al-Quran', 'Nuzul Quran', 'Selangor'),
  h('2025-03-31', 'Hari Raya Aidilfitri', 'Aidilfitri'),
  h('2025-04-01', 'Hari Raya Aidilfitri (hari kedua)', 'Aidilfitri'),
  h('2025-05-01', 'Hari Pekerja', 'Hari Pekerja'),
  h('2025-05-12', 'Hari Wesak', 'Wesak'),
  h('2025-06-07', 'Hari Raya Aidiladha (Korban)', 'Aidiladha'),
  h('2025-06-26', 'Awal Muharram', 'Awal Muharram'),
  h('2025-08-31', 'Hari Kebangsaan', 'Kebangsaan'),
  h('2025-09-05', 'Maulidur Rasul', 'Maulidur Rasul'),
  h('2025-09-16', 'Hari Malaysia', 'Hari Malaysia'),
  h('2025-10-20', 'Deepavali', 'Deepavali'),
  h('2025-12-11', 'Hari Keputeraan Sultan Selangor', 'Sultan Selangor', 'Selangor'),
  h('2025-12-25', 'Hari Krismas', 'Krismas'),
  // ---- 2026 ----
  h('2026-01-01', 'Tahun Baru', 'Tahun Baru'),
  h('2026-02-01', 'Thaipusam', 'Thaipusam', 'Selangor'),
  h('2026-02-02', 'Thaipusam (cuti gantian)', 'Thaipusam', 'Selangor'),
  h('2026-02-17', 'Tahun Baru Cina', 'Tahun Baru Cina'),
  h('2026-02-18', 'Tahun Baru Cina (hari kedua)', 'Tahun Baru Cina'),
  h('2026-03-07', 'Nuzul Al-Quran', 'Nuzul Quran', 'Selangor'),
  h('2026-03-21', 'Hari Raya Aidilfitri', 'Aidilfitri'),
  h('2026-03-22', 'Hari Raya Aidilfitri (hari kedua)', 'Aidilfitri'),
  h('2026-05-01', 'Hari Pekerja', 'Hari Pekerja'),
  h('2026-05-27', 'Hari Raya Aidiladha (Korban)', 'Aidiladha'),
  h('2026-05-31', 'Hari Wesak', 'Wesak'),
  h('2026-06-01', 'Hari Keputeraan Rasmi Yang di-Pertuan Agong', 'Agong'),
  h('2026-06-01', 'Hari Wesak (cuti gantian)', 'Wesak'),
  h('2026-06-17', 'Awal Muharram', 'Awal Muharram'),
  h('2026-08-25', 'Maulidur Rasul', 'Maulidur Rasul'),
  h('2026-08-31', 'Hari Kebangsaan', 'Kebangsaan'),
  h('2026-09-16', 'Hari Malaysia', 'Hari Malaysia'),
  h('2026-11-08', 'Deepavali', 'Deepavali'),
  h('2026-11-09', 'Deepavali (cuti gantian)', 'Deepavali'),
  h('2026-12-11', 'Hari Keputeraan Sultan Selangor', 'Sultan Selangor', 'Selangor'),
  h('2026-12-25', 'Hari Krismas', 'Krismas'),
  // ---- 2027 ----
  h('2027-01-01', 'Tahun Baru', 'Tahun Baru'),
  h('2027-01-21', 'Thaipusam', 'Thaipusam', 'Selangor', true),
  h('2027-02-06', 'Tahun Baru Cina', 'Tahun Baru Cina'),
  h('2027-02-07', 'Tahun Baru Cina (hari kedua)', 'Tahun Baru Cina'),
  h('2027-02-08', 'Tahun Baru Cina (cuti gantian)', 'Tahun Baru Cina'),
  h('2027-03-06', 'Nuzul Al-Quran', 'Nuzul Quran', 'Selangor', true),
  h('2027-03-10', 'Hari Raya Puasa (Aidilfitri)', 'Aidilfitri', 'Persekutuan', true),
  h('2027-03-11', 'Hari Raya Puasa (hari kedua)', 'Aidilfitri', 'Persekutuan', true),
  h('2027-05-01', 'Hari Pekerja', 'Hari Pekerja'),
  h('2027-05-17', 'Hari Raya Aidiladha (Korban)', 'Aidiladha', 'Persekutuan', true),
  h('2027-05-20', 'Hari Wesak', 'Wesak'),
  h('2027-06-06', 'Awal Muharram', 'Awal Muharram', 'Persekutuan', true),
  h('2027-06-07', 'Hari Keputeraan Rasmi Yang di-Pertuan Agong', 'Agong'),
  h('2027-06-08', 'Awal Muharram (cuti gantian)', 'Awal Muharram', 'Persekutuan', true),
  h('2027-08-15', 'Maulidur Rasul', 'Maulidur Rasul', 'Persekutuan', true),
  h('2027-08-16', 'Maulidur Rasul (cuti gantian)', 'Maulidur Rasul', 'Persekutuan', true),
  h('2027-08-31', 'Hari Kebangsaan', 'Kebangsaan'),
  h('2027-09-16', 'Hari Malaysia', 'Hari Malaysia'),
  h('2027-10-28', 'Deepavali', 'Deepavali', 'Persekutuan', true),
  h('2027-12-11', 'Hari Keputeraan Sultan Selangor', 'Sultan Selangor', 'Selangor'),
  h('2027-12-25', 'Hari Krismas', 'Krismas'),
  // ---- 2028 (anggaran — tertakluk kepada warta rasmi JPM & rukyah) ----
  h('2028-01-01', 'Tahun Baru', 'Tahun Baru'),
  h('2028-01-26', 'Tahun Baru Cina', 'Tahun Baru Cina'),
  h('2028-01-27', 'Tahun Baru Cina (hari kedua)', 'Tahun Baru Cina'),
  h('2028-02-13', 'Thaipusam', 'Thaipusam', 'Selangor', true),
  h('2028-02-13', 'Nuzul Al-Quran', 'Nuzul Quran', 'Selangor', true),
  h('2028-02-27', 'Hari Raya Aidilfitri', 'Aidilfitri', 'Persekutuan', true),
  h('2028-02-28', 'Hari Raya Aidilfitri (hari kedua)', 'Aidilfitri', 'Persekutuan', true),
  h('2028-02-29', 'Hari Raya Aidilfitri (cuti gantian)', 'Aidilfitri', 'Persekutuan', true),
  h('2028-05-01', 'Hari Pekerja', 'Hari Pekerja'),
  h('2028-05-05', 'Hari Raya Aidiladha (Korban)', 'Aidiladha', 'Persekutuan', true),
  h('2028-05-09', 'Hari Wesak', 'Wesak', 'Persekutuan', true),
  h('2028-05-26', 'Awal Muharram', 'Awal Muharram', 'Persekutuan', true),
  h('2028-06-05', 'Hari Keputeraan Rasmi Yang di-Pertuan Agong', 'Agong'),
  h('2028-08-04', 'Maulidur Rasul', 'Maulidur Rasul', 'Persekutuan', true),
  h('2028-08-31', 'Hari Kebangsaan', 'Kebangsaan'),
  h('2028-09-16', 'Hari Malaysia', 'Hari Malaysia'),
  h('2028-10-17', 'Deepavali', 'Deepavali', 'Persekutuan', true),
  h('2028-12-11', 'Hari Keputeraan Sultan Selangor', 'Sultan Selangor', 'Selangor'),
  h('2028-12-25', 'Hari Krismas', 'Krismas'),
  // ---- 2029 (anggaran) ----
  h('2029-01-01', 'Tahun Baru', 'Tahun Baru'),
  h('2029-01-30', 'Thaipusam', 'Thaipusam', 'Selangor', true),
  h('2029-02-01', 'Nuzul Al-Quran', 'Nuzul Quran', 'Selangor', true),
  h('2029-02-13', 'Tahun Baru Cina', 'Tahun Baru Cina'),
  h('2029-02-14', 'Tahun Baru Cina (hari kedua)', 'Tahun Baru Cina'),
  h('2029-02-15', 'Hari Raya Aidilfitri', 'Aidilfitri', 'Persekutuan', true),
  h('2029-02-16', 'Hari Raya Aidilfitri (hari kedua)', 'Aidilfitri', 'Persekutuan', true),
  h('2029-04-24', 'Hari Raya Aidiladha (Korban)', 'Aidiladha', 'Persekutuan', true),
  h('2029-05-01', 'Hari Pekerja', 'Hari Pekerja'),
  h('2029-05-14', 'Awal Muharram', 'Awal Muharram', 'Persekutuan', true),
  h('2029-05-27', 'Hari Wesak', 'Wesak', 'Persekutuan', true),
  h('2029-05-28', 'Hari Wesak (cuti gantian)', 'Wesak', 'Persekutuan', true),
  h('2029-06-04', 'Hari Keputeraan Rasmi Yang di-Pertuan Agong', 'Agong'),
  h('2029-07-24', 'Maulidur Rasul', 'Maulidur Rasul', 'Persekutuan', true),
  h('2029-08-31', 'Hari Kebangsaan', 'Kebangsaan'),
  h('2029-09-16', 'Hari Malaysia', 'Hari Malaysia'),
  h('2029-09-17', 'Hari Malaysia (cuti gantian)', 'Hari Malaysia', 'Persekutuan', true),
  h('2029-11-05', 'Deepavali', 'Deepavali', 'Persekutuan', true),
  h('2029-12-11', 'Hari Keputeraan Sultan Selangor', 'Sultan Selangor', 'Selangor'),
  h('2029-12-25', 'Hari Krismas', 'Krismas'),
  // ---- 2030 (anggaran) ----
  h('2030-01-01', 'Tahun Baru', 'Tahun Baru'),
  h('2030-01-20', 'Thaipusam', 'Thaipusam', 'Selangor', true),
  h('2030-01-21', 'Thaipusam (cuti gantian)', 'Thaipusam', 'Selangor', true),
  h('2030-01-22', 'Nuzul Al-Quran', 'Nuzul Quran', 'Selangor', true),
  h('2030-02-03', 'Tahun Baru Cina', 'Tahun Baru Cina'),
  h('2030-02-04', 'Tahun Baru Cina (hari kedua)', 'Tahun Baru Cina'),
  h('2030-02-05', 'Hari Raya Aidilfitri', 'Aidilfitri', 'Persekutuan', true),
  h('2030-02-06', 'Hari Raya Aidilfitri (hari kedua)', 'Aidilfitri', 'Persekutuan', true),
  h('2030-04-14', 'Hari Raya Aidiladha (Korban)', 'Aidiladha', 'Persekutuan', true),
  h('2030-04-15', 'Hari Raya Aidiladha (cuti gantian)', 'Aidiladha', 'Persekutuan', true),
  h('2030-05-01', 'Hari Pekerja', 'Hari Pekerja'),
  h('2030-05-04', 'Awal Muharram', 'Awal Muharram', 'Persekutuan', true),
  h('2030-05-16', 'Hari Wesak', 'Wesak', 'Persekutuan', true),
  h('2030-06-03', 'Hari Keputeraan Rasmi Yang di-Pertuan Agong', 'Agong'),
  h('2030-07-13', 'Maulidur Rasul', 'Maulidur Rasul', 'Persekutuan', true),
  h('2030-08-31', 'Hari Kebangsaan', 'Kebangsaan'),
  h('2030-09-16', 'Hari Malaysia', 'Hari Malaysia'),
  h('2030-10-26', 'Deepavali', 'Deepavali', 'Persekutuan', true),
  h('2030-12-11', 'Hari Keputeraan Sultan Selangor', 'Sultan Selangor', 'Selangor'),
  h('2030-12-25', 'Hari Krismas', 'Krismas'),
];

/** Semua cuti umum (Persekutuan & Selangor) pada satu tarikh ISO. */
export function cutiPada(tarikh) {
  return CUTI_UMUM.filter(c => c.tarikh === tarikh);
}

/** Julat cuti sekolah KPM yang meliputi tarikh (jika ada). */
export function julatSekolah(tarikh) {
  return CUTI_SEKOLAH.filter(r => tarikh >= r.from && tarikh <= r.to);
}

/** Julat navigasi takwim yang disokong. */
export const JULAT_TAKWIM = { mula: '2025-01-01', akhir: '2030-12-31' };
