import type { CSSProperties, ReactNode } from "react";
import {
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Contact,
  Package,
  Receipt,
  Scissors,
  Settings,
  UserCog,
  Users,
} from "lucide-react";
import styles from "./mockups.module.css";

// Drawn versions of the app's real screens. Everything here is fictional
// (Navalha de Ouro, its barbers and clients) and decorative: each section that
// shows a mockup also says in text what the screen does.

const i = (n: number) => ({ "--i": n }) as CSSProperties;

export function PhoneFrame({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`${styles.phone} ${className}`} aria-hidden="true">
      <div className={styles.phoneScreen}>
        <div className={styles.notch} />
        {children}
      </div>
    </div>
  );
}

function Sidebar({ active }: { active: string }) {
  const items: [string, typeof CalendarDays][] = [
    ["Agenda", CalendarDays],
    ["Serviços", Scissors],
    ["Produtos", Package],
    ["Vendas", Receipt],
    ["Relatórios", BarChart3],
    ["Contatos", Contact],
    ["Barbeiros", Users],
    ["Contas de acesso", UserCog],
    ["Configurações", Settings],
  ];
  return (
    <div className={styles.sidebar}>
      <div className={styles.brand}>
        <span className={styles.brandIcon}>
          <Scissors />
        </span>
        Na Regua
      </div>
      <div className={styles.shopName}>
        <small>Barbearia selecionada</small>
        Navalha de Ouro
      </div>
      {items.map(([label, Icon]) => (
        <div
          key={label}
          className={`${styles.navItem} ${label === active ? styles.navActive : ""}`}
        >
          <Icon />
          {label}
        </div>
      ))}
    </div>
  );
}

export function DesktopFrame({
  active,
  children,
  className = "",
}: {
  active: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`${styles.deskScaler} ${className}`} aria-hidden="true">
      <div className={styles.desk}>
        <div className={styles.chrome}>
          <span />
          <span />
          <span />
          <div className={styles.url}>na-regua.api.br/admin/navalha-de-ouro</div>
        </div>
        <div className={styles.app}>
          <Sidebar active={active} />
          <div className={styles.main}>{children}</div>
        </div>
      </div>
    </div>
  );
}

function PageHead({ title, sub, action }: { title: string; sub: string; action?: string }) {
  return (
    <div className={styles.pageHead}>
      <div>
        <span className={styles.rule} />
        <div className={styles.pageTitle}>{title}</div>
        <div className={styles.pageSub}>{sub}</div>
      </div>
      {action && <div className={styles.brassBtn}>+ {action}</div>}
    </div>
  );
}

type Slot = [
  day: number,
  start: number,
  length: number,
  client: string,
  service: string,
  kind: string,
];
const WEEK: Slot[] = [
  [0, 9.5, 1, "Lucas Andrade", "Corte + barba", "done"],
  [0, 14, 0.5, "Pedro Alves", "Barba", "done"],
  [1, 10.5, 0.5, "Mateus Lima", "Corte degradê", "done"],
  [1, 16, 1, "João Ramos", "Corte + barba", "done"],
  [2, 9.5, 0.5, "Caio Nunes", "Corte social", "done"],
  [2, 13, 1, "Rafael Costa", "Pigmentação", "booked"],
  [3, 11, 0.5, "André Melo", "Corte degradê", "booked"],
  [3, 15.5, 0.5, "Davi Rocha", "Barba", "booked"],
  [4, 9.5, 1, "Thiago Souza", "Corte + barba", "booked"],
  [4, 17, 0.5, "Gabriel Dias", "Corte social", "booked"],
  [5, 9.5, 0.5, "Enzo Martins", "Corte degradê", "booked"],
  [5, 10.5, 1, "Lucas Andrade", "Corte + barba", "new"],
  [5, 14, 0.5, "Vitor Prado", "Barba", "booked"],
  [5, 15.5, 1, "Bruno Teles", "Corte + barba", "booked"],
];

