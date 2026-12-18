const escapeXml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);

export const CERTIFICATE_BRANDS = [
  { key: 'neoskills', name: 'NeoSkills', logo: '/logo/nsl-logo-cropped.png', logoBox: { x: 593, y: 40, width: 350, height: 186 } },
  { key: 'careervue', name: 'CareerVUE', logo: '/logo/careervu%20logo%20final.png', logoBox: { x: 648, y: 28, width: 240, height: 216 } },
];

export function certificateBrand(key) {
  return CERTIFICATE_BRANDS.find((brand) => brand.key === key) || CERTIFICATE_BRANDS[0];
}

export function buildCertificateSvg(data = {}) {
  const brand = certificateBrand(data.company);
  const logoBox = data.logoBox || brand.logoBox;
  const logo = data.logo || brand.logo;
  const name = escapeXml(String(data.candidate || '').toUpperCase());
  const course = escapeXml(String(data.course || '').toUpperCase());
  const start = escapeXml(data.startLabel || '');
  const end = escapeXml(data.endLabel || '');
  const hours = escapeXml(data.hours);
  const candidateSize = Math.max(28, Math.min(44, 1000 / Math.max(1, String(data.candidate || '').length * 0.58)));
  const courseSize = Math.max(26, Math.min(38, 1020 / Math.max(1, String(data.course || '').length * 0.58)));
  const stars = Array.from({ length: 24 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 24 - Math.PI / 2;
    const radius = i % 2 ? 94 : 108;
    return `${Math.round(1376 + Math.cos(angle) * radius)},${Math.round(270 + Math.sin(angle) * radius)}`;
  }).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024" viewBox="0 0 1536 1024">
  <defs>
    <linearGradient id="gold" x1="0" x2="1"><stop stop-color="#bd8424"/><stop offset=".5" stop-color="#ffe59a"/><stop offset="1" stop-color="#bd8424"/></linearGradient>
    <linearGradient id="navy" x1="0" x2="1"><stop stop-color="#071b3a"/><stop offset=".5" stop-color="#173765"/><stop offset="1" stop-color="#071b3a"/></linearGradient>
    <radialGradient id="medal"><stop stop-color="#fff7ce"/><stop offset=".66" stop-color="#ffe48b"/><stop offset=".82" stop-color="#d29b2c"/><stop offset="1" stop-color="#fff1ad"/></radialGradient>
    <linearGradient id="paper" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#fcfbf8"/></linearGradient>
  </defs>
  <rect width="1536" height="1024" fill="#071b3a"/><rect x="14" y="14" width="1508" height="996" fill="url(#paper)" stroke="url(#gold)" stroke-width="8"/><rect x="22" y="22" width="1492" height="980" fill="none" stroke="#b98120" stroke-width="2"/>
  <path d="M22 22h266L22 292V22Z" fill="#081d3e"/><path d="M22 292 288 22h139L22 359Z" fill="url(#gold)"/><path d="M1514 22v205c-100-22-192-67-286-205h286ZM22 810v192h305C201 975 103 917 22 810Z" fill="none" stroke="#d6bf91" stroke-width="1.5" opacity=".8"/>
  <path d="M22 826v176h294C201 973 103 918 22 826ZM1514 800v202h-322c125-29 232-94 322-202Z" fill="#081d3e"/><path d="M22 808 316 1002h37L22 833Zm1492-32-356 226h36l320-202Z" fill="url(#gold)"/>
  <path d="M1322 22h112v480l-56-45-56 45Z" fill="url(#navy)" stroke="#d6a53b" stroke-width="5"/><path d="M1331 22v428m94-428v428" stroke="#e2b642" stroke-width="5"/>
  <g fill="none" stroke="#d8c69f" opacity=".45"><path d="M1000 24q250 170 514 118"/><path d="M1024 24q236 152 490 105"/><path d="M1050 24q220 136 464 91"/><path d="M22 852q124 84 282 140"/><path d="M22 875q112 78 244 117"/><path d="M22 898q96 66 209 94"/></g>
  <image href="${logo}" x="${logoBox.x}" y="${logoBox.y}" width="${logoBox.width}" height="${logoBox.height}" preserveAspectRatio="xMidYMid meet"/>
  <text x="755" y="334" text-anchor="middle" fill="#091c3d" font-family="Georgia, 'Times New Roman', serif" font-size="124" font-weight="700" letter-spacing="5">CERTIFICATE</text>
  <path d="M357 359H1179l-22 31 22 31H357l22-31Z" fill="url(#gold)"/><text x="768" y="407" text-anchor="middle" fill="#101a2b" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="43" letter-spacing="13">OF COMPLETION</text>
  <path d="M548 454h194m52 0h194" stroke="#a5782a" stroke-width="1.5"/><path d="m768 442 12 12-12 12-12-12Z" fill="url(#gold)" stroke="#a5782a"/>
  <text x="768" y="519" text-anchor="middle" fill="#071b3a" font-family="Georgia, 'Times New Roman', serif" font-size="42" font-style="italic">This certificate is presented to</text>
  <rect x="207" y="546" width="1122" height="91" rx="37" fill="none" stroke="#b87b16" stroke-width="2.5"/><text x="768" y="606" text-anchor="middle" fill="#071b3a" font-family="Georgia, 'Times New Roman', serif" font-size="${candidateSize}" font-weight="700">${name}</text>
  <text x="768" y="686" text-anchor="middle" fill="#071b3a" font-family="Georgia, 'Times New Roman', serif" font-size="40" font-style="italic">for successfully completing</text>
  <rect x="185" y="722" width="1166" height="72" rx="24" fill="none" stroke="#3a2a12" stroke-width="2"/><text x="768" y="771" text-anchor="middle" fill="#071b3a" font-family="Georgia, 'Times New Roman', serif" font-size="${courseSize}" font-weight="700">${course}</text>
  <g fill="#101820" font-family="Georgia, 'Times New Roman', serif" font-size="24"><text x="225" y="858">Training started from</text><text x="630" y="858">to</text><text x="968" y="858">&amp; attend</text><text x="1191" y="858">hours of training.</text></g>
  <g fill="none" stroke="#09274f" stroke-width="6"><rect x="166" y="829" width="34" height="34" rx="4"/><path d="M166 839h34m-25-16v13m16-13v13M174 847h1m7 0h1m7 0h1m-16 8h1m7 0h1m7 0h1"/><circle cx="934" cy="846" r="19"/><path d="M934 834v13l9 5" stroke-linecap="round"/></g>
  <rect x="472" y="824" width="140" height="45" rx="12" fill="none" stroke="#a77728" stroke-width="2"/><text x="542" y="855" text-anchor="middle" fill="#263447" font-family="Arial, sans-serif" font-size="22" font-weight="600">${start}</text><rect x="682" y="824" width="157" height="45" rx="12" fill="none" stroke="#a77728" stroke-width="2"/><text x="760" y="855" text-anchor="middle" fill="#263447" font-family="Arial, sans-serif" font-size="22" font-weight="600">${end}</text><path d="M878 820v52" stroke="#735321" stroke-width="2"/><rect x="1076" y="824" width="104" height="45" rx="12" fill="none" stroke="#a77728" stroke-width="2"/><text x="1128" y="855" text-anchor="middle" fill="#263447" font-family="Arial, sans-serif" font-size="22" font-weight="600">${hours}</text>
  <polygon points="${stars}" fill="url(#medal)" stroke="#b98222" stroke-width="5"/><circle cx="1376" cy="270" r="79" fill="url(#medal)" stroke="#fff1a9" stroke-width="8"/><circle cx="1376" cy="270" r="60" fill="none" stroke="#c78e26" stroke-width="3"/>
  <path d="m1328 258 48-26 48 26-48 27Zm13 8 35 19 35-19v23l-35 20-35-20Zm71 4v37" fill="#071b3a" stroke="#071b3a" stroke-width="4" stroke-linejoin="round"/><circle cx="1376" cy="258" r="3" fill="#ffe58b"/>
</svg>`;
}
