"""After scripts/firm-import.mjs: restore original created/updated times and the
users' password hashes (users_auth.json, written next to the export) directly in
PocketBase's SQLite file. PocketBase may keep running; writes wait for its lock.

  sudo python3 -I scripts/firm-import-fix.py <exportDir> <path to pb_data/data.db>
"""
import json, os, sqlite3, sys

export, db = sys.argv[1], sys.argv[2]
manifest = json.load(open(os.path.join(export, 'manifest.json'), encoding='utf-8'))
con = sqlite3.connect(db, timeout=60)
con.execute('PRAGMA busy_timeout = 60000')
tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
# After firm-import.mjs --add-only: touch only the records that run created.
added_path = os.path.join(export, 'added.json')
added = json.load(open(added_path, encoding='utf-8')) if os.path.exists(added_path) else None
keep = lambda name, rid: added is None or rid in set(added.get(name, []))

for name in manifest['order']:
    path = os.path.join(export, name + '.json')
    if name not in tables or not os.path.exists(path):
        continue
    cols = {r[1] for r in con.execute(f'pragma table_info("{name}")')}
    if not {'created', 'updated'} <= cols:
        continue
    rows = json.load(open(path, encoding='utf-8'))
    con.executemany(f'update "{name}" set created = ?, updated = ? where id = ?', [(r['created'], r['updated'], r['id']) for r in rows if r.get('created') and keep(name, r['id'])])
    print(f'{name}: {len(rows)} times restored')

auth = os.path.join(export, 'users_auth.json')
if os.path.exists(auth):
    users = json.load(open(auth, encoding='utf-8'))
    # Only real bcrypt hashes: a plain value here makes every sign-in fail (it
    # happened on the US import). Accounts without one keep the password the
    # import gave them; set it again through PocketBase if needed.
    users = [u for u in users if keep('users', u['id'])]
    hashed = [u for u in users if str(u.get('password', '')).startswith('$2')]
    for u in users:
        if u not in hashed:
            print(f"users: {u['id']} has no password hash in the export, left as imported")
    con.executemany('update users set password = ?, tokenKey = ?, verified = ? where id = ?', [(u['password'], u['tokenKey'], u['verified'], u['id']) for u in hashed])
    print(f'users: {len(hashed)} password hashes restored')
con.commit()
