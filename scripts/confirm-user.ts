/**
 * Confirm a user's email without waiting for the confirmation mail.
 *
 *   npm run confirm:user -- you@example.com
 *   npm run confirm:user                      # confirms the only user, if there is one
 *
 * Supabase's built-in SMTP is heavily rate-limited on the free tier and mail
 * frequently does not arrive, which leaves a freshly registered account stuck
 * on "Email not confirmed". This uses the Admin API with the service-role key
 * already in .env.local to mark the address confirmed.
 *
 * Development convenience for your own project. It needs the service-role key,
 * so it can only ever be run by someone who already has full database access.
 */
import { createClient } from "@supabase/supabase-js";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // Absent file is reported below as a missing credential.
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!url || !service) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const target = process.argv.slice(2).find((a) => !a.startsWith("-"))?.toLowerCase();

  const { data, error } = await admin.auth.admin.listUsers();
  if (error) {
    console.error(`Could not list users: ${error.message}`);
    process.exit(1);
  }

  const users = data.users ?? [];
  if (users.length === 0) {
    console.log("No users exist yet. Register at /login first.");
    return;
  }

  const user = target
    ? users.find((u) => u.email?.toLowerCase() === target)
    : users.length === 1
      ? users[0]
      : undefined;

  if (!user) {
    console.error(
      target
        ? `No user with email ${target}.`
        : `${users.length} users exist — name one: npm run confirm:user -- you@example.com`,
    );
    console.error(`Known: ${users.map((u) => u.email ?? u.id).join(", ")}`);
    process.exit(1);
  }

  if (user.email_confirmed_at) {
    console.log(`${user.email} was already confirmed at ${user.email_confirmed_at}`);
    console.log("If sign-in still fails, the password is the problem, not confirmation.");
    return;
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    email_confirm: true,
  });
  if (updateError) {
    console.error(`Could not confirm: ${updateError.message}`);
    process.exit(1);
  }

  console.log(`Confirmed ${user.email}. You can sign in now.`);
  console.log(
    "To stop this recurring for future accounts, turn off Authentication > Sign In / Providers >\n" +
      "Email > \"Confirm email\" in the Supabase dashboard.",
  );
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
