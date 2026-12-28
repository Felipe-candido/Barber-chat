import "@fontsource-variable/fraunces/wght-italic.css";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  BellRing,
  CalendarCheck,
  Check,
  Contact,
  KeyRound,
  ShieldCheck,
  Smartphone,
  TimerReset,
} from "lucide-react";
import { PRICE_LABEL, PRODUCT_NAME, TRIAL_DAYS, whatsAppHref } from "./landing-config";
import { ChatPreview } from "./chat-preview";
import { DeviceTabs, LandingMotion } from "./landing-motion";
import {
  DesktopFrame,
  DetailsScreen,
  PhoneFrame,
  ReceiptScreen,
  ReportsPanel,
  ServiceScreen,
  SlotScreen,
  StockPanel,
  Sticker,
  TeamPanel,
  WeekAgenda,
} from "./mockups";
import styles from "./landing.module.css";
import { InstallAppButton } from "../pwa/install-app-button";
import { CookiePreferencesButton } from "../analytics/cookie-preferences-button";

const SIGNUP = "/cadastro";
const i = (n: number) => ({ "--i": n }) as CSSProperties;

function faq() {
  return [
    {
      q: "Meu cliente precisa baixar app?",
      a: "Não. Ele abre o link no navegador e agenda sem criar conta.",
    },
    {
      q: "Funciona com mais de um barbeiro?",
      a: "Sim. Cada barbeiro tem serviços, dias e horários próprios, e pode ter um login para ver a própria agenda.",
    },
    {
      q: "O WhatsApp sai de qual número?",
      a: "Do número da sua barbearia, conectado por QR code. Só recebe mensagem o cliente que autorizou.",
    },
    {
      q: "Posso mudar o texto das mensagens?",
      a: "Pode. A confirmação e o lembrete são editáveis, com campos como nome do cliente, serviço, data e hora preenchidos automaticamente. Os avisos para vários clientes têm um campo separado.",
    },
    {
      q: "E se o cliente quiser desmarcar?",
      a: "Ele cancela pelo código do agendamento e o horário volta a ficar livre.",
    },
    {
      q: "Dois clientes podem marcar o mesmo horário?",
      a: "Não. O sistema bloqueia a reserva dupla.",
    },
    {
      q: "Preciso pagar para começar?",
      a: TRIAL_DAYS
        ? `Não. Criar a conta e configurar a barbearia é grátis. Ao ativar o link de agendamento, os primeiros ${TRIAL_DAYS} dias são grátis e a mensalidade só é cobrada depois. Se cancelar antes, não paga nada.`
        : "Não. Criar a conta e configurar a barbearia é grátis. Você assina o plano mensal quando quiser publicar o link e receber agendamentos.",
    },
    {
      q: "Quanto custa?",
      a: TRIAL_DAYS
        ? `${PRICE_LABEL}, depois de ${TRIAL_DAYS} dias grátis. Um plano só, com todos os recursos.`
        : `${PRICE_LABEL}. Um plano só, com todos os recursos. Configurar é grátis.`,
    },
  ];
}

// A heading whose lines are revealed one by one behind a mask.
function Title({
  as: Tag = "h2",
  lines,
  className = "",
}: {
  as?: "h1" | "h2";
  lines: ReactNode[];
  className?: string;
}) {
  return (
    <Tag className={`${styles.title} ${className}`} data-reveal="">
      {lines.map((line, n) => (
        <span key={n} className={styles.line} style={i(n)}>
          <span>{line}</span>
          {n < lines.length - 1 ? " " : null}
        </span>
      ))}
    </Tag>
  );
}

function Tick() {
  return <Check size={20} strokeWidth={2.25} aria-hidden="true" className={styles.tick} />;
}

