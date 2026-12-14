'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import type { Locale, ShiftType } from '@/domain/types';
import { DICTIONARY } from '@/i18n/dictionary';

export function LicensePlateBadge({
  plate,
  size = 'md',
}: {
  plate: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeClasses =
    size === 'sm'
      ? 'px-2 py-0.5 text-[11px] tracking-wider'
      : size === 'lg'
      ? 'px-3.5 py-1.5 text-base tracking-[0.16em]'
      : 'px-2.5 py-1 text-xs tracking-[0.12em]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border-2 border-slate-900 bg-amber-300 font-mono font-extrabold text-slate-950 shadow-xs dark:border-amber-200/80 dark:bg-amber-400 ${sizeClasses}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-slate-900/70" />
      <span>{plate}</span>
      <span className="h-1.5 w-1.5 rounded-full bg-slate-900/70" />
    </span>
  );
}

export function ShiftBadge({
  shiftType,
  locale,
  compact = false,
}: {
  shiftType: ShiftType;
  locale: Locale;
  compact?: boolean;
}) {
  const t = DICTIONARY[locale];
  const isDay = shiftType === 'DAY';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${
        isDay
          ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30'
          : 'bg-indigo-100 text-indigo-900 ring-1 ring-indigo-300/80 dark:bg-indigo-500/20 dark:text-indigo-300 dark:ring-indigo-400/30'
      }`}
    >
      {isDay ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      <span>{t.shifts[shiftType]}</span>
    </span>
  );
}
