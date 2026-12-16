const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

async function build() {
  const { buildCertificateSvg } = await import('../src/utils/certificateSvg.js');
  const publicDir = path.join(__dirname, '..', 'public');
  const signature = fs.readFileSync(path.join(publicDir, 'certificate-signature.png')).toString('base64');
  const logo = fs.readFileSync(path.join(publicDir, 'logo', 'nsl-logo-cropped.png')).toString('base64');
  const svg = buildCertificateSvg({})
    .replace('href="/certificate-signature.png"', `href="data:image/png;base64,${signature}"`)
    .replace('href="/logo/nsl-logo-cropped.png"', `href="data:image/png;base64,${logo}"`);
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: 2048 },
    font: { loadSystemFonts: true, defaultFontFamily: 'Georgia' },
  }).render().asPng();
  fs.writeFileSync(path.join(publicDir, 'certificate-template.png'), png);
  console.log(`Certificate template rendered (${png.length} bytes).`);
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
