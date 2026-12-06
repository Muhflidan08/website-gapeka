const AREAS = {
  DAOP1: ['DAOP 1 Jakarta', 'Jawa'], DAOP2: ['DAOP 2 Bandung', 'Jawa'], DAOP3: ['DAOP 3 Cirebon', 'Jawa'],
  DAOP4: ['DAOP 4 Semarang', 'Jawa'], DAOP5: ['DAOP 5 Purwokerto', 'Jawa'], DAOP6: ['DAOP 6 Yogyakarta', 'Jawa'],
  DAOP7: ['DAOP 7 Madiun', 'Jawa'], DAOP8: ['DAOP 8 Surabaya', 'Jawa'], DAOP9: ['DAOP 9 Jember', 'Jawa'],
  DIVRE1: ['Divre I Sumatera Utara & Aceh', 'Sumatera'], DIVRE2: ['Divre II Sumatera Barat', 'Sumatera'],
  DIVRE3: ['Divre III Palembang', 'Sumatera'], DIVRE4: ['Divre IV Tanjungkarang', 'Sumatera'],
  'DIVRE3/4': ['Divre III/IV (Sumatera Bagian Selatan, belum dipisah di sumber)', 'Sumatera'],
  SULSEL: ['Balai Pengelola KA Sulawesi Selatan', 'Sulawesi'],
  'KCIC/SULAWESI': ['Kereta Cepat / Sulawesi (daftar 1)', 'Lainnya'], PERKOTAAN: ['Angkutan Perkotaan (MRT/LRT)', 'Lainnya'],
};
const KIND_LABEL = {
  start: 'Berangkat', end: 'Tiba', stop: 'Berhenti', stop_unscheduled: 'Berhenti (jam tidak dicantumkan di sumber)',
  pass: 'Langsung (melintas)', single_time: 'Jam tunggal (jenis tidak dinyatakan sumber)', unknown: 'Tidak tercantum di sumber',
};
module.exports = { AREAS, KIND_LABEL };
