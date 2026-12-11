import { AttendanceStatus, AttendanceType, SchoolConfig, WorkMode } from '../types/attendance';

export const DEFAULT_WORKCODE = '( JATIM ) SEKOLAH 5 HARI_DINDIK';
export const DEFAULT_PUBLIC_WEB_URL =
  'https://ais-pre-6xkuxl5m5ibqz5ju3tsgdd-924155175107.asia-east1.run.app';
export const DEFAULT_EMBLEM_PATH = '/src/assets/images/sman9_school_emblem_1796174483104.jpg';

export const SMAN9_SURABAYA = {
  name: 'SMA Negeri 9 Surabaya',
  address: 'Jl. Wijaya Kusuma No. 48, Ketabang, Kec. Genteng, Surabaya 60272',
  latitude: -7.257475,
  longitude: 112.750175,
  radiusMeters: 200,
};

export const DEFAULT_SCHOOL_CONFIG: Omit<SchoolConfig, 'updatedAt'> = {
  id: 'schoolConfig',
  headerLine1: 'PEMERINTAH PROVINSI JAWA TIMUR',
  headerLine2: 'DINAS PENDIDIKAN',
  schoolName: 'SMA NEGERI 9 SURABAYA',
  schoolAddress: 'Jl. Wijaya Kusuma No. 48, Ketabang, Kec. Genteng, Kota Surabaya 60272',
  schoolContact: 'Telp. (031) 5341175 · Laman: www.sman9sby.sch.id · Email: smanixsurabaya@gmail.com',
  npsn: '20532245',
  webUrl: DEFAULT_PUBLIC_WEB_URL,
  schoolLat: SMAN9_SURABAYA.latitude,
  schoolLng: SMAN9_SURABAYA.longitude,
  schoolRadiusMeters: SMAN9_SURABAYA.radiusMeters,
  workcode: DEFAULT_WORKCODE,
  kepalaSekolah: 'Kepala SMA Negeri 9 Surabaya',
  kepalaSekolahNip: '-',
  logoDataUrl: '',
  updatedBy: 'sistem',
};

export const WFH_RADIUS_METERS = 200;

export const HARI_INDONESIA = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export const BULAN_INDONESIA = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '-';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export interface WibTimeParts {
  yearKey: string;
  monthKey: string;
  dateKey: string;
  timeWib: string;
  dayOfWeek: number;
  dayName: string;
  hour: number;
  minute: number;
  second: number;
  formattedDate: string;
  isWeekend: boolean;
}

export function getWibTimeParts(now: Date = new Date()): WibTimeParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value ?? '';

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hourStr = getPart('hour') === '24' ? '00' : getPart('hour');
  const minuteStr = getPart('minute');
  const secondStr = getPart('second');
  const weekdayShort = getPart('weekday');

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const dayOfWeek = weekdayMap[weekdayShort] ?? 1;
  const monthIdx = Math.max(0, Math.min(11, parseInt(month, 10) - 1));
  const dayNum = parseInt(day, 10);

  return {
    yearKey: year,
    monthKey: `${year}-${month}`,
    dateKey: `${year}-${month}-${day}`,
    timeWib: `${hourStr}:${minuteStr}:${secondStr}`,
    dayOfWeek,
    dayName: HARI_INDONESIA[dayOfWeek],
    hour: parseInt(hourStr, 10),
    minute: parseInt(minuteStr, 10),
    second: parseInt(secondStr, 10),
    formattedDate: `${HARI_INDONESIA[dayOfWeek]}, ${dayNum} ${BULAN_INDONESIA[monthIdx]} ${year}`,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
  };
}

export interface ScheduleEvaluation {
  status: AttendanceStatus;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  targetTimeLabel: string;
  scheduleRuleLabel: string;
}

export function getExpectedDepartureLabel(dayOfWeek: number): string {
  return dayOfWeek === 5 ? '16:00 WIB' : '15:30 WIB';
}

