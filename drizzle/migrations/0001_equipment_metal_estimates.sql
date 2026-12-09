CREATE TABLE public.equipment_metal_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES public.operators(id),
  batch_id uuid REFERENCES public.batches(id),
  event_id uuid REFERENCES public.disposal_events(id),
  saved_by uuid NOT NULL,
  equipment text NOT NULL,
  category text,
  identification_confidence text NOT NULL,
  composition_confidence text NOT NULL,
  model text NOT NULL,
  source_id text NOT NULL,
  source_sha256 text NOT NULL,
  source_version text NOT NULL,
  estimate jsonb NOT NULL,
  generated_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT estimate_target CHECK (batch_id IS NOT NULL OR event_id IS NOT NULL)
);
CREATE INDEX eme_operator_idx ON public.equipment_metal_estimates(operator_id);
CREATE INDEX eme_batch_idx ON public.equipment_metal_estimates(batch_id);
CREATE INDEX eme_event_idx ON public.equipment_metal_estimates(event_id);
GRANT SELECT, INSERT ON public.equipment_metal_estimates TO authenticated;
GRANT ALL ON public.equipment_metal_estimates TO service_role;
ALTER TABLE public.equipment_metal_estimates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Operators view own estimates" ON public.equipment_metal_estimates FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.operators o WHERE o.id = operator_id AND o.user_id = auth.uid()));
CREATE POLICY "Validators view all estimates" ON public.equipment_metal_estimates FOR SELECT TO authenticated
  USING (public.is_validator(auth.uid()));
CREATE POLICY "Operators save estimates on own items" ON public.equipment_metal_estimates FOR INSERT TO authenticated
  WITH CHECK (
    saved_by = auth.uid()
    AND EXISTS (SELECT 1 FROM public.operators o WHERE o.id = operator_id AND o.user_id = auth.uid())
    AND (batch_id IS NULL OR EXISTS (SELECT 1 FROM public.batches b WHERE b.id = batch_id AND b.operator_id = equipment_metal_estimates.operator_id))
    AND (event_id IS NULL OR EXISTS (SELECT 1 FROM public.disposal_events e WHERE e.id = event_id AND e.operator_id = equipment_metal_estimates.operator_id))
  );