import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  FileJson,
  FolderArchive,
  FolderOpen,
  FolderTree,
  Globe,
  ImagePlus,
  MapPin,
  Printer,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import {
  AttendanceRecord,
  BackupSnapshot,
  EmployeeRecord,
  SchoolConfig,
} from '../types/attendance';
import {
  BULAN_INDONESIA,
  DEFAULT_PUBLIC_WEB_URL,
  DEFAULT_SCHOOL_CONFIG,
  DEFAULT_WORKCODE,
  SMAN9_SURABAYA,
  getWibTimeParts,
} from '../lib/geoAndSchedule';
import {
  buildKopHtmlReport,
  buildPeriodArchiveEntries,
  buildZipBlob,
  sanitizeFilename,
  writeEntriesToDirectoryHandle,
} from '../lib/zipAndFolderExport';
import { SchoolKopHeader } from './SchoolKopHeader';

interface KopAndBackupPanelProps {
  schoolConfig: Omit<SchoolConfig, 'updatedAt'>;
  isAdmin: boolean;
  employees: EmployeeRecord[];
  attendanceRecords: AttendanceRecord[];
  onSaveSchoolConfig: (cfg: Omit<SchoolConfig, 'updatedAt'>) => Promise<void>;
  onRestoreBackup: (
    snapshot: BackupSnapshot,
    options: { restoreConfig: boolean; restoreEmployees: boolean; restoreAttendance: boolean }
  ) => Promise<{ employeesRestored: number; attendanceRestored: number }>;
}

