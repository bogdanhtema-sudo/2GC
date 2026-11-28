CREATE TABLE admins (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  owner INTEGER NOT NULL DEFAULT 0 CHECK (owner IN (0,1)),
  salt TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE UNIQUE INDEX single_owner ON admins(owner) WHERE owner = 1;
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  name TEXT NOT NULL REFERENCES admins(name) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_name ON sessions(name);
CREATE TABLE login_limits (ip TEXT PRIMARY KEY, window INTEGER NOT NULL, attempts INTEGER NOT NULL);
CREATE TABLE rankings (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL, data TEXT NOT NULL);
INSERT INTO rankings VALUES (1, 0, '{"users":[],"levels":[]}');
CREATE TABLE history (day TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TRIGGER record_history AFTER UPDATE ON rankings BEGIN
  INSERT INTO history VALUES (date('now'), json_object(
    'users', (SELECT json_group_array(json_object(
      'id', value ->> 'id', 'name', value ->> 'name', 'color', value ->> 'color'
    )) FROM json_each(NEW.data, '$.users')),
    'levels', (SELECT json_group_array(json_object(
      'name', value ->> 'name', 'pts', value ->> 'pts', 'w', value -> 'w', 'ver', value ->> 'ver'
    )) FROM json_each(NEW.data, '$.levels')),
    'admins', (SELECT json_group_array(name) FROM admins)
  ))
  ON CONFLICT(day) DO UPDATE SET data = excluded.data;
END;
