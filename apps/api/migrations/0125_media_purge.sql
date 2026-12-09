-- Mídia: exclusão definitiva de uma foto que já está na lixeira.
-- Apaga o item do acervo e devolve as chaves dos arquivos para a API removê-los do bucket privado.
-- O registro do upload permanece como 'superseded' (histórico), sem contar no espaço usado.
CREATE FUNCTION luminix.purge_media_item(p_clinic uuid, p_item uuid)
RETURNS TABLE (small_object_key text, large_object_key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_asset uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_item IS NULL THEN
    RAISE EXCEPTION 'Invalid media item' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'media:manage');
  SELECT i.asset_id INTO v_asset FROM luminix.media_items i
    WHERE i.clinic_id = p_clinic AND i.id = p_item AND i.status = 'trashed' FOR UPDATE;
  IF v_asset IS NULL THEN RAISE EXCEPTION 'Media item not found' USING ERRCODE = '22023'; END IF;
  UPDATE luminix.marketing_posts SET media_item_id = NULL
    WHERE clinic_id = p_clinic AND media_item_id = p_item;
  UPDATE luminix.marketing_creatives SET media_item_id = NULL
    WHERE clinic_id = p_clinic AND media_item_id = p_item;
  DELETE FROM luminix.media_item_links WHERE clinic_id = p_clinic AND item_id = p_item;
  DELETE FROM luminix.media_items WHERE clinic_id = p_clinic AND id = p_item;
  RETURN QUERY UPDATE luminix.media_assets a SET status = 'superseded'
    WHERE a.clinic_id = p_clinic AND a.id = v_asset
    RETURNING a.small_object_key, a.large_object_key;
END $$;
REVOKE ALL ON FUNCTION luminix.purge_media_item(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.purge_media_item(uuid, uuid) TO luminix_api;
