/**
 * Digital signature of a finished PDF (ICP-Brasil A1 and A3 certificates).
 *
 * The PDF gets a signature field whose /Contents is a fixed hole and whose /ByteRange names the two
 * parts around it; those parts are signed as one detached CMS (PKCS#7, SHA-256, signed attributes:
 * content type, message digest, signing time) and the signature is written into the hole.
 * SubFilter adbe.pkcs7.detached: read by Adobe Reader, the ITI validator (validar.iti.gov.br) and
 * every PDF signature checker.
 *
 *   A1, a .pfx/.p12 file: signed here, in the browser, with node-forge. Nothing leaves the computer.
 *   A3, a USB token or smart card: the browser cannot reach a token, so the Aurora Assinador (a small
 *   PowerShell program, public/assinador) signs with the Windows certificate store, where the token's
 *   driver publishes the certificate; the token's own window asks for the PIN.
 */
import {
  PDFDocument, PDFName, PDFNumber, PDFHexString, PDFString, PDFArray, PDFDict, rgb, StandardFonts,
} from 'pdf-lib';

const SIG_BYTES = 16384;            // room for the CMS: certificate chain included, ICP chains fit in ~8 KB
const MARK = '**********';          // ten characters: each ByteRange number is written into this width
export const HELPER = 'http://127.0.0.1:47222';

const enc = new TextEncoder();
const latin = (bytes, from = 0, to = bytes.length) => {
  let s = '';
  for (let i = from; i < to; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, to)));
  return s;
};
const toB64 = (bytes) => btoa(latin(bytes));
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

