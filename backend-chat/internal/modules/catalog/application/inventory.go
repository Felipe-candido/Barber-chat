package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"

	"github.com/Felipe-candido/Barber-chat/internal/modules/catalog/domain"
)

var errStockCountMatches = errors.New("count equals current balance")
var ErrProductCodeInUse = errors.New("product SKU or barcode already in use")

func optionalInventory(value domain.ProductInventory) *domain.ProductInventory {
	if value == (domain.ProductInventory{}) {
		return nil
	}
	return &value
}

type productBatchTx struct{ ProductTx }

func (tx productBatchTx) WithinProductTx(ctx context.Context, f func(context.Context, ProductTx) error) error {
	return f(ctx, tx.ProductTx)
}

func (uc *ProductCommands) Import(ctx context.Context, scope ProductScope, key string, rows []CreateProductInput) ([]ProductMutationOutput, error) {
	raw, err := hex.DecodeString(key)
	if err != nil || len(raw) != 32 || hex.EncodeToString(raw) != key || len(rows) < 1 || len(rows) > 100 {
		return nil, domain.ErrInvalidProduct
	}
	data, err := json.Marshal(rows)
	if err != nil {
		return nil, err
	}
	fingerprint := sha256.Sum256(data)
	out := make([]ProductMutationOutput, 0, len(rows))
	err = uc.tx.WithinProductTx(ctx, func(ctx context.Context, tx ProductTx) error {
		commands := NewProductCommands(productBatchTx{tx}, uc.now)
		for i, row := range rows {
			child := sha256.Sum256([]byte("product-import:" + key + ":" + strconv.Itoa(i)))
			row.Scope = scope
			row.IdempotencyKey = hex.EncodeToString(child[:])
			row.BatchFingerprint = hex.EncodeToString(fingerprint[:])
			result, err := commands.Create(ctx, row)
			if err != nil {
				return err
			}
			out = append(out, result)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
