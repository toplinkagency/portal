BEGIN;
CREATE SCHEMA tla_sponsors;
REVOKE ALL ON SCHEMA tla_sponsors FROM PUBLIC, anon, authenticated;
ALTER TABLE public.events ADD COLUMN sponsor_mode text NOT NULL DEFAULT 'single'
  CHECK (sponsor_mode IN ('none','single','multiple'));
CREATE TABLE tla_sponsors.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name <> '' AND name=btrim(regexp_replace(name,'[[:space:]]+',' ','g')) AND name !~ '[[:cntrl:]]'),
  display_order integer NOT NULL CHECK(display_order>=0),
  is_open boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id,id)
);
CREATE UNIQUE INDEX sponsor_event_name ON tla_sponsors.members(event_id,lower(name)) WHERE id<>event_id;
ALTER TABLE tla_sponsors.members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tla_sponsors.members FROM PUBLIC,anon,authenticated;

-- The event UUID identifies the original generic Sponsor without updating archived bookings.
CREATE FUNCTION tla_sponsors.seed_single() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  INSERT INTO tla_sponsors.members(id,event_id,name,display_order) VALUES(NEW.id,NEW.id,'Sponsor',0);
  RETURN NEW;
END $$;
CREATE TRIGGER tla_sponsor_default AFTER INSERT ON public.events FOR EACH ROW EXECUTE FUNCTION tla_sponsors.seed_single();
INSERT INTO tla_sponsors.members(id,event_id,name,display_order) SELECT id,id,'Sponsor',0 FROM public.events;
ALTER TABLE public.event_slots ADD COLUMN sponsor_id uuid REFERENCES tla_sponsors.members(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.registrations ADD COLUMN sponsor_id uuid,
  ADD FOREIGN KEY (event_id,sponsor_id) REFERENCES tla_sponsors.members(event_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE public.event_waitlist ADD COLUMN sponsor_id uuid,
  ADD FOREIGN KEY (event_id,sponsor_id) REFERENCES tla_sponsors.members(event_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tla_automation.operations ADD COLUMN sponsor_id uuid,
  ADD FOREIGN KEY (event_id,sponsor_id) REFERENCES tla_sponsors.members(event_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX sponsor_slots_by_group ON public.event_slots(round_id,sponsor_id,position) WHERE sponsor_id IS NOT NULL;
CREATE INDEX sponsor_registration_history ON public.registrations(event_id,sponsor_id) WHERE sponsor_id IS NOT NULL;
CREATE INDEX sponsor_waitlist_history ON public.event_waitlist(event_id,sponsor_id) WHERE sponsor_id IS NOT NULL;

CREATE FUNCTION tla_sponsors.verify_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE eid uuid; kind text; mode text; slot_sponsor uuid;
BEGIN
  IF TG_TABLE_NAME='event_slots' THEN
    SELECT r.event_id INTO STRICT eid FROM public.event_rounds r WHERE r.id=NEW.round_id;
    kind:=NEW.category;
    IF TG_OP='UPDATE' AND OLD.category='sponsor' AND kind='public' THEN
      NEW.sponsor_id:=NULL;
      IF OLD.sponsor_id IS NOT NULL THEN
        INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
        VALUES(eid,auth.uid(),'sponsor_slot_released','slot',OLD.id,jsonb_build_object('sponsor_id',OLD.sponsor_id,'round_id',OLD.round_id));
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME='registrations' THEN
    eid:=NEW.event_id; kind:=NEW.category;
  ELSE
    eid:=NEW.event_id; kind:=NEW.declared_category;
  END IF;
  SELECT e.sponsor_mode INTO STRICT mode FROM public.events e WHERE e.id=eid FOR SHARE;
  IF kind='sponsor' THEN
    IF mode='none' OR (mode='multiple' AND (NEW.sponsor_id IS NULL OR NEW.sponsor_id=eid))
       OR (mode='single' AND NEW.sponsor_id IS NOT NULL AND NEW.sponsor_id<>eid)
       OR (NEW.sponsor_id IS NOT NULL AND NOT EXISTS(SELECT FROM tla_sponsors.members m WHERE m.event_id=eid AND m.id=NEW.sponsor_id)) THEN
      RAISE EXCEPTION 'Selecione um patrocinador deste evento' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME='registrations' THEN
      IF NEW.status IN ('confirmed','pending') THEN
        SELECT s.sponsor_id INTO STRICT slot_sponsor FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
        WHERE s.id=NEW.slot_id AND r.id=NEW.round_id AND r.event_id=eid AND s.category='sponsor';
        IF coalesce(slot_sponsor,eid)<>coalesce(NEW.sponsor_id,eid) THEN
          RAISE EXCEPTION 'A vaga pertence a outro patrocinador' USING ERRCODE='23514';
        END IF;
      END IF;
    END IF;
  ELSIF NEW.sponsor_id IS NOT NULL THEN
    RAISE EXCEPTION 'O patrocinador exige a categoria Sponsor' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sponsor_slot_scope BEFORE INSERT OR UPDATE OF category,round_id,sponsor_id ON public.event_slots
  FOR EACH ROW EXECUTE FUNCTION tla_sponsors.verify_scope();
CREATE TRIGGER sponsor_registration_scope BEFORE INSERT OR UPDATE OF event_id,round_id,slot_id,category,sponsor_id,status ON public.registrations
  FOR EACH ROW EXECUTE FUNCTION tla_sponsors.verify_scope();
CREATE TRIGGER sponsor_waitlist_scope BEFORE INSERT OR UPDATE OF event_id,declared_category,sponsor_id ON public.event_waitlist
  FOR EACH ROW EXECUTE FUNCTION tla_sponsors.verify_scope();

CREATE FUNCTION public.tla_sponsor_config(p_event_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE insufficient_privilege; END IF;
  RETURN (SELECT jsonb_build_object('mode',e.sponsor_mode,
    'members',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'is_open',is_open) ORDER BY display_order,id) FROM tla_sponsors.members WHERE event_id=e.id AND id<>e.id),'[]'),
    'slots',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'round_id',r.id,'group',r.round_number,'position',s.position,'sponsor_id',s.sponsor_id) ORDER BY r.round_number,s.position) FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE r.event_id=e.id AND s.category='sponsor'),'[]'),
    'registrations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',participant_name,'slot_id',slot_id,'status',status,'sponsor_id',sponsor_id)) FROM public.registrations WHERE event_id=e.id AND category='sponsor'),'[]'),
    'waiting',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',participant_name,'position',position,'sponsor_id',sponsor_id) ORDER BY position) FROM public.event_waitlist WHERE event_id=e.id AND declared_category='sponsor'),'[]'))
  FROM public.events e WHERE e.id=p_event_id);
