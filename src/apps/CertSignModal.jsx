import { useEffect, useState } from 'react';
import { pickFile, loadState, saveState } from '../lib/files.js';
import {
  preparePdf, insertSignature, openPfx, signWithPfx, helperStatus, helperCerts, signWithHelper,
} from '../lib/pdfsign.js';

const KEY = 'aurora.pdf.certsign';
const KIT = `${import.meta.env.BASE_URL}assinador/aurora-assinador.zip`;
const date = (d) => d.toLocaleDateString('pt-BR');

/**
 * Digital signature with an ICP-Brasil certificate: A1 (.pfx file, signed in the browser) or A3
 * (token or card, signed by the Aurora Assinador running on this computer). build() returns the
 * finished PDF bytes; onDone(bytes) receives the signed PDF.
 */
export default function CertSignModal({ build, onClose, onDone }) {
  const saved = loadState(KEY, {});
  const [kind, setKind] = useState(saved.kind ?? 'a1');
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState('');
  const [helper, setHelper] = useState('checking');   // checking | off | on
  const [certs, setCerts] = useState([]);
  const [thumb, setThumb] = useState(saved.thumb ?? '');
  const [reason, setReason] = useState(saved.reason ?? 'Concordo com o conteúdo deste documento');
  const [location, setLocation] = useState(saved.location ?? '');
  const [seal, setSeal] = useState(saved.seal ?? true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function look() {
    setHelper('checking');
    setError('');
    if (!(await helperStatus())) { setHelper('off'); return; }
    try {
      const list = await helperCerts();
      setCerts(list);
      if (!list.some((c) => c.thumbprint === thumb)) setThumb(list[0]?.thumbprint ?? '');
      setHelper('on');
    } catch (err) {
      setHelper('off');
      setError(err.message);
    }
  }
  useEffect(() => { if (kind === 'a3') look(); }, [kind]);

  const ready = kind === 'a1' ? file && password : helper === 'on' && thumb;

  async function sign() {
    setError('');
    try {
      let cert = null, signer;
      if (kind === 'a1') {
        setBusy('Abrindo o certificado…');
        cert = await openPfx(await file.arrayBuffer(), password);
        signer = (bytes) => signWithPfx(cert, bytes);
      } else {
        const c = certs.find((x) => x.thumbprint === thumb);
        cert = { info: { name: c.name, issuer: c.issuer } };
        signer = (bytes) => {
          setBusy('Confirme no token: digite o PIN na janela que abriu…');
          return signWithHelper(thumb, bytes);
        };
      }
      setBusy('Gerando o PDF…');
      const pdf = await build();
      const { name, issuer } = cert.info;
      const prep = await preparePdf(pdf, {
        reason, location, name,
        seal: seal ? { page: -1, name, issuer, kind: kind.toUpperCase() } : null,
      });
      setBusy('Assinando…');
      const out = insertSignature(prep, await signer(prep.signed));
      saveState(KEY, { kind, thumb, reason, location, seal });
      onDone(out, name);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal cert" role="dialog" aria-modal="true" aria-labelledby="cert-h" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) sign(); }}>
        <div className="modal-head">
          <h2 id="cert-h">Assinar com certificado digital</h2>
          <button type="button" className="btn btn-quiet" onClick={onClose} disabled={!!busy}>Fechar</button>
        </div>
        <p className="muted-s">Assinatura com validade jurídica (ICP-Brasil). O PDF é gerado com todas as suas edições e assinado em seguida; depois de assinado, qualquer mudança invalida a assinatura.</p>

        <div className="seg" role="tablist" aria-label="Tipo de certificado">
          <button type="button" role="tab" aria-selected={kind === 'a1'} className={kind === 'a1' ? 'on' : ''} onClick={() => setKind('a1')}>Arquivo A1 (.pfx)</button>
          <button type="button" role="tab" aria-selected={kind === 'a3'} className={kind === 'a3' ? 'on' : ''} onClick={() => setKind('a3')}>Token ou cartão A3</button>
        </div>

        {kind === 'a1' ? (
          <div className="cert-box">
            <div className="cert-row">
              <button type="button" className="btn" onClick={async () => { const f = await pickFile('.pfx,.p12'); if (f) { setFile(f); setError(''); } }}>
                {file ? 'Trocar certificado' : 'Escolher o arquivo .pfx'}
              </button>
              <span className="cert-file">{file ? file.name : 'Nenhum arquivo escolhido'}</span>
            </div>
            <label className="cert-label">Senha do certificado
              <input type="password" className="sig-input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
            </label>
            <p className="muted-s">O certificado e a senha ficam só neste navegador: nada é enviado para a internet.</p>
          </div>
        ) : (
          <div className="cert-box">
            {helper === 'checking' && <p className="muted-s">Procurando o Aurora Assinador neste computador…</p>}
            {helper === 'off' && (
              <>
                <p><b>O navegador não acessa o token sozinho.</b> Abra o Aurora Assinador, um programa pequeno para Windows que conversa com o token:</p>
                <ol className="cert-steps">
                  <li><a href={KIT} download>Baixe o Aurora Assinador (.zip)</a> e extraia a pasta.</li>
                  <li>Conecte o token e dê dois cliques em <b>Aurora-Assinador.cmd</b>. Deixe a janela aberta.</li>
                  <li>Volte aqui e clique em <b>Procurar de novo</b>. Se o navegador pedir acesso à rede local, permita.</li>
                </ol>
                <button type="button" className="btn" onClick={look}>Procurar de novo</button>
              </>
            )}
            {helper === 'on' && (
              <>
                {certs.length ? (
                  <div className="cert-list" role="radiogroup" aria-label="Certificado">
                    {certs.map((c) => (
                      <label key={c.thumbprint} className={`cert-item ${thumb === c.thumbprint ? 'on' : ''}`}>
                        <input type="radio" name="cert" checked={thumb === c.thumbprint} onChange={() => setThumb(c.thumbprint)} />
                        <span><b>{c.name}</b><small>{c.issuer} · válido até {date(c.notAfter)}</small></span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="muted-s">Nenhum certificado de assinatura encontrado. Confira se o token está conectado e se o programa dele (o driver) está instalado.</p>
                )}
                <button type="button" className="btn btn-quiet" onClick={look}>Atualizar a lista</button>
              </>
            )}
          </div>
        )}

        <div className="cert-meta">
          <label className="cert-label">Motivo
            <input className="sig-input" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <label className="cert-label">Local (opcional)
            <input className="sig-input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Cidade" />
          </label>
        </div>
        <label className="cert-check"><input type="checkbox" checked={seal} onChange={(e) => setSeal(e.target.checked)} /> Mostrar o selo da assinatura na última página</label>

        {error && <p className="cert-err" role="alert">{error}</p>}
        {busy && <p className="muted-s" aria-live="polite">{busy}</p>}
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose} disabled={!!busy}>Cancelar</button>
          <button className="btn btn-primary" disabled={!ready || !!busy}>Assinar e baixar</button>
        </div>
      </form>
    </div>
  );
}
