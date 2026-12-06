"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminAccess } from "./admin-access-provider";
import { BookingForm } from "./booking-form";
import { useSelectedShop, useSelectedShopAccess } from "./shop-panel";
import { useServices } from "@/hooks/use-services";
import { money } from "@/lib/model";
import { Alert, Button, SelectField } from "./ui";
import type { WaitEntry } from "./agenda/wait-list";
import styles from "./booking/booking.module.css";
import type { BookingStage } from "./booking/progress";

export function AdminBookingForm({
  onLockedChange,
  onCreated,
  onDirtyChange,
  waiting,
}: {
  onLockedChange: (value: boolean) => void;
  onCreated: () => void;
  onDirtyChange: (dirty: boolean) => void;
  waiting?: WaitEntry | null;
}) {
  const shop = useSelectedShop();
  const access = useSelectedShopAccess();
  const { state } = useAdminAccess();
  const { services, loading, error } = useServices(shop.slug, "admin");
  const [serviceID, setServiceID] = useState(waiting?.service_id ?? "");
  const [additional, setAdditional] = useState<string[]>([]);
  const [showAdditional, setShowAdditional] = useState(false);
  const [locked, setLocked] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [stage, setStage] = useState<BookingStage>("schedule");
  useEffect(() => {
    onDirtyChange(!!serviceID && !completed);
    return () => onDirtyChange(false);
  }, [serviceID, completed, onDirtyChange]);
  const handleLocked = useCallback(
    (value: boolean) => {
      setLocked(value);
      onLockedChange(value);
    },
    [onLockedChange],
  );
  const service = services.find((s) => s.id === serviceID);
  if (loading || state.status !== "ready") return <p role="status">Carregando serviços…</p>;
  if (error) return <Alert tone="error">{error}</Alert>;
  return (
    <div className={styles.flow}>
      {!service && (
        <>
          <p>Escolha o serviço para reservar um horário.</p>
          <SelectField
            label="Serviço"
            value={serviceID}
            onChange={(e) => setServiceID(e.target.value)}
            disabled={locked}
          >
            <option value="">Selecione um serviço</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {money(s.price_cents)}
              </option>
            ))}
          </SelectField>
          {!services.length && <p>Nenhum serviço ativo nesta barbearia.</p>}
        </>
      )}
      {service && (
        <>
          {!completed && stage === "schedule" && (
            <div>
              <Button
                variant="quiet"
                disabled={locked}
                onClick={() => setShowAdditional((v) => !v)}
              >
                Serviços adicionais
              </Button>
              {showAdditional && (
                <fieldset disabled={locked}>
                  <legend>Inclua serviços no mesmo horário</legend>
                  {services
                    .filter((s) => s.id !== service.id)
                    .map((s) => (
                      <div key={s.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={additional.includes(s.id)}
                            disabled={additional.length >= 7 && !additional.includes(s.id)}
                            onChange={(e) =>
                              setAdditional(
                                e.target.checked
                                  ? [...additional, s.id]
                                  : additional.filter((id) => id !== s.id),
                              )
                            }
                          />
                          {s.name} · {money(s.price_cents)}
                        </label>
                      </div>
                    ))}
                </fieldset>
              )}
            </div>
          )}
          <BookingForm
            key={[service.id, ...additional].join("/")}
            slug={shop.slug}
            service={services
              .filter((s) => additional.includes(s.id))
              .reduce(
                (summary, s) => ({
                  ...summary,
                  name: summary.name + " + " + s.name,
                  duration_minutes: summary.duration_minutes + s.duration_minutes,
                  price_cents: summary.price_cents + s.price_cents,
                }),
                service,
              )}
            onBack={() => {
              if (!locked) {
                setServiceID("");
                setAdditional([]);
              }
            }}
            onLockedChange={handleLocked}
            onStageChange={setStage}
            staff={{
              professionalID: access.role === "barber" ? access.professional_id : null,
              shopID: shop.shop_id,
              userID: state.identity.user_id,
              role: access.role,
              additionalServiceIDs: additional,
              waiting: waiting?.service_id === service.id ? waiting : null,
              onCreated: () => {
                setCompleted(true);
                onCreated();
              },
            }}
          />
        </>
      )}
    </div>
  );
}
