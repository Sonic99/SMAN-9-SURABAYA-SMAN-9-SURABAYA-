import React from 'react';
import { SchoolConfig } from '../types/attendance';
import { DEFAULT_EMBLEM_PATH } from '../lib/geoAndSchedule';

interface SchoolKopHeaderProps {
  config: Omit<SchoolConfig, 'updatedAt'>;
  compact?: boolean;
}

export const SchoolKopHeader: React.FC<SchoolKopHeaderProps> = ({
  config,
  compact = false,
}) => {
  const logoSrc = config.logoDataUrl || DEFAULT_EMBLEM_PATH;

  return (
    <div
      className={`bg-white border border-slate-200 rounded-xl ${
        compact ? 'p-4' : 'p-6'
      }`}
    >
      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6 pb-4 border-b-4 border-double border-slate-900">
        <img
          src={logoSrc}
          alt={`Logo ${config.schoolName}`}
          className={`${
            compact ? 'w-14 h-14' : 'w-20 h-20'
          } object-contain shrink-0`}
          referrerPolicy="no-referrer"
        />
        <div className="flex-1 text-center">
          <p className="text-xs sm:text-sm font-bold tracking-wide text-slate-800">
            {config.headerLine1}
          </p>
          <p className="text-sm sm:text-base font-bold tracking-wide text-slate-900">
            {config.headerLine2}
          </p>
          <h2 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-slate-950 mt-0.5">
            {config.schoolName}
          </h2>
          <p className="text-xs text-slate-600 mt-1">{config.schoolAddress}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {config.schoolContact} · NPSN: <span className="font-mono">{config.npsn}</span>
          </p>
        </div>
      </div>

      <div className="pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          Workcode Aktif:{' '}
          <strong className="font-mono text-slate-900">{config.workcode}</strong>
        </span>
        <span>
          Kepala Sekolah: <strong className="text-slate-900">{config.kepalaSekolah}</strong>
          {config.kepalaSekolahNip && config.kepalaSekolahNip !== '-'
            ? ` (NIP. ${config.kepalaSekolahNip})`
            : ''}
        </span>
      </div>
    </div>
  );
};
