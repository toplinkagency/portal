-- Only the relations read or written by the public registration RPC.
-- The pre-V4 base schema is not present in the repository. The active-row
-- index definitions below are from the deployed PostgreSQL 17 catalog.
CREATE TABLE events (
    id uuid PRIMARY KEY, status text NOT NULL, archived_at timestamptz,
    registration_enabled boolean NOT NULL, rules text, registration_fee_coins integer
);
CREATE TABLE event_rounds (
    id uuid PRIMARY KEY, event_id uuid REFERENCES events NOT NULL,
    capacity integer NOT NULL, status text NOT NULL
);
CREATE TABLE event_slots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), round_id uuid REFERENCES event_rounds NOT NULL,
    position integer NOT NULL, category text NOT NULL, status text NOT NULL,
    UNIQUE (round_id, position)
);
CREATE TABLE round_category_access (
    round_id uuid REFERENCES event_rounds NOT NULL, category text NOT NULL,
    is_open boolean NOT NULL, PRIMARY KEY (round_id, category)
);
CREATE TABLE event_waitlist (event_id uuid REFERENCES events, poppo_id text, status text);
CREATE TABLE registrations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES events NOT NULL,
    round_id uuid REFERENCES event_rounds NOT NULL, slot_id uuid REFERENCES event_slots NOT NULL,
    poppo_id text NOT NULL, participant_name text NOT NULL, category text NOT NULL,
    status text NOT NULL, flagged_for_review boolean NOT NULL, rules_accepted_at timestamptz,
    rules_fingerprint text, public_fee_coins_at_registration integer, payment_status text
);
CREATE UNIQUE INDEX idx_unique_active_poppo ON registrations
    (event_id, lower(trim(both from poppo_id))) WHERE status IN ('pending', 'confirmed');
CREATE UNIQUE INDEX idx_unique_active_slot ON registrations
    (slot_id) WHERE status IN ('pending', 'confirmed');
