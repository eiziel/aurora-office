import { useEffect, useRef, useState } from 'react';
import { loadState, saveState, pickFile } from '../lib/files.js';

const KEY = 'aurora.pdf.signatures';
const SCRIPTS = [
  { id: 'a', label: 'Manuscrita', css: '"Segoe Script", "Brush Script MT", "Snell Roundhand", cursive' },
  { id: 'b', label: 'Inclinada', css: 'italic 400 1em Georgia, "Times New Roman", serif' },
  { id: 'c', label: 'Caneta', css: '"Lucida Handwriting", "Comic Sans MS", cursive' },
];
const INKS = ['#1b1b1b', '#1a3fa8'];

/** Cuts the empty margin off a canvas and returns it as a PNG data URL with its size. */
function trim(canvas) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { src: out.toDataURL('image/png'), ratio: out.height / out.width };
}

/** Makes the white paper of a photographed signature see-through, keeping the ink. */
function clearPaper(img) {
  const c = document.createElement('canvas');
  const k = Math.min(1, 1200 / img.naturalWidth);
  c.width = img.naturalWidth * k;
  c.height = img.naturalHeight * k;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const l = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
    if (l > 200) d.data[i + 3] = 0;
    else if (l > 140) d.data[i + 3] = Math.round(((200 - l) / 60) * 255);
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

export default function SignModal({ onUse, onClose }) {
  const [saved, setSaved] = useState(() => loadState(KEY, { sign: null, initials: null }));
  const [slot, setSlot] = useState('sign');
  const [mode, setMode] = useState('draw');
  const [ink, setInk] = useState(INKS[0]);
  const [typed, setTyped] = useState('');
  const [script, setScript] = useState(SCRIPTS[0]);
  const [upload, setUpload] = useState(null);
  const [empty, setEmpty] = useState(true);
  const pad = useRef(null);
  const last = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ctx = () => {
    const c = pad.current.getContext('2d');
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = ink;
    c.lineWidth = 3.2;
    return c;
  };
  const at = (e) => {
    const r = pad.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * pad.current.width, ((e.clientY - r.top) / r.height) * pad.current.height];
  };
  const clear = () => {
    pad.current?.getContext('2d').clearRect(0, 0, pad.current.width, pad.current.height);
    setEmpty(true);
  };

  function finished() {
    if (mode === 'draw') return trim(pad.current);
    const c = document.createElement('canvas');
    if (mode === 'type') {
      if (!typed.trim()) return null;
      c.width = 1400; c.height = 300;
      const x = c.getContext('2d');
      x.fillStyle = ink;
      x.textBaseline = 'middle';
      x.font = script.id === 'b' ? `italic 150px Georgia, serif` : `150px ${script.css}`;
      x.fillText(typed.trim(), 20, 160);
      return trim(c);
    }
    return upload ? trim(upload) : null;
  }

  function use(store) {
    const sig = finished();
    if (!sig) return;
    if (store) {
      const next = { ...saved, [slot]: sig };
      setSaved(next);
      saveState(KEY, next);
    }
    onUse({ ...sig, width: slot === 'sign' ? 170 : 70 });
  }

  function forget(which) {
    const next = { ...saved, [which]: null };
    setSaved(next);
    saveState(KEY, next);
  }

  const ready = mode === 'draw' ? !empty : mode === 'type' ? !!typed.trim() : !!upload;

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sign-h">
        <div className="modal-head">
          <h2 id="sign-h">Preencher e assinar</h2>
          <button className="btn btn-quiet" onClick={onClose}>Fechar</button>
        </div>

        {(saved.sign || saved.initials) && (
          <div className="sig-saved">
            {['sign', 'initials'].map((k) => saved[k] && (
              <div key={k} className="sig-card">
                <button className="sig-use" onClick={() => onUse({ ...saved[k], width: k === 'sign' ? 170 : 70 })}>
                  <img src={saved[k].src} alt={k === 'sign' ? 'Assinatura salva' : 'Rubrica salva'} />
                  <span>{k === 'sign' ? 'Usar assinatura' : 'Usar rubrica'}</span>
                </button>
                <button className="btn btn-quiet sig-forget" onClick={() => forget(k)}>Apagar</button>
              </div>
            ))}
          </div>
        )}

        <div className="seg" role="tablist" aria-label="O que criar">
          <button role="tab" aria-selected={slot === 'sign'} className={slot === 'sign' ? 'on' : ''} onClick={() => setSlot('sign')}>Assinatura</button>
          <button role="tab" aria-selected={slot === 'initials'} className={slot === 'initials' ? 'on' : ''} onClick={() => setSlot('initials')}>Rubrica</button>
        </div>
        <div className="seg seg-quiet" role="tablist" aria-label="Como">
          {[['draw', 'Desenhar'], ['type', 'Digitar'], ['image', 'Imagem']].map(([id, l]) => (
            <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)}>{l}</button>
          ))}
          <span className="seg-sp" />
          {mode !== 'image' && INKS.map((c) => (
            <button key={c} className={`ink-dot ${ink === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setInk(c)}
              aria-label={c === INKS[0] ? 'Tinta preta' : 'Tinta azul'} />
          ))}
        </div>

        <div className="sig-area">
          {mode === 'draw' && (
            <>
              <canvas
                ref={pad}
                width={1000}
                height={320}
                className="sig-pad"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  last.current = at(e);
                  const c = ctx();
                  c.beginPath();
                  c.arc(last.current[0], last.current[1], 1.6, 0, Math.PI * 2);
                  c.fillStyle = ink;
                  c.fill();
                  setEmpty(false);
                }}
                onPointerMove={(e) => {
                  if (!last.current) return;
                  const p = at(e);
                  const c = ctx();
                  c.beginPath();
                  c.moveTo(...last.current);
                  c.lineTo(...p);
                  c.stroke();
                  last.current = p;
                }}
                onPointerUp={() => { last.current = null; }}
              />
              <div className="sig-line"><span>{slot === 'sign' ? 'Assine acima da linha' : 'Faça a rubrica acima da linha'}</span><button className="btn btn-quiet" onClick={clear}>Limpar</button></div>
            </>
          )}
          {mode === 'type' && (
            <div className="sig-type">
              <input className="sig-input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={slot === 'sign' ? 'Seu nome' : 'Suas iniciais'} autoFocus aria-label="Nome para a assinatura" />
              <div className="sig-fonts">
                {SCRIPTS.map((s) => (
                  <button key={s.id} className={`sig-font ${script.id === s.id ? 'on' : ''}`} onClick={() => setScript(s)}
                    style={{ font: s.id === 'b' ? 'italic 30px Georgia, serif' : `30px ${s.css}`, color: ink }}>
                    {typed.trim() || (slot === 'sign' ? 'Seu nome' : 'AB')}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mode === 'image' && (
            <div className="sig-type">
              <button className="btn" onClick={async () => {
                const f = await pickFile('image/*');
                if (!f) return;
                const im = new Image();
                im.onload = () => { setUpload(clearPaper(im)); URL.revokeObjectURL(im.src); };
                im.src = URL.createObjectURL(f);
              }}>Escolher foto da assinatura</button>
              <p className="muted-s">O fundo branco do papel fica transparente.</p>
              {upload && <img className="sig-preview" src={upload.toDataURL()} alt="Prévia da assinatura" />}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn" disabled={!ready} onClick={() => use(false)}>Usar só desta vez</button>
          <button className="btn btn-primary" disabled={!ready} onClick={() => use(true)}>Salvar e posicionar</button>
        </div>
      </div>
    </div>
  );
}
