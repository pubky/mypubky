import { HOMEPAGE_BRAND_ENDORSEMENT, HOMEPAGE_FAVICON_MARK, HOMEPAGE_VISUAL } from "../lib/config.js";
import { cn, escapeHtml } from "../lib/utils.js";
import { icon } from "./icons.js";
import HOMEPAGE_DEMO from "../assets/demo.webp";
import HOMEPAGE_SWIRL from "../assets/swirl.svg";

const APP_VERSION = __APP_VERSION__;

export function renderHome({ motionMode, loopTiming }) {
  return `
    <main class="home-page">
      <section class="hero">
        <header class="home-header">
          <div class="brand-mark" aria-label="mypubky.com">
            <img class="brand-mark__image" src="${HOMEPAGE_FAVICON_MARK}" alt="" />
            <span>mypubky.com</span>
          </div>
        </header>
        <div class="hero__content">
          <div class="hero__copy">
            <h1>Your portable profile for the freedom web</h1>
            <p>Create a social presence that’s built to last.</p>
            <div class="hero__actions">
              <button class="button button--primary button--lg button--with-icon hero-cta" type="button" data-action="open-auth" data-mode="create">
                <span class="button__icon" aria-hidden="true">${icon("square-user-round")}</span>
                <span>Continue</span>
              </button>
            </div>
          </div>
          <div class="${cn("hero__art", motionMode === "loop" && "hero__art--loop")}"${loopTiming}>
            <div class="hero__swirl" aria-hidden="true" style="background-image:url('${escapeHtml(HOMEPAGE_SWIRL)}')"></div>
            <div class="hero__demo" aria-hidden="true" style="background-image:url('${escapeHtml(HOMEPAGE_DEMO)}')"></div>
            <button
              class="hero__visual"
              type="button"
              data-action="open-auth"
              data-mode="create"
              aria-label="Continue"
              style="background-image:url('${escapeHtml(HOMEPAGE_VISUAL)}')"
            ></button>
          </div>
        </div>
        <footer class="home-footer">
          <a href="https://synonym.to" target="_blank" rel="noreferrer" aria-label="Visit Synonym">
            <img class="home-footer__endorsement" src="${HOMEPAGE_BRAND_ENDORSEMENT}" alt="Synonym, a tether company" />
          </a>
          <p class="home-footer__version">mypubky.com v${escapeHtml(APP_VERSION)}</p>
        </footer>
      </section>
    </main>
  `;
}
