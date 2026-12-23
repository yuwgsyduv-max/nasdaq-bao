export function formatCurrency(value: number, hide = false, showSign = false): string {
  if (hide) return '****';
  if (!Number.isFinite(value)) return '--';
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (showSign) {
    if (value > 0.004) return `+${formatted}`;
    if (value < -0.004) return `-${formatted}`;
    return '0.00';
  }
  return value < -0.004 ? `-${formatted}` : formatted;
}

export function formatSplitCurrency(value: number, hide = false): { intPart: string; decPart: string } {
  if (hide) return { intPart: '****', decPart: '' };
  if (!Number.isFinite(value)) return { intPart: '--', decPart: '' };
  const abs = Math.abs(value);
  const fixed = abs.toFixed(2);
  const [rawInt, dec] = fixed.split('.');
  const formattedInt = Number(rawInt).toLocaleString('zh-CN');
  const sign = value < -0.004 ? '-' : '';
  return {
    intPart: `${sign}${formattedInt}`,
    decPart: `.${dec}`,
  };
}

export function formatCompactProfit(value: number, hide = false): string {
  if (hide) return '**';
  if (!Number.isFinite(value)) return '--';
  const sign = value > 0.004 ? '+' : value < -0.004 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 10000) return `${sign}${(abs / 10000).toFixed(1)}w`;
  if (abs >= 1000) return `${sign}${Math.round(abs)}`;
  return `${sign}${abs.toFixed(0)}`;
}

export function formatPercent(decimalValue: number | null, showSign = true, digits = 2): string {
  if (decimalValue === null || !Number.isFinite(decimalValue)) return '--';
  const pct = decimalValue * 100;
  const zeroThreshold = 0.5 * Math.pow(10, -digits);
  if (Math.abs(pct) < zeroThreshold) {
    return digits > 0 ? `0.${'0'.repeat(digits)}%` : '0%';
  }
  const formatted = Math.abs(pct).toFixed(digits);
  if (!showSign) return `${pct < 0 ? '-' : ''}${formatted}%`;
  return pct > 0 ? `+${formatted}%` : `-${formatted}%`;
}

export function formatNav(nav: number, digits = 4): string {
  if (!Number.isFinite(nav) || nav <= 0) return '--';
  return nav.toFixed(digits);
}

export function formatShares(shares: number, hide = false): string {
  if (hide) return '****';
  if (!Number.isFinite(shares)) return '--';
  return shares.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function getTrendStyle(value: number): { color: string } {
  if (!Number.isFinite(value) || Math.abs(value) < 0.00005) {
    return { color: 'var(--text-secondary)' };
  }
  return { color: value > 0 ? 'var(--color-up)' : 'var(--color-down)' };
}

export function getTrendBadgeStyle(value: number): { color: string; backgroundColor: string } {
  if (!Number.isFinite(value) || Math.abs(value) < 0.00005) {
    return { color: 'var(--text-secondary)', backgroundColor: 'var(--bg-trough)' };
  }
  return value > 0
    ? { color: 'var(--color-up-ink)', backgroundColor: 'var(--color-up-bg)' }
    : { color: 'var(--color-down-ink)', backgroundColor: 'var(--color-down-bg)' };
}

export function formatShortTime(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * 4-step soft tactile pastel heatmap for profit calendar.
 */
export function getCalendarHeatStyle(
  profit: number,
  maxAbs: number,
  colorScheme: 'cn' | 'us'
): { backgroundColor: string; color: string } {
  if (!Number.isFinite(profit) || Math.abs(profit) < 0.01) {
    return { backgroundColor: '#F4F4F2', color: '#8A8A86' };
  }
  const ratio = Math.abs(profit) / Math.max(120, maxAbs);
  const tier = ratio > 0.72 ? 3 : ratio > 0.44 ? 2 : ratio > 0.2 ? 1 : 0;

  if (colorScheme === 'us') {
    // Avocado green up / Soft coral down
    if (profit > 0) {
      const bgs = ['#F1F9DA', '#EAF6C9', '#D9F097', '#C7E96E'];
      return { backgroundColor: bgs[tier], color: '#1D3B0A' };
    }
    const bgs = ['#FDF0F0', '#FCE8E8', '#F8CECE', '#F4B4B4'];
    return { backgroundColor: bgs[tier], color: '#9E2A2B' };
  }

  // Domestic: Soft coral up / Forest green down
  if (profit > 0) {
    const bgs = ['#FDF0F0', '#FCE8E8', '#F8D0D0', '#F4B7B7'];
    return { backgroundColor: bgs[tier], color: '#9E2A2B' };
  }
  const bgs = ['#EEF8F2', '#E6F5EC', '#CBEAD7', '#B2E0C3'];
  return { backgroundColor: bgs[tier], color: '#1B683A' };
}

export function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
