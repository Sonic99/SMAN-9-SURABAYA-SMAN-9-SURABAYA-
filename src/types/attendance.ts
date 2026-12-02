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
  role: UserRole;
  homeAddress: string;
  homeLat: number;
  homeLng: number;
  homeLocked: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  uid: string;
  userName: string;
  userNip: string;
  userUnit: string;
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