export function evaluateAttendanceSchedule(
  type: AttendanceType,
  wib: WibTimeParts
): ScheduleEvaluation {
  const totalSeconds = wib.hour * 3600 + wib.minute * 60 + wib.second;
  const isFriday = wib.dayOfWeek === 5;
  const targetDepartureMinutes = isFriday ? 16 * 60 : 15 * 60 + 30;
  const targetDepartureLabel = isFriday ? '16:00 WIB' : '15:30 WIB';

  if (type === 'datang') {
    const targetStartSeconds = 7 * 3600 + 59;
    if (totalSeconds <= targetStartSeconds) {
      return {
        status: 'Tepat Waktu',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        targetTimeLabel: '07:00 WIB',
        scheduleRuleLabel: 'Masuk 07:00 WIB (Senin – Jumat)',
      };
    }
    const diffMinutes = Math.max(1, Math.ceil((totalSeconds - 7 * 3600) / 60));
    return {
      status: 'Terlambat',
      lateMinutes: diffMinutes,
      earlyLeaveMinutes: 0,
      targetTimeLabel: '07:00 WIB',
      scheduleRuleLabel: 'Masuk 07:00 WIB (Senin – Jumat)',
    };
  }

  const targetEndSeconds = targetDepartureMinutes * 60;
  if (totalSeconds >= targetEndSeconds) {
    return {
      status: 'Sesuai Jadwal',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      targetTimeLabel: targetDepartureLabel,
      scheduleRuleLabel: isFriday
        ? 'Pulang Jumat 16:00 WIB'
        : 'Pulang Senin–Kamis 15:30 WIB',
    };
  }
  const earlyMinutes = Math.max(1, Math.ceil((targetEndSeconds - totalSeconds) / 60));
  return {
    status: 'Pulang Awal',
    lateMinutes: 0,
    earlyLeaveMinutes: earlyMinutes,
    targetTimeLabel: targetDepartureLabel,
    scheduleRuleLabel: isFriday
      ? 'Pulang Jumat 16:00 WIB'
      : 'Pulang Senin–Kamis 15:30 WIB',
  };
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  const fallback = `Koordinat ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=17&accept-language=id`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      display_name?: string;
      address?: {
        road?: string;
        suburb?: string;
        village?: string;
        city_district?: string;
        city?: string;
      };
    };
    if (data.address) {
      const parts = [
        data.address.road,
        data.address.village || data.address.suburb,
        data.address.city_district,
        data.address.city,
      ].filter(Boolean);
      if (parts.length > 0) return parts.join(', ').slice(0, 240);
    }
    return data.display_name ? data.display_name.slice(0, 240) : fallback;
  } catch {
    return fallback;
  }
}

export interface GeotagStampMetadata {
  userName: string;
  userNip: string;
  workcode?: string;
  type: AttendanceType;
  workMode: WorkMode;
  status: AttendanceStatus;
  formattedDate: string;
  timeWib: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  distanceMeters: number;
  locationLabel: string;
}

export function burnGeotagToPhoto(
  source: HTMLVideoElement | HTMLImageElement,
  meta: GeotagStampMetadata
): string {
  const rawWidth =
    source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const rawHeight =
    source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;

  const targetWidth = 720;
  const aspect = rawWidth > 0 && rawHeight > 0 ? rawHeight / rawWidth : 0.75;
  const targetHeight = Math.round(targetWidth * aspect);

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  const bannerHeight = 154;
  const yStart = targetHeight - bannerHeight;

  const grad = ctx.createLinearGradient(0, yStart - 28, 0, targetHeight);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
  grad.addColorStop(0.22, 'rgba(15, 23, 42, 0.86)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, yStart - 28, targetWidth, bannerHeight + 28);

  ctx.fillStyle = '#EAB308';
  ctx.fillRect(20, yStart + 6, 48, 3);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 15px "Plus Jakarta Sans", system-ui, sans-serif';
  const modeLabel = meta.workMode === 'WFO' ? 'WFO · SMAN 9 SURABAYA' : 'WFH · ALAMAT RUMAH TERKUNCI';
  const typeLabel = meta.type === 'datang' ? 'ABSEN DATANG' : 'ABSEN PULANG';
  ctx.fillText(`SMA NEGERI 9 SURABAYA  |  ${typeLabel} (${modeLabel})`, 20, yStart + 28);

  const statusColor =
    meta.status === 'Tepat Waktu' || meta.status === 'Sesuai Jadwal'
      ? '#4ADE80'
      : '#FBBF24';
  ctx.fillStyle = statusColor;
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  const statusText = meta.status.toUpperCase();
  const statusWidth = ctx.measureText(statusText).width;
  ctx.fillText(statusText, targetWidth - statusWidth - 20, yStart + 28);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 14px "DM Sans", system-ui, sans-serif';
  const nipPart = meta.userNip ? `NIP/ID: ${meta.userNip}` : 'Pegawai Terverifikasi';
  ctx.fillText(`${meta.userName}  ·  ${nipPart}`, 20, yStart + 52);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(`${meta.formattedDate}  ·  ${meta.timeWib} WIB`, 20, yStart + 74);

  ctx.fillStyle = '#93C5FD';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText(
    `GPS: ${meta.latitude.toFixed(6)}, ${meta.longitude.toFixed(6)}  ·  Akurasi ±${Math.round(
      meta.accuracyMeters
    )} m  ·  Jarak: ${formatDistance(meta.distanceMeters)}`,
    20,
    yStart + 96
  );

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '400 12px "DM Sans", system-ui, sans-serif';
  const maxLabelChars = 76;
  const locText =
    meta.locationLabel.length > maxLabelChars
      ? `${meta.locationLabel.slice(0, maxLabelChars - 1)}…`
      : meta.locationLabel;
  ctx.fillText(`Lokasi: ${locText}`, 20, yStart + 118);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 11px "JetBrains Mono", monospace';
  const wc = meta.workcode || DEFAULT_WORKCODE;
  ctx.fillText(`Workcode: ${wc}`, 20, yStart + 139);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  if (dataUrl.length > 380000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.6);
  }
  return dataUrl;
}

