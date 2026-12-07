import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { displaySize, renderPage, fieldBox, FONTS, LINE_HEIGHT, NOTE_PAD } from '../lib/pdf.js';

const BOXED = new Set(['highlight', 'whiteout', 'rect', 'ellipse', 'image', 'note', 'mark']);
const DRAG_TOOLS = new Set(['highlight', 'whiteout', 'rect', 'ellipse', 'line', 'arrow', 'ink']);
let seq = 0;
export const newId = () => `a${Date.now().toString(36)}${(seq++).toString(36)}`;

export function noteHeight(a, viewH) {
  const lines = Math.max(1, String(a.text || '').split('\n').length);
  return (NOTE_PAD * 2 + a.size * LINE_HEIGHT * lines) / viewH;
}

const today = () => new Date().toLocaleDateString('pt-BR');

export default function PdfPage({
  page, source, zoom, number, annots, tool, style, placing, selectedId, editingId, hits, activeHit,
  fieldValues, onField, act, pageRef,
}) {
  const size = source.sizes[page.index];
  const view = displaySize(size, page.rotate);
  const W = view.w * zoom;
  const H = view.h * zoom;
  const holder = useRef(null);
  const canvasRef = useRef(null);
  const overlay = useRef(null);
  const [visible, setVisible] = useState(false);
  const [draft, setDraftState] = useState(null);
  const draftRef = useRef(null);
  const setDraft = (next) => {
    draftRef.current = typeof next === 'function' ? next(draftRef.current) : next;
    setDraftState(draftRef.current);
  };
  const [boxes, setBoxes] = useState([]);
  const drag = useRef(null);

  // draw only pages near the screen
  useEffect(() => {
    const el = holder.current;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    let task;
    let dead = false;
    const t = setTimeout(async () => {
      task = await renderPage(source, page.index, canvasRef.current, zoom, page.rotate);
      if (dead) task.cancel();
      task.promise.catch(() => {});
    }, 30);
    return () => {
      dead = true;
      clearTimeout(t);
      task?.cancel();
    };
  }, [visible, source, page.index, page.rotate, zoom]);

  const myFields = source.fields.filter((f) => f.page === page.index);
  useEffect(() => {
    let live = true;
    Promise.all(myFields.map((f) => fieldBox(source, page.index, f.rect, page.rotate))).then((b) => live && setBoxes(b));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, page.index, page.rotate]);

  const pos = (e) => {
    const r = overlay.current.getBoundingClientRect();
    return {
      u: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      v: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  function down(e) {
    if (e.button !== 0) return;
    const { u, v } = pos(e);
    const hit = e.target.closest('[data-aid]');
    if (editingId && hit?.dataset.aid !== editingId) act.edit(null, null, editingId);
    if (tool === 'select') {
      if (!hit) { act.select(null); return; }
      const id = hit.dataset.aid;
      const a = annots.find((x) => x.id === id);
      act.select(page.id, id);
      if (editingId === id) return;
      e.preventDefault();
      overlay.current.setPointerCapture(e.pointerId);
      drag.current = { mode: e.target.dataset.handle ? 'resize' : 'move', id, u, v, orig: a, moved: false };
      return;
    }
    if (hit && editingId === hit.dataset.aid) return;
    e.preventDefault();
    const base = { id: newId(), color: style.color };
    if (placing) {
      const w = Math.min(placing.width / view.w, 0.8);
      const h = (w * view.w * placing.ratio) / view.h;
      act.add(page.id, { ...base, type: 'image', src: placing.src, x: Math.min(u, 1 - w), y: Math.min(v, 1 - h), w, h }, true);
      return;
    }
    if (tool === 'text' || tool === 'date') {
      const a = { ...base, type: 'text', x: u, y: v - (style.size * 0.6) / view.h, text: tool === 'date' ? today() : '', size: style.size, font: style.font };
      act.add(page.id, a, tool === 'date');
      if (tool === 'text') act.edit(a.id);
      return;
    }
    if (tool === 'note') {
      const a = { ...base, type: 'note', x: Math.min(u, 1 - 180 / view.w), y: v, w: 180 / view.w, text: '', size: 10, font: 'sans' };
      a.h = noteHeight(a, view.h);
      act.add(page.id, a);
      act.edit(a.id);
      return;
    }
    if (tool === 'check' || tool === 'cross' || tool === 'dot') {
      const s = Math.max(10, style.size) * 1.1;
      act.add(page.id, { ...base, type: 'mark', glyph: tool, x: u - s / 2 / view.w, y: v - s / 2 / view.h, w: s / view.w, h: s / view.h }, true);
      return;
    }
    if (DRAG_TOOLS.has(tool)) {
      overlay.current.setPointerCapture(e.pointerId);
      drag.current = { mode: 'draw', u, v };
      if (tool === 'ink') setDraft({ ...base, type: 'ink', points: [[u, v]], width: style.width });
      else if (tool === 'line' || tool === 'arrow') setDraft({ ...base, type: tool, x1: u, y1: v, x2: u, y2: v, width: style.width });
      else setDraft({ ...base, type: tool, x: u, y: v, w: 0, h: 0, width: style.width, color: tool === 'highlight' ? style.highlight : tool === 'whiteout' ? '#ffffff' : style.color });
    }
  }

  function move(e) {
    const d = drag.current;
    if (!d) return;
    const { u, v } = pos(e);
    if (d.mode === 'draw') {
      setDraft((a) => {
        if (!a) return a;
        if (a.type === 'ink') {
          const [lu, lv] = a.points[a.points.length - 1];
          if (Math.hypot((u - lu) * view.w, (v - lv) * view.h) < 1.5) return a;
          return { ...a, points: [...a.points, [u, v]] };
        }
        if (a.type === 'line' || a.type === 'arrow') return { ...a, x2: u, y2: v };
        return { ...a, x: Math.min(d.u, u), y: Math.min(d.v, v), w: Math.abs(u - d.u), h: Math.abs(v - d.v) };
      });
      return;
    }
    const du = u - d.u;
    const dv = v - d.v;
    if (!d.moved && Math.hypot(du * W, dv * H) < 3) return;
    if (!d.moved) { act.snapshot(); d.moved = true; }
    const o = d.orig;
    let patch;
    if (d.mode === 'move') {
      if (o.type === 'ink') patch = { points: o.points.map(([a, b]) => [a + du, b + dv]) };
      else if (o.type === 'line' || o.type === 'arrow') patch = { x1: o.x1 + du, y1: o.y1 + dv, x2: o.x2 + du, y2: o.y2 + dv };
      else patch = { x: o.x + du, y: o.y + dv };
    } else if (o.type === 'text') {
      patch = { size: Math.max(5, Math.round(o.size * (1 + (dv * view.h) / (o.size * 2)))) };
    } else {
      const w = Math.max(0.01, o.w + du);
      const h = o.type === 'image' || o.type === 'mark' ? (w * view.w * (o.h * view.h / (o.w * view.w))) / view.h : Math.max(0.005, o.h + dv);
      patch = o.type === 'note' ? { w } : { w, h };
    }
    act.update(page.id, d.id, patch);
  }

  function up() {
    const d = drag.current;
    drag.current = null;
    if (!d || d.mode !== 'draw' || !draftRef.current) return;
    const a = draftRef.current;
    setDraft(null);
    const tiny = a.type === 'ink' ? a.points.length < 2
      : a.type === 'line' || a.type === 'arrow' ? Math.hypot((a.x2 - a.x1) * W, (a.y2 - a.y1) * H) < 4
        : a.w * W < 4 || a.h * H < 4;
    if (!tiny) act.add(page.id, a, true);
  }

  const pageHits = hits?.boxes ?? [];
  const cursor = placing ? 'copy' : tool === 'select' ? 'default' : tool === 'text' || tool === 'date' ? 'text' : 'crosshair';

  return (
    <div className="pdf-page-wrap" ref={(el) => { holder.current = el; pageRef(page.id, el); }} data-page={page.id}>
      <div className="pdf-page" style={{ width: W, height: H }}>
        <canvas ref={canvasRef} className="pdf-canvas" style={{ width: W, height: H }} />
        {myFields.map((f, i) => boxes[i] && (
          <Field key={`${f.name}-${i}`} f={f} box={boxes[i]} zoom={zoom} viewH={view.h} live={tool === 'select'}
            value={fieldValues?.[f.name]} onChange={(val) => onField(f.name, val)} />
        ))}
        <div
          ref={overlay}
          className={`pdf-overlay tool-${tool}`}
          style={{ cursor, pointerEvents: tool === 'form' ? 'none' : undefined }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onDoubleClick={(e) => {
            const hit = e.target.closest('[data-aid]');
            const a = hit && annots.find((x) => x.id === hit.dataset.aid);
            if (a && (a.type === 'text' || a.type === 'note')) act.edit(a.id);
          }}
        >
          {pageHits.map((b, i) => (
            <span key={i} className={`pdf-hit ${activeHit === i ? 'on' : ''}`}
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} />
          ))}
          {[...annots, ...(draft ? [draft] : [])].map((a) => (
            <Mark key={a.id} a={a} zoom={zoom} view={view} selected={selectedId === a.id} editing={editingId === a.id}
              live={tool === 'select'}
              onText={(text) => act.update(page.id, a.id, a.type === 'note' ? { text, h: noteHeight({ ...a, text }, view.h) } : { text })}
              onDone={() => act.edit(null, page.id, a.id)} />
          ))}
        </div>
      </div>
      <span className="pdf-page-n">{number}</span>
    </div>
  );
}

function Field({ f, box, zoom, viewH, value, onChange, live }) {
  const style = { zIndex: live ? 3 : 1, left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` };
  const v = value ?? f.value;
  const fs = Math.max(8, Math.min(14, box.h * viewH * 0.7)) * zoom;
  if (f.kind === 'check') {
    return <input type="checkbox" className="pdf-field pdf-field-check" style={style} checked={!!v} onChange={(e) => onChange(e.target.checked)} aria-label={f.name} />;
  }
  if (f.kind === 'radio') {
    return <input type="radio" className="pdf-field pdf-field-check" style={style} name={f.name} checked={v === f.exportValue} onChange={() => onChange(f.exportValue)} aria-label={`${f.name}: ${f.exportValue}`} />;
  }
  if (f.kind === 'choice') {
    return (
      <select className="pdf-field" style={{ ...style, fontSize: fs }} value={v ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={f.name}>
        <option value="" />
        {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  const Tag = f.multiline ? 'textarea' : 'input';
  return <Tag className="pdf-field" style={{ ...style, fontSize: fs }} value={v ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={f.name} />;
}

function Mark({ a, zoom, view, selected, editing, live, onText, onDone }) {
  const ed = useRef(null);
  useLayoutEffect(() => {
    if (!editing || !ed.current) return;
    ed.current.textContent = a.text || '';
    ed.current.focus();
    const r = document.createRange();
    r.selectNodeContents(ed.current);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const cls = `pdf-mark pdf-mark--${a.type} ${selected ? 'sel' : ''} ${live ? 'live' : ''}`;
  const box = { left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%` };
  const handle = selected && !editing && <span className="pdf-handle" data-handle="1" />;

  if (a.type === 'text' || a.type === 'note') {
    const font = { fontFamily: (FONTS[a.font] ?? FONTS.sans).css, fontSize: a.size * zoom, lineHeight: LINE_HEIGHT, color: a.type === 'note' ? '#232323' : a.color };
    const pos = a.type === 'note'
      ? { ...box, height: undefined, minHeight: `${a.h * 100}%`, padding: NOTE_PAD * zoom }
      : { left: `${a.x * 100}%`, top: `${a.y * 100}%` };
    return (
      <div className={cls} data-aid={a.id} style={{ ...pos, ...font }}>
        {editing ? (
          <div
            ref={ed}
            className="pdf-edit"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            onInput={(e) => onText(e.currentTarget.innerText.replace(/\n$/, ''))}
            onBlur={onDone}
            onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.blur(); e.stopPropagation(); }}
            onPointerDown={(e) => e.stopPropagation()}
            data-placeholder={a.type === 'note' ? 'Comentário' : 'Digite aqui'}
          />
        ) : (a.text || <span className="pdf-ph">{a.type === 'note' ? 'Comentário' : 'Texto'}</span>)}
        {handle}
      </div>
    );
  }
  if (a.type === 'image') {
    return <div className={cls} data-aid={a.id} style={box}><img src={a.src} alt="" draggable="false" />{handle}</div>;
  }
  if (a.type === 'highlight' || a.type === 'whiteout') {
    return <div className={cls} data-aid={a.id} style={{ ...box, background: a.color }}>{handle}</div>;
  }
  if (BOXED.has(a.type)) {
    const sw = (a.width || 1.5) * zoom;
    return (
      <div className={cls} data-aid={a.id} style={box}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">
          {a.type === 'rect' && <rect x="0" y="0" width="100" height="100" fill="none" stroke={a.color} strokeWidth={sw * 2} vectorEffect="non-scaling-stroke" />}
          {a.type === 'ellipse' && <ellipse cx="50" cy="50" rx="50" ry="50" fill="none" stroke={a.color} strokeWidth={sw} vectorEffect="non-scaling-stroke" />}
          {a.type === 'mark' && a.glyph === 'check' && <path d="M12 55 40 82 90 18" fill="none" stroke={a.color} strokeWidth={Math.max(1.2, a.w * view.w / 9) * zoom} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />}
          {a.type === 'mark' && a.glyph === 'cross' && <path d="M15 15 85 85M85 15 15 85" fill="none" stroke={a.color} strokeWidth={Math.max(1.2, a.w * view.w / 9) * zoom} vectorEffect="non-scaling-stroke" strokeLinecap="round" />}
          {a.type === 'mark' && a.glyph === 'dot' && <circle cx="50" cy="50" r="32" fill={a.color} />}
        </svg>
        {handle}
      </div>
    );
  }
  // ink, line, arrow: drawn across the page in page fractions
  const sw = (a.width || 2) * zoom;
  let d = '';
  if (a.type === 'ink') d = a.points.map(([u, v], i) => `${i ? 'L' : 'M'}${u * view.w} ${v * view.h}`).join(' ');
  else {
    const [x1, y1, x2, y2] = [a.x1 * view.w, a.y1 * view.h, a.x2 * view.w, a.y2 * view.h];
    d = `M${x1} ${y1} L${x2} ${y2}`;
    if (a.type === 'arrow') {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.max(8, (a.width || 1.5) * 5);
      for (const s of [-1, 1]) {
        const b = ang + Math.PI + s * 0.45;
        d += ` M${x2} ${y2} L${x2 + len * Math.cos(b)} ${y2 + len * Math.sin(b)}`;
      }
    }
  }
  return (
    <svg className={`${cls} pdf-stroke`} viewBox={`0 0 ${view.w} ${view.h}`} aria-hidden="true">
      <path data-aid={a.id} d={d} fill="none" stroke={a.color} strokeWidth={sw} vectorEffect="non-scaling-stroke"
        strokeLinecap="round" strokeLinejoin="round" />
      <path data-aid={a.id} d={d} fill="none" stroke="transparent" strokeWidth={Math.max(sw, 12)} vectorEffect="non-scaling-stroke" className="pdf-stroke-hit" />
    </svg>
  );
}
