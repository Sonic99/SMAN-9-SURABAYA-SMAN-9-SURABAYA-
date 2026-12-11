import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock,
  Upload,
  Users,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { EmployeeRecord, TokenRequest, UserProfile } from '../types/attendance';
import { FIREBASE_AUTH_PROVIDERS_URL } from '../lib/firebase';
import {
  buildTokenWhatsappMessage,
  buildTokenWhatsappUrl,
  DEFAULT_EMPLOYEE_EMAIL_DOMAIN,
  DEFAULT_WORKCODE,
  extractUsernameFromEmail,
  formatCountdownSeconds,
  generateEmployeeIdEmail,
  generateEmployeeLoginToken,
  normalizeEmployeeIdUsername,
  normalizeLoginToken,
  TOKEN_KEEP_DURATION_MS,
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
    targetEmployeeId: string,
    tokenAsPassword: string
  ) => Promise<{ ok: boolean; email: string; error?: string; code?: string }>;
  onBatchAssignEmailsOnly: (
    updates: Array<{ id: string; email: string }>
  ) => Promise<{ updated: number }>;
  onToggleEmployeeLoginEnabled: (
    emp: EmployeeRecord | null,
    linkedUser: UserProfile | null,
    enable: boolean,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onBulkToggleLoginEnabled: (
    rows: Array<{ emp: EmployeeRecord | null; user: UserProfile | null }>,
    enable: boolean,
    reason?: string
  ) => Promise<{ updated: number }>;
  onAdminResetEmployeeCredentials: (
    emp: EmployeeRecord | null,
    linkedUser: UserProfile | null,
    options: {
      mode: 'update_id_only' | 'reset_id_and_token' | 'revoke_and_disable';
      newEmployeeId: string;
      newToken?: string;
      disabledReason?: string;
      domain?: string;
    }
  ) => Promise<{ ok: boolean; email: string; uid?: string; error?: string; code?: string }>;
  tokenRequests: TokenRequest[];
  schoolName: string;
  publicWebUrl: string;
  onFulfillTokenRequest: (
    req: TokenRequest,
    customToken: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRejectTokenRequest: (req: TokenRequest) => Promise<void>;
  onDeleteTokenRequest: (reqId: string) => Promise<void>;
  onUpdateEmployeePhone: (
    empId: string,
    phone: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onClearAdminVisibleToken: (empId: string) => Promise<void>;
}

interface UnifiedEmployeeUserRow {
  key: string;
  emp: EmployeeRecord | null;
  user: UserProfile | null;
  name: string;
  nip: string;
  unit: string;
  email: string;
  phone: string;
  username: string;
  uid: string;
  role: 'admin' | 'staff';
  statusType: 'id_token_active' | 'disabled' | 'admin_account' | 'unprovisioned';
  loginEnabled: boolean;
  disabledReason: string;
  tokenVersion: number;
  homeLocked: boolean;
  tokenRequired: boolean;
  hasTokenHash: boolean;
  adminVisibleToken: string;
  adminTokenExpiresAt: number;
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
  schoolName,
  publicWebUrl,
  onAddOrUpdateEmployee,
  onBatchUploadEmployees,
  onToggleSecureEmployee,
  onSecureAllEmployees,
  onDeleteEmployee,
  onProvisionEmployeeAccount,
  onBatchAssignEmailsOnly,
  onToggleEmployeeLoginEnabled,
  onBulkToggleLoginEnabled,
  onAdminResetEmployeeCredentials,
  tokenRequests,
  onFulfillTokenRequest,
  onRejectTokenRequest,
  onDeleteTokenRequest,
  onUpdateEmployeePhone,
  onClearAdminVisibleToken,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subTab, setSubTab] = useState<'master' | 'users'>('master');
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<
    'all' | 'id_token_active' | 'disabled' | 'admin_account' | 'unprovisioned'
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
  const [phone, setPhone] = useState('');
  const [workcode, setWorkcode] = useState(defaultWorkcode || DEFAULT_WORKCODE);
  const [homeAddress, setHomeAddress] = useState('');
  const [homeLat, setHomeLat] = useState('');
  const [homeLng, setHomeLng] = useState('');
  const [homeLocked, setHomeLocked] = useState(false);
  const [addAutoAccount, setAddAutoAccount] = useState(true);
  const [addLoginToken, setAddLoginToken] = useState(() => generateEmployeeLoginToken());
  const [showAddToken, setShowAddToken] = useState(true);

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
  const [editPhone, setEditPhone] = useState('');
  const [editWorkcode, setEditWorkcode] = useState(DEFAULT_WORKCODE);
  const [editHomeAddress, setEditHomeAddress] = useState('');
  const [editHomeLat, setEditHomeLat] = useState('0');
  const [editHomeLng, setEditHomeLng] = useState('0');
  const [editHomeLocked, setEditHomeLocked] = useState(false);
  const [editIsSecured, setEditIsSecured] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editAccountToken, setEditAccountToken] = useState(() => generateEmployeeLoginToken());
  const [showEditToken, setShowEditToken] = useState(true);
  const [provisioningSingle, setProvisioningSingle] = useState(false);
  const [singleCredFeedback, setSingleCredFeedback] = useState<{
    ok: boolean;
    message: string;
    usernameId?: string;
    token?: string;
    phone?: string;
    expiresAt?: number;
    providerDisabled?: boolean;
  } | null>(null);

  // Batch ID Pegawai & Token Provisioning Modal
  const [showBatchProvisionModal, setShowBatchProvisionModal] = useState(false);
  const [emailDomain] = useState(DEFAULT_EMPLOYEE_EMAIL_DOMAIN);
  const [batchProvisioning, setBatchProvisioning] = useState(false);
  const [batchProviderDisabled, setBatchProviderDisabled] = useState(false);
  const [assigningIdsOnly, setAssigningIdsOnly] = useState(false);
  const [batchIdOnlyMsg, setBatchIdOnlyMsg] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [batchTokensExpiresAt, setBatchTokensExpiresAt] = useState<number>(0);
  const [provisionedResults, setProvisionedResults] = useState<
    Array<{
      nip: string;
      name: string;
      phone: string;
      usernameId: string;
      token: string;
      status: 'Berhasil' | 'Gagal';
      note?: string;
    }>
  >([]);

  // Reset ID Pegawai & Token Modal State
  const [resetTarget, setResetTarget] = useState<UnifiedEmployeeUserRow | null>(null);
  const [resetEmployeeIdInput, setResetEmployeeIdInput] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState(() => generateEmployeeLoginToken());
  const [resetDisabledReason, setResetDisabledReason] = useState('');
  const [showResetToken, setShowResetToken] = useState(true);
  const [resettingUser, setResettingUser] = useState(false);
  const [togglingRowKey, setTogglingRowKey] = useState<string | null>(null);
  const [bulkToggling, setBulkToggling] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    ok: boolean;
    message: string;
    usernameId?: string;
    token?: string;
    phone?: string;
    expiresAt?: number;
    providerDisabled?: boolean;
  } | null>(null);

  // Live 3-Minute Token Keep Countdown & WhatsApp Drafts
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [waPhoneDrafts, setWaPhoneDrafts] = useState<Record<string, string>>({});
  const [savingWaEmpId, setSavingWaEmpId] = useState<string | null>(null);

  // Antrean Permintaan Token Otomatis dari Pegawai
  const [requestTokenDrafts, setRequestTokenDrafts] = useState<Record<string, string>>({});
  const [processingTokenReqId, setProcessingTokenReqId] = useState<string | null>(null);
  const [tokenReqError, setTokenReqError] = useState<Record<string, string>>({});
  const [tokenReqNotice, setTokenReqNotice] = useState<string | null>(null);

  const sortedTokenRequests = useMemo(() => {
    const rank = (s: TokenRequest['status']) =>
      s === 'pending' ? 0 : s === 'fulfilled' ? 1 : s === 'claimed' ? 2 : 3;
    const toMs = (val: unknown): number => {
      if (!val) return 0;
      if (typeof val === 'number') return val;
      if (typeof val === 'string') return Date.parse(val) || 0;
      if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
        return (val as { toMillis: () => number }).toMillis();
      }
      return 0;
    };
    return [...tokenRequests].sort((a, b) => {
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return toMs(b.updatedAt ?? b.createdAt) - toMs(a.updatedAt ?? a.createdAt);
    });
  }, [tokenRequests]);

  const pendingTokenReqCount = useMemo(
    () => tokenRequests.filter((r) => r.status === 'pending').length,
    [tokenRequests]
  );

  const getTokenDraft = (reqId: string) => {
    const existing = requestTokenDrafts[reqId];
    if (typeof existing === 'string') return existing;
    return '';
  };

  const handleRandomizeRequestToken = (reqId: string) => {
    const fresh = generateEmployeeLoginToken();
    setRequestTokenDrafts((prev) => ({ ...prev, [reqId]: fresh }));
    setTokenReqError((prev) => {
      const next = { ...prev };
      delete next[reqId];
      return next;
    });
  };

  const handleFulfillRequestClick = async (req: TokenRequest) => {
    const rawDraft = getTokenDraft(req.id).trim();
    const tokenToApply = normalizeLoginToken(rawDraft || generateEmployeeLoginToken());
    if (tokenToApply.length < 6) {
      setTokenReqError((prev) => ({
        ...prev,
        [req.id]: 'Token minimal 6 karakter sebelum ditempelkan ke akun pegawai.',
      }));
      return;
    }

    setRequestTokenDrafts((prev) => ({ ...prev, [req.id]: tokenToApply }));
    setProcessingTokenReqId(req.id);
    setTokenReqError((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });
    setTokenReqNotice(null);

    try {
      const res = await onFulfillTokenRequest(req, tokenToApply);
      if (!res.ok) {
        setTokenReqError((prev) => ({
          ...prev,
          [req.id]: res.error || 'Gagal menempelkan token baru.',
        }));
      } else {
        setTokenReqNotice(
          `Token baru (${tokenToApply}) berhasil ditempelkan untuk ID ${req.employeeId} (ditampilkan 3 menit di menu Admin & siap kirim WA). Layar pegawai otomatis login.`
        );
      }
    } finally {
      setProcessingTokenReqId(null);
    }
  };

  const activeKeepEmployees = useMemo(() => {
    return employees
      .filter(
        (e) =>
          Boolean(e.adminVisibleToken && e.adminVisibleToken.trim().length > 0) &&
          typeof e.adminTokenExpiresAt === 'number' &&
          e.adminTokenExpiresAt > nowMs
      )
      .sort((a, b) => (b.adminTokenExpiresAt ?? 0) - (a.adminTokenExpiresAt ?? 0));
  }, [employees, nowMs]);

  const hasAnyActiveKeepTimer =
    activeKeepEmployees.length > 0 ||
    Boolean(singleCredFeedback?.expiresAt && singleCredFeedback.expiresAt > nowMs) ||
    Boolean(resetFeedback?.expiresAt && resetFeedback.expiresAt > nowMs) ||
    batchTokensExpiresAt > nowMs;

  useEffect(() => {
    if (!hasAnyActiveKeepTimer) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [hasAnyActiveKeepTimer]);

  const getEmployeePhoneDraft = (empId: string, savedPhone?: string) => {
    if (Object.prototype.hasOwnProperty.call(waPhoneDrafts, empId)) {
      return waPhoneDrafts[empId];
    }
    return savedPhone || '';
  };

  const handleSaveInlineWaPhone = async (empId: string, savedPhone?: string) => {
    const nextPhone = getEmployeePhoneDraft(empId, savedPhone).trim();
    setSavingWaEmpId(empId);
    try {
      const res = await onUpdateEmployeePhone(empId, nextPhone);
      if (res.ok) {
        setFeedback(
          nextPhone
            ? `Nomor WhatsApp (${nextPhone}) berhasil disimpan.`
            : 'Nomor WhatsApp dikosongkan.'
        );
      } else if (res.error) {
        setFeedback(res.error);
      }
    } finally {
      setSavingWaEmpId(null);
    }
  };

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
      const role: 'admin' | 'staff' = matchedUser?.role === 'admin' ? 'admin' : 'staff';
      const loginEnabled =
        role === 'admin' ? true : (emp.loginEnabled ?? matchedUser?.loginEnabled ?? true);
      const disabledReason = emp.disabledReason || '';
      const tokenVersion = Math.max(0, emp.tokenVersion ?? matchedUser?.tokenVersion ?? 0);
      const statusType: UnifiedEmployeeUserRow['statusType'] =
        role === 'admin'
          ? 'admin_account'
          : !loginEnabled
          ? 'disabled'
          : emp.accountProvisioned
          ? 'id_token_active'
          : 'unprovisioned';
      const safeFallbackEmailUser =
        activeEmail && !activeEmail.startsWith('id.') ? extractUsernameFromEmail(activeEmail) : '';
      const idUsername = normalizeEmployeeIdUsername(emp.nip) || safeFallbackEmailUser;
      const empExpiresAt = typeof emp.adminTokenExpiresAt === 'number' ? emp.adminTokenExpiresAt : 0;

      rows.push({
        key: `emp_${emp.id}`,
        emp,
        user: matchedUser,
        name: emp.name || matchedUser?.name || '-',
        nip: emp.nip || matchedUser?.nip || '-',
        unit: emp.jabatan || matchedUser?.unit || '-',
        email: activeEmail,
        phone: emp.phone || '',
        username: idUsername,
        uid: emp.authUid || matchedUser?.uid || '',
        role,
        statusType,
        loginEnabled,
        disabledReason,
        tokenVersion,
        homeLocked: Boolean(matchedUser?.homeLocked ?? emp.homeLocked),
        tokenRequired: Boolean(emp.tokenRequired),
        hasTokenHash: Boolean(emp.loginTokenHash),
        adminVisibleToken: emp.adminVisibleToken || '',
        adminTokenExpiresAt: empExpiresAt,
      });
    }

    for (const u of allUsers) {
      if (matchedUserUids.has(u.uid)) continue;
      const loginEnabled = u.role === 'admin' ? true : (u.loginEnabled ?? true);
      const safeFallbackEmailUser =
        u.email && !u.email.startsWith('id.') ? extractUsernameFromEmail(u.email) : '';
      rows.push({
        key: `user_${u.uid}`,
        emp: null,
        user: u,
        name: u.name || '-',
        nip: u.nip || '-',
        unit: u.unit || '-',
        email: u.email || '',
        phone: '',
        username: normalizeEmployeeIdUsername(u.nip || '') || safeFallbackEmailUser,
        uid: u.uid,
        role: u.role,
        statusType:
          u.role === 'admin' ? 'admin_account' : !loginEnabled ? 'disabled' : 'unprovisioned',
        loginEnabled,
        disabledReason: '',
        tokenVersion: Math.max(0, u.tokenVersion ?? 0),
        homeLocked: Boolean(u.homeLocked),
        tokenRequired: false,
        hasTokenHash: false,
        adminVisibleToken: '',
        adminTokenExpiresAt: 0,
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
        phone: '081234567890',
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
        phone: '081398765432',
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
                phone: String(item.phone || '').trim().slice(0, 30),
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
          const iPhone = colIdx(['wa', 'whatsapp', 'hp', 'telp', 'telepon', 'phone']);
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
              phone: (iPhone >= 0 ? row[iPhone] : '').trim().slice(0, 30),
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
      email.trim() || generateEmployeeIdEmail(cleanNip, existingEmailsList, emailDomain);

    const empPayload: EmployeeRecord = {
      id,
      nip: cleanNip,
      name: name.trim().slice(0, 100),
      jabatan: jabatan.trim().slice(0, 80) || 'Guru / Staf',
      golongan: golongan.trim().slice(0, 40) || '-',
      email: finalEmail.slice(0, 160),
      phone: phone.trim().slice(0, 30),
      workcode: workcode.trim().slice(0, 80) || DEFAULT_WORKCODE,
      homeAddress: homeAddress.trim().slice(0, 260),
      homeLat: safeLat,
      homeLng: safeLng,
      homeLocked: homeLocked && (safeLat !== 0 || safeLng !== 0),
      isSecured: true,
    };

    await onAddOrUpdateEmployee(empPayload);

    let extraMsg = '';
    const tokenToSet = normalizeLoginToken(addLoginToken);
    if (addAutoAccount && tokenToSet.length >= 6) {
      const provRes = await onProvisionEmployeeAccount(empPayload, cleanNip, tokenToSet);
      if (provRes.ok) {
        extraMsg = ` Akun login aktif — Username (ID Pegawai): ${normalizeEmployeeIdUsername(cleanNip)} · Password (Token): ${tokenToSet} (tampil 3 menit di menu Admin & siap kirim WA)`;
      } else {
        extraMsg = ` Catatan akun login: ${provRes.error}`;
      }
    }

    setNip('');
    setName('');
    setJabatan('');
    setGolongan('');
    setEmail('');
    setPhone('');
    setHomeAddress('');
    setHomeLat('');
    setHomeLng('');
    setHomeLocked(false);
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
    setEditPhone(emp.phone || '');
    setEditWorkcode(emp.workcode || defaultWorkcode || DEFAULT_WORKCODE);
    setEditHomeAddress(emp.homeAddress || '');
    setEditHomeLat(String(emp.homeLat ?? 0));
    setEditHomeLng(String(emp.homeLng ?? 0));
    setEditHomeLocked(Boolean(emp.homeLocked));
    setEditIsSecured(Boolean(emp.isSecured));
    setEditAccountToken(generateEmployeeLoginToken());
    setSingleCredFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !isAdmin) return;
    const cleanNip = editNip.trim().slice(0, 40);
    const cleanName = editName.trim().slice(0, 100);
    if (cleanNip.length < 1 || cleanName.length < 2) {
      setFeedback('ID Pegawai / NIP wajib diisi dan Nama Lengkap minimal 2 karakter.');
      return;
    }
    const latNum = parseFloat(editHomeLat);
    const lngNum = parseFloat(editHomeLng);
    const safeLat = Number.isFinite(latNum) ? Math.max(-90, Math.min(90, latNum)) : 0;
    const safeLng = Number.isFinite(lngNum) ? Math.max(-180, Math.min(180, lngNum)) : 0;

    const existingAlias = editEmail.trim().slice(0, 160);
    const internalEmail =
      editTarget.accountProvisioned && existingAlias.includes('@')
        ? existingAlias
        : generateEmployeeIdEmail(cleanNip, undefined, emailDomain) || existingAlias;

    const updatedPayload: Omit<EmployeeRecord, 'createdAt' | 'updatedAt'> = {
      id: editTarget.id,
      nip: cleanNip,
      name: cleanName,
      jabatan: editJabatan.trim().slice(0, 80) || 'Guru / Staf',
      golongan: editGolongan.trim().slice(0, 40) || '-',
      email: internalEmail,
      phone: editPhone.trim().slice(0, 30),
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

    const targetEmployeeId = (editNip || existingEmp.nip).trim();
    if (!targetEmployeeId || targetEmployeeId.includes('@')) {
      setSingleCredFeedback({
        ok: false,
        message: 'Username wajib berupa ID Pegawai (NIP) tanpa tanda @.',
      });
      return;
    }

    const tokenVal = normalizeLoginToken(editAccountToken);
    if (tokenVal.length < 6) {
      setSingleCredFeedback({
        ok: false,
        message: 'Password (Token) minimal 6 karakter.',
      });
      return;
    }

    setProvisioningSingle(true);
    setSingleCredFeedback(null);
    try {
      const mergedEmp: EmployeeRecord = {
        ...existingEmp,
        nip: targetEmployeeId,
        name: editName.trim() || existingEmp.name,
        jabatan: editJabatan.trim() || existingEmp.jabatan,
        workcode: editWorkcode.trim() || existingEmp.workcode,
        homeAddress: editHomeAddress.trim(),
        homeLat: parseFloat(editHomeLat) || 0,
        homeLng: parseFloat(editHomeLng) || 0,
        homeLocked: editHomeLocked,
      };
      const res = await onProvisionEmployeeAccount(mergedEmp, targetEmployeeId, tokenVal);
      if (res.ok) {
        setEditEmail(res.email);
        setEditTarget((prev) =>
          prev ? { ...prev, accountProvisioned: true } : prev
        );
        setSingleCredFeedback({
          ok: true,
          message: 'Akun masuk (ID Pegawai & Token) berhasil dibuat oleh Admin.',
          usernameId: normalizeEmployeeIdUsername(targetEmployeeId),
          token: tokenVal,
          phone: editPhone.trim() || existingEmp.phone || '',
          expiresAt: Date.now() + TOKEN_KEEP_DURATION_MS,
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

  const handleBatchAssignIdsOnlyClick = async () => {
    if (!isAdmin) return;
    const missingEmployees = employees.filter((e) => !e.email || !e.email.includes('@'));
    if (missingEmployees.length === 0) {
      setBatchIdOnlyMsg('Semua pegawai di database sudah memiliki Username ID Pegawai.');
      return;
    }

    setAssigningIdsOnly(true);
    setBatchIdOnlyMsg(null);
    try {
      const usedEmails = new Set<string>(existingEmailsList.map((e) => e.toLowerCase()));
      const updates = missingEmployees.map((emp) => {
        const assigned = generateEmployeeIdEmail(emp.nip, usedEmails, emailDomain);
        usedEmails.add(assigned);
        return { id: emp.id, email: assigned };
      });
      const res = await onBatchAssignEmailsOnly(updates);
      setBatchIdOnlyMsg(
        `${res.updated} pemetaan Username ID Pegawai berhasil disimpan ke database.`
      );
    } finally {
      setAssigningIdsOnly(false);
    }
  };

  const handleBatchProvisionAccounts = async () => {
    if (!isAdmin || unprovisionedEmployees.length === 0) return;

    setBatchProvisioning(true);
    setBatchProviderDisabled(false);
    setBatchIdOnlyMsg(null);
    setProvisionedResults([]);
    setBatchTokensExpiresAt(0);
    setBatchProgress({ done: 0, total: unprovisionedEmployees.length });

    const results: Array<{
      nip: string;
      name: string;
      phone: string;
      usernameId: string;
      token: string;
      status: 'Berhasil' | 'Gagal';
      note?: string;
    }> = [];

    for (let i = 0; i < unprovisionedEmployees.length; i++) {
      const emp = unprovisionedEmployees[i];
      const empToken = generateEmployeeLoginToken();
      const usernameId = normalizeEmployeeIdUsername(emp.nip) || emp.nip;

      const res = await onProvisionEmployeeAccount(emp, emp.nip, empToken);
      results.push({
        nip: emp.nip,
        name: emp.name,
        phone: emp.phone || '',
        usernameId,
        token: empToken,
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
    if (results.some((r) => r.status === 'Berhasil')) {
      setBatchTokensExpiresAt(Date.now() + TOKEN_KEEP_DURATION_MS);
    }
    setBatchProvisioning(false);
  };

  const openResetModal = (row: UnifiedEmployeeUserRow) => {
    setResetTarget(row);
    setResetEmployeeIdInput(
      row.nip && row.nip !== '-' ? row.nip : row.username || ''
    );
    setResetTokenInput(generateEmployeeLoginToken());
    setResetDisabledReason(row.disabledReason || '');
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

  const handleToggleRowLogin = async (row: UnifiedEmployeeUserRow, enable: boolean) => {
    if (!isAdmin || row.role === 'admin') return;
    setTogglingRowKey(row.key);
    try {
      const reason = enable ? '' : 'Dinonaktifkan oleh Admin Kepegawaian';
      const res = await onToggleEmployeeLoginEnabled(row.emp, row.user, enable, reason);
      if (!res.ok && res.error) {
        setFeedback(res.error);
      } else if (resetTarget?.key === row.key) {
        setResetTarget((prev) =>
          prev
            ? {
                ...prev,
                loginEnabled: enable,
                disabledReason: reason,
                statusType: !enable
                  ? 'disabled'
                  : prev.emp?.accountProvisioned
                  ? 'id_token_active'
                  : 'unprovisioned',
              }
            : prev
        );
      }
    } finally {
      setTogglingRowKey(null);
    }
  };

  const handleBulkToggleAllStaff = async (enable: boolean) => {
    if (!isAdmin) return;
    const targets = unifiedUsers.filter(
      (u) => u.role !== 'admin' && u.loginEnabled !== enable
    );
    if (targets.length === 0) return;
    setBulkToggling(true);
    try {
      const res = await onBulkToggleLoginEnabled(
        targets.map((t) => ({ emp: t.emp, user: t.user })),
        enable,
        enable ? '' : 'Dinonaktifkan massal oleh Admin Kepegawaian'
      );
      setFeedback(
        enable
          ? `${res.updated} akun pegawai berhasil DIAKTIFKAN kembali.`
          : `${res.updated} akun pegawai berhasil DINONAKTIFKAN.`
      );
    } finally {
      setBulkToggling(false);
    }
  };

  const handleExecuteReset = async (
    mode: 'update_id_only' | 'reset_id_and_token' | 'revoke_and_disable'
  ) => {
    if (!resetTarget || !isAdmin) return;
    const rawId = resetEmployeeIdInput.trim();
    if (!rawId) {
      setResetFeedback({
        ok: false,
        message: 'Username (ID Pegawai / NIP) wajib diisi.',
      });
      return;
    }
    if (rawId.includes('@')) {
      setResetFeedback({
        ok: false,
        message: 'Masuk lewat email telah dihapus. Masukkan ID Pegawai (NIP) tanpa tanda @.',
      });
      return;
    }

    const cleanToken = normalizeLoginToken(resetTokenInput);
    if (mode === 'reset_id_and_token' && cleanToken.length < 6) {
      setResetFeedback({
        ok: false,
        message: 'Password (Token) baru minimal 6 karakter.',
      });
      return;
    }

    setResettingUser(true);
    setResetFeedback(null);
    try {
      const res = await onAdminResetEmployeeCredentials(resetTarget.emp, resetTarget.user, {
        mode,
        newEmployeeId: rawId,
        newToken: cleanToken,
        disabledReason: resetDisabledReason.trim(),
        domain: emailDomain,
      });

      if (res.ok) {
        const nextUsername = normalizeEmployeeIdUsername(rawId);
        const nextVersion =
          mode === 'reset_id_and_token'
            ? Math.max(1, resetTarget.tokenVersion + 1)
            : resetTarget.tokenVersion;
        const appliedReason =
          mode === 'revoke_and_disable'
            ? resetDisabledReason.trim() || 'Akses dicabut & dinonaktifkan oleh Admin'
            : mode === 'reset_id_and_token'
            ? ''
            : resetTarget.disabledReason;

        setResetTarget((prev) =>
          prev
            ? {
                ...prev,
                nip: rawId,
                email: res.email || prev.email,
                username: nextUsername,
                uid: mode === 'revoke_and_disable' ? '' : res.uid || prev.uid,
                loginEnabled:
                  mode === 'revoke_and_disable'
                    ? false
                    : mode === 'reset_id_and_token'
                    ? true
                    : prev.loginEnabled,
                disabledReason: appliedReason,
                tokenVersion: nextVersion,
                statusType:
                  mode === 'revoke_and_disable'
                    ? 'disabled'
                    : mode === 'reset_id_and_token'
                    ? 'id_token_active'
                    : prev.statusType,
                tokenRequired:
                  mode === 'revoke_and_disable'
                    ? false
                    : mode === 'reset_id_and_token'
                    ? true
                    : prev.tokenRequired,
                hasTokenHash:
                  mode === 'revoke_and_disable'
                    ? false
                    : mode === 'reset_id_and_token'
                    ? true
                    : prev.hasTokenHash,
              }
            : prev
        );

        if (mode === 'reset_id_and_token') {
          setResetDisabledReason('');
          setResetFeedback({
            ok: true,
            message:
              'Token baru berhasil diterbitkan pada ID Pegawai yang sama. Sesi lama telah dicabut dan token aktif ditampilkan 3 menit untuk dikirim via WhatsApp.',
            usernameId: nextUsername,
            token: cleanToken,
            phone: resetTarget.phone || resetTarget.emp?.phone || '',
            expiresAt: Date.now() + TOKEN_KEEP_DURATION_MS,
          });
        } else if (mode === 'revoke_and_disable') {
          setResetFeedback({
            ok: true,
            message:
              'Akses masuk pegawai berhasil DICABUT dan DINONAKTIFKAN. Pegawai tidak dapat masuk sebelum diaktifkan/reset ulang oleh Admin.',
          });
        } else {
          setResetFeedback({
            ok: true,
            message: 'Username (ID Pegawai) berhasil diperbarui di database & indeks login.',
            usernameId: nextUsername,
          });
        }
      } else {
        setResetFeedback({
          ok: false,
          message: res.error || 'Gagal memproses kontrol akses & reset pegawai.',
          providerDisabled:
            res.code === 'auth/operation-not-allowed' ||
            Boolean(res.error?.includes('Sign-in method')),
        });
      }
    } finally {
      setResettingUser(false);
    }
  };

  const handleDownloadProvisionedCsv = () => {
    if (provisionedResults.length === 0) return;
    const header = [
      'NIP / ID Pegawai',
      'Nama',
      'Username Login (ID Pegawai)',
      'Password (Token)',
      'Status',
      'Catatan',
    ];
    const lines = [
      header.join(','),
      ...provisionedResults.map((r) =>
        [r.nip, r.name, r.usernameId, r.token, r.status, r.note || '']
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',')
      ),
    ];
    const csv = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kredensial-id-token-pegawai-sman9-${new Date().toISOString().slice(0, 10)}.csv`;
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
                  setBatchIdOnlyMsg(null);
                  setShowBatchProvisionModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Buat Akun ID &amp; Token</span>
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
              User Pegawai &amp; Kontrol Masuk ({unifiedUsers.length})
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
              <label className="block font-medium text-slate-700 mb-1">
                Username Login (Otomatis dari ID Pegawai)
              </label>
              <input
                type="text"
                readOnly
                value={nip ? normalizeEmployeeIdUsername(nip) : 'Mengikuti NIP / ID Pegawai'}
                className="w-full px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-lg font-mono text-slate-600"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                No. WhatsApp / HP (Opsional, untuk kirim Token)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={30}
                placeholder="081234567890"
                className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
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
            <div>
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
                placeholder="-7.257475"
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
                placeholder="112.750175"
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
                  <span>Langsung buat akun masuk (Username: ID Pegawai &amp; Password: Token)</span>
                </label>
                {addAutoAccount && (
                  <div className="inline-flex items-center gap-1.5">
                    <div className="relative">
                      <input
                        type={showAddToken ? 'text' : 'password'}
                        value={addLoginToken}
                        onChange={(e) => setAddLoginToken(e.target.value.toUpperCase())}
                        minLength={6}
                        placeholder="Token min. 6 karakter"
                        className="pl-2.5 pr-7 py-1 bg-white border border-slate-200 rounded-lg font-mono uppercase text-xs w-44"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAddToken((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Lihat token"
                      >
                        {showAddToken ? (
                          <EyeOff className="w-3 h-3" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                      </button>
                    </div>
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

      {/* Token Aktif di Menu Admin (Keep 3 Menit & Kirim via WA) */}
      {activeKeepEmployees.length > 0 && (
        <div className="bg-white border border-emerald-300 rounded-xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-emerald-50/90 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <MessageCircle className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Token Pegawai Aktif di Menu Admin
                  <span className="ml-2 font-mono text-xs font-semibold text-emerald-800">
                    ({activeKeepEmployees.length} Token · Keep 3 Menit)
                  </span>
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Token pembaruan otomatis tampil di menu Admin selama 3 menit agar mudah
                  dikirimkan via WhatsApp ke pegawai terkait, lalu otomatis dibersihkan dari
                  tampilan &amp; database setelah waktu habis.
                </p>
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {activeKeepEmployees.map((emp) => {
              const expiresAt = emp.adminTokenExpiresAt ?? 0;
              const remainSec = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
              const usernameId = normalizeEmployeeIdUsername(emp.nip) || emp.nip;
              const draftPhone = getEmployeePhoneDraft(emp.id, emp.phone);
              const isPhoneDirty = draftPhone.trim() !== (emp.phone || '').trim();
              const activePhone = draftPhone.trim() || emp.phone || '';
              const waUrl = buildTokenWhatsappUrl({
                phone: activePhone,
                employeeName: emp.name,
                employeeId: usernameId,
                token: emp.adminVisibleToken || '',
                schoolName,
                appUrl: publicWebUrl,
              });
              const waMsg = buildTokenWhatsappMessage({
                employeeName: emp.name,
                employeeId: usernameId,
                token: emp.adminVisibleToken || '',
                schoolName,
                appUrl: publicWebUrl,
              });

              return (
                <div
                  key={emp.id}
                  className="px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{emp.name}</span>
                      {emp.jabatan && <span className="text-slate-500">· {emp.jabatan}</span>}
                      <span className="font-mono font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                        ID: {usernameId}
                      </span>
                      <span className="font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                        Token: {emp.adminVisibleToken}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded tabular-nums">
                        <Clock className="w-3 h-3" />
                        <span>{formatCountdownSeconds(remainSec)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="relative">
                      <Phone className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={draftPhone}
                        onChange={(e) =>
                          setWaPhoneDrafts((prev) => ({ ...prev, [emp.id]: e.target.value }))
                        }
                        placeholder="No. WA (08...)"
                        maxLength={30}
                        className="pl-7 pr-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg w-40 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                    </div>
                    {isPhoneDirty && (
                      <button
                        type="button"
                        disabled={savingWaEmpId === emp.id}
                        onClick={() => void handleSaveInlineWaPhone(emp.id, emp.phone)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {savingWaEmpId === emp.id ? 'Menyimpan...' : 'Simpan WA'}
                      </button>
                    )}
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Kirim via WA</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(waMsg, `wa_${emp.id}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedKey === `wa_${emp.id}` ? 'Tersalin' : 'Salin Pesan WA'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onClearAdminVisibleToken(emp.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Tutup</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Antrean Permintaan Token Pegawai (Tempelkan Token -> Otomatis Login) */}
      {sortedTokenRequests.length > 0 && (
        <div className="bg-white border border-amber-300 rounded-xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-amber-50/90 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Antrean Permintaan Token Pegawai
                  {pendingTokenReqCount > 0 && (
                    <span className="ml-2 font-mono text-xs font-semibold text-amber-800">
                      ({pendingTokenReqCount} Menunggu Token)
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Tempelkan token baru (atau klik Acak Token) lalu tekan{' '}
                  <strong>Tempelkan &amp; Aktifkan Login</strong>. Halaman login pegawai akan
                  otomatis terisi dan langsung masuk.
                </p>
              </div>
            </div>
          </div>

          {tokenReqNotice && (
            <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
              <span>{tokenReqNotice}</span>
              <button
                type="button"
                onClick={() => setTokenReqNotice(null)}
                className="text-emerald-700 hover:text-emerald-900"
                aria-label="Tutup notifikasi"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {sortedTokenRequests.map((req) => {
              const matchedEmp = employees.find(
                (e) =>
                  normalizeEmployeeIdUsername(e.nip) ===
                  normalizeEmployeeIdUsername(req.employeeId)
              );
              const draftToken = getTokenDraft(req.id);
              const errMsg = tokenReqError[req.id];
              const isBusy = processingTokenReqId === req.id;

              return (
                <div
                  key={req.id}
                  className={`px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                    req.status === 'pending' ? 'bg-amber-50/30' : 'bg-white'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900">
                        {matchedEmp ? matchedEmp.name : 'ID Pegawai'}
                      </span>
                      {matchedEmp?.jabatan && (
                        <span className="text-slate-500">· {matchedEmp.jabatan}</span>
                      )}
                      <span className="font-mono font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                        ID: {req.employeeId}
                      </span>
                      {req.status === 'pending' && (
                        <span className="text-[11px] font-semibold text-amber-800">
                          Menunggu Token Baru
                        </span>
                      )}
                      {req.status === 'fulfilled' && (
                        <span className="text-[11px] font-semibold text-blue-700">
                          Token Ditempelkan · Menunggu Auto-Login
                        </span>
                      )}
                      {req.status === 'claimed' && (
                        <span className="text-[11px] font-semibold text-emerald-700">
                          Sudah Login Otomatis
                        </span>
                      )}
                      {req.status === 'rejected' && (
                        <span className="text-[11px] font-semibold text-red-700">Ditolak Admin</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Alasan: <span className="text-slate-800">{req.reason || '-'}</span>
                      {req.reviewedBy && (
                        <span className="ml-2 text-slate-400">· Admin: {req.reviewedBy}</span>
                      )}
                    </p>
                    {errMsg && <p className="text-[11px] text-red-700 font-medium">{errMsg}</p>}
                  </div>

                  {req.status === 'pending' ? (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="text"
                        value={draftToken}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          setRequestTokenDrafts((prev) => ({ ...prev, [req.id]: val }));
                        }}
                        placeholder="Tempel token (atau klik Acak)"
                        maxLength={40}
                        className="px-3 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-amber-400"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRandomizeRequestToken(req.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Acak Token</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleFulfillRequestClick(req)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {isBusy ? 'Menempelkan...' : 'Tempelkan & Aktifkan Login'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onRejectTokenRequest(req)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {matchedEmp?.adminVisibleToken &&
                        (matchedEmp.adminTokenExpiresAt ?? 0) > nowMs && (
                          <>
                            <span className="font-mono text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded">
                              {matchedEmp.adminVisibleToken} ·{' '}
                              {formatCountdownSeconds(
                                Math.max(
                                  0,
                                  Math.ceil(((matchedEmp.adminTokenExpiresAt ?? 0) - nowMs) / 1000)
                                )
                              )}
                            </span>
                            <a
                              href={buildTokenWhatsappUrl({
                                phone: matchedEmp.phone,
                                employeeName: matchedEmp.name,
                                employeeId:
                                  normalizeEmployeeIdUsername(matchedEmp.nip) || req.employeeId,
                                token: matchedEmp.adminVisibleToken,
                                schoolName,
                                appUrl: publicWebUrl,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Kirim via WA</span>
                            </a>
                          </>
                        )}
                      <button
                        type="button"
                        onClick={() => void onDeleteTokenRequest(req.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Riwayat</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Directory View Switch: Master Pegawai OR User Pegawai & Kontrol Masuk */}
      {subTab === 'users' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Total User</p>
              <p className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {unifiedUsers.length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Login ID &amp; Token Aktif</p>
              <p className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'id_token_active').length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Dinonaktifkan Admin</p>
              <p className="text-xl font-bold text-red-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'disabled').length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Akun Admin Sekolah</p>
              <p className="text-xl font-bold text-blue-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'admin_account').length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-slate-500">Belum Aktivasi Token</p>
              <p className="text-xl font-bold text-amber-700 font-mono tabular-nums mt-1">
                {unifiedUsers.filter((u) => u.statusType === 'unprovisioned').length}
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                <div className="relative min-w-[220px] flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Cari nama, ID Pegawai / NIP, atau UID..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <select
                  value={userStatusFilter}
                  onChange={(e) =>
                    setUserStatusFilter(
                      e.target.value as
                        | 'all'
                        | 'id_token_active'
                        | 'disabled'
                        | 'admin_account'
                        | 'unprovisioned'
                    )
                  }
                  className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">Semua Status Akun</option>
                  <option value="id_token_active">ID Pegawai &amp; Token Aktif</option>
                  <option value="disabled">Dinonaktifkan Admin</option>
                  <option value="admin_account">Admin Sekolah</option>
                  <option value="unprovisioned">Belum Aktivasi Token</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {unifiedUsers.some((u) => u.role !== 'admin' && u.loginEnabled) && (
                  <button
                    type="button"
                    disabled={bulkToggling}
                    onClick={() => void handleBulkToggleAllStaff(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{bulkToggling ? 'Memproses...' : 'Nonaktifkan Semua Pegawai'}</span>
                  </button>
                )}
                {unifiedUsers.some((u) => u.role !== 'admin' && !u.loginEnabled) && (
                  <button
                    type="button"
                    disabled={bulkToggling}
                    onClick={() => void handleBulkToggleAllStaff(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{bulkToggling ? 'Memproses...' : 'Aktifkan Semua Pegawai'}</span>
                  </button>
                )}
              </div>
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
                      <th className="py-2.5 px-4">Pegawai &amp; Unit</th>
                      <th className="py-2.5 px-4">Username (ID Pegawai)</th>
                      <th className="py-2.5 px-4">Status Akses &amp; Token</th>
                      <th className="py-2.5 px-4">Titik WFH</th>
                      <th className="py-2.5 px-4 text-right">Kontrol &amp; Reset Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredUnifiedUsers.map((row) => (
                      <tr
                        key={row.key}
                        className={
                          row.statusType === 'disabled'
                            ? 'bg-red-50/40 hover:bg-red-50/70'
                            : 'hover:bg-slate-50/70'
                        }
                      >
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-900">
                            {row.name}
                            {row.role === 'admin' && (
                              <span className="ml-2 text-[11px] font-semibold text-blue-700">
                                (Admin)
                              </span>
                            )}
                          </p>
                          <p className="text-slate-500 text-[11px]">{row.unit}</p>
                          {row.phone && (
                            <p className="text-emerald-700 font-mono text-[11px] inline-flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3" />
                              <span>{row.phone}</span>
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {row.username && row.username !== '-' ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                  {row.username}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(
                                      `Username (ID Pegawai): ${row.username}`,
                                      row.key
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline whitespace-nowrap shrink-0"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>
                                    {copiedKey === row.key ? 'Tersalin' : 'Salin ID'}
                                  </span>
                                </button>
                              </div>
                              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                NIP/ID Asli: {row.nip}
                              </p>
                            </div>
                          ) : (
                            <span className="text-amber-700 font-medium">
                              ID Pegawai belum diset
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {row.statusType === 'id_token_active' && (
                            <p className="font-medium text-emerald-700">
                              Akses Aktif (ID &amp; Token)
                            </p>
                          )}
                          {row.statusType === 'disabled' && (
                            <div>
                              <p className="font-semibold text-red-700 inline-flex items-center gap-1">
                                <ShieldOff className="w-3.5 h-3.5" />
                                <span>Dinonaktifkan Admin</span>
                              </p>
                              {row.disabledReason && (
                                <p className="text-[10px] text-red-600 max-w-[200px] truncate">
                                  {row.disabledReason}
                                </p>
                              )}
                            </div>
                          )}
                          {row.statusType === 'admin_account' && (
                            <p className="font-medium text-blue-700">
                              Akun Admin Sekolah
                            </p>
                          )}
                          {row.statusType === 'unprovisioned' && (
                            <p className="font-medium text-amber-700">Belum Aktivasi Token</p>
                          )}
                          <p
                            className={`text-[11px] font-medium ${
                              row.hasTokenHash ? 'text-blue-700' : 'text-slate-400'
                            }`}
                          >
                            {row.hasTokenHash
                              ? `Token Terverifikasi${row.tokenVersion > 0 ? ` · v${row.tokenVersion}` : ''}`
                              : 'Token Belum Ditetapkan'}
                          </p>
                          <p className="text-[11px] font-mono text-slate-400">
                            {row.uid ? `UID: ${row.uid.slice(0, 12)}…` : 'UID belum terbuat'}
                          </p>
                          {row.adminVisibleToken && row.adminTokenExpiresAt > nowMs && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                {row.adminVisibleToken} ·{' '}
                                {formatCountdownSeconds(
                                  Math.max(0, Math.ceil((row.adminTokenExpiresAt - nowMs) / 1000))
                                )}
                              </span>
                              <a
                                href={buildTokenWhatsappUrl({
                                  phone: row.phone,
                                  employeeName: row.name,
                                  employeeId: row.username !== '-' ? row.username : row.nip,
                                  token: row.adminVisibleToken,
                                  schoolName,
                                  appUrl: publicWebUrl,
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap shrink-0"
                              >
                                <MessageCircle className="w-2.5 h-2.5" />
                                <span>Kirim WA</span>
                              </a>
                            </div>
                          )}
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
                          <div className="inline-flex items-center justify-end gap-2">
                            {row.role !== 'admin' && (
                              <button
                                type="button"
                                disabled={togglingRowKey === row.key}
                                onClick={() => void handleToggleRowLogin(row, !row.loginEnabled)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                                  row.loginEnabled
                                    ? 'text-red-700 bg-red-50 hover:bg-red-100 border-red-200'
                                    : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                }`}
                              >
                                {row.loginEnabled ? (
                                  <>
                                    <Ban className="w-3.5 h-3.5" />
                                    <span>
                                      {togglingRowKey === row.key ? '...' : 'Nonaktifkan'}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Power className="w-3.5 h-3.5" />
                                    <span>{togglingRowKey === row.key ? '...' : 'Aktifkan'}</span>
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openResetModal(row)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Kontrol &amp; Reset</span>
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
              placeholder="Cari ID Pegawai / NIP, nama, jabatan..."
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
                  <th className="py-2.5 px-4">ID Pegawai (NIP)</th>
                  <th className="py-2.5 px-4">Nama &amp; Status Login</th>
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
                      <p className="text-slate-500 font-mono text-[11px]">
                        Username: {normalizeEmployeeIdUsername(emp.nip) || '-'}
                        {emp.phone ? ` · WA: ${emp.phone}` : ''}
                        {emp.loginEnabled === false ? (
                          <span className="ml-2 font-sans text-red-700 font-semibold">
                            · Akses Dinonaktifkan
                          </span>
                        ) : (
                          emp.accountProvisioned && (
                            <span className="ml-2 font-sans text-emerald-700 font-medium">
                              · Login ID &amp; Token Aktif
                            </span>
                          )
                        )}
                      </p>
                      {emp.adminVisibleToken && (emp.adminTokenExpiresAt ?? 0) > nowMs && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            Token: {emp.adminVisibleToken} ·{' '}
                            {formatCountdownSeconds(
                              Math.max(0, Math.ceil(((emp.adminTokenExpiresAt ?? 0) - nowMs) / 1000))
                            )}
                          </span>
                          <a
                            href={buildTokenWhatsappUrl({
                              phone: emp.phone,
                              employeeName: emp.name,
                              employeeId: normalizeEmployeeIdUsername(emp.nip) || emp.nip,
                              token: emp.adminVisibleToken,
                              schoolName,
                              appUrl: publicWebUrl,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap shrink-0"
                          >
                            <MessageCircle className="w-2.5 h-2.5" />
                            <span>Kirim WA</span>
                          </a>
                        </div>
                      )}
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
                    Username Login (Otomatis ID Pegawai)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={normalizeEmployeeIdUsername(editNip) || '-'}
                    className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg font-mono text-slate-700"
                  />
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
                  <label className="block font-medium text-slate-700 mb-1">
                    No. WhatsApp / HP (untuk Kirim Token)
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="081234567890"
                    maxLength={30}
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
                      Akun Masuk Presensi (Username: ID Pegawai &amp; Password: Token)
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
                        type={showEditToken ? 'text' : 'password'}
                        value={editAccountToken}
                        onChange={(e) => setEditAccountToken(e.target.value.toUpperCase())}
                        placeholder="Token masuk sebagai password (min. 6 karakter)"
                        className="w-full pl-3 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg font-mono uppercase"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEditToken((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Lihat token"
                      >
                        {showEditToken ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditAccountToken(generateEmployeeLoginToken())}
                      className="inline-flex items-center justify-center gap-1 px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak Token</span>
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
                          ? 'Aktifkan Ulang ID & Token'
                          : 'Buat Akun ID & Token'}
                      </span>
                    </button>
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
                            <li>Kembali ke aplikasi ini dan klik ulang Buat Akun ID &amp; Token.</li>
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
                      {singleCredFeedback.ok && singleCredFeedback.usernameId && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {(singleCredFeedback.expiresAt ?? 0) > nowMs && singleCredFeedback.token ? (
                            <>
                              <div className="space-y-0.5 font-mono">
                                <p>
                                  Username (ID Pegawai):{' '}
                                  <strong>{singleCredFeedback.usernameId}</strong> · Password (Token):{' '}
                                  <strong>{singleCredFeedback.token}</strong>
                                </p>
                                <p className="text-[10px] text-amber-800 inline-flex items-center gap-1 font-semibold">
                                  <Clock className="w-3 h-3" />
                                  <span>
                                    Keep Admin:{' '}
                                    {formatCountdownSeconds(
                                      Math.max(
                                        0,
                                        Math.ceil(
                                          ((singleCredFeedback.expiresAt ?? 0) - nowMs) / 1000
                                        )
                                      )
                                    )}
                                  </span>
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <a
                                  href={buildTokenWhatsappUrl({
                                    phone: singleCredFeedback.phone || editPhone,
                                    employeeName: editName,
                                    employeeId: singleCredFeedback.usernameId,
                                    token: singleCredFeedback.token,
                                    schoolName,
                                    appUrl: publicWebUrl,
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded whitespace-nowrap shrink-0"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>Kirim via WA</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(
                                      buildTokenWhatsappMessage({
                                        employeeName: editName,
                                        employeeId: singleCredFeedback.usernameId || '',
                                        token: singleCredFeedback.token || '',
                                        schoolName,
                                        appUrl: publicWebUrl,
                                      }),
                                      'edit_wa_msg'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-emerald-300 rounded text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>
                                    {copiedKey === 'edit_wa_msg' ? 'Tersalin' : 'Salin Pesan WA'}
                                  </span>
                                </button>
                              </div>
                            </>
                          ) : (
                            <p className="text-[11px] text-slate-600">
                              Masa tampil token 3 menit sudah berakhir dan otomatis dibersihkan dari
                              tampilan Admin.
                            </p>
                          )}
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
                  Buat Akun Login (Username: ID Pegawai &amp; Password: Token)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Buatkan akses login memakai ID Pegawai (NIP) sebagai Username dan Token unik
                  (format S9-XXXX-XXXX) sebagai Password untuk {unprovisionedEmployees.length}{' '}
                  pegawai.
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
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1 text-slate-700">
                <p className="font-semibold text-slate-900">
                  Aturan Kredensial Login Pegawai (Tanpa Email):
                </p>
                <p>
                  • <strong>Username (Wajib):</strong> Menggunakan <strong>ID Pegawai (NIP)</strong>{' '}
                  masing-masing pegawai.
                </p>
                <p>
                  • <strong>Password:</strong> Sistem otomatis membuatkan{' '}
                  <strong>Token Unik</strong> (<span className="font-mono">S9-XXXX-XXXX</span>)
                  untuk setiap pegawai dan menyimpannya sebagai hash SHA-256 yang terverifikasi.
                </p>
              </div>

              {batchProviderDisabled && (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-950">
                        Provider Autentikasi Belum Aktif di Firebase Console
                      </p>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        Aktifkan metode <strong>Email/Password</strong> satu kali di Firebase
                        Console agar sistem autentikasi ID Pegawai &amp; Token dapat membuat akun
                        secara otomatis:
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
                      Kembali ke dialog ini lalu klik <strong>Buat Akun ID &amp; Token</strong>{' '}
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
                      disabled={assigningIdsOnly}
                      onClick={() => void handleBatchAssignIdsOnlyClick()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>
                        {assigningIdsOnly
                          ? 'Menyimpan ID...'
                          : 'Simpan Pemetaan ID Pegawai Saja'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {batchIdOnlyMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                  {batchIdOnlyMsg}
                </div>
              )}

              {batchProgress && !batchProviderDisabled && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 font-mono tabular-nums">
                  Memproses pembuatan akun: {batchProgress.done} / {batchProgress.total} pegawai...
                </div>
              )}

              {provisionedResults.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        Hasil Pembuatan Akun ({provisionedResults.filter((r) => r.status === 'Berhasil').length}/
                        {provisionedResults.length} berhasil)
                      </span>
                      {batchTokensExpiresAt > nowMs ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded tabular-nums">
                          <Clock className="w-3 h-3" />
                          <span>
                            Keep{' '}
                            {formatCountdownSeconds(
                              Math.max(0, Math.ceil((batchTokensExpiresAt - nowMs) / 1000))
                            )}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-500">
                          Tampilan token 3 menit berakhir
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadProvisionedCsv}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh Daftar ID &amp; Token (.csv)</span>
                    </button>
                  </div>
                  <div className="max-h-48 overflow-auto">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-1.5 px-3">Nama</th>
                          <th className="py-1.5 px-3">Username (ID Pegawai)</th>
                          <th className="py-1.5 px-3">Password (Token)</th>
                          <th className="py-1.5 px-3">Status</th>
                          <th className="py-1.5 px-3 text-right">WhatsApp</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {provisionedResults.map((r, i) => {
                          const isBatchTokenActive = batchTokensExpiresAt > nowMs;
                          return (
                            <tr key={`${r.nip}_${i}`}>
                              <td className="py-1.5 px-3 font-medium text-slate-900">{r.name}</td>
                              <td className="py-1.5 px-3 font-mono font-semibold text-slate-900 tabular-nums">
                                {r.usernameId}
                              </td>
                              <td className="py-1.5 px-3 font-mono text-blue-700 font-semibold">
                                {isBatchTokenActive ? (
                                  r.token
                                ) : (
                                  <span className="text-slate-400 font-sans font-normal">
                                    Kedaluwarsa (&gt;3 mnt)
                                  </span>
                                )}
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
                              <td className="py-1.5 px-3 text-right whitespace-nowrap">
                                {r.status === 'Berhasil' && isBatchTokenActive && r.token ? (
                                  <a
                                    href={buildTokenWhatsappUrl({
                                      phone: r.phone,
                                      employeeName: r.name,
                                      employeeId: r.usernameId,
                                      token: r.token,
                                      schoolName,
                                      appUrl: publicWebUrl,
                                    })}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>Kirim WA</span>
                                  </a>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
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
                  disabled={batchProvisioning || unprovisionedEmployees.length === 0}
                  onClick={() => void handleBatchProvisionAccounts()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>
                    {batchProvisioning
                      ? 'Membuat Akun...'
                      : `Generate Token & Buat Akun (${unprovisionedEmployees.length})`}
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
                  Kontrol Penuh Masuk &amp; Reset Admin
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Kelola status akses masuk, nonaktifkan sementara/permanen, atau terbitkan Token
                  baru pada ID Pegawai yang sama.
                </p>
              </div>
              <button
                type="button"
                disabled={resettingUser}
                onClick={() => setResetTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
                aria-label="Tutup modal kontrol reset"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs overflow-y-auto">
              {/* Current Account Identity */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{resetTarget.name}</p>
                    <p className="text-slate-500 text-[11px]">{resetTarget.unit}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {resetTarget.role !== 'admin' && (
                      <button
                        type="button"
                        disabled={togglingRowKey === resetTarget.key || resettingUser}
                        onClick={() =>
                          void handleToggleRowLogin(resetTarget, !resetTarget.loginEnabled)
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap shrink-0 disabled:opacity-50 ${
                          resetTarget.loginEnabled
                            ? 'text-red-700 bg-red-50 hover:bg-red-100 border-red-200'
                            : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                        }`}
                      >
                        {resetTarget.loginEnabled ? (
                          <>
                            <Ban className="w-3 h-3" />
                            <span>Nonaktifkan Sementara</span>
                          </>
                        ) : (
                          <>
                            <Power className="w-3 h-3" />
                            <span>Aktifkan Kembali</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          `Nama: ${resetTarget.name}\nUsername (ID Pegawai): ${resetTarget.username}`,
                          'modal_curr'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      <span>
                        {copiedKey === 'modal_curr' ? 'Tersalin' : 'Salin ID'}
                      </span>
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-[11px]">
                  <div>
                    <span className="text-slate-500">ID Pegawai Aktif:</span>
                    <p className="font-mono font-semibold text-slate-900 tabular-nums">
                      {resetTarget.username || '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Status Akses Masuk:</span>
                    <p
                      className={`font-semibold ${
                        resetTarget.loginEnabled ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {resetTarget.loginEnabled ? 'Aktif Diizinkan' : 'Dinonaktifkan Admin'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Status Token:</span>
                    <p
                      className={`font-semibold ${
                        resetTarget.hasTokenHash ? 'text-blue-700' : 'text-slate-500'
                      }`}
                    >
                      {resetTarget.hasTokenHash
                        ? `Aktif (v${Math.max(1, resetTarget.tokenVersion)})`
                        : 'Belum / Dicabut'}
                    </p>
                  </div>
                </div>
                {!resetTarget.loginEnabled && resetTarget.disabledReason && (
                  <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                    Alasan nonaktif: {resetTarget.disabledReason}
                  </p>
                )}
              </div>

              {/* Reset Form */}
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Username (ID Pegawai / NIP — Wajib)
                  </label>
                  <input
                    type="text"
                    value={resetEmployeeIdInput}
                    onChange={(e) => setResetEmployeeIdInput(e.target.value)}
                    placeholder="Masukkan ID Pegawai / NIP (tanpa @email)"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Reset Token tetap memakai ID Pegawai asli di atas tanpa akhiran tambahan,
                    sekaligus mencabut sesi lama dan menjaga riwayat presensi.
                  </p>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Password Baru (Token Pegawai, min. 6 karakter)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showResetToken ? 'text' : 'password'}
                        value={resetTokenInput}
                        onChange={(e) => setResetTokenInput(e.target.value.toUpperCase())}
                        placeholder="S9-XXXX-XXXX"
                        className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono uppercase"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetToken((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Lihat token baru"
                      >
                        {showResetToken ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setResetTokenInput(generateEmployeeLoginToken())}
                      className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Acak Token Baru</span>
                    </button>
                  </div>
                </div>

                {resetTarget.role !== 'admin' && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Catatan / Alasan Penonaktifan (Opsional saat mencabut akses)
                    </label>
                    <input
                      type="text"
                      value={resetDisabledReason}
                      onChange={(e) => setResetDisabledReason(e.target.value)}
                      maxLength={160}
                      placeholder="Contoh: Mutasi keluar, cuti panjang, atau sedang reset token"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                )}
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
                        Console terlebih dahulu agar sistem autentikasi ID &amp; Token aktif.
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
                  {resetFeedback.ok && resetFeedback.usernameId && (
                    <div className="p-2.5 rounded bg-white border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5 font-mono">
                        <p>
                          Username (ID Pegawai): <strong>{resetFeedback.usernameId}</strong>
                        </p>
                        {resetFeedback.token && (
                          (resetFeedback.expiresAt ?? 0) > nowMs ? (
                            <>
                              <p>
                                Password (Token): <strong>{resetFeedback.token}</strong>
                              </p>
                              <p className="text-[10px] text-amber-800 inline-flex items-center gap-1 font-semibold">
                                <Clock className="w-3 h-3" />
                                <span>
                                  Keep Admin:{' '}
                                  {formatCountdownSeconds(
                                    Math.max(
                                      0,
                                      Math.ceil(((resetFeedback.expiresAt ?? 0) - nowMs) / 1000)
                                    )
                                  )}
                                </span>
                              </p>
                            </>
                          ) : (
                            <p className="font-sans text-[11px] text-slate-500">
                              Masa tampil token 3 menit sudah berakhir dan otomatis dibersihkan.
                            </p>
                          )
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {resetFeedback.token && (resetFeedback.expiresAt ?? 0) > nowMs && (
                          <a
                            href={buildTokenWhatsappUrl({
                              phone: resetFeedback.phone || resetTarget.phone,
                              employeeName: resetTarget.name,
                              employeeId: resetFeedback.usernameId,
                              token: resetFeedback.token,
                              schoolName,
                              appUrl: publicWebUrl,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded whitespace-nowrap shrink-0"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>Kirim via WA</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText(
                              resetFeedback.token && (resetFeedback.expiresAt ?? 0) > nowMs
                                ? buildTokenWhatsappMessage({
                                    employeeName: resetTarget.name,
                                    employeeId: resetFeedback.usernameId || '',
                                    token: resetFeedback.token,
                                    schoolName,
                                    appUrl: publicWebUrl,
                                  })
                                : `Username (ID Pegawai): ${resetFeedback.usernameId}`,
                              'modal_result'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 border border-emerald-300 rounded text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          <span>
                            {copiedKey === 'modal_result'
                              ? 'Tersalin'
                              : resetFeedback.token && (resetFeedback.expiresAt ?? 0) > nowMs
                              ? 'Salin Pesan WA'
                              : 'Salin ID'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                {resetTarget.role !== 'admin' ? (
                  <button
                    type="button"
                    disabled={resettingUser}
                    onClick={() => void handleExecuteReset('revoke_and_disable')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    <span>Cabut &amp; Nonaktifkan Akses</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    Akun Admin sekolah tidak dapat dicabut.
                  </span>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={resettingUser}
                    onClick={() => void handleExecuteReset('update_id_only')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Simpan ID Saja</span>
                  </button>
                  <button
                    type="button"
                    disabled={resettingUser}
                    onClick={() => void handleExecuteReset('reset_id_and_token')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {resettingUser
                        ? 'Memproses Reset...'
                        : 'Reset Token & Aktifkan Akses'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
