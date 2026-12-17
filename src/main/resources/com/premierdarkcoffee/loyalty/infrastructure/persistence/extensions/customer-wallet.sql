-- A collection joins only the cards the customer has individually authorized.
-- Existing members, ledger rows, native passes and the legacy sign-in path remain independent.
CREATE TABLE customer_wallets (
    id TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE customer_wallet_devices (
    id TEXT PRIMARY KEY,
    wallet_id TEXT NOT NULL REFERENCES customer_wallets(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    device_kind TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at)
);
CREATE INDEX customer_wallet_devices_owner ON customer_wallet_devices(wallet_id,expires_at);
CREATE INDEX customer_wallet_devices_expiry ON customer_wallet_devices(expires_at);
CREATE TABLE customer_wallet_cards (
    id TEXT PRIMARY KEY,
    wallet_id TEXT NOT NULL REFERENCES customer_wallets(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    added_at TIMESTAMPTZ NOT NULL,
    favorite BOOLEAN NOT NULL DEFAULT FALSE,
    FOREIGN KEY (tenant_id,member_id) REFERENCES members(tenant_id,id),
    UNIQUE (tenant_id,member_id),
    UNIQUE (wallet_id,tenant_id)
);
CREATE INDEX customer_wallet_cards_order ON customer_wallet_cards(wallet_id,added_at DESC,id);
-- A still-open registration must not restore a removed card. Keep the legacy session
-- independent for existing pass downloads. Its normal expiry also removes this marker.
CREATE TABLE customer_wallet_used_proofs (
    session_hash TEXT PRIMARY KEY REFERENCES member_sessions(token_hash) ON DELETE CASCADE
);
-- A code either authorizes one freshly verified card or pairs an additional device.
-- Revoking the source also revokes every outstanding grant from it.
CREATE TABLE customer_wallet_codes (
    code_hash TEXT PRIMARY KEY,
    device_id TEXT UNIQUE REFERENCES customer_wallet_devices(id) ON DELETE CASCADE,
    session_hash TEXT UNIQUE REFERENCES member_sessions(token_hash) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    CHECK ((device_id IS NULL) <> (session_hash IS NULL))
);
CREATE INDEX customer_wallet_codes_expiry ON customer_wallet_codes(expires_at);

-- Per-application VAPID identities. Private material and push capability URLs are sealed.
CREATE TABLE browser_push_keys (
    app TEXT PRIMARY KEY CHECK(app IN ('WALLET','PORTAL')),
    public_key TEXT NOT NULL,
    sealed_key TEXT NOT NULL
);
CREATE TABLE customer_wallet_alerts (
    device_id TEXT PRIMARY KEY REFERENCES customer_wallet_devices(id) ON DELETE CASCADE,
    revision TEXT NOT NULL,
    target_hash TEXT NOT NULL UNIQUE,
    target_sealed TEXT NOT NULL,
    rewards BOOLEAN NOT NULL,
    messages BOOLEAN NOT NULL,
    quiet BOOLEAN NOT NULL,
    timezone TEXT NOT NULL,
    seen TEXT NOT NULL,
    next_check TIMESTAMPTZ NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0,
    CHECK(rewards OR messages)
);
CREATE INDEX customer_wallet_alerts_pending ON customer_wallet_alerts(next_check,device_id);
