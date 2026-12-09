-- A mensagem que a Meta recusou por causa do modelo (ainda em análise) não saiu: a chave volta a
-- ficar livre e o aviso é tentado de novo na próxima rodada. Só vale para o que não foi aceito.
CREATE FUNCTION luminix.release_whatsapp_dispatch(p_reference text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  DELETE FROM luminix.whatsapp_dispatches WHERE reference = p_reference AND accepted_at IS NULL
$$;
REVOKE ALL ON FUNCTION luminix.release_whatsapp_dispatch(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.release_whatsapp_dispatch(text) TO luminix_api;
