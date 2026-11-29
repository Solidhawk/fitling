import { createClient } from '@supabase/supabase-js';
import { readConfig } from '../delete-account/handler.ts';
import { handle } from './handler.ts';
import { hitsFromOff } from './hits.ts';
import { searchOff } from './search.ts';

/** Searches per user per hour: one for each pause in typing, so a meal logged by name takes a few. */
const hourlyLimit = 120;

const config = readConfig((name) => Deno.env.get(name));
// Open Food Facts asks for an app name and a contact address; the address is a secret of the
// project, not something in the code (lookup-product uses the same).
const userAgent = Deno.env.get('OFF_USER_AGENT') ?? 'Fitling/1.0';

if ('missing' in config) {
  console.error(`misconfigured: missing ${config.missing.join(', ')}`);
  Deno.serve(() => Response.json({ error: 'misconfigured' }, { status: 500 }));
} else {
  const admin = createClient(config.url, config.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  Deno.serve((req) =>
    handle(req, {
      async getUser(token) {
        const { data, error } = await admin.auth.getUser(token);
        return error || !data.user ? null : { id: data.user.id };
      },
      async consumeRateLimit(userID) {
        const { data, error } = await admin.rpc('consume_rate_limit', {
          bucket: `search:${userID}`,
          max_calls: hourlyLimit,
        });
        if (error) throw error;
        return data === true;
      },
      async search(request) {
        return hitsFromOff(await searchOff(request, { fetch, userAgent }));
      },
      log(message) {
        console.error(message);
      },
    })
  );
}
