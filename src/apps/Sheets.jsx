import { useEffect, useMemo, useRef, useState } from 'react';
import { COLS, ROWS, addr, colName, computeSheet, display } from '../lib/formula.js';
import { readXlsx, writeXlsx } from '../lib/xlsx.js';
import { baseName, downloadBlob, loadState, pickFile, saveState } from '../lib/files.js';
import TopBar from './TopBar.jsx';

const STORE = 'aurora.sheets';
const BLANK = { name: 'Planilha sem título', cells: {}, bold: {} };

export default function Sheets({ initialFile, fresh, onHome }) {
  const [sheet, setSheet] = useState(() => (fresh || initialFile ? BLANK : loadState(STORE, BLANK)));
  const [sel, setSel] = useState({ r: 0, c: 0 });
  const [editing, setEditing] = useState(null);
  const [status, setStatus] = useState('');
  const grid = useRef(null);
  const editInput = useRef(null);

  const getValue = useMemo(() => computeSheet(sheet.cells), [sheet.cells]);
  const selKey = addr(sel.r, sel.c);
  const selRaw = sheet.cells[selKey] ?? '';

  useEffect(() => saveState(STORE, sheet), [sheet]);
  useEffect(() => {
    if (initialFile) loadFile(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (editing?.inCell) editInput.current?.focus();
  }, [editing?.inCell]);

  async function loadFile(file) {
    setStatus('Abrindo…');
    try {
      const { cells, bold } = await readXlsx(file);
      setSheet({ name: baseName(file.name), cells, bold });
      setSel({ r: 0, c: 0 });
      setStatus('');
    } catch (e) {
      setStatus(`Não consegui abrir: ${e.message}`);
    }
  }

  function setCells(updates) {
    setSheet((s) => {
      const cells = { ...s.cells };
      for (const [k, v] of Object.entries(updates)) {
        if (v === '' || v == null) delete cells[k];
        else cells[k] = v;
      }
      return { ...s, cells };
    });
  }

  function move(dr, dc) {
    setSel((s) => ({
      r: Math.min(ROWS - 1, Math.max(0, s.r + dr)),
      c: Math.min(COLS - 1, Math.max(0, s.c + dc)),
    }));
  }

  function commit(dr = 0, dc = 0) {
    if (editing) setCells({ [selKey]: editing.value });
    setEditing(null);
    move(dr, dc);
    grid.current?.focus();
  }

  function onGridKey(e) {
    if (editing) return;
    const k = e.key;
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (arrows[k]) {
      e.preventDefault();
      move(...arrows[k]);
    } else if (k === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) move(-1, 0);
      else setEditing({ value: selRaw, inCell: true });
    } else if (k === 'Tab') {
      e.preventDefault();
      move(0, e.shiftKey ? -1 : 1);
    } else if (k === 'F2') {
      e.preventDefault();
      setEditing({ value: selRaw, inCell: true });
    } else if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      setCells({ [selKey]: '' });
    } else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'b') {
      e.preventDefault();
      toggleBold();
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setEditing({ value: k, inCell: true });
    }
  }

  function onEditKey(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(e.shiftKey ? -1 : 1, 0);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit(0, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      setEditing(null);
      grid.current?.focus();
    }
  }

  function onPaste(e) {
    if (editing) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const updates = {};
    text.replace(/\r?\n$/, '').split(/\r?\n/).forEach((line, dr) =>
      line.split('\t').forEach((val, dc) => {
        const r = sel.r + dr;
        const c = sel.c + dc;
        if (r < ROWS && c < COLS) updates[addr(r, c)] = val;
      })
    );
    setCells(updates);
  }

  function onCopy(e) {
    if (editing) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', selRaw);
  }

  function toggleBold() {
    setSheet((s) => {
      const bold = { ...s.bold };
      if (bold[selKey]) delete bold[selKey];
      else bold[selKey] = true;
      return { ...s, bold };
    });
  }

  function insertSum() {
    let top = sel.r - 1;
    while (top >= 0 && typeof getValue(top, sel.c) === 'number') top--;
    const from = top + 1;
    const formula = from < sel.r ? `=SOMA(${addr(from, sel.c)}:${addr(sel.r - 1, sel.c)})` : '=SOMA()';
    setCells({ [selKey]: formula });
  }

  async function exportXlsx() {
    setStatus('Gerando .xlsx…');
    try {
      downloadBlob(await writeXlsx(sheet, getValue), `${sheet.name || 'planilha'}.xlsx`);
      setStatus('Salvo');
    } catch (e) {
      setStatus(`Erro ao salvar: ${e.message}`);
    }
  }

  const formulaValue = editing ? editing.value : selRaw;

  return (
    <div className="app app-sheets">
      <TopBar
        app="sheets"
        appName="Planilha"
        name={sheet.name}
        onName={(name) => setSheet((s) => ({ ...s, name }))}
        onHome={onHome}
        status={status}
        actions={[
          { label: 'Novo', onClick: () => { setSheet(BLANK); setSel({ r: 0, c: 0 }); } },
          { label: 'Abrir .xlsx', onClick: async () => { const f = await pickFile('.xlsx'); if (f) loadFile(f); } },
          { label: 'Baixar .xlsx', onClick: exportXlsx, primary: true },
        ]}
      />
      <div className="toolbar">
        <button className={`tool tool-b ${sheet.bold[selKey] ? 'on' : ''}`} title="Negrito (Ctrl+B)" onClick={toggleBold}>N</button>
        <button className="tool" title="Soma automática" onClick={insertSum}>Σ Soma</button>
        <span className="tool-sep" />
        <span className="cell-name">{selKey}</span>
        <span className="fx">fx</span>
        <input
          className="formula-bar"
          value={formulaValue}
          placeholder="Digite um valor ou uma fórmula, ex.: =SOMA(A1:A5)"
          onFocus={() => !editing && setEditing({ value: selRaw, inCell: false })}
          onChange={(e) => setEditing({ value: e.target.value, inCell: false })}
          onKeyDown={onEditKey}
          onBlur={() => editing && !editing.inCell && commit()}
        />
      </div>
      <div
        className="grid-wrap"
        ref={grid}
        tabIndex={0}
        onKeyDown={onGridKey}
        onPaste={onPaste}
        onCopy={onCopy}
      >
        <table className="grid">
          <thead>
            <tr>
              <th className="corner" />
              {Array.from({ length: COLS }, (_, c) => (
                <th key={c} className={c === sel.c ? 'hl' : ''}>{colName(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ROWS }, (_, r) => (
              <tr key={r}>
                <th className={r === sel.r ? 'hl' : ''}>{r + 1}</th>
                {Array.from({ length: COLS }, (_, c) => {
                  const key = addr(r, c);
                  const isSel = r === sel.r && c === sel.c;
                  const v = sheet.cells[key] != null ? getValue(r, c) : '';
                  const cls = [
                    isSel && 'sel',
                    typeof v === 'number' && 'num',
                    typeof v === 'string' && v.startsWith('#') && 'err',
                    sheet.bold[key] && 'bold',
                  ].filter(Boolean).join(' ');
                  return (
                    <td
                      key={c}
                      className={cls}
                      onMouseDown={() => { if (editing) commit(); setSel({ r, c }); }}
                      onDoubleClick={() => setEditing({ value: sheet.cells[key] ?? '', inCell: true })}
                    >
                      {isSel && editing?.inCell ? (
                        <input
                          ref={editInput}
                          className="cell-input"
                          value={editing.value}
                          onChange={(e) => setEditing({ value: e.target.value, inCell: true })}
                          onKeyDown={onEditKey}
                          onBlur={() => commit()}
                        />
                      ) : (
                        display(v)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <footer className="statusbar">
        {typeof getValue(sel.r, sel.c) === 'number' && sheet.cells[selKey] != null
          ? `Valor: ${display(getValue(sel.r, sel.c))}`
          : 'Enter edita · Tab avança · cole dados de outras planilhas com Ctrl+V'}
      </footer>
    </div>
  );
}
