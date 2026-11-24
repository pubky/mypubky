import { HOMEPAGE_BRAND_MARK } from "../lib/config.js";
import X_BRAND_MARK from "../assets/x.svg";

export function icon(name) {
  const lucide = (body, attrs = "") => `
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${attrs}>
      ${body}
    </svg>
  `;

  const icons = {
    pubky:
      `<img class="icon__brand-image" src="${HOMEPAGE_BRAND_MARK}" alt="" />`,
    x:
      `<img class="icon__asset-image" src="${X_BRAND_MARK}" alt="" />`,
    telegram:
      lucide('<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z" /><path d="m21.854 2.147-10.94 10.939" />'),
    github:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.5 2 2 6.6 2 12.2c0 4.4 2.8 8.2 6.6 9.5.5.1.7-.2.7-.5v-1.8c-2.7.6-3.2-1.2-3.2-1.2-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.6 1.1 1.6 1.1.9 1.6 2.5 1.1 3.1.8.1-.7.4-1.1.6-1.4-2.1-.2-4.3-1.1-4.3-4.8 0-1 .3-1.8.9-2.4-.1-.2-.4-1.2.1-2.5 0 0 .8-.3 2.6 1a8.7 8.7 0 0 1 4.8 0c1.8-1.3 2.6-1 2.6-1 .5 1.3.2 2.3.1 2.5.6.6.9 1.5.9 2.4 0 3.7-2.2 4.6-4.3 4.8.4.3.7.9.7 1.8v2.7c0 .3.2.6.7.5A10.2 10.2 0 0 0 22 12.2C22 6.6 17.5 2 12 2Z" fill="currentColor"/></svg>',
    tiktok:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.6 5.82A4.83 4.83 0 0 0 20.38 8v2.74a7.57 7.57 0 0 1-3.76-.99v5.07a5.83 5.83 0 1 1-5.03-5.78v2.84a3.07 3.07 0 1 0 2.27 2.94V2h2.74c.07 1.52.63 2.94 1.6 3.82Z" fill="currentColor"/></svg>',
    youtube:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.8 8.1s-.2-1.5-.9-2.2c-.8-.8-1.8-.8-2.3-.9C15.4 4.7 12 4.7 12 4.7h0s-3.4 0-6.7.3c-.5 0-1.5.1-2.3.9-.7.7-.9 2.2-.9 2.2S2 9.9 2 11.7v1.7c0 1.8.2 3.6.2 3.6s.2 1.5.9 2.2c.8.8 1.9.8 2.4.9 1.7.2 6.5.3 6.5.3s3.4 0 6.7-.3c.5 0 1.5-.1 2.3-.9.7-.7.9-2.2.9-2.2s.2-1.8.2-3.6v-1.7c0-1.8-.2-3.6-.2-3.6ZM9.9 15.4V9.3l5.8 3-5.8 3.1Z" fill="currentColor"/></svg>',
    share:
      lucide('<path d="M12 2v13" /><path d="m16 6-4-4-4 4" /><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />'),
    wallet:
      lucide('<path d="M17 14h.01" /><path d="M7 7h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14" />'),
    "arrow-left":
      lucide('<path d="m12 19-7-7 7-7" /><path d="M19 12H5" />'),
    "square-user-round":
      lucide('<path d="M18 21a6 6 0 0 0-12 0" /><circle cx="12" cy="11" r="4" /><rect width="18" height="18" x="3" y="3" rx="2" />'),
    pencil:
      lucide('<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />'),
    paint:
      lucide('<path d="M11 7 6 2" /><path d="M18.992 12H2.041" /><path d="M21.145 18.38A3.34 3.34 0 0 1 20 16.5a3.3 3.3 0 0 1-1.145 1.88c-.575.46-.855 1.02-.855 1.595A2 2 0 0 0 20 22a2 2 0 0 0 2-2.025c0-.58-.285-1.13-.855-1.595" /><path d="m8.5 4.5 2.148-2.148a1.205 1.205 0 0 1 1.704 0l7.296 7.296a1.205 1.205 0 0 1 0 1.704l-7.592 7.592a3.615 3.615 0 0 1-5.112 0l-3.888-3.888a3.615 3.615 0 0 1 0-5.112L5.67 7.33" />'),
    logout:
      lucide('<path d="m16 17 5-5-5-5" /><path d="M21 12H9" /><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />'),
    signin:
      lucide('<path d="M15 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3" /><path d="M10 17l5-5-5-5" /><path d="M15 12H4" />'),
    "key-round":
      lucide('<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" /><circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />'),
    close:
      lucide('<path d="M18 6 6 18" /><path d="m6 6 12 12" />'),
    plus:
      lucide('<path d="M5 12h14" /><path d="M12 5v14" />'),
    "file-text":
      lucide('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" />'),
    trash:
      lucide('<path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M10 11v6" /><path d="M14 11v6" />'),
    image:
      lucide('<path d="M13.5 21H5a2 2 0 0 1-2-2V8.5" /><path d="m15 2 5 5" /><path d="M17 22v-5.5a.5.5 0 0 0-.5-.5H11" /><path d="M5 17l3.586-3.586a2 2 0 0 1 2.828 0L13 15" /><path d="m14 14 1.586-1.586a2 2 0 0 1 2.828 0L20 14" /><path d="M5 6.5V4a2 2 0 0 1 2-2h7.5L20 7.5V10" /><circle cx="9" cy="9" r="1" />'),
    "image-plus":
      lucide('<rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="1.5" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" /><path d="m14 14-1-1a2 2 0 0 0-2.828 0L9 14" /><path d="M15 8h6" /><path d="M18 5v6" />'),
    qr:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h8v8H3V3Zm2 2v4h4V5H5Zm8-2h8v8h-8V3Zm2 2v4h4V5h-4ZM3 13h8v8H3v-8Zm2 2v4h4v-4H5Zm10-2h2v2h-2zm2 2h2v2h-2zm-2 2h2v2h-2zm4 0h2v4h-2zm-4 2h4v2h-4z" fill="currentColor"/></svg>',
    check:
      lucide('<path d="M20 6 9 17l-5-5" />'),
    clock:
      lucide('<circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" />'),
    "arrow-up-right":
      lucide('<path d="M7 17 17 7" /><path d="M7 7h10v10" />')
  };

  return icons[name] || "";
}
