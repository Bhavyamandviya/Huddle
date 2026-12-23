-- Huddle schema. Every timestamp is timestamptz and the pool pins the session to UTC.

CREATE TABLE IF NOT EXISTS boards (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cards (
  id          text PRIMARY KEY,
  board_id    text NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  col         text NOT NULL CHECK (col IN ('draft', 'review', 'ready')),
  position    double precision NOT NULL,
  title       text NOT NULL DEFAULT '',
  body        text NOT NULL DEFAULT '',
  criteria    text NOT NULL DEFAULT '',
  version     integer NOT NULL DEFAULT 1,
  updated_by  text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cards_board_idx ON cards (board_id, col, position);

CREATE TABLE IF NOT EXISTS comments (
  id           text PRIMARY KEY,
  board_id     text NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  card_id      text NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  author       text NOT NULL,
  author_color text NOT NULL,
  is_ai        boolean NOT NULL DEFAULT false,
  body         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comments_card_idx ON comments (card_id, created_at);

CREATE TABLE IF NOT EXISTS conflicts (
  id          text PRIMARY KEY,
  board_id    text NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  card_a      text NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  card_b      text NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  summary     text NOT NULL,
  resolved    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity (
  id          bigserial PRIMARY KEY,
  board_id    text NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  actor       text NOT NULL,
  actor_color text NOT NULL,
  kind        text NOT NULL,
  detail      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS activity_board_idx ON activity (board_id, id DESC);
