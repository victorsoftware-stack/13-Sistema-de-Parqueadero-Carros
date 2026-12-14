'use client';

import React, { useMemo } from 'react';

/**
 * Deterministic visual QR-style verification matrix for digital parking receipts.
 */
export function TicketQrSvg({ code, size = 108 }: { code: string; size?: number }) {
  const cells = useMemo(() => {
    const grid = 21;
    let hash = 2166136261;
    for (let i = 0; i < code.length; i++) {
      hash ^= code.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    const matrix: boolean[][] = Array.from({ length: grid }, () =>
      Array<boolean>(grid).fill(false)
    );

    const drawFinder = (ox: number, oy: number) => {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const border = x === 0 || y === 0 || x === 6 || y === 6;
          const center = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          matrix[oy + y][ox + x] = border || center;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(grid - 7, 0);
    drawFinder(0, grid - 7);

    let seed = hash >>> 0;
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const inFinder =
          (x < 8 && y < 8) ||
          (x >= grid - 8 && y < 8) ||
          (x < 8 && y >= grid - 8);
        if (inFinder) continue;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        matrix[y][x] = ((seed >>> 24) & 1) === 1;
      }
    }

    const rects: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        if (matrix[y][x]) rects.push({ x, y });
      }
    }
    return rects;
  }, [code]);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 23 23"
      role="img"
      aria-label={`QR ${code}`}
      className="rounded-lg border border-slate-200 bg-white p-1.5"
    >
      <rect width="23" height="23" fill="#ffffff" />
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x + 1}
          y={c.y + 1}
          width="1"
          height="1"
          fill="#0f172a"
        />
      ))}
    </svg>
  );
}
