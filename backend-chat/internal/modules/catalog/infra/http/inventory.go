package http

import (
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/Felipe-candido/Barber-chat/internal/httpapi/response"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/catalog/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/catalog/domain"
)

const productImportHeader = "nome;preco;quantidade;minimo;sku;codigo_de_barras;fornecedor;custo"

var csvMoney = regexp.MustCompile(`^\d{1,14}([,.]\d{1,2})?$`)

func parseInventoryPrice(s string) (int64, error) {
	if !csvMoney.MatchString(s) {
		return 0, domain.ErrInvalidProduct
	}
	whole, frac, _ := strings.Cut(strings.Replace(s, ",", ".", 1), ".")
	return strconv.ParseInt(whole+(frac + "00")[:2], 10, 64)
}
func readProductImport(raw string) ([]app.CreateProductInput, error) {
	reader := csv.NewReader(strings.NewReader(strings.TrimPrefix(raw, "\uFEFF")))
	reader.Comma = ';'
	reader.FieldsPerRecord = 8
	first, err := reader.Read()
	if err != nil || strings.Join(first, ";") != productImportHeader {
		return nil, fmt.Errorf("Use o cabeçalho %s.", productImportHeader)
	}
	var rows []app.CreateProductInput
	for line := 2; ; line++ {
		values, err := reader.Read()
		if err == io.EOF {
			break
		}
		if len(rows) == 100 {
			return nil, fmt.Errorf("Importe até 100 produtos por arquivo.")
		}
		if err != nil {
			return nil, fmt.Errorf("Confira as colunas na linha %d.", line)
		}
		for i := range values {
			values[i] = strings.TrimSpace(values[i])
		}
		price, e1 := parseInventoryPrice(values[1])
		qty, e2 := strconv.ParseInt(values[2], 10, 32)
		min, e3 := strconv.ParseInt(values[3], 10, 32)
		var cost int64
		var e4 error
		if values[7] != "" {
			cost, e4 = parseInventoryPrice(values[7])
		}
		if values[0] == "" || price <= 0 || qty < 0 || min < 0 || e1 != nil || e2 != nil || e3 != nil || e4 != nil {
			return nil, fmt.Errorf("Confira nome, preço, quantidade, mínimo e custo na linha %d.", line)
		}
		rows = append(rows, app.CreateProductInput{Name: values[0], PriceCents: price, InitialQuantity: qty, MinimumQuantity: min,
			Inventory: domain.ProductInventory{SKU: values[4], Barcode: values[5], Supplier: values[6], CostCents: cost}})
	}
	if len(rows) == 0 {
		return nil, fmt.Errorf("Inclua pelo menos um produto.")
	}
	return rows, nil
}
func (h *ProductHandler) Import(w http.ResponseWriter, r *http.Request) {
	scope, ok := productRequestScope(w, r)
	if !ok {
		return
	}
	var body *struct {
		CSV string `json:"csv"`
	}
	if !decodeProductJSON(w, r, &body, 128<<10) {
		return
	}
	if body == nil {
		response.Error(w, 400, "invalid_body", "CSV required")
		return
	}
	rows, err := readProductImport(body.CSV)
	if err != nil {
		response.Error(w, 422, "invalid_product_csv", err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	out, err := h.commands.Import(ctx, scope, r.Header.Get("Idempotency-Key"), rows)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	response.JSON(w, 200, struct {
		Imported int `json:"imported"`
	}{len(out)})
}
