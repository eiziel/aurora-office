import { lazy, Suspense, useState } from 'react';
import Writer from './apps/Writer.jsx';
import Sheets from './apps/Sheets.jsx';
import Slides from './apps/Slides.jsx';
import { AppIcon, Mark } from './apps/Icons.jsx';

const Pdf = lazy(() => import('./apps/Pdf.jsx'));
import { appForFile, pickFile } from './lib/files.js';

const APPS = [
  { id: 'writer', name: 'Texto', desc: 'Cartas, relatórios e contratos. Abre e salva .docx.', cta: 'Novo documento' },
  { id: 'sheets', name: 'Planilha', desc: 'Contas, listas e fórmulas como SOMA e SE. Abre e salva .xlsx.', cta: 'Nova planilha' },
  { id: 'slides', name: 'Slides', desc: 'Apresentações com temas e tela cheia. Abre e salva .pptx.', cta: 'Nova apresentação' },
  { id: 'pdf', name: 'PDF', desc: 'Leia, comente, assine, preencha formulários e organize páginas.', cta: 'Novo PDF' },
];

export default function App() {
  const [view, setView] = useState({ app: 'home', file: null, key: 0 });
  const [error, setError] = useState('');

  const open = (app, file = null, fresh = false) =>
    setView((v) => ({ app, file, fresh, key: v.key + 1 }));
  const home = () => open('home');

  async function openAny() {
    const file = await pickFile('.docx,.xlsx,.pptx,.pdf');
    if (!file) return;
    const app = appForFile(file.name);
    if (!app) {
      setError('Esse formato não abre aqui. Escolha um arquivo .docx, .xlsx, .pptx ou .pdf.');
      return;
    }
    setError('');
    open(app, file);
  }

  const props = { initialFile: view.file, fresh: view.fresh, onHome: home };
  if (view.app === 'writer') return <Writer key={view.key} {...props} />;
  if (view.app === 'sheets') return <Sheets key={view.key} {...props} />;
  if (view.app === 'slides') return <Slides key={view.key} {...props} />;
  if (view.app === 'pdf') {
    return (
      <Suspense fallback={<div className="app-loading">Abrindo o PDF…</div>}>
        <Pdf key={view.key} {...props} />
      </Suspense>
    );
  }

  return (
    <div className="home">
      <header className="home-head">
        <div className="brand">
          <Mark size={22} />
          Aurora Office
        </div>
        <button className="btn" onClick={openAny}>Abrir arquivo</button>
      </header>
      <main className="home-main">
        <h1>O que vamos criar hoje?</h1>
        <p className="home-lead">
          Escolha um app para começar do zero, ou abra um arquivo do Word, Excel, PowerPoint ou um PDF.
        </p>
        {error && <p className="home-error" role="alert">{error}</p>}
        <div className="home-grid">
          {APPS.map((a) => (
            <article key={a.id} className={`home-card app-${a.id}`}>
              <button className="home-card-hit" onClick={() => open(a.id, null, true)} aria-label={a.cta} />
              <AppIcon app={a.id} size={56} />
              <h2>{a.name}</h2>
              <p>{a.desc}</p>
              <div className="home-card-actions">
                <span className="btn btn-primary" aria-hidden="true">{a.cta}</span>
                <button className="btn btn-quiet" onClick={() => open(a.id)}>Continuar o último</button>
              </div>
            </article>
          ))}
        </div>
        <p className="home-note">Os arquivos ficam no seu computador. Nada é enviado para a internet.</p>
      </main>
    </div>
  );
}
