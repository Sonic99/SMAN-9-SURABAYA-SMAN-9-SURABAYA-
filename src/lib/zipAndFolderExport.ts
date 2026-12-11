import { AttendanceRecord, EmployeeRecord, SchoolConfig } from '../types/attendance';
import { BULAN_INDONESIA, DEFAULT_WORKCODE } from './geoAndSchedule';

export interface ZipFileEntry {
  path: string;
  data: Uint8Array;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(entries: ZipFileEntry[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const data = entry.data;
    const crc = crc32(data);

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true);      // Store (no compression)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u)),
    ...centralParts.map((u) => new Uint8Array(u)),
    new Uint8Array(endRecord),
  ];
  return new Blob(blobParts, { type: 'application/zip' });
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const parts = dataUrl.split(',');
  if (parts.length !== 2) return null;
  try {
    const bin = atob(parts[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9_\-.]+/g, '_').replace(/^_+|_+$/g, '') || 'file';
}

export function recordsToCsv(records: AttendanceRecord[]): string {
  const header = [
    'Tanggal (WIB)',
    'Jam (WIB)',
    'Nama',
    'NIP/ID',
    'Unit/Jabatan',
    'Workcode',
    'Jenis',
    'Mode',
    'Status',
    'Telat (Menit)',
    'Pulang Awal (Menit)',
    'Latitude',
    'Longitude',
    'Jarak (m)',
    'Lokasi',
    'Catatan',
  ];
  const esc = (v: string | number | undefined) =>
    `"${String(v ?? '').replace(/"/g, '""')}"`;

  return (
    '\uFEFF' +
    [
      header.map(esc).join(','),
      ...records.map((r) =>
        [
          r.dateKey,
          r.timeWib,
          r.userName,
          r.userNip,
          r.userUnit,
          r.workcode || DEFAULT_WORKCODE,
          r.type.toUpperCase(),
          r.workMode,
          r.status,
          r.lateMinutes,
          r.earlyLeaveMinutes,
          r.latitude,
          r.longitude,
          r.distanceMeters,
          r.locationLabel,
          r.notes,
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n')
  );
}

export function employeesToCsv(employees: EmployeeRecord[]): string {
  const header = [
    'NIP',
    'Nama',
    'Jabatan',
    'Golongan',
    'Email',
    'No_WA',
    'Workcode',
    'Alamat_Rumah',
    'Lat_Rumah',
    'Lng_Rumah',
    'Rumah_Terkunci',
    'Data_Diamankan',
  ];
  const esc = (v: string | number | boolean | undefined) =>
    `"${String(v ?? '').replace(/"/g, '""')}"`;

  return (
    '\uFEFF' +
    [
      header.map(esc).join(','),
      ...employees.map((e) =>
        [
          e.nip,
          e.name,
          e.jabatan,
          e.golongan,
          e.email,
          e.phone || '',
          e.workcode || DEFAULT_WORKCODE,
          e.homeAddress,
          e.homeLat,
          e.homeLng,
          e.homeLocked ? 'YA' : 'TIDAK',
          e.isSecured ? 'YA' : 'TIDAK',
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n')
  );
}

export function buildKopHtmlReport(
  title: string,
  subtitle: string,
  config: Omit<SchoolConfig, 'updatedAt'>,
  records: AttendanceRecord[]
): string {
  const escapeHtml = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const rowsHtml = records
    .map(
      (r, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(r.dateKey)}</td>
        <td>${escapeHtml(r.timeWib)}</td>
        <td>${escapeHtml(r.userName)}</td>
        <td>${escapeHtml(r.userNip || '-')}</td>
        <td>${escapeHtml(r.type.toUpperCase())}</td>
        <td>${escapeHtml(r.workMode)}</td>
        <td>${escapeHtml(r.status)}</td>
        <td>${escapeHtml(r.workcode || config.workcode)}</td>
        <td>${r.distanceMeters} m</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 28px; font-size: 12px; }
  .kop { display: flex; align-items: center; gap: 18px; border-bottom: 4px double #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
  .kop-text { flex: 1; text-align: center; }
  .kop-l1 { font-size: 13px; font-weight: bold; letter-spacing: 0.4px; }
  .kop-l2 { font-size: 14px; font-weight: bold; letter-spacing: 0.5px; }
  .kop-name { font-size: 18px; font-weight: 800; margin: 2px 0; }
  .kop-addr { font-size: 11px; color: #334155; }
  .meta { margin-bottom: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; }
  .ttd { margin-top: 28px; display: flex; justify-content: flex-end; }
  .ttd-box { width: 260px; text-align: left; }
</style>
</head>
<body>
  <div class="kop">
    ${
      config.logoDataUrl
        ? `<img src="${config.logoDataUrl}" alt="Logo" style="width:68px;height:68px;object-fit:contain;" />`
        : ''
    }
    <div class="kop-text">
      <div class="kop-l1">${escapeHtml(config.headerLine1)}</div>
      <div class="kop-l2">${escapeHtml(config.headerLine2)}</div>
      <div class="kop-name">${escapeHtml(config.schoolName)}</div>
      <div class="kop-addr">${escapeHtml(config.schoolAddress)}</div>
      <div class="kop-addr">${escapeHtml(config.schoolContact)} · NPSN: ${escapeHtml(config.npsn)}</div>
    </div>
  </div>
  <div class="meta">
    <strong>${escapeHtml(title)}</strong><br/>
    <span>${escapeHtml(subtitle)}</span><br/>
    <span>Workcode: <strong>${escapeHtml(config.workcode)}</strong></span>
  </div>
  <table>
    <thead>
      <tr>
        <th>No</th><th>Tanggal</th><th>Jam WIB</th><th>Nama</th><th>NIP/ID</th>
        <th>Jenis</th><th>Mode</th><th>Status</th><th>Workcode</th><th>Jarak</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="10">Tidak ada catatan pada periode ini.</td></tr>'}
    </tbody>
  </table>
  <div class="ttd">
    <div class="ttd-box">
      <p>Surabaya, ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <p>Mengetahui,<br/>Kepala Sekolah</p>
      <br/><br/>
      <p><strong>${escapeHtml(config.kepalaSekolah)}</strong><br/>NIP. ${escapeHtml(config.kepalaSekolahNip)}</p>
    </div>
  </div>
</body>
</html>`;
}

export function buildPeriodArchiveEntries(
  yearKey: string,
  records: AttendanceRecord[],
  employees: EmployeeRecord[],
  config: Omit<SchoolConfig, 'updatedAt'>
): ZipFileEntry[] {
  const encoder = new TextEncoder();
  const rootDir = `e-Presensi_${sanitizeFilename(config.schoolName)}_${yearKey}`;
  const yearRecords = records.filter((r) => r.yearKey === yearKey);
  const entries: ZipFileEntry[] = [];

  // Root metadata, config & employee master
  entries.push({
    path: `${rootDir}/00_Kop_dan_Konfigurasi_Workcode.json`,
    data: encoder.encode(JSON.stringify(config, null, 2)),
  });
  entries.push({
    path: `${rootDir}/00_Database_Pegawai.csv`,
    data: encoder.encode(employeesToCsv(employees)),
  });
  entries.push({
    path: `${rootDir}/Rekap_Tahunan_${yearKey}.csv`,
    data: encoder.encode(recordsToCsv(yearRecords)),
  });

  // Group by monthKey -> dateKey
  const monthsMap = new Map<string, AttendanceRecord[]>();
  for (const rec of yearRecords) {
    const arr = monthsMap.get(rec.monthKey) || [];
    arr.push(rec);
    monthsMap.set(rec.monthKey, arr);
  }

  for (const [monthKey, mRecords] of Array.from(monthsMap.entries()).sort()) {
    const monthNum = parseInt(monthKey.split('-')[1] || '1', 10);
    const monthName = BULAN_INDONESIA[Math.max(0, Math.min(11, monthNum - 1))];
    const monthDir = `${rootDir}/${monthKey}_${monthName}`;

    entries.push({
      path: `${monthDir}/Rekap_Bulanan_${monthKey}.csv`,
      data: encoder.encode(recordsToCsv(mRecords)),
    });
    entries.push({
      path: `${monthDir}/Laporan_Kop_Resmi_${monthKey}.html`,
      data: encoder.encode(
        buildKopHtmlReport(
          `LAPORAN PRESENSI BULANAN (${monthName.toUpperCase()} ${yearKey})`,
          `Periode Bulan: ${monthKey} · Total Catatan: ${mRecords.length}`,
          config,
          mRecords
        )
      ),
    });

    const daysMap = new Map<string, AttendanceRecord[]>();
    for (const rec of mRecords) {
      const dArr = daysMap.get(rec.dateKey) || [];
      dArr.push(rec);
      daysMap.set(rec.dateKey, dArr);
    }

    for (const [dateKey, dRecords] of Array.from(daysMap.entries()).sort()) {
      const dayDir = `${monthDir}/${dateKey}`;
      entries.push({
        path: `${dayDir}/Presensi_Harian_${dateKey}.csv`,
        data: encoder.encode(recordsToCsv(dRecords)),
      });

      for (const rec of dRecords) {
        const photoBytes = dataUrlToBytes(rec.photoDataUrl);
        if (photoBytes) {
          const safeTime = rec.timeWib.replace(/:/g, '-');
          const safeName = sanitizeFilename(rec.userName);
          entries.push({
            path: `${dayDir}/Foto_Geotag/${safeName}_${rec.type}_${safeTime}.jpg`,
            data: photoBytes,
          });
        }
      }
    }
  }

  return entries;
}

export async function writeEntriesToDirectoryHandle(
  entries: ZipFileEntry[]
): Promise<{ ok: boolean; reason?: string; count: number }> {
  const picker = (
    window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker;

  if (!picker) {
    return {
      ok: false,
      reason: 'Browser atau iframe tidak mendukung akses folder langsung. Gunakan Unduh Arsip Folder (.zip).',
      count: 0,
    };
  }

  try {
    const rootHandle = await picker({ mode: 'readwrite' });
    let written = 0;
    for (const entry of entries) {
      const segments = entry.path.split('/').filter(Boolean);
      const fileName = segments.pop();
      if (!fileName) continue;
      let dir = rootHandle;
      for (const folder of segments) {
        dir = await dir.getDirectoryHandle(folder, { create: true });
      }
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(new Uint8Array(entry.data));
      await writable.close();
      written++;
    }
    return { ok: true, count: written };
  } catch (err) {
    return {
      ok: false,
      reason:
        err instanceof Error
          ? err.message
          : 'Akses direktori lokal dibatalkan atau dibatasi oleh iframe.',
      count: 0,
    };
  }
}
