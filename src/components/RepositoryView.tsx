import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AttendanceRecord, SchoolConfig, UserProfile } from '../types/attendance';
import { BULAN_INDONESIA, formatDistance, getWibTimeParts } from '../lib/geoAndSchedule';
import { buildKopHtmlReport, recordsToCsv } from '../lib/zipAndFolderExport';
import { SchoolKopHeader } from './SchoolKopHeader';

interface RepositoryViewProps {
  profile: UserProfile;
  schoolConfig: Omit<SchoolConfig, 'updatedAt'>;
  isAdmin: boolean;
  records: AttendanceRecord[];
  allRecords: AttendanceRecord[];
  loading: boolean;
  scope: 'mine' | 'all';
  onScopeChange: (scope: 'mine' | 'all') => void;
  onDeleteRecord?: (recordId: string) => Promise<void>;
}

type RepoTab = 'harian' | 'bulanan' | 'tahunan';

export const RepositoryView: React.FC<RepositoryViewProps> = ({
  schoolConfig,
  isAdmin,
  records,
  allRecords,
  loading,
  scope,
  onScopeChange,
  onDeleteRecord,
}) => {
  const wibNow = useMemo(() => getWibTimeParts(new Date()), []);
  const [activeTab, setActiveTab] = useState<RepoTab>('harian');
  const [selectedDate, setSelectedDate] = useState(wibNow.dateKey);
  const [selectedMonth, setSelectedMonth] = useState(wibNow.monthKey);
  const [selectedYear, setSelectedYear] = useState(wibNow.yearKey);
  const [modeFilter, setModeFilter] = useState<'ALL' | 'WFO' | 'WFH'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewRecord, setPreviewRecord] = useState<AttendanceRecord | null>(null);

  const activeSource = isAdmin && scope === 'all' ? allRecords : records;

  const filteredByModeAndSearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeSource.filter((rec) => {
      if (modeFilter !== 'ALL' && rec.workMode !== modeFilter) return false;
      if (
        q &&
        !rec.userName.toLowerCase().includes(q) &&
        !rec.userNip.toLowerCase().includes(q) &&
        !rec.locationLabel.toLowerCase().includes(q) &&
        !rec.notes.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [activeSource, modeFilter, searchQuery]);

  const dailyRecords = useMemo(
    () => filteredByModeAndSearch.filter((r) => r.dateKey === selectedDate),
    [filteredByModeAndSearch, selectedDate]
  );

  const monthlyRecords = useMemo(
    () => filteredByModeAndSearch.filter((r) => r.monthKey === selectedMonth),
    [filteredByModeAndSearch, selectedMonth]
  );

  const monthlySummary = useMemo(() => {
    const uniqueDays = new Set(monthlyRecords.map((r) => r.dateKey)).size;
    const datangCount = monthlyRecords.filter((r) => r.type === 'datang').length;
    const pulangCount = monthlyRecords.filter((r) => r.type === 'pulang').length;
    const wfoCount = monthlyRecords.filter((r) => r.workMode === 'WFO').length;
    const wfhCount = monthlyRecords.filter((r) => r.workMode === 'WFH').length;
    const onTimeCount = monthlyRecords.filter(
      (r) => r.status === 'Tepat Waktu' || r.status === 'Sesuai Jadwal'
    ).length;
    const lateCount = monthlyRecords.filter((r) => r.status === 'Terlambat').length;
    const totalLateMins = monthlyRecords.reduce((acc, r) => acc + (r.lateMinutes || 0), 0);
    const earlyLeaveCount = monthlyRecords.filter((r) => r.status === 'Pulang Awal').length;
    return {
      uniqueDays,
      datangCount,
      pulangCount,
      wfoCount,
      wfhCount,
      onTimeCount,
      lateCount,
      totalLateMins,
      earlyLeaveCount,
    };
  }, [monthlyRecords]);

  const yearlyRecords = useMemo(
    () => filteredByModeAndSearch.filter((r) => r.yearKey === selectedYear),
    [filteredByModeAndSearch, selectedYear]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>([wibNow.yearKey]);
    activeSource.forEach((r) => {
      if (r.yearKey) years.add(r.yearKey);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [activeSource, wibNow.yearKey]);

  const yearlyMonthlyBreakdown = useMemo(() => {
    return BULAN_INDONESIA.map((monthName, idx) => {
      const mKey = `${selectedYear}-${String(idx + 1).padStart(2, '0')}`;
      const rows = yearlyRecords.filter((r) => r.monthKey === mKey);
      const uniqueDays = new Set(rows.map((r) => r.dateKey)).size;
      const datang = rows.filter((r) => r.type === 'datang').length;
      const pulang = rows.filter((r) => r.type === 'pulang').length;
      const wfo = rows.filter((r) => r.workMode === 'WFO').length;
      const wfh = rows.filter((r) => r.workMode === 'WFH').length;
      const late = rows.filter((r) => r.status === 'Terlambat').length;
      const early = rows.filter((r) => r.status === 'Pulang Awal').length;
      return {
        monthKey: mKey,
        monthName,
        totalEntries: rows.length,
        uniqueDays,
        datang,
        pulang,
        wfo,
        wfh,
        late,
        early,
      };
    });
  }, [yearlyRecords, selectedYear]);

  const exportCsv = (rowsToExport: AttendanceRecord[], filename: string) => {
    const csv = recordsToCsv(rowsToExport);
    const blob = new Blob([csv], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintWithKop = () => {
    const rows =
      activeTab === 'harian'
        ? dailyRecords
        : activeTab === 'bulanan'
        ? monthlyRecords
        : yearlyRecords;
    const title =
      activeTab === 'harian'
        ? `LAPORAN PRESENSI HARIAN (${selectedDate})`
        : activeTab === 'bulanan'
        ? `LAPORAN PRESENSI BULANAN (${selectedMonth})`
        : `LAPORAN PRESENSI TAHUNAN (${selectedYear})`;
    const html = buildKopHtmlReport(
      title,
      `Total Entri: ${rows.length} · Mode Filter: ${modeFilter}`,
      schoolConfig,
      rows
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Laporan_Kop_Resmi_SMAN9_${activeTab}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderStatusText = (status: AttendanceRecord['status']) => {
    const isGood = status === 'Tepat Waktu' || status === 'Sesuai Jadwal';
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
          isGood ? 'text-emerald-700' : 'text-amber-700'
        }`}
      >
        {isGood ? (
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Clock className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{status}</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <SchoolKopHeader config={schoolConfig} compact />

      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Repositori Database Terpusat · {schoolConfig.workcode}
          </p>
          <h2 className="text-xl font-bold text-slate-900 mt-0.5">
            Arsip Presensi Harian, Bulanan &amp; Tahunan
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => onScopeChange('mine')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scope === 'mine'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Data Saya
              </button>
              <button
                type="button"
                onClick={() => onScopeChange('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scope === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Seluruh Pegawai
              </button>
            </div>
          )}

          {/* Repository Level Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['harian', 'bulanan', 'tahunan'] as RepoTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'harian'
                  ? 'Per Hari'
                  : tab === 'bulanan'
                  ? 'Per Bulan'
                  : 'Per Tahun'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {activeTab === 'harian' && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
          {activeTab === 'bulanan' && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
          {activeTab === 'tahunan' && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Tahun {yr}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* WFO / WFH Filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['ALL', 'WFO', 'WFH'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  modeFilter === m
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m === 'ALL' ? 'Semua Mode' : m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-1 sm:flex-initial justify-end">
          <div className="relative min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIP, lokasi..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={handlePrintWithKop}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Cetak Kop</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (activeTab === 'harian') {
                exportCsv(dailyRecords, `presensi-harian-${selectedDate}.csv`);
              } else if (activeTab === 'bulanan') {
                exportCsv(monthlyRecords, `presensi-bulanan-${selectedMonth}.csv`);
              } else {
                exportCsv(yearlyRecords, `presensi-tahunan-${selectedYear}.csv`);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Ekspor CSV</span>
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="h-5 w-48 bg-slate-100 rounded animate-pulse" />
          <div className="h-10 w-full bg-slate-100 rounded animate-pulse" />
          <div className="h-10 w-full bg-slate-100 rounded animate-pulse" />
        </div>
      ) : (
        <>
          {/* TAB 1: HARIAN */}
          {activeTab === 'harian' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Catatan Harian · <span className="font-mono tabular-nums">{selectedDate}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Menampilkan <span className="font-mono tabular-nums">{dailyRecords.length}</span> entri presensi
                  </p>
                </div>
              </div>

              {dailyRecords.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    Belum ada data presensi pada tanggal {selectedDate}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Data presensi datang maupun pulang lengkap dengan foto geotag akan muncul di sini.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Waktu WIB</th>
                        <th className="py-2.5 px-4">Pegawai</th>
                        <th className="py-2.5 px-4">Jenis &amp; Mode</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Geotag &amp; Jarak</th>
                        <th className="py-2.5 px-4 text-right">Foto &amp; Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {dailyRecords.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                            {rec.timeWib} WIB
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-slate-900">{rec.userName}</p>
                            <p className="text-slate-500 font-mono tabular-nums">
                              {rec.userNip || '-'} · {rec.userUnit || 'Pegawai'}
                            </p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-medium text-slate-900">
                              {rec.type === 'datang' ? 'Datang' : 'Pulang'}
                            </span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="font-mono text-slate-700">{rec.workMode}</span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {renderStatusText(rec.status)}
                            {rec.lateMinutes > 0 && (
                              <p className="text-[11px] text-amber-700 font-mono tabular-nums mt-0.5">
                                +{rec.lateMinutes} mnt terlambat
                              </p>
                            )}
                            {rec.earlyLeaveMinutes > 0 && (
                              <p className="text-[11px] text-amber-700 font-mono tabular-nums mt-0.5">
                                -{rec.earlyLeaveMinutes} mnt lebih awal
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-mono tabular-nums text-slate-700">
                              {rec.latitude.toFixed(5)}, {rec.longitude.toFixed(5)} ·{' '}
                              {formatDistance(rec.distanceMeters)}
                            </p>
                            <p className="text-slate-500 truncate max-w-[240px]">
                              {rec.locationLabel}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setPreviewRecord(rec)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Lihat Foto</span>
                              </button>
                              {isAdmin && onDeleteRecord && (
                                <button
                                  type="button"
                                  onClick={() => void onDeleteRecord(rec.id)}
                                  title="Hapus catatan"
                                  className="p-1.5 text-slate-400 hover:text-red-700 rounded-md transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: BULANAN */}
          {activeTab === 'bulanan' && (
            <div className="space-y-5">
              {/* Monthly Summary Strip */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Hari Hadir Unik</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {monthlySummary.uniqueDays}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Datang / Pulang</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {monthlySummary.datangCount} / {monthlySummary.pulangCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Mode WFO / WFH</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {monthlySummary.wfoCount} / {monthlySummary.wfhCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Tepat Waktu</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                    {monthlySummary.onTimeCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Terlambat / Awal</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                    {monthlySummary.lateCount} / {monthlySummary.earlyLeaveCount}
                  </p>
                </div>
              </div>

              {/* Monthly Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Rekapitulasi Bulanan · <span className="font-mono tabular-nums">{selectedMonth}</span>
                  </h3>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Total {monthlyRecords.length} log · {monthlySummary.totalLateMins} menit telat
                  </span>
                </div>

                {monthlyRecords.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    Belum ada catatan presensi pada bulan {selectedMonth}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                          <th className="py-2.5 px-4">Tanggal</th>
                          <th className="py-2.5 px-4">Jam WIB</th>
                          <th className="py-2.5 px-4">Pegawai</th>
                          <th className="py-2.5 px-4">Jenis · Mode</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Bukti Foto</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {monthlyRecords.map((rec) => (
                          <tr key={rec.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {rec.dateKey}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                              {rec.timeWib}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900">
                              {rec.userName}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              {rec.type === 'datang' ? 'Datang' : 'Pulang'} ·{' '}
                              <span className="font-mono">{rec.workMode}</span>
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              {renderStatusText(rec.status)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setPreviewRecord(rec)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Foto Geotag</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: TAHUNAN */}
          {activeTab === 'tahunan' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Repositori Tahunan · <span className="font-mono tabular-nums">{selectedYear}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ringkasan akumulasi presensi 12 bulan untuk pelaporan tahunan sekolah
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-700">
                  Total {yearlyRecords.length} entri
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Bulan</th>
                      <th className="py-2.5 px-4 text-right">Hari Hadir</th>
                      <th className="py-2.5 px-4 text-right">Absen Datang</th>
                      <th className="py-2.5 px-4 text-right">Absen Pulang</th>
                      <th className="py-2.5 px-4 text-right">WFO</th>
                      <th className="py-2.5 px-4 text-right">WFH</th>
                      <th className="py-2.5 px-4 text-right">Terlambat</th>
                      <th className="py-2.5 px-4 text-right">Pulang Awal</th>
                      <th className="py-2.5 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {yearlyMonthlyBreakdown.map((row) => (
                      <tr key={row.monthKey} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          {row.monthName} {selectedYear}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          {row.uniqueDays}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          {row.datang}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          {row.pulang}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-700">
                          {row.wfo}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.wfh}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                          {row.late}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                          {row.early}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMonth(row.monthKey);
                              setActiveTab('bulanan');
                            }}
                            className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                          >
                            Buka Bulan
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Photo & Geotag Detail Modal */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewRecord(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Bukti Foto Geotag · {previewRecord.userName}
                </h4>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {previewRecord.dateKey} · {previewRecord.timeWib} WIB · {previewRecord.workMode} (
                  {previewRecord.type.toUpperCase()})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Tutup pratinjau"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 flex justify-center">
              <img
                src={previewRecord.photoDataUrl}
                alt={`Foto presensi ${previewRecord.userName}`}
                className="max-h-[65vh] w-auto object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-slate-600">
                <span>Jarak: </span>
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatDistance(previewRecord.distanceMeters)}
                </strong>
                <span className="mx-2 text-slate-300">·</span>
                <a
                  href={`https://www.google.com/maps?q=${previewRecord.latitude},${previewRecord.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                >
                  <span>Lihat Koordinat di Peta</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <a
                href={previewRecord.photoDataUrl}
                download={`geotag-${previewRecord.dateKey}-${previewRecord.type}.jpg`}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh Foto JPG</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
