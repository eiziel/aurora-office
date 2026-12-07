import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  PDFDocument, StandardFonts, rgb, degrees, BlendMode, LineCapStyle,
} from 'pdf-lib';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const A4 = [595.28, 841.89];
export const FONTS = {
  sans: { label: 'Sem serifa', css: 'Helvetica, Arial, sans-serif', pdf: StandardFonts.Helvetica, base: 0.97 },
  serif: { label: 'Serifa', css: '"Times New Roman", Times, serif', pdf: StandardFonts.TimesRoman, base: 0.96 },
  mono: { label: 'Monoespaçada', css: '"Courier New", Courier, monospace', pdf: StandardFonts.Courier, base: 0.89 },
};
export const LINE_HEIGHT = 1.25;
export const NOTE_PAD = 6;

/* ------------------------------------------------------------------ opening */

export class PasswordNeeded extends Error {
  constructor(wrong) {
    super(wrong ? 'Senha incorreta.' : 'Este PDF pede uma senha.');
    this.wrong = wrong;
  }
}

/** Reads one PDF file into a source: the pdf.js document for drawing, page sizes and form fields. */
export async function openSource(bytes, password) {
  const data = new Uint8Array(bytes);
  let doc;
  try {
    // pdf.js takes ownership of the buffer it gets, so it always gets a copy
    doc = await pdfjs.getDocument({ data: data.slice(), password, isEvalSupported: false }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') throw new PasswordNeeded(err.code === 2);
    throw new Error('Não deu para ler este arquivo como PDF.');
  }
  const sizes = [];
  const fields = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const [x0, y0, x1, y1] = page.view;
    sizes.push({ w: x1 - x0, h: y1 - y0, rotate: page.rotate || 0 });
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== 'Widget' || !a.fieldName || a.readOnly || a.hidden) continue;
      const kind = a.fieldType === 'Tx' ? 'text'
        : a.fieldType === 'Ch' ? 'choice'
          : a.checkBox ? 'check' : a.radioButton ? 'radio' : null;
      if (!kind) continue;
      fields.push({
        page: i - 1,
        name: a.fieldName,
        kind,
        rect: a.rect,
        multiline: !!a.multiLine,
        options: (a.options || []).map((o) => (typeof o === 'string' ? o : o.displayValue ?? o.exportValue)),
        exportValue: a.buttonValue ?? a.exportValue ?? 'Yes',
        value: kind === 'check' ? a.fieldValue && a.fieldValue !== 'Off'
          : kind === 'radio' ? a.fieldValue
            : Array.isArray(a.fieldValue) ? a.fieldValue[0] ?? '' : a.fieldValue ?? '',
      });
    }
  }
  let editable = true;
  try {
    await PDFDocument.load(data, { updateMetadata: false });
  } catch {
    editable = false; // encrypted for changes: it opens to read, saving would break it
  }
  return { bytes: data, doc, sizes, fields, editable, password };
}

/* ------------------------------------------------------------------ drawing */

export const displaySize = (size, extra) => {
  const r = (size.rotate + extra) % 360;
  return r % 180 ? { w: size.h, h: size.w, r } : { w: size.w, h: size.h, r };
};

/** Draws one page at a scale (CSS px per point) into a canvas, sharp on hi-dpi screens. */
export async function renderPage(source, index, canvas, scale, extra) {
  const page = await source.doc.getPage(index + 1);
  const rotation = (page.rotate + extra) % 360;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: scale * dpr, rotation });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const task = page.render({
    canvas,
    canvasContext: canvas.getContext('2d'),
    viewport,
    annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
  });
  return task;
}

/** A form field's rectangle as fractions of the page as shown. */
export async function fieldBox(source, index, rect, extra) {
  const page = await source.doc.getPage(index + 1);
  const vp = page.getViewport({ scale: 1, rotation: (page.rotate + extra) % 360 });
  const [a, b] = vp.convertToViewportPoint(rect[0], rect[1]);
  const [c, d] = vp.convertToViewportPoint(rect[2], rect[3]);
  return {
    x: Math.min(a, c) / vp.width, y: Math.min(b, d) / vp.height,
    w: Math.abs(c - a) / vp.width, h: Math.abs(d - b) / vp.height,
  };
}

/* ------------------------------------------------------------------ search */

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Every place a word appears, page by page, as boxes in fractions of the page as shown. */
export async function searchText(sources, pages, query) {
  const q = fold(query.trim());
  if (!q) return [];
  const hits = [];
  for (const p of pages) {
    const src = sources[p.src];
    const page = await src.doc.getPage(p.index + 1);
    const vp = page.getViewport({ scale: 1, rotation: (page.rotate + p.rotate) % 360 });
    const content = await page.getTextContent();
    const boxes = [];
    for (const item of content.items) {
      if (!item.str) continue;
      const text = fold(item.str);
      let at = text.indexOf(q);
      while (at !== -1) {
        const [, , , , e, f] = item.transform;
        const fontH = Math.hypot(item.transform[2], item.transform[3]) || item.height;
        const charW = item.width / Math.max(item.str.length, 1);
        const x0 = e + charW * at;
        const x1 = x0 + charW * q.length;
        const [ax, ay] = vp.convertToViewportPoint(x0, f - fontH * 0.2);
        const [bx, by] = vp.convertToViewportPoint(x1, f + fontH * 0.9);
        boxes.push({
          x: Math.min(ax, bx) / vp.width, y: Math.min(ay, by) / vp.height,
          w: Math.abs(bx - ax) / vp.width, h: Math.abs(by - ay) / vp.height,
        });
        at = text.indexOf(q, at + q.length);
      }
    }
    if (boxes.length) hits.push({ pageId: p.id, boxes });
  }
  return hits;
}

