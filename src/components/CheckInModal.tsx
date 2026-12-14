'use client';

import React, { useMemo, useState } from 'react';
import { Camera, Car, Check, ClipboardCheck, MapPin, Upload, User, X } from 'lucide-react';
import type { Locale, ParkingSpot, ShiftRecord, VehicleType } from '@/domain/types';
import { PRESET_CAR_PHOTOS } from '@/domain/car-catalog';
import { DICTIONARY } from '@/i18n/dictionary';
import { LicensePlateBadge, ShiftBadge } from '@/components/LicensePlateBadge';
import { compressImageToWebp } from '@/lib/image-compress';

const INSPECTION_KEYS = [
  'NO_DAMAGE',
  'FRONT_SCRATCH',
  'SIDE_DENT',
  'BUMPER_MARK',
  'GLASS_OK',
  'VALUABLES_DECLARED',
  'EV_CABLE',
] as const;

const VEHICLE_TYPES: VehicleType[] = [
  'SEDAN',
  'SUV',
  'PICKUP',
  'HATCHBACK',
  'EV',
  'MOTORCYCLE',
];

export function CheckInModal({
  locale,
  spots,
  activeShift,
  initialSpotId,
  onClose,
  onSuccess,
}: {
  locale: Locale;
  spots: ParkingSpot[];
  activeShift: ShiftRecord | null;
  initialSpotId?: number | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const t = DICTIONARY[locale];
  const availableSpots = useMemo(
    () => spots.filter((s) => s.status === 'AVAILABLE'),
    [spots]
  );

  const [plate, setPlate] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('SUV');
  const [brand, setBrand] = useState('Toyota');
  const [model, setModel] = useState('RAV4 Hybrid');
  const [color, setColor] = useState(locale === 'es' ? 'Blanco Perla' : 'Pearl White');
  const [photoUrl, setPhotoUrl] = useState(PRESET_CAR_PHOTOS[0].url);
  const [uploading, setUploading] = useState(false);

  const [ownerFullName, setOwnerFullName] = useState('');
  const [ownerDocumentId, setOwnerDocumentId] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');

  const [spotId, setSpotId] = useState<number>(
    initialSpotId ?? availableSpots[0]?.id ?? 0
  );
  const [notes, setNotes] = useState('');
  const [inspectionChecklist, setInspectionChecklist] = useState<string[]>(['NO_DAMAGE']);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleInspection(key: string) {
    setInspectionChecklist((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (key === 'NO_DAMAGE') return ['NO_DAMAGE'];
      return [...prev.filter((k) => k !== 'NO_DAMAGE'), key];
    });
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setUploading(true);
    setError(null);
    try {
      const optimizedFile = await compressImageToWebp(rawFile);
      const form = new FormData();
      form.append('file', optimizedFile);
      const res = await fetch('/api/uploads', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        setError(t.errors[data.error] ?? t.errors.SERVER_ERROR);
        return;
      }
      setPhotoUrl(data.url);
    } catch {
      setError(t.errors.SERVER_ERROR);
    } finally {
      setUploading(false);
    }
  }

  function applyPreset(presetId: string) {
    const preset = PRESET_CAR_PHOTOS.find((p) => p.id === presetId);
    if (!preset) return;
    setPhotoUrl(preset.url);
    setVehicleType(preset.vehicleType);
    setBrand(preset.defaultBrand);
    setModel(preset.defaultModel);
    setColor(locale === 'es' ? preset.defaultColorEs : preset.defaultColorEn);

    // Recommend an EV bay automatically if EV chosen
    if (preset.vehicleType === 'EV') {
      const evSpot = availableSpots.find((s) => s.spotType === 'EV');
      if (evSpot) setSpotId(evSpot.id);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!spotId) {
      setError(t.errors.SPOT_NOT_AVAILABLE);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plate,
          brand,
          model,
          color,
          vehicleType,
          photoUrl,
          ownerFullName,
          ownerDocumentId,
          ownerPhone,
          ownerEmail,
          spotId: Number(spotId),
          notes,
          inspectionChecklist,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(t.errors[data.error] ?? t.errors.SERVER_ERROR);
        return;
      }
      onSuccess();
      onClose();
    } catch {
      setError(t.errors.SERVER_ERROR);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {t.checkInTitle}
              </h2>
              {activeShift ? (
                <ShiftBadge shiftType={activeShift.shiftType} locale={locale} compact />
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {t.checkInSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* 1. Photo Capture / Presets */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Camera className="h-4 w-4 text-blue-600" />
                {t.vehiclePhoto}
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-blue-700">
                <Upload className="h-3.5 w-3.5" />
                <span>{uploading ? t.uploadingPhoto : t.uploadOrCamera}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="mt-3 grid gap-4 sm:grid-cols-12">
              <div className="relative h-44 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 sm:col-span-5 dark:border-slate-700">
                <img
                  src={photoUrl}
                  alt="Vehicle preview"
                  className="h-full w-full object-cover"
                />
                {plate.trim() ? (
                  <div className="absolute bottom-2 left-2">
                    <LicensePlateBadge plate={plate.toUpperCase()} size="sm" />
                  </div>
                ) : null}
              </div>

              <div className="sm:col-span-7">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {t.orPickPreset}
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {PRESET_CAR_PHOTOS.map((preset) => {
                    const selected = photoUrl === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset.id)}
                        className={`group relative overflow-hidden rounded-xl border-2 text-left transition ${
                          selected
                            ? 'border-blue-600 ring-2 ring-blue-500/30'
                            : 'border-transparent hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={locale === 'es' ? preset.labelEs : preset.labelEn}
                          className="h-16 w-full object-cover"
                        />
                        <div className="bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white truncate">
                          {locale === 'es' ? preset.labelEs : preset.labelEn}
                        </div>
                        {selected ? (
                          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Vehicle Info */}
          <div>
            <h3 className="mb-3 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <Car className="h-4 w-4 text-blue-600" />
              {t.vehicleSection}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.plate} *
                </label>
                <input
                  type="text"
                  required
                  value={plate}
                  onChange={(e) => setPlate(e.target.value.toUpperCase())}
                  placeholder="ABC-123"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-extrabold uppercase tracking-wider text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.vehicleType} *
                </label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {VEHICLE_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {t.vehicleTypes[vt]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.brand} *
                </label>
                <input
                  type="text"
                  required
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.model} *
                </label>
                <input
                  type="text"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.color} *
                </label>
                <input
                  type="text"
                  required
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* 3. Owner Details */}
          <div>
            <h3 className="mb-3 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <User className="h-4 w-4 text-emerald-600" />
              {t.ownerSection}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.ownerName} *
                </label>
                <input
                  type="text"
                  required
                  value={ownerFullName}
                  onChange={(e) => setOwnerFullName(e.target.value)}
                  placeholder="Ej: Mariana López"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.ownerDocument} *
                </label>
                <input
                  type="text"
                  required
                  value={ownerDocumentId}
                  onChange={(e) => setOwnerDocumentId(e.target.value.toUpperCase())}
                  placeholder="CC-1029384756"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.ownerPhone} *
                </label>
                <input
                  type="tel"
                  required
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  placeholder="+57 310 555 9876"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t.ownerEmail}
                </label>
                <input
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* 4. Parking Spot Picker & Notes */}
          <div>
            <h3 className="mb-3 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <MapPin className="h-4 w-4 text-amber-600" />
              {t.spotSection}
            </h3>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {availableSpots.map((spot) => {
                const selected = spot.id === spotId;
                return (
                  <button
                    key={spot.id}
                    type="button"
                    onClick={() => setSpotId(spot.id)}
                    className={`rounded-xl border px-2 py-2 text-center transition ${
                      selected
                        ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                    }`}
                  >
                    <div className="font-mono text-xs font-extrabold">{spot.code}</div>
                    <div
                      className={`text-[10px] ${
                        selected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t.spotTypes[spot.spotType]}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4">
              <span className="mb-2 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                {t.inspectionChecklistTitle}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {INSPECTION_KEYS.map((key) => {
                  const active = inspectionChecklist.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleInspection(key)}
                      className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                        active
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'border border-slate-200 bg-white text-slate-600 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {t.inspectionItems[key]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3">
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                {t.notes}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.notesPlaceholder}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {t.close}
            </button>
            <button
              type="submit"
              disabled={submitting || uploading || availableSpots.length === 0}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? t.saving : t.confirmCheckIn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
