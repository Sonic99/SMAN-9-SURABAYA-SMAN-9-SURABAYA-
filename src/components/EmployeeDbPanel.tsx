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
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { EmployeeRecord, UserProfile } from '../types/attendance';
import { FIREBASE_AUTH_PROVIDERS_URL } from '../lib/firebase';
import {
  DEFAULT_EMPLOYEE_EMAIL_DOMAIN,
  DEFAULT_WORKCODE,
  extractUsernameFromEmail,
  generateEmployeeEmail,
  generateEmployeeIdEmail,
  generateEmployeeLoginToken,
  generateEmployeePassword,
  resolveLoginEmail,
} from '../lib/geoAndSchedule';
import { employeesToCsv } from '../lib/zipAndFolderExport';

interface EmployeeDbPanelProps {
  employees: EmployeeRecord[];
  allUsers: UserProfile[];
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
    password: string,
    tokenOptions?: { loginToken?: string; requireToken?: boolean }
  ) => Promise<{ ok: boolean; email: string; error?: string; code?: string }>;
  onBatchAssignEmailsOnly: (
    updates: Array<{ id: string; email: string }>
  ) => Promise<{ updated: number }>;
  onSendPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  onAdminResetEmployeeCredentials: (
    emp: EmployeeRecord | null,
    linkedUser: UserProfile | null,
    options: {
      mode: 'update_email_only' | 'reset_username_and_password' | 'update_token_only';
      newEmailOrUsername: string;
      newPassword?: string;
      newLoginToken?: string;
      requireToken?: boolean;
      domain?: string;
    }
  ) => Promise<{ ok: boolean; email: string; uid?: string; error?: string; code?: string }>;
}

interface UnifiedEmployeeUserRow {
  key: string;
  emp: EmployeeRecord | null;
  user: UserProfile | null;
  name: string;
  nip: string;
  unit: string;
  email: string;
  username: string;
  uid: string;
  role: 'admin' | 'staff';
  statusType: 'email_password' | 'google_registered' | 'unprovisioned';
  homeLocked: boolean;
  tokenRequired: boolean;
  hasTokenHash: boolean;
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
  allUsers,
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
  onAdminResetEmployeeCredentials,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<'master' | 'users'>('master');
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<
    'all' | 'email_password' | 'google_registered' | 'unprovisioned'
  >('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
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
  const [addRequireToken, setAddRequireToken] = useState(true);
  const [addLoginToken, setAddLoginToken] = useState(() => generateEmployeeLoginToken());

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
  const [editAccountToken, setEditAccountToken] = useState(() => generateEmployeeLoginToken());
  const [editRequireToken, setEditRequireToken] = useState(true);
  const [provisioningSingle, setProvisioningSingle] = useState(false);
  const [singleCredFeedback, setSingleCredFeedback] = useState<{
    ok: boolean;
    message: string;
    email?: string;
    password?: string;
    token?: string;
    providerDisabled?: boolean;
  } | null>(null);

  // Batch Email, ID & Password + Token Provisioning Modal
  const [showBatchProvisionModal, setShowBatchProvisionModal] = useState(false);
  const [emailDomain, setEmailDomain] = useState(DEFAULT_EMPLOYEE_EMAIL_DOMAIN);
  const [batchLoginIdFormat, setBatchLoginIdFormat] = useState<'id' | 'name'>('id');
  const [batchRequireToken, setBatchRequireToken] = useState(true);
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
      token: string;
      status: 'Berhasil' | 'Gagal';
      note?: string;
    }>
  >([]);

