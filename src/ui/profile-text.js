import { escapeHtml, shortenPubky } from "../lib/utils.js";

export function renderProfileBio(bio = "", mentions = {}) {
  const text = String(bio || "A portable profile for the freedom web.");
  const mentionPattern = /(^|\s)((?:pk:|pubky)([a-z0-9]{52}))/g;
  let html = "";
  let lastIndex = 0;
  let hasMention = false;

  for (const match of text.matchAll(mentionPattern)) {
    const leading = match[1] || "";
    const token = match[2];
    const pubky = match[3];
    const tokenStart = (match.index || 0) + leading.length;
    const tokenEnd = tokenStart + token.length;
    const mentionName = String(mentions?.[pubky]?.name || "").trim();
    const mentionLabel = mentionName ? `@${mentionName}` : `@${shortenPubky(pubky)}`;

    html += escapeHtml(text.slice(lastIndex, tokenStart));
    html += `<a class="profile-card__mention" href="https://pubky.app/profile/${escapeHtml(pubky)}" target="_blank" rel="noreferrer">${escapeHtml(mentionLabel)}</a>`;
    lastIndex = tokenEnd;
    hasMention = true;
  }

  if (!hasMention) return escapeHtml(text);

  return `${html}${escapeHtml(text.slice(lastIndex))}`;
}

function getTagColor(label = "") {
  const normalized = String(label || "").trim();
  const lowerLabel = normalized.toLowerCase();
  const customCases = [
    { name: "bitcoin", color: "#FF9900" },
    { name: "synonym", color: "#FF6600" },
    { name: "bitkit", color: "#FF4400" },
    { name: "pubky", color: "#C8FF00" },
    { name: "blocktank", color: "#FFAE00" },
    { name: "tether", color: "#26A17B" }
  ];

  for (const special of customCases) {
    if (lowerLabel === special.name) {
      return special.color;
    }
  }

  const hash = Array.from(normalized).reduce((value, character) => {
    return character.charCodeAt(0) + ((value << 5) - value);
  }, 0);

  const positiveHash = Math.abs(hash);
  const randomByte = positiveHash & 0xff;
  const randomHex = randomByte.toString(16).padStart(2, "0").toUpperCase();
  const patterns = [
    `FF00${randomHex}`,
    `FF${randomHex}00`,
    `${randomHex}FF00`,
    `${randomHex}00FF`,
    `00${randomHex}FF`,
    `00FF${randomHex}`
  ];

  return `#${patterns[positiveHash % patterns.length]}`;
}

export function renderTagPill(tag, { className = "", count } = {}) {
  const label = String(tag?.label || tag?.name || "").trim();
  if (!label) return "";

  const resolvedCount =
    count ??
    tag?.count ??
    tag?.taggers_count ??
    (Array.isArray(tag?.taggers) ? tag.taggers.length : "");

  const displayCount = String(resolvedCount || "").trim();
  const color = getTagColor(label);
  const classes = ["tag-pill", className].filter(Boolean).join(" ");

  return `<span class="${classes}" style="--tag-color:${color}">${escapeHtml(label)}${
    displayCount ? ` <span>${escapeHtml(displayCount)}</span>` : ""
  }</span>`;
}
