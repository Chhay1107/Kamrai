import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const fontPath = name => fileURLToPath(new URL(`../public/assets/fonts/NotoSansKhmer-${name}.ttf`, import.meta.url));

/** Render the same document model used by the in-app preview. */
export function renderPdf(model) {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true,
      info: { Title: `${model.title} ${model.reference}`, Author: model.businessName, Creator: 'Kamrai' } });
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    try {
      pdf.registerFont('regular', fontPath('Regular'));
      pdf.registerFont('bold', fontPath('Bold'));
      const margin = 40;
      const width = pdf.page.width - margin * 2;
      const bottom = () => pdf.page.height - 74;
      let y = margin;
      const measure = (text, w, size = 10, bold = false) => pdf.font(bold ? 'bold' : 'regular')
        .fontSize(size).heightOfString(String(text), { width: w, lineGap: 3 });
      function text(value, x, top, w, size = 10, bold = false, color = '#17211B', align = 'left') {
        pdf.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color)
          .text(String(value), x, top, { width: w, lineGap: 3, align });
        return measure(value, w, size, bold);
      }
      function rule(top, color = '#E2E8F0') {
        pdf.moveTo(margin, top).lineTo(margin + width, top).lineWidth(0.6).strokeColor(color).stroke();
      }
      function newPage() {
        pdf.addPage();
        y = margin;
        const left = text(model.businessName, margin, y, width * 0.55, 11, true, model.accent);
        const right = text(model.title, margin + width * 0.58, y, width * 0.42, 10, false, '#64748B', 'right');
        y += Math.max(left, right) + 10;
        rule(y); y += 16;
      }
      function ensure(height) { if (y + height > bottom()) newPage(); }
      pdf.rect(0, 0, pdf.page.width, 8).fill(model.accent);
      const businessHeight = text(model.businessName, margin, y, width * 0.55, 21, true, model.accent);
      let leftHeight = businessHeight;
      if (model.phone) leftHeight += text(model.phone, margin, y + businessHeight + 5, width * 0.55, 10, false, '#64748B') + 5;
      const rightX = margin + width * 0.60;
      const rightW = width * 0.40;
      let rightY = y;
      rightY += text(model.title, rightX, rightY, rightW, 17, true, '#17211B', 'right') + 4;
      rightY += text(model.reference, rightX, rightY, rightW, 9, false, '#64748B', 'right') + 3;
      rightY += text(model.date, rightX, rightY, rightW, 9, false, '#64748B', 'right');
      y = Math.max(y + leftHeight, rightY) + 20;
      rule(y, model.accent); y += 18;
      if (model.status) {
        y += text(model.status, margin, y, width, 10, true, model.status === 'VOIDED' || model.status === 'បានបោះបង់' ? '#B91C1C' : model.accent) + 10;
      }
      const totalWeight = model.columns.reduce((sum, col) => sum + col.weight, 0);
      const colWidths = model.columns.map(col => width * col.weight / totalWeight);
      function tableHeader() {
        const height = Math.max(30, ...model.columns.map((col, i) => measure(col.label, colWidths[i] - 16, 9, true) + 16));
        pdf.rect(margin, y, width, height).fill('#F1F5F9');
        let x = margin;
        model.columns.forEach((col, i) => { text(col.label, x + 8, y + 7, colWidths[i] - 16, 9, true, '#475569', col.align); x += colWidths[i]; });
        y += height;
      }
      tableHeader();
      if (!model.rows.length) {
        y += text(model.language === 'km' ? 'មិនមានការលក់ក្នុងរយៈពេលនេះទេ។' : 'No sales in this period.', margin + 8, y + 14, width - 16, 10, false, '#64748B') + 28;
      }
      for (const row of model.rows) {
        const height = Math.max(30, ...row.map((cell, i) => measure(cell, colWidths[i] - 16) + 16));
        if (y + height > bottom()) { newPage(); tableHeader(); }
        let x = margin;
        row.forEach((cell, i) => { text(cell, x + 8, y + 7, colWidths[i] - 16, 10, false, '#17211B', model.columns[i].align); x += colWidths[i]; });
        y += height;
        rule(y);
      }
      y += 20;
      const totals = model.totals.map(total => ({ ...total, height: Math.max(
        measure(total.label, width * 0.62 - 20, 10, !!total.emphasis),
        measure(total.value, width * 0.38 - 16, total.emphasis ? 14 : 10, !!total.emphasis),
      ) + 18 }));
      ensure(totals.reduce((sum, total) => sum + total.height, 0));
      for (const total of totals) {
        if (total.emphasis) pdf.roundedRect(margin, y, width, total.height, 5).fill('#F0FDF4');
        text(total.label, margin + 10, y + 8, width * 0.62 - 20, 10, !!total.emphasis, total.emphasis ? model.accent : '#64748B');
        text(total.value, margin + width * 0.62, y + 6, width * 0.38 - 16, total.emphasis ? 14 : 10, !!total.emphasis,
          total.emphasis ? model.accent : '#17211B', 'right');
        y += total.height;
      }
      y += 12;
      for (const note of model.notes) {
        const height = measure(note, width, 9) + 8;
        ensure(height); text(note, margin, y, width, 9, false, '#64748B'); y += height;
      }
      if (model.showSignature) {
        const height = Math.max(...model.signatureLabels.map(label => measure(label, width * 0.42, 9))) + 62;
        ensure(height);
        y += 44;
        for (const [i, label] of model.signatureLabels.entries()) {
          const x = margin + i * width * 0.58;
          pdf.moveTo(x, y).lineTo(x + width * 0.42, y).strokeColor('#94A3B8').lineWidth(0.6).stroke();
          text(label, x, y + 8, width * 0.42, 9, false, '#64748B', 'center');
        }
        y += height - 38;
      }
      y += 12;
      ensure(measure(model.footer, width, 9));
      text(model.footer, margin, y, width, 9, false, '#64748B', 'center');
      const pages = pdf.bufferedPageRange();
      for (let i = pages.start; i < pages.start + pages.count; i++) {
        pdf.switchToPage(i);
        // Footer stays inside the bottom margin so PDFKit never creates a blank trailing page.
        text(`Kamrai  |  ${i + 1} / ${pages.count}`, margin, pdf.page.height - 51, width, 8, false, '#94A3B8', 'right');
      }
      pdf.end();
    } catch (error) { pdf.destroy(); reject(error); }
  });
}
