import type { AgentResult, MainAction } from '../shared/types.js';

export const sample = `Rapport fictif : atelier numérique.
L'atelier est prévu le 12 décembre 2026.
La date confirmée est le 14 décembre 2026.
Il y a 24 inscrits et 18 places.
Les participant doit apporter leurs ordinateur.
Budget : à compléter.
Après l'atelier, un bilan sera envoyé aux partenaires.`;

export function fixtureResult(action: MainAction): AgentResult {
  const common: AgentResult = { summary: 'Résultat de test simulé, pas une réponse réelle de Groq.', issues: [], suggestions: [] };
  if (action === 'analyze') return { ...common, analysis: {
    topic: 'Atelier numérique', purpose: 'Organiser un atelier', documentLanguage: 'français',
    sections: ['Notes non structurées'],
    keyFacts: [{ fact: '24 inscrits pour 18 places.', evidence: 'Il y a 24 inscrits et 18 places.' }],
  } };
  if (action === 'correct') return { ...common, suggestions: [{
    original: 'Les participant doit apporter leurs ordinateur.',
    replacement: 'Les participants doivent apporter leur ordinateur.',
    explanation: 'Accord du nom, du verbe et du déterminant.',
  }] };
  if (action === 'verify') return { ...common, issues: [
    { kind: 'contradiction', severity: 'critical', description: 'Deux dates différentes.', evidence: ["L'atelier est prévu le 12 décembre 2026.", 'La date confirmée est le 14 décembre 2026.'] },
    { kind: 'missing', severity: 'warning', description: 'Le montant du budget est à compléter.', evidence: ['Budget : à compléter.'] },
  ] };
  if (action === 'structure') return { ...common, structuredDocument: {
    title: 'Rapport — Atelier numérique',
    sections: [
      { heading: 'Dates à confirmer', content: 'Deux dates sont mentionnées : 12 décembre 2026 et 14 décembre 2026. La date reste à clarifier.' },
      { heading: 'Ressources', content: '24 inscrits, 18 places. Les participants doivent apporter leur ordinateur.' },
      { heading: 'Budget', content: 'Non renseigné.' },
      { heading: 'Suivi', content: "Après l'atelier, un bilan sera envoyé aux partenaires." },
    ], missingInformation: ['Quel est le budget ?', 'Quelle date retenir ?'],
  } };
  return { ...common, synthesis: {
    overview: 'Atelier numérique : 24 inscrits pour 18 places. Date et budget à préciser.',
    keyPoints: ['24 inscrits et 18 places.'], decisions: [],
    nextSteps: ['Envoyer un bilan aux partenaires après l’atelier.'],
    uncertainties: ['12 ou 14 décembre 2026 : date à clarifier.', 'Budget non renseigné.'],
  } };
}

// Minimal valid, uncompressed ZIP. No third-party fixture service.
function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function zipFixture(entries: Record<string, string | Buffer>): Buffer {
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const filename = Buffer.from(name), data = Buffer.isBuffer(value) ? value : Buffer.from(value), crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(filename.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(data.length, 20); directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(offset, 42);
    local.push(header, filename, data); central.push(directory, filename);
    offset += header.length + filename.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
export function wordFixture(text: string): Buffer {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return zipFixture({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${escaped}</w:t></w:r></w:p></w:body></w:document>`,
  });
}

export function wordTableFixture(): Buffer {
  const cell = (text: string) => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;
  const row = (left: string, right: string) => `<w:tr>${cell(left)}${cell(right)}</w:tr>`;
  return zipFixture({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Rapport annuel</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>${row('Nom', 'Âge')}${row('Amina', '34')}${row('Karim', '28')}</w:tbl><w:p><w:r><w:t>Total : 3</w:t></w:r></w:p></w:body></w:document>`,
  });
}

export function odtFixture(): Buffer {
  return zipFixture({
    mimetype: 'application/vnd.oasis.opendocument.text',
    'META-INF/manifest.xml': '<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/></manifest:manifest>',
    'content.xml': '<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><office:body><office:text><text:h text:outline-level="1">Rapport annuel</text:h><text:p>Bonjour <text:span>monde</text:span></text:p><table:table><table:table-row><table:table-cell><text:p>Nom</text:p></table:table-cell><table:table-cell><text:p>Age</text:p></table:table-cell></table:table-row><table:table-row><table:table-cell><text:p>Amina</text:p></table:table-cell><table:table-cell><text:p>34</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>',
  });
}

export function pptxFixture(): Buffer {
  const presentation = '<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>';
  const rels = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>';
  const slide = (title: string, body: string) => `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  return zipFixture({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>',
    'ppt/presentation.xml': presentation,
    'ppt/_rels/presentation.xml.rels': rels,
    'ppt/slides/slide1.xml': slide('Rapport annuel', '24 participants'),
    'ppt/slides/slide2.xml': slide('Suite', '18 places'),
  });
}

export function pdfFixture(): Buffer {
  const stream = 'BT /F1 12 Tf 72 720 Td (Fictional report: 24 participants, 18 seats.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
