import type { Metadata } from "next";
import Link from "next/link";
import { CookiePreferencesButton } from "@/components/analytics/cookie-preferences-button";
import styles from "./cookies.module.css";

export const metadata: Metadata = {
  title: "Cookies e medição",
  description: "Como o Na Regua usa cookies para medir visitas e anúncios.",
};

export default function CookiesPage() {
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <Link href="/" className={styles.back}>
          Na Regua
        </Link>
        <h1 className={styles.title}>Cookies e medição</h1>
        <p className={styles.lead}>
          Usamos cookies de medição só depois que você permite. Eles nos ajudam a saber como as
          pessoas chegam ao Na Regua e quais anúncios funcionam.
        </p>

        <h2>O que usamos</h2>
        <ul>
          <li>
            <strong>Google Analytics</strong> para contar visitas e ver quais páginas e botões são
            usados.
          </li>
          <li>
            <strong>Google Ads e Meta (Facebook e Instagram)</strong> para saber se um anúncio levou
            alguém a criar a conta ou a começar o teste grátis, e para mostrar anúncios a quem já
            conhece o Na Regua.
          </li>
        </ul>

        <h2>O que é registrado</h2>
        <p>
          Páginas visitadas, botões como criar conta e começar a assinatura, o tipo de aparelho e
          navegador, a região aproximada e a campanha que trouxe a visita. Não enviamos nome,
          e-mail, telefone, códigos de agendamento nem dados de pagamento a essas empresas.
        </p>

        <h2>Onde não usamos</h2>
        <p>
          As páginas de agendamento das barbearias, usadas pelos clientes delas, não carregam
          cookies de medição. As páginas de confirmação de e-mail e de definição de senha também
          não.
        </p>

        <h2>Sempre ativos</h2>
        <p>
          Alguns dados ficam no seu navegador para o site funcionar: o acesso à sua conta e a sua
          escolha sobre os cookies. Eles não são usados para anúncios.
        </p>

        <h2>Mudar sua escolha</h2>
        <p>Você pode permitir ou recusar a qualquer momento.</p>
        <CookiePreferencesButton className={styles.button} />
        <p className={styles.small}>
          Para saber como cada empresa trata os dados, veja a{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
            política do Google
          </a>{" "}
          e a{" "}
          <a
            href="https://www.facebook.com/privacy/policy"
            target="_blank"
            rel="noopener noreferrer"
          >
            política da Meta
          </a>
          .
        </p>
      </div>
    </main>
  );
}
