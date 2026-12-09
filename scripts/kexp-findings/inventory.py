import sqlite3, sys, os
for path in sys.argv[1:]:
    con = sqlite3.connect(path)
    print(f"\n=== {os.path.basename(path)}  ({os.path.getsize(path)/1e6:.1f} MB)  integrity:", con.execute("pragma quick_check").fetchone()[0])
    for name, typ, sql in con.execute("select name,type,sql from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by name"):
        try: n = con.execute(f'select count(*) from "{name}"').fetchone()[0]
        except Exception as e: n = f"ERR {e}"
        cols = [r[1] for r in con.execute(f'pragma table_info("{name}")')]
        print(f"  {typ:5} {name:32} {n!s:>10}  {', '.join(cols)[:150]}")
