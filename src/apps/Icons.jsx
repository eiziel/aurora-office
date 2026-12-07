export function Mark({ size = 20 }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="2" y="2.5" width="20" height="5.5" rx="2.75" />
      <rect x="2" y="9.25" width="14" height="5.5" rx="2.75" />
      <rect x="2" y="16" width="8" height="5.5" rx="2.75" />
    </svg>
  );
}

const GLYPHS = {
  writer: (
    <>
      <rect x="7" y="5" width="18" height="22" rx="2.5" fill="#fff" />
      <rect x="10.5" y="10" width="11" height="2" rx="1" fill="currentColor" />
      <rect x="10.5" y="14.5" width="11" height="2" rx="1" fill="currentColor" opacity=".55" />
      <rect x="10.5" y="19" width="7" height="2" rx="1" fill="currentColor" opacity=".55" />
    </>
  ),
  sheets: (
    <>
      <rect x="5" y="7" width="22" height="18" rx="2.5" fill="#fff" />
      <path d="M5 13h22M5 19h22M13 7v18M20 7v18" stroke="currentColor" strokeWidth="1.6" opacity=".55" />
      <rect x="13.8" y="13.8" width="5.4" height="4.4" fill="currentColor" />
    </>
  ),
  slides: (
    <>
      <rect x="4" y="7" width="24" height="15" rx="2.5" fill="#fff" />
      <rect x="8" y="11" width="10" height="2.2" rx="1.1" fill="currentColor" />
      <rect x="8" y="15.5" width="6" height="2" rx="1" fill="currentColor" opacity=".55" />
      <path d="M16 22v4M11 26h10" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
};

GLYPHS.pdf = (
  <>
    <path d="M9 4.5h10l5 5V27.5H9z" fill="#fff" />
    <path d="M19 4.5v5h5" fill="currentColor" opacity=".35" />
    <path d="M12.5 21.5c2.5-1 5-5 5.5-9 .3-2-1.6-2-1.6 0 0 3.5 3.4 7.6 6.1 8.3 1.6.4 1.6-1.3 0-1.3-3.8 0-7.6 1.2-10 2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </>
);

export function AppIcon({ app, size = 48 }) {
  return (
    <span className={`app-icon app-icon--${app}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" width={size * 0.72} height={size * 0.72}>{GLYPHS[app]}</svg>
    </span>
  );
}
