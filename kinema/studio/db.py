import json
import sqlite3
import threading
import time
import uuid

SCHEMA = """
create table if not exists projects(id text primary key, name text, brief text default '', style text default '', aspect text default '16:9',
    engine text, planner text default '', music text, created real);
create table if not exists shots(id text primary key, project text references projects(id) on delete cascade, idx integer, title text default '',
    prompt text default '', camera text default '', sound text default '', link text default 'cut', engine text, seconds real default 5,
    resolution text, audio integer default 1, first_frame text, last_frame text, refs text default '[]', take text,
    trim_start real default 0, trim_end real default 0);
create table if not exists takes(id text primary key, shot text references shots(id) on delete cascade, status text, progress real default 0,
    engine text, seed integer, request text, error text, quality text, meta text, created real, seconds real);
create table if not exists exports(id text primary key, project text references projects(id) on delete cascade, status text, error text,
    meta text, created real);
"""
JSON = {"refs", "request", "quality", "meta"}
TABLES = {"projects", "shots", "takes", "exports"}


def new_id():
    return uuid.uuid4().hex[:12]


class DB:
    def __init__(self, path):
        self.c = sqlite3.connect(path, check_same_thread=False)
        self.c.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        with self.lock:
            self.c.execute("pragma foreign_keys=on")
            self.c.execute("pragma journal_mode=wal")
            self.c.executescript(SCHEMA)
            for t in ("takes", "exports"):       # work cannot survive a restart; say so instead of spinning forever
                self.c.execute(f"update {t} set status='failed', error='The studio was restarted while this was running.' "
                               "where status in ('queued','running')")
            self.c.commit()

    @staticmethod
    def _out(r):
        return {k: (json.loads(r[k]) if k in JSON and r[k] else r[k]) for k in r.keys()}

    def q(self, sql, *a):
        with self.lock:
            return [self._out(r) for r in self.c.execute(sql, a).fetchall()]

    def get(self, table, id):
        assert table in TABLES
        r = self.q(f"select * from {table} where id=?", id)
        return r[0] if r else None

    def insert(self, table, **kv):
        assert table in TABLES
        kv = {"id": new_id(), **kv}
        if table != "shots":
            kv.setdefault("created", time.time())
        vals = [json.dumps(v) if k in JSON else v for k, v in kv.items()]
        with self.lock:
            self.c.execute(f"insert into {table}({','.join(kv)}) values({','.join('?' * len(kv))})", vals)
            self.c.commit()
        return kv["id"]

    def update(self, table, id, **kv):
        assert table in TABLES
        if not kv:
            return
        vals = [json.dumps(v) if k in JSON else v for k, v in kv.items()]
        with self.lock:
            self.c.execute(f"update {table} set {','.join(k + '=?' for k in kv)} where id=?", (*vals, id))
            self.c.commit()

    def delete(self, table, id):
        assert table in TABLES
        with self.lock:
            self.c.execute(f"delete from {table} where id=?", (id,))
            self.c.commit()
