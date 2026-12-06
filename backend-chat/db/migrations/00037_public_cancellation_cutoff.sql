-- +goose Up
ALTER TABLE public.shop_appointment_completion_settings
ADD COLUMN cancellation_hours INTEGER NOT NULL DEFAULT 0 CHECK (cancellation_hours BETWEEN 0 AND 168);
-- +goose Down
ALTER TABLE public.shop_appointment_completion_settings DROP COLUMN cancellation_hours;