END $$;

CREATE FUNCTION public.tla_set_sponsor_config(p_event_id uuid,p_mode text,p_members jsonb,p_assignments jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ev public.events; member record; seat record; booking record; waiter record; dest uuid; selected uuid[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.tla_can_manage_event(p_event_id) THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT ev FROM public.events WHERE id=p_event_id FOR UPDATE;
  IF ev.archived_at IS NOT NULL OR ev.status='completed' THEN RAISE EXCEPTION 'Evento concluído ou arquivado'; END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('none','single','multiple') OR jsonb_typeof(p_members) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_assignments) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Configuração inválida'; END IF;
  IF (p_mode='multiple' AND jsonb_array_length(p_members)<2) OR (p_mode<>'multiple' AND jsonb_array_length(p_members)<>0) THEN
    RAISE EXCEPTION 'Indique pelo menos dois patrocinadores no modo múltiplo'; END IF;
  IF p_mode<>'multiple' AND (p_mode='none' OR ev.sponsor_mode='multiple') AND (
    EXISTS(SELECT FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id WHERE r.event_id=ev.id AND s.category='sponsor') OR
    EXISTS(SELECT FROM public.registrations WHERE event_id=ev.id AND category='sponsor') OR
    EXISTS(SELECT FROM public.event_waitlist WHERE event_id=ev.id AND declared_category='sponsor') OR
    EXISTS(SELECT FROM tla_automation.operations WHERE event_id=ev.id AND category='sponsor' AND state='scheduled')
  ) THEN RAISE EXCEPTION 'Resolva as vagas, inscrições, fila e agendamentos Sponsor antes de mudar de modalidade'; END IF;
  selected:=ARRAY(SELECT (value->>'id')::uuid FROM jsonb_array_elements(p_members));
  IF EXISTS(SELECT v FROM unnest(selected) t(v) GROUP BY v HAVING count(*)>1 OR v IS NULL OR v=p_event_id)
    OR EXISTS(SELECT FROM tla_sponsors.members WHERE id=ANY(selected) AND event_id<>p_event_id) THEN RAISE EXCEPTION 'Patrocinador inválido ou duplicado'; END IF;
  FOR member IN SELECT value,ordinality FROM jsonb_array_elements(p_members) WITH ORDINALITY LOOP
    INSERT INTO tla_sponsors.members(id,event_id,name,display_order)
      VALUES((member.value->>'id')::uuid,ev.id,btrim(regexp_replace(member.value->>'name','[[:space:]]+',' ','g')),member.ordinality)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,display_order=excluded.display_order,updated_at=now()
      WHERE tla_sponsors.members.event_id=excluded.event_id;
  END LOOP;
  UPDATE public.events SET sponsor_mode=p_mode WHERE id=ev.id;
  IF p_mode='multiple' THEN
    FOR seat IN SELECT s.id,s.sponsor_id FROM public.event_slots s JOIN public.event_rounds r ON r.id=s.round_id
      WHERE r.event_id=ev.id AND s.category='sponsor' ORDER BY r.id,s.position FOR UPDATE OF s LOOP
      dest:=coalesce((p_assignments#>>ARRAY['slots',seat.id::text])::uuid,seat.sponsor_id);
      IF dest IS NULL OR NOT dest=ANY(selected) THEN RAISE EXCEPTION 'Atribua cada vaga a um patrocinador'; END IF;
      IF seat.sponsor_id IS DISTINCT FROM dest THEN
        IF ev.sponsor_mode='multiple' AND EXISTS(SELECT FROM public.registrations WHERE slot_id=seat.id AND status IN ('pending','confirmed'))
        THEN RAISE EXCEPTION 'Transfira a inscrição antes de alterar uma vaga ocupada'; END IF;
        UPDATE public.event_slots SET sponsor_id=dest WHERE id=seat.id;
      END IF;
    END LOOP;
    FOR booking IN SELECT * FROM public.registrations WHERE event_id=ev.id AND category='sponsor' FOR UPDATE LOOP
      dest:=coalesce((p_assignments#>>ARRAY['registrations',booking.id::text])::uuid,booking.sponsor_id);
      IF dest IS NULL OR NOT dest=ANY(selected) THEN RAISE EXCEPTION 'Indique o patrocinador de cada inscrição existente'; END IF;
      IF booking.sponsor_id IS DISTINCT FROM dest THEN UPDATE public.registrations SET sponsor_id=dest WHERE id=booking.id; END IF;
    END LOOP;
    FOR waiter IN SELECT * FROM public.event_waitlist WHERE event_id=ev.id AND declared_category='sponsor' FOR UPDATE LOOP
      dest:=coalesce((p_assignments#>>ARRAY['waiting',waiter.id::text])::uuid,waiter.sponsor_id);
      IF dest IS NULL OR NOT dest=ANY(selected) THEN RAISE EXCEPTION 'Indique o patrocinador de cada entrada na fila'; END IF;
      IF waiter.sponsor_id IS DISTINCT FROM dest THEN UPDATE public.event_waitlist SET sponsor_id=dest WHERE id=waiter.id; END IF;
    END LOOP;
  END IF;
  IF EXISTS(SELECT FROM public.audit_logs a JOIN tla_sponsors.members m ON m.event_id=a.event_id
    AND a.details->>'sponsor_id'=m.id::text WHERE m.event_id=ev.id AND m.id<>ev.id AND NOT m.id=ANY(selected))
    THEN RAISE EXCEPTION 'O histórico do patrocinador deve ser preservado'; END IF;
  DELETE FROM tla_sponsors.members WHERE event_id=ev.id AND id<>ev.id AND NOT id=ANY(selected);
  INSERT INTO public.audit_logs(event_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(ev.id,auth.uid(),'sponsor_configuration_changed','event',ev.id,
      jsonb_build_object('mode',p_mode,'members',p_members,'assignments',p_assignments));
END $$;
REVOKE ALL ON FUNCTION public.tla_sponsor_config(uuid), public.tla_set_sponsor_config(uuid,text,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tla_sponsor_config(uuid), public.tla_set_sponsor_config(uuid,text,jsonb,jsonb) TO authenticated;
COMMIT;