/* ------------------------------------------------------------------ creating */

export async function blankPdf(count = 1, size = A4) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) doc.addPage(size);
  return doc.save();
}

/** One page per picture, each page the picture's own size (capped to A4's long side). */
export async function imagesToPdf(files) {
  const doc = await PDFDocument.create();
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const img = await embedImage(doc, bytes, file.type);
    const k = Math.min(1, A4[1] / Math.max(img.width, img.height));
    const page = doc.addPage([img.width * k, img.height * k]);
    page.drawImage(img, { x: 0, y: 0, width: img.width * k, height: img.height * k });
  }
  return doc.save();
}

async function embedImage(doc, bytes, type = '') {
  const isPng = type.includes('png') || (bytes[0] === 0x89 && bytes[1] === 0x50);
  const isJpg = type.includes('jpeg') || type.includes('jpg') || (bytes[0] === 0xff && bytes[1] === 0xd8);
  if (isPng) return doc.embedPng(bytes);
  if (isJpg) return doc.embedJpg(bytes);
  // any other picture (webp, gif, svg): redraw it as a png first
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const png = await toPng(url);
    return doc.embedPng(png);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toPng(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      c.getContext('2d').drawImage(im, 0, 0);
      c.toBlob(async (b) => resolve(new Uint8Array(await b.arrayBuffer())), 'image/png');
    };
    im.onerror = () => reject(new Error('Essa imagem não abriu.'));
    im.src = url;
  });
}

const dataUrlBytes = (url) => {
  const [head, body] = url.split(',');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { bytes: out, type: head.slice(5, head.indexOf(';')) };
};

/* ------------------------------------------------------------------ saving */

