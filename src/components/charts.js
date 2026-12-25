import { escapeHtml, formatRupiah } from '../utils/format.js';

export function buildOutstandingLineChart(series, labels) {
  const width = 680;
  const height = 228;
  const pad = { top: 18, right: 18, bottom: 34, left: 18 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxVal = Math.max(...series.current, ...series.previous) * 1.1;
  const stepX = innerW / (series.current.length - 1);

  const toX = (i) => pad.left + i * stepX;
  const toY = (v) => pad.top + innerH - (v / maxVal) * innerH;

  const currPts = series.current.map((v, i) => [toX(i), toY(v)]);
  const prevPts = series.previous.map((v, i) => [toX(i), toY(v)]);

  const currPath = currPts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const prevPath = prevPts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const areaPath = `${currPath} L${toX(series.current.length - 1).toFixed(1)},${(pad.top + innerH).toFixed(1)} L${pad.left.toFixed(1)},${(pad.top + innerH).toFixed(1)} Z`;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = (pad.top + innerH * ratio).toFixed(1);
      return `<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="var(--chart-grid)" stroke-width="1" />`;
    })
    .join('');

  const xLabels = labels
    .map((lbl, i) => {
      const x = toX(i * 2).toFixed(1);
      const anchor = i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle';
      return `<text x="${x}" y="${height - 8}" text-anchor="${anchor}" fill="var(--ink-secondary)" font-size="12">${escapeHtml(lbl)}</text>`;
    })
    .join('');

  const pointsHtml = currPts
    .map(([x, y], i) => {
      const weekLabel = series.weekNames[i];
      return `
        <g class="line-point-hit" tabindex="0" role="button" data-week-index="${i}"
           aria-label="Minggu ${escapeHtml(weekLabel)}: Tahun ini ${formatRupiah(series.current[i])}, tahun lalu ${formatRupiah(series.previous[i])}">
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="transparent" />
          <circle class="line-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="var(--accent)" stroke="var(--bg-surface)" stroke-width="2" opacity="0" />
        </g>
      `;
    })
    .join('');

  return `
    <div class="chart-wrap">
      <svg class="line-chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Grafik tren outstanding mingguan tahun ini dibandingkan tahun lalu">
        <defs>
          <linearGradient id="outstanding-area-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--chart-area-top)" />
            <stop offset="100%" stop-color="var(--chart-area-bottom)" />
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${areaPath}" fill="url(#outstanding-area-grad)" />
        <path d="${prevPath}" fill="none" stroke="var(--accent-line-secondary)" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${currPath}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        <line x1="${pad.left}" y1="${(pad.top + innerH).toFixed(1)}" x2="${width - pad.right}" y2="${(pad.top + innerH).toFixed(1)}" stroke="var(--ink-secondary)" stroke-width="1" stroke-opacity="0.5" />
        ${xLabels}
        ${pointsHtml}
      </svg>
      <p class="chart-tooltip" id="outstanding-tooltip">Arahkan kursor atau fokuskan titik grafik untuk melihat nilai mingguan.</p>
    </div>
  `;
}

export function buildStatusDonutChart(segments, activeFilter) {
  const size = 168;
  const cx = size / 2;
  const cy = size / 2;
  const r = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * r;
  const gap = 3;

  let offset = 0;
  const arcs = segments
    .map((seg) => {
      const length = (seg.percent / 100) * circumference;
      const dash = Math.max(0, length - gap);
      const isSelected = activeFilter === seg.filterKey;
      const html = `
        <circle
          class="donut-segment"
          cx="${cx}" cy="${cy}" r="${r}"
          fill="none"
          stroke="${seg.color}"
          stroke-width="${isSelected ? strokeWidth + 4 : strokeWidth}"
          stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
          tabindex="0"
          role="button"
          data-status-filter="${escapeHtml(seg.filterKey)}"
          aria-label="${escapeHtml(seg.label)} ${seg.percent}%"
        />
      `;
      offset += length;
      return html;
    })
    .join('');

  const legendHtml = segments
    .map((seg) => {
      const isActive = activeFilter === seg.filterKey;
      return `
        <button type="button" class="donut-legend-btn ${isActive ? 'is-active' : ''}" data-status-filter="${escapeHtml(seg.filterKey)}">
          <span class="legend-left">
            <span class="legend-swatch" style="background:${seg.color};" aria-hidden="true"></span>
            <span>${escapeHtml(seg.label)}</span>
          </span>
          <span class="tabular-nums">${seg.percent}%</span>
        </button>
      `;
    })
    .join('');

  const centerSeg = segments.find((s) => s.filterKey === activeFilter) || null;
  const centerVal = centerSeg ? `${centerSeg.percent}%` : '100%';
  const centerLbl = centerSeg ? centerSeg.shortLabel : 'Total PO/SP';

  return `
    <div class="donut-chart-layout">
      <div class="donut-svg-wrap">
        <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="Proporsi status PO dan SP">
          ${arcs}
        </svg>
        <div class="donut-center">
          <span class="donut-center-value tabular-nums">${escapeHtml(centerVal)}</span>
          <span class="donut-center-label">${escapeHtml(centerLbl)}</span>
        </div>
      </div>
      <div class="donut-legend">${legendHtml}</div>
    </div>
  `;
}

export function buildBusiestDaysChart(days, activeDay) {
  const width = 260;
  const height = 212;
  const maxVal = Math.max(...days.map((d) => d.value));
  const topPad = 14;
  const botPad = 30;
  const usableH = height - topPad - botPad;
  const barW = 19;
  const gap = (width - days.length * barW) / (days.length + 1);

  const bars = days
    .map((day, idx) => {
      const x = gap + idx * (barW + gap);
      const h = (day.value / maxVal) * usableH;
      const y = height - botPad - h;
      const isPeak = day.peak;
      const isActive = activeDay === day.label;
      const fill = isPeak || isActive ? 'var(--chart-amber)' : 'var(--accent)';
      return `
        <g class="bar-hit" tabindex="0" role="button" data-day="${escapeHtml(day.label)}"
           aria-label="${escapeHtml(day.label)}: ${day.value} aktivitas verifikasi">
          <rect x="${(x - 4).toFixed(1)}" y="0" width="${(barW + 8).toFixed(1)}" height="${height - botPad}" fill="transparent" />
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" rx="5" fill="${fill}" opacity="${activeDay && !isActive ? '0.62' : '1'}" />
          <text x="${(x + barW / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="${isActive ? 'var(--ink-primary)' : 'var(--ink-secondary)'}" font-weight="${isActive ? '700' : '500'}" font-size="12">${escapeHtml(day.label)}</text>
        </g>
      `;
    })
    .join('');

  const selected = days.find((d) => d.label === activeDay);
  const infoText = selected
    ? `<strong>${escapeHtml(selected.label)}</strong>: ${selected.value} dokumen diproses (sampel).`
    : 'Klik atau arahkan kursor ke batang hari.';

  return `
    <div class="chart-wrap">
      <svg class="bar-chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Aktivitas verifikasi per hari kerja">
        ${bars}
      </svg>
      <p class="chart-tooltip" id="busiest-tooltip">${infoText}</p>
    </div>
  `;
}
