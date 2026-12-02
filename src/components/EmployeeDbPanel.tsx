import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { EmployeeRecord } from '../types/attendance';
import { DEFAULT_WORKCODE } from '../lib/geoAndSchedule';
import { employeesToCsv } from '../lib/zipAndFolderExport';

interface EmployeeDbPanelProps {
  employees: EmployeeRecord[];
  isAdmin: boolean;
  defaultWorkcode: string;
  onAddOrUpdateEmployee: (emp: Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>) => Promise<void>;
  onBatchUploadEmployees: (
    rows: Array<Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>>,
    lockSecured: boolean
  ) => Promise<void>;
  onToggleSecureEmployee: (emp: EmployeeRecord) => Promise<void>;
  onSecureAllEmployees: () => Promise<void>;
  onDeleteEmployee: (emp: EmployeeRecord) => Promise<void>;
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return rows;

  const first = lines[0];
  const delimiter = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';

  for (const line of lines) {
    const cols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cols.push(current.trim());
    rows.push(cols);
  }
  return rows;
}

export const EmployeeDbPanel: React.FC<EmployeeDbPanelProps> = ({
  employees,
  isAdmin,
  defaultWorkcode,
  onAddOrUpdateEmployee,
  onBatchUploadEmployees,
  onToggleSecureEmployee,
  onSecureAllEmployees,
  onDeleteEmployee,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [pendingUpload, setPendingUpload] = useState<
    Array<Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>>
  >([]);
  const [lockOnUpload, setLockOnUpload] = useState(true);
  const [savingBatch, setSavingBatch] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Manual add form
  const [showAddForm, setShowAddForm] = useState(false);
  const [nip, setNip] = useState('');
  const [name, setName] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [golongan, setGolongan] = useState('');
  const [email, setEmail] = useState('');
  const [workcode, setWorkcode] = useState(defaultWorkcode || DEFAULT_WORKCODE);
  const [homeAddress, setHomeAddress] = useState('');

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.nip.toLowerCase().includes(q) ||
        e.jabatan.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q)
    );
  }, [employees, search]);

  const securedCount = useMemo(
    () => employees.filter((e) => e.isSecured).length,
    [employees]
  );

  const handleDownloadTemplate = () => {
    const sample: EmployeeRecord[] = [
      {
        id: 'emp_sample_1',
        nip: '197805122005011008',
        name: 'Drs. Budi Santoso, M.Pd.',
        jabatan: 'Guru Matematika',
        golongan: 'IV/a',
        email: 'budi.santoso@sman9sby.sch.id',
        workcode: DEFAULT_WORKCODE,
        homeAddress: 'Jl. Dharmawangsa No. 12, Gubeng, Surabaya',
        homeLat: -7.2745,
        homeLng: 112.7582,
        homeLocked: true,
        isSecured: true,
      },
      {
        id: 'emp_sample_2',
        nip: '198903212019032011',
        name: 'Siti Rahmawati, S.Pd.',
        jabatan: 'Guru Bahasa Indonesia',
        golongan: 'III/b',
        email: 'siti.rahmawati@sman9sby.sch.id',
        workcode: DEFAULT_WORKCODE,
        homeAddress: 'Jl. Ketintang Baru No. 8, Gayungan, Surabaya',
        homeLat: -7.3141,
        homeLng: 112.7294,
        homeLocked: true,
        isSecured: true,
      },
    ];
    const csv = employeesToCsv(sample);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template-database-pegawai-sman9.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCurrentEmployees = () => {
    const csv = employeesToCsv(employees);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `database-pegawai-sman9-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      try {
        if (file.name.toLowerCase().endsWith('.json')) {
          const parsed = JSON.parse(content) as
            | Array<Partial<EmployeeRecord>>
            | { employees?: Array<Partial<EmployeeRecord>> };
          const list = Array.isArray(parsed) ? parsed : parsed.employees || [];
          const normalized = list
            .filter((item) => item.name && item.nip)
            .map((item, idx) => {
              const cleanNip = String(item.nip).trim().slice(0, 40);
              const safeId = `emp_${cleanNip.replace(/[^a-zA-Z0-9_-]/g, '') || idx}`;
              const lat = Number(item.homeLat) || 0;
              const lng = Number(item.homeLng) || 0;
              return {
                id: safeId.slice(0, 128),
                nip: cleanNip,
                name: String(item.name).trim().slice(0, 100),
                jabatan: String(item.jabatan || 'Guru / Staf').trim().slice(0, 80),
                golongan: String(item.golongan || '-').trim().slice(0, 40),
                email: String(item.email || '').trim().slice(0, 160),
                workcode: String(item.workcode || DEFAULT_WORKCODE).trim().slice(0, 80),
                homeAddress: String(item.homeAddress || '').trim().slice(0, 260),
                homeLat: lat,
                homeLng: lng,
                homeLocked: Boolean(item.homeLocked ?? (lat !== 0 && lng !== 0)),
                isSecured: true,
              };
            });
          setPendingUpload(normalized);
          setFeedback(
            `Berhasil membaca ${normalized.length} data pegawai dari JSON. Klik "Simpan & Amankan" untuk menyimpan ke Firestore.`
          );
        } else {
          const table = parseCsvLines(content);
          if (table.length < 2) {
            setFeedback('File CSV kosong atau hanya berisi header.');
            return;
          }
          const headers = table[0].map((h) => h.toLowerCase());
          const colIdx = (keywords: string[]) =>
            headers.findIndex((h) => keywords.some((k) => h.includes(k)));

          const iNip = colIdx(['nip', 'nuptk', 'id']);
          const iName = colIdx(['nama', 'name']);
          const iJab = colIdx(['jabatan', 'mapel', 'unit']);
          const iGol = colIdx(['golongan', 'pangkat', 'status']);
          const iEmail = colIdx(['email', 'surel']);
          const iWc = colIdx(['workcode', 'kode']);
          const iAddr = colIdx(['alamat', 'address']);
          const iLat = colIdx(['lat']);
          const iLng = colIdx(['lng', 'lon']);

          const parsedRows: Array<Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>> = [];
          for (let r = 1; r < table.length; r++) {
            const row = table[r];
            const rowName = (iName >= 0 ? row[iName] : row[1] || '').trim();
            const rowNip = (iNip >= 0 ? row[iNip] : row[0] || '').trim();
            if (!rowName || !rowNip) continue;

            const latVal = parseFloat(iLat >= 0 ? row[iLat] || '0' : '0') || 0;
            const lngVal = parseFloat(iLng >= 0 ? row[iLng] || '0' : '0') || 0;
            const safeId = `emp_${rowNip.replace(/[^a-zA-Z0-9_-]/g, '') || r}`;

            parsedRows.push({
              id: safeId.slice(0, 128),
              nip: rowNip.slice(0, 40),
              name: rowName.slice(0, 100),
              jabatan: (iJab >= 0 ? row[iJab] : 'Guru / Pegawai').trim().slice(0, 80) || 'Guru / Pegawai',
              golongan: (iGol >= 0 ? row[iGol] : '-').trim().slice(0, 40) || '-',
              email: (iEmail >= 0 ? row[iEmail] : '').trim().slice(0, 160),
              workcode:
                (iWc >= 0 ? row[iWc] : DEFAULT_WORKCODE).trim().slice(0, 80) || DEFAULT_WORKCODE,
              homeAddress: (iAddr >= 0 ? row[iAddr] : '').trim().slice(0, 260),
              homeLat: latVal,
              homeLng: lngVal,
              homeLocked: latVal !== 0 && lngVal !== 0,
              isSecured: true,
            });
          }

          setPendingUpload(parsedRows);
          setFeedback(
            `Berhasil mengurai ${parsedRows.length} data pegawai dari CSV. Periksa pratinjau lalu klik "Simpan & Amankan ke Database".`
          );
        }
      } catch {
        setFeedback('Format file tidak valid. Gunakan CSV (pemisah koma/titik koma) atau JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmBatchUpload = async () => {
    if (pendingUpload.length === 0 || !isAdmin) return;
    setSavingBatch(true);
    try {
      await onBatchUploadEmployees(pendingUpload, lockOnUpload);
      setPendingUpload([]);
      setFeedback('Database pegawai berhasil diunggah, disimpan, dan diamankan ke Firestore.');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nip.trim() || !name.trim() || !isAdmin) return;
    const cleanNip = nip.trim().slice(0, 40);
    const id = `emp_${cleanNip.replace(/[^a-zA-Z0-9_-]/g, '') || Date.now()}`;
    await onAddOrUpdateEmployee({
      id,
      nip: cleanNip,
      name: name.trim().slice(0, 100),
      jabatan: jabatan.trim().slice(0, 80) || 'Guru / Staf',
      golongan: golongan.trim().slice(0, 40) || '-',
      email: email.trim().slice(0, 160),
      workcode: workcode.trim().slice(0, 80) || DEFAULT_WORKCODE,
      homeAddress: homeAddress.trim().slice(0, 260),
      homeLat: 0,
      homeLng: 0,
      homeLocked: false,
      isSecured: true,
    });
    setNip('');
    setName('');
    setJabatan('');
    setGolongan('');
    setEmail('');
    setHomeAddress('');
    setShowAddForm(false);
    setFeedback(`Pegawai ${name.trim()} berhasil disimpan dan diamankan.`);
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
        <ShieldCheck className="w-7 h-7 text-slate-400 mx-auto" />
        <h3 className="text-base font-semibold text-slate-900">
          Akses Pengelolaan Database Pegawai Terbatas untuk Admin
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Data master pegawai telah diamankan oleh Admin Kepegawaian SMA Negeri 9 Surabaya dengan
          workcode <strong className="font-mono">{defaultWorkcode}</strong>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Upload Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Master Kepegawaian</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{defaultWorkcode}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {securedCount}/{employees.length} Diamankan
              </span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-0.5">
              Database Pegawai · Upload, Simpan &amp; Amankan
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Template CSV</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload CSV / JSON Pegawai</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Pegawai</span>
            </button>
            {employees.length > 0 && securedCount < employees.length && (
              <button
                type="button"
                onClick={() => void onSecureAllEmployees()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Amankan Semua</span>
              </button>
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.json,text/csv,application/json"
          onChange={handleFileImport}
          className="hidden"
        />

        {feedback && (
          <div className="px-3.5 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
            {feedback}
          </div>
        )}

        {/* Pending Upload Preview */}
        {pendingUpload.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Pratinjau Upload ({pendingUpload.length} pegawai siap disimpan)
                </p>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 mt-1">
                  <input
                    type="checkbox"
                    checked={lockOnUpload}
                    onChange={(e) => setLockOnUpload(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Langsung kunci &amp; amankan data (`isSecured = true`)</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingUpload([])}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={savingBatch}
                  onClick={() => void handleConfirmBatchUpload()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{savingBatch ? 'Menyimpan...' : 'Simpan & Amankan ke Database'}</span>
                </button>
              </div>
            </div>
            <div className="max-h-56 overflow-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3">NIP</th>
                    <th className="py-2 px-3">Nama</th>
                    <th className="py-2 px-3">Jabatan</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">Workcode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingUpload.slice(0, 50).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-3 font-mono tabular-nums">{row.nip}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{row.name}</td>
                      <td className="py-2 px-3 text-slate-600">{row.jabatan}</td>
                      <td className="py-2 px-3 text-slate-600">{row.email || '-'}</td>
                      <td className="py-2 px-3 font-mono text-slate-700">{row.workcode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Manual Add Form */}
        {showAddForm && (
          <form
            onSubmit={(e) => void handleManualAdd(e)}
            className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
          >
            <div>
              <label className="block font-medium text-slate-700 mb-1">NIP / ID Pegawai *</label>
              <input
                type="text"
                required
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                maxLength={40}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nama Lengkap *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jabatan / Mapel</label>
              <input
                type="text"
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                maxLength={80}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Pangkat / Golongan</label>
              <input
                type="text"
                value={golongan}
                onChange={(e) => setGolongan(e.target.value)}
                maxLength={40}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Email Akun Google</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={160}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Workcode</label>
              <input
                type="text"
                value={workcode}
                onChange={(e) => setWorkcode(e.target.value)}
                maxLength={80}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Alamat Rumah (Opsional)</label>
              <input
                type="text"
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
                maxLength={260}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3 py-1.5 font-medium text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                Simpan &amp; Amankan
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Employee Directory Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari NIP, nama, jabatan, email..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>
          {employees.length > 0 && (
            <button
              type="button"
              onClick={handleExportCurrentEmployees}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV Pegawai</span>
            </button>
          )}
        </div>

        {filteredEmployees.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada data pegawai di master database. Unggah CSV/JSON atau klik Tambah Pegawai.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">NIP / ID</th>
                  <th className="py-2.5 px-4">Nama &amp; Email</th>
                  <th className="py-2.5 px-4">Jabatan · Gol</th>
                  <th className="py-2.5 px-4">Workcode</th>
                  <th className="py-2.5 px-4">Keamanan Data</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {emp.nip}
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{emp.name}</p>
                      <p className="text-slate-500">{emp.email || 'Belum ditautkan email'}</p>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {emp.jabatan} · <span className="font-mono">{emp.golongan}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {emp.workcode}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {emp.isSecured ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Diamankan</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Terbuka</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void onToggleSecureEmployee(emp)}
                          className="text-xs font-medium text-blue-700 hover:underline"
                        >
                          {emp.isSecured ? 'Buka Kunci' : 'Amankan'}
                        </button>
                        <button
                          type="button"
                          disabled={emp.isSecured}
                          onClick={() => void onDeleteEmployee(emp)}
                          title={
                            emp.isSecured
                              ? 'Buka kunci terlebih dahulu untuk menghapus'
                              : 'Hapus pegawai'
                          }
                          className="p-1 text-slate-400 hover:text-red-700 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
