'use client';

import React, { useState } from 'react';
import {
  Check,
  DollarSign,
  History,
  MapPin,
  Plus,
  Shield,
  Users,
} from 'lucide-react';
import type {
  AuditLogEntry,
  Locale,
  ParkingSpot,
  PublicUser,
  Role,
  SpotType,
  TariffConfig,
} from '@/domain/types';
import { DICTIONARY, formatDateTime } from '@/i18n/dictionary';

type AdminTab = 'tariffs' | 'spots' | 'users' | 'audit';

export function AdminSettingsView({
  locale,
  tariffs,
  spots,
  users,
  auditLogs,
  currentUserId,
  onRefresh,
}: {
  locale: Locale;
  tariffs: TariffConfig[];
  spots: ParkingSpot[];
  users: PublicUser[];
  auditLogs: AuditLogEntry[];
  currentUserId: number;
  onRefresh: () => void;
}) {
  const t = DICTIONARY[locale];
  const [tab, setTab] = useState<AdminTab>('tariffs');

  // Editable tariffs state
  const [draftTariffs, setDraftTariffs] = useState<Record<string, TariffConfig>>(() =>
    Object.fromEntries(tariffs.map((tr) => [tr.vehicleType, tr]))
  );
  const [savedType, setSavedType] = useState<string | null>(null);

  // Add spot form
  const [newSpotCode, setNewSpotCode] = useState('');
  const [newSpotZone, setNewSpotZone] = useState<'A' | 'B' | 'C'>('A');
  const [newSpotFloor, setNewSpotFloor] = useState(1);
  const [newSpotType, setNewSpotType] = useState<SpotType>('COVERED');
  const [spotMsg, setSpotMsg] = useState<string | null>(null);

  // Add user form
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uDoc, setUDoc] = useState('');
  const [uRole, setURole] = useState<Role>('OPERATOR');
  const [userMsg, setUserMsg] = useState<string | null>(null);

  async function saveTariff(vehicleType: string) {
    const tr = draftTariffs[vehicleType];
    if (!tr) return;
    const res = await fetch('/api/tariffs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vehicleType: tr.vehicleType,
        dayHourlyRate: Number(tr.dayHourlyRate),
        nightHourlyRate: Number(tr.nightHourlyRate),
        nightFlatCap: tr.nightFlatCap !== null ? Number(tr.nightFlatCap) : null,
        graceMinutes: Number(tr.graceMinutes),
        billingIncrementMinutes: Number(tr.billingIncrementMinutes),
        dayStartHour: Number(tr.dayStartHour),
        nightStartHour: Number(tr.nightStartHour),
      }),
    });
    if (res.ok) {
      setSavedType(vehicleType);
      setTimeout(() => setSavedType(null), 2000);
      onRefresh();
    }
  }

  async function changeSpotStatus(
    spotId: number,
    status: 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE'
  ) {
    const res = await fetch('/api/spots', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spotId, status }),
    });
    if (res.ok) onRefresh();
  }

  async function handleCreateSpot(e: React.FormEvent) {
    e.preventDefault();
    setSpotMsg(null);
    const res = await fetch('/api/spots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: newSpotCode,
        zone: newSpotZone,
        floorLevel: Number(newSpotFloor),
        spotType: newSpotType,
      }),
    });
    if (res.ok) {
      setNewSpotCode('');
      setSpotMsg(t.savedSuccess);
      onRefresh();
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setUserMsg(null);
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: uName,
        email: uEmail,
        password: uPass,
        phone: uPhone,
        documentId: uDoc,
        role: uRole,
        preferredLocale: locale,
      }),
    });
    if (res.ok) {
      setUName('');
      setUEmail('');
      setUPass('');
      setUPhone('');
      setUDoc('');
      setUserMsg(t.savedSuccess);
      onRefresh();
    }
  }

  async function handleToggleUser(userId: number, isActive: boolean) {
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, isActive }),
    });
    if (res.ok) onRefresh();
  }

  return (
    <div className="space-y-5">
      {/* Admin Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'tariffs', icon: DollarSign, label: t.adminTabs.tariffs },
            { id: 'spots', icon: MapPin, label: t.adminTabs.spots },
            { id: 'users', icon: Users, label: t.adminTabs.users },
            { id: 'audit', icon: History, label: t.adminTabs.audit },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. Tariffs */}
      {tab === 'tariffs' ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="pb-3 font-bold">{t.vehicleType}</th>
                  <th className="pb-3 font-bold">{t.dayRateHr} ($)</th>
                  <th className="pb-3 font-bold">{t.nightRateHr} ($)</th>
                  <th className="pb-3 font-bold">{t.nightCap} ($)</th>
                  <th className="pb-3 font-bold">{t.graceMin}</th>
                  <th className="pb-3 font-bold">{t.incrementMin}</th>
                  <th className="pb-3 text-right font-bold" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tariffs.map((tr) => {
                  const draft = draftTariffs[tr.vehicleType] ?? tr;
                  const saved = savedType === tr.vehicleType;
                  return (
                    <tr key={tr.vehicleType}>
                      <td className="py-3 font-extrabold text-slate-900 dark:text-white">
                        {t.vehicleTypes[tr.vehicleType]}
                      </td>
                      <td className="py-3">
                        <input
                          type="number"
                          step="0.25"
                          value={draft.dayHourlyRate}
                          onChange={(e) =>
                            setDraftTariffs((prev) => ({
                              ...prev,
                              [tr.vehicleType]: {
                                ...draft,
                                dayHourlyRate: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold dark:border-slate-700 dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-3">
                        <input
                          type="number"
                          step="0.25"
                          value={draft.nightHourlyRate}
                          onChange={(e) =>
                            setDraftTariffs((prev) => ({
                              ...prev,
                              [tr.vehicleType]: {
                                ...draft,
                                nightHourlyRate: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold dark:border-slate-700 dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-3">
                        <input
                          type="number"
                          step="0.5"
                          value={draft.nightFlatCap ?? ''}
                          onChange={(e) =>
                            setDraftTariffs((prev) => ({
                              ...prev,
                              [tr.vehicleType]: {
                                ...draft,
                                nightFlatCap: e.target.value === '' ? null : Number(e.target.value),
                              },
                            }))
                          }
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold dark:border-slate-700 dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-3">
                        <input
                          type="number"
                          value={draft.graceMinutes}
                          onChange={(e) =>
                            setDraftTariffs((prev) => ({
                              ...prev,
                              [tr.vehicleType]: {
                                ...draft,
                                graceMinutes: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold dark:border-slate-700 dark:bg-slate-950"
                        />
                      </td>
                      <td className="py-3">
                        <select
                          value={draft.billingIncrementMinutes}
                          onChange={(e) =>
                            setDraftTariffs((prev) => ({
                              ...prev,
                              [tr.vehicleType]: {
                                ...draft,
                                billingIncrementMinutes: Number(e.target.value),
                              },
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono font-bold dark:border-slate-700 dark:bg-slate-950"
                        >
                          {[1, 15, 30, 60].map((v) => (
                            <option key={v} value={v}>
                              {v} min
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void saveTariff(tr.vehicleType)}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-bold text-white transition ${
                            saved ? 'bg-emerald-600' : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          {saved ? <Check className="h-3.5 w-3.5" /> : null}
                          <span>{saved ? t.savedSuccess : t.saveTariff}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* 2. Spots Management */}
      {tab === 'spots' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateSpot}
            className="flex flex-wrap items-end gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div>
              <label className="mb-1 block text-xs font-bold">{t.spotCode}</label>
              <input
                type="text"
                required
                value={newSpotCode}
                onChange={(e) => setNewSpotCode(e.target.value.toUpperCase())}
                placeholder="A-09"
                className="w-28 rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-bold uppercase dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Zona</label>
              <select
                value={newSpotZone}
                onChange={(e) => setNewSpotZone(e.target.value as 'A' | 'B' | 'C')}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="A">Zona A</option>
                <option value="B">Zona B</option>
                <option value="C">Zona C</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">{t.floor}</label>
              <input
                type="number"
                min={1}
                max={5}
                value={newSpotFloor}
                onChange={(e) => setNewSpotFloor(Number(e.target.value))}
                className="w-20 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Tipo</label>
              <select
                value={newSpotType}
                onChange={(e) => setNewSpotType(e.target.value as SpotType)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
              >
                {(['STANDARD', 'COVERED', 'EV', 'VIP', 'ACCESSIBLE'] as const).map((st) => (
                  <option key={st} value={st}>
                    {t.spotTypes[st]}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              <span>{t.addSpotBtn}</span>
            </button>
            {spotMsg ? (
              <span className="text-xs font-bold text-emerald-600">{spotMsg}</span>
            ) : null}
          </form>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {spots.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
                    {s.code}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {t.spotTypes[s.spotType]} · {t.floor} {s.floorLevel}
                  </p>
                </div>
                {s.status === 'OCCUPIED' ? (
                  <span className="rounded-lg bg-blue-100 px-2 py-1 font-mono text-[11px] font-bold text-blue-800 dark:bg-blue-500/20 dark:text-blue-300">
                    {s.activeSession?.plate ?? t.spotStatuses.OCCUPIED}
                  </span>
                ) : (
                  <select
                    value={s.status}
                    onChange={(e) =>
                      void changeSpotStatus(
                        s.id,
                        e.target.value as 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE'
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="AVAILABLE">{t.spotStatuses.AVAILABLE}</option>
                    <option value="RESERVED">{t.spotStatuses.RESERVED}</option>
                    <option value="MAINTENANCE">{t.spotStatuses.MAINTENANCE}</option>
                  </select>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 3. Users & Roles */}
      {tab === 'users' ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <form
            onSubmit={handleCreateUser}
            className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
          >
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {t.createUserTitle}
            </h3>
            <input
              type="text"
              required
              placeholder={t.ownerName}
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="email"
              required
              placeholder={t.email}
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder={t.password}
              value={uPass}
              onChange={(e) => setUPass(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder={t.ownerDocument}
                value={uDoc}
                onChange={(e) => setUDoc(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="tel"
                required
                placeholder={t.ownerPhone}
                value={uPhone}
                onChange={(e) => setUPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as Role)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="OPERATOR">{t.roles.OPERATOR}</option>
              <option value="ADMIN">{t.roles.ADMIN}</option>
              <option value="CUSTOMER">{t.roles.CUSTOMER}</option>
            </select>
            <button
              type="submit"
              className="w-full rounded-xl bg-blue-600 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700"
            >
              {t.createUserBtn}
            </button>
            {userMsg ? (
              <p className="text-xs font-bold text-emerald-600">{userMsg}</p>
            ) : null}
          </form>

          <div className="space-y-2.5 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
            {users.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 p-3 dark:border-slate-800"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {u.fullName}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      <Shield className="h-3 w-3 text-blue-600" />
                      {t.roles[u.role]}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {u.email} · {u.phone} · <span className="font-mono">{u.documentId}</span>
                  </p>
                </div>
                {u.id !== currentUserId ? (
                  <button
                    type="button"
                    onClick={() => void handleToggleUser(u.id, !u.isActive)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                      u.isActive
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-rose-50 hover:text-rose-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700 hover:bg-emerald-50 hover:text-emerald-700 dark:bg-rose-500/15 dark:text-rose-300'
                    }`}
                  >
                    {u.isActive ? t.active : t.inactive}
                  </button>
                ) : (
                  <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    {t.active}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 4. Audit Trail */}
      {tab === 'audit' ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            {t.auditLogTitle}
          </h3>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                    {log.action}
                  </span>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {log.actorName || 'System'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {log.entityType}#{log.entityId}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {formatDateTime(log.createdAt, locale)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
