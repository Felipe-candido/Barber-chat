import styles from "./chat-preview.module.css";

// A drawn example of the confirmation a customer receives. Every name, address
// and code here is fictional; the layout follows RenderBookingMessage.
function Avatar() {
  return (
    <svg viewBox="0 0 64 64" className={styles.avatar} aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill="#c9b48b" />
      <path d="M10 64c2-13 11-20 22-20s20 7 22 20Z" fill="#2f4a5c" />
      <path d="M26 41h12v6c0 3-12 3-12 0Z" fill="#b98a6a" />
      <ellipse cx="32" cy="29" rx="11" ry="13" fill="#c99b7b" />
      <path d="M21 27c0-10 5-15 11-15s12 4 12 14c-2-4-5-6-9-7-4 2-9 4-14 8Z" fill="#2b211c" />
      <path
        d="M22 31c1 9 5 13 10 13s9-4 10-13c-1 4-3 6-5 6-2-2-8-2-10 0-2 0-4-2-5-6Z"
        fill="#3a2c24"
      />
      <ellipse cx="27.5" cy="29.5" rx="1.3" ry="1.6" fill="#2b211c" />
      <ellipse cx="36.5" cy="29.5" rx="1.3" ry="1.6" fill="#2b211c" />
    </svg>
  );
}

function Ticks() {
  return (
    <svg viewBox="0 0 18 11" className={styles.ticks} aria-hidden="true">
      <path d="M1 6l3 3 6-7M7 9l1 0 6-7" fill="none" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function ChatPreview() {
  return (
    <figure
      className={styles.phone}
      aria-label="Exemplo de mensagem de confirmação recebida pelo cliente no WhatsApp"
    >
      <div className={styles.screen} aria-hidden="true">
        <div className={styles.header}>
          <Avatar />
          <div className={styles.contact}>
            <strong>Lucas Andrade</strong>
            <span>online</span>
          </div>
        </div>
        <div className={styles.thread}>
          <span className={styles.day}>Hoje</span>
          <div className={`${styles.bubble} ${styles.outgoing}`}>
            <p className={styles.title}>Agendamento confirmado</p>
            <p>Olá, Lucas Andrade! Seu horário está confirmado.</p>
            <dl className={styles.details}>
              <div>
                <dt>Barbearia</dt>
                <dd>Navalha de Ouro</dd>
              </div>
              <div>
                <dt>Serviço</dt>
                <dd>Corte + barba</dd>
              </div>
              <div>
                <dt>Profissional</dt>
                <dd>Rafael</dd>
              </div>
              <div>
                <dt>Data</dt>
                <dd>05/12/2026 (sábado)</dd>
              </div>
              <div>
                <dt>Horário</dt>
                <dd>15:30</dd>
              </div>
              <div>
                <dt>Valor</dt>
                <dd>R$ 75,00</dd>
              </div>
              <div>
                <dt>Endereço</dt>
                <dd>Rua das Palmeiras, 210, Centro</dd>
              </div>
            </dl>
            <p className={styles.code}>
              Código do agendamento:
              <br />
              <span>NR7K2QXM-4FJDZWPA</span>
            </p>
            <p className={styles.small}>
              Guarde este código para consultar ou cancelar na página de agendamento da barbearia.
            </p>
            <span className={styles.meta}>
              13:02
              <Ticks />
            </span>
          </div>
          <div className={`${styles.bubble} ${styles.incoming}`}>
            <p>Fechado, obrigado! Até sábado.</p>
            <span className={styles.meta}>13:04</span>
          </div>
        </div>
      </div>
      <figcaption className={styles.caption}>
        Exemplo com dados fictícios. A mensagem sai do número da sua barbearia.
      </figcaption>
    </figure>
  );
}