export function WeekAgenda({ compact = false }: { compact?: boolean }) {
  const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  return (
    <div className={styles.agenda}>
      {!compact && (
        <PageHead title="Agenda" sub="Atendimentos da Navalha de Ouro" action="Novo agendamento" />
      )}
      <div className={styles.calendar}>
        <div className={styles.calBar}>
          <strong>1 dez – 7 dez</strong>
          <span className={styles.todayBtn}>Hoje</span>
          <div className={styles.segmented}>
            <span>Dia</span>
            <span className={styles.segOn}>Semana</span>
            <span>Mês</span>
          </div>
        </div>
        <div className={styles.week}>
          {days.map((d, n) => (
            <div key={d} className={styles.dayCol}>
              <div className={styles.dayHead}>
                <small>{d}</small>
                <b className={n === 5 ? styles.today : ""}>{n + 1}</b>
              </div>
              <div className={styles.dayBody}>
                {WEEK.filter((s) => s[0] === n).map(([, start, len, client, service, kind], k) => (
                  <div
                    key={client + start}
                    className={`${styles.appt} ${styles[kind]}`}
                    style={{
                      top: `${((start - 9) / 10) * 100}%`,
                      height: `${(len / 10) * 100}%`,
                      ...i(n * 2 + k),
                    }}
                  >
                    <small>
                      {String(Math.floor(start)).padStart(2, "0")}:{start % 1 ? "30" : "00"}
                    </small>
                    <b>{client}</b>
                    {len >= 1 && <span>{service}</span>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Public booking flow (customer phone) */

function Stepper({ step }: { step: number }) {
  return (
    <div className={styles.stepper}>
      {["Serviço", "Horário", "Seus dados", "Confirmação"].map((label, n) => (
        <div
          key={label}
          className={`${styles.stepDot} ${n < step ? styles.stepDone : ""} ${n === step ? styles.stepNow : ""}`}
        >
          <span>{n < step ? <Check /> : n + 1}</span>
          <small>{label}</small>
        </div>
      ))}
    </div>
  );
}

function PublicTop() {
  return (
    <div className={styles.pubTop}>
      <span className={styles.brandIcon}>
        <Scissors />
      </span>
      <div>
        <b>Navalha de Ouro</b>
        <small>Agendamento online</small>
      </div>
    </div>
  );
}

const SERVICES: [string, string, string][] = [
  ["Corte degradê", "30 min", "R$ 45,00"],
  ["Corte + barba", "1 h", "R$ 75,00"],
  ["Barba completa", "30 min", "R$ 35,00"],
  ["Pigmentação", "1 h", "R$ 90,00"],
];

export function ServiceScreen() {
  return (
    <div className={styles.pub}>
      <PublicTop />
      <div className={styles.pubTitle}>Reserve seu horário</div>
      <Stepper step={0} />
      {SERVICES.map(([name, time, price], n) => (
        <div
          key={name}
          className={`${styles.serviceRow} ${n === 1 ? styles.serviceOn : ""}`}
          style={i(n)}
        >
          <div>
            <b>{name}</b>
            <small>
              <Clock /> {time} <strong>{price}</strong>
            </small>
          </div>
          <ChevronRight />
        </div>
      ))}
    </div>
  );
}

export function SlotScreen() {
  const slots = ["09:30", "10:30", "11:00", "13:30", "14:00", "15:30", "16:00", "17:30", "18:00"];
  return (
    <div className={styles.pub}>
      <PublicTop />
      <Stepper step={1} />
      <div className={styles.summary}>
        <b>Corte + barba</b>
        <strong>R$ 75,00</strong>
      </div>
      <label className={styles.fieldLabel}>Profissional</label>
      <div className={styles.field}>Rafael</div>
      <label className={styles.fieldLabel}>Data</label>
      <div className={styles.field}>Sábado, 6 de dezembro</div>
      <div className={styles.slots}>
        {slots.map((s, n) => (
          <span
            key={s}
            className={`${styles.slot} ${s === "15:30" ? styles.slotPick : ""}`}
            style={i(n)}
          >
            {s}
          </span>
        ))}
      </div>
      <div className={styles.pubBtn}>Continuar</div>
    </div>
  );
}

export function DetailsScreen() {
  return (
    <div className={styles.pub}>
      <PublicTop />
      <Stepper step={2} />
      <div className={styles.pubSmall}>Rafael, sábado, 6 de dezembro às 15:30</div>
      <label className={styles.fieldLabel}>Nome</label>
      <div className={`${styles.field} ${styles.typed}`}>
        <span>Lucas</span>
      </div>
      <label className={styles.fieldLabel}>Sobrenome</label>
      <div className={`${styles.field} ${styles.typed}`} style={i(1)}>
        <span>Andrade</span>
      </div>
      <label className={styles.fieldLabel}>Telefone com DDD</label>
      <div className={`${styles.field} ${styles.typed}`} style={i(2)}>
        <span>(11) 98765-4321</span>
      </div>
      <div className={styles.consent}>
        <span className={styles.checkbox}>
          <Check />
        </span>
        Quero receber a confirmação e o lembrete no WhatsApp
      </div>
      <div className={styles.pubBtn}>Confirmar agendamento</div>
    </div>
  );
}

export function ReceiptScreen() {
  return (
    <div className={styles.pub}>
      <PublicTop />
      <Stepper step={4} />
      <div className={styles.doneHead}>
        <svg viewBox="0 0 24 24" className={styles.doneCheck}>
          <circle cx="12" cy="12" r="11" pathLength={1} />
          <path d="M7 12.5l3.2 3L17 9" pathLength={1} />
        </svg>
        Agendamento registrado!
      </div>
      <div className={styles.codeBox}>
        <small>Código do agendamento</small>
        <b>NR7K2QXM-4FJDZWPA</b>
        <span className={styles.pubBtn}>Copiar código</span>
      </div>
      <dl className={styles.receipt}>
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
          <dd>Sáb, 6 de dezembro</dd>
        </div>
        <div>
          <dt>Início</dt>
          <dd>15:30</dd>
        </div>
      </dl>
    </div>
  );
}

/* Team */

export function TeamPanel() {
  const team: [string, string, string, string][] = [
    ["Rafael", "Corte + barba, Pigmentação", "Seg a Sáb, 9h às 19h", "Com login"],
    ["Bruno", "Corte degradê, Barba", "Ter a Sáb, 10h às 20h", "Convite enviado"],
    ["Diego", "Corte social, Barba", "Seg a Sex, 9h às 18h", "Com login"],
  ];
  return (
    <div className={styles.panel} aria-hidden="true">
      <div className={styles.panelTitle}>
        <Users /> Equipe cadastrada
      </div>
      {team.map(([name, services, hours, access], n) => (
        <div key={name} className={styles.member} style={i(n)}>
          <span className={styles.avatar}>{name[0]}</span>
          <div>
            <b>{name}</b>
            <small>{services}</small>
            <small>{hours}</small>
          </div>
          <span className={access === "Com login" ? styles.okBadge : styles.waitBadge}>
            {access}
          </span>
        </div>
      ))}
      <div className={styles.days}>
        {["D", "S", "T", "Q", "Q", "S", "S"].map((d, n) => (
          <span key={n} className={n ? styles.dayOn : ""} style={i(n)}>
            {d}
          </span>
        ))}
      </div>
    </div>
  );
}

/* Counter: products and sales */

export function StockPanel() {
  const items: [string, number, number, string][] = [
    ["Pomada modeladora", 9, 4, "R$ 39,90"],
    ["Óleo para barba", 3, 4, "R$ 34,90"],
    ["Shampoo mentolado", 14, 5, "R$ 29,90"],
  ];
  return (
    <div className={styles.panel} aria-hidden="true">
      <div className={styles.panelTitle}>
        <Package /> Produtos e estoque
      </div>
      {items.map(([name, qty, min, price], n) => (
        <div key={name} className={styles.product} style={i(n)}>
          <div>
            <b>{name}</b>
            <small className={qty <= min ? styles.low : ""}>
              {qty} unidades, mínimo {min}
              {qty <= min ? ". Hora de repor" : ""}
            </small>
            <span className={styles.bar}>
              <span
                style={{ width: `${Math.min(100, (qty / 15) * 100)}%` }}
                className={qty <= min ? styles.barLow : ""}
              />
            </span>
          </div>
          <strong>{price}</strong>
        </div>
      ))}
      <div className={styles.saleToast}>
        <Check /> Venda registrada: 1× Pomada modeladora, R$ 39,90
      </div>
    </div>
  );
}

/* Reports */

const SERIES = [
  0, 90, 45, 0, 120, 75, 210, 0, 135, 90, 45, 165, 240, 0, 90, 180, 120, 45, 0, 150, 270, 0,
];

function chartPath(values: number[], w: number, h: number) {
  const max = 300;
  return values
    .map(
      (v, n) =>
        `${n ? "L" : "M"}${((n / (values.length - 1)) * w).toFixed(1)} ${(h - (v / max) * h).toFixed(1)}`,
    )
    .join(" ");
}

export function ReportsPanel() {
  const products = SERIES.map((v, n) =>
    n % 3 === 1 ? Math.round(v * 0.35) : n % 5 === 0 ? 40 : 0,
  );
  return (
    <div className={styles.reports}>
      <PageHead title="Relatórios" sub="Atendimentos e vendas de dezembro" />
      <div className={styles.kpis}>
        <div className={styles.kpiMain}>
          <small>Valor registrado</small>
          <b data-count="8742.5" data-format="brl">
            R$ 8.742,50
          </b>
        </div>
        <div>
          <small>Em serviços</small>
          <b data-count="7615" data-format="brl">
            R$ 7.615,00
          </b>
        </div>
        <div>
          <small>Em produtos</small>
          <b data-count="1127.5" data-format="brl">
            R$ 1.127,50
          </b>
        </div>
      </div>
      <div className={styles.chartCard}>
        <div className={styles.chartHead}>
          <b>Evolução dos valores</b>
          <span>
            <i className={styles.lineA} /> Serviços <i className={styles.lineB} /> Produtos
          </span>
        </div>
        <svg viewBox="0 0 600 160" className={styles.chart} preserveAspectRatio="none">
          {[0, 40, 80, 120].map((y) => (
            <line key={y} x1="0" x2="600" y1={y + 0.5} y2={y + 0.5} />
          ))}
          <path className={styles.pathA} d={chartPath(SERIES, 600, 158)} pathLength={1} />
          <path className={styles.pathB} d={chartPath(products, 600, 158)} pathLength={1} />
        </svg>
      </div>
      <div className={styles.history}>
        {[
          ["Corte + barba", "Lucas Andrade, com Rafael", "Concluído automaticamente", "R$ 75,00"],
          ["1× Pomada modeladora", "Venda no balcão, Bruno", "Venda registrada", "R$ 39,90"],
          ["Corte degradê", "Mateus Lima, com Diego", "Concluído automaticamente", "R$ 45,00"],
        ].map(([what, who, status, value], n) => (
          <div key={what + who} className={styles.histRow} style={i(n)}>
            <div>
              <b>{what}</b> <span className={styles.okBadge}>{status}</span>
              <small>{who}</small>
            </div>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Small notifications used as stickers around the hero */

export function Sticker({
  kind,
  children,
  style,
}: {
  kind: "check" | "bell" | "coin" | "card" | "scissors";
  children?: ReactNode;
  style?: CSSProperties;
}) {
  const icon =
    kind === "check" ? (
      <Check />
    ) : kind === "bell" ? (
      <Bell />
    ) : kind === "scissors" ? (
      <Scissors />
    ) : null;
  return (
    <span className={`${styles.sticker} ${styles[`st_${kind}`]}`} style={style} aria-hidden="true">
      {icon}
      {children}
    </span>
  );
}
