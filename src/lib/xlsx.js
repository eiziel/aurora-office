import { COLS, ROWS, addr, literal, toFileFormula } from './formula.js';

async function excel() {
  const mod = await import('exceljs');
  return mod.default ?? mod;
}

function cellRaw(cell) {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.formula || v.sharedFormula) return `=${cell.formula}`;
    if (v instanceof Date) return v.toLocaleDateString('pt-BR');
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    if (v.error) return v.error;
    return cell.text ?? '';
  }
  return String(v);
}

export async function readXlsx(file) {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  const cells = {};
  const bold = {};
  if (!ws) return { cells, bold };
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    if (r > ROWS) return;
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (c > COLS) return;
      const key = addr(r - 1, c - 1);
      const raw = cellRaw(cell);
      if (raw !== '') cells[key] = raw;
      if (cell.font?.bold) bold[key] = true;
    });
  });
  return { cells, bold };
}

export async function writeXlsx({ name, cells, bold }, getValue) {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Aurora Office';
  const ws = wb.addWorksheet(name.slice(0, 31) || 'Planilha1');
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const key = addr(r, c);
      const raw = cells[key];
      if (raw == null || raw === '') continue;
      const cell = ws.getCell(key);
      if (raw.startsWith('=')) {
        const result = getValue(r, c);
        cell.value = { formula: toFileFormula(raw.slice(1)), result: typeof result === 'string' && result.startsWith('#') ? undefined : result };
      } else {
        cell.value = literal(raw);
      }
      if (bold[key]) cell.font = { bold: true };
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
