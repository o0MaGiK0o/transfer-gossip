// Shared reader ratings (Supabase). Both values are safe to publish: the database's
// row level security decides what the public key can do (see supabase/schema.sql).
// Leave them empty and stars are saved on each reader's device only.
window.TG_SUPABASE = {
  url: "",  // Project URL, e.g. https://abcdefgh.supabase.co
  key: "",  // Publishable key (sb_publishable_...) or the legacy anon key
};
