const encoder = new TextEncoder();
export const maxInput = 16 * 1024 ** 2;
const invalidSource =
  "Choose an intact, unrestricted PDF with no digital signatures.";
const invalidOutput = "Could not verify the protected PDF. No copy was saved.";

// Only deliberate, user-facing messages may leave the worker. The qpdf result
// can contain passwords, source bytes and other confidential diagnostics.
export class ProtectionError extends Error {}
function requireValue(ok, message) {
  if (!ok) throw new ProtectionError(message);
}

function validPassword(value, missing) {
  requireValue(typeof value === "string" && value.trim(), missing);
  requireValue(
    value.length <= 127 &&
      encoder.encode(value).length <= 127 &&
      !/[\p{Cc}\p{Cs}]/u.test(value),
    "Use up to 127 UTF-8 bytes per password, without control characters.",
  );
}

export function validate({
  change,
  current,
  password,
  confirm,
  remove = false,
  restrictions = 0,
  owner,
  confirmOwner,
}) {
  requireValue(
    Number.isInteger(restrictions) &&
      restrictions >= 0 &&
      restrictions <= 3 &&
      (!change || !restrictions),
    "Choose a valid access level.",
  );
  if (change) validPassword(current, "Enter the current PDF password.");
  if (remove) {
    requireValue(change === true, "The current password is required.");
    return;
  }
  validPassword(password, "Enter a new password.");
  requireValue(password === confirm, "The new passwords do not match.");
  requireValue(
    !change || password !== current,
    "Choose a different new password.",
  );
  if (restrictions) {
    validPassword(owner, "Choose a separate owner password.");
    requireValue(owner !== password, "Choose a different owner password.");
    requireValue(owner === confirmOwner, "The owner passwords do not match.");
  }
}

function ownerSecret() {
  // PDF readers may open a file with either credential. Set an independent,
  // random, non-empty owner secret without introducing document restrictions.
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}

async function details(execute, bytes, password, verification = false) {
  const args = password ? ["--password=" + password] : [];
  const result = await execute(
    [
      "--suppress-recovery",
      "--suppress-password-recovery",
      ...args,
      "--json",
      "--json-key=encrypt",
      ...(verification ? [] : ["--json-key=acroform"]),
      "input.pdf",
    ],
    { "input.pdf": bytes },
  );
  requireValue(
    result.exitCode === 0,
    verification
      ? invalidOutput
      : /invalid password|incorrect password/i.test(result.stderr)
        ? password
          ? "The current password was not accepted."
          : "Already protected. Use Change PDF password with the current password."
        : invalidSource,
  );
  const { encrypt, acroform } = JSON.parse(result.stdout);
  if (acroform?.fields?.some((field) => field.fieldtype === "/Sig"))
    throw new ProtectionError("PDFs with signature fields are unsupported.");
  return encrypt;
}

function unrestricted(info) {
  return (
    info.parameters.P === -4 &&
    Object.values(info.capabilities).length >= 9 &&
    Object.values(info.capabilities).every((flag) => flag === true)
  );
}

export async function protect(bytes, options, execute) {
  validate(options);
  requireValue(
    bytes instanceof Uint8Array && bytes.length && bytes.length <= maxInput,
    "Choose a PDF up to 16 MiB.",
  );
  const {
    change,
    current,
    password,
    remove,
    restrictions = 0,
    owner,
  } = options;
  const prior = await details(execute, bytes, change ? current : null);
  if (change) {
    requireValue(
      prior.encrypted === true,
      "This PDF has no password. Use Protect PDF.",
    );
    requireValue(
      prior.userpasswordmatched || prior.ownerpasswordmatched,
      "The current PDF password was not accepted.",
    );
    requireValue(
      unrestricted(prior),
      "Documents with permission restrictions cannot be changed here.",
    );
  } else
    requireValue(
      prior.encrypted === false,
      "Use Change PDF password for protected files.",
    );
  const params = [
    "--suppress-recovery",
    "--suppress-password-recovery",
    "--stream-data=preserve",
    "--password-mode=unicode",
    ...(change ? ["--password=" + current] : []),
    ...(remove
      ? ["--decrypt"]
      : [
          "--encrypt",
          "--user-password=" + password,
          "--owner-password=" + (restrictions ? owner : ownerSecret()),
          "--bits=256",
          ...(restrictions > 0 ? ["--modify=none"] : []),
          ...(restrictions > 1 ? ["--extract=n"] : []),
          ...(restrictions > 2 ? ["--print=none"] : []),
          "--",
        ]),
    "input.pdf",
    "output.pdf",
  ];
  const result = await execute(params, { "input.pdf": bytes });
  const output = result.files["output.pdf"];
  requireValue(result.exitCode === 0 && output?.length, invalidSource);
  requireValue(
    output.length <= 32 * 1024 ** 2,
    "Protected copy exceeds the 32 MiB output limit.",
  );
  if (remove) {
    const opened = await details(execute, output, null, true);
    requireValue(opened.encrypted === false, invalidOutput);
    return output;
  }
  const info = await details(execute, output, password, true),
    p = info.parameters;
  requireValue(
    info.encrypted &&
      info.userpasswordmatched &&
      (restrictions
        ? info.capabilities.modify === false &&
          info.capabilities.extract === restrictions < 2 &&
          info.capabilities.printhigh === restrictions < 3 &&
          info.capabilities.printlow === restrictions < 3 &&
          info.capabilities.accessibility === true
        : unrestricted(info)) &&
      p.R === 6 &&
      p.V === 5 &&
      p.bits === 256 &&
      p.streammethod === "AESv3" &&
      p.stringmethod === "AESv3" &&
      p.filemethod === "AESv3",
    invalidOutput,
  );
  if (restrictions) {
    const checkOwner = await details(execute, output, owner, true);
    requireValue(
      checkOwner.ownerpasswordmatched === true &&
        info.ownerpasswordmatched === false,
      invalidOutput,
    );
  }
  return output;
}
