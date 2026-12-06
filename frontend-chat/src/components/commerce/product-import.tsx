"use client";
import { useState } from "react";
import { importProducts, type ShopRequest } from "@/lib/api/products";
import { useCommerceCommand } from "@/hooks/use-commerce-command";
import { Alert, Button, Modal, TextField, TextareaField } from "../ui";
import { CommandFeedback } from "./shared";
import styles from "./commerce.module.css";

const header = "nome;preco;quantidade;minimo;sku;codigo_de_barras;fornecedor;custo";
function isImportBody(value: unknown): value is { csv: string } {
  const body = value as { csv?: unknown };
  return !!body && typeof body.csv === "string" && body.csv.length <= 64000 && !!body.csv.trim();
}
export function ProductImport({
  scope,
  onClose,
  onSaved,
}: {
  scope: ShopRequest;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [csv, setCSV] = useState(""),
    [error, setError] = useState(""),
    [imported, setImported] = useState(0);
  const command = useCommerceCommand(scope, "product:import", isImportBody, (body, key, signal) =>
    importProducts(scope, body, key, signal),
  );
  async function save(retry = false) {
    setError("");
    if (!retry && !isImportBody({ csv })) {
      setError("Escolha um CSV com até 100 produtos.");
      return;
    }
    const result = await command.submit(retry ? undefined : { csv });
    if (result) {
      setImported(result.imported);
      onSaved();
    }
  }
  return (
    <Modal
      open
      title="Importar produtos"
      onClose={() => {
        if (!command.busy) onClose();
      }}
    >
      {imported > 0 ? (
        <Alert tone="success">{imported} produtos importados.</Alert>
      ) : (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!command.locked) void save();
          }}
        >
          <p>Use até 100 linhas por arquivo. O preço e o custo estão em reais.</p>
          <TextField
            label="Arquivo CSV"
            type="file"
            accept=".csv,text/csv"
            disabled={command.locked}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 64000) {
                setError("Escolha um arquivo de até 64 KB.");
                return;
              }
              void file
                .text()
                .then(setCSV)
                .catch(() => setError("Não foi possível ler o arquivo."));
            }}
          />
          <TextareaField
            label="Conteúdo do CSV"
            rows={5}
            maxLength={64000}
            placeholder={header}
            disabled={command.locked}
            value={command.attempt?.csv ?? csv}
            onChange={(e) => setCSV(e.target.value)}
          />
          <p className={styles.muted}>Cabeçalho {header}</p>
          {error && <Alert tone="error">{error}</Alert>}
          <CommandFeedback command={command} onRetry={() => void save(true)} />
          <Button type="submit" disabled={command.locked || !csv.trim()} loading={command.busy}>
            Importar produtos
          </Button>
        </form>
      )}
    </Modal>
  );
}
