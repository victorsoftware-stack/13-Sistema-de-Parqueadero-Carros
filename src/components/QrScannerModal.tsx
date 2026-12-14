'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, QrCode, Search, X } from 'lucide-react';
import type { Locale, ParkingSessionDetail } from '@/domain/types';
import { DICTIONARY } from '@/i18n/dictionary';

interface BarcodeDetectorResult {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options: { formats: string[] }) => BarcodeDetectorLike;
  }
}

export function QrScannerModal({
  locale,
  onClose,
  onSessionFound,
}: {
  locale: Locale;
  onClose: () => void;
  onSessionFound: (session: ParkingSessionDetail) => void;
}) {
  const t = DICTIONARY[locale];
  const [codeInput, setCodeInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(true);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const lookupCode = useCallback(
    async (raw: string) => {
      const cleaned = raw.trim();
      if (cleaned.length < 3) return;
      setSearching(true);
      setError(null);
      try {
        const res = await fetch(`/api/sessions/scan?code=${encodeURIComponent(cleaned)}`);
        const data = await res.json();
        if (res.ok && data.found && data.session) {
          stopCamera();
          onSessionFound(data.session as ParkingSessionDetail);
          onClose();
        } else {
          setError(t.scannerNotFound);
        }
      } catch {
        setError(t.errors.SERVER_ERROR);
      } finally {
        setSearching(false);
      }
    },
    [onClose, onSessionFound, stopCamera, t.errors.SERVER_ERROR, t.scannerNotFound]
  );

  async function startCamera() {
    setError(null);
    if (
      typeof window === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.BarcodeDetector
    ) {
      setCameraSupported(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }

        const tick = async () => {
          if (!videoRef.current || !streamRef.current) return;
          if (videoRef.current.readyState >= 2) {
            try {
              const results = await detector.detect(videoRef.current);
              const val = results[0]?.rawValue;
              if (val) {
                setCodeInput(val);
                void lookupCode(val);
                return;
              }
            } catch {
              // ignore transient frame error
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      });
    } catch {
      setCameraSupported(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {t.scannerTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.scannerSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Camera Preview Area */}
          {cameraActive ? (
            <div className="relative overflow-hidden rounded-2xl border border-blue-500 bg-slate-950">
              <video ref={videoRef} playsInline muted className="h-60 w-full object-cover" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-40 w-40 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-xl bg-slate-950/80 px-3 py-1.5 text-xs font-bold text-white"
              >
                <CameraOff className="h-3.5 w-3.5" />
                <span>{t.scannerStopCamera}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void startCamera()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50/60 py-5 text-sm font-extrabold text-blue-700 transition hover:bg-blue-50 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300"
            >
              <Camera className="h-5 w-5" />
              <span>{t.scannerStartCamera}</span>
            </button>
          )}

          {!cameraSupported ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              {t.scannerUnsupported}
            </p>
          ) : null}

          {/* Manual Receipt / Ticket / Plate Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookupCode(codeInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder={t.scannerPlaceholder}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm font-bold uppercase text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={searching}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Search className="h-4 w-4" />
              <span>{t.searchPlate}</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span>{locale === 'es' ? 'Probar recibo/placa:' : 'Try receipt/plate:'}</span>
            {['REC-2026-0105', 'BMW-770', 'KLM-482'].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setCodeInput(sample);
                  void lookupCode(sample);
                }}
                className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {sample}
              </button>
            ))}
          </div>

          {error ? (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              {error}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
