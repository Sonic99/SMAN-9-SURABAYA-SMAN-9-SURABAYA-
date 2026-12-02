import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Home,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import {
  auth,
  clampStr,
  db,
  FIREBASE_AUTH_PROVIDERS_URL,
  googleProvider,
  handleFirestoreError,
  OperationType,
  provisionEmployeeEmailAuth,
  sendEmployeePasswordReset,
  signInWithEmailPassword,
} from './lib/firebase';
import {
  calculateDistanceMeters,
  DEFAULT_EMBLEM_PATH,
  DEFAULT_PUBLIC_WEB_URL,
  DEFAULT_SCHOOL_CONFIG,
  DEFAULT_WORKCODE,
  evaluateAttendanceSchedule,
  getExpectedDepartureLabel,
  getWibTimeParts,
  normalizeLoginToken,
  resolveLoginEmail,
  reverseGeocode,
  sha256Hex,
  SMAN9_SURABAYA,
  WFH_RADIUS_METERS,
} from './lib/geoAndSchedule';
import {
  AttendanceRecord,
  AttendanceType,
  BackupSnapshot,
  EmployeeRecord,
  GeoPositionState,
  SchoolConfig,
  UnlockRequest,
  UserProfile,
  WorkMode,
} from './types/attendance';
import { GeofenceRadar } from './components/GeofenceRadar';
import { CameraGeotagCapture } from './components/CameraGeotagCapture';
import { RepositoryView } from './components/RepositoryView';
import { WfhProfilePanel } from './components/WfhProfilePanel';
import { EmployeeDbPanel } from './components/EmployeeDbPanel';
import { KopAndBackupPanel } from './components/KopAndBackupPanel';

type NavTab = 'presensi' | 'repositori' | 'pegawai' | 'kop_backup' | 'profil';

const ADMIN_EMAIL = 'smanixsurabaya@gmail.com';