const hex = (c) => {
  const n = parseInt(c.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

/**
 * Builds the finished PDF: the pages in their order and rotation, the filled form fields,
 * and every mark (text, highlight, drawing, signature, picture) written into the page.
 */
export async function exportPdf({ sources, pages, annots, fields }) {
  const out = await PDFDocument.create();
  const libs = [];
  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    if (!src.editable) throw new Error('Este PDF é protegido contra alterações, então não pode ser salvo com mudanças.');
    const lib = await PDFDocument.load(src.bytes, { updateMetadata: false });
    fillForm(lib, src.fields, fields?.[s]);
    libs.push(lib);
  }
  const fonts = {};
  const font = async (key) => (fonts[key] ??= await out.embedFont(FONTS[key]?.pdf ?? StandardFonts.Helvetica));
  const images = new Map();
  const image = async (url) => {
    if (!images.has(url)) {
      const { bytes, type } = dataUrlBytes(url);
      images.set(url, await embedImage(out, bytes, type));
    }
    return images.get(url);
  };

  for (const p of pages) {
    const [page] = await out.copyPages(libs[p.src], [p.index]);
    out.addPage(page);
    const base = sources[p.src].sizes[p.index].rotate;
    const R = (base + p.rotate) % 360;
    page.setRotation(degrees(R));
    const box = page.getCropBox();
    const view = R % 180 ? { w: box.height, h: box.width } : { w: box.width, h: box.height };
    const map = mapper(box, R);
    for (const a of annots[p.id] ?? []) await drawMark(page, a, { map, view, R, font, image });
  }
  out.setProducer('Aurora Office');
  out.setCreator('Aurora Office');
  return out.save();
}

function fillForm(lib, fieldList, values) {
  if (!values || !Object.keys(values).length) return;
  const form = lib.getForm();
  for (const [name, value] of Object.entries(values)) {
    const meta = fieldList.find((f) => f.name === name);
    try {
      if (meta?.kind === 'text') form.getTextField(name).setText(String(value ?? ''));
      else if (meta?.kind === 'check') value ? form.getCheckBox(name).check() : form.getCheckBox(name).uncheck();
      else if (meta?.kind === 'choice') form.getDropdown(name).select(String(value));
      else if (meta?.kind === 'radio') form.getRadioGroup(name).select(String(value));
    } catch {
      /* a field this library cannot write keeps its old value */
    }
  }
  try {
    form.flatten();
  } catch {
    form.updateFieldAppearances();
  }
}

/** From fractions of the page as shown (y down) to the page's own points (y up), for each rotation. */
function mapper(box, R) {
  const { x: X, y: Y, width: W, height: H } = box;
  return (u, v) => {
    if (R === 90) return [X + v * W, Y + u * H];
    if (R === 180) return [X + W - u * W, Y + v * H];
    if (R === 270) return [X + W - v * W, Y + H - u * H];
    return [X + u * W, Y + H - v * H];
  };
}

function rectOf(map, a) {
  const [x1, y1] = map(a.x, a.y);
  const [x2, y2] = map(a.x + a.w, a.y + a.h);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

function safeText(f, text) {
  let s = '';
  for (const ch of text) {
    try {
      f.encodeText(ch);
      s += ch;
    } catch {
      s += ch === '\t' ? '    ' : '?';
    }
  }
  return s;
}

async function drawLines(page, a, { map, view, R, font }) {
  const f = await font(a.font || 'sans');
  const lines = String(a.text ?? '').split('\n');
  const pad = a.type === 'note' ? NOTE_PAD : 0;
  const base = (FONTS[a.font] ?? FONTS.sans).base;
  lines.forEach((line, i) => {
    const v = a.y + (pad + a.size * (base + i * LINE_HEIGHT)) / view.h;
    const [x, y] = map(a.x + pad / view.w, v);
    page.drawText(safeText(f, line), { x, y, size: a.size, font: f, color: hex(a.color || '#000000'), rotate: degrees(R) });
  });
}

async function drawMark(page, a, ctx) {
  const { map, view, R, image } = ctx;
  const color = hex(a.color || '#000000');
  switch (a.type) {
    case 'text':
      return drawLines(page, a, ctx);
    case 'note':
      page.drawRectangle({ ...rectOf(map, a), color: hex('#fff3a8'), borderColor: hex('#e0c34a'), borderWidth: 0.75 });
      return drawLines(page, { ...a, color: '#232323' }, ctx);
    case 'highlight':
      return page.drawRectangle({ ...rectOf(map, a), color, opacity: 0.45, blendMode: BlendMode.Multiply });
    case 'whiteout':
      return page.drawRectangle({ ...rectOf(map, a), color: hex(a.color || '#ffffff') });
    case 'rect':
      return page.drawRectangle({ ...rectOf(map, a), borderColor: color, borderWidth: a.width || 1.5 });
    case 'ellipse': {
      const r = rectOf(map, a);
      return page.drawEllipse({
        x: r.x + r.width / 2, y: r.y + r.height / 2, xScale: r.width / 2, yScale: r.height / 2,
        borderColor: color, borderWidth: a.width || 1.5,
      });
    }
    case 'line':
    case 'arrow': {
      const [x1, y1] = map(a.x1, a.y1);
      const [x2, y2] = map(a.x2, a.y2);
      const t = a.width || 1.5;
      page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color, lineCap: LineCapStyle.Round });
      if (a.type === 'arrow') {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const len = Math.max(8, t * 5);
        for (const s of [-1, 1]) {
          const b = ang + Math.PI + s * 0.45;
          page.drawLine({ start: { x: x2, y: y2 }, end: { x: x2 + len * Math.cos(b), y: y2 + len * Math.sin(b) }, thickness: t, color, lineCap: LineCapStyle.Round });
        }
      }
      return;
    }
    case 'ink': {
      const t = a.width || 2;
      for (let i = 1; i < a.points.length; i++) {
        const [x1, y1] = map(...a.points[i - 1]);
        const [x2, y2] = map(...a.points[i]);
        page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color, opacity: a.opacity ?? 1, lineCap: LineCapStyle.Round });
      }
      return;
    }
    case 'mark': {
      const r = rectOf(map, a);
      const t = Math.max(1.2, r.width / 9);
      const P = (u, v) => {
        const [x, y] = map(a.x + u * a.w, a.y + v * a.h);
        return { x, y };
      };
      if (a.glyph === 'dot') {
        return page.drawCircle({ x: r.x + r.width / 2, y: r.y + r.height / 2, size: r.width * 0.32, color });
      }
      if (a.glyph === 'check') {
        page.drawLine({ start: P(0.12, 0.55), end: P(0.4, 0.82), thickness: t, color, lineCap: LineCapStyle.Round });
        return page.drawLine({ start: P(0.4, 0.82), end: P(0.9, 0.18), thickness: t, color, lineCap: LineCapStyle.Round });
      }
      page.drawLine({ start: P(0.15, 0.15), end: P(0.85, 0.85), thickness: t, color, lineCap: LineCapStyle.Round });
      return page.drawLine({ start: P(0.85, 0.15), end: P(0.15, 0.85), thickness: t, color, lineCap: LineCapStyle.Round });
    }
    case 'image': {
      const img = await image(a.src);
      const [x, y] = map(a.x, a.y + a.h);
      return page.drawImage(img, { x, y, width: a.w * view.w, height: a.h * view.h, rotate: degrees(R) });
    }
    default:
  }
}

/** One page as a PNG picture, at 2x its size in points. */
export async function pagePng(source, index, extra) {
  const canvas = document.createElement('canvas');
  const task = await renderPage(source, index, canvas, 2 / Math.min(window.devicePixelRatio || 1, 2), extra);
  await task.promise;
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
