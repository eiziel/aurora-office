import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TopBar from './TopBar.jsx';
import Icon from './PdfIcons.jsx';
import PdfPage, { newId } from './PdfPage.jsx';
import SignModal from './SignModal.jsx';
import CertSignModal from './CertSignModal.jsx';
import { baseName, downloadBlob, pickFile } from '../lib/files.js';
import { idbGet, idbSet } from '../lib/idb.js';
import {
  openSource, PasswordNeeded, blankPdf, imagesToPdf, exportPdf, searchText, displaySize, renderPage, pagePng, FONTS,
} from '../lib/pdf.js';

const STORE = 'pdf.last';
const COLORS = ['#1b1b1b', '#d92d20', '#1a4be0', '#1f8a4c', '#f79009'];
const HIGHLIGHTS = ['#ffe94d', '#a1ffcb', '#9fd4ff', '#ffb3d9'];
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];

const TOOLS = [
  [['select', 'Selecionar e mover (V)']],
  [['text', 'Adicionar texto (T)'], ['note', 'Comentário'], ['date', 'Data de hoje']],
  [['highlight', 'Destacar'], ['ink', 'Desenhar à mão'], ['whiteout', 'Corretivo: cobre o que está escrito']],
  [['rect', 'Retângulo'], ['ellipse', 'Elipse'], ['line', 'Linha'], ['arrow', 'Seta']],
  [['check', 'Marcar ✓'], ['cross', 'Marcar ✕'], ['dot', 'Ponto']],
];

const blankState = { sources: [], pages: [], annots: {}, fields: {} };

