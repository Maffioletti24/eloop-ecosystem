DROP POLICY IF EXISTS "token_supply readable by authenticated" ON public.token_supply;
CREATE POLICY "token_supply readable by wallet roles" ON public.token_supply
  FOR SELECT TO authenticated
  USING (public.current_user_role() IN ('donor_pf','donor_pj','buyer','admin'));

DROP POLICY IF EXISTS "blog-covers public read" ON storage.objects;
CREATE POLICY "blog-covers admin read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'blog-covers' AND public.user_has_role(auth.uid(), 'admin'::public.user_role));