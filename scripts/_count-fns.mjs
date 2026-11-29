// Dev probe: overload count + identity args for the named functions.
import pg from "pg";
import { DB_URL } from "./_env.mjs";
const c = new pg.Client({ connectionString: DB_URL });
await c.connect();
const names = process.argv.slice(2);
const r = await c.query(`select p.proname, n.nspname, pg_get_function_identity_arguments(p.oid) args,
  array_to_string(p.proacl, ' ') acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname = any($1) order by 1`, [names]);
for (const x of r.rows) console.log(x.nspname + "." + x.proname, "(", x.args, ")", "\n   acl:", x.acl);
await c.end();
