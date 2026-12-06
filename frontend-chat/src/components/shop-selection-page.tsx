"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ArrowRight, LogOut, RefreshCw, Scissors } from "lucide-react";
import { useAdminAccess } from "./admin-access-provider";
import { adminShopPath } from "@/lib/api/config";
import { errorMessage } from "@/lib/api/client";
import { useFeedback } from "./feedback-provider";
import { Brand, Button, EmptyState, PageHeader, buttonClasses } from "./ui";
import { AccessPage } from "./ui/access-page";
import styles from "./shop-selection-page.module.css";

export function ShopSelectionPage() {
  const { state, refresh, logout } = useAdminAccess();
  const router = useRouter();
  const { notify } = useFeedback();
  const onlyShop = state.status === "ready" && state.shops.length === 1 ? state.shops[0] : null;
  const destination = onlyShop ? adminShopPath(onlyShop.slug) : null;
  useEffect(() => {
    if (destination) router.replace(destination);
  }, [destination, router]);

  if (state.status !== "ready") return null;
  if (onlyShop)
    return (
      <AccessPage title="Preparando seu painel">
        <p role="status">Abrindo a agenda de {onlyShop.name}…</p>
      </AccessPage>
    );
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Brand />
        <Button
          variant="quiet"
          onClick={async () => {
            try {
              await logout();
              router.replace("/login");
            } catch (error) {
              notify(errorMessage(error), { tone: "error" });
            }
          }}
        >
          <LogOut size={18} aria-hidden="true" />
          Sair da conta
        </Button>
      </header>
      <PageHeader
        title="Escolha sua barbearia"
        description={`Olá, ${state.identity.display_name}. Em qual unidade você quer trabalhar?`}
        actions={
          <Button variant="quiet" onClick={() => void refresh().catch(() => {})}>
            <RefreshCw size={18} aria-hidden="true" />
            Atualizar barbearias
          </Button>
        }
      />
      {state.shops.length ? (
        <div className={styles.grid}>
          {state.shops.map((shop) => (
            <article key={shop.shop_id} className={styles.shop}>
              <span className={styles.shopIcon}>
                <Scissors size={24} aria-hidden="true" />
              </span>
              <h2>{shop.name}</h2>
              <p>
                Link de agendamento: <span>/b/{shop.slug}</span>
              </p>
              <Link
                className={buttonClasses("secondary", styles.enter)}
                href={adminShopPath(shop.slug)}
              >
                Entrar em {shop.name}
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <>
          <EmptyState
            title="Sua barbearia ainda não aparece aqui"
            text="Cadastre sua barbearia para começar. Se você faz parte de uma equipe, peça ao proprietário para liberar seu acesso e atualize a lista."
          />
          <Link href="/cadastro/barbearia" className={buttonClasses("quiet")}>
            Cadastrar minha barbearia
          </Link>
        </>
      )}
      <p className={styles.note}>
        Somente as barbearias com acesso ativo para sua conta aparecem aqui.
      </p>
    </main>
  );
}
