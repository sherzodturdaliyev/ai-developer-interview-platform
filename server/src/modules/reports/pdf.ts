import PDFDocument from "pdfkit";

export interface PdfReportData {
  candidateName: string;
  vacancyTitle: string | null;
  level: string;
  completedAt: Date | null;
  overallScore: number | null;
  sectionScores: { type: string; score: number | null; maxScore: number; explanation: string }[];
  narrative: string | null;
  limitations: string[];
  provider: string | null;
  model: string | null;
  proctoring?: { recordingAvailable: boolean; counts: Record<string, { total: number; open: number; confirmed: number; dismissed: number }> };
  reviews: { type: string; reviewerName: string; decision: string; conclusion: string }[];
}

// Built-in PDF fonts do not cover every Uzbek letter, so characters are normalized to Latin-1 safe forms.
const safe = (s: string) =>
  s
    .replace(/[ʻʼ`‘’]/g, "'")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x09\x0a\x0d\x20-\xff]/g, "?");

export function renderReportPdf(d: PdfReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: "Intervyu hisoboti" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(20).text("Intervyu hisoboti");
    doc.moveDown(0.5).fontSize(11);
    doc.text(safe(`Nomzod: ${d.candidateName}`));
    if (d.vacancyTitle) doc.text(safe(`Vakansiya: ${d.vacancyTitle}`));
    doc.text(`Daraja: ${d.level}`);
    if (d.completedAt) doc.text(`Yakunlangan: ${d.completedAt.toISOString().slice(0, 16).replace("T", " ")}`);
    doc.moveDown();
    doc.fontSize(14).text(`Umumiy ball (maslahat): ${d.overallScore ?? "mavjud emas"}${d.overallScore != null ? " / 10" : ""}`);
    doc.moveDown().fontSize(13).text("Bo'limlar bo'yicha ballar");
    doc.fontSize(11);
    for (const s of d.sectionScores) doc.text(safe(`- ${s.type}: ${s.score ?? "mavjud emas"}${s.score != null ? ` / ${s.maxScore}` : ""}. ${s.explanation}`));
    if (d.narrative) {
      doc.moveDown().fontSize(13).text("AI tavsifi");
      doc.fontSize(11).text(safe(d.narrative));
    }
    doc.moveDown().fontSize(13).text("Cheklovlar");
    doc.fontSize(11);
    for (const l of d.limitations) doc.text(safe(`- ${l}`));
    if (d.proctoring) {
      doc.moveDown().fontSize(13).text("AI belgilari, inson tekshiruvi kerak");
      doc.fontSize(11).text(`Video yozuv: ${d.proctoring.recordingAvailable ? "mavjud" : "mavjud emas"}.`);
      const entries = Object.entries(d.proctoring.counts);
      if (entries.length === 0) doc.text("AI belgilari qayd etilmagan.");
      for (const [type, c] of entries) doc.text(safe(`- ${type}: ${c.total} (ochiq ${c.open}, tasdiqlangan ${c.confirmed}, rad etilgan ${c.dismissed})`));
      doc.fontSize(9).fillColor("gray").text("Bu belgilar ball va tavsiyaga ta'sir qilmaydi. Ularni inson tekshiradi.").fillColor("black").fontSize(11);
    }
    doc.moveDown().fontSize(13).text("Inson xulosasi");
    doc.fontSize(11);
    if (d.reviews.length === 0) doc.text("Hali inson tomonidan ko'rib chiqilmagan.");
    for (const r of d.reviews) doc.text(safe(`${r.type} (${r.reviewerName}): ${r.decision}. ${r.conclusion}`));
    doc.moveDown().fontSize(9).fillColor("gray").text(safe(`AI: ${d.provider ?? "ishlatilmagan"}${d.model ? ` / ${d.model}` : ""}. AI baholari faqat maslahat, avtomatik qaror emas.`));
    doc.end();
  });
}
