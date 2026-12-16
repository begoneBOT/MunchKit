import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { phoneConfig, phonePage } from "../scripts/phone-build.mjs";

const page = readFileSync("src/page.html", "utf8");
const env = {
  MUNCHKIT_SUPABASE_REF: "abcdefghijklmnopqrst",
  MUNCHKIT_SUPABASE_PUBLISHABLE_KEY:
    "sb_publishable_example_for_test_only_1234",
};
const config = phoneConfig(env);
const site = "https://begonebot.github.io/MunchKit/";
const api = config.origin + "/auth/v1/";
const phone = "+12025550182";
const user = {
  id: "synthetic",
  phone: phone.slice(1),
  phone_confirmed_at: "2026-01-01T00:00:00Z",
};
const session = {
  user,
  access_token: "synthetic-access",
  refresh_token: "synthetic-refresh",
  token_type: "bearer",
  expires_in: 3600,
};
const { outputFiles } = await build({
  entryPoints: ["src/app.js"],
  bundle: true,
  write: false,
  minify: true,
  define: { MUNCHKIT_PHONE: "true" },
});
const html = phonePage(page, config).replace("/*JS*/", () =>
  outputFiles[0].text.replace(/<\/script/gi, "<\\/script"),
);
const settle = () => new Promise((resolve) => setImmediate(resolve));

function app(t, url = site, source = html) {
  const calls = [],
    replies = [];
  let now = Date.now(),
    timeout;
  const { window: w } = new JSDOM(source, {
    url,
    runScripts: "dangerously",
    beforeParse(win) {
      Object.assign(win, { TextEncoder, TextDecoder, Blob });
      win.Date.now = () => now;
      const schedule = win.setTimeout.bind(win);
      win.setTimeout = (fn, ms) => {
        if (ms === 15000) timeout = fn;
        return schedule(fn, ms);
      };
      win.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      win.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new win.Event("close"));
      };
      win.HTMLAnchorElement.prototype.click = () => {};
      win.URL.createObjectURL = (blob) => {
        win.saved = blob;
        return "blob:test";
      };
      win.fetch = async (url, options) => {
        calls.push([url, options]);
        const reply = replies.shift();
        if (typeof reply === "function") return reply(options);
        if (!reply) throw Error("Unexpected network call");
        return reply;
      };
    },
  });
  t.after(() => w.close());
  const q = (sel) => w.document.querySelector(sel);
  const click = (sel) => q(sel).click();
  const enter = async (text) => {
    q(".mk-phone input").value = text;
    click(".mk-phone .primary");
    await settle();
  };
  return {
    w,
    q,
    click,
    enter,
    calls,
    replies,
    advance(ms) {
      now += ms;
      w.document.dispatchEvent(new w.Event("visibilitychange"));
    },
    abort: () => timeout(),
    async send() {
      click("#phone-account");
      replies.push(Response.json({}));
      await enter("+1 (202) 555-0182");
      assert.equal(q(".mk-phone input").type, "password");
    },
  };
}

test("Default page stays offline. Build rejects partial config, arbitrary hosts and server keys", () => {
  assert.equal(phoneConfig({}), null);
  assert.match(phonePage(page, null), /connect-src 'none'/);
  assert.ok(!phonePage(page, null).includes("munchkit-phone"));
  for (const bad of [
    { MUNCHKIT_SUPABASE_REF: undefined },
    { MUNCHKIT_SUPABASE_REF: "https://evil.example" },
    { MUNCHKIT_SUPABASE_PUBLISHABLE_KEY: undefined },
    { MUNCHKIT_SUPABASE_PUBLISHABLE_KEY: "sb_secret_do_not_ship_a_server_key" },
    { MUNCHKIT_SUPABASE_PUBLISHABLE_KEY: "eyJ.legacy.jwt" },
    { MUNCHKIT_SUPABASE_PUBLISHABLE_KEY: config.key + '" onload="x' },
  ])
    assert.throws(() => phoneConfig({ ...env, ...bad }));
  assert.ok(html.includes("connect-src " + api + ";"));
});

