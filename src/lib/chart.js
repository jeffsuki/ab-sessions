// Dependency-free line chart rendered to an SVG string, so the same drawing is
// used on screen and (rasterised to PNG) inside the Word report.
import { recordColumns, recordCounts, promptStyle } from "./logic.js";
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A data point drawn in the series' own shape (square, triangle, circle, diamond); light = pale fill with a coloured outline.
export function markSvg(s, x, y, r = 4.5) {
  const fill = s.light ? `fill="${s.color}" fill-opacity=".3" stroke="${s.color}" stroke-width="1.5"` : `fill="${s.color}"`;
  const f = n => Math.round(n * 10) / 10;
  switch (s.shape) {
    case "square": return `<rect x="${f(x - r)}" y="${f(y - r)}" width="${f(r * 2)}" height="${f(r * 2)}" rx="1" ${fill}/>`;
    case "triangle": return `<path d="M${f(x)} ${f(y - r * 1.15)}L${f(x + r * 1.15)} ${f(y + r)}L${f(x - r * 1.15)} ${f(y + r)}Z" ${fill}/>`;
    case "diamond": return `<path d="M${f(x)} ${f(y - r * 1.25)}L${f(x + r * 1.25)} ${f(y)}L${f(x)} ${f(y + r * 1.25)}L${f(x - r * 1.25)} ${f(y)}Z" ${fill}/>`;
    default: return `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" ${fill}/>`;
  }
}

// series: [{ name, color, shape?, light?, points: [{ x, y }] }]  x = category label (date)
// phaseLines: [{ x, label }]   goal: number | null
export function chartSvg({ series, phaseLines = [], goal = null, yLabel = "", width = 760, height = 300 }) {
  const xs = [...new Set(series.flatMap(s => s.points.map(p => p.x)).concat(phaseLines.map(p => p.x)))].sort();
  const pad = { l: 46, r: 16, t: 16, b: 46 };
  const W = width - pad.l - pad.r, H = height - pad.t - pad.b;
  const maxY = Math.max(1, goal || 0, ...series.flatMap(s => s.points.map(p => Number(p.y) || 0)));
  const top = maxY <= 5 ? 5 : maxY <= 10 ? 10 : maxY <= 100 && maxY > 20 ? 100 : Math.ceil(maxY / 10) * 10;
  const X = x => pad.l + (xs.length <= 1 ? W / 2 : (xs.indexOf(x) / (xs.length - 1)) * W);
  const Y = y => pad.t + H - (Math.min(y, top) / top) * H;
  const font = 'font-family="Poppins, Arial, sans-serif"';
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/>`;
  for (let i = 0; i <= 5; i++) {
    const v = (top / 5) * i, y = Y(v);
    o += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${y}" y2="${y}" stroke="#E2E8F0"/>`;
    o += `<text x="${pad.l - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#718096" ${font}>${Math.round(v * 10) / 10}</text>`;
  }
  const step = Math.max(1, Math.ceil(xs.length / 10));
  xs.forEach((x, i) => {
    if (i % step) return;
    const label = /^\d{4}-\d{2}-\d{2}$/.test(x) ? `${x.slice(8)}/${x.slice(5, 7)}` : x;
    o += `<text x="${X(x)}" y="${height - pad.b + 18}" text-anchor="middle" font-size="11" fill="#718096" ${font}>${esc(label)}</text>`;
  });
  if (yLabel) o += `<text x="12" y="${pad.t + H / 2}" transform="rotate(-90 12 ${pad.t + H / 2})" text-anchor="middle" font-size="11" fill="#718096" ${font}>${esc(yLabel)}</text>`;
  if (goal !== null && goal !== undefined && goal <= top) {
    o += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${Y(goal)}" y2="${Y(goal)}" stroke="#8DC63F" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    o += `<text x="${width - pad.r}" y="${Y(goal) - 5}" text-anchor="end" font-size="10" fill="#5A8A1F" ${font}>goal</text>`;
  }
  phaseLines.forEach(p => {
    o += `<line x1="${X(p.x)}" x2="${X(p.x)}" y1="${pad.t}" y2="${pad.t + H}" stroke="#14293D" stroke-dasharray="3 3"/>`;
    o += `<text x="${X(p.x) + 4}" y="${pad.t + 10}" font-size="10" fill="#14293D" ${font}>${esc(p.label)}</text>`;
  });
  series.forEach(s => {
    const pts = [...s.points].sort((a, b) => (a.x < b.x ? -1 : 1));
    if (pts.length > 1) o += `<polyline fill="none" stroke="${s.color}" stroke-width="2" points="${pts.map(p => `${X(p.x)},${Y(p.y)}`).join(" ")}"/>`;
    pts.forEach(p => { o += markSvg(s, X(p.x), Y(p.y), 4.5); });
  });
  if (series.length > 1) {
    let lx = pad.l;
    series.forEach(s => {
      o += `${markSvg(s, lx + 5, height - 9, 5)}<text x="${lx + 14}" y="${height - 5}" font-size="11" fill="#14293D" ${font}>${esc(s.name)}</text>`;
      lx += 26 + String(s.name).length * 6.5;
    });
  }
  if (!xs.length) o += `<text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-size="12" fill="#A0AEC0" ${font}>No data yet</text>`;
  return o + "</svg>";
}

