import { useCallback, useEffect, useState } from 'react';
import { THEMES, readPptx, writePptx } from '../lib/pptx.js';
import { baseName, downloadBlob, loadState, pickFile, saveState } from '../lib/files.js';
import TopBar from './TopBar.jsx';

const STORE = 'aurora.slides';
const newSlide = (title = 'Novo slide', body = '') => ({ id: crypto.randomUUID(), title, body });
const blank = () => ({
  name: 'Apresentação sem título',
  theme: 'claro',
  slides: [newSlide('Título da apresentação', 'Seu nome · data'), newSlide('Tópico', 'Primeiro ponto\nSegundo ponto')],
});

function SlideView({ slide, index, theme, editable, onChange }) {
  const t = THEMES[theme] ?? THEMES.claro;
  const cover = index === 0;
  const style = { '--bg': `#${t.bg}`, '--title': `#${t.title}`, '--body': `#${t.body}`, '--accent': `#${t.accent}` };
  return (
    <div className={`slide ${cover ? 'cover' : ''}`} style={style}>
      {editable ? (
        <>
          <textarea
            className="slide-title"
            value={slide.title}
            placeholder="Clique para adicionar um título"
            rows={cover ? 2 : 1}
            onChange={(e) => onChange({ title: e.target.value })}
          />
          <span className="slide-rule" />
          <textarea
            className="slide-body"
            value={slide.body}
            placeholder={cover ? 'Subtítulo' : 'Um tópico por linha'}
            onChange={(e) => onChange({ body: e.target.value })}
          />
        </>
      ) : (
        <>
          <div className="slide-title">{slide.title}</div>
          <span className="slide-rule" />
          {cover ? (
            <div className="slide-body">{slide.body}</div>
          ) : (
            <ul className="slide-body">
              {slide.body.split('\n').filter((l) => l.trim()).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function Slides({ initialFile, fresh, onHome }) {
  const [deck, setDeck] = useState(() => (fresh || initialFile ? blank() : loadState(STORE, null) ?? blank()));
  const [cur, setCur] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const [status, setStatus] = useState('');
  const slide = deck.slides[Math.min(cur, deck.slides.length - 1)];

  useEffect(() => saveState(STORE, deck), [deck]);
  useEffect(() => {
    if (initialFile) loadFile(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadFile(file) {
    setStatus('Abrindo…');
    try {
      const slides = await readPptx(file);
      if (!slides) throw new Error('nenhum slide encontrado');
      setDeck((d) => ({ ...d, name: baseName(file.name), slides }));
      setCur(0);
      setStatus('');
    } catch (e) {
      setStatus(`Não consegui abrir: ${e.message}`);
    }
  }

  const update = (patch) =>
    setDeck((d) => ({ ...d, slides: d.slides.map((s, i) => (i === cur ? { ...s, ...patch } : s)) }));

  function add() {
    setDeck((d) => {
      const slides = [...d.slides];
      slides.splice(cur + 1, 0, newSlide());
      return { ...d, slides };
    });
    setCur(cur + 1);
  }

  function remove() {
    if (deck.slides.length <= 1) return;
    setDeck((d) => ({ ...d, slides: d.slides.filter((_, i) => i !== cur) }));
    setCur(Math.max(0, cur - 1));
  }

  function shift(dir) {
    const to = cur + dir;
    if (to < 0 || to >= deck.slides.length) return;
    setDeck((d) => {
      const slides = [...d.slides];
      [slides[cur], slides[to]] = [slides[to], slides[cur]];
      return { ...d, slides };
    });
    setCur(to);
  }

  async function exportPptx() {
    setStatus('Gerando .pptx…');
    try {
      downloadBlob(await writePptx(deck), `${deck.name || 'apresentacao'}.pptx`);
      setStatus('Salvo');
    } catch (e) {
      setStatus(`Erro ao salvar: ${e.message}`);
    }
  }

  const stop = useCallback(() => {
    setPresenting(false);
    if (document.fullscreenElement) document.exitFullscreen();
  }, []);

  function present() {
    setPresenting(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  }

  useEffect(() => {
    if (!presenting) return undefined;
    const last = deck.slides.length - 1;
    const onKey = (e) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) setCur((c) => Math.min(last, c + 1));
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) setCur((c) => Math.max(0, c - 1));
      else if (e.key === 'Escape') stop();
    };
    const onFs = () => !document.fullscreenElement && setPresenting(false);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [presenting, deck.slides.length, stop]);

  if (presenting) {
    return (
      <div className="presenting" onClick={() => setCur((c) => Math.min(deck.slides.length - 1, c + 1))}>
        <SlideView slide={slide} index={cur} theme={deck.theme} />
        <span className="present-count">{cur + 1} / {deck.slides.length} · Esc para sair</span>
      </div>
    );
  }

  return (
    <div className="app app-slides">
      <TopBar
        app="slides"
        appName="Slides"
        name={deck.name}
        onName={(name) => setDeck((d) => ({ ...d, name }))}
        onHome={onHome}
        status={status}
        actions={[
          { label: 'Novo', onClick: () => { setDeck(blank()); setCur(0); } },
          { label: 'Abrir .pptx', onClick: async () => { const f = await pickFile('.pptx'); if (f) loadFile(f); } },
          { label: 'Baixar .pptx', onClick: exportPptx },
          { label: '▶ Apresentar', onClick: present, primary: true },
        ]}
      />
      <div className="toolbar">
        <button className="tool" onClick={add}>+ Slide</button>
        <button className="tool" onClick={remove} disabled={deck.slides.length <= 1}>Excluir</button>
        <button className="tool" onClick={() => shift(-1)} disabled={cur === 0}>↑ Subir</button>
        <button className="tool" onClick={() => shift(1)} disabled={cur === deck.slides.length - 1}>↓ Descer</button>
        <span className="tool-sep" />
        <span className="tool-label">Tema</span>
        {Object.entries(THEMES).map(([id, t]) => (
          <button
            key={id}
            className={`theme-chip ${deck.theme === id ? 'on' : ''}`}
            style={{ background: `#${t.bg}`, color: `#${t.title}`, borderColor: `#${t.accent}` }}
            onClick={() => setDeck((d) => ({ ...d, theme: id }))}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="slides-body">
        <nav className="thumbs" aria-label="Slides">
          {deck.slides.map((s, i) => (
            <button key={s.id} className={`thumb ${i === cur ? 'on' : ''}`} onClick={() => setCur(i)}>
              <span className="thumb-n">{i + 1}</span>
              <div className="thumb-frame">
                <SlideView slide={s} index={i} theme={deck.theme} />
              </div>
            </button>
          ))}
        </nav>
        <main className="stage">
          <SlideView slide={slide} index={cur} theme={deck.theme} editable onChange={update} />
        </main>
      </div>
      <footer className="statusbar">Slide {cur + 1} de {deck.slides.length}</footer>
    </div>
  );
}
