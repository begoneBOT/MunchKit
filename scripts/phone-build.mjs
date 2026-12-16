// Both inputs go in public HTML. Only accept a hosted project ref and a
// publishable key. Never accept arbitrary URLs, legacy JWTs or server keys.
export function phoneConfig({
  MUNCHKIT_SUPABASE_REF: ref,
  MUNCHKIT_SUPABASE_PUBLISHABLE_KEY: key,
}) {
  if (ref === undefined && key === undefined) return null;
  if (
    !/^[a-z0-9]{20}$/.test(ref) ||
    !/^sb_publishable_[A-Za-z0-9_-]{20,128}$/.test(key)
  )
    throw Error(
      "Phone sign-in requires a Supabase project ref and publishable key.",
    );
  return { origin: "https://" + ref + ".supabase.co", key };
}

export function phonePage(page, config) {
  const slot = "    <!--PHONE-->\n";
  if (!config) return page.replace(slot, "");
  const { origin, key } = config;
  if (!page.includes(slot) || !page.includes("connect-src 'none'"))
    throw Error("Check the MunchKit phone configuration and network policy.");
  return page
    .replace("connect-src 'none'", "connect-src " + origin + "/auth/v1/")
    .replace(
      slot,
      '    <meta name="munchkit-phone" content="' +
        origin +
        '" data-key="' +
        key +
        '" />\n',
    );
}
