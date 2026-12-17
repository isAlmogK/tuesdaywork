-- One OAuth grant reaches several teams (spec 2026-12-01-tuesday-mcp-all-teams-design.md): one oauth_consent row per
-- team. The grant's tokens carry the home team's reference_id, so a disconnect in another team can't revoke them under
-- row-level security, and revoking them on a home-team disconnect would cut the other teams off. This ends the grant
-- (revokes its tokens) only once no team's consent is left. It acts only on grants that reach nothing, so any caller
-- is harmless.
CREATE FUNCTION tuesday_end_oauth_grant_if_unused(p_client_id text, p_user_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM oauth_consent WHERE client_id = p_client_id AND user_id = p_user_id) THEN
    RETURN false;
  END IF;
  UPDATE oauth_refresh_token SET revoked = now() WHERE client_id = p_client_id AND user_id = p_user_id AND revoked IS NULL;
  UPDATE oauth_access_token SET revoked = now() WHERE client_id = p_client_id AND user_id = p_user_id AND revoked IS NULL;
  RETURN true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_end_oauth_grant_if_unused(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tuesday_end_oauth_grant_if_unused(text, text) TO tuesday_app;
