// Offline desktop utility checks. AUDIT_UTILITIES=3,7 runs a smaller subset.
// Every copy goes to the harness clipboard. Only synthetic samples are used.
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { audit } from "./audit-harness.mjs";

const requested = new Set(
  (process.env.AUDIT_UTILITIES || "").split(",").filter(Boolean).map(Number),
);

await audit(
  async ({
    page,
    start,
    done,
    field,
    q,
    click,
    btn,
    mark,
    select,
    resize,
    check,
    result,
    copy,
    download,
  }) => {
    const jobs = new Map();
    function tool(index, note, test) {
      assert.ok(!jobs.has(index));
      jobs.set(index, async () => {
        await start(index);
        await test();
        await done(note);
      });
    }
    const fill = async (label, value) => {
      await field(label).fill(String(value));
      mark(label);
    };
    const input = (value) => fill("Input", value);
    const mode = (value, selector = "#work select") => select(selector, value);
    const display = async (expected) => assert.equal(await result(), expected);
    async function rejected(pattern = /./) {
      const error = q("#status.error");
      await error.waitFor({ state: "attached" });
      assert.match(await error.textContent(), pattern);
      if (await q("#work textarea[readonly]").count()) await display("");
      mark("Invalid input");
    }
    const waitOutput = () =>
      page.waitForFunction(
        () => document.querySelector("#work textarea[readonly]")?.value,
      );
    const stats = async (expected) => {
      const values = await q("#work .mk-stats > div").evaluateAll((tiles) =>
        Object.fromEntries(
          tiles.map((tile) => [
            tile.querySelector("small").textContent,
            tile.firstChild.textContent,
          ]),
        ),
      );
      assert.deepEqual(values, expected);
    };
    function transform(index, note, filename, scenarios) {
      tool(index, note, async () => {
        assert.deepEqual(
          await q("#work select option").allTextContents(),
          scenarios.map(([option]) => option),
        );
        for (const [option, text, expected] of scenarios) {
          await mode(option);
          await input(text);
          await display(expected);
        }
        await check(scenarios.at(-1)[2], filename);
      });
    }

    tool(
      3,
      "Preserves duplicate keys and integers larger than 2^53 in both formats. Invalid JSON clears the result.",
      async () => {
        const compact = '{"id":9007199254740993,"id":"✓"}';
        const pretty = '{\n  "id": 9007199254740993,\n  "id": "✓"\n}';
        await mode("Pretty print");
        await input(compact);
        await check(pretty, "data.json");
        await input("{oops");
        await rejected();
        await mode("Minify");
        await input(pretty);
        await check(compact, "data.json");
      },
    );

    tool(
      7,
      "Checked multilingual words, symbols, selected passage, reading time and clear.",
      async () => {
        await fill("Your text", "Café 42!!\n\nβ 🌙.");
        const report = await check(
          /^4 words\n15 characters\n11 non-space characters\n3 lines\n2 spaces\n4 whitespace characters\n5 letters\n2 digits\n4 special characters/,
          "MunchKit-counts.txt",
        );
        assert.match(
          report,
          /2 paragraphs\n1 min read\n! × 2\n🌙 × 1\n\. × 1$/,
        );
        await field("Your text").focus();
        await field("Your text").evaluate((el) => el.setSelectionRange(0, 4));
        await page.getByText("Selected passage", { exact: true }).waitFor();
        mark("Selected passage");
        await check(
          /^1 word\n4 characters\n4 non-space characters/,
          "MunchKit-counts.txt",
        );
        await click("Clear");
        assert.equal(await field("Your text").inputValue(), "");
        assert.match(await result(), /^0 words\n0 characters/);
        await fill("Your text", "word ".repeat(221));
        assert.match(await result(), /2 min read$/);
        await click("Clear");
      },
    );

    tool(
      9,
      "Opened CSV and JSON files, preserved quoted commas and embedded CRLF, rejected duplicate headers and tested both exports.",
      async () => {
        const file = async (name, text, mimeType) => {
          const [chooser] = await Promise.all([
            page.waitForEvent("filechooser"),
            q("#work input[type=file]").click(),
          ]);
          await chooser.setFiles({ name, mimeType, buffer: Buffer.from(text) });
          mark("Choose a file");
          await waitOutput();
        };
        const records = [
          { id: "001", val: "line\r\n2" },
          { id: "002", val: "a,b" },
        ];
        await file(
          "sample.csv",
          'id,val\r\n001,"line\r\n2"\r\n002,"a,b"',
          "text/csv",
        );
        assert.equal(await q("#work select").inputValue(), "CSV to JSON");
        await check(JSON.stringify(records, null, 2), "table.json");
        await file(
          "sample.json",
          JSON.stringify([{ id: "001", v: "a,b" }, { v: "✓" }]),
          "application/json",
        );
        assert.equal(await q("#work select").inputValue(), "JSON to CSV");
        await check('id,v\n001,"a,b"\n,✓', "table.csv");
        await mode("CSV to JSON");
        await input("a,a\n1,2");
        await rejected();
        await input("a,b\nz,1");
        assert.deepEqual(JSON.parse(await result()), [{ a: "z", b: "1" }]);
        await mode("JSON to CSV");
        await input('[{"a":"x","b":"y"}]');
        await display("a,b\nx,y");
      },
    );

    tool(
      10,
      "Checked group toggles, count limits, exclusions, regeneration, both private copy actions and long output wrapping.",
      async () => {
        const value = () => q(".pw-preview output").textContent();
        const toggle = async (name) => {
          await field(name).click();
          mark(name);
        };
        const length = "Length · 8–256";
        await fill(length, 7);
        await rejected(/8–256/);
        assert.equal(await value(), "");
        await fill(length, 256);
        await fill("Minimum numbers", 35);
        await fill("Minimum special", 24);
        await toggle("Exclude similar characters (0 O 1 I l)");
        await resize(540, 400);
        const password = await value();
        assert.equal(password.length, 256);
        assert.doesNotMatch(password, /[0O1Il]/);
        assert.ok(
          password.match(/\d/g).length >= 35 &&
            password.match(/[^A-Za-z\d]/g).length >= 24,
        );
        await click("Generate another");
        assert.notEqual(await value(), password);
        await copy(await value());
        for (const label of ["!@#$%^&*-_+=", "0–9", "a–z"]) await toggle(label);
        assert.ok(await field("Minimum special").isDisabled());
        assert.ok(await field("Minimum numbers").isDisabled());
        assert.match(await value(), /^[A-Z]{256}$/);
        await toggle("A–Z");
        await rejected(/at least one/);
        await toggle("a–z");
        await click("Passphrase");
        await fill("Words · 5–20", 6);
        await fill("Separator", "::");
        const phrase = await value();
        assert.equal(phrase.split("::").length, 6);
        assert.ok(
          phrase.split("::").every((word) => /^[A-Z][a-z]+\d?$/.test(word)),
        );
        assert.equal(phrase.match(/\d/g).length, 1);
        await toggle("Capitalize words");
        await toggle("Include a number");
        await click("Generate another");
        assert.match(await value(), /^[a-z]+(?:::[a-z]+){5}$/);
        await copy(await value());
        await click("Password");
        assert.match(await value(), /^[a-z]{256}$/);
      },
    );

    tool(
      21,
      "Verified headings, inline formatting, table cells, dropped unsupported markup and exact Markdown source.",
      async () => {
        const text =
          "# Field notes\n\n**Bold** and *italic*.\n\n| ID | Test |\n| --- | --- |\n| 12 | ✓ |\n\n<button>Example</button>";
        await fill("Markdown", text);
        for (const [selector, label] of [
          ["h1", "Field notes"],
          ["strong", "Bold"],
          ["em", "italic"],
          ["td:last-child", "✓"],
        ])
          assert.equal(await q("#preview " + selector).textContent(), label);
        assert.equal(await q("#preview button").count(), 0);
        assert.equal((await download("Save .md", "notes.md")).toString(), text);
      },
    );

    transform(22, "Checked all four cases with accented text.", "result.txt", [
      ["UPPERCASE", "Élan test", "ÉLAN TEST"],
      ["lowercase", "ÉLAN TEST", "élan test"],
      ["Title Case", "éLAN teST", "Élan Test"],
      ["slug-case", "  Élan #2 & 3!", "élan-2-3"],
    ]);
    transform(
      23,
      "Numbering and removal preserve intentional blank lines.",
      "lines.txt",
      [
        ["Add numbers", "one\n\nthree", "1. one\n2. \n3. three"],
        ["Remove numbers", "1. one\n2. \n3. three", "one\n\nthree"],
      ],
    );
    transform(
      24,
      "Verified both separators and composed accents across lines.",
      "slugs.txt",
      [
        ["Hyphens", "Cafe\u0301 10% \n東京 2", "café-10\n東京-2"],
        [
          "Underscores",
          "Ready? Set!  Go\nCafe\u0301 10%",
          "ready_set_go\ncafé_10",
        ],
      ],
    );
    transform(
      25,
      "Verified order, duplicate handling, trimming and empty lines.",
      "result.txt",
      [
        ["Remove duplicates", "one\ntwo\none", "one\ntwo"],
        ["Sort A–Z", "d\nc\na", "a\nc\nd"],
        ["Trim and remove blanks", " a \n \t \n b  ", "a\nb"],
        ["Reverse", "a\nb\nc", "c\nb\na"],
      ],
    );
    tool(
      26,
      "Preserved literal dollar signs and punctuation and verified removal.",
      async () => {
        await fill("Original", "a.b.c");
        await fill("Find", ".");
        await display("abc");
        await fill("Replace with", "$&$1");
        await check("a$&$1b$&$1c", "result.txt");
        await fill("Find", "");
        await display("a.b.c");
      },
    );

    tool(
      27,
      "Traversed all 436 reference rows, expanded every entry, checked source targets offline, verified both filtered and complete TSV exports.",
      async () => {
        const count = q(".abi [role=status]");
        const summaries = q(".abi summary");
        const exportName = "Export matches (TSV)";
        const exportTable = async () => {
          const lines = (await download(exportName, "mips-o32.tsv"))
            .toString()
            .split("\n");
          assert.equal(
            lines.shift(),
            "Number\tHex\tName\tEntry point\tArguments\tSource",
          );
          return lines.map((line) => line.split("\t"));
        };
        assert.ok(await btn("Previous").isDisabled());
        const rows = [];
        for (;;) {
          const pageCount = await summaries.count();
          assert.equal(
            await count.textContent(),
            rows.length + 1 + "–" + (rows.length + pageCount) + " of 436",
          );
          for (let i = 0; i < pageCount; i++) await summaries.nth(i).click();
          mark("Expand entry details");
          const visible = await q(".abi details[open]").evaluateAll(
            (elements) =>
              elements.map((details) => {
                const row = details.closest("tr").cells;
                const a = details.querySelector("a");
                return [
                  row[0].textContent,
                  row[1].textContent,
                  details.querySelector("summary").textContent,
                  details.querySelector("code").textContent,
                  row[3].textContent,
                  a.getAttribute("href"),
                  a.target,
                  a.rel,
                ];
              }),
          );
          assert.equal(visible.length, pageCount);
          for (const row of visible) {
            assert.equal(row[1], "0x" + Number(row[0]).toString(16));
            assert.ok(row.slice(0, 6).every(Boolean));
            assert.match(
              row[5],
              /^https:\/\/github\.com\/torvalds\/linux\/blob\/v6\.12\/arch\/mips\/kernel\/syscalls\/syscall_o32\.tbl#L\d+$/,
            );
            assert.deepEqual(row.slice(6), ["_blank", "noopener noreferrer"]);
            rows.push(row.slice(0, 6));
          }
          if (await btn("Next").isDisabled()) break;
          await click("Next");
        }
        assert.equal(new Set(rows.map((row) => row[0])).size, 436);
        await click("Previous");
        assert.equal(await count.textContent(), "361–400 of 436");
        await resize(540, 430);
        const time = rows.find((row) => row[2] === "time");
        for (const key of ["__NR_time", time[0], time[1]]) {
          await fill("Name, decimal or hex", key);
          assert.ok((await summaries.allTextContents()).includes(time[2]));
        }
        assert.deepEqual(await exportTable(), [time]);
        await fill("Name, decimal or hex", "no_such_entry");
        assert.equal(await count.textContent(), "0 matches");
        assert.ok(await btn(exportName).isDisabled());
        await click("Reset");
        for (const [name, total] of [
          ["Mapped handlers", 403],
          ["Not implemented", 33],
          ["All entries", 436],
        ]) {
          await mode(name);
          assert.equal(
            await count.textContent(),
            "1–" + Math.min(40, total) + " of " + total,
          );
        }
        await click("Reset");
        assert.deepEqual(await exportTable(), rows);
      },
    );

    const sample = 'Café 💚: "+" & /\nsecond line';
    for (const [index, encode] of [
      [28, (s) => Buffer.from(s).toString("base64")],
      [29, encodeURIComponent],
    ]) {
      tool(
        index,
        "Round-tripped Unicode, punctuation and a newline. Rejected malformed input.",
        async () => {
          await mode("Encode");
          await input(sample);
          const encoded = await check(encode(sample), "result.txt");
          await mode("Decode");
          await input("%zz");
          await rejected();
          await input(encoded);
          await check(sample, "result.txt");
        },
      );
    }
    tool(
      30,
      "Checked UUID v4 format and uniqueness across two batches and the upper limit.",
      async () => {
        await fill("Quantity", 501);
        await rejected();
        await fill("Quantity", 500);
        const before = (await result()).split("\n");
        await click("Generate IDs");
        const values = (await check(/^[0-9a-f-]+/, "result.txt")).split("\n");
        assert.equal(values.length, 500);
        assert.equal(new Set([...before, ...values]).size, 1000);
        for (const id of values)
          assert.match(
            id,
            /^[a-f\d]{8}-(?:[a-f\d]{4}-)4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/,
          );
      },
    );

    tool(
      34,
      "Checked ISO, Unix seconds, milliseconds and a non-leap February.",
      async () => {
        await mode("Auto");
        await input("2023-02-29");
        await rejected(/ISO/);
        await input("1970-01-01T00:00:01.001Z");
        const iso = await result();
        assert.match(
          iso,
          /^1970-01-01T00:00:01\.001Z\n.+\n1\.001 seconds\n1001 milliseconds$/,
        );
        await mode("Seconds");
        await input("1.001");
        await display(iso);
        await mode("Milliseconds");
        await input("1001");
        await check(iso, "timestamp.txt");
      },
    );

    tool(
      35,
      "Verified leap-day and reversed dates, singular label and missing date.",
      async () => {
        const days = () => q("#work .result").textContent();
        await fill("Start", "2024-02-28");
        await fill("End", "2024-03-01");
        assert.equal(await days(), "2 days apart");
        await resize(540, 420);
        await fill("End", "2024-02-27");
        assert.equal(await days(), "1 day apart");
        await fill("End", "");
        assert.equal(await days(), "Choose two dates.");
      },
    );

    tool(
      36,
      "Checked three percentage modes, decrease and division by zero.",
      async () => {
        const value = () => q("#work .result").textContent();
        await fill("A", 80);
        await fill("B", 60);
        for (const [option, answer] of [
          ["A percent of B", "48"],
          ["A as a percent of B", "133.333333333%"],
          ["Change from A to B", "-25%"],
        ]) {
          await mode(option);
          assert.equal(await value(), answer);
        }
        await fill("A", 0);
        assert.match(await value(), /division by zero/);
      },
    );

    tool(
      37,
      "Verified decimal and binary conversion factors in all seven modes and rejected negative sizes.",
      async () => {
        await fill("Size", -1);
        await rejected();
        await fill("Size", 1);
        const factors = {
          B: 1,
          KB: 1000,
          MB: 1e6,
          GB: 1e9,
          KiB: 1024,
          MiB: 1048576,
          GiB: 1073741824,
        };
        for (const [unit, bytes] of Object.entries(factors)) {
          await mode(unit);
          const lines = (await result()).split("\n");
          assert.equal(lines.length, 7);
          for (const line of lines) {
            const [number, output] = line.split(" ");
            assert.ok(
              Math.abs((Number(number) * factors[output]) / bytes - 1) < 1e-10,
            );
          }
        }
        await check(
          /^1073741824 B\n.*\n.*\n.*\n1048576 KiB\n1024 MiB\n1 GiB$/,
          "result.txt",
        );
      },
    );

    const first = "https://example.test/wiki_(abc)",
      second = "http://other.example.test/?x=2";
    const notes = "((" + first + ")). [" + second + "] " + first;
    transform(
      38,
      "Verified unique URLs, duplicates and hostnames with nested punctuation.",
      "links.txt",
      [
        ["Unique URLs", notes, first + "\n" + second],
        ["Every occurrence", notes, first + "\n" + second + "\n" + first],
        ["Hosts", notes, "example.test\nother.example.test"],
      ],
    );
    tool(
      39,
      "Checked every line of multi-line additions and removals, word highlighting and identical drafts.",
      async () => {
        await mode("Lines");
        await fill("Original", "same\nold\nremoved\n");
        await fill("Revision", "same\nnew\nadded\n");
        await check("  same\n− old\n− removed\n+ new\n+ added", "changes.txt");
        await mode("Words");
        await fill("Original", "red house");
        await fill("Revision", "blue house");
        assert.equal(await q(".mk-diff del").textContent(), "red");
        assert.equal(await q(".mk-diff ins").textContent(), "blue");
        await check("− red\n+ blue\n   house", "changes.txt");
        await fill("Revision", "red house");
        assert.equal(await q("#status").textContent(), "Identical drafts.");
      },
    );

    tool(
      40,
      "Checked paragraph counts, exact word counts and range validation.",
      async () => {
        await fill("Paragraphs", 0);
        await rejected();
        await fill("Paragraphs", 3);
        await fill("Words per paragraph", 13);
        const paragraphs = (
          await check(/^Lorem ipsum/, "placeholder.txt")
        ).split("\n\n");
        assert.equal(paragraphs.length, 3);
        for (const paragraph of paragraphs) {
          assert.equal(paragraph.split(" ").length, 13);
          assert.match(paragraph, /\.$/);
        }
      },
    );

    transform(
      41,
      "Round-tripped literal quotes, Unicode and newline escapes.",
      "string.txt",
      [
        ["Escape", sample, JSON.stringify(sample)],
        ["Unescape", JSON.stringify(sample), sample],
      ],
    );
    const hex = Buffer.from(sample).toString("hex");
    transform(
      42,
      "Verified UTF-8 bytes, uppercase hex and separators.",
      "hex.txt",
      [
        ["Encode", sample, hex],
        ["Decode", hex.toUpperCase().match(/../g).join(" "), sample],
      ],
    );

    tool(
      43,
      "Checked exact integer conversion beyond 2^53, invalid digits and signed base 36.",
      async () => {
        await fill("Integer", "9007199254740993");
        await display("20000000000001");
        await fill("From base", 2);
        await rejected(/Invalid digit/);
        await fill("From base", 36);
        await fill("To base", 2);
        await fill("Integer", "-zz");
        await check("-" + (1295).toString(2), "number.txt");
      },
    );

    tool(
      44,
      "Verified combining marks, an astral code point, a newline and UTF-8 bytes.",
      async () => {
        await input("e\u0301🌙\n");
        await check(
          '"e"   U+0065   UTF-8 65\n"́"   U+0301   UTF-8 cc81\n"🌙"   U+1F319   UTF-8 f09f8c99\n"\\n"   U+000A   UTF-8 0a',
          "unicode.txt",
        );
        await input("x".repeat(12001));
        await rejected(/12,000/);
      },
    );

    tool(
      45,
      "Checked repeated keys, fragments, tracker removal, multiple lines and unsupported protocols offline.",
      async () => {
        const link =
          "https://example.test:8443/path?a=x%20y&utm_source=s&a=2#notes";
        await mode("Inspect");
        await input(link);
        assert.deepEqual(JSON.parse(await result()), {
          protocol: "https:",
          hostname: "example.test",
          port: "8443",
          path: "/path",
          parameters: [
            ["a", "x y"],
            ["utm_source", "s"],
            ["a", "2"],
          ],
          fragment: "#notes",
        });
        await mode("Remove trackers");
        await display(link.replace("utm_source=s&", ""));
        await input(link + "\nhttps://other.example.test/?fbclid=abc");
        await mode("Drop query and fragment");
        await check(
          "https://example.test:8443/path\nhttps://other.example.test/",
          "urls.txt",
        );
        await input("ftp://example.test/");
        await rejected();
      },
    );

    tool(
      46,
      "Decoded a synthetic header and payload, checked the unverified status and rejected malformed text.",
      async () => {
        await input("invalid");
        await rejected();
        const header = { alg: "none" },
          payload = { sample: "hello 🌙" };
        const token =
          [header, payload]
            .map((v) => Buffer.from(JSON.stringify(v)).toString("base64url"))
            .join(".") + ".";
        await input(token);
        await check(
          "Header\n" +
            JSON.stringify(header, null, 2) +
            "\n\nPayload\n" +
            JSON.stringify(payload, null, 2) +
            "\n\nSignature unverified.",
          "claims.txt",
        );
      },
    );

    tool(
      47,
      "Checked invalid pattern recovery, global matches, offsets, non-global match and no matches.",
      async () => {
        const pattern = "Pattern without delimiters";
        await fill(pattern, "(");
        await click("Find matches");
        await rejected();
        await fill(pattern, "cat");
        await fill("Flags", "gi");
        await fill("Sample text", "Cat and cat");
        await click("Find matches");
        await waitOutput();
        await check('0  "Cat"\n8  "cat"', "matches.txt");
        await fill("Flags", "");
        await click("Find matches");
        await waitOutput();
        await display('8  "cat"');
        assert.match(await q("#status").textContent(), /^1 match shown/);
        await fill("Sample text", "dog");
        await click("Find matches");
        await page.waitForFunction(() =>
          document.querySelector("#status").textContent.startsWith("0 match"),
        );
        await display("");
      },
    );

    tool(
      48,
      "Verified synthetic text encryption, fresh ciphertext, confirmation mismatch, wrong passphrase and recovery from downloaded bytes.",
      async () => {
        const label = "Message or MunchKit ciphertext",
          demo = "Synthetic sample for this run";
        await mode("Encrypt");
        await fill(label, sample);
        await fill("Passphrase", demo);
        await click("Encrypt");
        await rejected(/Match both/);
        await fill("Confirm passphrase", demo);
        await click("Encrypt");
        await waitOutput();
        const ciphertext = await check(/^TUswM/, "MunchKit-message.txt");
        const bytes = Buffer.from(ciphertext, "base64");
        assert.equal(bytes.subarray(0, 4).toString(), "MK01");
        assert.equal(bytes.length, Buffer.byteLength(sample) + 48);
        await click("Encrypt");
        await waitOutput();
        assert.notEqual(await result(), ciphertext);
        await mode("Decrypt");
        assert.ok(await field("Confirm passphrase").isHidden());
        await fill(label, ciphertext);
        await fill("Passphrase", "Another synthetic example");
        await click("Decrypt");
        await rejected(/Wrong passphrase/);
        await fill("Passphrase", demo);
        await click("Decrypt");
        await waitOutput();
        await check(sample, "MunchKit-message.txt");
      },
    );

    for (const hmac of [false, true]) {
      tool(
        hmac ? 51 : 50,
        "Compared SHA-256, SHA-384 and SHA-512 against independent Node crypto results on UTF-8 data.",
        async () => {
          const action = hmac ? "Calculate HMAC" : "Calculate digest";
          const demo = "sample text for the audit";
          await fill("Message (UTF-8)", sample);
          if (hmac) {
            await click(action);
            await rejected(/key/);
            await fill("Key (UTF-8)", demo);
            assert.equal(await q("#status").textContent(), "");
          }
          for (const bits of [256, 384, 512]) {
            await mode("SHA-" + bits);
            await display("");
            await click(action);
            await waitOutput();
            const digest = hmac
              ? createHmac("sha" + bits, demo)
              : createHash("sha" + bits);
            await check(digest.update(sample).digest("hex"), "digest.txt");
          }
          await fill("Message (UTF-8)", "changed");
          await display("");
        },
      );
    }

    tool(
      143,
      "Exercised every measure and source unit. Verified unit identities, conversion factors and temperature offsets.",
      async () => {
        // Independently check how many base units correspond to one source unit.
        const groups = {
          Length: {
            m: 1,
            km: 1000,
            cm: 0.01,
            mm: 0.001,
            in: 0.0254,
            ft: 0.3048,
            yd: 0.9144,
            mi: 1609.344,
          },
          Area: {
            "m²": 1,
            "cm²": 0.0001,
            "km²": 1e6,
            "ft²": 0.09290304,
            acre: 4046.8564224,
            ha: 10000,
          },
          Mass: {
            kg: 1,
            g: 0.001,
            mg: 1e-6,
            lb: 0.45359237,
            oz: 0.028349523125,
            t: 1000,
          },
          Volume: {
            L: 1,
            mL: 0.001,
            "m³": 1000,
            "US gal": 3.785411784,
            "US cup": 0.2365882365,
            "US fl oz": 0.0295735295625,
          },
          Temperature: { "°C": 100, "°F": 212, K: 373.15 },
          Speed: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, knot: 1852 / 3600 },
          Time: { s: 1, ms: 0.001, min: 60, h: 3600, day: 86400, week: 604800 },
          Energy: { J: 1, kJ: 1000, kcal: 4184, Wh: 3600, kWh: 3600000 },
          Pressure: {
            Pa: 1,
            kPa: 1000,
            bar: 100000,
            atm: 101325,
            psi: 6894.757293168,
          },
        };
        const type = "#work select[name=measure]";
        const source = "#work select[name=from]";
        assert.deepEqual(
          await q(type + " option").allTextContents(),
          Object.keys(groups),
        );
        for (const [group, units] of Object.entries(groups)) {
          await mode(group, type);
          const temperature = group === "Temperature";
          await fill("Value", 1);
          assert.deepEqual(
            await q(source + " option").allTextContents(),
            Object.keys(units),
          );
          for (const [from, factor] of Object.entries(units)) {
            await mode(from, source);
            if (temperature) await fill("Value", factor);
            const lines = (await result()).split("\n");
            assert.equal(lines.length, Object.keys(units).length);
            for (const line of lines) {
              const [number, ...rest] = line.split(" ");
              const target = units[rest.join(" ")];
              const expected = temperature ? target : factor / target;
              assert.ok(Math.abs(Number(number) / expected - 1) < 1e-10, line);
            }
          }
        }
        await check(/1 psi$/, "units.txt");
        await mode("Temperature", type);
        await mode("K", source);
        await fill("Value", "0.000000000001");
        assert.match(await result(), /\n1e-12 K$/);
      },
    );

    tool(
      144,
      "Verified fixed payments, principal and interest, final balance, zero rate and a 1,200-month schedule.",
      async () => {
        for (const [amount, rate, months, expected] of [
          [1200, 0, 6, "200.00"],
          [1200, 12, 2, "609.01"],
          [10000, 50, 1200, "416.67"],
        ]) {
          await fill("Amount borrowed", amount);
          await fill("Annual rate (%)", rate);
          await fill("Months", months);
          const payment =
            rate === 0
              ? amount / months
              : (amount * (rate / 1200)) /
                (1 - Math.pow(1 + rate / 1200, -months));
          await stats({
            "Per month": expected,
            "Total interest": (payment * months - amount).toFixed(2),
            "Total paid": (payment * months).toFixed(2),
          });
          const rows = (
            await download("Download payment schedule", "schedule.csv")
          )
            .toString()
            .split("\r\n");
          assert.equal(
            rows.shift(),
            "Month,Payment,Principal,Interest,Balance",
          );
          assert.equal(rows.length, months);
          let balance = amount;
          for (const [index, row] of rows.entries()) {
            const [month, paid, principal, interest, left] = row
              .split(",")
              .map(Number);
            assert.equal(month, index + 1);
            assert.equal(paid, Number(expected));
            assert.ok(Math.abs(balance - principal - left) < 0.011);
            assert.ok(Math.abs((balance * rate) / 1200 - interest) < 0.011);
            assert.ok(Math.abs(principal + interest - paid) < 0.011);
            assert.ok(left >= 0 && left <= balance);
            balance = left;
          }
          assert.equal(balance, 0);
        }
        await fill("Months", 0);
        await rejected();
      },
    );

    tool(
      145,
      "Checked leap-day anniversaries, shorter months and a future birth date.",
      async () => {
        await fill("Date of birth", "2020-02-29");
        await fill("As of", "2021-02-28");
        await stats({
          Years: "1",
          Months: "0",
          Days: "0",
          "Total days": "365",
        });
        await fill("As of", "2019-01-01");
        await rejected();
        await fill("Date of birth", "2024-01-31");
        await fill("As of", "2024-03-02");
        await stats({ Years: "0", Months: "1", Days: "2", "Total days": "31" });
      },
    );

    tool(
      146,
      "Checked duration addition, negative subtraction, overnight clocks and invalid clock hours.",
      async () => {
        const a = "A (H:MM:SS)",
          b = "B (H:MM:SS)";
        const duration = (time, hours, seconds) =>
          stats({ Duration: time, "Decimal hours": hours, Seconds: seconds });
        await mode("Add");
        await fill(a, "1:45");
        await fill(b, "2:15:00");
        await duration("04:00:00", "4", "14400");
        await mode("Subtract");
        await duration("−00:30:00", "-0.5", "-1800");
        await mode("Time between clocks");
        await fill(a, "24:00");
        await rejected(/23:59:59/);
        await fill(a, "23:45");
        await fill(b, "00:15");
        await duration("00:30:00", "0.5", "1800");
      },
    );

    tool(
      147,
      "Checked reduced ratio, matching pixels, invalid width and a one-pixel target.",
      async () => {
        await fill("Width (px)", 3840);
        await fill("Height (px)", 2160);
        await fill("Target width (px)", 1024);
        await stats({ Ratio: "16:9", "Target pixels": "1024 × 576" });
        await fill("Width (px)", 0);
        await rejected();
        await fill("Width (px)", 10000);
        await fill("Height (px)", 1);
        await fill("Target width (px)", 1);
        await stats({ Ratio: "10000:1", "Target pixels": "1 × 1" });
      },
    );

    tool(
      148,
      "Verified inches, centimeters and millimeters, invalid density and long dimensions.",
      async () => {
        await fill("Width (px)", 2400);
        await fill("Height (px)", 3000);
        await fill("Pixels per inch", 0);
        await rejected();
        await fill("Pixels per inch", 300);
        await stats({
          Inches: "8.00 × 10.00",
          Centimeters: "20.32 × 25.40",
          Millimeters: "203.20 × 254.00",
        });
        await fill("Width (px)", 100000000);
        await fill("Height (px)", 100000000);
        await fill("Pixels per inch", 1);
        await resize(540, 380);
      },
    );

    assert.equal(jobs.size, 37);
    for (const index of requested)
      assert.ok(jobs.has(index), "Unknown utility " + index);
    const errors = [];
    for (const [index, run] of jobs) {
      if (requested.size && !requested.has(index)) continue;
      try {
        await run();
      } catch (error) {
        console.error("Utility " + index + ": " + error.stack);
        errors.push(index);
      }
    }
    assert.deepEqual(errors, [], "Some utility checks failed");
  },
);
