/**
 * Remove credentials from text that can cross a log or API boundary.
 *
 * Field-aware rather than an entropy detector: an entropy rule destroys useful ids (every Solana mint looks random)
 * while still missing short real credentials. The caller names its own secrets (`secrets`), which are removed verbatim
 * and URI-encoded wherever they appear; the rules below catch the usual places a credential leaks into a message.
 */

const SENSITIVE_QUERY_KEYS = /(?:^|[-_])(?:api[-_]?key|access[-_]?token|refresh[-_]?token|auth(?:orization)?|password|secret|signature|sig|token|credential|key)(?:$|[-_])/i;
const URL_IN_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;

export function redact(value: unknown, secrets: readonly string[] = []): string {
  let text = String(value ?? "");
  for (const secret of secrets) {
    // A secret this short would also match ordinary words; the rules below still cover its usual places.
    if (secret.length < 8) continue;
    for (const candidate of new Set([secret, encodeURIComponent(secret)])) {
      text = text.split(candidate).join("[REDACTED]");
    }
  }

  return text
    .replace(URL_IN_TEXT, (raw) => {
      try {
        const url = new URL(raw);
        if (url.username || url.password) {
          url.username = "[REDACTED]";
          url.password = "[REDACTED]";
        }
        for (const [name] of url.searchParams) {
          if (SENSITIVE_QUERY_KEYS.test(name)) url.searchParams.set(name, "[REDACTED]");
        }
        return url.toString().replaceAll("%5BREDACTED%5D", "[REDACTED]");
      } catch {
        return raw;
      }
    })
    .replace(/(\bauthorization\b\s*[:=]\s*)(?:(?:Basic|Bearer)\s+)?[^\s"',;]+/gi, "$1[REDACTED]")
    .replace(/\bBearer\s+[^\s"',;]+/gi, "Bearer [REDACTED]")
    .replace(
      /(["']?\b(?:[a-z0-9]+[_-])*(?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|password|secret|signature|token|credential)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,
      "$1[REDACTED]",
    )
    // CoinGecko keys carry a fixed prefix.
    .replace(/\bCG-[A-Za-z0-9]{8,}/g, "[REDACTED]")
    // One line per message: an upstream cannot forge a second log line.
    .replace(/[\r\n\t]+/g, " ");
}