  // Reset ID, Username, Password & Token Modal State
  const [resetTarget, setResetTarget] = useState<UnifiedEmployeeUserRow | null>(null);
  const [resetEmailInput, setResetEmailInput] = useState('');
  const [resetPasswordInput, setResetPasswordInput] = useState(() => generateEmployeePassword());
  const [resetTokenInput, setResetTokenInput] = useState(() => generateEmployeeLoginToken());
  const [resetRequireToken, setResetRequireToken] = useState(true);
  const [showResetPassword, setShowResetPassword] = useState(true);
  const [resettingUser, setResettingUser] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    ok: boolean;
    message: string;
    email?: string;
    username?: string;
    password?: string;
    token?: string;
    tokenRequired?: boolean;
    providerDisabled?: boolean;
  } | null>(null);

  const existingEmailsList = useMemo(() => {
    const combined = new Set<string>();
    for (const e of employees) {
      if (e.email) combined.add(e.email.toLowerCase());
    }
    for (const u of allUsers) {
      if (u.email) combined.add(u.email.toLowerCase());
    }
    return Array.from(combined);
  }, [employees, allUsers]);

  const unprovisionedEmployees = useMemo(
    () => employees.filter((e) => !e.accountProvisioned),
    [employees]
  );

  const unifiedUsers = useMemo<UnifiedEmployeeUserRow[]>(() => {
    const matchedUserUids = new Set<string>();
    const rows: UnifiedEmployeeUserRow[] = [];

    for (const emp of employees) {
      const matchedUser =
        allUsers.find((u) => emp.authUid && u.uid === emp.authUid) ||
        allUsers.find(
          (u) => emp.email && u.email && u.email.toLowerCase() === emp.email.toLowerCase()
        ) ||
        allUsers.find((u) => emp.nip && u.nip && u.nip === emp.nip) ||
        null;

      if (matchedUser) {
        matchedUserUids.add(matchedUser.uid);
      }

      const activeEmail = emp.email || matchedUser?.email || '';
      const statusType: UnifiedEmployeeUserRow['statusType'] = emp.accountProvisioned
        ? 'email_password'
        : matchedUser
        ? 'google_registered'
        : 'unprovisioned';

      rows.push({
        key: `emp_${emp.id}`,
        emp,
        user: matchedUser,
        name: emp.name || matchedUser?.name || '-',
        nip: emp.nip || matchedUser?.nip || '-',
        unit: emp.jabatan || matchedUser?.unit || '-',
        email: activeEmail,
        username: extractUsernameFromEmail(activeEmail),
        uid: emp.authUid || matchedUser?.uid || '',
        role: matchedUser?.role || 'staff',
        statusType,
        homeLocked: Boolean(matchedUser?.homeLocked ?? emp.homeLocked),
        tokenRequired: Boolean(emp.tokenRequired),
        hasTokenHash: Boolean(emp.loginTokenHash),
      });
    }

    for (const u of allUsers) {
      if (matchedUserUids.has(u.uid)) continue;
      rows.push({
        key: `user_${u.uid}`,
        emp: null,
        user: u,
        name: u.name || '-',
        nip: u.nip || '-',
        unit: u.unit || '-',
        email: u.email || '',
        username: extractUsernameFromEmail(u.email || ''),
        uid: u.uid,
        role: u.role,
        statusType: 'google_registered',
        homeLocked: Boolean(u.homeLocked),
        tokenRequired: false,
        hasTokenHash: false,
      });
    }

    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  }, [employees, allUsers]);

  const filteredUnifiedUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return unifiedUsers.filter((row) => {
      if (userStatusFilter !== 'all' && row.statusType !== userStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.nip.toLowerCase().includes(q) ||
        row.username.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        row.uid.toLowerCase().includes(q)
      );
    });
  }, [unifiedUsers, userSearch, userStatusFilter]);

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
        ? generateEmployeeIdEmail(cleanNip, existingEmailsList, emailDomain)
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
      const tokenToSet = addRequireToken ? addLoginToken.trim().toUpperCase() : '';
      const provRes = await onProvisionEmployeeAccount(empPayload, finalEmail, addPassword, {
        loginToken: tokenToSet,
        requireToken: Boolean(addRequireToken && tokenToSet.length >= 4),
      });
      if (provRes.ok) {
        extraMsg = ` Akun masuk dibuat — ID/Login: ${extractUsernameFromEmail(provRes.email)} (${provRes.email}) · Password: ${addPassword}${
          addRequireToken && tokenToSet ? ` · Token: ${tokenToSet}` : ''
        }`;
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
    setAddLoginToken(generateEmployeeLoginToken());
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
    setEditAccountToken(generateEmployeeLoginToken());
    setEditRequireToken(Boolean(emp.tokenRequired ?? true));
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
      generateEmployeeIdEmail(editNip || existingEmp.nip, existingEmailsList, emailDomain);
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

    const tokenVal = editAccountToken.trim().toUpperCase();
    if (editRequireToken && tokenVal.length < 4) {
      setSingleCredFeedback({
        ok: false,
        message: 'Token masuk minimal 4 karakter saat mode Wajib Token aktif.',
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
      const res = await onProvisionEmployeeAccount(mergedEmp, targetEmail, editAccountPassword, {
        loginToken: editRequireToken ? tokenVal : '',
        requireToken: editRequireToken,
      });
      if (res.ok) {
        setEditTarget((prev) =>
          prev ? { ...prev, accountProvisioned: true } : prev
        );
        setSingleCredFeedback({
          ok: true,
          message: 'Akun masuk presensi berhasil dibuat oleh Admin.',
          email: res.email,
          password: editAccountPassword,
          token: editRequireToken ? tokenVal : undefined,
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
        'Semua pegawai di database sudah memiliki ID/email login. Tidak ada yang perlu ditambahkan.'
      );
      return;
    }

    setAssigningEmailsOnly(true);
    setBatchEmailOnlyMsg(null);
    try {
      const usedEmails = new Set<string>(existingEmailsList.map((e) => e.toLowerCase()));
      const updates = missingEmailEmployees.map((emp) => {
        const assignedEmail =
          batchLoginIdFormat === 'id'
            ? generateEmployeeIdEmail(emp.nip, usedEmails, emailDomain)
            : generateEmployeeEmail(emp.name, emp.nip, usedEmails, emailDomain);
        usedEmails.add(assignedEmail);
        return { id: emp.id, email: assignedEmail };
      });
      const res = await onBatchAssignEmailsOnly(updates);
      setBatchEmailOnlyMsg(
        `${res.updated} ID/email login otomatis (@${emailDomain.replace(/^@/, '') || DEFAULT_EMPLOYEE_EMAIL_DOMAIN}) berhasil disimpan ke database pegawai.`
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
      token: string;
      status: 'Berhasil' | 'Gagal';
      note?: string;
    }> = [];

    for (let i = 0; i < unprovisionedEmployees.length; i++) {
      const emp = unprovisionedEmployees[i];
      const assignedEmail =
        emp.email && emp.email.includes('@')
          ? emp.email.trim().toLowerCase()
          : batchLoginIdFormat === 'id'
          ? generateEmployeeIdEmail(emp.nip, usedEmails, emailDomain)
          : generateEmployeeEmail(emp.name, emp.nip, usedEmails, emailDomain);
      usedEmails.add(assignedEmail);

      const pwd =
        batchPasswordMode === 'shared' ? batchSharedPassword : generateEmployeePassword();
      const empToken = batchRequireToken ? generateEmployeeLoginToken() : '';

      const res = await onProvisionEmployeeAccount(emp, assignedEmail, pwd, {
        loginToken: empToken,
        requireToken: batchRequireToken,
      });
      results.push({
        nip: emp.nip,
        name: emp.name,
        email: res.email,
        password: pwd,
        token: empToken || '-',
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

  const openResetModal = (row: UnifiedEmployeeUserRow) => {
    setResetTarget(row);
    setResetEmailInput(
      row.email || generateEmployeeIdEmail(row.nip, existingEmailsList, emailDomain)
    );
    setResetPasswordInput(generateEmployeePassword());
    setResetTokenInput(generateEmployeeLoginToken());
    setResetRequireToken(row.emp ? Boolean(row.emp.tokenRequired ?? true) : true);
    setResetFeedback(null);
  };

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleGenerateResetUsername = (format: 'id' | 'name' = 'id') => {
    if (!resetTarget) return;
    const excludeSet = new Set(existingEmailsList);
    if (resetTarget.email) {
      excludeSet.add(resetTarget.email.toLowerCase());
    }
    const candidate =
      format === 'id'
        ? generateEmployeeIdEmail(
            resetTarget.nip && resetTarget.nip !== '-' ? resetTarget.nip : String(Date.now()),
            excludeSet,
            emailDomain
          )
        : generateEmployeeEmail(
            resetTarget.name || 'pegawai',
            resetTarget.nip || String(Date.now()),
            excludeSet,
            emailDomain
          );
    setResetEmailInput(candidate);
  };

  const handleExecuteReset = async (
    mode: 'update_email_only' | 'reset_username_and_password' | 'update_token_only'
  ) => {
    if (!resetTarget || !isAdmin) return;
    const resolvedEmail = resolveLoginEmail(resetEmailInput, emailDomain);
    if (mode !== 'update_token_only' && (!resolvedEmail || !resolvedEmail.includes('@'))) {
      setResetFeedback({
        ok: false,
        message: 'Masukkan ID pegawai, username, atau alamat email yang valid terlebih dahulu.',
      });
      return;
    }
    if (mode === 'reset_username_and_password' && resetPasswordInput.length < 6) {
      setResetFeedback({
        ok: false,
        message: 'Password baru minimal 6 karakter.',
      });
      return;
    }
    const cleanToken = resetTokenInput.trim().toUpperCase();
    if (resetRequireToken && cleanToken.length < 4 && mode === 'update_token_only') {
      setResetFeedback({
        ok: false,
        message: 'Token masuk minimal 4 karakter jika mode Wajib Token diaktifkan.',
      });
      return;
    }

    setResettingUser(true);
    setResetFeedback(null);
    try {
      const res = await onAdminResetEmployeeCredentials(resetTarget.emp, resetTarget.user, {
        mode,
        newEmailOrUsername: resetEmailInput,
        newPassword: resetPasswordInput,
        newLoginToken: resetRequireToken ? cleanToken : '',
        requireToken: resetRequireToken,
        domain: emailDomain,
      });

      if (res.ok) {
        const nextUsername = extractUsernameFromEmail(res.email);
        const tokenSaved = Boolean(resetRequireToken && cleanToken.length >= 4);
        setResetTarget((prev) =>
          prev
            ? {
                ...prev,
                email: res.email || prev.email,
                username: res.email ? nextUsername : prev.username,
                uid: res.uid || prev.uid,
                statusType:
                  mode === 'reset_username_and_password' ? 'email_password' : prev.statusType,
                tokenRequired: resetRequireToken,
                hasTokenHash: tokenSaved ? true : resetRequireToken ? prev.hasTokenHash : false,
              }
            : prev
        );
        if (mode === 'update_token_only') {
          setResetFeedback({
            ok: true,
            message: resetRequireToken
              ? 'Token masuk pegawai berhasil diperbarui (tersimpan aman sebagai hash SHA-256). Bagikan token berikut kepada pegawai.'
              : 'Kewajiban token masuk untuk pegawai ini berhasil dinonaktifkan.',
            email: res.email,
            username: nextUsername,
            token: tokenSaved ? cleanToken : undefined,
            tokenRequired: resetRequireToken,
          });
        } else if (mode === 'reset_username_and_password') {
          setResetFeedback({
            ok: true,
            message:
              'ID/username, password baru, dan token masuk berhasil direset oleh Admin. Bagikan kredensial berikut kepada pegawai.',
            email: res.email,
            username: nextUsername,
            password: resetPasswordInput,
            token: tokenSaved ? cleanToken : undefined,
            tokenRequired: resetRequireToken,
          });
        } else {
          setResetFeedback({
            ok: true,
            message: 'ID / username / email login pegawai berhasil diperbarui di database.',
            email: res.email,
            username: nextUsername,
            token: tokenSaved ? cleanToken : undefined,
            tokenRequired: resetRequireToken,
          });
        }
      } else {
        setResetFeedback({
          ok: false,
          message: res.error || 'Gagal mereset akun pegawai.',
          providerDisabled:
            res.code === 'auth/operation-not-allowed' ||
            Boolean(res.error?.includes('Sign-in method')),
        });
      }
    } finally {
      setResettingUser(false);
    }
  };

  const handleSendResetEmailFromModal = async () => {
    if (!resetTarget) return;
    const targetEmail = resolveLoginEmail(resetEmailInput || resetTarget.email, emailDomain);
    if (!targetEmail || !targetEmail.includes('@')) {
      setResetFeedback({
        ok: false,
        message: 'Pegawai belum memiliki alamat email valid untuk dikirimi tautan reset.',
      });
      return;
    }
    setResettingUser(true);
    setResetFeedback(null);
    try {
      const res = await onSendPasswordReset(targetEmail);
      setResetFeedback(
        res.ok
          ? {
              ok: true,
              message: `Tautan reset password resmi berhasil dikirim ke email ${targetEmail}.`,
            }
          : {
              ok: false,
              message: res.error || 'Gagal mengirim email reset password.',
            }
      );
    } finally {
      setResettingUser(false);
    }
  };

  const handleDownloadProvisionedCsv = () => {
    if (provisionedResults.length === 0) return;
    const header = ['NIP / ID', 'Nama', 'Email Login', 'Password Awal', 'Token Masuk', 'Status', 'Catatan'];
    const lines = [
      header.join(','),
      ...provisionedResults.map((r) =>
        [r.nip, r.name, r.email, r.password, r.token, r.status, r.note || '']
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
                <span>Buat ID, Password &amp; Token Login</span>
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

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setSubTab('master')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'master'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span className="tabular-nums">Master Data Pegawai ({employees.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'users'
                ? 'bg-blue-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              User Pegawai &amp; Reset Akun ({unifiedUsers.length})
            </span>
          </button>
        </div>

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
              <label className="block font-medium text-slate-700 mb-1">ID / Email Login</label>
              <div className="flex gap-1.5">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={160}
                  placeholder="nip@sman9sby.sch.id"
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEmail(
                      generateEmployeeIdEmail(
                        nip || String(Date.now()),
                        existingEmailsList,
                        emailDomain
                      )
                    )
                  }
                  title="Generate ID Pegawai Otomatis"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Pakai ID</span>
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
            <div className="sm:col-span-3 pt-2 border-t border-slate-200 flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={addAutoAccount}
                    onChange={(e) => setAddAutoAccount(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Langsung buat akun masuk (ID, Password &amp; Token)</span>
                </label>
                {addAutoAccount && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5">
                      <div className="relative">
                        <input
                          type={showAddPassword ? 'text' : 'password'}
                          value={addPassword}
                          onChange={(e) => setAddPassword(e.target.value)}
                          minLength={6}
                          placeholder="Password min. 6 karakter"
                          className="pl-2.5 pr-7 py-1 bg-white border border-slate-200 rounded-lg font-mono text-xs w-40"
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
                        <span>Acak Pass</span>
                      </button>
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={addRequireToken}
                        onChange={(e) => setAddRequireToken(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Wajib Token:</span>
                    </label>

                    {addRequireToken && (
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="text"
                          value={addLoginToken}
                          onChange={(e) => setAddLoginToken(e.target.value.toUpperCase())}
                          placeholder="S9-XXXX-XXXX"
                          className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-mono uppercase text-xs w-36"
                        />
                        <button
                          type="button"
                          onClick={() => setAddLoginToken(generateEmployeeLoginToken())}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Acak Token</span>
                        </button>
                      </div>
                    )}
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

      {/* Directory View Switch: Master Pegawai OR User Pegawai & Reset Akun */}
      {subTab === 'users' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Total User Pegawai</p>
              <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {unifiedUsers.length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Akun Email &amp; Password</p>
              <p className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'email_password').length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Terdaftar via Google</p>
              <p className="text-xl font-bold text-blue-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'google_registered').length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Belum Aktivasi Login</p>
              <p className="text-xl font-bold text-amber-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'unprovisioned').length}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                <div className="relative min-w-[240px] flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Cari nama, NIP, username, email, atau UID..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <select
                  value={userStatusFilter}
                  onChange={(e) =>
                    setUserStatusFilter(
                      e.target.value as
                        | 'all'
                        | 'email_password'
                        | 'google_registered'
                        | 'unprovisioned'
                    )
                  }
                  className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">Semua Status Akun</option>
                  <option value="email_password">Email &amp; Password Aktif</option>
                  <option value="google_registered">Login Google (/users)</option>
                  <option value="unprovisioned">Belum Aktivasi</option>
                </select>
              </div>
              <p className="text-[11px] text-slate-500">
                Pegawai dapat masuk memakai <strong>ID Pegawai (NIP)</strong>,{' '}
                <strong>Username</strong>, atau <strong>Email</strong> lengkap beserta Password &amp;
                Token Masuk.
              </p>
            </div>

            {filteredUnifiedUsers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Tidak ditemukan user pegawai yang sesuai filter pencarian.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Pegawai &amp; ID (NIP)</th>
                      <th className="py-2.5 px-4">ID Login / Username &amp; Email</th>
                      <th className="py-2.5 px-4">Status Akun &amp; Token</th>
                      <th className="py-2.5 px-4">Titik WFH</th>
                      <th className="py-2.5 px-4 text-right">Reset &amp; Aksi Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredUnifiedUsers.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-900">
                            {row.name}
                            {row.role === 'admin' && (
                              <span className="ml-2 text-[11px] font-semibold text-blue-700">
                                (Admin)
                              </span>
                            )}
                          </p>
                          <p className="text-slate-500 font-mono tabular-nums text-[11px]">
                            ID/NIP: {row.nip} · {row.unit}
                          </p>
                        </td>
                        <td className="py-2.5 px-4">
                          {row.email ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-slate-900">
                                  {row.username}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(
                                      `ID / Username: ${row.username}\nEmail: ${row.email}`,
                                      row.key
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline whitespace-nowrap shrink-0"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>
                                    {copiedKey === row.key ? 'Tersalin' : 'Salin'}
                                  </span>
                                </button>
                              </div>
                              <p className="font-mono text-[11px] text-slate-500">{row.email}</p>
                            </div>
                          ) : (
                            <span className="text-amber-700 font-medium">
                              Belum ada ID/email login
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {row.statusType === 'email_password' && (
                            <p className="font-medium text-emerald-700">
                              ID &amp; Password Aktif
                            </p>
                          )}
                          {row.statusType === 'google_registered' && (
                            <p className="font-medium text-blue-700">
                              Akun Google Terdaftar
                            </p>
                          )}
                          {row.statusType === 'unprovisioned' && (
                            <p className="font-medium text-amber-700">Belum Aktivasi Login</p>
                          )}
                          <p
                            className={`text-[11px] font-medium ${
                              row.tokenRequired && row.hasTokenHash
                                ? 'text-blue-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {row.tokenRequired && row.hasTokenHash
                              ? 'Wajib Token Masuk Aktif'
                              : 'Tanpa Token Masuk'}
                          </p>
                          <p className="text-[11px] font-mono text-slate-400">
                            {row.uid ? `UID: ${row.uid.slice(0, 12)}…` : 'UID belum terbuat'}
                          </p>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {row.homeLocked ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <Lock className="w-3 h-3" />
                              <span>Terkunci</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Unlock className="w-3 h-3" />
                              <span>Belum Dikunci</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openResetModal(row)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset ID / Pass / Token</span>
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

      {/* Employee Directory Table */}
      {subTab === 'master' && (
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
      )}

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
                    Email Presensi / ID Login
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      maxLength={160}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditEmail(
                          generateEmployeeIdEmail(
                            editNip || String(Date.now()),
                            existingEmailsList,
                            emailDomain
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-2 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Pakai ID</span>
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
                      Akun Masuk Presensi (ID, Password &amp; Token dari Admin)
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
                      <span>Acak Pass</span>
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
                          : 'Buat Akun & Token'}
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

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={editRequireToken}
                        onChange={(e) => setEditRequireToken(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Wajibkan Token Masuk saat login</span>
                    </label>
                    {editRequireToken && (
                      <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                        <input
                          type="text"
                          value={editAccountToken}
                          onChange={(e) => setEditAccountToken(e.target.value.toUpperCase())}
                          placeholder="S9-XXXX-XXXX"
                          className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono uppercase"
                        />
                        <button
                          type="button"
                          onClick={() => setEditAccountToken(generateEmployeeLoginToken())}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Acak Token</span>
                        </button>
                      </div>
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
                            <li>Kembali ke aplikasi ini dan klik ulang Buat Akun &amp; Token.</li>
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
                            ID/Login: <strong>{extractUsernameFromEmail(singleCredFeedback.email)}</strong> ({singleCredFeedback.email}) · Pass:{' '}
                            <strong>{singleCredFeedback.password}</strong>
                            {singleCredFeedback.token ? (
                              <>
                                {' '}· Token: <strong>{singleCredFeedback.token}</strong>
                              </>
                            ) : null}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void navigator.clipboard.writeText(
                                `ID Login: ${extractUsernameFromEmail(singleCredFeedback.email || '')}\nEmail: ${singleCredFeedback.email}\nPassword: ${singleCredFeedback.password}${
                                  singleCredFeedback.token ? `\nToken Masuk: ${singleCredFeedback.token}` : ''
                                }`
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
                  Buat ID Pegawai, Password &amp; Token Masuk
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Buatkan ID login berbasis NIP/nama, password awal, dan token masuk unik bagi
                  pegawai yang belum memiliki akun aktif ({unprovisionedEmployees.length} pegawai).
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
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Format ID Masuk
                  </label>
                  <select
                    value={batchLoginIdFormat}
                    onChange={(e) =>
                      setBatchLoginIdFormat(e.target.value as 'id' | 'name')
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="id">ID Pegawai / NIP (Rekomendasi)</option>
                    <option value="name">Username Nama Pegawai</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Domain Email Sistem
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
                    <option value="shared">1 Password Awal yang Sama</option>
                    <option value="unique">Password Acak Unik per Pegawai</option>
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-slate-800 font-medium">
                <input
                  type="checkbox"
                  checked={batchRequireToken}
                  onChange={(e) => setBatchRequireToken(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>
                  Wajibkan Token Masuk Pegawai unik per orang (format S9-XXXX-XXXX) saat login
                </span>
              </label>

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
                          <th className="py-1.5 px-3">ID / Email Login</th>
                          <th className="py-1.5 px-3">Password</th>
                          <th className="py-1.5 px-3">Token Masuk</th>
                          <th className="py-1.5 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {provisionedResults.map((r, i) => (
                          <tr key={`${r.nip}_${i}`}>
                            <td className="py-1.5 px-3 font-medium text-slate-900">{r.name}</td>
                            <td className="py-1.5 px-3 font-mono text-slate-700">
                              <span className="font-semibold text-slate-900">
                                {extractUsernameFromEmail(r.email)}
                              </span>
                              <span className="block text-[10px] text-slate-500">{r.email}</span>
                            </td>
                            <td className="py-1.5 px-3 font-mono text-slate-900">{r.password}</td>
                            <td className="py-1.5 px-3 font-mono text-blue-700 font-semibold">
                              {r.token}
                            </td>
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

      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => !resettingUser && setResetTarget(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Reset ID, Username, Password &amp; Token Pegawai
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Lihat ID login aktif atau lakukan reset ID/username, password, maupun token masuk
                  pegawai.
                </p>
              </div>
              <button
                type="button"
                disabled={resettingUser}
                onClick={() => setResetTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
                aria-label="Tutup modal reset"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs overflow-y-auto">
              {/* Current Account Identity */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{resetTarget.name}</p>
                    <p className="text-slate-500 font-mono tabular-nums text-[11px]">
                      ID/NIP: {resetTarget.nip} · {resetTarget.unit}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `Nama: ${resetTarget.name}\nID / Username: ${resetTarget.username}\nEmail Login: ${resetTarget.email || '-'}`,
                        'modal_curr'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>
                      {copiedKey === 'modal_curr' ? 'Tersalin' : 'Salin ID & Email'}
                    </span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-[11px]">
                  <div>
                    <span className="text-slate-500">ID / Username Aktif:</span>
                    <p className="font-mono font-semibold text-slate-900">
                      {resetTarget.username}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Email Login Aktif:</span>
                    <p className="font-mono font-semibold text-slate-900 break-all">
                      {resetTarget.email || 'Belum diset'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Status Token Masuk:</span>
                    <p
                      className={`font-semibold ${
                        resetTarget.tokenRequired && resetTarget.hasTokenHash
                          ? 'text-blue-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {resetTarget.tokenRequired && resetTarget.hasTokenHash
                        ? 'Wajib Token (Hash Aktif)'
                        : 'Tidak Diwajibkan'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Reset Form */}
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    ID Pegawai (NIP), Username, atau Email Login Baru
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      type="text"
                      value={resetEmailInput}
                      onChange={(e) => setResetEmailInput(e.target.value)}
                      placeholder="NIP atau username@sman9sby.sch.id"
                      className="flex-1 min-w-[200px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => handleGenerateResetUsername('id')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Pakai ID (NIP)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateResetUsername('name')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <span>Pakai Nama</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Jika pegawai mengetik NIP/ID saja saat masuk, sistem otomatis mencocokkan ke{' '}
                    <span className="font-mono">{resetTarget.nip}@{emailDomain}</span>.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Password Baru (jika mereset password oleh Admin, min. 6 karakter)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showResetPassword ? 'text' : 'password'}
                        value={resetPasswordInput}
                        onChange={(e) => setResetPasswordInput(e.target.value)}
                        className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Lihat password baru"
                      >
                        {showResetPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResetPasswordInput(generateEmployeePassword())}
                      className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak Password</span>
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-blue-50/60 border border-blue-200/80 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={resetRequireToken}
                        onChange={(e) => setResetRequireToken(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Wajibkan Token Masuk Pegawai saat login</span>
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Disimpan sebagai hash SHA-256
                    </span>
                  </div>
                  {resetRequireToken && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={resetTokenInput}
                        onChange={(e) => setResetTokenInput(e.target.value.toUpperCase())}
                        placeholder="S9-XXXX-XXXX"
                        className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono uppercase"
                      />
                      <button
                        type="button"
                        onClick={() => setResetTokenInput(generateEmployeeLoginToken())}
                        className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Acak Token Baru</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {resetFeedback && (
                <div
                  className={`p-3 rounded-lg border text-[11px] space-y-2 ${
                    resetFeedback.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  <p className="font-medium">{resetFeedback.message}</p>
                  {resetFeedback.providerDisabled && (
                    <div className="pt-2 border-t border-red-200 space-y-1.5">
                      <p>
                        Aktifkan metode <strong>Email/Password</strong> satu kali di Firebase
                        Console terlebih dahulu, atau gunakan tombol{' '}
                        <strong>Simpan / Reset Token Saja</strong>.
                      </p>
                      <a
                        href={FIREBASE_AUTH_PROVIDERS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Buka Pengaturan Sign-in Firebase Console</span>
                      </a>
                    </div>
                  )}
                  {resetFeedback.ok && (resetFeedback.email || resetFeedback.token) && (
                    <div className="p-2.5 rounded bg-white border border-emerald-200 flex flex-wrap items-center justify-between gap-2 font-mono">
                      <div className="space-y-0.5">
                        {resetFeedback.username && (
                          <p>
                            ID / Username: <strong>{resetFeedback.username}</strong>
                          </p>
                        )}
                        {resetFeedback.email && (
                          <p>
                            Email Login: <strong>{resetFeedback.email}</strong>
                          </p>
                        )}
                        {resetFeedback.password && (
                          <p>
                            Password Baru: <strong>{resetFeedback.password}</strong>
                          </p>
                        )}
                        {resetFeedback.token && (
                          <p>
                            Token Masuk: <strong>{resetFeedback.token}</strong>
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            [
                              resetFeedback.username ? `ID / Username: ${resetFeedback.username}` : '',
                              resetFeedback.email ? `Email Login: ${resetFeedback.email}` : '',
                              resetFeedback.password ? `Password Baru: ${resetFeedback.password}` : '',
                              resetFeedback.token ? `Token Masuk: ${resetFeedback.token}` : '',
                            ]
                              .filter(Boolean)
                              .join('\n'),
                            'modal_result'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 border border-emerald-300 rounded text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        <span>
                          {copiedKey === 'modal_result' ? 'Tersalin' : 'Salin Kredensial'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={resettingUser}
                  onClick={() => void handleSendResetEmailFromModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Kirim Link Reset</span>
                </button>
                <button
                  type="button"
                  disabled={resettingUser || !resetTarget.emp}
                  onClick={() => void handleExecuteReset('update_token_only')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-blue-800 bg-blue-100 hover:bg-blue-200 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Simpan / Reset Token Saja</span>
                </button>
                <button
                  type="button"
                  disabled={resettingUser}
                  onClick={() => void handleExecuteReset('update_email_only')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Simpan ID / Email Saja</span>
                </button>
                <button
                  type="button"
                  disabled={resettingUser}
                  onClick={() => void handleExecuteReset('reset_username_and_password')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {resettingUser
                      ? 'Mereset Akun...'
                      : 'Reset ID, Password & Token'}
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
