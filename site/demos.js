/* The four app demos. Each window runs one ui.loop (assets/ui/ui.js): one cycle of about 3.2 s shows
   one function of the app, the next cycle the next one, and every cycle starts and ends on the
   finished picture that still() draws. Reduced motion keeps the finished picture; phones run the demos too (the client asked for it). */
import { loop, POINTER_SVG } from './assets/ui/ui.js';

const $ = (root, s) => root.querySelector(s);
const $$ = (root, s) => [...root.querySelectorAll(s)];
const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* the pointer: glides about 200px in 0.7 s, presses with a ring, fades at the end of the cycle */
function pointer(win) {
  let p = $(win, ':scope > .ptr');
  if (!p) {
    p = document.createElement('span');
    p.className = 'ptr';
    p.setAttribute('aria-hidden', 'true');
    p.innerHTML = POINTER_SVG + '<i></i>';
    win.appendChild(p);
  }
  return p;
}
const spot = (win, el) => {
  const w = win.getBoundingClientRect(), r = el.getBoundingClientRect();
  return [r.left - w.left + Math.min(r.width * .55, 60), r.top - w.top + r.height * .6];
};
async function glide(api, win, el, ms = 650) {
  const p = pointer(win);
  const [x, y] = spot(win, el);
  // the first glide comes in from lower right, kept inside the window on a narrow phone
  const x0 = p.dataset.x ? +p.dataset.x : Math.min(x + 150, win.clientWidth - 28), y0 = p.dataset.y ? +p.dataset.y : Math.min(y + 90, win.clientHeight - 28);
  p.classList.add('on');
  await api.tween(ms, k => { p.style.transform = `translate(${x0 + (x - x0) * k}px, ${y0 + (y - y0) * k}px)`; }, ease);
  p.dataset.x = x; p.dataset.y = y;
}
async function press(api, win, el) {
  const p = pointer(win);
  p.classList.add('down'); el.classList.add('is-press');
  await api.wait(140);
  p.classList.remove('down'); el.classList.remove('is-press');
}
const hidePointer = win => { const p = $(win, ':scope > .ptr'); if (p) { p.classList.remove('on', 'down'); delete p.dataset.x; delete p.dataset.y; } };

/* typing at about 18 characters a second, with a caret inside the field */
async function type(api, el, text, cps = 18) {
  el.classList.add('is-typing');
  for (let i = 1; i <= text.length; i++) { el.textContent = text.slice(0, i); await api.wait(1000 / cps); }
  el.classList.remove('is-typing');
}
/* a value rewrites: dims, then the new text */
async function rewrite(api, el, text) {
  el.classList.add('is-dim'); await api.wait(180);
  el.textContent = text; el.classList.remove('is-dim'); el.classList.add('is-new');
  await api.wait(260); el.classList.remove('is-new');
}

function run(win, scenes, still) {
  if (!win) return;
  let n = 0;
  const reset = () => { hidePointer(win); still(); };
  loop(win, async api => {
    // a scene whose control is hidden at this width (a phone hides + Slide and the page thumbs) is skipped
    const shown = scenes.filter(sc => !sc.needs || win.querySelector(sc.needs)?.offsetParent);
    const scene = shown[n++ % shown.length];
    $$(win, '[data-scene]').forEach(el => el.classList.toggle('is-on', el.dataset.scene === scene.id));
    await scene.play(api);
    hidePointer(win);
    await api.wait(380);
  }, { still: reset });
}