function Feature({
  id,
  label,
  lines,
  text,
  points,
  art,
  tone,
  flip = false,
}: {
  id?: string;
  label: string;
  lines: ReactNode[];
  text: string;
  points: string[];
  art: ReactNode;
  tone: "cream" | "ink" | "brass" | "stone";
  flip?: boolean;
}) {
  return (
    <article id={id} className={`${styles.feature} ${flip ? styles.flip : ""}`}>
      <div className={`${styles.featureArt} ${styles[tone]}`} data-reveal="">
        {art}
      </div>
      <div className={styles.featureText}>
        <p className={styles.label}>{label}</p>
        <Title lines={lines} />
        <p className={styles.lead}>{text}</p>
        <ul className={styles.ticks}>
          {points.map((p) => (
            <li key={p}>
              <Tick />
              {p}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

const MARQUEE = [
  "Link de agendamento",
  "Confirmação no WhatsApp",
  "Lembrete antes do horário",
  "Avisos para os clientes",
  "Agenda por barbeiro",
  "Produtos e estoque",
  "Relatórios do mês",
];

const MORE = [
  {
    icon: ShieldCheck,
    title: "Horário duplo bloqueado",
    text: "Dois clientes nunca ficam com o mesmo horário do mesmo barbeiro.",
    tone: "brass",
  },
  {
    icon: KeyRound,
    title: "Código para desmarcar",
    text: "O cliente consulta ou cancela pelo código, e o horário volta a ficar livre.",
    tone: "paper",
  },
  {
    icon: TimerReset,
    title: "Fechamento automático",
    text: "Atendimentos concluídos sozinhos ao fim do horário. Ausências você corrige depois.",
    tone: "ink",
  },
  {
    icon: Contact,
    title: "Contatos numa lista só",
    text: "Clientes do link e contatos cadastrados pela equipe, com busca por nome ou telefone.",
    tone: "cream",
  },
  {
    icon: BellRing,
    title: "Lembrete do seu jeito",
    text: "Escolha quando e como o lembrete sai, e escreva o texto com as suas palavras.",
    tone: "brass",
  },
  {
    icon: Smartphone,
    title: "Instale como app",
    text: "O painel funciona no navegador e também pode ficar na tela inicial do celular.",
    tone: "paper",
  },
  {
    icon: CalendarCheck,
    title: "Agendamento pela equipe",
    text: "Cliente ligou ou passou na porta? A equipe marca direto na agenda.",
    tone: "ink",
  },
];

export function LandingPage({ channel }: { channel: string }) {
  const whatsApp = whatsAppHref(channel);
  const cta = TRIAL_DAYS ? `Começar ${TRIAL_DAYS} dias grátis` : "Criar conta grátis";
  return (
    <div className={styles.page} data-landing="">
      <LandingMotion />
      <a className={styles.skip} href="#conteudo">
        Pular para o conteúdo
      </a>

      <div className={styles.strip} aria-hidden="true">
        <div className={styles.stripTrack}>
          {[0, 1].map((copy) => (
            <span key={copy}>
              {MARQUEE.map((m) => (
                <span key={m}>
                  {m}
                  <i />
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <header className={styles.header}>
        <div className={styles.headerRow}>
          <Link href="/" className={styles.logo}>
            <span className={styles.logoMark} aria-hidden="true">
              N
            </span>
            {PRODUCT_NAME}
          </Link>
          <nav aria-label="Seções" className={styles.nav}>
            <a href="#como">Como funciona</a>
            <a href="#recursos">Recursos</a>
            <a href="#preco">Preço</a>
            <a href="#duvidas">Dúvidas</a>
          </nav>
          <div className={styles.headerActions}>
            <Link href="/login" className={styles.navLink}>
              Entrar
            </Link>
            <Link
              href={SIGNUP}
              className={`${styles.btn} ${styles.btnBrass} ${styles.btnSmall}`}
              data-track="cta_click"
              data-track-location="header"
            >
              Criar conta
            </Link>
          </div>
        </div>
      </header>

      <main id="conteudo">
        <section className={styles.hero}>
          <div className={styles.heroSheet}>
            <div className={styles.heroHead}>
              <h1 className={styles.heroTitle}>
                <span className={styles.heroLine}>
                  <span>Sua barbearia</span>
                </span>{" "}
                <span className={styles.heroLine} style={i(1)}>
                  <span>
                    <em>na regua.</em>
                  </span>
                </span>
              </h1>
              <Sticker
                kind="scissors"
                style={{ ...i(0), left: "4%", top: "8%", rotate: "-12deg" }}
              />
              <Sticker kind="coin" style={{ ...i(1), right: "6%", top: "2%", rotate: "10deg" }}>
                R$ 75
              </Sticker>
              <Sticker kind="check" style={{ ...i(2), left: "1%", bottom: "14%", rotate: "6deg" }}>
                Confirmação lida
              </Sticker>
              <Sticker kind="bell" style={{ ...i(3), right: "2%", bottom: "6%", rotate: "-7deg" }}>
                Lembrete enviado
              </Sticker>
            </div>
            <p className={styles.heroLead}>
              O cliente agenda pelo link, recebe a confirmação e o lembrete no WhatsApp, e você vê a
              semana inteira no celular.
            </p>
            <div className={`${styles.actions} ${styles.center}`}>
              <Link
                href={SIGNUP}
                className={`${styles.btn} ${styles.btnBrass}`}
                data-track="cta_click"
                data-track-location="hero"
              >
                {cta}
              </Link>
              <a href="#como" className={`${styles.btn} ${styles.btnGhost}`}>
                Ver como funciona
              </a>
            </div>
            <p className={styles.heroNote}>
              {TRIAL_DAYS
                ? `${TRIAL_DAYS} dias grátis, depois ${PRICE_LABEL}. Configure sem pagar e ative quando quiser.`
                : `Configure sem pagar. Assine por ${PRICE_LABEL} quando quiser publicar o seu link.`}
            </p>
            <div className={styles.heroArt}>
              <div className={styles.heroDesk}>
                <DesktopFrame active="Agenda">
                  <WeekAgenda />
                </DesktopFrame>
              </div>
              <div className={`${styles.heroPhone} ${styles.heroPhoneLeft}`}>
                <PhoneFrame>
                  <ServiceScreen />
                </PhoneFrame>
              </div>
              <div className={styles.heroPhone}>
                <PhoneFrame>
                  <SlotScreen />
                </PhoneFrame>
              </div>
            </div>
          </div>
        </section>

        <section id="como" className={`${styles.sheet} ${styles.paperSheet}`}>
          <div className={styles.wrap}>
            <p className={styles.label}>Como o cliente agenda</p>
            <Title lines={["Do link na bio", "ao horário confirmado."]} />
            <div className={styles.flow} data-flow="" data-active="1">
              <ol className={styles.flowSteps}>
                {[
                  [
                    "Escolhe o serviço",
                    "Você publica o link da barbearia na bio e no WhatsApp. O cliente abre no navegador, sem baixar app e sem criar conta, e vê serviços, duração e preço.",
                  ],
                  [
                    "Escolhe barbeiro e horário",
                    "Só aparecem os horários livres de cada barbeiro, dentro do expediente. A reserva só é feita quando ele confirma, e horário duplo é bloqueado.",
                  ],
                  [
                    "Informa nome e telefone",
                    "Nada de cadastro. Se quiser, ele autoriza a confirmação e o lembrete pelo WhatsApp.",
                  ],
                  [
                    "Recebe o código",
                    "O horário entra na sua agenda na hora. Com o código, o cliente consulta ou cancela pelo mesmo link, e o horário volta a ficar livre.",
                  ],
                ].map(([title, text], n) => (
                  <li key={title} data-step={n + 1} className={styles.flowStep}>
                    <span className={styles.flowNum}>{n + 1}</span>
                    <h3 className={styles.cardTitle}>{title}</h3>
                    <p className={styles.muted}>{text}</p>
                  </li>
                ))}
              </ol>
              <div className={styles.flowStage}>
                <PhoneFrame className={styles.flowPhone}>
                  <div className={styles.flowScreens}>
                    <div className={styles.flowScreen} data-screen="1">
                      <ServiceScreen />
                    </div>
                    <div className={styles.flowScreen} data-screen="2">
                      <SlotScreen />
                    </div>
                    <div className={styles.flowScreen} data-screen="3">
                      <DetailsScreen />
                    </div>
                    <div className={styles.flowScreen} data-screen="4">
                      <ReceiptScreen />
                    </div>
                  </div>
                </PhoneFrame>
              </div>
            </div>
          </div>
        </section>

        <section id="recursos" className={`${styles.sheet} ${styles.paperSheet}`}>
          <div className={styles.wrap}>
            <p className={styles.label}>Recursos</p>
            <Title lines={["Tudo que a barbearia", "usa no dia a dia."]} />

            <Feature
              label="Agenda"
              lines={["A semana inteira", "num relance."]}
              text="Veja os atendimentos por dia, semana ou mês, no celular ou no computador. Cada barbeiro aparece com os próprios horários, e a equipe marca quem ligou ou passou na porta."
              points={[
                "Novo agendamento direto pela equipe",
                "Atendimentos concluídos automaticamente ao fim do horário",
                "Ausências e cancelamentos corrigidos em um clique",
              ]}
              tone="cream"
              art={
                <DesktopFrame active="Agenda" className={styles.artDesk}>
                  <WeekAgenda />
                </DesktopFrame>
              }
            />

            <Feature
              label="WhatsApp"
              lines={["Confirmação,", "lembrete e avisos", "no seu WhatsApp."]}
              text="Conecte o WhatsApp da barbearia lendo um QR code. Quem autorizou recebe a confirmação ao marcar e o lembrete antes do horário, com o texto que você escrever."
              points={[
                "Mensagens editáveis com nome, serviço, data, hora e valor",
                "Avisos para todos os contatos ou só os escolhidos",
                "Envio espaçado e só para quem deu consentimento",
              ]}
              tone="ink"
              flip
              art={<ChatPreview />}
            />

            <Feature
              label="Equipe"
              lines={["Cada barbeiro", "com a própria agenda."]}
              text="Cadastre os serviços que cada um atende, os dias e o expediente. Se quiser, mande um convite por e-mail: o barbeiro cria a própria senha e vê só os próprios atendimentos."
              points={[
                "Serviços, dias e horários por profissional",
                "Login individual sem compartilhar a sua senha",
                "Preços e equipe continuam com o dono",
              ]}
              tone="stone"
              art={<TeamPanel />}
            />

            <Feature
              label="Balcão"
              lines={["Vendeu a pomada,", "o estoque baixou."]}
              text="Registre os produtos vendidos no balcão, com ou sem barbeiro, e saiba na hora quando um item chega no estoque mínimo."
              points={[
                "Catálogo com preço e estoque mínimo",
                "Vendas por período, barbeiro e situação",
                "Venda anulada continua visível para conferência",
              ]}
              tone="brass"
              flip
              art={<StockPanel />}
            />

            <Feature
              label="Relatórios"
              lines={["O mês fechado", "sem caderno."]}
              text="Faturamento de serviços e produtos por dia, barbeiro, serviço e produto, com o histórico de cada atendimento e venda."
              points={[
                "Gráfico da evolução diária",
                "Filtros por período, origem e barbeiro",
                "Histórico com a situação de cada atendimento",
              ]}
              tone="cream"
              art={
                <DesktopFrame active="Relatórios" className={styles.artDesk}>
                  <ReportsPanel />
                </DesktopFrame>
              }
            />
          </div>
        </section>

        <section className={`${styles.sheet} ${styles.inkSheet}`}>
          <div className={`${styles.wrap} ${styles.centerText}`}>
            <Title lines={["Na régua em qualquer tela."]} className={styles.titleCenter} />
            <DeviceTabs
              tabs={[
                {
                  label: "Link do cliente",
                  text: "O cliente agenda pelo navegador do celular, sem app e sem conta.",
                  art: (
                    <PhoneFrame className={styles.tabPhone}>
                      <ReceiptScreen />
                    </PhoneFrame>
                  ),
                },
                {
                  label: "Painel no celular",
                  text: "Instale o painel na tela inicial e acompanhe a agenda de onde estiver.",
                  art: (
                    <PhoneFrame className={styles.tabPhone}>
                      <div className={styles.phoneAgenda}>
                        <WeekAgenda compact />
                      </div>
                    </PhoneFrame>
                  ),
                },
                {
                  label: "Computador",
                  text: "No balcão, a agenda, as vendas e os relatórios em tela cheia.",
                  art: (
                    <DesktopFrame active="Agenda" className={styles.tabDesk}>
                      <WeekAgenda />
                    </DesktopFrame>
                  ),
                },
              ]}
            />
          </div>
        </section>

        <section aria-label="Mais recursos" className={`${styles.sheet} ${styles.paperSheet}`}>
          <div className={styles.wrap}>
            <Title lines={["E os detalhes", "que evitam dor de cabeça."]} />
          </div>
          <ul className={styles.carousel} data-reveal="">
            {MORE.map(({ icon: Icon, title, text, tone }, n) => (
              <li
                key={title}
                className={`${styles.moreCard} ${styles[`more_${tone}`]}`}
                style={i(n)}
              >
                <span className={styles.moreIcon} aria-hidden="true">
                  <Icon />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="preco" className={`${styles.sheet} ${styles.creamSheet}`}>
          <div className={`${styles.wrap} ${styles.split}`}>
            <div>
              <p className={styles.label}>Preço</p>
              <Title
                lines={
                  TRIAL_DAYS
                    ? [`${TRIAL_DAYS} dias grátis`, "para testar."]
                    : ["Configure grátis.", "Assine para publicar."]
                }
              />
              <p className={styles.lead}>
                {TRIAL_DAYS
                  ? `Crie a conta e cadastre serviços e barbeiros sem pagar nada. Quando ativar o link de agendamento, você usa ${TRIAL_DAYS} dias grátis com clientes de verdade. Depois, ${PRICE_LABEL}.`
                  : `Crie a conta, cadastre serviços e barbeiros e veja a agenda funcionando sem pagar nada. Quando estiver pronto para receber clientes pelo link, você assina por ${PRICE_LABEL}.`}
              </p>
            </div>
            <div className={styles.priceCard} data-reveal="" data-track-view="view_pricing">
              <Sticker kind="coin" style={{ right: "-1.25rem", top: "-1.5rem", rotate: "12deg" }}>
                {TRIAL_DAYS ? `${TRIAL_DAYS} dias` : "Grátis"}
              </Sticker>
              <p className={styles.priceMain}>{PRICE_LABEL}</p>
              <p className={styles.priceSub}>
                {TRIAL_DAYS
                  ? `Os primeiros ${TRIAL_DAYS} dias são grátis. Cancele quando quiser.`
                  : "Configuração grátis, sem cartão para começar"}
              </p>
              <ul className={styles.ticks}>
                <li>
                  <Tick />
                  Agenda, link de agendamento e WhatsApp
                </li>
                <li>
                  <Tick />
                  Mensagens editáveis e avisos para os clientes
                </li>
                <li>
                  <Tick />
                  Produtos, estoque e relatórios
                </li>
                <li>
                  <Tick />
                  Acesso próprio para cada barbeiro
                </li>
              </ul>
              <Link
                href={SIGNUP}
                className={`${styles.btn} ${styles.btnBrass} ${styles.btnBlock}`}
                data-track="cta_click"
                data-track-location="price"
              >
                {cta}
              </Link>
              {whatsApp && (
                <a
                  className={styles.priceAlt}
                  data-track="contact_whatsapp"
                  data-track-location="price"
                  href={whatsApp}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Prefere conversar antes? Chamar no WhatsApp
                </a>
              )}
            </div>
          </div>
        </section>

        <section id="duvidas" className={`${styles.sheet} ${styles.paperSheet}`}>
          <div className={styles.narrow}>
            <p className={styles.label}>Dúvidas</p>
            <Title lines={["Antes de começar"]} />
            <div className={styles.faq}>
              {faq().map((item) => (
                <details key={item.q}>
                  <summary data-track="faq_open" data-track-label={item.q}>
                    {item.q}
                  </summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.finale}>
          <div className={styles.bands} aria-hidden="true">
            {[0, 1].map((row) => (
              <div key={row} className={`${styles.band} ${row ? styles.bandReverse : ""}`}>
                {[0, 1].map((copy) => (
                  <span key={copy}>
                    {["Na régua", "Agenda cheia", "Na régua", "Cliente lembrado"].map((w, n) => (
                      <b key={n} className={styles[`chip${(n + row) % 3}`]}>
                        {w}
                      </b>
                    ))}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div className={`${styles.wrap} ${styles.finalRow}`}>
            <Title lines={["Bota a sua barbearia", <em key="em">na regua.</em>]} />
            <div className={styles.actions}>
              <Link
                href={SIGNUP}
                className={`${styles.btn} ${styles.btnBrass}`}
                data-track="cta_click"
                data-track-location="final"
              >
                {cta}
              </Link>
              {whatsApp && (
                <a
                  className={`${styles.btn} ${styles.btnGhost}`}
                  data-track="contact_whatsapp"
                  data-track-location="final"
                  href={whatsApp}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Chamar no WhatsApp
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.wrap} ${styles.footerRow}`}>
          <span className={styles.logo}>{PRODUCT_NAME}</span>
          <span>Agendamento e gestão de barbearias. Telas ilustrativas com dados fictícios.</span>
          <Link href="/login">Entrar</Link>
          <Link href="/cookies">Cookies</Link>
          <CookiePreferencesButton className={styles.footerButton} />
          <InstallAppButton />
        </div>
      </footer>
    </div>
  );
}
