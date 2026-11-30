-- Área do cliente (portal /cliente): aparência própria, editada em Vitrine e site.
-- Fica em clinic_profiles.public_showcase->'clientApp' = { theme, services[] }:
--   theme    ''  = a mesma cor do site; senão uma das paletas do portal (inclui cores que o site
--            ainda não tem, como salmão e rosa-bebê);
--   services até 6 serviços ativos mostrados primeiro na tela inicial (vazio = sorteio por categoria).
-- O editor do site (set_public_showcase) faz merge por chave de topo e não envia clientApp, então
-- as duas telas não se sobrescrevem.

CREATE FUNCTION luminix.set_client_app_appearance(p_clinic uuid, p_theme text, p_services jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  IF p_theme IS NULL OR p_theme NOT IN ('', 'rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul', 'salmao', 'coral', 'blush', 'pink', 'lilas', 'nude', 'terracota', 'vinho', 'turquesa', 'oliva')
    OR jsonb_typeof(p_services) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_services) > 6
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_services) x(item)
      WHERE jsonb_typeof(x.item) <> 'string'
        OR x.item #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  THEN
    RAISE EXCEPTION 'Invalid client app appearance' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(DISTINCT x.id) FROM jsonb_array_elements_text(p_services) x(id))
      <> jsonb_array_length(p_services)
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_services) x(id)
      WHERE NOT EXISTS (SELECT 1 FROM luminix.services s
        WHERE s.clinic_id = p_clinic AND s.id = x.id::uuid AND s.status = 'active'))
  THEN
    RAISE EXCEPTION 'Invalid client app services' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.clinic_profiles
    SET public_showcase = public_showcase
        || jsonb_build_object('clientApp', jsonb_build_object('theme', p_theme, 'services', p_services)),
      updated_at = now()
    WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile unavailable' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_client_app_appearance(uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_client_app_appearance(uuid, text, jsonb) TO luminix_api;

-- A projeção pública passa a levar clientApp (o portal aplica a cor e a ordem dos serviços).
CREATE OR REPLACE FUNCTION luminix.public_clinic_projection(p_clinic uuid, p_preview boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'slug', c.slug,
    'code', c.share_code,
    'name', coalesce(nullif(btrim(p.public_showcase->>'title'), ''), c.name),
    'theme', coalesce(nullif(p.public_showcase->>'theme', ''), s.theme),
    'heroCategory', coalesce(nullif(p.public_showcase->>'heroCategory', ''),
      CASE WHEN p.public_showcase->>'style' = 'hair-salon' AND NOT (p.public_showcase ? 'heroCategory')
        THEN 'cabelo' END, p.initial_public_hero),
    'foundedYear', CASE WHEN p_preview OR NOT coalesce(p.public_showcase->'hidden', '[]'::jsonb) ? 'foundedYear'
      THEN p.founded_year END,
    'logoKey', logo.large_object_key,
    'subtitle', p.public_showcase->>'subtitle',
    'style', p.public_showcase->>'style',
    'hidden', coalesce(p.public_showcase->'hidden', '[]'::jsonb),
    'clientApp', coalesce(p.public_showcase->'clientApp', '{}'::jsonb),
    'galleryKeys', coalesce((SELECT jsonb_agg(m.large_object_key ORDER BY g.position)
      FROM jsonb_array_elements_text(coalesce(p.public_showcase->'gallery', '[]'::jsonb)) WITH ORDINALITY g(id, position)
      JOIN luminix.media_assets m ON m.clinic_id = c.id AND m.id = g.id::uuid
        AND m.kind = 'public_photo' AND m.status = 'ready'), '[]'::jsonb),
    'featured', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'serviceId', svc.id, 'photoKey', m.large_object_key) ORDER BY f.position)
      FROM jsonb_array_elements(coalesce(p.public_showcase->'featured', '[]'::jsonb)) WITH ORDINALITY f(item, position)
      JOIN luminix.services svc ON svc.clinic_id = c.id AND svc.id = (f.item->>'serviceId')::uuid AND svc.status = 'active'
      LEFT JOIN luminix.media_assets m ON m.clinic_id = c.id AND m.id = (f.item->>'assetId')::uuid
        AND m.kind = 'public_photo' AND m.status = 'ready'), '[]'::jsonb),
    'servicePhotos', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'serviceId', svc.id, 'photoKey', m.large_object_key))
      FROM jsonb_array_elements(p.public_showcase->'servicePhotos') f(item)
      JOIN luminix.services svc ON svc.clinic_id = c.id AND svc.id = (f.item->>'serviceId')::uuid AND svc.status = 'active'
      JOIN luminix.media_assets m ON m.clinic_id = c.id AND m.id = (f.item->>'assetId')::uuid
        AND m.kind = 'public_photo' AND m.status = 'ready'), '[]'::jsonb),
    'whatsapp', CASE WHEN p_preview OR p.public_contacts THEN p.whatsapp_phone END,
    'instagram', CASE WHEN p_preview OR p.public_contacts THEN p.instagram END,
    'facebook', CASE WHEN p_preview OR p.public_contacts THEN p.facebook END,
    'website', CASE WHEN p_preview OR p.public_contacts THEN p.website END,
    'location', CASE WHEN (p_preview OR p.public_address) AND l.id IS NOT NULL THEN jsonb_build_object(
      'line', l.address_line, 'number', l.address_number, 'district', l.district,
      'city', l.city, 'state', l.state, 'postalCode', l.postal_code) END,
    'hours', CASE WHEN NOT p_preview AND coalesce(p.public_showcase->'hidden', '[]'::jsonb) ? 'hours'
      THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('weekday', w.weekday,
      'available', w.is_available, 'periods', w.periods) ORDER BY w.weekday)
      FROM luminix.weekly_availability w WHERE w.clinic_id = c.id), '[]'::jsonb) END,
    'services', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', svc.id, 'name', svc.name, 'category', coalesce(svc.category, 'Cuidados'),
      'description', svc.description, 'priceCents', svc.price_cents, 'priceType', svc.price_type,
      'durationMinutes', svc.duration_minutes, 'bookingMode', svc.booking_mode,
      'rentalDates', luminix.service_rental_days(c.id, svc.id, luminix.clinic_today(),
        luminix.clinic_today() + coalesce((SELECT bp.booking_window_days FROM luminix.booking_policies bp WHERE bp.clinic_id = c.id),60)),
      'promoPercent', promo.percent, 'promoEndsOn', promo.ends_on,
      'promoPriceCents', promo.price_cents
    ) ORDER BY svc.category, svc.name, svc.id) FROM luminix.services svc
      LEFT JOIN LATERAL (SELECT sp.percent, sp.ends_on, sp.price_cents
        FROM luminix.service_promotion(c.id, svc.id, luminix.clinic_today()) sp
        WHERE sp.show_on_site) promo ON true
      WHERE svc.clinic_id = c.id AND svc.status = 'active'), '[]'::jsonb)
  )
  FROM luminix.clinics c
  JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
  JOIN luminix.clinic_settings s ON s.clinic_id = c.id
  LEFT JOIN luminix.locations l ON l.clinic_id = c.id AND l.is_primary
  LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id AND logo.id = p.logo_asset_id
    AND logo.status = 'ready' AND logo.kind = 'clinic_logo'
  WHERE c.id = p_clinic
$$;
