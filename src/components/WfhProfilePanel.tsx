import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  Lock,
  Save,
  Send,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react';
import { UnlockRequest, UserProfile } from '../types/attendance';
import { reverseGeocode, SMAN9_SURABAYA } from '../lib/geoAndSchedule';

interface WfhProfilePanelProps {
  profile: UserProfile;
  isAdmin: boolean;
  schoolLat?: number;
  schoolLng?: number;
  schoolRadiusMeters?: number;
  unlockRequests: UnlockRequest[];
  allUsers: UserProfile[];
  onSaveProfile: (updates: {
    name: string;
    nip: string;
    unit: string;
    homeAddress: string;
    homeLat: number;
    homeLng: number;
    lockNow: boolean;
  }) => Promise<void>;
  onSubmitUnlockRequest: (reason: string, requestedAddress: string) => Promise<void>;
  onReviewUnlockRequest: (
    request: UnlockRequest,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  onAdminToggleHomeLock: (targetUid: string, lock: boolean) => Promise<void>;
}

export const WfhProfilePanel: React.FC<WfhProfilePanelProps> = ({
  profile,
  isAdmin,
  schoolLat = SMAN9_SURABAYA.latitude,
  schoolLng = SMAN9_SURABAYA.longitude,
  schoolRadiusMeters = SMAN9_SURABAYA.radiusMeters,
  unlockRequests,
  allUsers,
  onSaveProfile,
  onSubmitUnlockRequest,
  onReviewUnlockRequest,
  onAdminToggleHomeLock,
}) => {
  const [name, setName] = useState(profile.name);
  const [nip, setNip] = useState(profile.nip);
  const [unit, setUnit] = useState(profile.unit);
  const [homeAddress, setHomeAddress] = useState(profile.homeAddress);
  const [homeLat, setHomeLat] = useState(profile.homeLat ? String(profile.homeLat) : '');
  const [homeLng, setHomeLng] = useState(profile.homeLng ? String(profile.homeLng) : '');

  useEffect(() => {
    setName(profile.name);
    setNip(profile.nip);
    setUnit(profile.unit);
    setHomeAddress(profile.homeAddress);
    setHomeLat(profile.homeLat ? String(profile.homeLat) : '');
    setHomeLng(profile.homeLng ? String(profile.homeLng) : '');
  }, [
    profile.uid,
    profile.name,
    profile.nip,
    profile.unit,
    profile.homeAddress,
    profile.homeLat,
    profile.homeLng,
    profile.homeLocked,
  ]);
  const [saving, setSaving] = useState(false);
  const [locatingHome, setLocatingHome] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [unlockReason, setUnlockReason] = useState('');
  const [requestedAddress, setRequestedAddress] = useState('');
  const [sendingUnlock, setSendingUnlock] = useState(false);

  const canEditHome = !profile.homeLocked || isAdmin;

  const handleUseCurrentGpsForHome = () => {
    if (!canEditHome || !navigator.geolocation) return;
    setLocatingHome(true);
    setFeedback(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setHomeLat(String(lat));
        setHomeLng(String(lng));
        const addr = await reverseGeocode(lat, lng);
        if (!homeAddress.trim()) {
          setHomeAddress(addr);
        }
        setLocatingHome(false);
        setFeedback('Koordinat GPS saat ini berhasil diisi. Klik "Simpan & Kunci Titik Rumah" untuk mengunci.');
      },
      (err) => {
        setLocatingHome(false);
        setFeedback(`Gagal membaca GPS: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleSave = async (lockNow: boolean) => {
    setFeedback(null);
    const parsedLat = parseFloat(homeLat);
    const parsedLng = parseFloat(homeLng);
    if (lockNow) {
      if (
        !homeAddress.trim() ||
        !Number.isFinite(parsedLat) ||
        !Number.isFinite(parsedLng) ||
        (parsedLat === 0 && parsedLng === 0)
      ) {
        setFeedback('Lengkapi alamat rumah serta koordinat Latitude & Longitude sebelum mengunci titik WFH.');
        return;
      }
    }
    setSaving(true);
    try {
      await onSaveProfile({
        name: name.trim() || profile.name,
        nip: nip.trim(),
        unit: unit.trim(),
        homeAddress: canEditHome ? homeAddress.trim() : profile.homeAddress,
        homeLat: canEditHome && Number.isFinite(parsedLat) ? parsedLat : profile.homeLat,
        homeLng: canEditHome && Number.isFinite(parsedLng) ? parsedLng : profile.homeLng,
        lockNow,
      });
      setFeedback(
        lockNow
          ? 'Profil disimpan dan titik geotag alamat rumah WFH telah DIKUNCI.'
          : 'Data profil pegawai berhasil diperbarui.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRequestUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockReason.trim().length < 5) {
      setFeedback('Tuliskan alasan perubahan alamat rumah minimal 5 karakter.');
      return;
    }
    setSendingUnlock(true);
    try {
      await onSubmitUnlockRequest(unlockReason.trim(), requestedAddress.trim());
      setUnlockReason('');
      setRequestedAddress('');
      setFeedback('Pengajuan buka kunci titik geotag rumah terkirim ke Admin.');
    } finally {
      setSendingUnlock(false);
    }
  };

  const myPendingRequest = unlockRequests.find(
    (r) => r.uid === profile.uid && r.status === 'pending'
  );
  const pendingAdminRequests = unlockRequests.filter((r) => r.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Profile & Locked Home Geotag */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">Identitas Pegawai &amp; Titik Rumah WFH</p>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                Profil &amp; Penguncian Geotag Rumah
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md border ${
                profile.homeLocked
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {profile.homeLocked ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Geotag Rumah Terkunci</span>
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Belum Terkunci</span>
                </>
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Lengkap (Dengan Gelar)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                NIP / NUPTK / ID Pegawai
              </label>
              <input
                type="text"
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                maxLength={40}
                placeholder="Contoh: 198504122010011014"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Jabatan / Mata Pelajaran / Unit
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                maxLength={80}
                placeholder="Contoh: Guru Matematika / TU"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>
          </div>

          {/* Home Geotag Section */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Titik Geotag Alamat Rumah (Untuk Presensi WFH)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Setelah dikunci, koordinat tidak dapat diubah sendiri oleh pegawai untuk menjaga integritas WFH.
                </p>
              </div>
              {canEditHome && (
                <button
                  type="button"
                  onClick={handleUseCurrentGpsForHome}
                  disabled={locatingHome}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>{locatingHome ? 'Mengambil GPS...' : 'Gunakan GPS Saat Ini'}</span>
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Alamat Lengkap Rumah
              </label>
              <input
                type="text"
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
                disabled={!canEditHome}
                maxLength={260}
                placeholder="Jl. Nama Jalan No., Kelurahan, Kecamatan, Kota"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Latitude Rumah
                </label>
                <input
                  type="number"
                  step="any"
                  value={homeLat}
                  onChange={(e) => setHomeLat(e.target.value)}
                  disabled={!canEditHome}
                  placeholder="-7.257475"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Longitude Rumah
                </label>
                <input
                  type="number"
                  step="any"
                  value={homeLng}
                  onChange={(e) => setHomeLng(e.target.value)}
                  disabled={!canEditHome}
                  placeholder="112.750175"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
                />
              </div>
            </div>

            {feedback && (
              <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                {feedback}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan Profil</span>
              </button>

              {!profile.homeLocked && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Simpan &amp; Kunci Titik Geotag Rumah</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Unlock Request or Rules */}
        <div className="lg:col-span-5 space-y-5">
          {profile.homeLocked && !isAdmin && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Ajukan Buka Kunci Alamat Rumah
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Jika Anda pindah domisili, kirim permohonan buka kunci kepada Admin kepegawaian SMAN 9 Surabaya.
                </p>
              </div>
              {myPendingRequest ? (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <p className="font-semibold">Pengajuan Sedang Diproses Admin</p>
                  <p className="mt-1">Alasan: {myPendingRequest.reason}</p>
                </div>
              ) : (
                <form onSubmit={(e) => void handleRequestUnlock(e)} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Alamat Rumah Baru (Opsional)
                    </label>
                    <input
                      type="text"
                      value={requestedAddress}
                      onChange={(e) => setRequestedAddress(e.target.value)}
                      maxLength={260}
                      placeholder="Alamat domisili baru"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Alasan Perubahan Titik Rumah
                    </label>
                    <textarea
                      rows={3}
                      value={unlockReason}
                      onChange={(e) => setUnlockReason(e.target.value)}
                      maxLength={260}
                      placeholder="Contoh: Pindah tempat tinggal ke Kecamatan Gubeng per Desember 2026"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sendingUnlock}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingUnlock ? 'Mengirim...' : 'Kirim Permohonan Buka Kunci'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Rules Reference Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Ketentuan Presensi SMA Negeri 9 Surabaya
            </h3>
            <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
              <li>
                <strong className="text-slate-900">Jam Masuk (Datang):</strong> Pukul{' '}
                <span className="font-mono tabular-nums font-semibold">07:00 WIB</span> (Senin – Jumat).
              </li>
              <li>
                <strong className="text-slate-900">Jam Pulang Senin – Kamis:</strong> Pukul{' '}
                <span className="font-mono tabular-nums font-semibold">15:30 WIB</span>.
              </li>
              <li>
                <strong className="text-slate-900">Jam Pulang Hari Jumat:</strong> Pukul{' '}
                <span className="font-mono tabular-nums font-semibold">16:00 WIB</span>.
              </li>
              <li>
                <strong className="text-slate-900">WFO (Sekolah):</strong> Radius maksimal{' '}
                <span className="font-mono tabular-nums font-semibold">{schoolRadiusMeters} m</span> dari titik
                koordinat SMA Negeri 9 Surabaya (
                <span className="font-mono">
                  {schoolLat.toFixed(6)}, {schoolLng.toFixed(6)}
                </span>
                ).
              </li>
              <li>
                <strong className="text-slate-900">WFH (Rumah):</strong> Radius maksimal{' '}
                <span className="font-mono tabular-nums font-semibold">200 m</span> dari titik
                alamat rumah yang telah dikunci.
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Admin Controls: Unlock Requests & Staff Lock Status */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-700" />
            <h3 className="text-base font-semibold text-slate-900">
              Panel Admin Kepegawaian · Pengawasan Titik Rumah WFH
            </h3>
          </div>

          {pendingAdminRequests.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-700">
                Permohonan Buka Kunci Menunggu Persetujuan ({pendingAdminRequests.length})
              </p>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {pendingAdminRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {req.userName} ({req.userEmail})
                      </p>
                      <p className="text-slate-600 mt-0.5">Alasan: {req.reason}</p>
                      {req.requestedAddress && (
                        <p className="text-slate-500 mt-0.5">
                          Alamat Baru: {req.requestedAddress}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onReviewUnlockRequest(req, 'approved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Setujui &amp; Buka Kunci</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onReviewUnlockRequest(req, 'rejected')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Tolak</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Directory of Users & Home Lock Status */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Pegawai</th>
                  <th className="py-2.5 px-4">Alamat Rumah WFH</th>
                  <th className="py-2.5 px-4">Koordinat</th>
                  <th className="py-2.5 px-4">Status Kunci</th>
                  <th className="py-2.5 px-4 text-right">Kontrol Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {allUsers.map((u) => (
                  <tr key={u.uid}>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{u.name}</p>
                      <p className="text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-[240px] truncate">
                      {u.homeAddress || 'Belum diisi'}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                      {u.homeLat || u.homeLng
                        ? `${u.homeLat.toFixed(5)}, ${u.homeLng.toFixed(5)}`
                        : '-'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {u.homeLocked ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <Lock className="w-3 h-3" />
                          Terkunci
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Unlock className="w-3 h-3" />
                          Terbuka
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void onAdminToggleHomeLock(u.uid, !u.homeLocked)}
                        className="text-xs font-medium text-blue-700 hover:underline"
                      >
                        {u.homeLocked ? 'Buka Kunci' : 'Kunci Lokasi'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
