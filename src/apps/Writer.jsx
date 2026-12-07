import { useEffect, useRef, useState } from 'react';
import { docxToHtml, htmlToDocxBlob } from '../lib/docx.js';
import { baseName, downloadBlob, loadState, pickFile, saveState } from '../lib/files.js';
import TopBar from './TopBar.jsx';

const STORE = 'aurora.writer';
const BLANK = { name: 'Documento sem título', html: '<p><br></p>' };

const TOOLS = [
  { cmd: 'bold', label: 'N', title: 'Negrito (Ctrl+B)', cls: 'b' },
  { cmd: 'italic', label: 'I', title: 'Itálico (Ctrl+I)', cls: 'i' },
  { cmd: 'underline', label: 'S', title: 'Sublinhado (Ctrl+U)', cls: 'u' },
  { cmd: 'strikeThrough', label: 'R', title: 'Riscado', cls: 's' },
  null,
  { cmd: 'insertUnorderedList', label: '• Lista', title: 'Lista com marcadores' },
  { cmd: 'insertOrderedList', label: '1. Lista', title: 'Lista numerada' },
  null,
  { cmd: 'justifyLeft', label: 'Esq', title: 'Alinhar à esquerda' },
  { cmd: 'justifyCenter', label: 'Centro', title: 'Centralizar' },
  { cmd: 'justifyRight', label: 'Dir', title: 'Alinhar à direita' },
  { cmd: 'justifyFull', label: 'Just', title: 'Justificar' },
  null,
  { cmd: 'undo', label: '↶', title: 'Desfazer (Ctrl+Z)' },
  { cmd: 'redo', label: '↷', title: 'Refazer (Ctrl+Y)' },
];

export default function Writer({ initialFile, fresh, onHome }) {
  const editor = useRef(null);
  const [doc] = useState(() => (fresh || initialFile ? BLANK : loadState(STORE, BLANK)));
  const [name, setName] = useState(doc.name);
  const [status, setStatus] = useState('');
  const [words, setWords] = useState(0);

  function persist() {
    const el = editor.current;
    if (!el) return;
    saveState(STORE, { name, html: el.innerHTML });
    const text = el.innerText.trim();
    setWords(text ? text.split(/\s+/).length : 0);
  }

  useEffect(() => {
    editor.current.innerHTML = doc.html;
    persist();
    if (initialFile) loadFile(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(persist, [name]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadFile(file) {
    setStatus('Abrindo…');
    try {
      editor.current.innerHTML = (await docxToHtml(file)) || '<p><br></p>';
      setName(baseName(file.name));
      setStatus('');
      persist();
    } catch (e) {
      setStatus(`Não consegui abrir: ${e.message}`);
    }
  }

  function exec(cmd, value) {
    editor.current.focus();
    document.execCommand(cmd, false, value);
    persist();
  }

  async function exportDocx() {
    setStatus('Gerando .docx…');
    try {
      downloadBlob(await htmlToDocxBlob(editor.current), `${name || 'documento'}.docx`);
      setStatus('Salvo');
    } catch (e) {
      setStatus(`Erro ao salvar: ${e.message}`);
    }
  }

  function newDoc() {
    editor.current.innerHTML = BLANK.html;
    setName(BLANK.name);
  }

  return (
    <div className="app app-writer">
      <TopBar
        app="writer"
        appName="Texto"
        name={name}
        onName={setName}
        onHome={onHome}
        status={status}
        actions={[
          { label: 'Novo', onClick: newDoc },
          { label: 'Abrir .docx', onClick: async () => { const f = await pickFile('.docx'); if (f) loadFile(f); } },
          { label: 'Baixar .docx', onClick: exportDocx, primary: true },
          { label: 'Imprimir / PDF', onClick: () => window.print() },
        ]}
      />
      <div className="toolbar">
        <select
          className="tool-select"
          defaultValue=""
          onChange={(e) => { exec('formatBlock', e.target.value); e.target.value = ''; }}
          title="Estilo do parágrafo"
        >
          <option value="" disabled>Estilo</option>
          <option value="P">Normal</option>
          <option value="H1">Título 1</option>
          <option value="H2">Título 2</option>
          <option value="H3">Título 3</option>
        </select>
        {TOOLS.map((t, i) =>
          t ? (
            <button
              key={t.cmd}
              className={`tool ${t.cls ? `tool-${t.cls}` : ''}`}
              title={t.title}
              onMouseDown={(e) => { e.preventDefault(); exec(t.cmd); }}
            >
              {t.label}
            </button>
          ) : (
            <span key={`sep${i}`} className="tool-sep" />
          )
        )}
      </div>
      <div className="writer-scroll">
        <div
          ref={editor}
          className="page"
          contentEditable
          suppressContentEditableWarning
          spellCheck
          onInput={persist}
        />
      </div>
      <footer className="statusbar">{words} {words === 1 ? 'palavra' : 'palavras'}</footer>
    </div>
  );
}
