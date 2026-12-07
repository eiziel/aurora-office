import { AppIcon } from './Icons.jsx';

export default function TopBar({ app, appName, name, onName, onHome, status, actions }) {
  return (
    <header className="topbar">
      <button className="home-btn" onClick={onHome} title="Voltar ao início" aria-label="Voltar ao início">
        <AppIcon app={app} size={32} />
      </button>
      <span className="topbar-app">{appName}</span>
      <input
        className="doc-name"
        value={name}
        onChange={(e) => onName(e.target.value)}
        aria-label="Nome do arquivo"
      />
      <span className="topbar-status" role="status">{status}</span>
      <div className="topbar-actions">
        {actions.map((a) => (
          <button key={a.label} className={`btn ${a.primary ? 'btn-primary' : ''}`} onClick={a.onClick}>
            {a.label}
          </button>
        ))}
      </div>
    </header>
  );
}
