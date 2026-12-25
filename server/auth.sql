-- Single local owner, scoped through the same membership as the worker.
CREATE TABLE sessions (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  digest text NOT NULL,
  demo boolean NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '8 hours',
  PRIMARY KEY(workspace_id,digest),
  FOREIGN KEY(workspace_id,user_id) REFERENCES members ON DELETE CASCADE
);
CREATE TABLE idempotency (
  workspace_id uuid NOT NULL,
  user_id uuid NOT NULL,
  path text NOT NULL,
  key text NOT NULL,
  fingerprint text NOT NULL,
  status integer NOT NULL,
  response jsonb,
  location text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,user_id,path,key),
  FOREIGN KEY(workspace_id,user_id) REFERENCES members ON DELETE CASCADE
);
CREATE TABLE oauth_state (
  workspace_id uuid NOT NULL,
  session_digest text NOT NULL,
  state_digest text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
  PRIMARY KEY(workspace_id,state_digest),
  FOREIGN KEY(workspace_id,session_digest) REFERENCES sessions ON DELETE CASCADE
);
-- Store an expiring reference to the run. Generate only when authorized,
-- using the current permissions and suppression list, never a plaintext file.
CREATE TABLE exports (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  run_id uuid NOT NULL,
  format text NOT NULL CHECK (format IN ('csv','xlsx')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
  revoked boolean NOT NULL DEFAULT false,
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,user_id) REFERENCES members ON DELETE CASCADE,
  FOREIGN KEY(workspace_id,run_id) REFERENCES runs ON DELETE CASCADE
);
CREATE TABLE export_audit (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  export_id uuid NOT NULL,
  accessed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,user_id) REFERENCES members ON DELETE CASCADE,
  FOREIGN KEY(workspace_id,export_id) REFERENCES exports ON DELETE CASCADE
);
