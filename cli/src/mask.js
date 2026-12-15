// Masks secrets in a turn before it is uploaded. log.jsonl is never rewritten; only the copy that leaves the machine.
// server/spookling_memory/hooks.py (PATTERNS) holds the same list in the same order; both are tested against
// cli/test/fixtures/secret-vectors.json, so the two cannot drift. Change one, change the other.
const MASK = '[secret]';

// A turn is cut to 30000 characters before it leaves, so only that much plus a margin is ever masked. Some patterns
// rescan a long run from each start (quadratic in the worst case); this bound makes that a few million steps at most.
// The backend refuses a turn over 32,000 characters (MAX_TURN_TEXT in team-memory-service.ts). A turn is cut at TURN_CAP and ends
// with "…" (one character); the server's local copy keeps up to TURN_CAP + 2 (it ends " …"), so it never keeps less than is sent.
export const TURN_CAP = 30000;
export const MASK_INPUT_MAX = TURN_CAP + 256;

// the \b[\w.-]{0,40} prefix and suffix are bounded so a long "a.a.a." run cannot make the keyword search quadratic
const NAME = '(?:secret|token(?!i[sz])|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)';

// the prose rule's guards: a value that reads as a word, a template, a sequence, a UUID or a dummy is left alone
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SEQUENCES = [`${UPPER}${UPPER}0123456789+/`, `0123456789${UPPER}${UPPER}+/`, '0123456789ABCDEF'.repeat(2)]; // detect-secrets is_sequential_string
const TEMPLATE = /^(?:\$\{.*\}|\$\w+|\{\{.*\}\}|<.*>|%\w+%|@\w+@)$/; // gitleaks allowlist, detect-secrets is_templated_secret
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const DUMMY = new Set(['changeme', 'password', 'example', 'placeholder', 'redacted', 'dummy', 'xxxxxx', 'secret', 'null', 'none', 'true', 'false']);
// a fact about a secret, not its value: "the token budget is 200000". It starts the phrase ("the password for the token
// budget" is a password), and no secret is named after it ("the token budget password"). A URL alone is no fact: a webhook's URL is its secret,
// and so is a secret's endpoint ("the token endpoint" is public, "the secret endpoint" is a webhook).
const METADATA = /^(?!secret[ \t]+endpoint)(?:passw(?:or)?d|passphrase|passcode|pwd|secret|token|(?:api|access)[ _-]?key|key|credentials?)(?:[ \t]+key)?[ \t]+(?:budget|limit|count|usage|length|size|expir(?:y|es|ation)|date|lifetime|ttl|policy|cost|window|rotation|endpoint|manager|hashing|algorithm|encryption|encoding|format)\b(?!.*\b(?:passw(?:or)?d|passphrase|passcode|pwd|secret|token|key|credentials?)\b)/i;

const PROSE = /\b(?:passw(?:or)?d|passphrase|passcode|pwd|secret|token|api[ _-]?key|access[ _-]?key|credentials?)\b[ \t\w.-]{0,30}?\s(?:is|was|are|=|:)\s+(?:"([^"\n]{6,})"|'([^'\n]{6,})'|`([^`\n]{6,})`|[`'"]?([^\s`'"]{6,}))/gi;

function notSecret(value) {
  return !value || value === MASK || DUMMY.has(value.toLowerCase()) || /^[A-Za-z_. -]+$/.test(value)
    || TEMPLATE.test(value) || UUID.test(value) || SEQUENCES.some((s) => s.includes(value.toUpperCase()));
}

// a value in quotes is all of it; one without runs to the next space. It is always the end of the match, quote aside
function prose(match, double, single, tick, bare) {
  const quoted = double ?? single ?? tick;
  const value = quoted ?? bare.replace(/[.,;:!?)]+$/, '');
  const start = match.lastIndexOf(quoted ?? bare);
  if (notSecret(value) || METADATA.test(match.slice(0, start))) {
    // a quoted value let through can still hold "the password is X": the match took it, so look inside
    return quoted ? match.slice(0, start) + quoted.replace(new RegExp(PROSE.source, PROSE.flags), prose) + match.slice(start + quoted.length) : match;
  }
  return match.slice(0, start) + MASK + match.slice(start + value.length);
}

const PATTERNS = [
  // a private key block; one cut off by the turn cap has no END line, so it runs to the end of the text
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|(?![\s\S]))/g, MASK],
  [/\bauthorization\s*[:=]\s*(?:bearer|basic|token)\s+\S+/gi, MASK],
  [/\b(?:set-)?cookie\s*:\s*[^\r\n]+/gi, MASK],
  [/\beyJ[A-Za-z0-9_-]{5,1000}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, MASK], // JWT: header.payload.signature
  [/\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s:/@]+:[^\s/]+@/gi, `$1${MASK}@`], // scheme://user:pass@host; pass runs to the last @
  [/([?&](?:token|access_token|api[_-]?key|key|password|secret|sig|signature)=)[^&\s#]+/gi, `$1${MASK}`],
  [/(\bcurl\b[^\n]{0,500}?\s-u\s+)\S+:\S+/gi, `$1${MASK}`], // curl -u user:pass (-u within 500 characters of curl, so a long run of "curl" is not rescanned to the end of the line from each one)
  [/\b(?:sk-[A-Za-z0-9_-]{20,}|A[KS]IA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{30,})\b/g, MASK], // OpenAI and Anthropic, AWS, GitHub
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, MASK],
  [/\bglpat-[A-Za-z0-9_-]{20,}/g, MASK],
  [/\bnpm_[A-Za-z0-9]{30,}/g, MASK],
  [/\bhf_[A-Za-z0-9]{30,}/g, MASK],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, MASK],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, MASK],
  [/\bxox[abeoprs]-[A-Za-z0-9-]{8,}/g, MASK], // Slack
  [/\b[sr]k_(?:live|test)_[A-Za-z0-9]{8,}/g, MASK], // Stripe secret and restricted keys
  [/\bwhsec_[A-Za-z0-9]{16,}/g, MASK],
  [/\bspk_[A-Za-z0-9_-]{20,}/g, MASK], // our own tokens
  // NAME=value, name: value, "apiKey": "value"; the = or : must follow the name, so "the token is valid" is left alone;
  // a value an earlier pattern already masked (?token=[secret]&page=2) is not eaten again
  [new RegExp(`\\b[\\w.-]{0,40}${NAME}[\\w.-]{0,40}["']?\\s*[=:]\\s*(?!\\[secret\\])(?:"[^"]*"|'[^']*'|\\S+)`, 'gi'), MASK],
  // prose, "the db password is X": only X is masked, unless it reads as a word, a template or a dummy (gitleaks generic-api-key
  // shape, with a copula, since no scanner covers prose)
  [PROSE, prose],
];

// Only the first MASK_INPUT_MAX characters are masked and returned: callers cut a turn to TURN_CAP afterwards,
// so nothing past the margin is ever used. Mask first and cut second, so no secret is cut in half and left readable.
export function maskSecrets(text) {
  let out = String(text ?? '');
  if (out.length > MASK_INPUT_MAX) out = out.slice(0, MASK_INPUT_MAX);
  for (const [re, to] of PATTERNS) out = out.replace(re, to);
  return out;
}

// mask, then cut to the turn cap, ending a cut turn with "…": what a turn becomes before it is uploaded. A text the local
// log already cut (TURN_CAP plus its " …") is sent as it is.
export function maskTurn(text, cap = TURN_CAP) {
  const out = maskSecrets(text);
  return out.length > cap + 2 ? `${out.slice(0, cap).trimEnd()}…` : out;
}
