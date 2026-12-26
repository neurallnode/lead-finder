BEGIN;
-- The two grants are independent. Only credential references and public
-- client metadata belong in the local database.
ALTER TABLE lf.connections ADD COLUMN IF NOT EXISTS mcp_ref text;
ALTER TABLE lf.connections ADD COLUMN IF NOT EXISTS mcp_expires_at timestamptz;
ALTER TABLE lf.connections ADD COLUMN IF NOT EXISTS mcp_refresh_started timestamptz;
ALTER TABLE lf.connections ADD COLUMN IF NOT EXISTS mcp_client jsonb;
ALTER TABLE lf.oauth_state ADD COLUMN IF NOT EXISTS mcp jsonb;
COMMIT;
