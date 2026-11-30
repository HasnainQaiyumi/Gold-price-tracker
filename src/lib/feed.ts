import type { DailyClose } from './types';

export interface Quote {
  usd: number; // USD per troy oz
  at: string; // provider timestamp (ISO)
}

async function getJson(url: string, timeoutMs = 6000): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

const sane = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 500 && n < 100000;

/** XAU/USD spot (gold-api.com). */
export async function fetchSpot(): Promise<Quote> {
  const j = (await getJson('https://api.gold-api.com/price/XAU')) as { price?: number; updatedAt?: string };
  if (!sane(j.price) || !j.updatedAt || Number.isNaN(Date.parse(j.updatedAt))) throw new Error('bad spot payload');
  return { usd: j.price, at: j.updatedAt };
}

/** Daily closes of COMEX gold futures (GC=F, USD per troy oz) from Yahoo's keyless chart API, about 2 years.
 *  Futures sit a little above spot (carry), so callers scale the series to the live spot price. No crypto source:
 *  the PAXG token history this replaced was removed (owner rule, 30 Nov 2026: no crypto anywhere). */
export async function fetchFuturesHistory(): Promise<DailyClose[]> {
  const j = (await getJson('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=2y&interval=1d', 12000)) as {
    chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] };
  };
  const r = j.chart?.result?.[0];
  const ts = r?.timestamp ?? [];
  const closes = r?.indicators?.quote?.[0]?.close ?? [];
  const byDay = new Map<string, number>();
  ts.forEach((t, i) => {
    const c = closes[i];
    if (sane(c) && Number.isFinite(t)) byDay.set(new Date(t * 1000).toISOString().slice(0, 10), c as number);
  });
  const out = [...byDay.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).map(([date, usd]) => ({ date, usd }));
  if (out.length < 90) throw new Error('not enough history');
  return out;
}
