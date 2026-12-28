"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, RefreshCw, Users } from "lucide-react";
import { useSelectedShop, useSelectedShopAccess } from "./shop-panel";
import { useServices } from "@/hooks/use-services";
import { errorMessage } from "@/lib/api/client";
import { adminShopPath, publicBookingPath } from "@/lib/api/config";
import { type StaffProfessional, listStaffProfessionals } from "@/lib/api/professionals";
import { Alert, Badge, Button, PageHeader, buttonClasses } from "./ui";
import { ProfessionalForm } from "./professionals/professional-form";
import { ProfessionalEditDialog } from "./professionals/professional-edit-dialog";
import team from "./professionals/professional-form.module.css";
import styles from "./admin/management.module.css";

export function ProfessionalsPage() {
  const access = useSelectedShopAccess();
  if (access.role !== "owner")
    return (
      <section className={styles.page}>
        <PageHeader
          title="Acesso restrito ao proprietário"
          description="Use a agenda para consultar e criar seus agendamentos."
        />
      </section>
    );
  return <OwnerProfessionalsPage />;
}

function OwnerProfessionalsPage() {
  const shop = useSelectedShop();
  const catalog = useServices(shop.slug, "admin");
  const [items, setItems] = useState<StaffProfessional[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const reload = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setListError("");
    try {
      const result = await listStaffProfessionals(shop.slug, controller.signal);
      if (!controller.signal.aborted) setItems(result);
    } catch (cause) {
      if (!controller.signal.aborted) setListError(errorMessage(cause));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [shop.slug]);
  useEffect(() => {
    void reload();
    return () => activeRequest.current?.abort();
  }, [reload]);

  return (
    <section className={styles.page}>
      <PageHeader
        title="Equipe"
        description={shop.name}
        actions={
          items.length > 0 && (
            <a href="#equipe-cadastrada" className={buttonClasses("secondary", team.jump)}>
              Ver equipe ({items.length}) <ArrowDown size={16} aria-hidden="true" />
            </a>
          )
        }
      />
      <div className={team.layout}>
        <ProfessionalForm
          slug={shop.slug}
          catalog={catalog}
          checking={loading}
          onCreated={async (created) => {
            setItems((current) => [...current, created]);
            await reload();
          }}
        />
        <section
          id="equipe-cadastrada"
          className={styles.panel}
          aria-label="Profissionais cadastrados"
        >
          <div className={styles.sectionHeader}>
            <h2>Equipe cadastrada</h2>
            <Button variant="quiet" disabled={loading} onClick={() => void reload()}>
              <RefreshCw size={16} aria-hidden="true" />
              Atualizar barbeiros
            </Button>
          </div>
          {loading ? (
            <p className={styles.loading} role="status">
              Carregando barbeiros…
            </p>
          ) : listError ? (
            <Alert tone="error">{listError}</Alert>
          ) : !items.length ? (
            <div className={styles.empty}>
              <Users size={28} aria-hidden="true" />
              <h3>Sua equipe começa aqui</h3>
              <p>Os barbeiros aparecem aqui assim que você concluir o cadastro.</p>
            </div>
          ) : (
            <ul className={styles.list}>
              {items.map((item) => (
                <li key={item.id}>
                  <div className={styles.itemHeader}>
                    <strong>{item.name}</strong>
                    <Badge tone={item.active ? "success" : "neutral"}>
                      {item.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </div>
                  <div className={styles.tags}>
                    {item.service_ids.length ? (
                      item.service_ids.map((id) => (
                        <span className={styles.tag} key={id}>
                          {catalog.services.find((service) => service.id === id)?.name ??
                            "Serviço cadastrado"}
                        </span>
                      ))
                    ) : (
                      <p className={styles.hint}>Sem serviços vinculados</p>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    aria-label={`Editar ${item.name}`}
                    onClick={() => setEditing(item.id)}
                  >
                    Editar barbeiro
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className={styles.hint}>
            O cadastro libera a agenda. Para o barbeiro entrar no painel,{" "}
            <Link href={adminShopPath(shop.slug) + "/contas"}>crie uma conta de acesso</Link>.
          </p>
        </section>
      </div>
      {editing && (
        <ProfessionalEditDialog
          slug={shop.slug}
          id={editing}
          catalog={catalog}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
    </section>
  );
}