export const KopAndBackupPanel: React.FC<KopAndBackupPanelProps> = ({
  schoolConfig,
  isAdmin,
  employees,
  attendanceRecords,
  onSaveSchoolConfig,
  onRestoreBackup,
}) => {
  const wibNow = useMemo(() => getWibTimeParts(new Date()), []);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const importKopRef = useRef<HTMLInputElement | null>(null);
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  // Kop form state
  const [draftKop, setDraftKop] = useState<Omit<SchoolConfig, 'updatedAt'>>(schoolConfig);
  const [savingKop, setSavingKop] = useState(false);

  useEffect(() => {
    setDraftKop(schoolConfig);
  }, [schoolConfig]);

  // Backup state
  const [includePhotosInBackup, setIncludePhotosInBackup] = useState(true);
  const [pendingRestore, setPendingRestore] = useState<BackupSnapshot | null>(null);
  const [restoreOpts, setRestoreOpts] = useState({
    restoreConfig: true,
    restoreEmployees: true,
    restoreAttendance: true,
  });
  const [restoring, setRestoring] = useState(false);

  // Period Folder Archive state
  const availableYears = useMemo(() => {
    const yrs = new Set<string>([wibNow.yearKey]);
    attendanceRecords.forEach((r) => {
      if (r.yearKey) yrs.add(r.yearKey);
    });
    return Array.from(yrs).sort((a, b) => b.localeCompare(a));
  }, [attendanceRecords, wibNow.yearKey]);

  const [archiveYear, setArchiveYear] = useState(wibNow.yearKey);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedWebUrl, setCopiedWebUrl] = useState(false);

  const activeWebUrl = (draftKop.webUrl || DEFAULT_PUBLIC_WEB_URL).trim();

  const handleCopyWebUrl = async () => {
    try {
      await navigator.clipboard.writeText(activeWebUrl);
      setCopiedWebUrl(true);
      setStatusMsg(`Alamat web global berhasil disalin: ${activeWebUrl}`);
      setTimeout(() => setCopiedWebUrl(false), 2500);
    } catch {
      setStatusMsg(`Alamat web global: ${activeWebUrl}`);
    }
  };

  const [capturingSchoolGps, setCapturingSchoolGps] = useState(false);

  const activeSchoolLat =
    typeof draftKop.schoolLat === 'number' && Number.isFinite(draftKop.schoolLat)
      ? draftKop.schoolLat
      : SMAN9_SURABAYA.latitude;
  const activeSchoolLng =
    typeof draftKop.schoolLng === 'number' && Number.isFinite(draftKop.schoolLng)
      ? draftKop.schoolLng
      : SMAN9_SURABAYA.longitude;
  const activeSchoolRadius =
    typeof draftKop.schoolRadiusMeters === 'number' && Number.isFinite(draftKop.schoolRadiusMeters)
      ? draftKop.schoolRadiusMeters
      : SMAN9_SURABAYA.radiusMeters;

  const handleCaptureSchoolGps = () => {
    if (!navigator.geolocation) {
      setStatusMsg('Perangkat tidak mendukung GPS geolocation.');
      return;
    }
    setCapturingSchoolGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setDraftKop((prev) => ({
          ...prev,
          schoolLat: Number(pos.coords.latitude.toFixed(6)),
          schoolLng: Number(pos.coords.longitude.toFixed(6)),
        }));
        setStatusMsg(
          `Titik GPS perangkat terambil (${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}). Klik Simpan Konfigurasi untuk menerapkan.`
        );
        setCapturingSchoolGps(false);
      },
      (err) => {
        setStatusMsg(`Gagal mengambil GPS perangkat: ${err.message}`);
        setCapturingSchoolGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  // Sync draftKop when user imports or resets
  const applyConfigToForm = (cfg: Partial<Omit<SchoolConfig, 'updatedAt'>>) => {
    setDraftKop((prev) => ({
      ...prev,
      headerLine1: cfg.headerLine1 ?? prev.headerLine1,
      headerLine2: cfg.headerLine2 ?? prev.headerLine2,
      schoolName: cfg.schoolName ?? prev.schoolName,
      schoolAddress: cfg.schoolAddress ?? prev.schoolAddress,
      schoolContact: cfg.schoolContact ?? prev.schoolContact,
      npsn: cfg.npsn ?? prev.npsn,
      webUrl: cfg.webUrl ?? prev.webUrl,
      schoolLat: cfg.schoolLat ?? prev.schoolLat ?? SMAN9_SURABAYA.latitude,
      schoolLng: cfg.schoolLng ?? prev.schoolLng ?? SMAN9_SURABAYA.longitude,
      schoolRadiusMeters:
        cfg.schoolRadiusMeters ?? prev.schoolRadiusMeters ?? SMAN9_SURABAYA.radiusMeters,
      workcode: cfg.workcode ?? prev.workcode,
      kepalaSekolah: cfg.kepalaSekolah ?? prev.kepalaSekolah,
      kepalaSekolahNip: cfg.kepalaSekolahNip ?? prev.kepalaSekolahNip,
      logoDataUrl: cfg.logoDataUrl ?? prev.logoDataUrl,
    }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 220;
        const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png');
        setDraftKop((p) => ({ ...p, logoDataUrl: dataUrl }));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleImportKopFromDownload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as
          | Partial<SchoolConfig>
          | { schoolConfig?: Partial<SchoolConfig>; workcode?: string };

        if ('schoolConfig' in parsed && parsed.schoolConfig) {
          applyConfigToForm(parsed.schoolConfig);
          setStatusMsg(
            'Konfigurasi Kop SMA Negeri 9 Surabaya & Workcode berhasil diterapkan dari file unduhan data.'
          );
        } else {
          applyConfigToForm(parsed as Partial<SchoolConfig>);
          setStatusMsg('Konfigurasi Kop berhasil dimuat dari file JSON. Klik Simpan Konfigurasi Kop.');
        }
      } catch {
        setStatusMsg('Gagal membaca file konfigurasi Kop. Pastikan file berformat JSON hasil unduhan.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportKopJson = () => {
    const blob = new Blob([JSON.stringify(draftKop, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kop-konfigurasi-${sanitizeFilename(draftKop.schoolName)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveKop = async () => {
    if (!isAdmin) return;
    setSavingKop(true);
    setStatusMsg(null);
    try {
      await onSaveSchoolConfig(draftKop);
      setStatusMsg('Kop SMA Negeri 9 Surabaya dan Workcode resmi berhasil disimpan.');
    } finally {
      setSavingKop(false);
    }
  };

  const handleDownloadBackup = () => {
    const snapshot: BackupSnapshot = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      schoolName: schoolConfig.schoolName,
      workcode: schoolConfig.workcode || DEFAULT_WORKCODE,
      schoolConfig,
      employees: employees.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
      attendance: attendanceRecords.map(({ createdAt: _c, ...rest }) => ({
        ...rest,
        photoDataUrl: includePhotosInBackup ? rest.photoDataUrl : 'data:image/jpeg;base64,OMITTED',
      })),
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-epresensi-sman9-${wibNow.dateKey}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(
      `File backup berhasil diunduh (${snapshot.employees.length} pegawai, ${snapshot.attendance.length} catatan presensi).`
    );
  };

  const handleSelectRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as BackupSnapshot;
        if (!parsed.version && !parsed.employees && !parsed.attendance && !parsed.schoolConfig) {
          setStatusMsg('File bukan format backup e-Presensi SMAN 9 Surabaya yang valid.');
          return;
        }
        setPendingRestore(parsed);
        setStatusMsg(
          `File backup terbaca: ${parsed.employees?.length ?? 0} pegawai, ${
            parsed.attendance?.length ?? 0
          } catatan presensi.`
        );
      } catch {
        setStatusMsg('Gagal membaca file backup JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExecuteRestore = async () => {
    if (!pendingRestore || !isAdmin) return;
    setRestoring(true);
    try {
      const res = await onRestoreBackup(pendingRestore, restoreOpts);
      if (restoreOpts.restoreConfig && pendingRestore.schoolConfig) {
        applyConfigToForm(pendingRestore.schoolConfig);
      }
      setPendingRestore(null);
      setStatusMsg(
        `Restore selesai: ${res.employeesRestored} data pegawai dan ${res.attendanceRestored} catatan presensi dipulihkan.`
      );
    } finally {
      setRestoring(false);
    }
  };

  // Folder Structure Preview per Year
  const yearTree = useMemo(() => {
    const yearRows = attendanceRecords.filter((r) => r.yearKey === archiveYear);
    const monthsMap = new Map<string, Map<string, number>>();
    for (const r of yearRows) {
      const days = monthsMap.get(r.monthKey) || new Map<string, number>();
      days.set(r.dateKey, (days.get(r.dateKey) || 0) + 1);
      monthsMap.set(r.monthKey, days);
    }
    return Array.from(monthsMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([monthKey, daysMap]) => {
        const mNum = parseInt(monthKey.split('-')[1] || '1', 10);
        const mName = BULAN_INDONESIA[Math.max(0, Math.min(11, mNum - 1))];
        const days = Array.from(daysMap.entries()).sort(([a], [b]) => a.localeCompare(b));
        const total = days.reduce((s, [, c]) => s + c, 0);
        return { monthKey, mName, days, total };
      });
  }, [attendanceRecords, archiveYear]);

  const handleDownloadPeriodZip = () => {
    const entries = buildPeriodArchiveEntries(
      archiveYear,
      attendanceRecords,
      employees,
      schoolConfig
    );
    const zipBlob = buildZipBlob(entries);
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Arsip_Folder_Presensi_SMAN9_${archiveYear}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(
      `Arsip folder periode tahun ${archiveYear} (${entries.length} berkas di folder Tahun/Bulan/Hari) berhasil diunduh.`
    );
  };

  const handleSaveToLocalDirectory = async () => {
    const entries = buildPeriodArchiveEntries(
      archiveYear,
      attendanceRecords,
      employees,
      schoolConfig
    );
    const result = await writeEntriesToDirectoryHandle(entries);
    if (result.ok) {
      setStatusMsg(
        `${result.count} berkas harian & bulanan periode ${archiveYear} berhasil disimpan langsung ke folder lokal Anda.`
      );
    } else {
      setStatusMsg(result.reason || 'Gagal menyimpan ke folder lokal.');
    }
  };

  const handlePrintKopReport = () => {
    const yearRows = attendanceRecords.filter((r) => r.yearKey === archiveYear);
    const html = buildKopHtmlReport(
      `LAPORAN PRESENSI PERIODE TAHUN ${archiveYear}`,
      `Total Catatan: ${yearRows.length} · Dicetak melalui e-Presensi ${schoolConfig.schoolName}`,
      schoolConfig,
      yearRows
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Laporan_Kop_Resmi_SMAN9_${archiveYear}.html`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(
      `Laporan Kop Resmi periode ${archiveYear} berhasil diunduh (siap dibuka & dicetak ke PDF).`
    );
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="px-4 py-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between gap-4">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="font-semibold hover:underline shrink-0"
          >
            Tutup
          </button>
        </div>
      )}

      {/* SECTION 1: KOP SMA NEGERI 9 SURABAYA & WORKCODE */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">
              Identitas Lembaga &amp; Workcode Dinas Pendidikan Provinsi Jawa Timur
            </p>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5">
              Konfigurasi Kop SMA Negeri 9 Surabaya
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => importKopRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Terapkan dari Unduhan Data</span>
            </button>
            <button
              type="button"
              onClick={handleExportKopJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Kop (.json)</span>
            </button>
          </div>
        </div>

        <input
          ref={importKopRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportKopFromDownload}
          className="hidden"
        />

        {/* Live Preview of Kop */}
        <SchoolKopHeader config={draftKop} />

        {isAdmin && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Baris Instansi 1</label>
              <input
                type="text"
                value={draftKop.headerLine1}
                onChange={(e) => setDraftKop({ ...draftKop, headerLine1: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Baris Instansi 2</label>
              <input
                type="text"
                value={draftKop.headerLine2}
                onChange={(e) => setDraftKop({ ...draftKop, headerLine2: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Sekolah</label>
              <input
                type="text"
                value={draftKop.schoolName}
                onChange={(e) => setDraftKop({ ...draftKop, schoolName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-semibold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Alamat Sekolah</label>
              <input
                type="text"
                value={draftKop.schoolAddress}
                onChange={(e) => setDraftKop({ ...draftKop, schoolAddress: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">NPSN</label>
              <input
                type="text"
                value={draftKop.npsn}
                onChange={(e) => setDraftKop({ ...draftKop, npsn: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Kontak &amp; Laman</label>
              <input
                type="text"
                value={draftKop.schoolContact}
                onChange={(e) => setDraftKop({ ...draftKop, schoolContact: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Workcode Resmi</label>
              <input
                type="text"
                value={draftKop.workcode}
                onChange={(e) => setDraftKop({ ...draftKop, workcode: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-semibold"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                value={draftKop.kepalaSekolah}
                onChange={(e) => setDraftKop({ ...draftKop, kepalaSekolah: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={draftKop.kepalaSekolahNip}
                onChange={(e) => setDraftKop({ ...draftKop, kepalaSekolahNip: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">
                Alamat Web Publik (Telusur Global &amp; Canonical URL)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={draftKop.webUrl ?? DEFAULT_PUBLIC_WEB_URL}
                    onChange={(e) => setDraftKop({ ...draftKop, webUrl: e.target.value })}
                    placeholder={DEFAULT_PUBLIC_WEB_URL}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyWebUrl()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                >
                  {copiedWebUrl ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedWebUrl ? 'Tersalin' : 'Salin Alamat Web'}</span>
                </button>
                <a
                  href={activeWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Web</span>
                </a>
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-blue-700" />
                    <span>Titik Koordinat GPS Sekolah (WFO · Jl. Wijaya Kusuma No. 48 Surabaya)</span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Titik presisi geografis SMA Negeri 9 Surabaya: <span className="font-mono font-medium text-slate-700">-7.257475, 112.750175</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftKop((prev) => ({
                        ...prev,
                        schoolLat: SMAN9_SURABAYA.latitude,
                        schoolLng: SMAN9_SURABAYA.longitude,
                        schoolRadiusMeters: SMAN9_SURABAYA.radiusMeters,
                      }));
                      setStatusMsg(
                        `Koordinat disetel ke titik presisi Jl. Wijaya Kusuma No. 48 (${SMAN9_SURABAYA.latitude}, ${SMAN9_SURABAYA.longitude}). Klik Simpan Konfigurasi.`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Presisi Jl. Wijaya Kusuma No. 48</span>
                  </button>
                  <button
                    type="button"
                    disabled={capturingSchoolGps}
                    onClick={handleCaptureSchoolGps}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{capturingSchoolGps ? 'Melacak...' : 'Ambil GPS Saat Ini'}</span>
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${activeSchoolLat},${activeSchoolLng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Cek di Maps</span>
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Latitude Sekolah</label>
                  <input
                    type="number"
                    step="any"
                    value={activeSchoolLat}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val)) {
                        setDraftKop({ ...draftKop, schoolLat: val });
                      }
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Longitude Sekolah</label>
                  <input
                    type="number"
                    step="any"
                    value={activeSchoolLng}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val)) {
                        setDraftKop({ ...draftKop, schoolLng: val });
                      }
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Radius Geofence WFO (meter)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    step={10}
                    value={activeSchoolRadius}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (Number.isFinite(val)) {
                        setDraftKop({ ...draftKop, schoolRadiusMeters: val });
                      }
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
            <div className="flex items-end gap-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Ganti Logo Kop</span>
              </button>
              <button
                type="button"
                onClick={() => applyConfigToForm(DEFAULT_SCHOOL_CONFIG)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default</span>
              </button>
            </div>

            <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
              <button
                type="button"
                disabled={savingKop}
                onClick={() => void handleSaveKop()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingKop ? 'Menyimpan...' : 'Simpan Konfigurasi Kop & Workcode'}</span>
              </button>
            </div>
          </div>
        )}

        {!isAdmin && (
          <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-600 min-w-0">
              <Globe className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="font-medium text-slate-700 shrink-0">Alamat Web Global:</span>
              <span className="font-mono text-slate-900 truncate">{activeWebUrl}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyWebUrl()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedWebUrl ? 'Tersalin' : 'Salin Alamat'}</span>
              </button>
              <a
                href={activeWebUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Web</span>
              </a>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: BACKUP & RESTORE + FOLDER ARCHIVE PER YEAR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Backup & Restore */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <p className="text-xs text-slate-500">Pemulihan &amp; Cadangan Data Terenkapsulasi</p>
            <h3 className="text-base font-bold text-slate-900 mt-0.5">
              Menu Backup &amp; Restore Database
            </h3>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">1. Backup Database Lengkap (JSON)</span>
              <span className="font-mono tabular-nums text-slate-600">
                {employees.length} Pegawai · {attendanceRecords.length} Presensi
              </span>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={includePhotosInBackup}
                onChange={(e) => setIncludePhotosInBackup(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Sertakan foto geotag JPEG di dalam berkas backup</span>
            </label>
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              <FileJson className="w-4 h-4" />
              <span>Unduh File Backup (.json)</span>
            </button>
          </div>

          {isAdmin && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-xs font-semibold text-slate-900">
                2. Restore Data dari File Backup (.json)
              </p>
              <input
                ref={restoreFileRef}
                type="file"
                accept=".json,application/json"
                onChange={handleSelectRestoreFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => restoreFileRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Pilih File Backup untuk Restore</span>
              </button>

              {pendingRestore && (
                <div className="pt-2 border-t border-slate-200 space-y-2.5 text-xs">
                  <p className="text-slate-700">
                    Siap dipulihkan: <strong>{pendingRestore.employees?.length ?? 0}</strong> pegawai,{' '}
                    <strong>{pendingRestore.attendance?.length ?? 0}</strong> presensi.
                  </p>
                  <div className="flex flex-wrap gap-4 text-slate-600">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={restoreOpts.restoreConfig}
                        onChange={(e) =>
                          setRestoreOpts({ ...restoreOpts, restoreConfig: e.target.checked })
                        }
                      />
                      <span>Kop &amp; Workcode</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={restoreOpts.restoreEmployees}
                        onChange={(e) =>
                          setRestoreOpts({ ...restoreOpts, restoreEmployees: e.target.checked })
                        }
                      />
                      <span>Database Pegawai</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={restoreOpts.restoreAttendance}
                        onChange={(e) =>
                          setRestoreOpts({ ...restoreOpts, restoreAttendance: e.target.checked })
                        }
                      />
                      <span>Catatan Presensi</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => void handleExecuteRestore()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{restoring ? 'Memulihkan ke Firestore...' : 'Jalankan Restore Sekarang'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Structured Folder Archive per Year -> Month -> Day */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">
                Struktur Otomatis: Tahun / Bulan / Tanggal / CSV &amp; Foto Geotag
              </p>
              <h3 className="text-base font-bold text-slate-900 mt-0.5">
                Simpan Folder Absensi Per Periode Tahun
              </h3>
            </div>
            <select
              value={archiveYear}
              onChange={(e) => setArchiveYear(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Periode {yr}
                </option>
              ))}
            </select>
          </div>

          {/* Visual Folder Tree Preview */}
          <div className="border border-slate-200 rounded-lg bg-slate-50 p-4 max-h-60 overflow-auto text-xs font-mono space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <FolderTree className="w-4 h-4 text-blue-700 shrink-0" />
              <span>e-Presensi_{sanitizeFilename(schoolConfig.schoolName)}_{archiveYear}/</span>
            </div>
            <div className="pl-5 space-y-1 text-slate-600">
              <div>├── 00_Kop_dan_Konfigurasi_Workcode.json</div>
              <div>├── 00_Database_Pegawai.csv</div>
              <div>├── Rekap_Tahunan_{archiveYear}.csv</div>
              {yearTree.length === 0 ? (
                <div className="text-slate-400">└── (Belum ada catatan absensi di tahun {archiveYear})</div>
              ) : (
                yearTree.map((m) => (
                  <div key={m.monthKey} className="space-y-1 pt-1">
                    <div className="font-semibold text-slate-800">
                      └── {m.monthKey}_{m.mName}/ ({m.total} entri)
                    </div>
                    <div className="pl-5 space-y-0.5 text-slate-600">
                      <div>├── Rekap_Bulanan_{m.monthKey}.csv</div>
                      <div>├── Laporan_Kop_Resmi_{m.monthKey}.html</div>
                      {m.days.map(([dayKey, count]) => (
                        <div key={dayKey}>
                          └── {dayKey}/ (Presensi_Harian_{dayKey}.csv + {count} Foto_Geotag/*.jpg)
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPeriodZip}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              <FolderArchive className="w-4 h-4" />
              <span>Unduh Paket Folder (.zip) {archiveYear}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveToLocalDirectory()}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Simpan ke Folder Disk</span>
            </button>
            <button
              type="button"
              onClick={handlePrintKopReport}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Laporan Kop</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Archive className="w-3.5 h-3.5 shrink-0" />
            <span>
              Paket ZIP berisi folder terstruktur lengkap per tahun, per bulan, dan per hari beserta
              berkas CSV, HTML Kop Resmi, dan foto bukti geotag.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};
