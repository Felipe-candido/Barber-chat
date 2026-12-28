"use client";

import { CalendarDays, ChevronDown, Clock3, Coffee, Scissors, UserPlus } from "lucide-react";
import ui from "./professional-form.module.css";
import Link from "next/link";
import { useRef, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api/client";
import { adminShopPath } from "@/lib/api/config";
import { createProfessional, timeToMinutes, type StaffProfessional } from "@/lib/api/professionals";
import { useServices } from "@/hooks/use-services";
import { Alert, Button, TextField } from "../ui";
import styles from "../admin/management.module.css";
import { track } from "@/lib/analytics/client";
import { setupChanged } from "../admin/setup-guide";

const days = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

export function ProfessionalForm({
  slug,
  catalog,
  onCreated,
  checking,
}: {
  slug: string;
  catalog: ReturnType<typeof useServices>;
  onCreated: (professional: StaffProfessional) => Promise<void>;
  checking: boolean;
}) {
  const [name, setName] = useState("");
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [opening, setOpening] = useState("09:30");
  const [closing, setClosing] = useState("18:30");
  const [split, setSplit] = useState(false);
  const [pauseStart, setPauseStart] = useState("12:00");
  const [pauseEnd, setPauseEnd] = useState("13:00");
  const [attempted, setAttempted] = useState(false);
  const [interval, setInterval] = useState("60");
  const [buffer, setBuffer] = useState("0");
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const inFlight = useRef(false);
  const services = catalog.services.filter(
    (service) => service.active && service.duration_minutes <= 1440,
  );

  const allSelected = services.every((service) => serviceIds.includes(service.id));
  const firstEnd = split ? pauseStart : closing;
  const minBlock = Math.ceil((1 + Number(buffer)) / Number(interval)) * Number(interval);
  function scheduleIssue() {
    if (!opening || !closing || (split && (!pauseStart || !pauseEnd))) return "";
    if (opening >= firstEnd || (split && pauseEnd >= closing))
      return "Cada fechamento precisa ser depois da abertura, no mesmo dia.";
    if (split && pauseEnd < pauseStart)
      return "A abertura 2 precisa ser igual ou posterior ao fechamento 1.";
    if (
      interval &&
      buffer &&
      (timeToMinutes(firstEnd) - timeToMinutes(opening) < minBlock ||
        (split && timeToMinutes(closing) - timeToMinutes(pauseEnd) < minBlock))
    )
      return `Cada período precisa ter pelo menos ${minBlock} min. Amplie o horário ou ajuste a grade e a margem.`;
    return "";
  }
  const hoursError = scheduleIssue();

  async function submit(form: HTMLFormElement) {
    if (inFlight.current || uncertain) return;
    setError("");
    setSuccess("");
    setAttempted(true);
    if (!name.trim() || !serviceIds.length || !weekdays.length || hoursError) {
      const target = !name.trim()
        ? "name"
        : !serviceIds.length
          ? "service"
          : !weekdays.length
            ? "day"
            : "opening";
      form.querySelector<HTMLInputElement>(`input[name="${target}"]`)?.focus();
      return;
    }
    inFlight.current = true;
    setSaving(true);
    try {
      const created = await createProfessional(slug, {
        name: name.trim(),
        service_ids: serviceIds,
        schedule: {
          interval_minutes: Number(interval),
          buffer_minutes: Number(buffer),
          weekdays,
          opens_at_minute: timeToMinutes(opening),
          closes_at_minute: timeToMinutes(firstEnd),
          ...(split && {
            second_period: {
              opens_at_minute: timeToMinutes(pauseEnd),
              closes_at_minute: timeToMinutes(closing),
            },
          }),
        },
      });
      track({ name: "setup_step", params: { step: "professional" } });
      setupChanged();
      setAttempted(false);
      setName("");
      setServiceIds([]);
      setSuccess(
        "Barbeiro cadastrado com os serviços e o expediente. A agenda já está disponível no chat público.",
      );
      await onCreated(created);
    } catch (cause) {
      setError(errorMessage(cause));
      setUncertain(!(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="professional-form-title">
      <h2 id="professional-form-title" className={ui.title}>
        <UserPlus aria-hidden="true" size={21} />
        Cadastrar barbeiro
      </h2>
      {catalog.loading ? (
        <p className={styles.loading} role="status">
          Carregando serviços…
        </p>
      ) : catalog.error ? (
        <>
          <Alert tone="error">{catalog.error}</Alert>
          <Button variant="secondary" onClick={() => void catalog.reload()}>
            Recarregar serviços
          </Button>
        </>
      ) : !services.length ? (
        <p className={styles.hint}>
          Cadastre primeiro um <Link href={adminShopPath(slug) + "/servicos"}>serviço ativo</Link>{" "}
          com duração de até um dia.
        </p>
      ) : (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void submit(event.currentTarget);
          }}
        >
          <fieldset disabled={saving || uncertain} className={styles.fields}>
            <TextField
              label="Nome do barbeiro"
              name="name"
              error={
                attempted && !name.trim() ? "Informe o nome que aparecerá na agenda." : undefined
              }
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
              placeholder="Ex. João Silva"
            />
            <fieldset className={ui.group}>
              <legend>
                <span className={ui.title}>
                  <Scissors size={18} aria-hidden="true" />
                  Serviços que atende
                </span>
              </legend>
              {services.length > 1 && (
                <div className={styles.sectionHeader}>
                  <span className={styles.hint}>
                    {serviceIds.length} de {services.length} selecionados
                  </span>
                  <Button
                    variant="quiet"
                    onClick={() =>
                      setServiceIds(allSelected ? [] : services.map((service) => service.id))
                    }
                  >
                    {allSelected ? "Limpar seleção" : "Selecionar todos"}
                  </Button>
                </div>
              )}
              <div className={ui.services}>
                {services.map((service) => (
                  <label className={styles.choice} key={service.id}>
                    <input
                      name="service"
                      type="checkbox"
                      aria-describedby={
                        attempted && !serviceIds.length ? "service-error" : undefined
                      }
                      checked={serviceIds.includes(service.id)}
                      onChange={(event) =>
                        setServiceIds(
                          event.target.checked
                            ? [...serviceIds, service.id]
                            : serviceIds.filter((id) => id !== service.id),
                        )
                      }
                    />
                    <span>
                      {service.name}{" "}
                      <span className={styles.muted}>· {service.duration_minutes} min</span>
                    </span>
                  </label>
                ))}
              </div>
              {attempted && !serviceIds.length && (
                <p className={ui.error} id="service-error" role="alert">
                  Selecione pelo menos um serviço.
                </p>
              )}
            </fieldset>
            <fieldset className={ui.group}>
              <legend>
                <span className={ui.title}>
                  <CalendarDays size={18} aria-hidden="true" />
                  Dias de atendimento
                </span>
              </legend>
              <div className={ui.days}>
                {[1, 2, 3, 4, 5, 6, 0].map((index) => (
                  <label key={index} className={ui.day}>
                    <input
                      type="checkbox"
                      name="day"
                      aria-label={days[index]}
                      checked={weekdays.includes(index)}
                      aria-describedby={attempted && !weekdays.length ? "day-error" : undefined}
                      onChange={(event) =>
                        setWeekdays(
                          event.target.checked
                            ? [...weekdays, index]
                            : weekdays.filter((value) => value !== index),
                        )
                      }
                    />
                    <span>{days[index].slice(0, 3)}</span>
                  </label>
                ))}
              </div>
              {attempted && !weekdays.length && (
                <p className={ui.error} id="day-error" role="alert">
                  Selecione pelo menos um dia de atendimento.
                </p>
              )}
            </fieldset>
            <fieldset
              className={ui.group}
              aria-describedby={hoursError ? "hours-error" : undefined}
            >
              <legend>
                <span className={ui.title}>
                  <Clock3 size={18} aria-hidden="true" />
                  Horários de atendimento
                </span>
              </legend>
              <p className={styles.hint}>
                Estes horários valem para os dias selecionados. Você pode ajustar cada dia depois.
              </p>
              <label className={ui.toggle}>
                <input
                  type="checkbox"
                  checked={split}
                  onChange={(event) => setSplit(event.target.checked)}
                />
                <span>Dividir em dois períodos</span>
              </label>
              <div className={ui.times}>
                <TextField
                  label={split ? "Abertura 1" : "Abertura"}
                  name="opening"
                  type="time"
                  required
                  value={opening}
                  onChange={(event) => setOpening(event.target.value)}
                />
                <TextField
                  label={split ? "Fechamento 1" : "Fechamento"}
                  type="time"
                  required
                  value={firstEnd}
                  onChange={(event) => (split ? setPauseStart : setClosing)(event.target.value)}
                />
              </div>
              {split ? (
                <>
                  {pauseStart && pauseEnd && pauseStart < pauseEnd && !hoursError && (
                    <p className={ui.pause} role="status">
                      <Coffee size={17} aria-hidden="true" />
                      Pausa das {pauseStart} às {pauseEnd}
                    </p>
                  )}
                  <div className={ui.times}>
                    <TextField
                      label="Abertura 2"
                      type="time"
                      required
                      value={pauseEnd}
                      onChange={(event) => setPauseEnd(event.target.value)}
                    />
                    <TextField
                      label="Fechamento 2"
                      type="time"
                      required
                      value={closing}
                      onChange={(event) => setClosing(event.target.value)}
                    />
                  </div>
                </>
              ) : (
                <p className={styles.hint}>
                  Para reservar o almoço, divida o expediente em dois períodos.
                </p>
              )}
              {hoursError && (
                <p className={ui.error} id="hours-error" role="alert">
                  {hoursError}
                </p>
              )}
            </fieldset>
            <details className={ui.advanced}>
              <summary>
                <span>
                  Grade e margem{" "}
                  <span className={styles.hint}>
                    Inícios a cada {interval} min ·{" "}
                    {buffer === "0" ? "Sem margem" : `Margem de ${buffer} min`}
                  </span>
                </span>
                <ChevronDown aria-hidden="true" size={18} />
              </summary>
              <TextField
                label="Intervalo da grade (minutos)"
                type="number"
                min={1}
                max={1440}
                step={1}
                required
                value={interval}
                onChange={(event) => setInterval(event.target.value)}
                hint="Define de quanto em quanto tempo um atendimento pode começar, a partir de cada abertura."
              />
              <TextField
                label="Margem adicional (minutos)"
                type="number"
                min={0}
                max={1440}
                step={1}
                required
                value={buffer}
                onChange={(event) => setBuffer(event.target.value)}
                hint="Tempo extra somado ao serviço antes de arredondar a duração para a grade."
              />
            </details>
          </fieldset>
          {success && <Alert tone="success">{success}</Alert>}
          {error && <Alert tone="error">{error}</Alert>}
          {uncertain && (
            <Alert tone="warning">
              <div className={styles.feedback}>
                <p>
                  O resultado pode ter sido salvo. Atualize e confira a equipe antes de fazer outro
                  cadastro. Não repita automaticamente.
                </p>
                <Button
                  variant="secondary"
                  disabled={checking || saving}
                  onClick={() => {
                    setUncertain(false);
                    setAttempted(false);
                    setName("");
                    setServiceIds([]);
                    setError("");
                  }}
                >
                  Já conferi a lista; encerrar esta tentativa
                </Button>
              </div>
            </Alert>
          )}
          <Button type="submit" loading={saving} disabled={uncertain}>
            {saving ? "Cadastrando…" : "Cadastrar barbeiro"}
          </Button>
        </form>
      )}
    </section>
  );
}
