import {
  lazy,
  memo,
  Suspense,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  type MouseEvent,
} from "react";
import { Link } from "react-router";
import {
  Info,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  BookOpen,
  Calendar,
  Download,
  Volume2,
  VolumeX,
} from "lucide-react";
import { decodeThumbhash } from "@/lib/thumbhash";
import { HERO_BANNER_SIZE } from "@/lib/design-system";
import { useAmbientColor } from "@/hooks/useAmbientColor";
import { useHeroTrailersEnabled } from "@/hooks/useHeroTrailersEnabled";
import { usePageActivity } from "@/hooks/usePageActivity";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { HeroOverviewText } from "./HeroOverviewText";
import { heroClipUrl } from "./heroClips";
import HeroTrailerLayer from "./HeroTrailerLayer";
import {
  HERO_TRAILER_BLACK_MS,
  HERO_TRAILER_STILL_HOLD_MS,
  heroTrailerEnabled,
  heroTrailerStage,
} from "./heroTrailer";
import { LocalErrorBoundary } from "./LocalErrorBoundary";
import { joinList } from "@/lib/appLocale";
import { hasArabicScript } from "@/lib/direction";
import { cn } from "@/lib/utils";
import type { SectionItem } from "@/api/types";
import { buildItemHref, buildMediaPlayHref } from "@/lib/mediaNavigation";
import { useAudiobookPlaybackController } from "@/pages/audiobooks/player/audiobookPlaybackContext";
import { parseWatchHref } from "@/pages/watchRouteHelpers";
import { markPlaybackIntent } from "@/player/first-frame";
import ViewTransitionLink from "@/components/ViewTransitionLink";
import { useEpisodeSpoilerPrefs } from "@/hooks/useEpisodeSpoilerPrefs";
import { useTitleLogo } from "@/hooks/useTitleArt";
import { episodeName, episodeOwnTitle } from "@/lib/episodeCardLabels";
import { isEpisodeStill, isEpisodeUnwatched } from "@/lib/episodeSpoilers";
import { RatingEntry } from "@/components/ratings/RatingEntry";
import MachineTranslatedLabel from "@/pages/ItemDetail/components/MachineTranslatedLabel";
import { useT } from "@/i18n";
import { formatHeroMetadata } from "./heroMetadata";
import { mediaPlayLabel } from "@/lib/mediaPlayLabel";

// On-view translation for the visible slide loads after the hero itself, so
// it stays out of the launch bundle; the plain overview shows meanwhile.
const HeroOverview = lazy(() => import("./HeroOverview"));

/** What holds the slideshow: the pointer over the hero, or focus inside it. */
type HoldReason = "hover" | "focus";
type Holds = Record<HoldReason, boolean>;

/**
 * Ends one hold. The pointer leaving also ends a focus hold whose focus is no
 * longer inside. It never sets a hold, so holds Play cleared stay off, and it
 * returns `holds` itself when nothing changes.
 */
function releaseHold(holds: Holds, reason: HoldReason, focusInside: boolean): Holds {
  const next =
    reason === "hover"
      ? { hover: false, focus: holds.focus && focusInside }
      : { ...holds, focus: false };
  return next.hover === holds.hover && next.focus === holds.focus ? holds : next;
}

interface HeroBannerProps {
  items: SectionItem[];
  maxSlides?: number;
  /**
   * Override the container height classes. Defaults to the standard hero size
   * used on the home page. Library Recommended passes the taller marquee size.
   */
  heightClassName?: string;
  /**
   * When true, the hero has no border-b and no bottom margin — it bleeds into
   * the content below via the stronger bottom gradient. Used by the Library
   * Recommended tab where the marquee header overlays the top.
   */
  bleed?: boolean;
  /**
   * When true, adds extra top padding inside the hero so the title block clears
   * a sticky marquee header overlaying the top of the frame.
   */
  reserveHeaderSpace?: boolean;
  /**
   * Library id used for building Play links. Forwarded as a `libraryId` query
   * param so the watch/item routes can scope back to the right library.
   */
  libraryId?: number;
  /**
   * Refetches the items while an on-view translation of the shown slide runs,
   * so the translated description replaces the original in place.
   */
  onRefreshItems?: () => void;
}

