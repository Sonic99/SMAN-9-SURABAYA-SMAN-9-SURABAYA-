export type WorkMode = 'WFO' | 'WFH';
export type AttendanceType = 'datang' | 'pulang';
export type AttendanceStatus = 'Tepat Waktu' | 'Terlambat' | 'Sesuai Jadwal' | 'Pulang Awal';
export type UserRole = 'staff' | 'admin';

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  nip: string;
  unit: string;
  workcode?: string;
  role: UserRole;
  homeAddress: string;
  homeLat: number;
  homeLng: number;
  homeLocked: boolean;
  loginEnabled?: boolean;
  tokenVersion?: number;
  employeeId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EmployeeRecord {
  id: string;
  nip: string;
  name: string;
  jabatan: string;
  golongan: string;
  email: string;
  workcode: string;
  homeAddress: string;
  homeLat: number;
  homeLng: number;
  homeLocked: boolean;
  isSecured: boolean;
  authUid?: string;
  accountProvisioned?: boolean;
  loginTokenHash?: string;
  tokenRequired?: boolean;
  loginEnabled?: boolean;
  disabledReason?: string;
  tokenVersion?: number;
  lastResetBy?: string;
  phone?: string;
  adminVisibleToken?: string;
  adminTokenExpiresAt?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LoginIndexEntry {
  idHash: string;
  authAlias: string;
  loginEnabled: boolean;
  disabledReason: string;
  tokenVersion: number;
  updatedAt?: unknown;
}

export interface TokenRequest {
  id: string;
  idHash: string;
  employeeId: string;
  reason: string;
  status: 'pending' | 'fulfilled' | 'claimed' | 'rejected';
  issuedToken: string;
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SchoolConfig {
  id: string;
  headerLine1: string;
  headerLine2: string;
  schoolName: string;
  schoolAddress: string;
  schoolContact: string;
  npsn: string;
  webUrl?: string;
  schoolLat?: number;
  schoolLng?: number;
  schoolRadiusMeters?: number;
  workcode: string;
  kepalaSekolah: string;
  kepalaSekolahNip: string;
  logoDataUrl: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  uid: string;
  userName: string;
  userNip: string;
  userUnit: string;
  workcode?: string;
  dateKey: string;      // YYYY-MM-DD (WIB)
  monthKey: string;     // YYYY-MM (WIB)
  yearKey: string;      // YYYY (WIB)
  dayOfWeek: number;    // 0 = Minggu ... 6 = Sabtu
  type: AttendanceType;
  workMode: WorkMode;
  timeWib: string;      // HH:mm:ss
  status: AttendanceStatus;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  distanceMeters: number;
  isWithinRadius: boolean;
  locationLabel: string;
  notes: string;
  photoDataUrl: string;
  createdAt?: unknown;
}

export interface UnlockRequest {
  id: string;
  uid: string;
  userName: string;
  userEmail: string;
  reason: string;
  requestedAddress: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GeoPositionState {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  timestamp: number;
  locationLabel: string;
}

export interface BackupSnapshot {
  version: string;
  exportedAt: string;
  schoolName: string;
  workcode: string;
  schoolConfig: Omit<SchoolConfig, 'updatedAt'> | null;
  employees: Array<Omit<EmployeeRecord, 'createdAt' | 'updatedAt'>>;
  attendance: Array<Omit<AttendanceRecord, 'createdAt'>>;
}