/* ---------------------------------------------------------------- Texto */
{
  const win = document.querySelector('[data-demo="texto"]');
  if (win) {
    const item = $(win, '[data-t-item]'), bold = $(win, '[data-t-bold]'), title = $(win, '[data-t-title]');
    const style = $(win, '[data-t-style]'), bBtn = $(win, '[data-t-b]'), dl = $(win, '[data-t-dl]'), saved = $(win, '[data-t-saved]');
    const still = () => {
      item.textContent = 'Montar os slides para a diretoria'; item.classList.remove('is-typing');
      bold.classList.add('is-b'); bold.classList.remove('is-sel');
      title.classList.remove('is-p'); style.textContent = 'Título 1';
      bBtn.classList.remove('is-on');
      saved.classList.remove('is-busy', 'is-done'); saved.textContent = 'Salvo neste navegador';
    };
    run(win, [
      { id: 'lista', play: async api => {
        item.textContent = ''; style.textContent = '• Lista';
        await api.wait(260);
        await type(api, item, 'Montar os slides para a diretoria');
        await api.wait(500); style.textContent = 'Título 1';
      } },
      { id: 'negrito', play: async api => {
        bold.classList.remove('is-b'); bold.classList.add('is-sel'); style.textContent = 'Normal';
        await glide(api, win, bBtn);
        await press(api, win, bBtn);
        bold.classList.add('is-b'); bBtn.classList.add('is-on');
        await api.wait(900);
        bold.classList.remove('is-sel'); bBtn.classList.remove('is-on'); style.textContent = 'Título 1';
        await api.wait(300);
      } },
      { id: 'titulo', play: async api => {
        title.classList.add('is-p'); style.textContent = 'Normal';
        await glide(api, win, style);
        await press(api, win, style);
        style.classList.add('is-dim'); await api.wait(160); style.textContent = 'Título 1'; style.classList.remove('is-dim');
        title.classList.add('is-dim'); await api.wait(160); title.classList.remove('is-p', 'is-dim');
        await api.wait(1000);
      } },
      { id: 'baixar', play: async api => {
        await glide(api, win, dl);
        await press(api, win, dl);
        saved.classList.add('is-busy'); saved.textContent = 'Gerando o .docx';
        await api.wait(700);
        saved.classList.remove('is-busy'); saved.classList.add('is-done'); saved.textContent = 'Relatório de outubro.docx baixado';
        await api.wait(1100);
        saved.classList.remove('is-done'); saved.textContent = 'Salvo neste navegador';
      } },
    ], still);
  }
}

/* ---------------------------------------------------------------- Planilha */
{
  const win = document.querySelector('[data-demo="planilha"]');
  if (win) {
    const fx = $(win, '[data-s-fx]'), ref = $(win, '[data-s-ref]'), dl = $(win, '[data-s-dl]'), toast = $(win, '[data-s-toast]');
    const cell = id => $(win, `[data-c="${id}"]`);
    const FINAL = { B8: '6.072,50', B9: '1.012,08', B10: '2.400,00', D6: 'subiu' };
    const select = id => { $$(win, '[data-c]').forEach(c => c.classList.toggle('sel', c.dataset.c === id)); ref.textContent = id; };
    const still = () => {
      Object.entries(FINAL).forEach(([id, v]) => { cell(id).textContent = v; cell(id).classList.remove('is-dim', 'is-new'); });
      select('B8'); fx.textContent = '=SOMA(B2:B7)'; fx.classList.remove('is-typing');
      toast.classList.remove('is-on');
    };
    const formula = (id, f) => async api => {
      select(id); fx.textContent = ''; cell(id).textContent = ''; cell(id).classList.add('is-wait');
      await api.wait(240);
      await type(api, fx, f, 17);
      await api.wait(160);
      cell(id).classList.remove('is-wait');
      await rewrite(api, cell(id), FINAL[id]);
      await api.wait(900);
      select('B8'); fx.textContent = '=SOMA(B2:B7)';
    };
    run(win, [
      { id: 'soma', play: formula('B8', '=SOMA(B2:B7)') },
      { id: 'se', play: formula('D6', '=SE(C6>B6;"subiu";"ok")') },
      { id: 'media', play: formula('B9', '=MÉDIA(B2:B7)') },
      { id: 'maximo', play: formula('B10', '=MÁXIMO(B2:B7)') },
      { id: 'xlsx', play: async api => {
        await glide(api, win, dl);
        await press(api, win, dl);
        toast.classList.add('is-on');
        await api.wait(1500);
        toast.classList.remove('is-on');
        await api.wait(200);
      } },
    ], still);
  }
}