const HeroBackdropSlide = memo(function HeroBackdropSlide({
  slide,
  isActive,
  shouldLoad,
  hideImage,
  faded,
}: {
  slide: SectionItem;
  isActive: boolean;
  shouldLoad: boolean;
  hideImage: boolean;
  /**
   * The slide's clip is taking over, so its still steps aside for the fade to
   * black. Kept mounted rather than unmounted, so it can come straight back if
   * the clip fails.
   */
  faded?: boolean;
}) {
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  // Keep the browser's loaded image visible while a refreshed URL is pending.
  // Distant slides retain their loaded source until they become a neighbor.
  const imageUrl = shouldLoad ? slide.backdrop_url : loadedUrl;
  const thumbhash =
    !hideImage && slide.backdrop_thumbhash ? decodeThumbhash(slide.backdrop_thumbhash) : "";

  return (
    <div
      aria-roledescription="slide"
      className={`bg-muted absolute inset-0 transition-opacity duration-1000 ease-in-out ${isActive && !faded ? "opacity-100" : "opacity-0"}`}
      style={
        thumbhash
          ? {
              backgroundImage: `url(${thumbhash})`,
              backgroundSize: "cover",
              backgroundPosition: "center 20%",
            }
          : undefined
      }
    >
      {slide.backdrop_url && imageUrl && (
        <img
          src={imageUrl}
          alt=""
          fetchPriority={isActive ? "high" : "low"}
          className={cn(
            "h-full w-full object-cover object-[center_20%] transition-opacity duration-(--duration-slow)",
            loadedUrl ? "opacity-100" : "opacity-0",
          )}
          style={{
            filter: `brightness(var(--hero-backdrop-brightness, 0.78)) saturate(var(--hero-backdrop-saturate, 0.95))${hideImage ? " blur(24px)" : ""}`,
          }}
          onLoad={() => setLoadedUrl(imageUrl)}
        />
      )}
    </div>
  );
});

/**
 * A slide's release date as "18 Dec 2026", or "" when there is none or it has
 * already passed.
 *
 * An unowned curated title stays Coming soon past the date its snapshot carries:
 * that date is when a title opened, not when a copy can be owned. A past date
 * under the badge would read as a mistake, so only an upcoming one is shown.
 */
