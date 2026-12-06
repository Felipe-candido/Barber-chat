-- +goose Up
ALTER TABLE public.appointment_schedule_edits ALTER COLUMN actor_id DROP NOT NULL;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.guard_and_audit_appointment_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
    schedule_columns CONSTANT TEXT[] := ARRAY['service_id','service_name','duration_minutes','price_cents','professional_id','professional_name','starts_at','ends_at'];
    metadata_columns CONSTANT TEXT[] := ARRAY['schedule_editor_id','updated_at','version'];
    previous_schedule JSONB;
    new_schedule JSONB;
BEGIN
    IF OLD.status NOT IN ('scheduled','confirmed') OR OLD.starts_at<=clock_timestamp()
       OR NOT isfinite(NEW.starts_at) OR NOT isfinite(NEW.ends_at)
       OR NEW.starts_at<=clock_timestamp() OR NEW.ends_at-NEW.starts_at<make_interval(mins=>NEW.duration_minutes)
       OR NEW.version<>OLD.version+1
       OR NOT isfinite(NEW.updated_at) OR NEW.updated_at<OLD.updated_at
       OR (to_jsonb(OLD)-(schedule_columns||metadata_columns)) IS DISTINCT FROM (to_jsonb(NEW)-(schedule_columns||metadata_columns))
       OR (OLD.service_id=NEW.service_id AND ROW(OLD.service_name,OLD.duration_minutes,OLD.price_cents)
            IS DISTINCT FROM ROW(NEW.service_name,NEW.duration_minutes,NEW.price_cents))
       OR (OLD.professional_id=NEW.professional_id AND OLD.professional_name IS DISTINCT FROM NEW.professional_name)
       OR (NEW.schedule_editor_id IS NULL AND ROW(OLD.service_id,OLD.professional_id) IS DISTINCT FROM ROW(NEW.service_id,NEW.professional_id))
       OR (NEW.schedule_editor_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.shop_memberships m JOIN public.users u ON u.id=m.user_id AND u.active
          WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.schedule_editor_id AND m.active
            AND (m.role='owner' OR (m.role='barber' AND m.professional_id=OLD.professional_id AND m.professional_id=NEW.professional_id))
       )) THEN
        RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='appointment_schedule_edit', MESSAGE='invalid appointment schedule edit';
    END IF;
    SELECT jsonb_object_agg(k,to_jsonb(OLD)->k),jsonb_object_agg(k,to_jsonb(NEW)->k)
      INTO previous_schedule,new_schedule FROM unnest(schedule_columns) AS keys(k);
    IF previous_schedule=new_schedule THEN
        RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='appointment_schedule_edit', MESSAGE='schedule did not change';
    END IF;
    INSERT INTO public.appointment_schedule_edits(shop_id,appointment_id,version,actor_id,previous_schedule,new_schedule,occurred_at)
    VALUES(NEW.shop_id,NEW.id,NEW.version,NEW.schedule_editor_id,previous_schedule,new_schedule,NEW.updated_at);
    RETURN NEW;
END $$;
-- +goose StatementEnd

-- +goose Down
ALTER TABLE public.appointment_schedule_edits ALTER COLUMN actor_id SET NOT NULL;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.guard_and_audit_appointment_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
    schedule_columns CONSTANT TEXT[] := ARRAY['service_id','service_name','duration_minutes','price_cents','professional_id','professional_name','starts_at','ends_at'];
    metadata_columns CONSTANT TEXT[] := ARRAY['schedule_editor_id','updated_at','version'];
    previous_schedule JSONB;
    new_schedule JSONB;
BEGIN
    IF OLD.status NOT IN ('scheduled','confirmed') OR OLD.starts_at<=clock_timestamp()
       OR NOT isfinite(NEW.starts_at) OR NOT isfinite(NEW.ends_at)
       OR NEW.starts_at<=clock_timestamp() OR NEW.ends_at-NEW.starts_at<make_interval(mins=>NEW.duration_minutes)
       OR NEW.version<>OLD.version+1 OR NEW.schedule_editor_id IS NULL
       OR NOT isfinite(NEW.updated_at) OR NEW.updated_at<OLD.updated_at
       OR (to_jsonb(OLD)-(schedule_columns||metadata_columns)) IS DISTINCT FROM (to_jsonb(NEW)-(schedule_columns||metadata_columns))
       OR (OLD.service_id=NEW.service_id AND ROW(OLD.service_name,OLD.duration_minutes,OLD.price_cents)
            IS DISTINCT FROM ROW(NEW.service_name,NEW.duration_minutes,NEW.price_cents))
       OR (OLD.professional_id=NEW.professional_id AND OLD.professional_name IS DISTINCT FROM NEW.professional_name)
       OR NOT EXISTS (
          SELECT 1 FROM public.shop_memberships m JOIN public.users u ON u.id=m.user_id AND u.active
          WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.schedule_editor_id AND m.active
            AND (m.role='owner' OR (m.role='barber' AND m.professional_id=OLD.professional_id AND m.professional_id=NEW.professional_id))
       ) THEN
        RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='appointment_schedule_edit', MESSAGE='invalid appointment schedule edit';
    END IF;
    SELECT jsonb_object_agg(k,to_jsonb(OLD)->k),jsonb_object_agg(k,to_jsonb(NEW)->k)
      INTO previous_schedule,new_schedule FROM unnest(schedule_columns) AS keys(k);
    IF previous_schedule=new_schedule THEN
        RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='appointment_schedule_edit', MESSAGE='schedule did not change';
    END IF;
    INSERT INTO public.appointment_schedule_edits(shop_id,appointment_id,version,actor_id,previous_schedule,new_schedule,occurred_at)
    VALUES(NEW.shop_id,NEW.id,NEW.version,NEW.schedule_editor_id,previous_schedule,new_schedule,NEW.updated_at);
    RETURN NEW;
END $$;
-- +goose StatementEnd