/* ---------------------------------------------------------------- Slides */
{
  const win = document.querySelector('[data-demo="slides"]');
  if (win) {
    const deck = $(win, '[data-sl-deck]'), title = $(win, '[data-sl-title]'), bullets = $$(win, '[data-sl-li]');
    const night = $(win, '[data-sl-noite]'), light = $(win, '[data-sl-claro]'), add = $(win, '[data-sl-add]'), thumb = $(win, '[data-sl-new]');
    const play = $(win, '[data-sl-play]'), show = $(win, '[data-sl-show]'), showT = $(win, '[data-sl-show-title]'), key = $(win, '[data-sl-key]');
    const still = () => {
      deck.dataset.theme = 'noite'; night.classList.add('is-on'); light.classList.remove('is-on');
      title.textContent = 'Plano para 2027'; title.classList.remove('is-typing');
      bullets.forEach(b => b.classList.remove('is-off'));
      thumb.classList.remove('is-off');
      show.classList.remove('is-on'); key.classList.remove('is-on'); showT.textContent = 'Plano para 2027';
    };
    run(win, [
      { id: 'titulo', play: async api => {
        title.textContent = ''; await api.wait(260);
        await type(api, title, 'Plano para 2027', 15);
        await api.wait(1300);
      } },
      { id: 'topicos', play: async api => {
        bullets.forEach(b => b.classList.add('is-off')); await api.wait(300);
        for (const b of bullets) { b.classList.remove('is-off'); await api.wait(650); }
        await api.wait(700);
      } },
      { id: 'tema', play: async api => {
        deck.dataset.theme = 'claro'; light.classList.add('is-on'); night.classList.remove('is-on');
        await api.wait(200);
        await glide(api, win, night);
        await press(api, win, night);
        deck.dataset.theme = 'noite'; night.classList.add('is-on'); light.classList.remove('is-on');
        await api.wait(1400);
      } },
      { id: 'novo', needs: '[data-sl-add]', play: async api => {
        thumb.classList.add('is-off'); await api.wait(200);
        await glide(api, win, add);
        await press(api, win, add);
        thumb.classList.remove('is-off');
        await api.wait(1400);
      } },
      { id: 'apresentar', play: async api => {
        await glide(api, win, play);
        await press(api, win, play);
        hidePointer(win);
        show.classList.add('is-on');
        await api.wait(900);
        key.classList.add('is-on'); await api.wait(200);
        showT.classList.add('is-dim'); await api.wait(160); showT.textContent = 'Metas do primeiro trimestre'; showT.classList.remove('is-dim');
        key.classList.remove('is-on');
        await api.wait(900);
        show.classList.remove('is-on');
        await api.wait(300);
      } },
    ], still);
  }
}

/* ---------------------------------------------------------------- PDF */
{
  const win = document.querySelector('[data-demo="pdf"]');
  if (win) {
    const hl = $(win, '[data-p-hl]'), hlTool = $(win, '[data-p-tool="hl"]'), name = $(win, '[data-p-name]');
    const sig = $(win, '[data-p-sig]'), sigTool = $(win, '[data-p-tool="sign"]'), box = $(win, '[data-p-box]');
    const thumbs = $(win, '[data-p-thumbs]'), dl = $(win, '[data-p-dl]'), toast = $(win, '[data-p-toast]');
    const len = sig.getTotalLength ? Math.ceil(sig.getTotalLength()) : 600;
    sig.style.strokeDasharray = len;
    const tools = () => $$(win, '[data-p-tool]').forEach(t => t.classList.remove('is-on'));
    const still = () => {
      hl.style.transform = 'scaleX(1)'; name.textContent = 'Maria da Conceição'; name.classList.remove('is-typing');
      sig.style.strokeDashoffset = 0; box.classList.add('is-on'); thumbs.classList.remove('is-swapped');
      toast.classList.remove('is-on'); tools();
    };
    run(win, [
      { id: 'destacar', play: async api => {
        hl.style.transform = 'scaleX(0)';
        await glide(api, win, hlTool);
        await press(api, win, hlTool); hlTool.classList.add('is-on');
        await api.tween(700, k => { hl.style.transform = `scaleX(${k})`; });
        await api.wait(1000); tools();
      } },
      { id: 'preencher', play: async api => {
        name.textContent = ''; await api.wait(300);
        await type(api, name, 'Maria da Conceição');
        await api.wait(1100);
      } },
      { id: 'assinar', play: async api => {
        sig.style.strokeDashoffset = len;
        await glide(api, win, sigTool);
        await press(api, win, sigTool); sigTool.classList.add('is-on');
        await api.tween(1200, k => { sig.style.strokeDashoffset = len * (1 - k); }, t => t);
        await api.wait(700); tools();
      } },
      { id: 'marcar', play: async api => {
        box.classList.remove('is-on'); await api.wait(200);
        await glide(api, win, box);
        await press(api, win, box); box.classList.add('is-on');
        await api.wait(1500);
      } },
      { id: 'organizar', needs: '[data-p-thumbs]', play: async api => {
        thumbs.classList.add('is-swapped', 'no-anim'); await api.wait(40); thumbs.classList.remove('no-anim');
        await api.wait(600);
        thumbs.classList.remove('is-swapped');
        await api.wait(1800);
      } },
      { id: 'baixar', play: async api => {
        await glide(api, win, dl);
        await press(api, win, dl);
        toast.classList.add('is-on');
        await api.wait(1500);
        toast.classList.remove('is-on');
        await api.wait(200);
      } },
    ], still);
  }
}
