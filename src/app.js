import {
  DEFAULT_AVATAR_PATH,
  DEFAULT_BACKGROUNDS,
  STORAGE_KEYS
} from "./lib/config.js";
import {
  createAuthFlow,
  createEmptyDraft,
  loadProfileBundle,
  loadProfileContent,
  restoreSession,
  saveProfileBundle,
  signOut,
  resetActiveSession,
  releaseProfileAssets,
  waitForAuth
} from "./lib/pubky.js";
import { IMAGE_TYPES, VIDEO_TYPES, validateUpload } from "./lib/uploads.js";
import { renderQrSvg } from "./lib/qr.js";
import {
  buildProfilePath,
  buildProfileUrl,
  download,
  fileToDataUrl,
  isValidMailtoUrl,
  normalizePubkyIdentifier,
  normalizeUrl,
  sanitizeLinkUrl,
  sanitizeMediaUrl,
} from "./lib/utils.js";
import { renderHome } from "./ui/home.js";
import { renderProfile, renderProfileSkeleton } from "./ui/profile.js";
import { renderModal, renderToasts } from "./ui/dialogs.js";
import { rememberActionFocus, restoreActionFocus } from "./ui/focus.js";

const HERO_MOTION_MODE = "loop"; // Set to "interactive" to restore pointer/scroll-driven hero motion.
const HERO_LOOP_DURATION_SECONDS = 6;

export class MyPubkyApp {
  constructor(root) {
    this.root = root;
    this.routeRequestId = 0;
    this.authRequestId = 0;
    this.panelFlipTimer = 0;
    this.cardHeightObserver = null;
    this.confettiBurstEl = null;
    this.confettiTimer = 0;
    this.draggingLinkIndex = -1;
    this.heroLoopStartedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.heroMotion = {
      active: false,
      frame: 0,
      pokeAnimation: null,
      x: 0,
      y: 0
    };
    this.profileParallax = {
      active: false,
      currentY: 0,
      targetY: 0,
      frame: 0
    };
    this.profileNameFrame = 0;
    this.state = {
      booting: true,
      loading: false,
      routePubky: "",
      sessionPubky: "",
      sessionReady: false,
      profile: null,
      draft: null,
      modal: null,
      auth: null,
      sessionDiagnostic: null,
      pendingAction: null,
      saveIssue: "",
      activePanel: "",
      editorTab: "content",
      donateQrMode: "paykit",
      cardFlipped: false,
      notice: "",
      error: ""
    };
  }

  async init() {
    this.root.addEventListener("click", this.handleClick);
    window.addEventListener("keydown", this.handleKeyDown);
    this.root.addEventListener("input", this.handleInput);
    this.root.addEventListener("change", this.handleChange);
    this.root.addEventListener("submit", this.handleSubmit);
    this.root.addEventListener("dragstart", this.handleDragStart);
    this.root.addEventListener("dragover", this.handleDragOver);
    this.root.addEventListener("drop", this.handleDrop);
    this.root.addEventListener("dragend", this.handleDragEnd);
    this.root.addEventListener("pointerdown", this.handlePointerDown);
    this.root.addEventListener("pointermove", this.handlePointerMove);
    this.root.addEventListener("pointerleave", this.handlePointerLeave);
    this.root.addEventListener("pointerup", this.handlePointerEnd);
    this.root.addEventListener("pointercancel", this.handlePointerEnd);
    window.addEventListener("popstate", this.handleRouteChange);
    window.addEventListener("storage", this.handleStorageChange);
    window.addEventListener("scroll", this.handleWindowScroll, { passive: true });
    window.addEventListener("resize", this.handleWindowResize, { passive: true });

    const restored = await restoreSession();
    this.state.sessionPubky = restored.pubky || "";
    this.state.sessionReady = Boolean(restored.pubky && restored.hasRequiredCapabilities);
    this.state.sessionDiagnostic = restored.diagnostic || null;
    this.state.booting = false;
    await this.syncRoute();
  }

  handleStorageChange = async (event) => {
    if (event.key !== null && event.key !== STORAGE_KEYS.lastSession) return;
    resetActiveSession();
    this.state.sessionPubky = "";
    this.state.sessionReady = false;
    this.state.activePanel = "";
    this.closeModal();
    const restored = await restoreSession();
    this.state.sessionPubky = restored.pubky;
    this.state.sessionReady = restored.hasRequiredCapabilities;
    this.render();
  };

  handleRouteChange = async () => {
    await this.syncRoute();
  };

  handleWindowScroll = () => {
    const progress = this.getWindowScrollProgress();
    this.updateProfileParallaxTarget(progress);
    if (this.shouldUseScrollDrivenHeroMotion()) {
      this.updateHeroVisualMotionFromProgress(progress);
    }
  };

  handleWindowResize = () => {
    this.queueProfileNameFit();
  };

  handlePointerMove = (event) => {
    if (!this.shouldUseInteractiveHeroMotion() || this.shouldUseScrollDrivenHeroMotion()) return;
    this.heroMotion.x = event.clientX;
    this.heroMotion.y = event.clientY;

    if (this.heroMotion.frame) return;
    this.heroMotion.frame = window.requestAnimationFrame(() => {
      this.heroMotion.frame = 0;
      this.updateHeroVisualMotion();
    });
  };