export default function Pdf({ initialFile, fresh, onHome }) {
  const [name, setName] = useState('Documento');
  const [doc, setDoc] = useState(blankState);
  const [tool, setTool] = useState('select');
  const [placing, setPlacing] = useState(null);
  const [style, setStyle] = useState({ color: COLORS[0], highlight: HIGHLIGHTS[0], size: 14, width: 2, font: 'sans' });
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(true);
  const [sel, setSel] = useState(null); // { pageId, id }
  const [editing, setEditing] = useState(null);
  const [current, setCurrent] = useState(0);
  const [status, setStatus] = useState('Abrindo…');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState(null);
  const [hitAt, setHitAt] = useState(0);
  const [dragFrom, setDragFrom] = useState(null);
  const past = useRef([]);
  const future = useRef([]);
  const scroller = useRef(null);
  const pageEls = useRef(new Map());
  const pwResolve = useRef(null);
  const searchBox = useRef(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  /* ------------------------------------------------------------ history */
  const snapshot = useCallback(() => {
    const d = docRef.current;
    past.current.push({ pages: d.pages, annots: d.annots, fields: d.fields });
    if (past.current.length > 100) past.current.shift();
    future.current = [];
  }, []);
  const change = useCallback((fn, record = true) => {
    if (record) snapshot();
    setDoc((d) => ({ ...d, ...fn(d) }));
  }, [snapshot]);
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    const d = docRef.current;
    future.current.push({ pages: d.pages, annots: d.annots, fields: d.fields });
    setDoc((x) => ({ ...x, ...prev }));
    setSel(null);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    const d = docRef.current;
    past.current.push({ pages: d.pages, annots: d.annots, fields: d.fields });
    setDoc((x) => ({ ...x, ...next }));
  };

  /* ------------------------------------------------------------ opening */
  const askPassword = (wrong) => new Promise((resolve) => {
    pwResolve.current = resolve;
    setModal({ kind: 'password', wrong });
  });

  async function readSource(bytes, password) {
    let pw = password;
    for (;;) {
      try {
        return await openSource(bytes, pw);
      } catch (err) {
        if (!(err instanceof PasswordNeeded)) throw err;
        pw = await askPassword(err.wrong);
        if (pw == null) throw new Error('Arquivo não aberto: a senha não foi informada.');
      }
    }
  }

  const pagesOf = (srcIndex, source) => source.sizes.map((_, i) => ({ id: newId(), src: srcIndex, index: i, rotate: 0 }));

  async function load(bytesList, title, keep = {}) {
    const sources = [];
    for (const b of bytesList) sources.push(await readSource(b.bytes ?? b, b.password));
    const pages = keep.pages ?? sources.flatMap((s, i) => pagesOf(i, s));
    past.current = [];
    future.current = [];
    setDoc({ sources, pages, annots: keep.annots ?? {}, fields: keep.fields ?? {} });
    setName(title);
    setSel(null);
    setHits(null);
    setStatus(sources.some((s) => !s.editable) ? 'Protegido: dá para ler, mas não salvar alterações' : '');
  }

  useEffect(() => {
    (async () => {
      try {
        if (initialFile) {
          await load([new Uint8Array(await initialFile.arrayBuffer())], baseName(initialFile.name));
          return;
        }
        if (!fresh) {
          const last = await idbGet(STORE);
          if (last?.sources?.length) {
            await load(last.sources, last.name, last);
            return;
          }
        }
        await load([await blankPdf(1)], 'Documento');
      } catch (err) {
        setStatus(err.message);
        await load([await blankPdf(1)], 'Documento');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the work in this browser
  useEffect(() => {
    if (!doc.sources.length) return undefined;
    const t = setTimeout(async () => {
      const ok = await idbSet(STORE, {
        name,
        sources: doc.sources.map((s) => ({ bytes: s.bytes, password: s.password })),
        pages: doc.pages,
        annots: doc.annots,
        fields: doc.fields,
      });
      if (ok) setStatus((s) => (s.startsWith('Protegido') || s.startsWith('Erro') ? s : 'Salvo neste navegador'));
    }, 700);
    return () => clearTimeout(t);
  }, [doc, name]);

  /* ------------------------------------------------------------ zoom */
  const widest = useMemo(() => Math.max(1, ...doc.pages.map((p) => displaySize(doc.sources[p.src].sizes[p.index], p.rotate).w)), [doc]);
  useEffect(() => {
    if (!fitWidth || !scroller.current) return undefined;
    const fit = () => setZoom(Math.max(0.3, Math.min(2.5, (scroller.current.clientWidth - 64) / widest)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(scroller.current);
    return () => ro.disconnect();
  }, [fitWidth, widest]);
  const zoomBy = (dir) => {
    setFitWidth(false);
    setZoom((z) => (dir > 0 ? ZOOMS.find((s) => s > z + 0.01) ?? z : [...ZOOMS].reverse().find((s) => s < z - 0.01) ?? z));
  };

  /* ------------------------------------------------------------ pages in view */
  const pageRef = useCallback((id, el) => {
    if (el) pageEls.current.set(id, el);
    else pageEls.current.delete(id);
  }, []);
  function onScroll() {
    const box = scroller.current.getBoundingClientRect();
    const mid = box.top + box.height / 3;
    let best = 0;
    doc.pages.forEach((p, i) => {
      const el = pageEls.current.get(p.id);
      if (el && el.getBoundingClientRect().top <= mid) best = i;
    });
    setCurrent(best);
  }
  const goTo = (i, smooth = true) => {
    const p = doc.pages[Math.max(0, Math.min(doc.pages.length - 1, i))];
    pageEls.current.get(p?.id)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  };

  /* ------------------------------------------------------------ marks */
  const act = useMemo(() => ({
    snapshot,
    add: (pageId, a, selectIt) => {
      change((d) => ({ annots: { ...d.annots, [pageId]: [...(d.annots[pageId] ?? []), a] } }));
      if (selectIt) setSel({ pageId, id: a.id });
      setPlacing(null);
    },
    update: (pageId, id, patch) => change((d) => ({
      annots: { ...d.annots, [pageId]: (d.annots[pageId] ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) },
    }), false),
    select: (pageId, id) => setSel(pageId ? { pageId, id } : null),
    edit: (id, pageId, doneId) => {
      if (id) {
        snapshot();
        setEditing(id);
        return;
      }
      setEditing(null);
      // a text box left empty goes away
      setDoc((d) => {
        const pid = pageId ?? Object.keys(d.annots).find((k) => d.annots[k].some((x) => x.id === doneId));
        const a = pid && d.annots[pid].find((x) => x.id === doneId);
        if (!a || !(a.type === 'text' || a.type === 'note') || String(a.text ?? '').trim()) return d;
        return { ...d, annots: { ...d.annots, [pid]: d.annots[pid].filter((x) => x.id !== doneId) } };
      });
    },
  }), [change, snapshot]);

  const selected = sel && (doc.annots[sel.pageId] ?? []).find((a) => a.id === sel.id);
  function setProp(key, value) {
    setStyle((s) => ({ ...s, [key]: value }));
    if (!selected) return;
    const patch = {};
    if (key === 'color' && selected.type !== 'highlight' && selected.type !== 'whiteout' && selected.type !== 'image') patch.color = value;
    if (key === 'highlight' && selected.type === 'highlight') patch.color = value;
    if (key === 'size' && (selected.type === 'text')) patch.size = value;
    if (key === 'width' && ['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(selected.type)) patch.width = value;
    if (key === 'font' && selected.type === 'text') patch.font = value;
    if (Object.keys(patch).length) change((d) => ({ annots: { ...d.annots, [sel.pageId]: d.annots[sel.pageId].map((a) => (a.id === sel.id ? { ...a, ...patch } : a)) } }));
  }
  function removeSelected() {
    if (!sel) return;
    change((d) => ({ annots: { ...d.annots, [sel.pageId]: (d.annots[sel.pageId] ?? []).filter((a) => a.id !== sel.id) } }));
    setSel(null);
  }
  function duplicateSelected() {
    if (!selected) return;
    const copy = JSON.parse(JSON.stringify(selected));
    copy.id = newId();
    const k = 0.02;
    if (copy.points) copy.points = copy.points.map(([u, v]) => [u + k, v + k]);
    if ('x1' in copy) Object.assign(copy, { x1: copy.x1 + k, y1: copy.y1 + k, x2: copy.x2 + k, y2: copy.y2 + k });
    if ('x' in copy) Object.assign(copy, { x: copy.x + k, y: copy.y + k });
    act.add(sel.pageId, copy, true);
  }

  /* ------------------------------------------------------------ pages */
  function rotatePage(i) {
    setHits(null);
    change((d) => {
      const p = d.pages[i];
      const view = displaySize(d.sources[p.src].sizes[p.index], p.rotate);
      return {
        pages: d.pages.map((x, k) => (k === i ? { ...x, rotate: (x.rotate + 90) % 360 } : x)),
        annots: { ...d.annots, [p.id]: (d.annots[p.id] ?? []).map((a) => turnMark(a, view)) },
      };
    });
  }
  function movePage(from, to) {
    if (to < 0 || to >= doc.pages.length || from === to) return;
    change((d) => {
      const pages = [...d.pages];
      const [p] = pages.splice(from, 1);
      pages.splice(to, 0, p);
      return { pages };
    });
  }
  function deletePage(i) {
    if (doc.pages.length === 1) { setStatus('Um PDF precisa de pelo menos uma página.'); return; }
    change((d) => ({ pages: d.pages.filter((_, k) => k !== i) }));
  }
  async function addSources(list, at) {
    const added = [];
    for (const b of list) added.push(await readSource(b));
    setDoc((d) => {
      past.current.push({ pages: d.pages, annots: d.annots, fields: d.fields });
      const sources = [...d.sources, ...added];
      const fresh = added.flatMap((s, k) => pagesOf(d.sources.length + k, s));
      const pages = [...d.pages];
      pages.splice(at ?? pages.length, 0, ...fresh);
      return { ...d, sources, pages };
    });
    return added;
  }
  async function insertBlank() {
    const at = current + 1;
    await addSources([await blankPdf(1)], at);
    setTimeout(() => goTo(at), 60);
  }
  async function combine() {
    const file = await pickFile('application/pdf,.pdf');
    if (!file) return;
    try {
      setBusy(true);
      await addSources([new Uint8Array(await file.arrayBuffer())]);
      setStatus(`${file.name} juntado ao final`);
    } catch (err) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }

  /* ------------------------------------------------------------ files out */
  async function build(pages = doc.pages) {
    return exportPdf({ sources: doc.sources, pages, annots: doc.annots, fields: doc.fields });
  }
  async function run(label, fn) {
    setBusy(true);
    setStatus(label);
    try {
      await fn();
    } catch (err) {
      setStatus(`Erro: ${err.message}`);
      return;
    } finally {
      setBusy(false);
    }
    setStatus('Pronto');
  }
  const download = () => run('Gerando o PDF…', async () => {
    downloadBlob(new Blob([await build()], { type: 'application/pdf' }), `${name || 'Documento'}.pdf`);
  });
  const extract = (i) => run('Extraindo a página…', async () => {
    downloadBlob(new Blob([await build([doc.pages[i]])], { type: 'application/pdf' }), `${name} - página ${i + 1}.pdf`);
  });
  const split = () => run('Separando as páginas…', async () => {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (let i = 0; i < doc.pages.length; i++) {
      zip.file(`${name} - página ${String(i + 1).padStart(2, '0')}.pdf`, await build([doc.pages[i]]));
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), `${name} - páginas.zip`);
  });
  const toPng = (i) => run('Gerando a imagem…', async () => {
    const p = doc.pages[i];
    const out = await exportPdf({ sources: doc.sources, pages: [p], annots: doc.annots, fields: doc.fields });
    const src = await openSource(out);
    downloadBlob(await pagePng(src, 0, 0), `${name} - página ${i + 1}.png`);
    src.doc.destroy();
  });
  const print = () => run('Preparando a impressão…', async () => {
    const url = URL.createObjectURL(new Blob([await build()], { type: 'application/pdf' }));
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    frame.src = url;
    frame.onload = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        window.open(url, '_blank');
      }
      setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60000);
    };
    document.body.appendChild(frame);
  });
  async function openFile() {
    const file = await pickFile('application/pdf,.pdf');
    if (!file) return;
    try {
      setBusy(true);
      await load([new Uint8Array(await file.arrayBuffer())], baseName(file.name));
    } catch (err) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function fromImages() {
    const files = await new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      input.onchange = () => resolve([...input.files]);
      input.click();
    });
    if (!files.length) return;
    run('Criando o PDF…', async () => {
      await load([await imagesToPdf(files)], files.length === 1 ? baseName(files[0].name) : 'Imagens');
    });
  }
  async function addImage() {
    const file = await pickFile('image/*');
    if (!file) return;
    const src = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsDataURL(file);
    });
    const im = new Image();
    im.onload = () => {
      setPlacing({ src, ratio: im.naturalHeight / im.naturalWidth, width: 220 });
      setTool('select');
      setStatus('Clique na página onde a imagem vai ficar');
    };
    im.src = src;
  }

  /* ------------------------------------------------------------ search */
  async function find(e) {
    e?.preventDefault();
    if (!query.trim()) { setHits(null); return; }
    const res = await searchText(doc.sources, doc.pages, query);
    setHits(res);
    setHitAt(0);
    setStatus(res.length ? `${res.reduce((n, h) => n + h.boxes.length, 0)} resultados` : 'Nada encontrado');
    if (res[0]) goTo(doc.pages.findIndex((p) => p.id === res[0].pageId));
  }
  const flatHits = useMemo(() => (hits ?? []).flatMap((h) => h.boxes.map((_, i) => ({ pageId: h.pageId, i }))), [hits]);
  function stepHit(dir) {
    if (!flatHits.length) return;
    const n = (hitAt + dir + flatHits.length) % flatHits.length;
    setHitAt(n);
    goTo(doc.pages.findIndex((p) => p.id === flatHits[n].pageId));
  }

  /* ------------------------------------------------------------ keys */
  useEffect(() => {
    const onKey = (e) => {
      if (modal) return;
      const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); searchBox.current?.focus(); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); download(); return; }
      if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); print(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeSelected(); return; }
      if (e.key === 'Escape') { setSel(null); setPlacing(null); setTool('select'); return; }
      if (mod) return;
      const k = e.key.toLowerCase();
      if (k === 'v') setTool('select');
      if (k === 't') setTool('text');
      if (k === 'h') setTool('highlight');
      if (k === 'd') setTool('ink');
      if (e.key === 'PageDown') goTo(current + 1);
      if (e.key === 'PageUp') goTo(current - 1);
      if (sel && selected && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const st = (e.shiftKey ? 10 : 1) / 600;
        const [dx, dy] = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
        const patch = selected.points ? { points: selected.points.map(([u, v]) => [u + dx, v + dy]) }
          : 'x1' in selected ? { x1: selected.x1 + dx, y1: selected.y1 + dy, x2: selected.x2 + dx, y2: selected.y2 + dy }
            : { x: selected.x + dx, y: selected.y + dy };
        act.update(sel.pageId, sel.id, patch);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ------------------------------------------------------------ view */
  const nFields = doc.sources.reduce((n, s) => n + s.fields.length, 0);
  const shownStatus = [
    doc.pages.length ? `${doc.pages.length} ${doc.pages.length === 1 ? 'página' : 'páginas'}` : '',
    nFields ? `formulário com ${nFields} campos` : '',
    status,
  ].filter(Boolean).join(' · ');
  const pickTool = (t) => { setTool(t); setPlacing(null); setSel(null); };
  const showsText = tool === 'text' || tool === 'date' || selected?.type === 'text';
  const showsWidth = ['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(tool) || ['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(selected?.type);
  const showsHighlight = tool === 'highlight' || selected?.type === 'highlight';

  return (
    <div className="app app-pdf">
      <TopBar
        app="pdf"
        appName="PDF"
        name={name}
        onName={setName}
        onHome={onHome}
        status={busy ? 'Trabalhando…' : shownStatus}
        actions={[
          { label: 'Abrir PDF', onClick: openFile },
          { label: 'Juntar PDF', onClick: combine },
          { label: 'Imagens → PDF', onClick: fromImages },
          { label: 'Imprimir', onClick: print },
          { label: 'Assinar com certificado', onClick: () => setModal({ kind: 'cert' }) },
          { label: 'Baixar PDF', onClick: download, primary: true },
        ]}
      />

      <div className="toolbar pdf-toolbar" role="toolbar" aria-label="Ferramentas do PDF">
        {TOOLS.map((group, g) => (
          <span key={g} className="tool-group">
            {group.map(([id, label]) => (
              <button key={id} className={`tool ${tool === id && !placing ? 'on' : ''}`} onClick={() => pickTool(id)} title={label} aria-label={label} aria-pressed={tool === id}>
                <Icon name={id} />
              </button>
            ))}
            <span className="tool-sep" />
          </span>
        ))}
        <button className={`tool tool-text ${modal?.kind === 'sign' || placing?.sign ? 'on' : ''}`} onClick={() => setModal({ kind: 'sign' })} title="Preencher e assinar">
          <Icon name="sign" /> Assinar
        </button>
        <button className="tool" onClick={addImage} title="Inserir imagem" aria-label="Inserir imagem"><Icon name="image" /></button>
        <span className="tool-sep" />
        <button className="tool" onClick={undo} disabled={!past.current.length} title="Desfazer (Ctrl+Z)" aria-label="Desfazer"><Icon name="undo" /></button>
        <button className="tool" onClick={redo} disabled={!future.current.length} title="Refazer (Ctrl+Y)" aria-label="Refazer"><Icon name="redo" /></button>
        <span className="tool-sep" />
        <button className="tool" onClick={() => zoomBy(-1)} title="Diminuir" aria-label="Diminuir zoom"><Icon name="minus" /></button>
        <span className="tool-label zoom-n">{Math.round(zoom * 100)}%</span>
        <button className="tool" onClick={() => zoomBy(1)} title="Aumentar" aria-label="Aumentar zoom"><Icon name="plus" /></button>
        <button className={`tool ${fitWidth ? 'on' : ''}`} onClick={() => setFitWidth(true)} title="Ajustar à largura" aria-label="Ajustar à largura"><Icon name="fit" /></button>
        <span className="tool-sep" />
        <form className="pdf-search" onSubmit={find} role="search">
          <Icon name="search" />
          <input ref={searchBox} value={query} onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setHits(null); }} placeholder="Buscar no PDF" aria-label="Buscar no PDF" />
          {flatHits.length > 0 && (
            <>
              <span className="tool-label">{hitAt + 1}/{flatHits.length}</span>
              <button type="button" className="tool" onClick={() => stepHit(-1)} aria-label="Resultado anterior"><Icon name="up" /></button>
              <button type="button" className="tool" onClick={() => stepHit(1)} aria-label="Próximo resultado"><Icon name="down" /></button>
            </>
          )}
        </form>
      </div>

      <div className="toolbar pdf-props" aria-label="Propriedades">
        {placing ? (
          <>
            <span className="tool-label">Clique na página para colocar. Depois arraste para mover e use o canto para redimensionar.</span>
            <button className="btn btn-quiet" onClick={() => setPlacing(null)}>Cancelar</button>
          </>
        ) : (
          <>
            {showsHighlight ? HIGHLIGHTS.map((c) => (
              <button key={c} className={`swatch ${style.highlight === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setProp('highlight', c)} aria-label={`Cor de destaque ${c}`} />
            )) : COLORS.map((c) => (
              <button key={c} className={`swatch ${style.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setProp('color', c)} aria-label={`Cor ${c}`} />
            ))}
            <input type="color" className="swatch-pick" value={showsHighlight ? style.highlight : style.color} onChange={(e) => setProp(showsHighlight ? 'highlight' : 'color', e.target.value)} aria-label="Outra cor" />
            {showsText && (
              <>
                <span className="tool-sep" />
                <select className="tool-select" value={style.font} onChange={(e) => setProp('font', e.target.value)} aria-label="Fonte">
                  {Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                </select>
                <select className="tool-select" value={selected?.type === 'text' ? selected.size : style.size} onChange={(e) => setProp('size', Number(e.target.value))} aria-label="Tamanho">
                  {[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map((s) => <option key={s} value={s}>{s} pt</option>)}
                </select>
              </>
            )}
            {showsWidth && (
              <>
                <span className="tool-sep" />
                <span className="tool-label">Espessura</span>
                <input type="range" min="0.5" max="12" step="0.5" value={selected?.width ?? style.width} onChange={(e) => setProp('width', Number(e.target.value))} aria-label="Espessura do traço" />
              </>
            )}
            {selected && (
              <>
                <span className="tool-sep" />
                <button className="btn btn-quiet" onClick={duplicateSelected}>Duplicar</button>
                <button className="btn btn-quiet" onClick={removeSelected}><Icon name="trash" /> Apagar</button>
              </>
            )}
            {!selected && <span className="tool-label">{HINTS[tool]}</span>}
          </>
        )}
      </div>

      <div className="pdf-body">
        <aside className="pdf-side" aria-label="Páginas">
          <div className="pdf-side-acts">
            <button className="btn btn-quiet" onClick={insertBlank} title="Inserir página em branco depois da atual"><Icon name="plus" /> Página</button>
            <button className="btn btn-quiet" onClick={split} title="Separar cada página em um PDF (zip)"><Icon name="scissors" /> Separar</button>
          </div>
          {doc.pages.map((p, i) => (
            <Thumb
              key={p.id}
              p={p}
              i={i}
              source={doc.sources[p.src]}
              on={i === current}
              count={doc.annots[p.id]?.length ?? 0}
              onGo={() => goTo(i)}
              onRotate={() => rotatePage(i)}
              onUp={() => movePage(i, i - 1)}
              onDown={() => movePage(i, i + 1)}
              onDelete={() => deletePage(i)}
              onExtract={() => extract(i)}
              onPng={() => toPng(i)}
              dragging={dragFrom}
              onDragStart={() => setDragFrom(i)}
              onDrop={() => { if (dragFrom != null) movePage(dragFrom, i); setDragFrom(null); }}
            />
          ))}
        </aside>
        <div className="pdf-scroll" ref={scroller} onScroll={onScroll}
          onPointerDown={(e) => { if (e.target === e.currentTarget) setSel(null); }}>
          {doc.pages.map((p, i) => {
            const h = hits?.find((x) => x.pageId === p.id);
            const fh = flatHits[hitAt];
            return (
              <PdfPage
                key={p.id}
                page={p}
                number={`${i + 1} de ${doc.pages.length}`}
                source={doc.sources[p.src]}
                zoom={zoom}
                annots={doc.annots[p.id] ?? []}
                tool={placing ? 'place' : tool}
                style={style}
                placing={placing}
                selectedId={sel?.pageId === p.id ? sel.id : null}
                editingId={editing}
                hits={h}
                activeHit={fh?.pageId === p.id ? fh.i : -1}
                fieldValues={doc.fields[p.src]}
                onField={(fname, value) => change((d) => ({ fields: { ...d.fields, [p.src]: { ...(d.fields[p.src] ?? {}), [fname]: value } } }), false)}
                act={act}
                pageRef={pageRef}
              />
            );
          })}
        </div>
      </div>

      {modal?.kind === 'sign' && (
        <SignModal
          onClose={() => setModal(null)}
          onUse={(sig) => {
            setModal(null);
            setPlacing({ ...sig, sign: true });
            setStatus('Clique na página onde vai a assinatura');
          }}
        />
      )}
      {modal?.kind === 'cert' && (
        <CertSignModal
          build={() => build()}
          onClose={() => setModal(null)}
          onDone={(bytes, who) => {
            setModal(null);
            downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `${name || 'Documento'} - assinado.pdf`);
            setStatus(`PDF assinado digitalmente por ${who}`);
          }}
        />
      )}
      {modal?.kind === 'password' && (
        <PasswordModal
          wrong={modal.wrong}
          onDone={(pw) => { setModal(null); pwResolve.current?.(pw); }}
        />
      )}
    </div>
  );
}

/** Moves a mark with its page when the page turns 90° clockwise; text, pictures and notes stay upright. */
function turnMark(a, view) {
  const k = view.w / view.h; // old width over old height
  const pt = ([u, v]) => [1 - v, u];
  if (a.points) return { ...a, points: a.points.map(pt) };
  if ('x1' in a) {
    const [x1, y1] = pt([a.x1, a.y1]);
    const [x2, y2] = pt([a.x2, a.y2]);
    return { ...a, x1, y1, x2, y2 };
  }
  if (['highlight', 'whiteout', 'rect', 'ellipse'].includes(a.type)) {
    return { ...a, x: 1 - (a.y + a.h), y: a.x, w: a.h, h: a.w };
  }
  if (a.type === 'text') {
    const lines = String(a.text || '').split('\n').length;
    const h = (a.size * 1.25 * lines) / view.h;
    return { ...a, x: Math.max(0, 1 - a.y - h), y: a.x };
  }
  const w = a.w * k;
  const h = a.h / k;
  return { ...a, x: Math.max(0, 1 - a.y - a.h), y: a.x, w, h };
}

const HINTS = {
  select: 'Clique num item para mover. Clique duas vezes num texto para editar. Delete apaga.',
  text: 'Clique na página para escrever.',
  note: 'Clique para deixar um comentário.',
  date: 'Clique para pôr a data de hoje.',
  highlight: 'Arraste sobre o trecho para destacar.',
  ink: 'Desenhe com o mouse, a caneta ou o dedo.',
  whiteout: 'Arraste para cobrir um trecho; depois escreva por cima com Texto.',
  rect: 'Arraste para desenhar.',
  ellipse: 'Arraste para desenhar.',
  line: 'Arraste para desenhar.',
  arrow: 'Arraste para desenhar.',
  check: 'Clique para marcar.',
  cross: 'Clique para marcar.',
  dot: 'Clique para marcar.',
};

function Thumb({ p, i, source, on, count, onGo, onRotate, onUp, onDown, onDelete, onExtract, onPng, dragging, onDragStart, onDrop }) {
  const canvas = useRef(null);
  const el = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: '400px 0px' });
    io.observe(el.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return undefined;
    let task;
    let dead = false;
    const v = displaySize(source.sizes[p.index], p.rotate);
    renderPage(source, p.index, canvas.current, 150 / v.w, p.rotate).then((t) => {
      task = t;
      if (dead) t.cancel();
      t.promise.catch(() => {});
    });
    return () => { dead = true; task?.cancel(); };
  }, [seen, source, p.index, p.rotate]);
  useEffect(() => {
    if (on) el.current?.scrollIntoView({ block: 'nearest' });
  }, [on]);
  return (
    <div
      ref={el}
      className={`pdf-thumb ${on ? 'on' : ''} ${dragging === i ? 'dragging' : ''}`}
      draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; onDragStart(); }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
    >
      <button className="pdf-thumb-hit" onClick={onGo} aria-label={`Ir para a página ${i + 1}`}>
        <canvas ref={canvas} />
        {count > 0 && <span className="pdf-thumb-badge">{count}</span>}
      </button>
      <div className="pdf-thumb-bar">
        <span className="pdf-thumb-n">{i + 1}</span>
        <button onClick={onRotate} title="Girar 90°" aria-label={`Girar a página ${i + 1}`}><Icon name="rotate" size={14} /></button>
        <button onClick={onUp} title="Subir" aria-label={`Subir a página ${i + 1}`}><Icon name="up" size={14} /></button>
        <button onClick={onDown} title="Descer" aria-label={`Descer a página ${i + 1}`}><Icon name="down" size={14} /></button>
        <button onClick={onExtract} title="Extrair como PDF" aria-label={`Extrair a página ${i + 1}`}><Icon name="download" size={14} /></button>
        <button onClick={onPng} title="Salvar como imagem PNG" aria-label={`Salvar a página ${i + 1} como imagem`}><Icon name="photo" size={14} /></button>
        <button onClick={onDelete} title="Excluir" aria-label={`Excluir a página ${i + 1}`}><Icon name="trash" size={14} /></button>
      </div>
    </div>
  );
}

function PasswordModal({ wrong, onDone }) {
  const [pw, setPw] = useState('');
  return (
    <div className="modal-back">
      <form className="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="pw-h" onSubmit={(e) => { e.preventDefault(); onDone(pw); }}>
        <h2 id="pw-h">Este PDF tem senha</h2>
        <p className="muted-s">{wrong ? 'A senha não confere. Tente de novo.' : 'Digite a senha para abrir o arquivo.'}</p>
        <input type="password" className="sig-input" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus aria-label="Senha do PDF" />
        <div className="modal-foot">
          <button type="button" className="btn" onClick={() => onDone(null)}>Cancelar</button>
          <button className="btn btn-primary" disabled={!pw}>Abrir</button>
        </div>
      </form>
    </div>
  );
}
