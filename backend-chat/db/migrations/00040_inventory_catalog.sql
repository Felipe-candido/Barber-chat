-- +goose Up
ALTER TABLE public.products
ADD COLUMN sku VARCHAR(80) NOT NULL DEFAULT '',
ADD COLUMN barcode VARCHAR(40) NOT NULL DEFAULT '',
ADD COLUMN supplier VARCHAR(150) NOT NULL DEFAULT '',
ADD COLUMN cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (cost_cents BETWEEN 0 AND 9007199254740991);
CREATE UNIQUE INDEX products_shop_sku ON public.products(shop_id,lower(sku)) WHERE sku<>'';
CREATE UNIQUE INDEX products_shop_barcode ON public.products(shop_id,barcode) WHERE barcode<>'';
ALTER TABLE public.product_stock_movements DROP CONSTRAINT stock_movement_kind, DROP CONSTRAINT stock_movement_sign,
ADD CONSTRAINT stock_movement_kind CHECK(kind IN ('opening','receipt','adjustment','sale','sale_reversal','loss','internal_use','count')),
ADD CONSTRAINT stock_movement_sign CHECK(kind IN('adjustment','count') OR
    (kind IN('opening','receipt','sale_reversal') AND quantity_delta>0) OR
    (kind IN('sale','loss','internal_use') AND quantity_delta<0));

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM public.products WHERE sku<>'' OR barcode<>'' OR supplier<>'' OR cost_cents<>0)
 OR EXISTS(SELECT FROM public.product_stock_movements WHERE kind IN('loss','internal_use','count')) THEN
   RAISE EXCEPTION 'Cannot remove recorded inventory data';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE public.product_stock_movements DROP CONSTRAINT stock_movement_kind, DROP CONSTRAINT stock_movement_sign,
ADD CONSTRAINT stock_movement_kind CHECK(kind IN ('opening','receipt','adjustment','sale','sale_reversal')),
ADD CONSTRAINT stock_movement_sign CHECK(kind='adjustment' OR
   (kind IN('opening','receipt','sale_reversal') AND quantity_delta>0) OR (kind='sale' AND quantity_delta<0));
DROP INDEX public.products_shop_sku,public.products_shop_barcode;
ALTER TABLE public.products DROP COLUMN sku,DROP COLUMN barcode,DROP COLUMN supplier,DROP COLUMN cost_cents;
