import React from 'react';

export default function PwaGuideModal({
  isOpen,
  pwaEnv,
  showToast,
  onClose
}) {
  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box"
        style={{ maxWidth: '500px', width: '94%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            <i className="fa-brands fa-apple"></i> Instalar FinanPro! no iPhone / Celular
          </h3>
          <button type="button" className="close-btn" onClick={onClose}>
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div className="modal-body">
          {pwaEnv?.isInAppBrowser && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'var(--bg-subtle)',
                color: 'var(--text-main)',
                border: '1px solid #f59e0b',
                marginBottom: '14px',
                fontSize: '13px'
              }}
            >
              <strong>⚠️ Você abriu por dentro do WhatsApp / Rede Social!</strong>
              <p style={{ margin: '4px 0 8px 0', fontSize: '12.5px' }}>
                O navegador interno bloqueia a instalação. Toque no ícone do{' '}
                <strong>Safari (bússola)</strong> no canto inferior direito ou copie o link abaixo
                e cole no <strong>Safari</strong>:
              </p>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (navigator.clipboard && window.location?.href) {
                    navigator.clipboard.writeText(window.location.href);
                    if (showToast) {
                      showToast('Link copiado! Agora abra o Safari e cole no endereço.');
                    }
                  }
                }}
              >
                <i className="fa-regular fa-copy"></i> Copiar Link p/ Abrir no Safari
              </button>
            </div>
          )}

          <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
            No <strong>iPhone (iOS)</strong>, a Apple faz a instalação direto pelo menu do{' '}
            <strong>Safari</strong> em 3 toques rápidos:
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {[
              <>
                Abra este site no <strong>Safari</strong> e toque no botão{' '}
                <strong>Compartilhar</strong>{' '}
                <span
                  style={{
                    display: 'inline-block',
                    padding: '1px 7px',
                    borderRadius: '6px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-color)',
                    fontWeight: 700
                  }}
                >
                  <i className="fa-solid fa-arrow-up-from-bracket text-emerald"></i>
                </span>{' '}
                (quadradinho com seta para cima na barra do Safari).
              </>,
              <>
                Role a lista de opções para cima e toque em{' '}
                <strong>
                  <i className="fa-regular fa-square-plus text-emerald"></i> Adicionar à Tela de
                  Início
                </strong>
                .
              </>,
              <>
                Confirme tocando em <strong>Adicionar</strong> no canto superior direito. Pronto!
                O ícone verde do <strong>FinanPro!</strong> aparecerá junto com seus aplicativos!
              </>
            ].map((stepText, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-color)'
                }}
              >
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '10px',
                    background: 'var(--primary)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    flexShrink: 0
                  }}
                >
                  {idx + 1}
                </div>
                <div style={{ fontSize: '13px' }}>{stepText}</div>
              </div>
            ))}
          </div>

          {!pwaEnv?.isIOS && (
            <p
              style={{
                marginTop: '12px',
                fontSize: '12px',
                color: 'var(--text-muted)',
                background: 'var(--bg-subtle)',
                padding: '8px 10px',
                borderRadius: '8px'
              }}
            >
              <i className="fa-brands fa-android text-emerald"></i> <strong>No Android:</strong>{' '}
              toque nos 3 pontinhos <strong>⋮</strong> do Chrome e escolha{' '}
              <strong>&quot;Instalar aplicativo&quot;</strong> ou{' '}
              <strong>&quot;Adicionar à tela inicial&quot;</strong>.
            </p>
          )}

          <div className="modal-footer" style={{ marginTop: '16px' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={onClose}
            >
              Entendi! Vou adicionar agora
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
