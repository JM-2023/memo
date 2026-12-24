export interface AppEnv {
  DB: D1Database;
  APP_PASSWORD_HASH?: string;
  SESSION_SECRET?: string;
  /** Deployment-specific hostnames are configured outside the repository. */
  CANONICAL_HOST?: string;
  PRODUCTION_PAGES_HOST?: string;
  /** 64 hex chars (32 bytes): what memos were sealed with before end-to-end encryption. Only the upgrade reads it. */
  MEMO_ENC_KEY?: string;
  /** Size ceiling the Storage view measures against, in MB (default 500, the Free plan's). */
  D1_DATABASE_LIMIT_MB?: string;
}

export type AppContext = EventContext<AppEnv, string, Record<string, string>>;