test("Configured HTML on a local disk, mirror or another Pages project remains guest only", async (t) => {
  for (const url of [
    "file:///MunchKit.html",
    "https://example.org/MunchKit/",
    "https://begonebot.github.io/other/",
    "http://begonebot.github.io/MunchKit/",
    "http://munchai.com/kit/",
    "https://munchai.com/",
    "https://munchai.com/kit/other.html",
    "https://munchai.com/kit/preview/",
    "https://munchai.com:8443/kit/",
    "https://www.munchai.com/kit/",
    "https://munchai.com.example.org/kit/",
    "https://munchkit.vercel.app/kit/",
  ]) {
    const { q, calls, click } = app(t, url);
    assert.equal(q("#phone-account"), null);
    assert.match(q("meta[http-equiv]").content, /connect-src 'none'/);
    click(".open");
    assert.ok(q("dialog").open);
    assert.equal(calls.length, 0);
  }
});

test("Both published paths support explicit sign-in in a configured build only", async (t) => {
  for (const path of [site, "https://munchai.com/kit/"]) {
    for (const end of ["", "index.html?layout=wide"]) {
      const { q, calls, send } = app(t, path + end);
      assert.equal(q("#phone-account").textContent, "Sign in");
      assert.equal(calls.length, 0);
      await send();
      assert.equal(calls.length, 1);
      assert.equal(calls[0][0], api + "otp");
      assert.equal(q("#phone-account").textContent, "Sign in");
    }
  }
});

test("Guest work never contacts Auth. Only explicit send, verified identity and matching provider profile sign in", async (t) => {
  const { q, w, calls, click, replies, enter } = app(t, site + "index.html");
  click(".open");
  click("#close");
  click("#phone-account");
  await enter("202-555-0182");
  assert.equal(calls.length, 0);
  assert.match(q("#status").textContent, /country code/);
  replies.push(Response.json({}));
  await enter(phone);
  assert.equal(q("#phone-account").textContent, "Sign in");
  assert.equal(q(".mk-phone .secondary").disabled, true);
  assert.equal(q(".mk-phone input").autocomplete, "one-time-code");
  assert.ok(!q("#work").textContent.includes(phone.slice(1)));
  await enter("123");
  assert.equal(calls.length, 1);
  replies.push(Response.json(session), Response.json(user));
  await enter("072641");
  assert.equal(q("#phone-account").textContent, "Account");
  assert.match(q(".mk-phone").textContent, /Verified phone ending in 0182/);
  assert.deepEqual(
    calls.map(([url]) => url),
    ["otp", "verify", "user"].map((path) => api + path),
  );
  assert.deepEqual(JSON.parse(calls[0][1].body), {
    phone,
    channel: "sms",
    create_user: true,
  });
  assert.deepEqual(JSON.parse(calls[1][1].body), {
    phone,
    token: "072641",
    type: "sms",
  });
  assert.equal(
    calls[2][1].headers.Authorization,
    "Bearer " + session.access_token,
  );
  assert.equal(calls[2][1].method, "GET");
  for (const [, options] of calls) {
    assert.equal(options.headers.apikey, config.key);
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.redirect, "error");
  }
  click("#close");
  click("#offline");
  const copy = await w.saved.text();
  const stored = [
    copy,
    w.location.href,
    JSON.stringify(w.localStorage),
    JSON.stringify(w.sessionStorage),
    w.document.cookie,
  ].join("");
  for (const value of [
    phone.slice(1),
    "072641",
    session.access_token,
    session.refresh_token,
    config.origin,
    config.key,
  ])
    assert.ok(!stored.includes(value));
  const fresh = app(t, site, copy);
  assert.equal(fresh.q("#phone-account"), null);
  assert.match(fresh.q("meta[http-equiv]").content, /connect-src 'none'/);
  assert.equal(fresh.calls.length, 0);
  click("#phone-account");
  replies.push(new Response(null, { status: 204 }));
  click(".mk-phone button");
  await settle();
  assert.equal(q("#phone-account").textContent, "Sign in");
  assert.equal(calls[3][0], api + "logout?scope=local");
  assert.equal(
    calls[3][1].headers.Authorization,
    "Bearer " + session.access_token,
  );
});

