import { AttendanceStatus, AttendanceType, WorkMode } from '../types/attendance';

export const SMAN9_SURABAYA = {
  name: 'SMA Negeri 9 Surabaya',
  address: 'Jl. Wijaya Kusuma No. 48, Ketabang, Kec. Genteng, Surabaya 60272',
  latitude: -7.2575,
  longitude: 112.7502,
  radiusMeters: 200,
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
    // Batas absen datang: 07:00:59 WIB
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

  // Absen pulang: Senin-Kamis 15:30 WIB, Jumat 16:00 WIB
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

  // Mirror webcam feed horizontally only if video element is mirrored in preview;
  // draw clean un-mirrored image for accurate readable text & facial evidence
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

  const bannerHeight = 148;
  const yStart = targetHeight - bannerHeight;

  // Measured contrast scrim
  const grad = ctx.createLinearGradient(0, yStart - 28, 0, targetHeight);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
  grad.addColorStop(0.22, 'rgba(15, 23, 42, 0.86)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, yStart - 28, targetWidth, bannerHeight + 28);

  // Subtle top gold accent rule inside stamp
  ctx.fillStyle = '#EAB308';
  ctx.fillRect(20, yStart + 6, 48, 3);

  // Header line
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 15px "Plus Jakarta Sans", system-ui, sans-serif';
  const modeLabel = meta.workMode === 'WFO' ? 'WFO · SMAN 9 SURABAYA' : 'WFH · ALAMAT RUMAH TERKUNCI';
  const typeLabel = meta.type === 'datang' ? 'ABSEN DATANG' : 'ABSEN PULANG';
  ctx.fillText(`SMA NEGERI 9 SURABAYA  |  ${typeLabel} (${modeLabel})`, 20, yStart + 28);

  // Status badge on right
  const statusColor =
    meta.status === 'Tepat Waktu' || meta.status === 'Sesuai Jadwal'
      ? '#4ADE80'
      : '#FBBF24';
  ctx.fillStyle = statusColor;
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  const statusText = meta.status.toUpperCase();
  const statusWidth = ctx.measureText(statusText).width;
  ctx.fillText(statusText, targetWidth - statusWidth - 20, yStart + 28);

  // Employee Name & NIP
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 14px "DM Sans", system-ui, sans-serif';
  const nipPart = meta.userNip ? `NIP/ID: ${meta.userNip}` : 'Pegawai Terverifikasi';
  ctx.fillText(`${meta.userName}  ·  ${nipPart}`, 20, yStart + 52);

  // Date & WIB Time
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText(`${meta.formattedDate}  ·  ${meta.timeWib} WIB`, 20, yStart + 74);

  // Geotag Coordinates & Distance
  ctx.fillStyle = '#93C5FD';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText(
    `GPS: ${meta.latitude.toFixed(6)}, ${meta.longitude.toFixed(6)}  ·  Akurasi ±${Math.round(
      meta.accuracyMeters
    )} m  ·  Jarak: ${formatDistance(meta.distanceMeters)}`,
    20,
    yStart + 96
  );

  // Location label (truncated cleanly)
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
  ctx.fillText('Terverifikasi Geotag Radius 200 m · e-Presensi SMAN 9 Surabaya', 20, yStart + 137);

  // Compress JPEG cleanly so it stays well within Firestore 1MB doc limit
  let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  if (dataUrl.length > 380000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.6);
  }
  return dataUrl;
}
