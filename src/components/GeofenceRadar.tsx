import React from 'react';
import { ExternalLink, Lock, MapPin, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { GeoPositionState, WorkMode } from '../types/attendance';
import { formatDistance } from '../lib/geoAndSchedule';

interface GeofenceRadarProps {
  workMode: WorkMode;
  targetName: string;
  targetAddress: string;
  targetLat: number;
  targetLng: number;
  radiusMeters: number;
  isHomeLocked?: boolean;
  isHomeConfigured?: boolean;
  geoState: GeoPositionState | null;
  geoError: string | null;
  isLocating: boolean;
  distanceMeters: number | null;
  isWithinRadius: boolean;
  onRefreshLocation: () => void;
}

export const GeofenceRadar: React.FC<GeofenceRadarProps> = ({
  workMode,
  targetName,
  targetAddress,
  targetLat,
  targetLng,
  radiusMeters,
  isHomeLocked,
  isHomeConfigured = true,
  geoState,
  geoError,
  isLocating,
  distanceMeters,
  isWithinRadius,
  onRefreshLocation,
}) => {
  // Compute SVG relative marker position within radar circle (radius 86px = 200m)
  const radarRadiusPx = 76;
  let markerX = 120;
  let markerY = 120;

  if (geoState && isHomeConfigured) {
    const dLat = (geoState.latitude - targetLat) * 111320;
    const dLng =
      (geoState.longitude - targetLng) *
      111320 *
      Math.cos((targetLat * Math.PI) / 180);
    const dist = Math.hypot(dLat, dLng);
    const ratio = dist > 0 ? Math.min(dist / radiusMeters, 1.32) : 0;
    const angle = Math.atan2(dLat, dLng);
    markerX = 120 + Math.cos(angle) * ratio * radarRadiusPx;
    markerY = 120 - Math.sin(angle) * ratio * radarRadiusPx;
  }

  const mapVerifyUrl = geoState
    ? `https://www.google.com/maps?q=${geoState.latitude},${geoState.longitude}`
    : `https://www.google.com/maps?q=${targetLat},${targetLng}`;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{workMode === 'WFO' ? 'Geofence Sekolah' : 'Geofence Rumah'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Radius {radiusMeters} m</span>
            {workMode === 'WFH' && isHomeLocked && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                  <Lock className="w-3 h-3" />
                  Terkunci
                </span>
              </>
            )}
          </div>
          <h3 className="text-base font-semibold text-slate-900 mt-1">{targetName}</h3>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{targetAddress}</p>
          {(targetLat !== 0 || targetLng !== 0) && (
            <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
              Titik Acuan: {targetLat.toFixed(6)}, {targetLng.toFixed(6)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onRefreshLocation}
          disabled={isLocating}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLocating ? 'animate-spin' : ''}`} />
          <span>{isLocating ? 'Melacak...' : 'Perbarui GPS'}</span>
        </button>
      </div>

      {/* Radar & Metrics Split */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center pt-4 border-t border-slate-100">
        <div className="sm:col-span-5 flex justify-center">
          <svg
            viewBox="0 0 240 240"
            className="w-48 h-48 select-none"
            role="img"
            aria-label="Visualisasi radius geotag 200 meter"
          >
            {/* Outer Reference Zone */}
            <circle cx="120" cy="120" r="110" fill="#F8FAFC" stroke="#E2E8F0" strokeWidth="1" />
            {/* 200m Geofence Boundary */}
            <circle
              cx="120"
              cy="120"
              r={radarRadiusPx}
              fill={
                !geoState || !isHomeConfigured
                  ? 'rgba(148, 163, 184, 0.08)'
                  : isWithinRadius
                  ? 'rgba(22, 163, 74, 0.08)'
                  : 'rgba(220, 38, 38, 0.08)'
              }
              stroke={
                !geoState || !isHomeConfigured
                  ? '#94A3B8'
                  : isWithinRadius
                  ? '#16A34A'
                  : '#DC2626'
              }
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
            {/* 100m Inner Ring */}
            <circle
              cx="120"
              cy="120"
              r={radarRadiusPx / 2}
              fill="none"
              stroke="#CBD5E1"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            {/* Axis lines */}
            <line x1="120" y1="16" x2="120" y2="224" stroke="#E2E8F0" strokeWidth="1" />
            <line x1="16" y1="120" x2="224" y2="120" stroke="#E2E8F0" strokeWidth="1" />

            {/* Vector from target to user */}
            {geoState && isHomeConfigured && (
              <line
                x1="120"
                y1="120"
                x2={markerX}
                y2={markerY}
                stroke={isWithinRadius ? '#16A34A' : '#DC2626'}
                strokeWidth="1.5"
              />
            )}

            {/* Center Point (SMAN 9 or Locked Home) */}
            <circle cx="120" cy="120" r="5" fill="#0F172A" />
            <text
              x="120"
              y="108"
              textAnchor="middle"
              className="fill-slate-700 text-[9px] font-semibold"
            >
              {workMode === 'WFO' ? 'SMAN 9' : 'RUMAH'}
            </text>
            <text
              x="120"
              y={120 + radarRadiusPx + 14}
              textAnchor="middle"
              className="fill-slate-500 text-[9px] font-mono"
            >
              Batas {radiusMeters} m
            </text>

            {/* User Live GPS Marker */}
            {geoState && isHomeConfigured && (
              <g>
                <circle
                  cx={markerX}
                  cy={markerY}
                  r="10"
                  fill={isWithinRadius ? 'rgba(22, 163, 74, 0.22)' : 'rgba(220, 38, 38, 0.22)'}
                />
                <circle
                  cx={markerX}
                  cy={markerY}
                  r="4.5"
                  fill={isWithinRadius ? '#16A34A' : '#DC2626'}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              </g>
            )}
          </svg>
        </div>

        <div className="sm:col-span-7 flex flex-col gap-3">
          {!isHomeConfigured && workMode === 'WFH' ? (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
              <p className="font-semibold mb-1">Titik Rumah WFH Belum Dikonfigurasi</p>
              <p>
                Silakan buka menu <strong>Profil &amp; WFH</strong> untuk mendaftarkan dan mengunci
                koordinat alamat rumah Anda terlebih dahulu.
              </p>
            </div>
          ) : geoError ? (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs leading-relaxed">
              <p className="font-semibold mb-1">Izin Lokasi GPS Diperlukan</p>
              <p>{geoError}</p>
            </div>
          ) : geoState ? (
            <>
              <div
                className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs ${
                  isWithinRadius
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {isWithinRadius ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold">
                    {isWithinRadius
                      ? `Dalam Radius ${radiusMeters} m (Valid)`
                      : `Di Luar Radius ${workMode === 'WFO' ? 'SMA Negeri 9 Surabaya' : 'Alamat Rumah'} (> ${radiusMeters} m)`}
                  </p>
                  <p className="mt-0.5 opacity-90">
                    Jarak aktual:{' '}
                    <strong className="font-mono tabular-nums">
                      {distanceMeters !== null ? formatDistance(distanceMeters) : '-'}
                    </strong>{' '}
                    dari titik acuan.
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-1">
                <div>
                  <dt className="text-slate-500">Koordinat GPS Anda</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {geoState.latitude.toFixed(6)}, {geoState.longitude.toFixed(6)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Akurasi Sinyal</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                    ±{Math.round(geoState.accuracyMeters)} m
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-500">Lokasi Terdeteksi</dt>
                  <dd className="text-slate-800 mt-0.5 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">{geoState.locationLabel}</span>
                  </dd>
                </div>
              </dl>

              <div className="pt-1">
                <a
                  href={mapVerifyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline"
                >
                  <span>Periksa Titik di Peta</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">Mengambil koordinat satelit GPS perangkat...</p>
          )}
        </div>
      </div>
    </div>
  );
};