function indexOf(hay, needle, from = 0) {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
function lastIndexOf(hay, needle) {
  outer: for (let i = hay.length - needle.length; i >= 0; i--) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

const two = (n) => String(n).padStart(2, '0');
const when = (d) => `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;

/** The visible seal: a framed box in the lower left of the chosen page with the signer, the date and the kind. */
async function drawSeal(doc, page, { name, issuer, date, kind }) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const clean = (t) => String(t ?? '').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff]/g, '');
  const lines = [
    [bold, 8.5, clean(`Assinado digitalmente por ${name}`)],
    [font, 7.5, clean(`Data: ${when(date)}`)],
    [font, 7.5, clean(`Certificado ${kind}${issuer ? `, emitido por ${issuer}` : ''}`)],
  ];
  const w = Math.min(320, Math.max(...lines.map(([f, s, t]) => f.widthOfTextAtSize(t, s))) + 20);
  const { x: bx, y: by } = page.getCropBox();
  const x = bx + 36, y = by + 28, h = 44;
  page.drawRectangle({ x, y, width: w, height: h, color: rgb(0.97, 0.98, 1), borderColor: rgb(0.11, 0.25, 0.66), borderWidth: 0.8 });
  let ty = y + h - 13;
  for (const [f, s, t] of lines) {
    let text = t;
    while (f.widthOfTextAtSize(text, s) > w - 16 && text.length > 4) text = `${text.slice(0, -2)}…`;
    page.drawText(text.replace('…', '...'), { x: x + 8, y: ty, size: s, font: f, color: rgb(0.1, 0.12, 0.2) });
    ty -= 12;
  }
}

/**
 * Adds the signature field with its hole. Returns the PDF and the bytes that the signer signs.
 * seal: { page: index or -1 for the last, name, issuer, kind } draws the visible seal; null leaves none.
 */
export async function preparePdf(bytes, { reason, location, name, seal }) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const pages = doc.getPages();
  const page = pages[seal && seal.page >= 0 ? Math.min(seal.page, pages.length - 1) : pages.length - 1];
  const date = new Date();
  if (seal) await drawSeal(doc, page, { ...seal, date });

  const byteRange = PDFArray.withContext(ctx);
  byteRange.push(PDFNumber.of(0));
  byteRange.push(PDFName.of(MARK));
  byteRange.push(PDFName.of(MARK));
  byteRange.push(PDFName.of(MARK));
  const sig = ctx.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: byteRange,
    Contents: PDFHexString.of('0'.repeat(SIG_BYTES * 2)),
    M: PDFString.fromDate(date),
  });
  if (reason) sig.set(PDFName.of('Reason'), PDFString.of(reason));
  if (location) sig.set(PDFName.of('Location'), PDFString.of(location));
  if (name) sig.set(PDFName.of('Name'), PDFString.of(name));
  const sigRef = ctx.register(sig);

  const form = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  const fields = form?.lookupMaybe(PDFName.of('Fields'), PDFArray);
  let n = 1;
  // field names are a literal or a hex string, whichever the PDF's writer chose
  const taken = new Set((fields?.asArray() ?? []).map((r) => ctx.lookup(r)?.lookup?.(PDFName.of('T'))?.decodeText?.()));
  while (taken.has(`Assinatura${n}`)) n++;
  const widget = ctx.obj({
    Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [0, 0, 0, 0], F: 132,
    T: PDFString.of(`Assinatura${n}`), V: sigRef, P: page.ref,
  });
  const widgetRef = ctx.register(widget);
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (annots) annots.push(widgetRef); else page.node.set(PDFName.of('Annots'), ctx.obj([widgetRef]));
  if (form) {
    if (fields) fields.push(widgetRef); else form.set(PDFName.of('Fields'), ctx.obj([widgetRef]));
    form.set(PDFName.of('SigFlags'), PDFNumber.of(3));
  } else {
    doc.catalog.set(PDFName.of('AcroForm'), ctx.obj({ SigFlags: 3, Fields: [widgetRef] }));
  }

  const pdf = await doc.save({ useObjectStreams: false });
  // the hole: the hex string after the last /Contents (ours, written last), angle brackets included
  const cAt = lastIndexOf(pdf, enc.encode(`/Contents <${'0'.repeat(64)}`));
  if (cAt < 0) throw new Error('Não foi possível preparar o espaço da assinatura no PDF.');
  const start = indexOf(pdf, enc.encode('<'), cAt);
  const end = indexOf(pdf, enc.encode('>'), start) + 1;
  const range = [0, start, end, pdf.length - end];
  const rAt = lastIndexOf(pdf, enc.encode(`/ByteRange [ 0 /${MARK} /${MARK} /${MARK} ]`));
  if (rAt < 0) throw new Error('Não foi possível marcar o intervalo assinado no PDF.');
  const slot = `/ByteRange [ 0 /${MARK} /${MARK} /${MARK} ]`.length;
  const text = `/ByteRange [${range.join(' ')}]`;
  if (text.length > slot) throw new Error('O PDF é grande demais para a marcação da assinatura.');
  pdf.set(enc.encode(text.padEnd(slot, ' ')), rAt);

  const signed = new Uint8Array(range[1] + range[3]);
  signed.set(pdf.subarray(0, range[1]), 0);
  signed.set(pdf.subarray(range[2]), range[1]);
  return { pdf, start, end, signed };
}

/** Writes the CMS (DER bytes) into the hole. */
export function insertSignature({ pdf, start, end }, cms) {
  const hex = Array.from(cms, (b) => b.toString(16).padStart(2, '0')).join('');
  const room = end - start - 2;
  if (hex.length > room) throw new Error('A assinatura não coube no espaço reservado (cadeia de certificados longa demais).');
  const out = pdf.slice();
  out.set(enc.encode(hex.padEnd(room, '0')), start + 1);
  return out;
}

/* ----------------------------------------------------------------------------- A1: the .pfx file */

/** Opens a .pfx/.p12: the signing key, its certificate and the chain. Throws a plain message on a wrong password. */
export async function openPfx(fileBytes, password) {
  const forge = (await import('node-forge')).default;
  let p12;
  try {
    const asn = forge.asn1.fromDer(forge.util.createBuffer(latin(new Uint8Array(fileBytes))));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn, false, password);
  } catch (err) {
    if (/mac|password|invalid/i.test(String(err?.message))) throw new Error('A senha do certificado não confere.');
    throw new Error('Este arquivo não é um certificado .pfx/.p12 válido.');
  }
  const bag = (type) => Object.values(p12.getBags({ bagType: type })).flat();
  const keys = [...bag(forge.pki.oids.pkcs8ShroudedKeyBag), ...bag(forge.pki.oids.keyBag)].filter((b) => b.key);
  const certs = bag(forge.pki.oids.certBag).map((b) => b.cert).filter(Boolean);
  if (!keys.length) throw new Error('O arquivo não traz a chave privada do certificado.');
  const key = keys[0].key;
  // the signer's certificate is the one whose public key matches the private key
  const cert = certs.find((c) => c.publicKey.n?.equals?.(key.n)) ?? certs[0];
  if (!cert) throw new Error('O arquivo não traz o certificado.');
  return { forge, key, cert, chain: certs.filter((c) => c !== cert), info: certInfo(cert) };
}

const cn = (attrs) => attrs.getField('CN')?.value ?? attrs.getField('O')?.value ?? '';
/** The ICP-Brasil e-CPF/e-CNPJ common name is "NAME:12345678900"; the seal shows the name alone. */
export const personName = (common) => String(common).split(':')[0].trim();

function certInfo(cert) {
  return {
    name: personName(cn(cert.subject)),
    subject: cn(cert.subject),
    issuer: cn(cert.issuer),
    notBefore: cert.validity.notBefore,
    notAfter: cert.validity.notAfter,
  };
}

/** Signs the prepared bytes with an opened A1 certificate; returns the CMS as DER bytes. */
export function signWithPfx({ forge, key, cert, chain }, signed) {
  const now = new Date();
  if (now > cert.validity.notAfter) throw new Error(`O certificado venceu em ${cert.validity.notAfter.toLocaleDateString('pt-BR')}.`);
  if (now < cert.validity.notBefore) throw new Error('O certificado ainda não está válido.');
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(latin(signed));
  p7.addCertificate(cert);
  for (const c of chain) p7.addCertificate(c);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: now },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return Uint8Array.from(der, (c) => c.charCodeAt(0));
}

/* ----------------------------------------------------------------------------- A3: the Aurora Assinador */

async function helper(path, body) {
  let res;
  try {
    res = await fetch(HELPER + path, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { method: 'GET' });
  } catch {
    throw new Error('O Aurora Assinador não está aberto neste computador.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `O Aurora Assinador respondeu com erro ${res.status}.`);
  return data;
}

/** Is the Aurora Assinador running? Resolves its version, or null. */
export async function helperStatus() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    const res = await fetch(`${HELPER}/status`, { signal: ctl.signal });
    clearTimeout(t);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** The signing certificates in the Windows store (the token's, while it is plugged in). */
export async function helperCerts() {
  const { certs } = await helper('/certs');
  return (certs ?? []).map((c) => ({ ...c, name: personName(c.subject), notAfter: new Date(c.notAfter) }));
}

/** Signs the prepared bytes with the chosen certificate; the token asks for its PIN. Returns DER bytes. */
export async function signWithHelper(thumbprint, signed) {
  const { cms } = await helper('/sign', { thumbprint, data: toB64(signed) });
  return fromB64(cms);
}
