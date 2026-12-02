import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { EmployeeRecord } from '../types/attendance';
import { FIREBASE_AUTH_PROVIDERS_URL } from '../lib/firebase';
import {
  DEFAULT_EMPLOYEE_EMAIL_DOMAIN,
  DEFAULT_WORKCODE,
  generateEmployeeEmail,
  generateEmployeePassword,
} from '../lib/geoAndSchedule';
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
  onProvisionEmployeeAccount: (
    emp: EmployeeRecord,
    targetEmail: string,
    password: string
  ) => Promise<{ ok: boolean; email: string; error?: string; code?: string }>;
  onBatchAssignEmailsOnly: (
    updates: Array<{ id: string; email: string }>
  ) => Promise<{ updated: number }>;
  onSendPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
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
  onProvisionEmployeeAccount,
  onBatchAssignEmailsOnly,
  onSendPasswordReset,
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
  const [homeLat, setHomeLat] = useState('');
  const [homeLng, setHomeLng] = useState('');
  const [homeLocked, setHomeLocked] = useState(false);
  const [addAutoAccount, setAddAutoAccount] = useState(true);
  const [addPassword, setAddPassword] = useState(() => generateEmployeePassword());
  const [showAddPassword, setShowAddPassword] = useState(true);

  // Edit employee modal state (supports both saved DB employees and pending upload rows)
  const [editTarget, setEditTarget] = useState<{
    source: 'db' | 'pending';
    id: string;
    wasSecured: boolean;
    accountProvisioned?: boolean;
    authUid?: string;
  } | null>(null);
  const [editNip, setEditNip] = useState('');
  const [editName, setEditName] = useState('');
  const [editJabatan, setEditJabatan] = useState('');
  const [editGolongan, setEditGolongan] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editWorkcode, setEditWorkcode] = useState(DEFAULT_WORKCODE);
  const [editHomeAddress, setEditHomeAddress] = useState('');
  const [editHomeLat, setEditHomeLat] = useState('0');
  const [editHomeLng, setEditHomeLng] = useState('0');
  const [editHomeLocked, setEditHomeLocked] = useState(false);
  const [editIsSecured, setEditIsSecured] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editAccountPassword, setEditAccountPassword] = useState(() => generateEmployeePassword());
  const [showEditPassword, setShowEditPassword] = useState(true);
  const [provisioningSingle, setProvisioningSingle] = useState(false);
  const [singleCredFeedback, setSingleCredFeedback] = useState<{
    ok: boolean;
    message: string;
    email?: string;
    password?: string;
    providerDisabled?: boolean;
  } | null>(null);

  // Batch Email & Password Provisioning Modal
  const [showBatchProvisionModal, setShowBatchProvisionModal] = useState(false);
  const [emailDomain, setEmailDomain] = useState(DEFAULT_EMPLOYEE_EMAIL_DOMAIN);
  const [batchPasswordMode, setBatchPasswordMode] = useState<'shared' | 'unique'>('shared');
  const [batchSharedPassword, setBatchSharedPassword] = useState(() => generateEmployeePassword());
  const [showBatchPassword, setShowBatchPassword] = useState(true);
  const [batchProvisioning, setBatchProvisioning] = useState(false);
  const [batchProviderDisabled, setBatchProviderDisabled] = useState(false);
  const [assigningEmailsOnly, setAssigningEmailsOnly] = useState(false);
  const [batchEmailOnlyMsg, setBatchEmailOnlyMsg] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [provisionedResults, setProvisionedResults] = useState<
    Array<{
      nip: string;
      name: string;
      email: string;
      password: string;
      status: 'Berhasil' | 'Gagal';
      note?: string;
    }>
  >([]);

  const existingEmailsList = useMemo(
    () => employees.map((e) => e.email).filter(Boolean),
    [employees]
  );

  const unprovisionedEmployees = useMemo(
    () => employees.filter((e) => !e.accountProvisioned),
    [employees]
  );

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
    if (!nip.trim() || name.trim().length < 2 || !isAdmin) return;
    const cleanNip = nip.trim().slice(0, 40);
    const id = `emp_${cleanNip.replace(/[^a-zA-Z0-9_-]/g, '') || Date.now()}`;
    const latNum = parseFloat(homeLat);
    const lngNum = parseFloat(homeLng);
    const safeLat = Number.isFinite(latNum) ? Math.max(-90, Math.min(90, latNum)) : 0;
    const safeLng = Number.isFinite(lngNum) ? Math.max(-180, Math.min(180, lngNum)) : 0;

    const finalEmail =
      email.trim() ||
      (addAutoAccount
        ? generateEmployeeEmail(name.trim(), cleanNip, existingEmailsList, emailDomain)
        : '');

    const empPayload: EmployeeRecord = {
      id,
      nip: cleanNip,
      name: name.trim().slice(0, 100),
      jabatan: jabatan.trim().slice(0, 80) || 'Guru / Staf',
      golongan: golongan.trim().slice(0, 40) || '-',
      email: finalEmail.slice(0, 160),
      workcode: workcode.trim().slice(0, 80) || DEFAULT_WORKCODE,
      homeAddress: homeAddress.trim().slice(0, 260),
      homeLat: safeLat,
      homeLng: safeLng,
      homeLocked: homeLocked && (safeLat !== 0 || safeLng !== 0),
      isSecured: true,
    };

    await onAddOrUpdateEmployee(empPayload);

    let extraMsg = '';
    if (addAutoAccount && finalEmail && addPassword.length >= 6) {
      const provRes = await onProvisionEmployeeAccount(empPayload, finalEmail, addPassword);
      if (provRes.ok) {
        extraMsg = ` Akun masuk dibuat: ${provRes.email} (Password: ${addPassword})`;
      } else {
        extraMsg = ` Catatan akun login: ${provRes.error}`;
      }
    }

    setNip('');
    setName('');
    setJabatan('');
    setGolongan('');
    setEmail('');
    setHomeAddress('');
    setHomeLat('');
    setHomeLng('');
    setHomeLocked(false);
    setAddPassword(generateEmployeePassword());
    setShowAddForm(false);
    setFeedback(`Pegawai ${empPayload.name} berhasil disimpan dan diamankan.${extraMsg}`);
  };

  const openEditModal = (
    emp: Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>,
    source: 'db' | 'pending'
  ) => {
    setEditTarget({
      source,
      id: emp.id,
      wasSecured: emp.isSecured,
      accountProvisioned: emp.accountProvisioned,
      authUid: emp.authUid,
    });
    setEditNip(emp.nip);
    setEditName(emp.name);
    setEditJabatan(emp.jabatan);
    setEditGolongan(emp.golongan);
    setEditEmail(emp.email);
    setEditWorkcode(emp.workcode || defaultWorkcode || DEFAULT_WORKCODE);
    setEditHomeAddress(emp.homeAddress || '');
    setEditHomeLat(String(emp.homeLat ?? 0));
    setEditHomeLng(String(emp.homeLng ?? 0));
    setEditHomeLocked(Boolean(emp.homeLocked));
    setEditIsSecured(Boolean(emp.isSecured));
    setEditAccountPassword(generateEmployeePassword());
    setSingleCredFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !isAdmin) return;
    const cleanNip = editNip.trim().slice(0, 40);
    const cleanName = editName.trim().slice(0, 100);
    if (cleanNip.length < 1 || cleanName.length < 2) {
      setFeedback('NIP wajib diisi dan Nama Lengkap minimal 2 karakter.');
      return;
    }
    const latNum = parseFloat(editHomeLat);
    const lngNum = parseFloat(editHomeLng);
    const safeLat = Number.isFinite(latNum) ? Math.max(-90, Math.min(90, latNum)) : 0;
    const safeLng = Number.isFinite(lngNum) ? Math.max(-180, Math.min(180, lngNum)) : 0;

    const updatedPayload: Omit<EmployeeRecord, 'createdAt' | 'updatedAt'> = {
      id: editTarget.id,
      nip: cleanNip,
      name: cleanName,
      jabatan: editJabatan.trim().slice(0, 80) || 'Guru / Staf',
      golongan: editGolongan.trim().slice(0, 40) || '-',
      email: editEmail.trim().slice(0, 160),
      workcode: editWorkcode.trim().slice(0, 80) || DEFAULT_WORKCODE,
      homeAddress: editHomeAddress.trim().slice(0, 260),
      homeLat: safeLat,
      homeLng: safeLng,
      homeLocked: editHomeLocked,
      isSecured: editIsSecured,
      ...(editTarget.authUid ? { authUid: editTarget.authUid } : {}),
      ...(typeof editTarget.accountProvisioned === 'boolean'
        ? { accountProvisioned: editTarget.accountProvisioned }
        : {}),
    };

    if (editTarget.source === 'pending') {
      setPendingUpload((prev) =>
        prev.map((row) => (row.id === editTarget.id ? updatedPayload : row))
      );
      setEditTarget(null);
      setFeedback(`Inputan pratinjau pegawai ${cleanName} berhasil diperbarui.`);
      return;
    }

    setSavingEdit(true);
    try {
      await onAddOrUpdateEmployee(updatedPayload);
      setEditTarget(null);
      setFeedback(`Perubahan data pegawai ${cleanName} berhasil disimpan.`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleProvisionSingleFromEdit = async () => {
    if (!editTarget || editTarget.source !== 'db') return;
    const existingEmp = employees.find((e) => e.id === editTarget.id);
    if (!existingEmp) return;

    const targetEmail =
      editEmail.trim() ||
      generateEmployeeEmail(editName || existingEmp.name, editNip || existingEmp.nip, existingEmailsList, emailDomain);
    if (!editEmail.trim()) {
      setEditEmail(targetEmail);
    }

    if (editAccountPassword.length < 6) {
      setSingleCredFeedback({
        ok: false,
        message: 'Password minimal 6 karakter.',
      });
      return;
    }

    setProvisioningSingle(true);
    setSingleCredFeedback(null);
    try {
      const mergedEmp: EmployeeRecord = {
        ...existingEmp,
        nip: editNip.trim() || existingEmp.nip,
        name: editName.trim() || existingEmp.name,
        jabatan: editJabatan.trim() || existingEmp.jabatan,
        workcode: editWorkcode.trim() || existingEmp.workcode,
        homeAddress: editHomeAddress.trim(),
        homeLat: parseFloat(editHomeLat) || 0,
        homeLng: parseFloat(editHomeLng) || 0,
        homeLocked: editHomeLocked,
      };
      const res = await onProvisionEmployeeAccount(mergedEmp, targetEmail, editAccountPassword);
      if (res.ok) {
        setEditTarget((prev) =>
          prev ? { ...prev, accountProvisioned: true } : prev
        );
        setSingleCredFeedback({
          ok: true,
          message: 'Akun masuk presensi berhasil dibuat oleh Admin.',
          email: res.email,
          password: editAccountPassword,
        });
      } else {
        setSingleCredFeedback({
          ok: false,
          message: res.error || 'Gagal membuat akun login.',
          providerDisabled:
            res.code === 'auth/operation-not-allowed' ||
            Boolean(res.error?.includes('Sign-in method')),
        });
      }
    } finally {
      setProvisioningSingle(false);
    }
  };

  const handleBatchAssignEmailsOnlyClick = async () => {
    if (!isAdmin) return;
    const missingEmailEmployees = employees.filter(
      (e) => !e.email || !e.email.includes('@')
    );
    if (missingEmailEmployees.length === 0) {
      setBatchEmailOnlyMsg(
        'Semua pegawai di database sudah memiliki alamat email. Tidak ada yang perlu ditambahkan.'
      );
      return;
    }

    setAssigningEmailsOnly(true);
    setBatchEmailOnlyMsg(null);
    try {
      const usedEmails = new Set<string>(existingEmailsList.map((e) => e.toLowerCase()));
      const updates = missingEmailEmployees.map((emp) => {
        const assignedEmail = generateEmployeeEmail(
          emp.name,
          emp.nip,
          usedEmails,
          emailDomain
        );
        usedEmails.add(assignedEmail);
        return { id: emp.id, email: assignedEmail };
      });
      const res = await onBatchAssignEmailsOnly(updates);
      setBatchEmailOnlyMsg(
        `${res.updated} alamat email otomatis (@${emailDomain.replace(/^@/, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN}) berhasil disimpan ke database pegawai.`
      );
    } finally {
      setAssigningEmailsOnly(false);
    }
  };

  const handleBatchProvisionAccounts = async () => {
    if (!isAdmin || unprovisionedEmployees.length === 0) return;
    if (batchPasswordMode === 'shared' && batchSharedPassword.length < 6) {
      setFeedback('Password bersama minimal 6 karakter.');
      return;
    }

    setBatchProvisioning(true);
    setBatchProviderDisabled(false);
    setBatchEmailOnlyMsg(null);
    setProvisionedResults([]);
    setBatchProgress({ done: 0, total: unprovisionedEmployees.length });

    const usedEmails = new Set<string>(existingEmailsList.map((e) => e.toLowerCase()));
    const results: Array<{
      nip: string;
      name: string;
      email: string;
      password: string;
      status: 'Berhasil' | 'Gagal';
      note?: string;
    }> = [];

    for (let i = 0; i < unprovisionedEmployees.length; i++) {
      const emp = unprovisionedEmployees[i];
      const assignedEmail =
        emp.email && emp.email.includes('@')
          ? emp.email.trim().toLowerCase()
          : generateEmployeeEmail(emp.name, emp.nip, usedEmails, emailDomain);
      usedEmails.add(assignedEmail);

      const pwd =
        batchPasswordMode === 'shared' ? batchSharedPassword : generateEmployeePassword();

      const res = await onProvisionEmployeeAccount(emp, assignedEmail, pwd);
      results.push({
        nip: emp.nip,
        name: emp.name,
        email: res.email,
        password: pwd,
        status: res.ok ? 'Berhasil' : 'Gagal',
        note: res.error,
      });
      setBatchProgress({ done: i + 1, total: unprovisionedEmployees.length });

      if (
        !res.ok &&
        (res.code === 'auth/operation-not-allowed' ||
          res.error?.includes('Sign-in method'))
      ) {
        setBatchProviderDisabled(true);
        break;
      }
    }

    setProvisionedResults(results);
    setBatchProvisioning(false);
  };

  const handleDownloadProvisionedCsv = () => {
    if (provisionedResults.length === 0) return;
    const header = ['NIP', 'Nama', 'Email Login', 'Password Awal', 'Status', 'Catatan'];
    const lines = [
      header.join(','),
      ...provisionedResults.map((r) =>
        [r.nip, r.name, r.email, r.password, r.status, r.note || '']
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',')
      ),
    ];
    const csv = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kredensial-login-pegawai-sman9-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
            {employees.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setProvisionedResults([]);
                  setBatchProgress(null);
                  setBatchProviderDisabled(false);
                  setBatchEmailOnlyMsg(null);
                  setShowBatchProvisionModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Buat Email &amp; Password Login</span>
              </button>
            )}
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
                    <th className="py-2 px-3 text-right">Aksi</th>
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
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(row, 'pending')}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingUpload((prev) => prev.filter((item) => item.id !== row.id))
                            }
                            title="Hapus dari pratinjau"
                            className="p-1 text-slate-400 hover:text-red-700"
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
              <label className="block font-medium text-slate-700 mb-1">Email Login / Sekolah</label>
              <div className="flex gap-1.5">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={160}
                  placeholder="otomatis@sman9sby.sch.id"
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEmail(
                      generateEmployeeEmail(name || 'pegawai', nip || String(Date.now()), existingEmailsList, emailDomain)
                    )
                  }
                  title="Generate Email Otomatis"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Otomatis</span>
                </button>
              </div>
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
            <div className="sm:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">Alamat Rumah (Opsional)</label>
              <input
                type="text"
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
                maxLength={260}
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Latitude Rumah (Opsional)</label>
              <input
                type="number"
                step="any"
                value={homeLat}
                onChange={(e) => setHomeLat(e.target.value)}
                placeholder="-7.257791"
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Longitude Rumah (Opsional)</label>
              <input
                type="number"
                step="any"
                value={homeLng}
                onChange={(e) => setHomeLng(e.target.value)}
                placeholder="112.750441"
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={homeLocked}
                  onChange={(e) => setHomeLocked(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Kunci Titik WFH</span>
              </label>
            </div>
            <div className="sm:col-span-3 pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={addAutoAccount}
                    onChange={(e) => setAddAutoAccount(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Langsung buat akun masuk presensi &amp; set password</span>
                </label>
                {addAutoAccount && (
                  <div className="inline-flex items-center gap-1.5">
                    <div className="relative">
                      <input
                        type={showAddPassword ? 'text' : 'password'}
                        value={addPassword}
                        onChange={(e) => setAddPassword(e.target.value)}
                        minLength={6}
                        placeholder="Password min. 6 karakter"
                        className="pl-2.5 pr-7 py-1 bg-white border border-slate-200 rounded-lg font-mono text-xs w-44"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAddPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Lihat password"
                      >
                        {showAddPassword ? (
                          <EyeOff className="w-3 h-3" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddPassword(generateEmployeePassword())}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-200/70 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Acak</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 self-end">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 font-medium text-slate-600"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                >
                  Simpan &amp; Amankan
                </button>
              </div>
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
                      <p className="text-slate-500">
                        {emp.email || 'Belum ditautkan email'}
                        {emp.accountProvisioned && (
                          <span className="ml-2 text-emerald-700 font-medium">
                            · Akun Login Aktif
                          </span>
                        )}
                      </p>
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
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openEditModal(emp, 'db')}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-blue-700 hover:underline whitespace-nowrap shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onToggleSecureEmployee(emp)}
                          className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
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

      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => !savingEdit && setEditTarget(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Edit Data Pegawai {editTarget.source === 'pending' ? '(Pratinjau Upload)' : ''}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbarui biodata kepegawaian, workcode, maupun titik alamat WFH pegawai.
                </p>
              </div>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
                aria-label="Tutup form edit"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEdit(e)} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    NIP / ID Pegawai *
                  </label>
                  <input
                    type="text"
                    required
                    value={editNip}
                    onChange={(e) => setEditNip(e.target.value)}
                    maxLength={40}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={100}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Jabatan / Mapel</label>
                  <input
                    type="text"
                    value={editJabatan}
                    onChange={(e) => setEditJabatan(e.target.value)}
                    maxLength={80}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Pangkat / Golongan
                  </label>
                  <input
                    type="text"
                    value={editGolongan}
                    onChange={(e) => setEditGolongan(e.target.value)}
                    maxLength={40}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Email Presensi / Google
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      maxLength={160}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditEmail(
                          generateEmployeeEmail(
                            editName || 'pegawai',
                            editNip || String(Date.now()),
                            existingEmailsList,
                            emailDomain
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-2 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Otomatis</span>
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Workcode</label>
                  <input
                    type="text"
                    value={editWorkcode}
                    onChange={(e) => setEditWorkcode(e.target.value)}
                    maxLength={80}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Alamat Rumah WFH</label>
                  <input
                    type="text"
                    value={editHomeAddress}
                    onChange={(e) => setEditHomeAddress(e.target.value)}
                    maxLength={260}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Latitude Rumah</label>
                  <input
                    type="number"
                    step="any"
                    value={editHomeLat}
                    onChange={(e) => setEditHomeLat(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Longitude Rumah</label>
                  <input
                    type="number"
                    step="any"
                    value={editHomeLng}
                    onChange={(e) => setEditHomeLng(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={editHomeLocked}
                    onChange={(e) => setEditHomeLocked(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Kunci titik geotag rumah WFH</span>
                </label>
                <label className="inline-flex items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={editIsSecured}
                    onChange={(e) => setEditIsSecured(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Amankan data pegawai (`isSecured`)</span>
                </label>
              </div>

              {editTarget.source === 'db' && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                      Akun Masuk Presensi (Email &amp; Password dari Admin)
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        editTarget.accountProvisioned ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {editTarget.accountProvisioned ? 'Akun Aktif' : 'Belum Dibuat'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showEditPassword ? 'text' : 'password'}
                        value={editAccountPassword}
                        onChange={(e) => setEditAccountPassword(e.target.value)}
                        placeholder="Set password masuk (min. 6 karakter)"
                        className="w-full pl-3 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEditPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Lihat password"
                      >
                        {showEditPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditAccountPassword(generateEmployeePassword())}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak</span>
                    </button>
                    <button
                      type="button"
                      disabled={provisioningSingle}
                      onClick={() => void handleProvisionSingleFromEdit()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>
                        {provisioningSingle
                          ? 'Memproses...'
                          : editTarget.accountProvisioned
                          ? 'Buat Akun Baru'
                          : 'Buat Akun & Set Password'}
                      </span>
                    </button>
                    {editTarget.accountProvisioned && editEmail && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await onSendPasswordReset(editEmail);
                          setSingleCredFeedback(
                            r.ok
                              ? {
                                  ok: true,
                                  message: `Tautan reset password dikirim ke ${editEmail}.`,
                                }
                              : { ok: false, message: r.error || 'Gagal kirim reset.' }
                          );
                        }}
                        className="inline-flex items-center justify-center px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                      >
                        Reset via Email
                      </button>
                    )}
                  </div>

                  {singleCredFeedback && (
                    <div
                      className={`p-3 rounded-lg border text-[11px] space-y-2 ${
                        singleCredFeedback.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      <p className="font-medium">{singleCredFeedback.message}</p>
                      {singleCredFeedback.providerDisabled && (
                        <div className="pt-2 border-t border-red-200 space-y-2 text-red-900">
                          <p className="font-semibold inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                            <span>Langkah Aktivasi (1 Kali Saja di Firebase Console):</span>
                          </p>
                          <ol className="list-decimal list-inside space-y-0.5 text-red-800">
                            <li>Buka halaman Authentication → Sign-in method melalui tombol di bawah.</li>
                            <li>
                              Klik <strong>Email/Password</strong>, nyalakan sakelar <strong>Enable</strong>,
                              lalu klik <strong>Save</strong>.
                            </li>
                            <li>Kembali ke aplikasi ini dan klik ulang Buat Akun &amp; Set Password.</li>
                          </ol>
                          <a
                            href={FIREBASE_AUTH_PROVIDERS_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Buka Pengaturan Sign-in Firebase Console</span>
                          </a>
                        </div>
                      )}
                      {singleCredFeedback.ok && singleCredFeedback.email && singleCredFeedback.password && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono">
                          <span>
                            Email: <strong>{singleCredFeedback.email}</strong> · Pass:{' '}
                            <strong>{singleCredFeedback.password}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void navigator.clipboard.writeText(
                                `Email: ${singleCredFeedback.email}\nPassword: ${singleCredFeedback.password}`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-emerald-300 rounded text-emerald-800 hover:bg-emerald-100"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Salin</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {editTarget.source === 'db' && editTarget.wasSecured && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Catatan: Data pegawai ini berstatus diamankan. Saat disimpan, sistem akan membuka
                  kunci sementara untuk memperbarui data dan menerapkan kembali status keamanan
                  sesuai pilihan di atas.
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 px-5 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showBatchProvisionModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => !batchProvisioning && setShowBatchProvisionModal(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Buat Email Otomatis &amp; Set Password Pegawai
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Buatkan email sekolah otomatis dan atur password masuk presensi bagi pegawai yang
                  belum memiliki akun aktif ({unprovisionedEmployees.length} pegawai).
                </p>
              </div>
              <button
                type="button"
                disabled={batchProvisioning}
                onClick={() => setShowBatchProvisionModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
                aria-label="Tutup modal akun"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Domain Email Otomatis
                  </label>
                  <input
                    type="text"
                    value={emailDomain}
                    onChange={(e) => setEmailDomain(e.target.value)}
                    placeholder="sman9sby.sch.id"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Mode Password</label>
                  <select
                    value={batchPasswordMode}
                    onChange={(e) =>
                      setBatchPasswordMode(e.target.value as 'shared' | 'unique')
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="shared">1 Password Awal yang Sama (Set Admin)</option>
                    <option value="unique">Password Acak Unik per Pegawai</option>
                  </select>
                </div>
              </div>

              {batchPasswordMode === 'shared' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Password Awal yang Ditetapkan Admin (min. 6 karakter)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showBatchPassword ? 'text' : 'password'}
                        value={batchSharedPassword}
                        onChange={(e) => setBatchSharedPassword(e.target.value)}
                        className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBatchPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        {showBatchPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBatchSharedPassword(generateEmployeePassword())}
                      className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak Password</span>
                    </button>
                  </div>
                </div>
              )}

              {batchProviderDisabled && (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-950">
                        Provider Email/Password Belum Aktif di Firebase Console
                      </p>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        Proses dihentikan otomatis agar tidak gagal berulang. Secara bawaan proyek baru
                        baru mengaktifkan login Google — aktifkan metode{' '}
                        <strong>Email/Password</strong> satu kali di Firebase Console:
                      </p>
                    </div>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-900 pl-1">
                    <li>Klik tombol <strong>Buka Firebase Console</strong> di bawah ini.</li>
                    <li>
                      Pada daftar Sign-in providers, pilih <strong>Email/Password</strong> → nyalakan
                      sakelar <strong>Enable</strong> → klik <strong>Save</strong>.
                    </li>
                    <li>
                      Kembali ke dialog ini lalu klik <strong>Generate Email &amp; Buat Akun</strong>{' '}
                      kembali.
                    </li>
                  </ol>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={FIREBASE_AUTH_PROVIDERS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Buka Firebase Console (Sign-in Method)</span>
                    </a>
                    <button
                      type="button"
                      disabled={assigningEmailsOnly}
                      onClick={() => void handleBatchAssignEmailsOnlyClick()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>
                        {assigningEmailsOnly
                          ? 'Menyimpan Email...'
                          : 'Simpan Email Otomatis ke Database Saja'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {batchEmailOnlyMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                  {batchEmailOnlyMsg}
                </div>
              )}

              {batchProgress && !batchProviderDisabled && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 font-mono tabular-nums">
                  Memproses pembuatan akun: {batchProgress.done} / {batchProgress.total} pegawai...
                </div>
              )}

              {provisionedResults.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Hasil Pembuatan Akun ({provisionedResults.filter((r) => r.status === 'Berhasil').length}/
                      {provisionedResults.length} berhasil)
                    </span>
                    <button
                      type="button"
                      onClick={handleDownloadProvisionedCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh Daftar Login (.csv)</span>
                    </button>
                  </div>
                  <div className="max-h-48 overflow-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-1.5 px-3">Nama</th>
                          <th className="py-1.5 px-3">Email Login</th>
                          <th className="py-1.5 px-3">Password</th>
                          <th className="py-1.5 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {provisionedResults.map((r, i) => (
                          <tr key={`${r.nip}_${i}`}>
                            <td className="py-1.5 px-3 font-medium text-slate-900">{r.name}</td>
                            <td className="py-1.5 px-3 font-mono text-slate-700">{r.email}</td>
                            <td className="py-1.5 px-3 font-mono text-slate-900">{r.password}</td>
                            <td className="py-1.5 px-3">
                              <span
                                className={
                                  r.status === 'Berhasil'
                                    ? 'text-emerald-700 font-semibold'
                                    : 'text-red-700 font-semibold'
                                }
                                title={r.note}
                              >
                                {r.status}
                              </span>
                              {r.note && (
                                <p className="text-[10px] text-red-600 leading-tight mt-0.5">
                                  {r.note}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={batchProvisioning}
                  onClick={() => setShowBatchProvisionModal(false)}
                  className="px-4 py-2 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={batchProvisioning || assigningEmailsOnly}
                  onClick={() => void handleBatchAssignEmailsOnlyClick()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {assigningEmailsOnly ? 'Menyimpan...' : 'Simpan Email Otomatis Saja'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={batchProvisioning || unprovisionedEmployees.length === 0}
                  onClick={() => void handleBatchProvisionAccounts()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>
                    {batchProvisioning
                      ? 'Membuat Akun...'
                      : `Generate Email & Buat Akun (${unprovisionedEmployees.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
