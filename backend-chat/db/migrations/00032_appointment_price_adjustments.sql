-- +goose Up
CREATE TABLE public.appointment_price_adjustments (
    shop_id UUID NOT NULL,
    appointment_id UUID NOT NULL,
    version BIGINT NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
    price_cents BIGINT NOT NULL CHECK (price_cents BETWEEN 0 AND 9007199254740991),
    actor_id UUID NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(occurred_at)),
    PRIMARY KEY (shop_id, appointment_id, version),
    FOREIGN KEY (shop_id, appointment_id) REFERENCES public.appointments(shop_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (actor_id, shop_id) REFERENCES public.shop_memberships(user_id, shop_id) ON DELETE RESTRICT
);

CREATE TRIGGER appointment_price_adjustments_immutable
BEFORE UPDATE OR DELETE ON public.appointment_price_adjustments
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_event();

ALTER TABLE public.appointment_price_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_price_adjustments FROM PUBLIC;
-- +goose StatementBegin
DO $$ DECLARE browser_role TEXT; BEGIN
    FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON public.appointment_price_adjustments FROM %I', browser_role);
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.appointment_price_adjustments) THEN
        RAISE EXCEPTION 'Cannot remove existing appointment price adjustments';
    END IF;
END $$;
-- +goose StatementEnd
DROP TABLE public.appointment_price_adjustments;
