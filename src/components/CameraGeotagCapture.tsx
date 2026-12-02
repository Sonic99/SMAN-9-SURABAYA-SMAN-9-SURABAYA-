import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {
  AttendanceType,
  GeoPositionState,
  UserProfile,
  WorkMode,
} from '../types/attendance';
import {
  burnGeotagToPhoto,
  evaluateAttendanceSchedule,
  formatDistance,
  getWibTimeParts,
} from '../lib/geoAndSchedule';

interface CameraGeotagCaptureProps {
  profile: UserProfile;
  workcode: string;
  attendanceType: AttendanceType;
  workMode: WorkMode;
  geoState: GeoPositionState | null;
  distanceMeters: number | null;
  isWithinRadius: boolean;
  isHomeConfigured: boolean;
  notes: string;
  onNotesChange: (val: string) => void;
  isSubmitting: boolean;
  onSubmitAttendance: (photoDataUrl: string) => Promise<void>;
}

export const CameraGeotagCapture: React.FC<CameraGeotagCaptureProps> = ({
  profile,
  workcode,
  attendanceType,
  workMode,
  geoState,
  distanceMeters,
  isWithinRadius,
  isHomeConfigured,
  notes,
  onNotesChange,
  isSubmitting,
  onSubmitAttendance,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Kamera langsung tidak tersedia pada peramban ini. Gunakan tombol Unggah / Kamera Perangkat.'
      );
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError(
        'Akses kamera ditolak atau tidak ditemukan. Izinkan akses kamera atau unggah foto swafoto langsung.'
      );
    }
  };

  useEffect(() => {
    void startCamera();
    return () => {
      stopCamera();
    };
  }, []);

  const canCapture =
    Boolean(geoState) &&
    distanceMeters !== null &&
    isWithinRadius &&
    (workMode === 'WFO' || isHomeConfigured);

  const buildStampMeta = () => {
    const wib = getWibTimeParts(new Date());
    const sched = evaluateAttendanceSchedule(attendanceType, wib);
    return {
      userName: profile.name,
      userNip: profile.nip,
      workcode,
      type: attendanceType,
      workMode,
      status: sched.status,
      formattedDate: wib.formattedDate,
      timeWib: wib.timeWib,
      latitude: geoState?.latitude ?? 0,
      longitude: geoState?.longitude ?? 0,
      accuracyMeters: geoState?.accuracyMeters ?? 0,
      distanceMeters: distanceMeters ?? 0,
      locationLabel:
        workMode === 'WFH' && profile.homeAddress
          ? `Rumah Terkunci · ${profile.homeAddress}`
          : geoState?.locationLabel ?? 'SMA Negeri 9 Surabaya',
    };
  };

  const handleCaptureFromVideo = () => {
    if (!videoRef.current || !canCapture) return;
    if (videoRef.current.readyState < 2) return;
    const stamped = burnGeotagToPhoto(videoRef.current, buildStampMeta());
    if (stamped) {
      setCapturedPhoto(stamped);
    }
  };

  const handleFileFallback = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canCapture) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const stamped = burnGeotagToPhoto(img, buildStampMeta());
        if (stamped) {
          setCapturedPhoto(stamped);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleConfirmSubmit = async () => {
    if (!capturedPhoto || !canCapture || isSubmitting) return;
    await onSubmitAttendance(capturedPhoto);
    setCapturedPhoto(null);
  };

  const handleDownloadPreview = () => {
    if (!capturedPhoto) return;
    const a = document.createElement('a');
    a.href = capturedPhoto;
    a.download = `presensi-sman9-${attendanceType}-${Date.now()}.jpg`;
    a.click();
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Verifikasi Wajah &amp; Stempel Geotag Otomatis
          </p>
          <h3 className="text-base font-semibold text-slate-900 mt-0.5">
            Klik &amp; Foto Yang Bersangkutan
          </h3>
        </div>
        {!capturedPhoto && (
          <button
            type="button"
            onClick={() => void startCamera()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Muat Ulang Kamera</span>
          </button>
        )}
      </div>

      {/* Viewport */}
      <div className="relative aspect-[4/3] w-full bg-slate-950 rounded-lg overflow-hidden border border-slate-200">
        {capturedPhoto ? (
          <img
            src={capturedPhoto}
            alt="Hasil foto presensi dengan tempelan geotag"
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : cameraActive && !cameraError ? (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            {/* Live Geotag HUD Overlay at Bottom */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent p-3.5 text-white">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                <span className="truncate">
                  {geoState
                    ? `${geoState.latitude.toFixed(5)}, ${geoState.longitude.toFixed(5)} · Jarak ${
                        distanceMeters !== null ? formatDistance(distanceMeters) : '-'
                      }`
                    : 'Menunggu koordinat GPS...'}
                </span>
                <span className="shrink-0 text-amber-300 font-semibold">
                  {workMode} · {attendanceType.toUpperCase()}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-300 gap-3">
            <Camera className="w-8 h-8 text-slate-400" />
            <p className="text-xs max-w-xs leading-relaxed">
              {cameraError || 'Kamera belum aktif. Klik Muat Ulang Kamera atau unggah foto langsung.'}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!canCapture}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-900 bg-white rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-40"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Ambil / Unggah Foto Perangkat</span>
            </button>
          </div>
        )}

        {/* Blocked Overlay when outside 200m radius */}
        {!canCapture && (
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center text-white">
            {workMode === 'WFH' && !isHomeConfigured ? (
              <>
                <Lock className="w-7 h-7 text-amber-400 mb-2" />
                <p className="text-sm font-semibold">Titik Alamat Rumah Belum Dikunci</p>
                <p className="text-xs text-slate-300 mt-1 max-w-xs">
                  Atur dan kunci koordinat rumah Anda pada menu Profil &amp; WFH sebelum melakukan presensi WFH.
                </p>
              </>
            ) : (
              <>
                <ShieldAlert className="w-7 h-7 text-red-400 mb-2" />
                <p className="text-sm font-semibold">
                  {geoState
                    ? `Di Luar Radius 200 m (${workMode})`
                    : 'Menunggu Sinyal Lokasi GPS'}
                </p>
                <p className="text-xs text-slate-300 mt-1 max-w-xs leading-relaxed">
                  {geoState
                    ? workMode === 'WFO'
                      ? `Posisi Anda berjarak ${
                          distanceMeters !== null ? formatDistance(distanceMeters) : '-'
                        } dari SMA Negeri 9 Surabaya. Presensi WFO hanya aktif dalam radius 200 m.`
                      : `Posisi Anda berjarak ${
                          distanceMeters !== null ? formatDistance(distanceMeters) : '-'
                        } dari alamat rumah terkunci.`
                    : 'Aktifkan izin lokasi (GPS) pada browser untuk membuka tombol foto presensi.'}
                </p>
              </>
            )}
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="user"
        onChange={handleFileFallback}
        className="hidden"
      />

      {/* Optional notes */}
      <div>
        <label htmlFor="attendance-notes" className="block text-xs font-medium text-slate-700 mb-1">
          Catatan Kehadiran (Opsional)
        </label>
        <input
          id="attendance-notes"
          type="text"
          maxLength={240}
          value={notes}
          onChange={(e) => onNotesChange(e.target.value)}
          placeholder="Contoh: Mengajar kelas XII-A / Piket pagi / WFH penyusunan modul"
          className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
        />
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        {!capturedPhoto ? (
          <>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!canCapture}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>Unggah Foto</span>
            </button>
            <button
              type="button"
              onClick={handleCaptureFromVideo}
              disabled={!canCapture || !cameraActive || Boolean(cameraError)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Camera className="w-4 h-4" />
              <span>Klik &amp; Ambil Foto Geotag</span>
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCapturedPhoto(null)}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Foto Ulang</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPreview}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh JPG</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void handleConfirmSubmit()}
              disabled={isSubmitting || !canCapture}
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isSubmitting ? (
                <span>Menyimpan ke Repositori...</span>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Simpan Presensi {attendanceType === 'datang' ? 'Datang' : 'Pulang'}</span>
                </>
              )}
            </button>
          </>
        )}
      </div>

      {capturedPhoto && (
        <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            Stempel geotag (WIB, koordinat GPS, jarak &amp; status) telah ditempel permanen pada foto.
          </span>
        </div>
      )}
    </div>
  );
};