function sortRecordsDesc(list: AttendanceRecord[]): AttendanceRecord[] {
  return [...list].sort((a, b) => {
    const keyA = `${a.dateKey}T${a.timeWib}`;
    const keyB = `${b.dateKey}T${b.timeWib}`;
    return keyB.localeCompare(keyA);
  });
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authProviderDisabled, setAuthProviderDisabled] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginToken, setLoginToken] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [signingInEmail, setSigningInEmail] = useState(false);
  const isVerifyingLoginRef = useRef(false);

  const [activeNav, setActiveNav] = useState<NavTab>('presensi');
  const [workMode, setWorkMode] = useState<WorkMode>('WFO');
  const [attendanceType, setAttendanceType] = useState<AttendanceType>('datang');
  const [notes, setNotes] = useState('');

  // School Config (Kop & Workcode)
  const [schoolConfig, setSchoolConfig] = useState<Omit<SchoolConfig, 'updatedAt'>>(
    DEFAULT_SCHOOL_CONFIG
  );

  // Live WIB Clock
  const [nowDate, setNowDate] = useState(() => new Date());
  useEffect(() => {
    const interval = setInterval(() => setNowDate(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);
  const wibNow = useMemo(() => getWibTimeParts(nowDate), [nowDate]);
  const schedulePreview = useMemo(
    () => evaluateAttendanceSchedule(attendanceType, wibNow),
    [attendanceType, wibNow]
  );

  // Geolocation State
  const [geoState, setGeoState] = useState<GeoPositionState | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  // Firestore Collections State
  const [myRecords, setMyRecords] = useState<AttendanceRecord[]>([]);
  const [allRecords, setAllRecords] = useState<AttendanceRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [repoScope, setRepoScope] = useState<'mine' | 'all'>('mine');
  const [unlockRequests, setUnlockRequests] = useState<UnlockRequest[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const isAdmin =
    Boolean(authUser?.email && authUser.email === ADMIN_EMAIL) ||
    profile?.role === 'admin';

  const activeWorkcode =
    profile?.workcode || schoolConfig.workcode || DEFAULT_WORKCODE;

  const publicWebUrl = useMemo(() => {
    const configured = (schoolConfig.webUrl || '').trim();
    if (configured) return configured;
    if (typeof window !== 'undefined' && !window.location.hostname.includes('localhost')) {
      return `${window.location.origin}${window.location.pathname === '/' ? '' : window.location.pathname}`;
    }
    return DEFAULT_PUBLIC_WEB_URL;
  }, [schoolConfig.webUrl]);

  // Dynamic Canonical & OpenGraph URL sync for global search indexing
  useEffect(() => {
    const normalized = publicWebUrl.endsWith('/') ? publicWebUrl : `${publicWebUrl}/`;
    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalEl) {
      canonicalEl.href = normalized;
    }
    const ogUrlEl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (ogUrlEl) {
      ogUrlEl.content = normalized;
    }
  }, [publicWebUrl]);

  const handleCopyPublicUrl = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(publicWebUrl);
      setCopiedPublicUrl(true);
      setTimeout(() => setCopiedPublicUrl(false), 2500);
    } catch {
      setToastMsg({
        type: 'success',
        text: `Alamat web publik: ${publicWebUrl}`,
      });
    }
  }, [publicWebUrl]);

  // Auto-select Datang or Pulang based on WIB hour
  useEffect(() => {
    if (wibNow.hour >= 12) {
      setAttendanceType('pulang');
    } else {
      setAttendanceType('datang');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auth listener & User Profile Bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (isVerifyingLoginRef.current) {
        return;
      }
      setAuthUser(user);
      if (!user) {
        setProfile(null);
        setMyRecords([]);
        setAllRecords([]);
        setUnlockRequests([]);
        setAllUsers([]);
        setEmployees([]);
        setRecordsLoading(false);
        setAuthReady(true);
        return;
      }

      try {
        await user.getIdToken();
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          if (!user.emailVerified) {
            await signOut(auth);
            setAuthError(
              'Akun email ini belum didaftarkan oleh Admin e-Presensi SMAN 9 Surabaya. Hubungi Admin kepegawaian.'
            );
            return;
          }
          const initialRole = user.email === ADMIN_EMAIL ? 'admin' : 'staff';
          const newProfile: UserProfile = {
            uid: user.uid,
            name: clampStr(user.displayName || 'Pegawai SMAN 9 Surabaya', 100),
            email: clampStr(user.email || '', 160),
            nip: '',
            unit: initialRole === 'admin' ? 'Administrator Presensi' : 'Guru / Tenaga Kependidikan',
            workcode: DEFAULT_WORKCODE,
            role: initialRole,
            homeAddress: '',
            homeLat: 0,
            homeLng: 0,
            homeLocked: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, newProfile);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Live School Config (Kop & Workcode) Subscription
  useEffect(() => {
    if (!authReady || !authUser) return;
    const unsub = onSnapshot(
      doc(db, 'settings', 'schoolConfig'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as SchoolConfig;
          setSchoolConfig({
            id: data.id || 'schoolConfig',
            headerLine1: data.headerLine1 || DEFAULT_SCHOOL_CONFIG.headerLine1,
            headerLine2: data.headerLine2 || DEFAULT_SCHOOL_CONFIG.headerLine2,
            schoolName: data.schoolName || DEFAULT_SCHOOL_CONFIG.schoolName,
            schoolAddress: data.schoolAddress || DEFAULT_SCHOOL_CONFIG.schoolAddress,
            schoolContact: data.schoolContact || DEFAULT_SCHOOL_CONFIG.schoolContact,
            npsn: data.npsn || DEFAULT_SCHOOL_CONFIG.npsn,
            webUrl: data.webUrl || DEFAULT_PUBLIC_WEB_URL,
            workcode: data.workcode || DEFAULT_WORKCODE,
            kepalaSekolah: data.kepalaSekolah || DEFAULT_SCHOOL_CONFIG.kepalaSekolah,
            kepalaSekolahNip: data.kepalaSekolahNip || '-',
            logoDataUrl: data.logoDataUrl || '',
            updatedBy: data.updatedBy || 'admin',
          });
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, 'settings/schoolConfig')
    );
    return () => unsub();
  }, [authReady, authUser]);

  // Live Profile Subscription
  useEffect(() => {
    if (!authReady || !authUser) return;
    const path = `users/${authUser.uid}`;
    const unsub = onSnapshot(
      doc(db, 'users', authUser.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (error) => handleFirestoreError(error, OperationType.GET, path)
    );
    return () => unsub();
  }, [authReady, authUser]);

  // Live My Attendance Subscription
  useEffect(() => {
    if (!authReady || !authUser) return;
    setRecordsLoading(true);
    const q = query(collection(db, 'attendance'), where('uid', '==', authUser.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as AttendanceRecord);
        setMyRecords(sortRecordsDesc(items));
        setRecordsLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'attendance')
    );
    return () => unsub();
  }, [authReady, authUser]);

  // Live Unlock Requests Subscription
  useEffect(() => {
    if (!authReady || !authUser) return;
    const isRootAdmin = authUser.email === ADMIN_EMAIL;
    const q = isRootAdmin
      ? collection(db, 'unlockRequests')
      : query(collection(db, 'unlockRequests'), where('uid', '==', authUser.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        setUnlockRequests(snap.docs.map((d) => d.data() as UnlockRequest));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'unlockRequests')
    );
    return () => unsub();
  }, [authReady, authUser]);

  // Employees Subscription (Full for Admin, Own Email or AuthUID match for Staff)
  useEffect(() => {
    if (!authReady || !authUser) return;
    const isRootAdmin = authUser.email === ADMIN_EMAIL;
    const q = isRootAdmin
      ? collection(db, 'employees')
      : authUser.emailVerified
      ? query(collection(db, 'employees'), where('email', '==', authUser.email || ''))
      : query(collection(db, 'employees'), where('authUid', '==', authUser.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as EmployeeRecord);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setEmployees(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'employees')
    );
    return () => unsub();
  }, [authReady, authUser]);

  // Admin-only full attendance & user directory subscriptions
  useEffect(() => {
    if (!authReady || !authUser || authUser.email !== ADMIN_EMAIL) return;

    const unsubAllAtt = onSnapshot(
      collection(db, 'attendance'),
      (snap) => {
        const items = snap.docs.map((d) => d.data() as AttendanceRecord);
        setAllRecords(sortRecordsDesc(items));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'attendance')
    );

    const unsubAllUsers = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        setAllUsers(snap.docs.map((d) => d.data() as UserProfile));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'users')
    );

    return () => {
      unsubAllAtt();
      unsubAllUsers();
    };
  }, [authReady, authUser]);

  // Auto-sync matching employee master record onto user profile if NIP is empty
  useEffect(() => {
    if (!authUser || !profile || employees.length === 0) return;
    if (profile.nip && profile.nip.trim().length > 0) return;
    const match = employees.find(
      (e) => e.email && e.email.toLowerCase() === (authUser.email || '').toLowerCase()
    );
    if (!match) return;
    const updates: Record<string, unknown> = {
      name: clampStr(match.name || profile.name, 100),
      nip: clampStr(match.nip, 40),
      unit: clampStr(match.jabatan || profile.unit, 80),
      workcode: clampStr(match.workcode || DEFAULT_WORKCODE, 80),
      updatedAt: serverTimestamp(),
    };
    if (!profile.homeLocked && match.homeLat !== 0 && match.homeLng !== 0) {
      updates.homeAddress = clampStr(match.homeAddress, 260);
      updates.homeLat = match.homeLat;
      updates.homeLng = match.homeLng;
      updates.homeLocked = match.homeLocked;
    }
    void updateDoc(doc(db, 'users', authUser.uid), updates);
  }, [authUser, profile, employees]);

  // Geolocation fetcher
  const refreshLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError('Browser ini tidak mendukung Geolocation GPS.');
      return;
    }
    setIsLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const acc = pos.coords.accuracy;
        const label = await reverseGeocode(lat, lng);
        setGeoState({
          latitude: lat,
          longitude: lng,
          accuracyMeters: acc,
          timestamp: pos.timestamp,
          locationLabel: label,
        });
        setIsLocating(false);
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            'Akses lokasi GPS ditolak. Izinkan Geolocation di pengaturan browser untuk melanjutkan presensi.'
          );
        } else {
          setGeoError(`Gagal memperoleh koordinat GPS: ${err.message}`);
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, []);

  useEffect(() => {
    if (authUser) {
      refreshLocation();
    }
  }, [authUser, refreshLocation]);

  // Geofence Distance Calculation
  const isHomeConfigured = Boolean(
    profile &&
      profile.homeLocked &&
      profile.homeAddress.trim().length > 0 &&
      (profile.homeLat !== 0 || profile.homeLng !== 0)
  );

  const targetCoords = useMemo(() => {
    if (workMode === 'WFO') {
      return {
        name: schoolConfig.schoolName || SMAN9_SURABAYA.name,
        address: schoolConfig.schoolAddress || SMAN9_SURABAYA.address,
        lat: SMAN9_SURABAYA.latitude,
        lng: SMAN9_SURABAYA.longitude,
        radius: SMAN9_SURABAYA.radiusMeters,
      };
    }
    return {
      name: 'Titik Alamat Rumah (WFH Terkunci)',
      address: profile?.homeAddress || 'Alamat rumah belum dikunci',
      lat: profile?.homeLat || 0,
      lng: profile?.homeLng || 0,
      radius: WFH_RADIUS_METERS,
    };
  }, [workMode, profile, schoolConfig]);

  const distanceMeters = useMemo(() => {
    if (!geoState) return null;
    if (workMode === 'WFH' && !isHomeConfigured) return null;
    return calculateDistanceMeters(
      geoState.latitude,
      geoState.longitude,
      targetCoords.lat,
      targetCoords.lng
    );
  }, [geoState, workMode, isHomeConfigured, targetCoords]);

  const isWithinRadius =
    distanceMeters !== null && distanceMeters <= targetCoords.radius;

  // Today's Records for Current User
  const todayRecords = useMemo(
    () => myRecords.filter((r) => r.dateKey === wibNow.dateKey),
    [myRecords, wibNow.dateKey]
  );
  const todayDatang = todayRecords.find((r) => r.type === 'datang');
  const todayPulang = todayRecords.find((r) => r.type === 'pulang');

  // Handlers
  const handleSignIn = async () => {
    setAuthError(null);
    setAuthProviderDisabled(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.'
      );
    }
  };

  const handleSignInWithEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedEmail = resolveLoginEmail(loginEmail);
    if (!resolvedEmail || !resolvedEmail.includes('@') || !loginPassword) {
      setAuthError('Masukkan ID pegawai/email dan password presensi Anda.');
      setAuthProviderDisabled(false);
      return;
    }
    setAuthError(null);
    setAuthProviderDisabled(false);
    setSigningInEmail(true);
    isVerifyingLoginRef.current = true;
    try {
      const cred = await signInWithEmailPassword(resolvedEmail, loginPassword);

      // Verify Firebase ID token & employee access token hash before admitting session
      await cred.user.getIdToken(true);

      const empQuery = query(
        collection(db, 'employees'),
        where('authUid', '==', cred.user.uid)
      );
      const empSnap = await getDocs(empQuery);
      const empData = empSnap.docs[0]?.data() as EmployeeRecord | undefined;

      if (empData?.tokenRequired && empData.loginTokenHash) {
        const normalized = normalizeLoginToken(loginToken);
        const enteredHash = normalized ? await sha256Hex(normalized) : '';
        if (!normalized || enteredHash !== empData.loginTokenHash) {
          await signOut(auth);
          setAuthUser(null);
          setAuthError(
            'Token masuk pegawai tidak sesuai atau wajib diisi. Periksa Token Masuk dari Admin Kepegawaian.'
          );
          return;
        }
      }

      const userSnap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!userSnap.exists() && !cred.user.emailVerified) {
        await signOut(auth);
        setAuthUser(null);
        setAuthError(
          'Akun ini belum didaftarkan oleh Admin e-Presensi SMAN 9 Surabaya. Hubungi Admin kepegawaian.'
        );
        return;
      }

      setLoginPassword('');
      setLoginToken('');
      setAuthUser(cred.user);
      setAuthReady(true);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setAuthProviderDisabled(true);
        setAuthError(
          'Login Email & Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError(
          'ID Pegawai/email atau password tidak cocok. Minta Admin memeriksa atau mereset akun & token Anda.'
        );
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Terlalu banyak percobaan login. Silakan tunggu beberapa saat.');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Gagal masuk dengan ID pegawai dan password.'
        );
      }
    } finally {
      isVerifyingLoginRef.current = false;
      setSigningInEmail(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSubmitAttendance = async (photoDataUrl: string) => {
    if (!authUser || !profile || !geoState || distanceMeters === null) return;
    if (!isWithinRadius) {
      setToastMsg({
        type: 'error',
        text: `Presensi ditolak: lokasi Anda di luar radius ${targetCoords.radius} m.`,
      });
      return;
    }

    setIsSubmitting(true);
    setToastMsg(null);
    const currentWib = getWibTimeParts(new Date());
    const evaluation = evaluateAttendanceSchedule(attendanceType, currentWib);
    const recordId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const recordPayload: AttendanceRecord = {
      id: recordId,
      uid: authUser.uid,
      userName: clampStr(profile.name, 100),
      userNip: clampStr(profile.nip, 40),
      userUnit: clampStr(profile.unit, 80),
      workcode: clampStr(activeWorkcode, 80),
      dateKey: currentWib.dateKey,
      monthKey: currentWib.monthKey,
      yearKey: currentWib.yearKey,
      dayOfWeek: currentWib.dayOfWeek,
      type: attendanceType,
      workMode,
      timeWib: currentWib.timeWib,
      status: evaluation.status,
      lateMinutes: evaluation.lateMinutes,
      earlyLeaveMinutes: evaluation.earlyLeaveMinutes,
      latitude: geoState.latitude,
      longitude: geoState.longitude,
      accuracyMeters: Math.round(geoState.accuracyMeters),
      distanceMeters,
      isWithinRadius: true,
      locationLabel: clampStr(
        workMode === 'WFH' ? `Rumah Terkunci · ${profile.homeAddress}` : geoState.locationLabel,
        260
      ),
      notes: clampStr(notes, 240),
      photoDataUrl: photoDataUrl.slice(0, 450000),
      createdAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'attendance', recordId), recordPayload);
      setNotes('');
      setToastMsg({
        type: 'success',
        text: `Presensi ${attendanceType === 'datang' ? 'Datang' : 'Pulang'} (${workMode}) berhasil dicatat pukul ${currentWib.timeWib} WIB (${evaluation.status}).`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attendance/${recordId}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveProfile = async (updates: {
    name: string;
    nip: string;
    unit: string;
    homeAddress: string;
    homeLat: number;
    homeLng: number;
    lockNow: boolean;
  }) => {
    if (!authUser || !profile) return;
    const userRef = doc(db, 'users', authUser.uid);

    const payload: Record<string, unknown> = {
      name: clampStr(updates.name, 100),
      nip: clampStr(updates.nip, 40),
      unit: clampStr(updates.unit, 80),
      workcode: clampStr(activeWorkcode, 80),
      updatedAt: serverTimestamp(),
    };

    if (!profile.homeLocked || isAdmin) {
      payload.homeAddress = clampStr(updates.homeAddress, 260);
      payload.homeLat = updates.homeLat;
      payload.homeLng = updates.homeLng;
      payload.homeLocked = updates.lockNow ? true : profile.homeLocked;
    }

    try {
      await updateDoc(userRef, payload);
      setToastMsg({
        type: 'success',
        text: updates.lockNow
          ? 'Koordinat rumah WFH berhasil disimpan dan dikunci.'
          : 'Profil pegawai diperbarui.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${authUser.uid}`);
    }
  };

  const handleSubmitUnlockRequest = async (reason: string, requestedAddress: string) => {
    if (!authUser || !profile) return;
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const payload: UnlockRequest = {
      id: requestId,
      uid: authUser.uid,
      userName: clampStr(profile.name, 100),
      userEmail: clampStr(profile.email, 160),
      reason: clampStr(reason, 260),
      requestedAddress: clampStr(requestedAddress, 260),
      status: 'pending',
      reviewedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'unlockRequests', requestId), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `unlockRequests/${requestId}`);
    }
  };

  const handleReviewUnlockRequest = async (
    req: UnlockRequest,
    decision: 'approved' | 'rejected'
  ) => {
    if (!authUser || !isAdmin) return;
    try {
      await updateDoc(doc(db, 'unlockRequests', req.id), {
        status: decision,
        reviewedBy: clampStr(authUser.email || 'Admin', 160),
        updatedAt: serverTimestamp(),
      });
      if (decision === 'approved') {
        await updateDoc(doc(db, 'users', req.uid), {
          homeLocked: false,
          updatedAt: serverTimestamp(),
        });
      }
      setToastMsg({
        type: 'success',
        text:
          decision === 'approved'
            ? `Permohonan ${req.userName} disetujui. Titik rumah dibuka kembali.`
            : `Permohonan ${req.userName} ditolak.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `unlockRequests/${req.id}`);
    }
  };

  const handleAdminToggleHomeLock = async (targetUid: string, lock: boolean) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'users', targetUid), {
        homeLocked: lock,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'attendance', recordId));
      setToastMsg({ type: 'success', text: 'Catatan presensi dihapus oleh Admin.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `attendance/${recordId}`);
    }
  };

  // Employee DB Handlers
  const handleAddOrUpdateEmployee = async (
    emp: Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>
  ) => {
    if (!isAdmin) return;
    const safeLat = Number.isFinite(emp.homeLat)
      ? Math.max(-90, Math.min(90, emp.homeLat))
      : 0;
    const safeLng = Number.isFinite(emp.homeLng)
      ? Math.max(-180, Math.min(180, emp.homeLng))
      : 0;
    const sanitized = {
      id: emp.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
      nip: clampStr(emp.nip, 40),
      name: clampStr(emp.name, 100),
      jabatan: clampStr(emp.jabatan || 'Guru / Staf', 80),
      golongan: clampStr(emp.golongan || '-', 40),
      email: clampStr(emp.email || '', 160),
      workcode: clampStr(emp.workcode || DEFAULT_WORKCODE, 80),
      homeAddress: clampStr(emp.homeAddress || '', 260),
      homeLat: safeLat,
      homeLng: safeLng,
      homeLocked: Boolean(emp.homeLocked),
      isSecured: Boolean(emp.isSecured),
    };

    if (!sanitized.id || sanitized.nip.length < 1 || sanitized.name.length < 2) {
      setToastMsg({
        type: 'error',
        text: 'NIP minimal 1 karakter dan Nama Lengkap minimal 2 karakter.',
      });
      return;
    }

    try {
      const ref = doc(db, 'employees', sanitized.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const existingData = snap.data() as EmployeeRecord;
        if (existingData.isSecured) {
          await updateDoc(ref, {
            isSecured: false,
            updatedAt: serverTimestamp(),
          });
        }
        await updateDoc(ref, {
          nip: sanitized.nip,
          name: sanitized.name,
          jabatan: sanitized.jabatan,
          golongan: sanitized.golongan,
          email: sanitized.email,
          workcode: sanitized.workcode,
          homeAddress: sanitized.homeAddress,
          homeLat: sanitized.homeLat,
          homeLng: sanitized.homeLng,
          homeLocked: sanitized.homeLocked,
          isSecured: sanitized.isSecured,
          updatedAt: serverTimestamp(),
        });
        setToastMsg({
          type: 'success',
          text: `Data pegawai ${sanitized.name} berhasil diperbarui.`,
        });
      } else {
        await setDoc(ref, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setToastMsg({
          type: 'success',
          text: `Data pegawai ${sanitized.name} berhasil ditambahkan dan disimpan.`,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `employees/${sanitized.id}`);
    }
  };

  const handleBatchUploadEmployees = async (
    rows: Array<Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>>,
    lockSecured: boolean
  ) => {
    if (!isAdmin) return;
    const chunkSize = 400;
    try {
      for (let i = 0; i < rows.length; i += chunkSize) {
        const slice = rows.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const emp of slice) {
          const ref = doc(db, 'employees', emp.id);
          batch.set(ref, {
            ...emp,
            isSecured: lockSecured,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setToastMsg({
        type: 'success',
        text: `${rows.length} data pegawai berhasil diunggah, disimpan, dan diamankan.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'employees');
    }
  };

  const handleToggleSecureEmployee = async (emp: EmployeeRecord) => {
    if (!isAdmin) return;
    try {
      await updateDoc(doc(db, 'employees', emp.id), {
        isSecured: !emp.isSecured,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `employees/${emp.id}`);
    }
  };

  const handleSecureAllEmployees = async () => {
    if (!isAdmin) return;
    const unlocked = employees.filter((e) => !e.isSecured);
    if (unlocked.length === 0) return;
    try {
      const batch = writeBatch(db);
      for (const emp of unlocked) {
        batch.update(doc(db, 'employees', emp.id), {
          isSecured: true,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setToastMsg({
        type: 'success',
        text: `${unlocked.length} data pegawai telah dikunci & diamankan.`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'employees');
    }
  };

  const handleDeleteEmployee = async (emp: EmployeeRecord) => {
    if (!isAdmin || emp.isSecured) return;
    try {
      await deleteDoc(doc(db, 'employees', emp.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `employees/${emp.id}`);
    }
  };

  const handleProvisionEmployeeAccount = async (
    emp: EmployeeRecord,
    targetEmail: string,
    password: string,
    tokenOptions?: { loginToken?: string; requireToken?: boolean }
  ): Promise<{ ok: boolean; email: string; error?: string; code?: string }> => {
    const cleanEmail = clampStr(targetEmail.toLowerCase(), 160);
    if (!isAdmin) {
      return { ok: false, email: cleanEmail, error: 'Hanya Admin yang dapat membuat akun.' };
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { ok: false, email: cleanEmail, error: 'Format ID/email tidak valid.' };
    }
    if (password.length < 6) {
      return { ok: false, email: cleanEmail, error: 'Password minimal 6 karakter.' };
    }

    const requireToken = Boolean(tokenOptions?.requireToken && tokenOptions.loginToken?.trim());
    const tokenHash = requireToken
      ? await sha256Hex(normalizeLoginToken(tokenOptions!.loginToken!))
      : '';

    try {
      const { uid } = await provisionEmployeeEmailAuth(cleanEmail, password);
      const safeLat = Number.isFinite(emp.homeLat)
        ? Math.max(-90, Math.min(90, emp.homeLat))
        : 0;
      const safeLng = Number.isFinite(emp.homeLng)
        ? Math.max(-180, Math.min(180, emp.homeLng))
        : 0;

      await updateDoc(doc(db, 'employees', emp.id), {
        email: cleanEmail,
        authUid: uid,
        accountProvisioned: true,
        ...(requireToken ? { loginTokenHash: tokenHash, tokenRequired: true } : {}),
        updatedAt: serverTimestamp(),
      });

      const profilePayload: UserProfile = {
        uid,
        name: clampStr(emp.name, 100),
        email: cleanEmail,
        nip: clampStr(emp.nip, 40),
        unit: clampStr(emp.jabatan || 'Guru / Pegawai', 80),
        workcode: clampStr(emp.workcode || DEFAULT_WORKCODE, 80),
        role: 'staff',
        homeAddress: clampStr(emp.homeAddress || '', 260),
        homeLat: safeLat,
        homeLng: safeLng,
        homeLocked: Boolean(emp.homeLocked && (safeLat !== 0 || safeLng !== 0)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', uid), profilePayload);

      return { ok: true, email: cleanEmail };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          code,
          email: cleanEmail,
          error:
            'Provider Email/Password belum aktif di Firebase Console (Authentication → Sign-in method → Email/Password).',
        };
      }
      if (code === 'auth/email-already-in-use') {
        return {
          ok: false,
          code,
          email: cleanEmail,
          error:
            'Email tersebut sudah terdaftar di Firebase Auth. Klik Email Otomatis untuk membuat varian email baru atau kirim reset password.',
        };
      }
      if (code === 'auth/weak-password') {
        return { ok: false, code, email: cleanEmail, error: 'Password terlalu lemah (min. 6 karakter).' };
      }
      return {
        ok: false,
        code,
        email: cleanEmail,
        error: err instanceof Error ? err.message : 'Gagal membuat akun login pegawai.',
      };
    }
  };

  const handleBatchAssignEmailsOnly = async (
    updates: Array<{ id: string; email: string }>
  ): Promise<{ updated: number }> => {
    if (!isAdmin || updates.length === 0) return { updated: 0 };
    let updated = 0;
    const chunkSize = 400;
    try {
      for (let i = 0; i < updates.length; i += chunkSize) {
        const slice = updates.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const item of slice) {
          const cleanEmail = clampStr(item.email.toLowerCase(), 160);
          if (!item.id || !cleanEmail.includes('@')) continue;
          batch.update(doc(db, 'employees', item.id), {
            email: cleanEmail,
            updatedAt: serverTimestamp(),
          });
          updated++;
        }
        await batch.commit();
      }
      return { updated };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'employees');
    }
  };

  const handleSendPasswordReset = async (email: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      await sendEmployeePasswordReset(email);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengirim email reset password.',
      };
    }
  };

  const handleAdminResetEmployeeCredentials = async (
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
  ): Promise<{ ok: boolean; email: string; uid?: string; error?: string; code?: string }> => {
    const cleanEmail = clampStr(
      resolveLoginEmail(options.newEmailOrUsername, options.domain),
      160
    );
    if (!isAdmin || !authUser) {
      return {
        ok: false,
        email: cleanEmail,
        error: 'Hanya Admin yang dapat mereset ID, password, dan token pegawai.',
      };
    }
    if (options.mode !== 'update_token_only' && (!cleanEmail || !cleanEmail.includes('@'))) {
      return { ok: false, email: cleanEmail, error: 'Format ID/username atau email tidak valid.' };
    }

    const tokenNormalized = normalizeLoginToken(options.newLoginToken || '');
    const wantToken = Boolean(options.requireToken);
    if (wantToken && tokenNormalized.length < 4 && options.mode === 'update_token_only') {
      return {
        ok: false,
        email: cleanEmail,
        error: 'Token masuk minimal 4 karakter jika mode wajib token diaktifkan.',
      };
    }
    const tokenHash =
      wantToken && tokenNormalized.length >= 4 ? await sha256Hex(tokenNormalized) : '';

    try {
      if (options.mode === 'update_token_only') {
        if (!emp) {
          return {
            ok: false,
            email: cleanEmail,
            error: 'Pegawai belum terdaftar di master database pegawai.',
          };
        }
        await updateDoc(doc(db, 'employees', emp.id), {
          tokenRequired: wantToken,
          loginTokenHash: wantToken ? tokenHash : '',
          updatedAt: serverTimestamp(),
        });
        return { ok: true, email: emp.email || cleanEmail };
      }

      if (options.mode === 'update_email_only') {
        if (emp) {
          await updateDoc(doc(db, 'employees', emp.id), {
            email: cleanEmail,
            ...(typeof options.requireToken === 'boolean'
              ? {
                  tokenRequired: wantToken && Boolean(tokenHash || emp.loginTokenHash),
                  ...(tokenHash ? { loginTokenHash: tokenHash } : !wantToken ? { loginTokenHash: '' } : {}),
                }
              : {}),
            updatedAt: serverTimestamp(),
          });
        } else if (linkedUser) {
          const cleanNip = clampStr(linkedUser.nip || linkedUser.uid.slice(0, 12), 40);
          const newEmpId = `emp_${cleanNip.replace(/[^a-zA-Z0-9_-]/g, '') || Date.now()}`;
          await setDoc(doc(db, 'employees', newEmpId), {
            id: newEmpId,
            nip: cleanNip,
            name: clampStr(linkedUser.name || 'Pegawai SMAN 9', 100),
            jabatan: clampStr(linkedUser.unit || 'Guru / Pegawai', 80),
            golongan: '-',
            email: cleanEmail,
            workcode: clampStr(linkedUser.workcode || DEFAULT_WORKCODE, 80),
            homeAddress: clampStr(linkedUser.homeAddress || '', 260),
            homeLat: Number.isFinite(linkedUser.homeLat) ? linkedUser.homeLat : 0,
            homeLng: Number.isFinite(linkedUser.homeLng) ? linkedUser.homeLng : 0,
            homeLocked: Boolean(linkedUser.homeLocked),
            isSecured: true,
            authUid: linkedUser.uid,
            accountProvisioned: false,
            ...(tokenHash ? { loginTokenHash: tokenHash, tokenRequired: true } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return { ok: true, email: cleanEmail };
      }

      const pwd = options.newPassword || '';
      if (pwd.length < 6) {
        return { ok: false, email: cleanEmail, error: 'Password baru minimal 6 karakter.' };
      }

      const { uid: newUid } = await provisionEmployeeEmailAuth(cleanEmail, pwd);
      const sourceLat = linkedUser?.homeLat ?? emp?.homeLat ?? 0;
      const sourceLng = linkedUser?.homeLng ?? emp?.homeLng ?? 0;
      const safeLat = Number.isFinite(sourceLat) ? Math.max(-90, Math.min(90, sourceLat)) : 0;
      const safeLng = Number.isFinite(sourceLng) ? Math.max(-180, Math.min(180, sourceLng)) : 0;
      const safeAddr = clampStr(linkedUser?.homeAddress || emp?.homeAddress || '', 260);
      const safeLocked = Boolean(
        (linkedUser?.homeLocked ?? emp?.homeLocked) && (safeLat !== 0 || safeLng !== 0)
      );
      const safeName = clampStr(emp?.name || linkedUser?.name || 'Pegawai SMAN 9', 100);
      const safeNip = clampStr(emp?.nip || linkedUser?.nip || newUid.slice(0, 12), 40);
      const safeUnit = clampStr(emp?.jabatan || linkedUser?.unit || 'Guru / Pegawai', 80);
      const safeWorkcode = clampStr(emp?.workcode || linkedUser?.workcode || DEFAULT_WORKCODE, 80);

      const profilePayload: UserProfile = {
        uid: newUid,
        name: safeName,
        email: cleanEmail,
        nip: safeNip,
        unit: safeUnit,
        workcode: safeWorkcode,
        role: 'staff',
        homeAddress: safeAddr,
        homeLat: safeLat,
        homeLng: safeLng,
        homeLocked: safeLocked,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', newUid), profilePayload);

      const nextTokenRequired = Boolean(wantToken && (tokenHash || emp?.loginTokenHash));
      const nextTokenHash = tokenHash || (nextTokenRequired ? emp?.loginTokenHash || '' : '');

      if (emp) {
        await updateDoc(doc(db, 'employees', emp.id), {
          email: cleanEmail,
          authUid: newUid,
          accountProvisioned: true,
          tokenRequired: nextTokenRequired,
          loginTokenHash: nextTokenRequired ? nextTokenHash : '',
          updatedAt: serverTimestamp(),
        });
      } else {
        const newEmpId = `emp_${safeNip.replace(/[^a-zA-Z0-9_-]/g, '') || Date.now()}`;
        await setDoc(doc(db, 'employees', newEmpId), {
          id: newEmpId,
          nip: safeNip,
          name: safeName,
          jabatan: safeUnit,
          golongan: '-',
          email: cleanEmail,
          workcode: safeWorkcode,
          homeAddress: safeAddr,
          homeLat: safeLat,
          homeLng: safeLng,
          homeLocked: safeLocked,
          isSecured: true,
          authUid: newUid,
          accountProvisioned: true,
          ...(nextTokenRequired ? { tokenRequired: true, loginTokenHash: nextTokenHash } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const oldUid = linkedUser?.uid || emp?.authUid;
      if (oldUid && oldUid !== newUid && oldUid !== authUser.uid && linkedUser?.role !== 'admin') {
        try {
          await deleteDoc(doc(db, 'users', oldUid));
        } catch {
          // Non-blocking cleanup of superseded profile doc
        }
      }

      return { ok: true, email: cleanEmail, uid: newUid };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          code,
          email: cleanEmail,
          error:
            'Provider Email/Password belum aktif di Firebase Console (Authentication → Sign-in method → Email/Password).',
        };
      }
      if (code === 'auth/email-already-in-use') {
        return {
          ok: false,
          code,
          email: cleanEmail,
          error:
            'ID/email tersebut sudah terdaftar di Firebase Auth. Klik tombol buat ID reset otomatis atau kirim tautan reset password ke email.',
        };
      }
      if (code === 'auth/weak-password') {
        return { ok: false, code, email: cleanEmail, error: 'Password terlalu lemah (min. 6 karakter).' };
      }
      return {
        ok: false,
        code,
        email: cleanEmail,
        error: err instanceof Error ? err.message : 'Gagal mereset akun pegawai.',
      };
    }
  };

  // School Kop & Workcode Config Handler
  const handleSaveSchoolConfig = async (cfg: Omit<SchoolConfig, 'updatedAt'>) => {
    if (!authUser || !isAdmin) return;
    const ref = doc(db, 'settings', 'schoolConfig');
    const payload: SchoolConfig = {
      id: 'schoolConfig',
      headerLine1: clampStr(cfg.headerLine1, 120),
      headerLine2: clampStr(cfg.headerLine2, 120),
      schoolName: clampStr(cfg.schoolName, 120) || 'SMA NEGERI 9 SURABAYA',
      schoolAddress: clampStr(cfg.schoolAddress, 260),
      schoolContact: clampStr(cfg.schoolContact, 200),
      npsn: clampStr(cfg.npsn, 30),
      webUrl: clampStr(cfg.webUrl || DEFAULT_PUBLIC_WEB_URL, 240),
      workcode: clampStr(cfg.workcode, 80) || DEFAULT_WORKCODE,
      kepalaSekolah: clampStr(cfg.kepalaSekolah, 100),
      kepalaSekolahNip: clampStr(cfg.kepalaSekolahNip, 40),
      logoDataUrl: (cfg.logoDataUrl || '').slice(0, 350000),
      updatedBy: clampStr(authUser.email || 'admin', 160),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(ref, payload);
      setToastMsg({
        type: 'success',
        text: 'Konfigurasi Kop SMA Negeri 9 Surabaya dan Workcode berhasil disimpan.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/schoolConfig');
    }
  };

  // Backup Restore Handler
  const handleRestoreBackup = async (
    snapshot: BackupSnapshot,
    options: { restoreConfig: boolean; restoreEmployees: boolean; restoreAttendance: boolean }
  ): Promise<{ employeesRestored: number; attendanceRestored: number }> => {
    if (!authUser || !isAdmin) return { employeesRestored: 0, attendanceRestored: 0 };

    let employeesRestored = 0;
    let attendanceRestored = 0;

    try {
      if (options.restoreConfig && snapshot.schoolConfig) {
        await handleSaveSchoolConfig(snapshot.schoolConfig);
      }

      if (options.restoreEmployees && Array.isArray(snapshot.employees)) {
        const chunkSize = 400;
        for (let i = 0; i < snapshot.employees.length; i += chunkSize) {
          const slice = snapshot.employees.slice(i, i + chunkSize);
          const batch = writeBatch(db);
          for (const emp of slice) {
            const safeId = (emp.id || `emp_${emp.nip}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
            if (!safeId || !emp.name || !emp.nip) continue;
            batch.set(doc(db, 'employees', safeId), {
              id: safeId,
              nip: clampStr(emp.nip, 40),
              name: clampStr(emp.name, 100),
              jabatan: clampStr(emp.jabatan || '', 80),
              golongan: clampStr(emp.golongan || '-', 40),
              email: clampStr(emp.email || '', 160),
              workcode: clampStr(emp.workcode || DEFAULT_WORKCODE, 80),
              homeAddress: clampStr(emp.homeAddress || '', 260),
              homeLat: Number(emp.homeLat) || 0,
              homeLng: Number(emp.homeLng) || 0,
              homeLocked: Boolean(emp.homeLocked),
              isSecured: Boolean(emp.isSecured ?? true),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            employeesRestored++;
          }
          await batch.commit();
        }
      }

      if (options.restoreAttendance && Array.isArray(snapshot.attendance)) {
        const chunkSize = 350;
        for (let i = 0; i < snapshot.attendance.length; i += chunkSize) {
          const slice = snapshot.attendance.slice(i, i + chunkSize);
          const batch = writeBatch(db);
          for (const rec of slice) {
            const safeId = (rec.id || `att_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
            if (!safeId || !rec.dateKey || !rec.timeWib) continue;
            batch.set(doc(db, 'attendance', safeId), {
              ...rec,
              id: safeId,
              uid: (rec.uid || authUser.uid).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
              userName: clampStr(rec.userName || 'Pegawai', 100),
              userNip: clampStr(rec.userNip || '', 40),
              userUnit: clampStr(rec.userUnit || '', 80),
              workcode: clampStr(rec.workcode || DEFAULT_WORKCODE, 80),
              locationLabel: clampStr(rec.locationLabel || 'SMA Negeri 9 Surabaya', 260),
              notes: clampStr(rec.notes || '', 240),
              isWithinRadius: true,
              photoDataUrl: (rec.photoDataUrl || 'data:image/jpeg;base64,RESTORED_ENTRY').slice(
                0,
                450000
              ),
              createdAt: serverTimestamp(),
            });
            attendanceRestored++;
          }
          await batch.commit();
        }
      }

      return { employeesRestored, attendanceRestored };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'backup_restore');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600 font-medium">
          Memuat sistem e-Presensi SMA Negeri 9 Surabaya...
        </div>
      </div>
    );
  }

  const brandLogoSrc = schoolConfig.logoDataUrl || DEFAULT_EMBLEM_PATH;

  if (!authUser || !profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
            <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
              <img
                src={brandLogoSrc}
                alt="Logo SMA Negeri 9 Surabaya"
                className="w-8 h-8 rounded object-contain"
                referrerPolicy="no-referrer"
              />
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                e-Presensi SMAN 9 Surabaya
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Masuk Akun</span>
            </button>
          </div>
        </header>

        <main className="max-w-5xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <p className="text-xs font-medium text-blue-700 font-mono">
              {DEFAULT_WORKCODE}
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-tight">
              Sistem Presensi Digital Berbasis Geotag Radius 200 m
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
              Presensi kehadiran guru dan tenaga kependidikan SMA Negeri 9 Surabaya dengan
              verifikasi GPS presisi, swafoto berstempel geotag permanen, database pegawai
              teramankan, kop surat terkonfigurasi, serta backup folder per periode tahun.
            </p>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 max-w-md">
              <form onSubmit={(e) => void handleSignInWithEmail(e)} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                    Masuk Pegawai (ID, Password &amp; Token)
                  </span>
                  <span className="text-[11px] text-slate-500">Sesi Token Firebase</span>
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      ID Pegawai (NIP) / Username / Email
                    </label>
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="NIP / ID Pegawai, username, atau email"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Password</label>
                    <div className="relative">
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Password yang ditetapkan Admin"
                        className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label="Tampilkan atau sembunyikan password"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Token Masuk Pegawai
                    </label>
                    <input
                      type="text"
                      value={loginToken}
                      onChange={(e) => setLoginToken(e.target.value.toUpperCase())}
                      placeholder="Contoh: S9-XXXX-XXXX (jika diwajibkan Admin)"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={signingInEmail}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{signingInEmail ? 'Memverifikasi Token...' : 'Masuk Presensi'}</span>
                </button>
                <p className="text-[11px] text-slate-500 text-center">
                  Lupa ID, password, atau token? Hubungi Admin Kepegawaian untuk melihat atau
                  mereset kredensial Anda.
                </p>
              </form>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-[11px] text-slate-400">atau</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Masuk dengan Akun Google (Admin / Staff)</span>
              </button>
            </div>

            {authError && (
              <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3.5 py-3 max-w-md space-y-2">
                <p className="font-medium">{authError}</p>
                {authProviderDisabled && (
                  <div className="pt-1.5 border-t border-red-200/80 text-[11px] text-red-900 space-y-1.5">
                    <p>
                      Admin sekolah perlu mengaktifkan metode <strong>Email/Password</strong> satu
                      kali saja di Firebase Console:
                    </p>
                    <ol className="list-decimal list-inside space-y-0.5 text-red-800">
                      <li>Buka halaman Sign-in providers Firebase Console di bawah.</li>
                      <li>
                        Pilih <strong>Email/Password</strong>, aktifkan <strong>Enable</strong>,
                        lalu klik <strong>Save</strong>.
                      </li>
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
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Aturan Jam Kerja &amp; Geotag Resmi
            </h2>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-600">Absen Datang</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  07:00 WIB
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-600">Pulang (Senin – Kamis)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  15:30 WIB
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-600">Pulang (Hari Jumat)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  16:00 WIB
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-600">Radius WFO SMAN 9</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  Maks. 200 m
                </span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-600">Mode WFH</span>
                <span className="font-semibold text-slate-900">Titik Rumah Terkunci</span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Globe className="w-3.5 h-3.5 text-blue-700" />
                  Alamat Telusur Web Global
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPublicUrl()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedPublicUrl ? 'Tersalin' : 'Salin'}</span>
                  </button>
                  <a
                    href={publicWebUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Buka</span>
                  </a>
                </div>
              </div>
              <p className="text-[11px] font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 break-all">
                {publicWebUrl}
              </p>
            </div>
          </div>
        </main>

        <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-500">
          SMA Negeri 9 Surabaya · {DEFAULT_WORKCODE} ·{' '}
          <a
            href={publicWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-blue-700 hover:underline"
          >
            {publicWebUrl}
          </a>
        </footer>
      </div>
    );
  }

  const navItems: Array<{ key: NavTab; label: string }> = [
    { key: 'presensi', label: 'Presensi' },
    { key: 'repositori', label: 'Repositori' },
    { key: 'pegawai', label: 'Pegawai' },
    { key: 'kop_backup', label: 'Kop & Backup' },
    { key: 'profil', label: 'Profil & WFH' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: Exactly 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveNav('presensi')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <img
              src={brandLogoSrc}
              alt="Logo SMAN 9 Surabaya"
              className="w-7 h-7 rounded object-contain"
              referrerPolicy="no-referrer"
            />
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
              e-Presensi SMAN 9 Surabaya
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-5 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveNav(item.key)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeNav === item.key
                    ? 'border-blue-700 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Nav */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {navItems.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setActiveNav(item.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeNav === item.key ? 'bg-slate-900 text-white' : 'text-slate-600 bg-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex-1 space-y-6">
        {toastMsg && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-4 ${
              toastMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>{toastMsg.text}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="font-semibold hover:underline shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* VIEW 1: PRESENSI */}
        {activeNav === 'presensi' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-800">{profile.name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{profile.unit || 'Pegawai SMAN 9 Surabaya'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-700">{activeWorkcode}</span>
                    {isAdmin && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Admin
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-3 mt-1.5">
                    <span className="font-mono tabular-nums text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
                      {wibNow.timeWib} WIB
                    </span>
                    <span className="text-sm text-slate-600">{wibNow.formattedDate}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Jadwal Hari Ini: Datang{' '}
                    <strong className="font-mono tabular-nums text-slate-800">07:00 WIB</strong>
                    <span className="mx-1.5">·</span>
                    Pulang{' '}
                    <strong className="font-mono tabular-nums text-slate-800">
                      {getExpectedDepartureLabel(wibNow.dayOfWeek)}
                    </strong>
                    {wibNow.isWeekend && ' (Akhir Pekan)'}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setWorkMode('WFO')}
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        workMode === 'WFO'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>WFO Sekolah</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkMode('WFH')}
                      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        workMode === 'WFH'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Home className="w-3.5 h-3.5" />
                      <span>WFH Rumah</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setAttendanceType('datang')}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        attendanceType === 'datang'
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Absen Datang
                    </button>
                    <button
                      type="button"
                      onClick={() => setAttendanceType('pulang')}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        attendanceType === 'pulang'
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Absen Pulang
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-100 text-xs">
                <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                  <div>
                    <p className="text-slate-500">Status Datang Hari Ini</p>
                    <p className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                      {todayDatang
                        ? `${todayDatang.timeWib} WIB · ${todayDatang.status}`
                        : 'Belum Absen Datang'}
                    </p>
                  </div>
                  {todayDatang ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                  <div>
                    <p className="text-slate-500">Status Pulang Hari Ini</p>
                    <p className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                      {todayPulang
                        ? `${todayPulang.timeWib} WIB · ${todayPulang.status}`
                        : 'Belum Absen Pulang'}
                    </p>
                  </div>
                  {todayPulang ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                  <div>
                    <p className="text-slate-500">Estimasi Status Saat Ini</p>
                    <p
                      className={`font-semibold mt-0.5 ${
                        schedulePreview.status === 'Tepat Waktu' ||
                        schedulePreview.status === 'Sesuai Jadwal'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {schedulePreview.status} ({schedulePreview.targetTimeLabel})
                    </p>
                  </div>
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-6 flex flex-col">
                <GeofenceRadar
                  workMode={workMode}
                  targetName={targetCoords.name}
                  targetAddress={targetCoords.address}
                  targetLat={targetCoords.lat}
                  targetLng={targetCoords.lng}
                  radiusMeters={targetCoords.radius}
                  isHomeLocked={profile.homeLocked}
                  isHomeConfigured={isHomeConfigured}
                  geoState={geoState}
                  geoError={geoError}
                  isLocating={isLocating}
                  distanceMeters={distanceMeters}
                  isWithinRadius={isWithinRadius}
                  onRefreshLocation={refreshLocation}
                />
              </div>

              <div className="lg:col-span-6 flex flex-col">
                <CameraGeotagCapture
                  profile={profile}
                  workcode={activeWorkcode}
                  attendanceType={attendanceType}
                  workMode={workMode}
                  geoState={geoState}
                  distanceMeters={distanceMeters}
                  isWithinRadius={isWithinRadius}
                  isHomeConfigured={isHomeConfigured}
                  notes={notes}
                  onNotesChange={setNotes}
                  isSubmitting={isSubmitting}
                  onSubmitAttendance={handleSubmitAttendance}
                />
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: REPOSITORI */}
        {activeNav === 'repositori' && (
          <RepositoryView
            profile={profile}
            schoolConfig={schoolConfig}
            isAdmin={isAdmin}
            records={myRecords}
            allRecords={allRecords}
            loading={recordsLoading}
            scope={repoScope}
            onScopeChange={setRepoScope}
            onDeleteRecord={isAdmin ? handleDeleteRecord : undefined}
          />
        )}

        {/* VIEW 3: DATABASE PEGAWAI */}
        {activeNav === 'pegawai' && (
          <EmployeeDbPanel
            employees={employees}
            allUsers={allUsers}
            isAdmin={isAdmin}
            defaultWorkcode={schoolConfig.workcode || DEFAULT_WORKCODE}
            onAddOrUpdateEmployee={handleAddOrUpdateEmployee}
            onBatchUploadEmployees={handleBatchUploadEmployees}
            onToggleSecureEmployee={handleToggleSecureEmployee}
            onSecureAllEmployees={handleSecureAllEmployees}
            onDeleteEmployee={handleDeleteEmployee}
            onProvisionEmployeeAccount={handleProvisionEmployeeAccount}
            onBatchAssignEmailsOnly={handleBatchAssignEmailsOnly}
            onSendPasswordReset={handleSendPasswordReset}
            onAdminResetEmployeeCredentials={handleAdminResetEmployeeCredentials}
          />
        )}

        {/* VIEW 4: KOP SURAT, BACKUP/RESTORE & FOLDER PERIODE */}
        {activeNav === 'kop_backup' && (
          <KopAndBackupPanel
            schoolConfig={schoolConfig}
            isAdmin={isAdmin}
            employees={employees}
            attendanceRecords={isAdmin ? allRecords : myRecords}
            onSaveSchoolConfig={handleSaveSchoolConfig}
            onRestoreBackup={handleRestoreBackup}
          />
        )}

        {/* VIEW 5: PROFIL & PENGUNCIAN WFH */}
        {activeNav === 'profil' && (
          <WfhProfilePanel
            profile={profile}
            isAdmin={isAdmin}
            unlockRequests={unlockRequests}
            allUsers={allUsers}
            onSaveProfile={handleSaveProfile}
            onSubmitUnlockRequest={handleSubmitUnlockRequest}
            onReviewUnlockRequest={handleReviewUnlockRequest}
            onAdminToggleHomeLock={handleAdminToggleHomeLock}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {schoolConfig.schoolName} · {activeWorkcode} · Zona Waktu WIB
          </span>
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-3.5 h-3.5 text-blue-700 shrink-0" />
            <a
              href={publicWebUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-slate-700 hover:text-blue-700 hover:underline truncate max-w-xs sm:max-w-md"
            >
              {publicWebUrl}
            </a>
            <button
              type="button"
              onClick={() => void handleCopyPublicUrl()}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded whitespace-nowrap shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span>{copiedPublicUrl ? 'Tersalin' : 'Salin Web'}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
