-- Site do espaço: seção de pacotes (até 12 ativos, só com serviços ativos) e até 6 serviços
-- em destaque. A posição da seção de pacotes fica em public_showcase.layout.packages.

CREATE OR REPLACE FUNCTION luminix.set_public_showcase(p_clinic uuid, p_showcase jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  IF NOT EXISTS (SELECT 1 FROM luminix.clinics WHERE id = p_clinic AND status = 'active')
    OR jsonb_typeof(p_showcase) IS DISTINCT FROM 'object'
    OR coalesce(p_showcase->>'style', '') NOT IN ('classic', 'hair-salon', 'standard', 'links')
    OR jsonb_typeof(p_showcase->'subtitle') IS DISTINCT FROM 'string'
    OR length(p_showcase->>'subtitle') > 120
    OR (p_showcase ? 'title' AND (jsonb_typeof(p_showcase->'title') IS DISTINCT FROM 'string'
      OR length(p_showcase->>'title') > 100))
    OR (p_showcase ? 'theme' AND coalesce(p_showcase->>'theme', '_') NOT IN
      ('', 'rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul'))
    OR (p_showcase ? 'heroCategory' AND coalesce(p_showcase->>'heroCategory', '_') NOT IN
      ('', 'cabelo', 'barbearia', 'estetica-avancada', 'estetica-facial', 'estetica-corporal',
       'depilacao', 'massoterapia', 'quiropraxia', 'sobrancelhas', 'cilios', 'unhas', 'tatuagem', 'piercing'))
    OR (p_showcase ? 'hidden' AND (jsonb_typeof(p_showcase->'hidden') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_showcase->'hidden') > 8
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_showcase->'hidden') h(item)
        WHERE jsonb_typeof(h.item) <> 'string' OR h.item #>> '{}' NOT IN ('hours', 'foundedYear', 'app', 'socials', 'map', 'code'))))
    OR jsonb_typeof(p_showcase->'featured') IS DISTINCT FROM 'array'
    OR (p_showcase ? 'layout' AND jsonb_typeof(p_showcase->'layout') IS DISTINCT FROM 'object')
    OR (p_showcase ? 'links' AND (jsonb_typeof(p_showcase->'links') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_showcase->'links') > 12))
    OR (p_showcase ? 'linksBg' AND coalesce(p_showcase->>'linksBg', '') <> ''
      AND NOT EXISTS (SELECT 1 FROM luminix.media_assets m
        WHERE m.clinic_id = p_clinic AND m.id::text = p_showcase->>'linksBg'
          AND m.kind = 'public_photo' AND m.status = 'ready'))
    OR jsonb_typeof(p_showcase->'gallery') IS DISTINCT FROM 'array'
    OR (p_showcase ? 'servicePhotos' AND jsonb_typeof(p_showcase->'servicePhotos') IS DISTINCT FROM 'array')
  THEN
    RAISE EXCEPTION 'Invalid showcase' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_showcase->'featured') > 6
    OR jsonb_array_length(p_showcase->'gallery') > 24
    OR jsonb_array_length(p_showcase->'servicePhotos') > 80
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_showcase->'servicePhotos') f(item)
      WHERE f.item->>'assetId' IS NULL OR NOT EXISTS (SELECT 1 FROM luminix.services s
        WHERE s.clinic_id = p_clinic AND s.id = (f.item->>'serviceId')::uuid AND s.status = 'active')
    )
    OR (SELECT count(DISTINCT f.item->>'serviceId') FROM jsonb_array_elements(p_showcase->'servicePhotos') f(item))
      <> coalesce(jsonb_array_length(p_showcase->'servicePhotos'), 0)
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_showcase->'featured') f(item)
      WHERE NOT EXISTS (SELECT 1 FROM luminix.services s
        WHERE s.clinic_id = p_clinic AND s.id = (f.item->>'serviceId')::uuid AND s.status = 'active')
    )
    OR EXISTS (
      SELECT 1 FROM (
        SELECT g.id FROM jsonb_array_elements_text(p_showcase->'gallery') g(id)
        UNION ALL
        SELECT f.item->>'assetId' FROM jsonb_array_elements(p_showcase->'featured') f(item)
        WHERE f.item->>'assetId' IS NOT NULL
        UNION ALL
        SELECT f.item->>'assetId' FROM jsonb_array_elements(p_showcase->'servicePhotos') f(item)
      ) assets
      WHERE NOT EXISTS (SELECT 1 FROM luminix.media_assets m
        WHERE m.clinic_id = p_clinic AND m.id = assets.id::uuid
          AND m.kind = 'public_photo' AND m.status = 'ready')
    )
    OR (SELECT count(DISTINCT f.item->>'serviceId') FROM jsonb_array_elements(p_showcase->'featured') f(item))
      <> jsonb_array_length(p_showcase->'featured')
    OR (SELECT count(DISTINCT g.id) FROM jsonb_array_elements_text(p_showcase->'gallery') g(id))
      <> jsonb_array_length(p_showcase->'gallery')
  THEN
    RAISE EXCEPTION 'Invalid showcase references' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.clinic_profiles
    SET public_showcase = public_showcase || p_showcase,
      updated_at = now()
    WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile unavailable' USING ERRCODE = '22023'; END IF;
END $$;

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
    'packages', coalesce((SELECT jsonb_agg(pk.item ORDER BY pk.price, pk.name) FROM (
      SELECT sp.price_cents AS price, lower(sp.name) AS name, jsonb_build_object(
        'id', sp.id, 'name', sp.name, 'kind', sp.kind, 'sessions', sp.sessions,
        'priceCents', sp.price_cents, 'validityDays', sp.validity_days,
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'serviceId', s.id, 'name', s.name, 'sessions', i.sessions,
            'priceCents', s.price_cents, 'priceType', s.price_type) ORDER BY i.position, i.service_id)
          FROM luminix.service_package_items i
          JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
          WHERE i.clinic_id = c.id AND i.package_id = sp.id), '[]'::jsonb)) AS item
      FROM luminix.service_packages sp
      WHERE sp.clinic_id = c.id AND sp.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM luminix.service_package_items i
          JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
          WHERE i.clinic_id = sp.clinic_id AND i.package_id = sp.id AND s.status <> 'active')
      ORDER BY sp.price_cents, lower(sp.name) LIMIT 12) pk), '[]'::jsonb),
    'layout', CASE WHEN jsonb_typeof(p.public_showcase->'layout') = 'object'
      THEN p.public_showcase->'layout' ELSE '{}'::jsonb END,
    'links', CASE WHEN jsonb_typeof(p.public_showcase->'links') = 'array'
      THEN p.public_showcase->'links' ELSE '[]'::jsonb END,
    'linksBgKey', (SELECT m.large_object_key FROM luminix.media_assets m
      WHERE m.clinic_id = c.id AND m.id::text = p.public_showcase->>'linksBg'
        AND m.kind = 'public_photo' AND m.status = 'ready'),
    'hero', CASE WHEN jsonb_typeof(p.public_showcase->'hero') = 'object'
      THEN p.public_showcase->'hero' END,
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
      'durationMinutes', svc.duration_minutes, 'bookingMode', svc.booking_mode, 'isEvaluation', svc.is_evaluation,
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