  handlePointerDown = (event) => {
    if (!this.shouldUseInteractiveHeroMotion() || this.shouldUseScrollDrivenHeroMotion()) return;
    this.heroMotion.x = event.clientX;
    this.heroMotion.y = event.clientY;
    this.updateHeroVisualMotion();
  };

  handlePointerLeave = () => {
    if (!this.shouldUseInteractiveHeroMotion() || this.shouldUseScrollDrivenHeroMotion()) return;
    this.resetHeroVisualMotion();
  };

  handlePointerEnd = (event) => {
    if (!this.shouldUseInteractiveHeroMotion() || this.shouldUseScrollDrivenHeroMotion()) return;
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      this.resetHeroVisualMotion();
    }
  };

  handleDragStart = (event) => {
    const chip = event.target.closest("[data-link-index]");
    if (!chip || !chip.hasAttribute("draggable")) return;

    const index = Number.parseInt(chip.dataset.linkIndex || "-1", 10);
    if (!Number.isInteger(index) || index < 0) return;

    this.draggingLinkIndex = index;
    chip.classList.add("is-dragging");
    event.dataTransfer?.setData("text/plain", String(index));
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
    }
  };

  handleDragOver = (event) => {
    if (this.draggingLinkIndex < 0) return;
    const chip = event.target.closest("[data-link-index]");
    if (!chip) return;

    const targetIndex = Number.parseInt(chip.dataset.linkIndex || "-1", 10);
    if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex === this.draggingLinkIndex) return;

    event.preventDefault();
    this.clearLinkDragTargets();
    chip.classList.add("is-drop-target");
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
  };

  handleDrop = (event) => {
    if (this.draggingLinkIndex < 0) return;
    const chip = event.target.closest("[data-link-index]");
    if (!chip) return;

    const toIndex = Number.parseInt(chip.dataset.linkIndex || "-1", 10);
    const fromIndex = this.draggingLinkIndex;
    this.draggingLinkIndex = -1;
    this.clearLinkDragTargets();

    if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex === fromIndex) return;

    event.preventDefault();
    this.reorderLinkButtons(fromIndex, toIndex);
  };

  handleDragEnd = () => {
    this.draggingLinkIndex = -1;
    this.clearLinkDragTargets();
  };

  updateHeroVisualMotion() {
    const artwork = this.root.querySelector(".hero__art");
    const visual = this.root.querySelector(".hero__visual:not(.hero__visual--dialog)");
    const swirl = this.root.querySelector(".hero__swirl");
    const demo = this.root.querySelector(".hero__demo");
    if (!artwork || !visual) {
      this.resetHeroVisualMotion();
      return;
    }

    const rect = artwork.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const distance = Math.hypot(this.heroMotion.x - centerX, this.heroMotion.y - centerY);
    const influenceRadius = Math.max(rect.width * 0.95, 280);
    const proximity = Math.max(0, 1 - distance / influenceRadius);
    this.applyHeroVisualMotion(proximity, { visual, swirl, demo });
  }

  updateHeroVisualMotionFromProgress(progress) {
    if (!this.shouldUseScrollDrivenHeroMotion()) {
      return;
    }

    const visual = this.root.querySelector(".hero__visual:not(.hero__visual--dialog)");
    if (!visual) return;

    const swirl = this.root.querySelector(".hero__swirl");
    const demo = this.root.querySelector(".hero__demo");
    const proximity = Math.max(0, Math.min(1, Number(progress) || 0));
    this.applyHeroVisualMotion(proximity, { visual, swirl, demo });
  }

  applyHeroVisualMotion(proximity, elements = {}) {
    const { visual, swirl, demo } = elements;
    if (!visual) return;

    const scale = 1 + proximity * 0.1;
    const rotate = -10 * proximity;
    const swirlRotate = 14 * proximity;
    const swirlOpacity = proximity;
    const swirlScale = 1 + proximity;
    const demoRotate = 10 * proximity;
    const demoOpacity = 1;
    const demoScale = 0.22 + proximity * 2;

    visual.style.setProperty("--hero-visual-scale", scale.toFixed(3));
    visual.style.setProperty("--hero-visual-rotate", `${rotate.toFixed(2)}deg`);
    if (swirl) {
      swirl.style.setProperty("--hero-swirl-rotate", `${swirlRotate.toFixed(2)}deg`);
      swirl.style.setProperty("--hero-swirl-opacity", swirlOpacity.toFixed(3));
      swirl.style.setProperty("--hero-swirl-scale", swirlScale.toFixed(3));
    }

    if (demo) {
      demo.style.setProperty("--hero-demo-rotate", `${demoRotate.toFixed(2)}deg`);
      demo.style.setProperty("--hero-demo-opacity", demoOpacity.toFixed(3));
      demo.style.setProperty("--hero-demo-scale", demoScale.toFixed(3));
    }
  }

  resetHeroVisualMotion() {
    const visual = this.root.querySelector(".hero__visual:not(.hero__visual--dialog)");
    const swirl = this.root.querySelector(".hero__swirl");
    const demo = this.root.querySelector(".hero__demo");
    if (!visual) return;
    visual.style.setProperty("--hero-visual-scale", "1");
    visual.style.setProperty("--hero-visual-rotate", "0deg");
    if (swirl) {
      swirl.style.setProperty("--hero-swirl-rotate", "0deg");
      swirl.style.setProperty("--hero-swirl-opacity", "0");
      swirl.style.setProperty("--hero-swirl-scale", "1");
    }
    if (demo) {
      demo.style.setProperty("--hero-demo-rotate", "0deg");
      demo.style.setProperty("--hero-demo-opacity", "1");
      demo.style.setProperty("--hero-demo-scale", "0.22");
    }
  }

  updateProfileParallaxTarget(progress) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.profileParallax.targetY = 0;
      this.profileParallax.currentY = 0;
      this.applyProfileParallax();
      return;
    }

    this.profileParallax.targetY = Number((-18 * progress).toFixed(3));
    this.startProfileParallaxFrame();
  }

  startProfileParallaxFrame() {
    if (this.profileParallax.frame) return;
    this.profileParallax.frame = window.requestAnimationFrame(this.stepProfileParallax);
  }

  stepProfileParallax = () => {
    this.profileParallax.frame = 0;
    const delta = this.profileParallax.targetY - this.profileParallax.currentY;

    if (Math.abs(delta) < 0.08) {
      this.profileParallax.currentY = this.profileParallax.targetY;
      this.applyProfileParallax();
      return;
    }

    this.profileParallax.currentY += delta * 0.12;
    this.applyProfileParallax();
    this.startProfileParallaxFrame();
  };

  applyProfileParallax() {
    const stage = this.root.querySelector(".profile-stage");
    if (!stage) return;
    stage.style.setProperty("--stage-parallax-y", `${this.profileParallax.currentY.toFixed(3)}px`);
  }

  resetProfileParallax() {
    if (this.profileParallax.frame) {
      window.cancelAnimationFrame(this.profileParallax.frame);
      this.profileParallax.frame = 0;
    }
    this.profileParallax.currentY = 0;
    this.profileParallax.targetY = 0;
    this.applyProfileParallax();
  }

  queueProfileNameFit() {
    if (this.profileNameFrame) return;

    this.profileNameFrame = window.requestAnimationFrame(() => {
      this.profileNameFrame = 0;
      this.fitProfileName();
    });
  }

  fitProfileName() {
    const name = this.root.querySelector(".profile-card__name");
    if (!name) return;

    name.style.removeProperty("--profile-name-font-size");

    if (!name.clientWidth) return;

    const maxFontSize = Number.parseFloat(window.getComputedStyle(name).fontSize);
    const minFontSize = Number.parseFloat(window.getComputedStyle(name).getPropertyValue("--profile-name-min-size")) || 32;

    const fits = () => {
      return name.scrollWidth <= name.clientWidth + 1;
    };

    if (fits()) return;

    let low = minFontSize;
    let high = maxFontSize;

    for (let index = 0; index < 10; index += 1) {
      const mid = (low + high) / 2;
      name.style.setProperty("--profile-name-font-size", `${mid}px`);

      if (fits()) {
        low = mid;
      } else {
        high = mid;
      }
    }

    name.style.setProperty("--profile-name-font-size", `${Math.max(minFontSize, low).toFixed(1)}px`);
  }

  handleClick = async (event) => {
    if (event.target.closest(".hero__visual:not(.hero__visual--dialog)")) {
      if (this.shouldUseAuthDeepLink()) {
        return;
      }
      await this.openAuthModal("create");
      return;
    }

    const button = event.target.closest("[data-action]");
    if (!button) return;

    const { action } = button.dataset;

    try {
      switch (action) {
        case "open-brand":
          this.openModal("brand");
          break;
        case "open-auth":
          await this.openAuthModal(button.dataset.mode || "create");
          break;
        case "open-auth-link":
          if (this.state.auth?.authUrl) {
            window.location.href = this.state.auth.authUrl;
          }
          break;
        case "open-post-preview":
          event.preventDefault();
          this.openModal("post-preview", {
            src: button.dataset.src || "",
            mediaType: button.dataset.mediaType || "image"
          });
          break;
        case "open-post":
          {
            const postUrl = sanitizeLinkUrl(button.dataset.url || "");
            if (postUrl) {
              window.open(postUrl, "_blank", "noopener");
            }
          }
          break;
        case "close-modal":
          this.closeModal();
          break;
        case "copy-link":
          await navigator.clipboard.writeText(buildProfileUrl(this.state.routePubky));
          this.setNotice("Profile link copied.");
          break;
        case "open-share":
          this.openPanel("share");
          break;
        case "download-share":
          this.downloadProfileQr();
          break;
        case "open-donate":
          this.openPanel("donate");
          break;
        case "close-donate":
          this.closePanel({ resetDraft: false });
          break;
        case "close-back":
          this.closePanel({ resetDraft: false });
          break;
        case "open-edit":
          this.openPanel("edit");
          break;
        case "open-style":
          this.state.editorTab = "style";
          this.openPanel("edit");
          break;
        case "set-editor-tab":
          this.state.editorTab = button.dataset.value === "style" ? "style" : "content";
          this.render();
          break;
        case "cancel-panel":
          this.closePanel({ resetDraft: true });
          break;
        case "save-panel":
          await this.saveDraft();
          break;
        case "sign-out":
          {
            const currentSessionPubky = this.state.sessionPubky;
            await signOut();
            this.state.sessionPubky = "";
            this.state.sessionReady = false;
            this.state.activePanel = "";
            this.setNotice("Signed out.");
            if (this.state.routePubky === currentSessionPubky) {
              this.navigate("/");
            } else {
              this.render();
            }
          }
          break;
        case "follow-profile":
          window.open(`https://pubky.app/profile/${this.state.routePubky}`, "_blank", "noopener");
          break;
        case "open-add-link":
          this.openModal("add-link", { title: "", url: "" });
          break;
        case "delete-link":
          this.removeLink(button.dataset.index);
          break;
        case "trigger-avatar-upload":
          this.root.querySelector("#avatar-upload")?.click();
          break;
        case "trigger-background-upload":
          this.root.querySelector("#background-upload")?.click();
          break;
        case "select-background":
          this.selectBackground(button.dataset.backgroundId);
          break;
        case "set-card-position":
          this.updateDraftField("cardPosition", button.dataset.value);
          break;
        case "set-card-background-mode":
          this.updateDraftField("cardBackgroundMode", button.dataset.value || "dark");
          break;
        case "set-donate-qr-mode":
          this.state.donateQrMode = button.dataset.value || "paykit";
          this.render();
          break;
        case "toggle-switch":
          this.toggleDraftField(button.dataset.field);
          break;
        case "go-home":
          this.navigate("/");
          break;
        case "go-session-profile":
          if (this.state.sessionPubky) {
            this.navigate(buildProfilePath(this.state.sessionPubky));
          }
          break;
        default:
          break;
      }
    } catch (error) {
      this.setError(error.message || "Something went wrong.");
    }
  };

  handleKeyDown = (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape") {
      if (event.repeat) return;
      if (this.state.modal) {
        event.preventDefault();
        event.stopPropagation();
        this.closeModal();
      } else if (this.state.activePanel && !this.state.loading) {
        event.preventDefault();
        event.stopPropagation();
        const editing = this.state.activePanel === "edit" || this.state.activePanel === "style";
        this.closePanel({ resetDraft: editing });
      }
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.target.closest("button, a, input, textarea, select")) return;

    const card = event.target.closest('.post-card[data-action="open-post"]');
    if (!card) return;

    event.preventDefault();
    card.click();
  };

  handleInput = (event) => {
    if (this.state.loading) return;
    const field = event.target.dataset.field;
    if (field) {
      this.updateDraftField(field, event.target.value, { render: false });
      return;
    }

    const socialKey = event.target.dataset.socialKey;
    if (socialKey) {
      this.updateDraftSocial(socialKey, event.target.value);
    }
  };

  handleChange = async (event) => {
    const target = event.target;
    if (!["avatar-upload", "background-upload"].includes(target.id)) return;
    const file = target.files?.[0];
    const draft = this.state.draft;
    if (!file || !draft || !this.isOwnProfile() || this.state.loading) return;
    try {
      const isBackground = target.id === "background-upload";
      await validateUpload(file, { allowVideo: isBackground });
      const preview = await fileToDataUrl(file);
      if (draft !== this.state.draft || !this.isOwnProfile() || this.state.loading) return;
      if (isBackground) {
        Object.assign(draft, { backgroundFile: file, backgroundPreview: preview,
          backgroundType: file.type.startsWith("video/") ? "video" : "image",
          backgroundUrl: preview, backgroundId: "custom" });
      } else {
        Object.assign(draft, { avatarFile: file, avatarPreview: preview });
      }
      this.render();
    } catch (error) {
      this.setError(error.message || "Unable to read this file.");
    } finally {
      target.value = "";
    }
  };

  handleSubmit = async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();

    if (form.dataset.form === "add-link") {
      const title = form.querySelector('[name="title"]')?.value?.trim();
      const url = form.querySelector('[name="url"]')?.value?.trim();
      if (!title || !url) {
        this.setError("Add both a label and URL.");
        return;
      }

      const normalizedUrl = normalizeUrl(url);
      if (!normalizedUrl) {
        this.setError("Use a valid URL or email address.");
        return;
      }

      if (/^mailto\b/i.test(url) && !isValidMailtoUrl(normalizedUrl)) {
        this.setError("Use mailto format like mailto:hello@example.com.");
        return;
      }

      this.state.draft.buttonLinks.push({
        title,
        url: normalizedUrl
      });
      this.closeModal();
      this.render();
    }
  };

  async syncRoute() {
    const nextRoute = this.getRoutePubky();
    const canonicalPath = nextRoute ? buildProfilePath(nextRoute) : "/";
    if (nextRoute && window.location.pathname !== canonicalPath) {
      window.history.replaceState({}, "", `${canonicalPath}${window.location.search}${window.location.hash}`);
    }

    this.resetProfileParallax();
    if (nextRoute === this.state.routePubky && !this.state.booting) {
      this.render();
      return;
    }

    const requestId = ++this.routeRequestId;
    this.authRequestId += 1;
    this.state.auth?.cancelAuthFlow?.();
    this.state.auth = null;
    this.state.pendingAction = null;
    releaseProfileAssets(this.state.profile);
    this.state.routePubky = nextRoute;
    this.state.profile = null;
    this.state.draft = null;
    this.state.saveIssue = "";
    this.state.activePanel = "";
    this.state.modal = null;
    this.state.loading = Boolean(nextRoute);
    this.render();

    if (!nextRoute) {
      this.state.loading = false;
      this.render();
      return;
    }

    let cardShown = false;
    try {
      const profile = await loadProfileBundle(nextRoute, {
        onProgress: async (baseProfile) => {
          const prepared = await this.prepareProfileAssets(baseProfile);
          if (this.routeRequestId !== requestId) return;
          this.state.profile = prepared;
          this.state.draft = createEmptyDraft(nextRoute, prepared);
          this.state.loading = false;
          cardShown = true;
          this.render();
        }
      });
      if (this.routeRequestId !== requestId) {
        releaseProfileAssets(profile, { keep: this.state.profile });
        return;
      }
      if (cardShown) {
        // Enrichment must never replace a draft that the owner has started editing.
        Object.assign(this.state.profile, {
          latestPosts: profile.latestPosts,
          tags: profile.tags,
          paykitMethods: profile.paykitMethods,
          bioMentions: profile.bioMentions
        });
      } else {
        const prepared = await this.prepareProfileAssets(profile);
        if (this.routeRequestId !== requestId) {
          releaseProfileAssets(profile, { keep: this.state.profile });
          return;
        }
        this.state.profile = prepared;
        this.state.draft = createEmptyDraft(nextRoute, this.state.profile);
      }
    } catch (error) {
      if (this.routeRequestId !== requestId) return;
      this.state.profile = createEmptyDraft(nextRoute, { pubky: nextRoute });
      this.state.profile.pubky = nextRoute;
      this.state.profile.image = "";
      this.state.profile.resolvedAvatarUrl = DEFAULT_AVATAR_PATH;
      this.state.profile.resolvedBackgroundUrl = DEFAULT_BACKGROUNDS[0].src;
      this.state.draft = createEmptyDraft(nextRoute, this.state.profile);
      this.setError(error.message || "Unable to load profile.");
    } finally {
      if (this.routeRequestId === requestId) {
        this.state.loading = false;
        if (!this.state.activePanel && !this.state.modal) this.render();
      }
    }
  }

  getRoutePubky() {
    const pathname = window.location.pathname.replace(/^\/+|\/+$/g, "");
    if (!pathname) return "";
    if (pathname === "profile") return "";
    if (pathname.startsWith("profile/")) {
      return normalizePubkyIdentifier(pathname.slice("profile/".length));
    }
    return normalizePubkyIdentifier(pathname);
  }

  navigate(path, replace = false) {
    const next = path.startsWith("/") ? path : `/${path}`;
    if (replace) {
      window.history.replaceState({}, "", next);
    } else {
      window.history.pushState({}, "", next);
    }
    this.syncRoute();
  }

  openModal(type, payload = {}) {
    if (!this.state.modal) this.modalOpener = rememberActionFocus(this.root);
    this.state.modal = { type, payload };
    this.render();
  }

  closeModal(options = {}) {
    const { cancelAuth = true } = options;
    if (cancelAuth) {
      this.authRequestId += 1;
      this.state.auth?.cancelAuthFlow?.();
      this.state.auth = null;
      this.state.pendingAction = null;
    }
    this.state.modal = null;
    this.render();
    restoreActionFocus(this.root, this.modalOpener);
    this.modalOpener = null;
  }

  openPanel(panel) {
    const editablePanel = panel === "edit" || panel === "style";
    if (editablePanel && !this.isOwnProfile()) return;
    if (!this.state.activePanel) this.panelOpener = rememberActionFocus(this.root);
    window.clearTimeout(this.panelFlipTimer);
    if (editablePanel) {
      this.resetDraft();
      this.state.editorTab = panel === "style" ? "style" : "content";
      panel = "edit";
    }
    if (panel === "donate") {
      this.state.donateQrMode = "paykit";
    }
    this.state.activePanel = panel;
    this.state.cardFlipped = false;
    this.render();
    this.flipCardToBack();
  }

  closePanel({ resetDraft } = { resetDraft: true }) {
    if (!this.state.activePanel) return;

    window.clearTimeout(this.panelFlipTimer);
    this.state.cardFlipped = false;

    const card = this.root.querySelector(".profile-card");
    if (card) {
      card.classList.remove("is-flipped");
    }

    this.panelFlipTimer = window.setTimeout(() => {
      if (resetDraft) {
        this.resetDraft();
      }
      this.state.activePanel = "";
      this.render();
      restoreActionFocus(this.root, this.panelOpener);
      this.panelOpener = null;
    }, 720);
  }

  flipCardToBack() {
    const card = this.root.querySelector(".profile-card");
    if (!card) return;

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!this.state.activePanel) return;
        card.classList.add("is-flipped");
        this.state.cardFlipped = true;
      });
    });
  }

  resetDraft() {
    this.state.saveIssue = "";
    this.state.draft = createEmptyDraft(this.state.routePubky, this.state.profile || {});
  }

  clearLinkDragTargets() {
    this.root.querySelectorAll("[data-link-index].is-dragging, [data-link-index].is-drop-target").forEach((node) => {
      node.classList.remove("is-dragging", "is-drop-target");
    });
  }

  getSessionDiagnosticMessage() {
    const diagnostic = this.state.sessionDiagnostic;
    if (!diagnostic?.reason) return "";

    switch (diagnostic.reason) {
      case "restore-failed":
        return "Your previous Pubky Ring session could not be restored. Scan to refresh it.";
      case "restored-missing-capabilities":
      case "capability-mismatch":
        return "Your stored session is missing one or more required write permissions. Scan to refresh access.";
      case "expired":
        return "Your previous Pubky Ring session appears to have expired. Scan to continue.";
      case "write-forbidden":
        return "Your stored session can no longer write the required paths. Scan to refresh permissions.";
      default:
        return "";
    }
  }

  shouldUseAuthDeepLink() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }

    return window.matchMedia("(max-width: 720px), (pointer: coarse)").matches;
  }

  shouldUseInteractiveHeroMotion() {
    return HERO_MOTION_MODE === "interactive";
  }

  shouldUseScrollDrivenHeroMotion() {
    return this.shouldUseInteractiveHeroMotion() && this.shouldUseAuthDeepLink();
  }

  getHeroLoopTimingAttributes() {
    if (HERO_MOTION_MODE !== "loop") return "";

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const elapsedSeconds = Math.max(0, (now - this.heroLoopStartedAt) / 1000);
    const cycleOffset = elapsedSeconds % HERO_LOOP_DURATION_SECONDS;

    return ` style="--hero-loop-duration:${HERO_LOOP_DURATION_SECONDS}s;--hero-loop-delay:-${cycleOffset.toFixed(3)}s"`;
  }

  getWindowScrollProgress() {
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (maxScroll <= 0) return 0;
    return Math.max(0, Math.min(1, window.scrollY / maxScroll));
  }

  async openAuthModal(mode, options = {}) {
    const { message = "", pendingAction = null } = options;
    const requestId = ++this.authRequestId;
    this.state.auth?.cancelAuthFlow?.();
    const auth = await createAuthFlow();
    if (requestId !== this.authRequestId) {
      auth.cancelAuthFlow();
      return;
    }
    this.state.pendingAction = pendingAction;
    this.state.auth = {
      id: requestId,
      mode,
      cancelAuthFlow: auth.cancelAuthFlow,
      authUrl: auth.authUrl,
      useDeepLink: this.shouldUseAuthDeepLink(),
      qrSvg: renderQrSvg(auth.authUrl, 10),
      message: message || (mode === "signin" ? this.getSessionDiagnosticMessage() : ""),
      error: ""
    };
    this.openModal("auth", { mode });
    this.waitForAuth(requestId, auth.awaitApproval);
  }

  async waitForAuth(requestId, approvalPromise) {
    try {
      const result = await waitForAuth(approvalPromise, () => this.authRequestId === requestId && this.state.auth?.id === requestId);
      if (this.state.auth?.id !== requestId) return;
      this.state.sessionPubky = result.pubky;
      this.state.sessionReady = true;
      this.state.sessionDiagnostic = null;
      this.closeModal({ cancelAuth: false });
      const pendingAction = this.state.pendingAction;
      this.state.pendingAction = null;
      this.setNotice("Signed in with Pubky Ring.");
      if (result.pubky) {
        if (this.state.routePubky !== result.pubky) {
          this.navigate(buildProfilePath(result.pubky));
        } else {
          this.render();
        }
      }

      if (pendingAction?.type === "save-draft") {
        if (result.pubky === pendingAction.routePubky && result.pubky === this.state.routePubky) {
          await this.saveDraft({
            skipReauthPrompt: true,
            successMessage: "Session refreshed. Profile saved."
          });
        } else if (result.pubky) {
          this.setError("You signed in as a different Pubky, so the pending save was canceled.");
        } else {
          this.setError("Session refreshed, but we could not verify the Pubky for the pending save.");
        }
      }
    } catch (error) {
      if (this.state.auth?.id === requestId) {
        console.error("Pubky auth failed", error);
        this.state.auth = {
          ...this.state.auth,
          error: error?.message || "Auth request was cancelled."
        };
        this.render();
      }
    }
  }

  async saveDraft(options = {}) {
    const { skipReauthPrompt = false, successMessage = "Profile saved." } = options;
    if (!this.isOwnProfile() || !this.state.draft || this.state.loading) return;
    const routePubky = this.state.routePubky;
    const requestId = ++this.routeRequestId;
    const draft = this.state.draft;
    this.state.saveIssue = "";
    this.state.loading = true;
    this.render();

    try {
      const nextProfile = await saveProfileBundle(routePubky, draft, { currentProfile: this.state.profile });
      if (this.routeRequestId !== requestId || !this.isOwnProfile()) {
        releaseProfileAssets(nextProfile, { keep: this.state.profile });
        return;
      }
      releaseProfileAssets(this.state.profile, { keep: nextProfile });
      this.state.profile = nextProfile;
      if (nextProfile.saveNeedsRetry) {
        this.state.saveIssue = nextProfile.saveWarning;
        this.setError(nextProfile.saveWarning);
        return;
      }
      this.state.draft = createEmptyDraft(this.state.routePubky, nextProfile);
      void this.refreshProfileContent(nextProfile, requestId);
      this.setNotice(successMessage);
      this.celebrateSave();
      this.closePanel({ resetDraft: false });
    } catch (error) {
      if (this.routeRequestId !== requestId || !this.isOwnProfile()) return;
      this.state.saveIssue = error.message || "Unable to save profile. Your edits are kept.";
      this.state.sessionDiagnostic = error?.diagnostic || this.state.sessionDiagnostic;
      if (error?.requiresReauth && !skipReauthPrompt) {
        this.state.loading = false;
        this.render();
        await this.openAuthModal("signin", {
          message: error.message || "Sign in again to continue.",
          pendingAction: { type: "save-draft", routePubky: this.state.routePubky }
        });
        return;
      }
      this.setError(error.message || "Unable to save profile.");
    } finally {
      if (this.routeRequestId === requestId) {
        this.state.loading = false;
        if (!this.state.activePanel || this.state.cardFlipped) {
          this.render();
        }
      }
    }
  }

  async refreshProfileContent(profile, requestId) {
    try {
      const content = await loadProfileContent(profile);
      if (this.routeRequestId !== requestId || this.state.profile !== profile) {
        releaseProfileAssets(content, { keep: this.state.profile });
        return;
      }
      // Keep the card's media while replacing any old post attachment blobs.
      content.mediaObjectUrls.push(...(profile.mediaObjectUrls || []).filter((url) =>
        url === profile.resolvedAvatarUrl || url === profile.resolvedBackgroundUrl));
      releaseProfileAssets(profile, { keep: content });
      Object.assign(profile, content);
      if (!this.state.activePanel && !this.state.modal) this.render();
    } catch {
      // Optional content can be retried on the next visit; the save is already confirmed.
    }
  }

  updateDraftField(field, value, options = {}) {
    if (!this.state.draft || !["name", "bio", "bitcoinAddress", "cardPosition", "cardBackgroundMode"].includes(field)) return;
    const { render = true } = options;
    this.state.draft[field] = value;
    if (render) {
      this.render();
    }
  }

  updateDraftSocial(key, url) {
    if (!this.state.draft) return;
    const entry = this.state.draft.socialLinks.find((item) => item.key === key);
    if (entry) {
      entry.url = url;
    }
  }

  toggleDraftField(field) {
    if (!this.state.draft || !["showLatestPost", "showTags", "donateEnabled"].includes(field)) return;
    this.state.draft[field] = !this.state.draft[field];
    this.render();
  }

  removeLink(indexValue) {
    const index = Number(indexValue);
    if (Number.isNaN(index) || !this.state.draft) return;
    this.state.draft.buttonLinks.splice(index, 1);
    this.render();
  }

  reorderLinkButtons(fromIndex, toIndex) {
    if (!this.state.draft?.buttonLinks?.length) return;
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= this.state.draft.buttonLinks.length || toIndex >= this.state.draft.buttonLinks.length) {
      return;
    }

    const nextLinks = [...this.state.draft.buttonLinks];
    const [moved] = nextLinks.splice(fromIndex, 1);
    if (!moved) return;
    nextLinks.splice(toIndex, 0, moved);
    this.state.draft.buttonLinks = nextLinks;
    this.render();
  }

  selectBackground(backgroundId) {
    if (!this.state.draft) return;
    const background = DEFAULT_BACKGROUNDS.find((entry) => entry.id === backgroundId);
    if (!background) return;
    this.state.draft.backgroundId = background.id;
    this.state.draft.backgroundType = background.type;
    this.state.draft.backgroundUrl = background.src;
    this.state.draft.backgroundFile = null;
    this.state.draft.backgroundPreview = "";
    this.render();
  }

  isOwnProfile() {
    return Boolean(this.hasUsableSession() && this.state.routePubky === this.state.sessionPubky);
  }

  hasUsableSession() {
    return Boolean(this.state.sessionPubky && this.state.sessionReady);
  }

  currentProfileView() {
    const editablePanelOpen = this.state.activePanel === "edit" || this.state.activePanel === "style";
    if (editablePanelOpen && this.state.draft) {
      const draft = this.state.draft;
      const fallbackBackgroundUrl = this.state.profile?.resolvedBackgroundUrl || DEFAULT_BACKGROUNDS[0].src;
      const background =
        draft.backgroundPreview ||
        (draft.backgroundId === "custom" ? fallbackBackgroundUrl : draft.backgroundUrl) ||
        draft.backgroundUrl ||
        fallbackBackgroundUrl;
      return {
        ...this.state.profile,
        ...draft,
        resolvedAvatarUrl: draft.avatarPreview || this.state.profile?.resolvedAvatarUrl || DEFAULT_AVATAR_PATH,
        resolvedBackgroundUrl: background,
        socialLinks: draft.socialLinks.filter((entry) => entry.url.trim()),
        buttonLinks: draft.buttonLinks
      };
    }
    return this.state.profile;
  }

  preloadImage(url) {
    return new Promise((resolve) => {
      if (!url) {
        resolve(false);
        return;
      }

      const image = new Image();
      const finish = (loaded) => {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        if (!loaded) image.src = "";
        resolve(loaded);
      };
      const timer = setTimeout(() => finish(false), 10000);
      image.onload = () => finish(true);
      image.onerror = () => finish(false);
      image.src = sanitizeMediaUrl(url);
    });
  }

  async prepareProfileAssets(profile) {
    const prepared = { ...profile };
    const fallbackBackgroundUrl = DEFAULT_BACKGROUNDS[0].src;
    const targetAvatarUrl = prepared.image
      ? prepared.resolvedAvatarUrl || DEFAULT_AVATAR_PATH
      : DEFAULT_AVATAR_PATH;

    const targetBackgroundUrl = prepared.resolvedBackgroundUrl || fallbackBackgroundUrl;
    const [avatarReady, backgroundReady] = await Promise.all([
      this.preloadImage(targetAvatarUrl),
      prepared.backgroundType === "image" ? this.preloadImage(targetBackgroundUrl) : true
    ]);
    prepared.resolvedAvatarUrl = avatarReady ? targetAvatarUrl : DEFAULT_AVATAR_PATH;
    prepared.resolvedBackgroundUrl = backgroundReady ? targetBackgroundUrl : fallbackBackgroundUrl;

    return prepared;
  }

  setNotice(message) {
    this.state.notice = message;
    this.state.error = "";
    this.render();
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => {
      this.state.notice = "";
      this.render();
    }, 2400);
  }

  setError(message) {
    this.state.error = message;
    this.state.notice = "";
    this.render();
    window.clearTimeout(this.errorTimer);
    this.errorTimer = window.setTimeout(() => {
      this.state.error = "";
      this.render();
    }, 3200);
  }

  celebrateSave() {
    this.confettiBurstEl?.remove();
    window.clearTimeout(this.confettiTimer);

    const burst = document.createElement("div");
    burst.className = "confetti-burst";

    const palette = ["#c8ff00", "#ffffff", "#00d1ff", "#ff8a00", "#ff3d7f", "#7c4dff"];
    const count = 96;

    for (let index = 0; index < count; index += 1) {
      const piece = document.createElement("span");
      piece.className = "confetti-piece";
      const angle = Math.random() * Math.PI * 2;
      const distance = 140 + Math.random() * 480;
      const driftX = Math.cos(angle) * distance;
      const driftY = Math.sin(angle) * distance;
      piece.style.setProperty("--confetti-x", `${driftX.toFixed(2)}px`);
      piece.style.setProperty("--confetti-y", `${driftY.toFixed(2)}px`);
      piece.style.setProperty("--confetti-mid-x", `${(driftX * 0.62).toFixed(2)}px`);
      piece.style.setProperty("--confetti-mid-y", `${(driftY * 0.62 - 36).toFixed(2)}px`);
      piece.style.setProperty("--confetti-rotate", `${(Math.random() * 960 - 480).toFixed(2)}deg`);
      piece.style.setProperty("--confetti-delay", `${(Math.random() * 0.09).toFixed(3)}s`);
      piece.style.setProperty("--confetti-duration", `${(1.2 + Math.random() * 0.55).toFixed(3)}s`);
      piece.style.setProperty("--confetti-size", `${(8 + Math.random() * 10).toFixed(2)}px`);
      piece.style.setProperty("--confetti-color", palette[index % palette.length]);
      piece.style.setProperty("--confetti-opacity", `${(0.84 + Math.random() * 0.16).toFixed(3)}`);
      if (Math.random() > 0.55) {
        piece.classList.add("confetti-piece--circle");
      }
      burst.appendChild(piece);
    }

    document.body.appendChild(burst);
    this.confettiBurstEl = burst;
    this.confettiTimer = window.setTimeout(() => {
      burst.remove();
      if (this.confettiBurstEl === burst) {
        this.confettiBurstEl = null;
      }
    }, 2200);
  }

  downloadProfileQr() {
    const profileUrl = buildProfileUrl(this.state.routePubky);
    if (!profileUrl) return;
    const svg = renderQrSvg(profileUrl, 10);
    download(`mypubky-${this.state.routePubky || "profile"}-qr.svg`, svg, "image/svg+xml;charset=utf-8");
    this.setNotice("Profile QR downloaded.");
  }

  render() {
    const profile = this.currentProfileView();
    const routeView = this.state.routePubky ? "profile" : "home";
    const shouldShowProfileSkeleton = routeView === "profile" && !profile;
    this.root.innerHTML = `
      <div class="shell shell--${routeView}">
        ${routeView === "home" ? renderHome({ motionMode: HERO_MOTION_MODE, loopTiming: this.getHeroLoopTimingAttributes() }) : shouldShowProfileSkeleton ? renderProfileSkeleton() : renderProfile(profile, this.state)}
        ${renderModal(this.state)}
        ${renderToasts(this.state)}
        <input id="avatar-upload" type="file" accept="${Object.keys(IMAGE_TYPES).join(",")}" hidden />
        <input id="background-upload" type="file" accept="${Object.keys({ ...IMAGE_TYPES, ...VIDEO_TYPES }).join(",")}" hidden />
      </div>
    `;
    this.bindImageFallbacks();
    this.applyProfileParallax();
    this.queueProfileNameFit();
    if (routeView === "home" && this.shouldUseScrollDrivenHeroMotion()) {
      this.updateHeroVisualMotionFromProgress(this.getWindowScrollProgress());
    }
  }

  bindImageFallbacks() {
    const images = [...this.root.querySelectorAll("img[data-fallback-src]")];
    for (const image of images) {
      image.addEventListener(
        "error",
        () => {
          const fallbackSrc = image.dataset.fallbackSrc;
          if (!fallbackSrc || image.dataset.fallbackApplied === "true") return;
          image.dataset.fallbackApplied = "true";
          image.src = fallbackSrc;
        },
        { once: true }
      );
    }
  }

  bindCardHeightObserver() {
    this.cardHeightObserver?.disconnect?.();
    this.cardHeightObserver = null;
  }

}
