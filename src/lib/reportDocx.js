// Branded Word progress report (letterhead matches the company profile).
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun, Header, Footer, PageNumber, AlignmentType, BorderStyle, WidthType, ShadingType, VerticalAlign, TabStopType } from "docx";
import { chartSvg, targetChart, svgToPng } from "./chart.js";
import { METHODS, STATUSES, goalText, metric, fmtDate, ageText } from "./logic.js";

const B = { blue: "1E75BC", navy: "14293D", green: "8DC63F", gray: "718096", line: "E2E8F0", tint: "F4F9FD", font: "Poppins" };
const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const run = (text, o = {}) => new TextRun({ text, font: B.font, size: o.size ?? 21, bold: !!o.bold, italics: !!o.italics, color: o.color ?? B.navy });
const para = (text, o = {}) => new Paragraph({ spacing: { after: o.after ?? 140, before: o.before ?? 0, line: 300 }, alignment: o.align, children: [run(text, o)] });
const eyebrow = text => new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: text.toUpperCase(), font: B.font, size: 17, bold: true, color: B.blue, characterSpacing: 20 })] });
const shade = hex => ({ type: ShadingType.SOLID, color: hex, fill: hex });
const paragraphs = text => String(text || "").split(/\n+/).filter(Boolean).map(t => para(t));

function accentBar() {
  return new Table({ width: { size: 1400, type: WidthType.DXA }, borders: noBorders, rows: [new TableRow({ height: { value: 50, rule: "exact" }, children: [
    new TableCell({ width: { size: 700, type: WidthType.DXA }, shading: shade(B.green), children: [new Paragraph("")] }),
    new TableCell({ width: { size: 700, type: WidthType.DXA }, shading: shade(B.blue), children: [new Paragraph("")] })] })] });
}

function infoTable(rows) {
  const b = { style: BorderStyle.SINGLE, size: 2, color: B.line };
  const borders = { top: b, bottom: b, left: b, right: b };
  const cell = (text, w, o) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders, margins: { top: 70, bottom: 70, left: 120, right: 120 }, children: [new Paragraph({ children: [run(text || "-", o)] })] });
  return new Table({ width: { size: 9000, type: WidthType.DXA }, rows: rows.map(([k, v]) => new TableRow({ children: [cell(k, 2600, { bold: true, size: 19, color: B.gray }), cell(v, 6400)] })) });
}

// input: { client, report, targets, history, lines, curricula, therapistNames, logo (Uint8Array) }
export async function buildReportBlob({ client, report, targets, history, lines, curricula, therapistNames, logo }) {
  const body = report.body || {};
  const period = `${fmtDate(report.date_from)} – ${fmtDate(report.date_to)}`;
  const cur = Object.fromEntries(curricula.map(c => [c.id, c]));
  const children = [
    eyebrow("Laporan perkembangan"),
    new Paragraph({ spacing: { after: 100 }, children: [run(report.title, { bold: true, size: 34 })] }),
    accentBar(), para("", { after: 160 }),
    infoTable([["Nama anak", client.full_name], ["Tanggal lahir", client.date_of_birth ? `${fmtDate(client.date_of_birth)} (${ageText(client.date_of_birth, report.date_to)})` : "-"],
      ["Orang tua", [client.profile?.father, client.profile?.mother].filter(Boolean).join(" & ")], ["Terapis", therapistNames.join(", ")], ["Periode laporan", period]]),
    para("", { after: 200 }),
    ...paragraphs(body.intro),
  ];

  for (const t of targets) {
    const entries = history[t.id] || [];
    const hits = entries.filter(e => e.success).length;
    const last = entries.at(-1);
    children.push(new Paragraph({ pageBreakBefore: true, spacing: { after: 60 }, children: [new TextRun({ text: (cur[t.curriculum_id]?.name || METHODS[t.method]).toUpperCase(), font: B.font, size: 17, bold: true, color: B.blue, characterSpacing: 20 })] }));
    children.push(new Paragraph({ spacing: { after: 100 }, children: [run(t.title, { bold: true, size: 26 })] }));
    children.push(accentBar(), para("", { after: 120 }));
    if (t.simplified_description || t.clinical_description) children.push(para(t.simplified_description || t.clinical_description));
    children.push(new Paragraph({ spacing: { after: 80 }, children: [run("Kriteria keberhasilan: ", { bold: true }), run(goalText(t))] }));
    children.push(new Paragraph({ spacing: { after: 160 }, children: [run("Status saat ini: ", { bold: true }), run(STATUSES[t.status].label, { color: B.blue, bold: true })] }));
    if (entries.length) {
      const png = await svgToPng(chartSvg(targetChart(t, entries, (lines[t.id] || []).filter(l => l.line_date >= report.date_from && l.line_date <= report.date_to))));
      children.push(new Paragraph({ spacing: { after: 120 }, children: [new ImageRun({ data: png, type: "png", transformation: { width: 600, height: 237 } })] }));
      children.push(para(`Selama periode ini target dicatat pada ${entries.length} sesi dan kriteria tercapai pada ${hits} sesi. Hasil sesi terakhir (${fmtDate(last.date)}): ${metric(t, last.data).display}.`, { size: 19, color: B.gray }));
    } else {
      children.push(para("Belum ada data sesi untuk target ini pada periode laporan.", { italics: true, color: B.gray }));
    }
    const note = (body.notes || {})[t.id];
    if (note && note.trim()) children.push(new Paragraph({ spacing: { before: 200, after: 80 }, children: [run("Catatan terapis", { bold: true })] }), ...paragraphs(note));
  }

  children.push(new Paragraph({ pageBreakBefore: targets.length > 0, children: [] }), ...paragraphs(body.closing), para("", { after: 300 }), para("Hormat saya,", { after: 500 }),
    para(body.signer || "", { bold: true, after: 20 }), para(body.signer_title || "", { color: B.gray, size: 19 }));

  return pack(children, logo, `Laporan ${period}`);
}