export const DEFAULT_EMPLOYEE_EMAIL_DOMAIN = 'sman9sby.sch.id';

const HONORIFIC_PREFIXES = new Set([
  'drs',
  'dra',
  'dr',
  'ir',
  'prof',
  'h',
  'hj',
  'spd',
  'mpd',
  'msi',
  'ssi',
  'kom',
  'skom',
  'mkom',
  'se',
  'mm',
  'sh',
  'mh',
  'sag',
  'mag',
  'gr',
]);

export function generateEmployeeEmail(
  name: string,
  nip: string,
  existingEmails?: Iterable<string>,
  domain: string = DEFAULT_EMPLOYEE_EMAIL_DOMAIN
): string {
  const cleanDomain = domain
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9.-]/g, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN;

  const existingSet = new Set<string>();
  if (existingEmails) {
    for (const em of existingEmails) {
      if (em) existingSet.add(em.trim().toLowerCase());
    }
  }

  const rawWords = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !HONORIFIC_PREFIXES.has(w));

  const cleanNipDigits = nip.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const nipSuffix = cleanNipDigits.slice(-4);

  let baseLocal =
    rawWords.length >= 2
      ? `${rawWords[0]}.${rawWords[1]}`
      : rawWords[0] || `pegawai.${nipSuffix || 'sman9'}`;

  baseLocal = baseLocal.slice(0, 40).replace(/^\.+|\.+$/g, '');
  if (!baseLocal) {
    baseLocal = `pegawai.${cleanNipDigits || Date.now()}`;
  }

  let candidate = `${baseLocal}@${cleanDomain}`;
  if (!existingSet.has(candidate)) {
    return candidate;
  }

  if (nipSuffix) {
    candidate = `${baseLocal}.${nipSuffix}@${cleanDomain}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }

  let counter = 2;
  while (existingSet.has(`${baseLocal}.${counter}@${cleanDomain}`)) {
    counter++;
  }
  return `${baseLocal}.${counter}@${cleanDomain}`;
}

export function generateEmployeePassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint32Array(6);
  crypto.getRandomValues(buf);
  const suffix = Array.from(buf, (v) => chars[v % chars.length]).join('');
  return `Sman9@${suffix}`;
}

export function resolveLoginEmail(
  emailOrUsername: string,
  domain: string = DEFAULT_EMPLOYEE_EMAIL_DOMAIN
): string {
  const clean = emailOrUsername.trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  const cleanDomain =
    domain
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/[^a-z0-9.-]/g, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN;
  return `${clean.replace(/[^a-z0-9._-]/g, '')}@${cleanDomain}`;
}

export function extractUsernameFromEmail(email: string): string {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return '-';
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  return clean.slice(0, atIdx);
}

export function normalizeEmployeeIdUsername(idOrNip: string): string {
  return idOrNip
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 40);
}

export function resolveEmployeeIdAuthEmail(
  employeeId: string,
  domain: string = DEFAULT_EMPLOYEE_EMAIL_DOMAIN
): string {
  const trimmed = employeeId.trim();
  if (!trimmed || trimmed.includes('@')) return '';
  const cleanId = normalizeEmployeeIdUsername(trimmed);
  if (!cleanId) return '';
  const cleanDomain =
    domain
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/[^a-z0-9.-]/g, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN;
  return `${cleanId}@${cleanDomain}`;
}

export function generateEmployeeIdEmail(
  nip: string,
  existingEmails?: Iterable<string>,
  domain: string = DEFAULT_EMPLOYEE_EMAIL_DOMAIN
): string {
  const cleanDomain =
    domain
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/[^a-z0-9.-]/g, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN;

  const existingSet = new Set<string>();
  if (existingEmails) {
    for (const em of existingEmails) {
      if (em) existingSet.add(em.trim().toLowerCase());
    }
  }

  let baseId = normalizeEmployeeIdUsername(nip);
  if (!baseId) {
    baseId = `pegawai.${Date.now()}`;
  }

  const candidate = `${baseId}@${cleanDomain}`;
  if (!existingSet.has(candidate)) {
    return candidate;
  }

  let counter = 2;
  while (existingSet.has(`${baseId}.${counter}@${cleanDomain}`)) {
    counter++;
  }
  return `${baseId}.${counter}@${cleanDomain}`;
}

export function generateEmployeeLoginToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint32Array(8);
  crypto.getRandomValues(buf);
  const part1 = Array.from(buf.slice(0, 4), (v) => chars[v % chars.length]).join('');
  const part2 = Array.from(buf.slice(4, 8), (v) => chars[v % chars.length]).join('');
  return `S9-${part1}-${part2}`;
}

export function normalizeLoginToken(token: string): string {
  return token.trim().toUpperCase();
}

export async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildVersionedAuthAlias(
  employeeIdOrDocId: string,
  tokenVersion: number = 1,
  domain: string = DEFAULT_EMPLOYEE_EMAIL_DOMAIN
): string {
  const cleanKey =
    normalizeEmployeeIdUsername(employeeIdOrDocId).slice(0, 32) ||
    `emp${Date.now().toString(36)}`;
  const safeVersion = Math.max(1, Math.floor(tokenVersion));
  const cleanDomain =
    domain
      .trim()
      .toLowerCase()
      .replace(/^@+/, '')
      .replace(/[^a-z0-9.-]/g, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN;
  const nonce = Math.random().toString(36).slice(2, 6);
  return `id.${cleanKey}.v${safeVersion}.${nonce}@${cleanDomain}`;
}

export function generateTokenRequestId(): string {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  const hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  return `treq_${hex}`;
}

export const TOKEN_KEEP_DURATION_MS = 3 * 60 * 1000;

export function formatCountdownSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function normalizeWhatsappNumber(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`.slice(0, 16);
  }
  if (digits.startsWith('8')) {
    return `62${digits}`.slice(0, 16);
  }
  return digits.slice(0, 16);
}

export function buildTokenWhatsappMessage(params: {
  employeeName: string;
  employeeId: string;
  token: string;
  schoolName?: string;
  appUrl?: string;
}): string {
  const school = params.schoolName || 'SMA Negeri 9 Surabaya';
  const lines = [
    `Halo *${params.employeeName || 'Bapak/Ibu Pegawai'}*,`,
    `Berikut pembaruan akses login *e-Presensi ${school}* Anda:`,
    '',
    `Username (ID Pegawai): *${params.employeeId}*`,
    `Password (Token Baru): *${params.token}*`,
  ];
  if (params.appUrl) {
    lines.push('', `Link Presensi: ${params.appUrl}`);
  }
  lines.push('', 'Silakan masuk menggunakan ID Pegawai dan Token baru di atas. Terima kasih.');
  return lines.join('\n');
}

export function buildTokenWhatsappUrl(params: {
  phone?: string;
  employeeName: string;
  employeeId: string;
  token: string;
  schoolName?: string;
  appUrl?: string;
}): string {
  const waNum = normalizeWhatsappNumber(params.phone || '');
  const text = buildTokenWhatsappMessage(params);
  const encoded = encodeURIComponent(text);
  return waNum.length >= 9
    ? `https://wa.me/${waNum}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

