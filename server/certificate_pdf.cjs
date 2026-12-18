const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

// Fixed artwork is rendered once per brand from the SVG design (see
// build_certificate_template.cjs). Download requests only add the candidate's
// text and package the matching prepared image into a PDF.
const publicDir = path.join(__dirname, '..', 'public');
const defaultTemplate = fs.readFileSync(path.join(publicDir, 'certificate-template.png'));
const templates = {
  neoskills: defaultTemplate,
  careervue: fs.existsSync(path.join(publicDir, 'certificate-template-careervue.png'))
    ? fs.readFileSync(path.join(publicDir, 'certificate-template-careervue.png'))
    : defaultTemplate,
};

function renderCertificatePdf(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [1152, 768], margin: 0, compress: true });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.image(templates[data.company] || defaultTemplate, 0, 0, { width: 1152, height: 768 });

    const candidate = String(data.candidate || '').toUpperCase();
    const course = String(data.course || '').toUpperCase();
    const candidateSize = Math.max(21, Math.min(33, 750 / Math.max(1, candidate.length * 0.58)));
    const courseSize = Math.max(19.5, Math.min(28.5, 765 / Math.max(1, course.length * 0.58)));
    doc.fillColor('#071b3a').font('Times-Bold').fontSize(candidateSize)
      .text(candidate, 155, 426, { width: 842, align: 'center', lineBreak: false, ellipsis: true });
    doc.fillColor('#071b3a').font('Times-Bold').fontSize(courseSize)
      .text(course, 138, 552, { width: 876, align: 'center', lineBreak: false, ellipsis: true });
    doc.fillColor('#263447').font('Helvetica-Bold').fontSize(16.5)
      .text(String(data.startLabel || ''), 354, 626, { width: 105, align: 'center', lineBreak: false, ellipsis: true });
    doc.text(String(data.endLabel || ''), 511, 626, { width: 118, align: 'center', lineBreak: false, ellipsis: true });
    doc.text(String(data.hours || ''), 807, 626, { width: 78, align: 'center', lineBreak: false, ellipsis: true });
    doc.end();
  });
}

module.exports = { renderCertificatePdf };
