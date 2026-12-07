export const THEMES = {
  claro: { label: 'Claro', bg: 'FFFFFF', title: '1F2430', body: '4A5163', accent: 'E0573A' },
  noite: { label: 'Noite', bg: '161B26', title: 'F4F1EA', body: 'C9CDD8', accent: 'F2A65A' },
  areia: { label: 'Areia', bg: 'F3EDE2', title: '3B2F25', body: '5E5145', accent: '0E9384' },
};

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';

function shapeText(sp) {
  return [...sp.getElementsByTagNameNS(A, 'p')]
    .map((p) => [...p.getElementsByTagNameNS(A, 't')].map((t) => t.textContent).join(''))
    .filter((line) => line.trim() !== '');
}

export async function readPptx(file) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const paths = Object.keys(zip.files)
    .map((p) => [p, /^ppt\/slides\/slide(\d+)\.xml$/.exec(p)])
    .filter(([, m]) => m)
    .sort((a, b) => Number(a[1][1]) - Number(b[1][1]))
    .map(([p]) => p);

  const slides = [];
  for (const path of paths) {
    const xml = new DOMParser().parseFromString(await zip.file(path).async('string'), 'application/xml');
    let title = '';
    const body = [];
    for (const sp of xml.getElementsByTagNameNS(P, 'sp')) {
      const ph = sp.getElementsByTagNameNS(P, 'ph')[0];
      const type = ph?.getAttribute('type');
      const lines = shapeText(sp);
      if (!lines.length) continue;
      if (!title && (type === 'title' || type === 'ctrTitle')) title = lines.join(' ');
      else body.push(...lines);
    }
    if (!title && body.length) title = body.shift();
    slides.push({ id: crypto.randomUUID(), title, body: body.join('\n') });
  }
  return slides.length ? slides : null;
}

export async function writePptx({ name, theme, slides }) {
  const PptxGenJS = (await import('pptxgenjs')).default;
  const t = THEMES[theme] ?? THEMES.claro;
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = name;
  pptx.company = 'Aurora Office';

  slides.forEach((s, i) => {
    const slide = pptx.addSlide();
    slide.background = { color: t.bg };
    const cover = i === 0;
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.6, y: cover ? 3.05 : 1.35, w: 1.2, h: 0.08, fill: { color: t.accent }, line: { color: t.accent },
    });
    slide.addText(s.title || '', {
      x: 0.6, y: cover ? 1.6 : 0.45, w: 12.1, h: cover ? 1.4 : 0.9,
      fontSize: cover ? 44 : 32, bold: true, color: t.title, fontFace: 'Georgia', valign: 'bottom',
    });
    const lines = (s.body || '').split('\n').filter((l) => l.trim());
    if (lines.length) {
      slide.addText(
        lines.map((text) => ({ text, options: { bullet: !cover, breakLine: true } })),
        {
          x: 0.6, y: cover ? 3.3 : 1.65, w: 12.1, h: cover ? 1.5 : 5.3,
          fontSize: cover ? 22 : 20, color: t.body, fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 8,
        }
      );
    }
  });
  return pptx.write({ outputType: 'blob' });
}