// Build chart input for one target from its recorded entries
// (each: { date, value, data }), oldest first.
// opts.mode "frequency" | "percentage" (per column), opts.only = one column code. Without opts the headline metric is drawn.
export function targetChart(target, entries, phaseLines = [], opts = {}) {
  const cfg = target.config || {};
  const lines = phaseLines.map(p => ({ x: p.line_date, label: p.label }));
  const cols = recordColumns(target);
  if (cols && (target.method === "prompting" || opts.mode)) {
    const pct = opts.mode === "percentage";
    const rows = entries.map(e => { const c = recordCounts(target, e.data) || {}; return { x: e.date, c, total: Object.values(c).reduce((a, b) => a + b, 0) }; });
    return {
      series: cols.filter(c => !opts.only || c.code === opts.only).map(c => { const st = promptStyle(c.code, c.color); return { name: c.code === "+" || c.code === "-" || c.code === "P" ? c.name : c.code, color: st.color === "#E4E4E4" ? "#BDBDBD" : st.color, shape: st.shape, light: st.light,
        points: rows.map(r => ({ x: r.x, y: pct ? (r.total ? Math.round((r.c[c.code] || 0) / r.total * 1000) / 10 : 0) : r.c[c.code] || 0 })) }; }),
      goal: pct ? (target.method === "prompting" ? null : Number(cfg.goal_pct) || null) : target.method === "prompting" ? Number(cfg.min_count) || null : null,
      phaseLines: lines, yLabel: pct ? "Percentage" : "Frequency",
    };
  }
  const goal = { trial: cfg.goal_pct, percentage: cfg.goal_pct, interval: cfg.goal_pct, frequency: cfg.goal_count, duration: cfg.goal_seconds, latency: cfg.goal_seconds }[target.method];
  const yLabel = { trial: "% correct", percentage: "% correct", interval: "% interval", frequency: "Frequency", duration: "Seconds", latency: "Seconds (average)", probe: "Ya = 1" }[target.method];
  return {
    series: [{ name: target.title, color: "#1E75BC", points: entries.map(e => ({ x: e.date, y: Number(e.value) || 0 })) }],
    goal: goal === undefined ? null : Number(goal), phaseLines: lines, yLabel,
  };
}

// Rasterise an SVG string to PNG bytes (browser only) for the Word report.
export function svgToPng(svg, width = 760, height = 300, scale = 2) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = width * scale; c.height = height * scale;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => (b ? b.arrayBuffer().then(buf => resolve(new Uint8Array(buf))) : reject(new Error("The PNG could not be created"))), "image/png");
    };
    img.onerror = () => reject(new Error("The chart could not be rendered"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}
