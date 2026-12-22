import type { CSSProperties } from "react";
import { ArrowLeft, Mic, MoreVertical, Phone, Plus, Scissors, Video } from "lucide-react";
import styles from "./chat-preview.module.css";

// A drawn WhatsApp conversation as the customer sees it on their phone. Every
// name, address and code is fictional. The confirmation follows the default text
// sent by the backend (RenderBookingMessage); the reminder shows a custom text.

function Ticks() {
  return (
    <svg viewBox="0 0 18 11" className={styles.ticks} aria-hidden="true">
      <path d="M1 6l3 3 6-7M7 9l1 0 6-7" fill="none" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

export function ChatPreview() {
  return (
    <figure
      className={styles.phone}
      aria-label="Exemplo de mensagem de confirmação recebida pelo cliente no WhatsApp"
    >
      <div className={styles.device} aria-hidden="true">
        <div className={styles.status}>
          <span>13:02</span>
          <span className={styles.island} />
          <span className={styles.signal}>
            <i />
            <i />
            <i />
            <b />
          </span>
        </div>
        <div className={styles.header}>
          <ArrowLeft className={styles.icon} />
          <span className={styles.avatar}>
            <Scissors />
          </span>
          <div className={styles.contact}>
            <strong>Navalha de Ouro</strong>
            <span>Conta comercial</span>
          </div>
          <Video className={styles.icon} />
          <Phone className={styles.iconSmall} />
          <MoreVertical className={styles.iconSmall} />
        </div>

        <div className={styles.thread}>
          <span className={styles.day}>Hoje</span>

          <div className={`${styles.bubble} ${styles.incoming}`} style={delay(400)}>
            <p>
              <strong>Agendamento confirmado</strong>
            </p>
            <p>Olá, Lucas Andrade! Seu horário está confirmado.</p>
            <p>
              Barbearia: Navalha de Ouro
              <br />
              Serviço: Corte + barba
              <br />
              Profissional: Rafael
              <br />
              Data: 06/12/2026 (sábado)
              <br />
              Horário: 15:30
              <br />
              Valor: R$ 75,00
              <br />
              Endereço: Rua das Palmeiras, 210, Centro
            </p>
            <p>
              Código do agendamento:
              <br />
              <span className={styles.code}>NR7K2QXM-4FJDZWPA</span>
            </p>
            <p>
              Guarde este código para consultar ou cancelar na página de agendamento da barbearia.
            </p>
            <span className={styles.meta}>13:02</span>
          </div>

          <div className={`${styles.bubble} ${styles.outgoing}`} style={delay(1500)}>
            <p>Fechado, obrigado! Até sábado.</p>
            <span className={styles.meta}>
              13:04
              <Ticks />
            </span>
          </div>

          <span className={styles.day} style={delay(2300)}>
            Sexta-feira
          </span>

          <div className={`${styles.bubble} ${styles.incoming}`} style={delay(2500)}>
            <p>
              Oi, Lucas! Passando para lembrar do seu <strong>Corte + barba</strong> amanhã às{" "}
              <strong>15:30</strong> com o Rafael. Até lá!
            </p>
            <span className={styles.meta}>09:00</span>
          </div>
        </div>

        <div className={styles.composer}>
          <span className={styles.input}>
            <Plus className={styles.iconSmall} />
            Mensagem
          </span>
          <span className={styles.mic}>
            <Mic />
          </span>
        </div>
      </div>
      <figcaption className={styles.caption}>
        Exemplo com dados fictícios. A mensagem sai do número da sua barbearia.
      </figcaption>
    </figure>
  );
}