// Letterhead shared by every document: logo and a caption in the header, page number in the footer.
function pack(children, logo, caption) {
  const header = new Header({ children: [
    new Table({ width: { size: 9000, type: WidthType.DXA }, borders: noBorders, rows: [new TableRow({ children: [
      new TableCell({ width: { size: 5000, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ children: [new ImageRun({ data: logo, type: "png", transformation: { width: 140, height: 56 } })] })] }),
      new TableCell({ width: { size: 4000, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [run(caption, { size: 17, color: B.gray })] })] })] })] }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: B.line, space: 4 } }, children: [] })] });
  const footer = new Footer({ children: [new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 4, color: B.line, space: 4 } }, tabStops: [{ type: TabStopType.RIGHT, position: 9000 }],
    children: [run("Above & Beyond — Child Development Center", { size: 16, color: B.gray }), run("\t", { size: 16 }), new TextRun({ children: [PageNumber.CURRENT], font: B.font, size: 16, color: B.gray })] })] });
  const doc = new Document({ styles: { default: { document: { run: { font: B.font, size: 21 } } } },
    sections: [{ properties: { page: { margin: { top: 1100, bottom: 900, left: 1000, right: 1000 } } }, headers: { default: header }, footers: { default: footer }, children }] });
  return Packer.toBlob(doc);
}

// Prioritas Program ABA: client details, assessment summary, then goals numbered under each heading.
// input: { client, program, items: [{heading, goal, note}], logo }
export async function buildPriorityBlob({ client, program, items, logo }) {
  const name = client.nickname ? `${client.full_name} (${client.nickname})` : client.full_name;
  const children = [
    eyebrow("Prioritas program perilaku (ABA)"),
    new Paragraph({ spacing: { after: 100 }, children: [run(client.full_name, { bold: true, size: 34 })] }),
    accentBar(), para("", { after: 160 }),
    infoTable([["Nama lengkap", name],
      ["Usia", client.date_of_birth ? ageText(client.date_of_birth, program.assessment_date || undefined).replace(" th", " tahun").replace(" bln", " bulan") : "-"],
      ["Tanggal lahir", client.date_of_birth ? fmtDate(client.date_of_birth) : "-"],
      ["Orang tua / pengasuh", [client.profile?.father, client.profile?.mother].filter(Boolean).join(" & ")],
      ["Tanggal asesmen", program.assessment_date ? fmtDate(program.assessment_date) : "-"]]),
    para("", { after: 200 }),
    ...paragraphs(program.summary),
    new Paragraph({ spacing: { before: 240, after: 100 }, children: [run("PRIORITAS PROGRAM PERILAKU (ABA)", { bold: true, size: 24, color: B.blue })] }),
  ];
  if (program.note && program.note.trim()) children.push(...String(program.note).split(/\n+/).filter(Boolean).map(t => para(t, { italics: true, color: B.gray })));
  let heading = null, n = 0;
  for (const it of items) {
    if ((it.heading || "") !== heading) { heading = it.heading || ""; n = 0;
      children.push(new Paragraph({ spacing: { before: 200, after: 80 }, keepNext: true, children: [run(heading || "Lainnya", { bold: true, size: 22 })] })); }
    n++;
    children.push(new Paragraph({ spacing: { after: 80, line: 300 }, indent: { left: 420, hanging: 420 }, children: [run(`${n}.\t`), run(it.goal), ...(it.note ? [run(` *${it.note}`, { italics: true, color: B.gray })] : [])], tabStops: [{ type: TabStopType.LEFT, position: 420 }] }));
  }
  children.push(para("", { after: 240 }),
    para("Jika yang terlibat dalam program intervensi ini memiliki pertanyaan, silakan menghubungi Admin Center Above & Beyond.", { color: B.gray, size: 19 }),
    para("", { after: 400 }), para(program.signer || "", { bold: true, after: 20 }), para(program.signer_title || "", { color: B.gray, size: 19 }));
  return pack(children, logo, `Prioritas Program${program.assessment_date ? `, asesmen ${fmtDate(program.assessment_date)}` : ""}`);
}
