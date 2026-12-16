const hosted = () =>
  window.top === window &&
  ((location.origin === "https://begonebot.github.io" &&
    /^\/MunchKit\/(?:index\.html)?$/.test(location.pathname)) ||
    (location.origin === "https://munchai.com" &&
      /^\/kit\/(?:index\.html)?$/.test(location.pathname)));

class SignInError extends Error {}

function confirmed(user, phone) {
  return (
    typeof user?.id === "string" &&
    user.id.length > 0 &&
    user.is_anonymous !== true &&
    typeof user.phone === "string" &&
    user.phone.replace(/^\+/, "") === phone.slice(1) &&
    typeof user.phone_confirmed_at === "string" &&
    Number.isFinite(Date.parse(user.phone_confirmed_at))
  );
}

export function mountPhone({ node, work, status, onClose }, openTool, shell) {
  const config = document.querySelector('meta[name="munchkit-phone"]');
  if (!config) return;
  const origin = config.content,
    key = config.dataset.key;
  // The download is made from a detached copy. Remove even public settings.
  shell.querySelector('meta[name="munchkit-phone"]').remove();
  const policy = shell.querySelector(
    'meta[http-equiv="Content-Security-Policy"]',
  );
  policy.content = policy.content.replace(
    /connect-src [^;]+/,
    "connect-src 'none'",
  );
  config.remove();
  if (!hosted()) {
    // CSP on an existing meta element cannot be relaxed or changed in place.
    document.head.prepend(policy.cloneNode(true));
    return;
  }
  const entry = node(
    "button",
    "Sign in",
    "secondary",
    document.querySelector("nav"),
  );
  document.querySelector("#offline").before(entry);
  entry.id = "phone-account";
  entry.setAttribute("aria-haspopup", "dialog");
  let account,
    phone,
    expires,
    retryAt = 0,
    refresh;

  function clearAccount(message) {
    clearTimeout(expires);
    phone = account = undefined;
    entry.textContent = "Sign in";
    refresh?.(message);
  }
  const expire = () => {
    if (account && Date.now() >= account.until)
      clearAccount("Session expired. Sign in again or keep using the tools.");
  };
  document.addEventListener("visibilitychange", expire);
  window.addEventListener("pagehide", () => {
    clearAccount();
    if (work.querySelector(".mk-phone")) work.closest("dialog").close();
  });
  entry.onclick = () => {
    expire();
    openTool({ title: account ? "Account" : "Phone sign-in", render });
  };

  async function request(path, signal, body, token) {
    if (!hosted() || signal.aborted) throw new SignInError("Sign-in canceled.");
    const response = await fetch(origin + "/auth/v1/" + path, {
      method: path === "user" ? "GET" : "POST",
      headers: {
        apikey: key,
        ...(body && { "Content-Type": "application/json" }),
        ...(token && { Authorization: "Bearer " + token }),
      },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
    });
    if (response.ok && path === "logout?scope=local") return;
    const data = await response.json().catch(() => null);
    if (response.status === 429 || data?.error_code?.startsWith?.("over_")) {
      const delay = Number(response.headers.get("Retry-After"));
      retryAt =
        Date.now() + 1000 * Math.max(60, Number.isFinite(delay) ? delay : 0);
      throw new SignInError("Too many attempts. Wait before trying again.");
    }
    if (
      data?.error_code === "otp_expired" ||
      (path === "verify" && [400, 403, 422].includes(response.status))
    )
      throw new SignInError(
        "Incorrect or expired code. Check the latest text or request a new code.",
      );
    if (!response.ok || !data || data.error || data.error_code)
      throw new SignInError(
        path === "otp"
          ? "Couldn’t send a text. Check the number or try again later."
          : "Couldn’t confirm this sign-in. Try again later.",
      );
    return data;
  }

  function render() {
    const form = node("form", "", "mk-phone");
    form.noValidate = true;
    let timer,
      send,
      input,
      pending,
      closed = false;
    const active = () =>
      !closed && form.isConnected && work.closest("dialog").open;
    onClose(() => {
      closed = true;
      clearInterval(timer);
      pending?.abort();
      refresh = undefined;
    });
    function update() {
      for (const control of form.elements) control.disabled = !!pending;
      if (!send) return;
      const wait = Math.ceil((retryAt - Date.now()) / 1000);
      send.textContent =
        (phone ? "Resend code" : "Send code") +
        (wait > 0 ? " (" + wait + "s)" : "");
      send.disabled = !!pending || wait > 0;
      if (wait <= 0) clearInterval(timer);
    }
    async function perform(action) {
      if (pending || !active()) return;
      const controller = (pending = new AbortController());
      const timeout = setTimeout(() => controller.abort(), 15000);
      const { signal } = controller;
      update();
      status(
        action === "send"
          ? "Requesting a text…"
          : action === "verify"
            ? "Checking code…"
            : "Signing out…",
      );
      try {
        if (action === "send") {
          const number = phone || input.value.replace(/[\s().-]/g, "");
          if (!/^\+[1-9]\d{6,14}$/.test(number))
            throw new SignInError(
              "Include +, the country code and your phone number.",
            );
          if (Date.now() < retryAt) return;
          // Closing while the text is in flight cannot recall it. Keep the
          // cooldown across dialog sessions, including canceled requests.
          retryAt = Date.now() + 60000;
          await request("otp", signal, {
            phone: number,
            channel: "sms",
            create_user: true,
          });
          if (!active() || signal.aborted) return;
          phone = number;
          retryAt = Date.now() + 60000;
        } else if (action === "verify") {
          const token = input.value.trim();
          input.value = "";
          if (!/^\d{6}$/.test(token))
            throw new SignInError("Enter the six digits from the text.");
          const session = await request("verify", signal, {
            phone,
            token,
            type: "sms",
          });
          if (!active() || signal.aborted) return;
          const bearer = session.access_token;
          const until = Math.min(
            Date.now() + session.expires_in * 1000,
            (session.expires_at ?? Infinity) * 1000,
          );
          const invalid = new SignInError(
            "Couldn’t confirm this phone number. Request a new code.",
          );
          if (
            !confirmed(session.user, phone) ||
            typeof bearer !== "string" ||
            !bearer.trim() ||
            session.token_type !== "bearer" ||
            !Number.isFinite(session.expires_in) ||
            !Number.isFinite(until) ||
            until <= Date.now()
          )
            throw invalid;
          // Verify the bearer with the provider, never a local profile or JWT payload.
          const user = await request("user", signal, undefined, bearer);
          if (!active() || signal.aborted) return;
          if (
            !confirmed(user, phone) ||
            user.id !== session.user.id ||
            until <= Date.now()
          )
            throw invalid;
          account = { bearer, until, last: phone.slice(-4) };
          phone = undefined;
          entry.textContent = "Account";
          expires = setTimeout(expire, until - Date.now());
        } else {
          const bearer = account.bearer;
          clearAccount("Signing out…");
          await request("logout?scope=local", signal, undefined, bearer);
        }
        if (active()) show(action === "out" ? "Signed out of this tab." : "");
      } catch (error) {
        if (!active()) return;
        if (action === "out") {
          show("Signed out here. The provider couldn’t confirm sign-out.");
          return;
        }
        status(
          signal.aborted
            ? "Request timed out. Check your connection and try again."
            : error instanceof SignInError
              ? error.message
              : "Can’t reach the sign-in service. Check your connection and try again.",
          true,
        );
      } finally {
        clearTimeout(timeout);
        pending = undefined;
        if (active()) {
          clearInterval(timer);
          if (send && Date.now() < retryAt) timer = setInterval(update, 1000);
          update();
          input?.focus();
        }
      }
    }

    function show(message = "") {
      clearInterval(timer);
      form.replaceChildren();
      document.querySelector("#title").textContent = account
        ? "Account"
        : "Phone sign-in";
      status(message);
      send = input = undefined;
      form.onsubmit = (event) => {
        event.preventDefault();
        if (!account && (phone || !send.disabled))
          perform(phone ? "verify" : "send");
      };
      if (account) {
        node("strong", "Verified phone ending in " + account.last, "", form);
        node(
          "p",
          "Signed in for this tab only. Reloading ends your local session. Your files, sets and progress stay in this browser.",
          "",
          form,
        );
        const out = node("button", "Sign out", "secondary", form);
        out.type = "button";
        out.onclick = () => perform("out");
        return;
      }
      node(
        "p",
        phone
          ? "Enter the code texted to the number ending in " +
              phone.slice(-4) +
              "."
          : "Every tool works without signing in. Files and study progress stay on this device.",
        "",
        form,
      );
      const label = node(
        "label",
        phone ? "Six-digit code" : "Phone number with country code",
        "",
        form,
      );
      input = node("input", "", "", label);
      input.type = phone ? "password" : "tel";
      input.autocomplete = phone ? "one-time-code" : "tel";
      input.inputMode = phone ? "numeric" : "tel";
      input.autofocus = true;
      input.maxLength = phone ? 6 : 32;
      if (!phone) {
        input.placeholder = "+1 202 555 0123";
        node(
          "p",
          "Send code shares your number with Supabase and its SMS provider to find or create your account and text a code. Message and data rates may apply.",
          "",
          form,
        );
      }
      const actions = node("div", "", "line", form);
      if (phone) node("button", "Verify and sign in", "primary", actions);
      send = node("button", "", phone ? "secondary" : "primary", actions);
      if (phone) {
        send.type = "button";
        send.onclick = () => perform("send");
        const change = node("button", "Change number", "", actions);
        change.type = "button";
        change.onclick = () => {
          phone = undefined;
          show();
          input.focus();
        };
      }
      if (Date.now() < retryAt) timer = setInterval(update, 1000);
      update();
    }
    refresh = show;
    show();
  }
}
