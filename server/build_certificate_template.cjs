const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

// One template per brand: the artwork is generated from the SVG design with
// that brand's logo baked in. Candidate text is overlaid later at request time.
const TEMPLATES = [
  { company: 'neoskills', logoFile: 'nsl-logo-cropped.png', output: 'certificate-template.png' },
  { company: 'careervue', logoFile: 'careervu-logo-cropped.png', output: 'certificate-template-careervue.png' },
];

async function build() {
  const { buildCertificateSvg } = await import('../src/utils/certificateSvg.js');
  const publicDir = path.join(__dirname, '..', 'public');

  for (const { company, logoFile, output } of TEMPLATES) {
    const logo = fs.readFileSync(path.join(publicDir, 'logo', logoFile)).toString('base64');
    const svg = buildCertificateSvg({ company, logo: `data:image/png;base64,${logo}` });
    const png = new Resvg(svg, {
      fitTo: { mode: 'width', value: 2048 },
      font: { loadSystemFonts: true, defaultFontFamily: 'Georgia' },
    }).render().asPng();
    fs.writeFileSync(path.join(publicDir, output), png);
    console.log(`${output} rendered (${png.length} bytes).`);
  }
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