test("Invalid, expired, absent, mismatched or unconfirmed provider responses never mark a guest signed in", async (t) => {
  const { q, send, replies, enter } = app(t);
  await send();
  for (const responses of [
    [Response.json({ msg: "secret in provider error" }, { status: 400 })],
    [Response.json({ error_code: "otp_expired" }, { status: 403 })],
    [Response.json({})],
    [Response.json({ ...session, expires_in: 0 })],
    [Response.json({ ...session, expires_in: "3600" })],
    [Response.json({ ...session, user: { ...user, is_anonymous: true } })],
    [Response.json({ ...session, access_token: "" })],
    [
      Response.json({
        ...session,
        user: { ...user, phone_confirmed_at: null },
      }),
    ],
    [Response.json({ ...session, user: { ...user, phone: "12025550184" } })],
    [
      Response.json(session),
      Response.json({ ...user, phone_confirmed_at: undefined }),
    ],
    [Response.json(session), Response.json({ ...user, id: "someone-else" })],
    [Response.json(session), Response.json({ ...user, phone: "12025550185" })],
    [Response.json(session), Response.json(user, { status: 401 })],
  ]) {
    replies.push(...responses);
    await enter("012346");
    assert.equal(replies.length, 0);
    assert.equal(q("#phone-account").textContent, "Sign in");
    assert.equal(q(".mk-phone input").value, "");
    assert.ok(q("#status.error"));
    assert.doesNotMatch(q("#status").textContent, /012346|secret/);
  }
});

test("Rate limits, resend, change of number, timeout and cancellation preserve guest access", async (t) => {
  const { w, q, calls, send, replies, click, advance, enter, abort } = app(t);
  await send();
  click(".mk-phone .secondary");
  assert.equal(calls.length, 1);
  advance(61000);
  click("#close");
  click("#phone-account");
  replies.push(
    Response.json({}, { status: 429, headers: { "Retry-After": "90" } }),
  );
  click(".mk-phone .secondary");
  await settle();
  assert.match(q("#status").textContent, /Too many/);
  assert.match(q(".mk-phone .secondary").textContent, /90s/);
  click(".mk-phone .line button:last-child");
  assert.equal(q(".mk-phone input").type, "tel");
  advance(91000);
  click("#close");
  click("#phone-account");
  replies.push(
    ({ signal }) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error("simulated"))),
      ),
  );
  const timeout = enter(phone);
  abort();
  await timeout;
  assert.match(q("#status").textContent, /timed out/);
  advance(61000);
  click("#close");
  await send();
  let finish;
  replies.push(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const waiting = enter("012346");
  click("#close");
  assert.ok(calls.at(-1)[1].signal.aborted);
  finish(Response.json(session));
  await waiting;
  assert.equal(q("#phone-account").textContent, "Sign in");
  click(".open");
  assert.ok(q("dialog").open);
  assert.equal(w.document.cookie, "");
});

test("Closing during send cannot trigger duplicate texts. A later resend requires an explicit click", async (t) => {
  const { q, enter, calls, click, advance, replies, send } = app(t);
  click("#phone-account");
  let finish;
  replies.push(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = enter(phone);
  click("#close");
  click("#phone-account");
  await enter(phone);
  assert.equal(calls.length, 1);
  finish(Response.json({}));
  await pending;
  assert.equal(q(".mk-phone input").type, "tel");
  advance(61000);
  click("#close");
  await send();
  advance(61000);
  click("#close");
  click("#phone-account");
  assert.equal(calls.length, 2);
  replies.push(Response.json({}));
  click(".mk-phone .secondary");
  await settle();
  assert.equal(calls.length, 3);
  assert.equal(calls[2][1].body, calls[1][1].body);
  assert.ok(q(".mk-phone .secondary").disabled);
  assert.equal(q("#phone-account").textContent, "Sign in");
});

test("Provider session expiry and failed remote sign-out both forget local state", async (t) => {
  for (const end of ["expire", "logout"]) {
    const { q, send, replies, enter, click, advance } = app(t);
    await send();
    replies.push(Response.json(session), Response.json(user));
    await enter("012346");
    if (end === "expire") {
      advance(3601000);
      assert.match(q("#status").textContent, /expired/);
    } else {
      replies.push(Response.json({}, { status: 500 }));
      click(".mk-phone button");
      await settle();
      assert.match(q("#status").textContent, /Signed out here/);
    }
    assert.equal(q("#phone-account").textContent, "Sign in");
    assert.equal(q(".mk-phone input").type, "tel");
  }
});