function formatHeroReleaseDate(value: string | undefined): string {
  if (!value) return "";
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  if (parsed.getTime() <= Date.now()) return "";
  return parsed.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function seriesHeading(slide: SectionItem | undefined) {
  return slide?.type === "episode" ? slide.series_title?.trim() : undefined;
}

export default function HeroBanner({
  items,
  maxSlides = 10,
  heightClassName = HERO_BANNER_SIZE,
  bleed = false,
  reserveHeaderSpace = false,
  libraryId,
  onRefreshItems,
}: HeroBannerProps) {
  const t = useT();
  const spoilerPrefs = useEpisodeSpoilerPrefs();
  // Logos that failed to load; their slides fall back to the text title.
  const [failedLogos, setFailedLogos] = useState<ReadonlySet<string>>(() => new Set());
  const slides = useMemo(() => items.slice(0, maxSlides), [items, maxSlides]);
  const pendingSlideIds = useMemo(
    () =>
      new Set(
        slides
          .filter((slide) => slide.pending_translation_language)
          .map((slide) => slide.content_id),
      ),
    [slides],
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const { isVisible: pageVisible } = usePageActivity();
  const sectionRef = useRef<HTMLElement>(null);
  // Unknown until the observer first reports, so a hero mounted below the
  // fold preloads nothing; without IntersectionObserver it counts as shown.
  const [onScreen, setOnScreen] = useState(() => typeof IntersectionObserver === "undefined");
  // A hero scrolled out of view or in a background tab neither advances nor
  // downloads the next slide's backdrop.
  const shown = pageVisible && onScreen;
  const audiobookPlayback = useAudiobookPlaybackController();
  // Bumped whenever auto-advance restarts a fresh 8s cycle — after the slide
  // changes, after the user unpauses, or when the hero is shown again. Used as
  // part of the progress-rail key so the CSS animation restarts in lockstep
  // with the setInterval timer (otherwise, resuming via animation-play-state
  // desyncs: rail finishes before the next slide advance, or vice-versa,
  // depending on when the user paused).
  const [playCycle, setPlayCycle] = useState(0);

  const next = useCallback(() => {
    setActiveIndex((current) => (current + 1) % slides.length);
  }, [slides.length]);

  const prev = useCallback(() => {
    setActiveIndex((current) => (current - 1 + slides.length) % slides.length);
  }, [slides.length]);

  // Two separate reasons stop the slideshow. The pointer over the hero or
  // focus inside it holds it, and the hold ends only once both have left.
  // The Pause/Play button records the user's choice, which hover and focus
  // never change. Under reduced motion the slideshow starts stopped and runs
  // only after the user presses Play.
  const reduceMotion = usePrefersReducedMotion();
  const [holds, setHolds] = useState<Holds>({ hover: false, focus: false });
  const held = holds.hover || holds.focus;
  const [choice, setChoice] = useState<"play" | "pause" | null>(null);
  const wantsPlay = choice === "play" || (choice === null && !reduceMotion);
  // Whether the user and the holds let the slideshow run.
  const autoplaying = wantsPlay && !held;
  // What actually happens: drives the timer and the progress rail.
  const advancing = autoplaying && shown;
  // Each time the slideshow starts running again, playCycle bumps so the rail
  // animation restarts at scaleX(0) in sync with the fresh 8s interval the
  // effect below starts.
  const [railRunning, setRailRunning] = useState(advancing);
  if (railRunning !== advancing) {
    setRailRunning(advancing);
    if (advancing) setPlayCycle((c) => c + 1);
  }
  // A mouse press while the pointer is over the hero turns a focus hold into
  // a hover hold, and the focus that press moves onto a button holds as hover
  // too, so the slideshow stays held under the pointer and still resumes when
  // the pointer leaves, as it did before hover and focus were split.
  // `pressing` lasts from that press to the focus it causes, its release, its
  // context menu, the end of a drag it starts, or the pointer leaving.
  const pressing = useRef(false);
  // Whether the pointer is over the hero. Unlike the hover hold, Play does
  // not clear it.
  const pointerInside = useRef(false);
  const hold = useCallback((reason: HoldReason) => {
    setHolds((h) => (h[reason] ? h : { ...h, [reason]: true }));
  }, []);
  const pressHold = useCallback(() => {
    setHolds((h) => (h.focus ? { hover: true, focus: false } : h));
  }, []);
  const release = useCallback((reason: HoldReason) => {
    // A focused control can go without a blur (see the effect below), so
    // the pointer leaving rechecks where focus is.
    const focusInside = !!sectionRef.current?.contains(document.activeElement);
    setHolds((h) => releaseHold(h, reason, focusInside));
  }, []);
  const endPress = useCallback(() => {
    pressing.current = false;
  }, []);

  // The pause control. Unpausing bumps playCycle so the rail animation restarts
  // at scaleX(0) in sync with the fresh 8s interval started below.
  const togglePause = useCallback(() => {
    if (wantsPlay) {
      setChoice("pause");
      return;
    }
    // Pressing Play starts the slideshow now, even under the pointer.
    setChoice("play");
    setHolds({ hover: false, focus: false });
  }, [wantsPlay]);

  // A browser removes a focused control (Translate, once pressed) without a
  // blur, leaving focus on the page body. While a focus hold is on, the next
  // focus or press anywhere ends it once focus is no longer inside.
  useEffect(() => {
    if (!holds.focus) return;
    const releaseIfOutside = () => {
      if (!sectionRef.current?.contains(document.activeElement)) release("focus");
    };
    // Capture, so a control elsewhere that stops its press still counts.
    document.addEventListener("focusin", releaseIfOutside, true);
    document.addEventListener("pointerdown", releaseIfOutside, true);
    return () => {
      document.removeEventListener("focusin", releaseIfOutside, true);
      document.removeEventListener("pointerdown", releaseIfOutside, true);
    };
  }, [holds.focus, release]);

  const current = slides[activeIndex] ?? slides[0];

  /*
   * Title art. The hero names a title the way the rest of the app does, on the
   * same `ui.title_art` choice the title pages read. Until the profile's answer
   * is known the logo's box is reserved rather than flashing text, and a logo
   * that fails to load falls back to the text for that slide.
   */

  /* ── Hero trailer ─────────────────────────────────────────────────────────
   * The active slide's clip, when it has one: the still holds, fades out to
   * black, and the muted clip plays at its own length, handing the carousel on
   * when it ends. `./heroTrailer` owns the gates and which layer is on screen;
   * this only runs the timers and the element.
   *
   * Every step is opt-outable on purpose. A clip that is slow, blocked or
   * missing never leaves the backdrop still, so the hero is never a black
   * screen and never a spinner.
   */
  const [clipHeld, setClipHeld] = useState(false);
  const [clipReady, setClipReady] = useState(false);
  const [clipFadeDone, setClipFadeDone] = useState(false);
  const [clipFailed, setClipFailed] = useState(false);
  const [clipProgress, setClipProgress] = useState(0);
  /** The slide the sequence above belongs to; a new slide starts it over. */
  const [clipSeededId, setClipSeededId] = useState<string | null>(null);
  const [heroOnScreen, setHeroOnScreen] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  /*
   * Both media settings start as "backdrop only" and are corrected on the
   * client, so neither the server's markup nor the first paint can be a clip.
   */
  const [reducedMotion, setReducedMotion] = useState(true);
  const [saveData, setSaveData] = useState(true);
  /** Muted unless the viewer says otherwise; see `handleClipMuteToggle`. */
  const [clipMuted, setClipMuted] = useState(true);
  const clipVideoRef = useRef<HTMLVideoElement | null>(null);

  const heroTrailersEnabled = useHeroTrailersEnabled();
  const clipUrl = current ? heroClipUrl(current) : undefined;
  // Two gates decide whether a slide plays its clip: this profile asked for
  // hero trailers, and the slide and device allow one. The setting's first read
  // is undefined, so the hero holds its backdrop until the answer arrives.
  const clipEnabled =
    heroTrailersEnabled === true &&
    heroTrailerEnabled({
      hasClip: Boolean(clipUrl) && !clipFailed,
      reducedMotion,
      saveData,
    });
  // Which layer is on screen. Derived, so a clip that cannot play can never
  // leave the still and the fade cannot start before the clip is ready.
  const clipStage = heroTrailerStage({
    enabled: clipEnabled,
    held: clipHeld,
    ready: clipReady,
    faded: clipFadeDone,
  });
  // The pause control stops the clip too; a pointer hovering the hero does not.
  const clipPlaying =
    clipEnabled && clipStage === "video" && heroOnScreen && tabVisible && advancing;

  /*
   * A new slide starts over — the still again, nothing carried in from the last
   * one. React's "adjust state when a prop changes" pattern: one render instead
   * of two, and no flash of the previous slide's clip.
   */
  if (current && clipSeededId !== current.content_id) {
    setClipSeededId(current.content_id);
    setClipFadeDone(false);
    setClipHeld(false);
    setClipReady(false);
    setClipFailed(false);
    setClipProgress(0);
    // Sound is a per-slide choice: the next slide starts muted, which is also
    // the only state a clip is allowed to autoplay in.
    setClipMuted(true);
    // A logo that failed on the last slide says nothing about this one.
    setFailedLogos(new Set());
  }

  /* Read once on the client, and again whenever the media query changes. */
  useEffect(() => {
    // Older browsers — and jsdom — may not provide matchMedia; the defaults
    // (reduced motion, save-data) keep clips off there.
    if (typeof window.matchMedia !== "function") return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;

    const sync = () => {
      setReducedMotion(motion.matches);
      setSaveData(Boolean(connection?.saveData));
    };

    sync();
    motion.addEventListener("change", sync);

    return () => motion.removeEventListener("change", sync);
  }, []);

  /* Hold the still before the clip may be revealed. */
  useEffect(() => {
    if (!clipEnabled || clipHeld) {
      return;
    }

    const timer = window.setTimeout(() => setClipHeld(true), HERO_TRAILER_STILL_HOLD_MS);

    return () => window.clearTimeout(timer);
  }, [clipEnabled, clipHeld]);

  /*
   * The hold is over and the clip is ready, so the backdrop fades out to black
   * and the clip fades in behind it. Both are timer callbacks — nothing on the
   * render path sets state, so there is no cascading render to pay for.
   */
  useEffect(() => {
    if (!clipEnabled || !clipHeld || !clipReady || clipFadeDone) {
      return;
    }

    const timer = window.setTimeout(() => setClipFadeDone(true), HERO_TRAILER_BLACK_MS);

    return () => window.clearTimeout(timer);
  }, [clipEnabled, clipHeld, clipReady, clipFadeDone]);

  /* Nothing plays off screen: pause when the tab is hidden or the hero leaves view. */
  useEffect(() => {
    const onVisibilityChange = () => setTabVisible(!document.hidden);

    onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    const hero = sectionRef.current;

    // Older browsers — and jsdom — have no observer: the hero simply keeps playing.
    if (!hero || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setHeroOnScreen(entry.isIntersecting);
        }
      },
      { threshold: 0.15 },
    );

    observer.observe(hero);

    return () => observer.disconnect();
  }, []);

  const handleClipReady = useCallback(() => setClipReady(true), []);
  const handleClipUnavailable = useCallback(() => setClipFailed(true), []);
  const handleClipProgress = useCallback((fraction: number) => setClipProgress(fraction), []);

  /*
   * The sound control. Unmuting is a gesture, so it happens here rather than in
   * an effect, and the element is asked rather than the state — a slide change
   * mounts a new element, and the two must never be allowed to disagree.
   */
  const handleClipMuteToggle = useCallback(() => {
    const video = clipVideoRef.current;
    const next = video ? !video.muted : !clipMuted;

    if (video) {
      video.muted = next;

      // Safari will not make a clip audible that began muted unless the element
      // is played again inside the gesture that asked for sound.
      if (!next) {
        const started = video.play();

        if (started && typeof started.catch === "function") {
          void started.catch(() => undefined);
        }
      }
    }

    setClipMuted(next);
  }, [clipMuted]);

  /*
   * The clip ends: its own length is the slide's length. With another slide to
   * show, the carousel moves on; on its own it starts the sequence again, which
   * `HeroTrailerLayer` rewinds the element for.
   */
  const handleClipEnded = useCallback(() => {
    setClipFadeDone(false);
    setClipHeld(false);
    setClipProgress(0);

    if (slides.length > 1) {
      next();
    }
  }, [next, slides.length]);

  // `activeIndex` is in the dep list so that manual navigation (prev/next
  // chevrons) also resets the 8s countdown — otherwise after clicking next at
  // t=5s the auto-advance would still fire at t=8 instead of t=13, desyncing
  // with the progress rail that restarts on slide change. A slide with a clip
  // sets its own pace: the clip's end moves the carousel on, not a timer.
  useEffect(() => {
    if (slides.length <= 1 || !advancing) return;
    const timer = setInterval(next, 8000);
    return () => clearInterval(timer);
  }, [next, slides.length, advancing, activeIndex]);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setOnScreen(entry.isIntersecting);
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [slides.length]);

  useAmbientColor(current?.backdrop_thumbhash);
  // An episode's logo names the series. Use it only when the same name
  // is available as text for screen readers and failed artwork.
  const usableLogo = (slide: SectionItem | undefined) =>
    slide?.logo_url &&
    (slide.type !== "episode" || seriesHeading(slide)) &&
    !failedLogos.has(slide.logo_url)
      ? slide.logo_url
      : undefined;
  // The slide is named by its logo, as on the item page.
  const { titleLogoUrl, holdTitle } = useTitleLogo(usableLogo(current));
  // Fetch the next slide's logo along with its backdrop, so its title is
  // ready when the slide changes.
  const nextIndex = (activeIndex + 1) % Math.max(slides.length, 1);
  const nextSlide = shown && slides.length > 1 ? slides[nextIndex] : undefined;
  const nextLogoUrl = useTitleLogo(usableLogo(nextSlide)).titleLogoUrl;
  useEffect(() => {
    if (nextLogoUrl) new Image().src = nextLogoUrl;
  }, [nextLogoUrl]);
  if (slides.length === 0) return null;
  if (!current) return null;
  /*
   * The logo is resolved here, past the guard above, because it reads the slide:
   * the art when the profile's `ui.title_art` allows it, the box held while that
   * answer is still unknown, and the text when the art is off or failed to load.
   */

  const overviewShown =
    Boolean(current.overview) &&
    !(
      spoilerPrefs.hideOverviews &&
      current.type === "episode" &&
      isEpisodeUnwatched({
        played: current.user_state?.played,
        position_seconds: current.position_seconds,
      })
    );
  const overviewFallback = overviewShown ? (
    <div className="mb-7 max-w-2xl">
      <HeroOverviewText overview={current.overview} />
      {current.machine_translated_fields?.includes("overview") && (
        <MachineTranslatedLabel className="mt-1.5" />
      )}
    </div>
  ) : null;

  const series = seriesHeading(current);
  const heading = series || episodeName(t, current.episode_number, current.title);
  const underSeries = Boolean(series) && series !== current.title.trim();
  const episodeTitle = underSeries
    ? episodeOwnTitle(current.episode_number, current.title)
    : undefined;
  const metadata = formatHeroMetadata(current);

  const slideCount = slides.length;
  const padded = (n: number) => String(n).padStart(2, "0");
  const activeAudiobookPlaying =
    current.type === "audiobook" && audiobookPlayback?.active?.contentId === current.content_id
      ? audiobookPlayback.active.playing
      : null;
  const playLabel = mediaPlayLabel(current, activeAudiobookPlaying);
  const playHref = buildMediaPlayHref({
    contentId: current.content_id,
    type: current.type,
    libraryId,
  });

  /*
   * A curated "Most Anticipated" slide whose title the library does not own has
   * no catalog item to play and no item page to open. It offers Coming soon with
   * its release date, or a Request once the title is out, and its More Info goes
   * to the external title page Discover uses. `availability` is absent on every
   * other card, so every existing row keeps Play exactly as before.
   */
  const availability = current?.anticipated_availability;
  const unowned = availability !== undefined && availability !== "in_library";
  const releasedUnowned = availability === "released_unowned";
  const comingSoonDate = formatHeroReleaseDate(current?.release_date ?? undefined);
  const comingSoonLabel = comingSoonDate ? `Coming soon · ${comingSoonDate}` : "Coming soon";
  // Every card now carries its TMDB ID, so only a slide the library does not
  // own opens the external title page; the rest open their item page.
  const titleHref =
    unowned && current?.tmdb_id
      ? `/title/${encodeURIComponent(current.type)}/${current.tmdb_id}`
      : buildItemHref({ contentId: current.content_id, libraryId });
  // Previous, play/pause and next share one dark pill, in the order media
  // players use. Each button is 44px wide and its hit area 44px tall. Below
  // lg, the scroll margin brings a focused button out from under the sticky
  // header.
  const slideButtonClass =
    "relative flex h-8 w-11 scroll-mt-24 items-center justify-center rounded-full text-white/85 transition-colors after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] hover:text-white lg:scroll-mt-0";

  const handlePlayClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (activeAudiobookPlaying == null) {
      // This Play link navigates without the playback controller, so it
      // starts the first-frame clock itself. A modified or non-primary click
      // opens another tab, which this tab's clock cannot time.
      const opensHere =
        event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
      const request = opensHere ? parseWatchHref(playHref) : null;
      if (request) markPlaybackIntent(request.requestKey);
      return;
    }
    event.preventDefault();
    audiobookPlayback?.toggleActivePlayback();
  };

  return (
    <section
      ref={sectionRef}
      className={cn(
        "home-hero relative flex w-full flex-col overflow-hidden",
        heightClassName,
        bleed ? "-mt-[96px] mb-0 sm:-mt-[104px]" : "border-border/60 mb-10 border-b",
      )}
      aria-roledescription="carousel"
      aria-label={t("web.home.hero.carouselLabel")}
      // A touch has no hover, and its emulated mouse entry would hold the
      // slideshow until the next tap elsewhere.
      onPointerEnter={(e) => {
        if (e.pointerType === "touch") return;
        pointerInside.current = true;
        hold("hover");
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "touch") return;
        pointerInside.current = false;
        pressing.current = false;
        release("hover");
      }}
      onMouseDown={(e) => {
        // A screen reader's simulated click has no pointer over the hero.
        if (!pointerInside.current) return;
        pressing.current = true;
        // A right or middle click leaves a keyboard user's focus in place.
        if (e.button === 0) pressHold();
      }}
      onMouseUp={endPress}
      onContextMenu={endPress}
      // A drag swallows the press's mouseup.
      onDragEnd={endPress}
      onFocus={() => {
        hold(pressing.current ? "hover" : "focus");
        pressing.current = false;
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) release("focus");
      }}
    >
      {/* Preload the slide that comes next while the hero is shown; retain
          loaded backdrops for crossfades. Going back fades in from the
          thumbhash. */}
      {slides.map((slide, i) => (
        <HeroBackdropSlide
          key={slide.content_id ?? i}
          slide={slide}
          hideImage={
            spoilerPrefs.hideImages &&
            slide.type === "episode" &&
            isEpisodeStill(slide.backdrop_is_episode_still) &&
            isEpisodeUnwatched({
              played: slide.user_state?.played,
              position_seconds: slide.position_seconds,
            })
          }
          isActive={i === activeIndex}
          faded={i === activeIndex && clipEnabled && clipStage !== "still"}
          shouldLoad={i === activeIndex || (shown && i === nextIndex)}
        />
      ))}

      {/* Hero trailer: the black the still fades through, then the clip. Both
          sit under the scrims, so the title block keeps its contrast. */}
      {clipEnabled && (
        <div
          className="hero-trailer-black"
          data-visible={clipStage === "still" ? "false" : "true"}
          style={{ transitionDuration: `${HERO_TRAILER_BLACK_MS}ms` }}
        />
      )}
      {clipEnabled && clipUrl && (
        <HeroTrailerLayer
          key={current.content_id}
          videoRef={clipVideoRef}
          clipUrl={clipUrl}
          stage={clipStage}
          muted={clipMuted}
          playing={clipPlaying}
          onReady={handleClipReady}
          onProgress={handleClipProgress}
          onEnded={handleClipEnded}
          onUnavailable={handleClipUnavailable}
        />
      )}

      {/* Gradient overlays */}
      {bleed && <div className="hero-top-scrim" />}
      <div className={bleed ? "hero-gradient-strong" : "hero-gradient"} />
      <div className="ambient-glow" />
      <div className="hero-gradient-left" />
      {!bleed && <div className="hero-vignette" />}

      {/* Content */}
      <div
        className={cn(
          "relative z-10 flex flex-1 items-end px-4 pb-10 sm:px-6 sm:pb-12 lg:px-10 lg:pb-16 xl:px-12",
          // A tall title block grows the hero rather than overflowing it;
          // the top padding keeps the title off the top edge (and, below
          // sm, clear of the slide controls) when that happens.
          reserveHeaderSpace
            ? cn(slides.length > 1 ? "pt-36" : "pt-24", "sm:pt-28 lg:pt-32")
            : "pt-16",
        )}
      >
        <div className="w-full max-w-[1380px]">
          <div className="max-w-3xl">
            <p className="hero-eyebrow mb-4 hidden sm:block">
              <span className="hero-eyebrow-strong">Featured</span>
              <span className="hero-eyebrow-divider">—</span>
              <span>No. {padded(activeIndex + 1)}</span>
            </p>
            {titleLogoUrl || holdTitle ? (
              // A fixed box, so the details below do not move while the logo loads.
              <div
                key={current.content_id}
                className={cn(
                  "h-20 w-full max-w-[420px] sm:h-24 lg:h-28 lg:max-w-[480px]",
                  episodeTitle ? "mb-2" : "mb-5",
                )}
              >
                <h1 className="sr-only">{heading}</h1>
                {titleLogoUrl && (
                  <img
                    src={titleLogoUrl}
                    alt=""
                    decoding="async"
                    className="h-full w-full object-contain object-left rtl:object-right"
                    onError={() => setFailedLogos((failed) => new Set(failed).add(titleLogoUrl))}
                  />
                )}
              </div>
            ) : (
              <h1
                key={current.content_id}
                className={cn(
                  "bidi-text font-display max-w-4xl text-4xl font-extrabold tracking-[-0.04em] text-balance wrap-anywhere sm:text-5xl lg:text-6xl xl:text-7xl",
                  episodeTitle ? "mb-2" : "mb-4",
                )}
                data-cursive={hasArabicScript(heading) || undefined}
                style={{ textShadow: "var(--hero-text-shadow, none)" }}
              >
                {heading}
              </h1>
            )}
            {episodeTitle && (
              <p
                className="bidi-text mb-4 text-lg font-semibold text-balance wrap-anywhere text-white/90 sm:text-xl lg:text-2xl"
                data-cursive={hasArabicScript(episodeTitle) || undefined}
                style={{ textShadow: "var(--hero-text-shadow, none)" }}
              >
                {episodeTitle}
              </p>
            )}
            {metadata.length > 0 && (
              <div className="hero-meta-track mb-5 text-white/85">
                {metadata.map((entry) =>
                  entry.rating ? (
                    <RatingEntry key={entry.key} rating={entry.rating} size="sm" />
                  ) : (
                    <span key={entry.key}>{entry.label}</span>
                  ),
                )}
              </div>
            )}
            {/* The plain overview stands in while the chunk loads, and for good
              if it fails to load. */}
            <LocalErrorBoundary fallback={overviewFallback}>
              <Suspense fallback={overviewFallback}>
                <HeroOverview
                  item={overviewShown ? current : undefined}
                  pendingContentIds={pendingSlideIds}
                  onRefreshItems={onRefreshItems}
                />
              </Suspense>
            </LocalErrorBoundary>
            <div className="flex flex-wrap items-center gap-3">
              {unowned ? (
                releasedUnowned ? (
                  <ViewTransitionLink
                    to={titleHref}
                    className="pill pill-primary transition-colors duration-(--duration-fast)"
                  >
                    <Download className="h-4 w-4" />
                    Request
                  </ViewTransitionLink>
                ) : (
                  <span className="pill pill-glass cursor-default">
                    <Calendar className="h-4 w-4" />
                    {comingSoonLabel}
                  </span>
                )
              ) : (
                <Link
                  to={playHref}
                  onClick={handlePlayClick}
                  className="pill pill-primary transition-colors duration-(--duration-fast)"
                >
                  {current.type === "ebook" ? (
                    <BookOpen className="h-4 w-4" />
                  ) : activeAudiobookPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                  {playLabel}
                </Link>
              )}
              <ViewTransitionLink
                to={titleHref}
                itemType={current.type}
                className="pill pill-glass transition-colors duration-(--duration-fast)"
              >
                <Info className="h-4 w-4" />
                More Info
              </ViewTransitionLink>
            </div>
          </div>
        </div>
      </div>

      {/* Live region for screen readers */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {underSeries
          ? joinList([heading, episodeName(t, current.episode_number, current.title)])
          : heading}
      </div>

      {/* Slide controls. They sit in a band the content's padding keeps
          empty, so the title, details and buttons never run under them:
          below sm in the top corner, inside the top padding (lower when
          `reserveHeaderSpace` leaves room for the marquee header); on sm+
          in the bottom corner, inside the bottom padding. One set of
          buttons serves every width, so focus survives a resize. */}
      {slides.length > 1 && (
        <div
          className={cn(
            "absolute end-4 z-20 flex items-center gap-3 sm:end-6 sm:top-auto sm:bottom-2 lg:end-10 lg:bottom-6 xl:end-12",
            reserveHeaderSpace ? "top-24" : "top-4",
          )}
        >
          <div className="hero-slide-counter hidden sm:inline-flex" aria-hidden="true">
            <span className="num">{padded(activeIndex + 1)}</span>
            <span className="sep" />
            <span>{padded(slideCount)}</span>
          </div>
          <div
            className="hero-progress-rail hidden w-20 sm:block md:w-36"
            data-paused={advancing ? "false" : "true"}
            data-clip={clipEnabled ? "true" : "false"}
            aria-hidden="true"
          >
            {/* The key restarts the animation in lockstep with the
                  setInterval timer: on slide change, and whenever the timer
                  starts a fresh 8s cycle (unpause, the hero shown again, or
                  the slide count changing, which the timer effect depends
                  on). Stopping mid-cycle freezes the bar via
                  `animation-play-state: paused` without remounting. */}
            {clipEnabled ? (
              <span style={{ width: `${Math.round(clipProgress * 100)}%` }} />
            ) : (
              <span key={`${activeIndex}-${playCycle}-${slideCount}`} />
            )}
          </div>
          {/* On phones the counter rides in the pill, which backs it over
                bright artwork. */}
          <div className="flex items-center rounded-full border border-white/10 bg-black/60 backdrop-blur-md">
            <div
              className="hero-slide-counter ps-3.5 pe-1 text-white/85 sm:hidden"
              aria-hidden="true"
            >
              <span className="num">{padded(activeIndex + 1)}</span>
              <span>/</span>
              <span>{padded(slideCount)}</span>
            </div>
            <button
              type="button"
              onClick={prev}
              aria-label={t("web.home.hero.previousSlide")}
              className={slideButtonClass}
            >
              <ChevronLeft className="size-4" />
            </button>

            <button
              type="button"
              onClick={handleClipMuteToggle}
              aria-label={clipMuted ? "Unmute trailer" : "Mute trailer"}
              className="flex h-7 w-7 items-center justify-center rounded-full text-white/70 transition-colors hover:text-white"
            >
              {clipMuted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={togglePause}
              aria-label={
                wantsPlay ? t("web.home.hero.pauseSlideshow") : t("web.home.hero.playSlideshow")
              }
              className={slideButtonClass}
            >
              {wantsPlay ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={next}
              aria-label={t("web.home.hero.nextSlide")}
              className={slideButtonClass}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
