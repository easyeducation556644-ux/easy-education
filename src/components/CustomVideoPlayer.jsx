import { useState, useRef, useEffect, useMemo } from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Settings,
  AlertCircle,
  RotateCw,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Check,
  Gauge,
  SlidersHorizontal,
  PictureInPicture2,
} from "lucide-react"
import { getRumbleStreams } from "../lib/rumbleSource"

const YOUTUBE_REGEX =
  /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/
const DRIVE_REGEX =
  /drive\.google\.com\/(?:file\/d\/|open\?id=)([a-zA-Z0-9_-]+)/
const DAILYMOTION_REGEX =
  /(?:dailymotion\.com\/video\/|dai\.ly\/)([a-zA-Z0-9]+)/
const RUMBLE_REGEX =
  /rumble\.com\/(?:embed\/)?(v[a-zA-Z0-9]+)(?:[-/?#.]|$)/
const DEFAULT_PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const CONTROLS_HIDE_DELAY_MS = 4000
// YouTube picks its stream quality from the iframe's layout size, so each choice maps to an internal width.
const YT_QUALITY_WIDTH = { "1080": 1920, "720": 1280, "480": 854, "360": 640 }
const YT_QUALITY_NAMES = { auto: "default", "1080": "hd1080", "720": "hd720", "480": "large", "360": "medium" }
const YT_QUALITY_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "1080", label: "1080p" },
  { value: "720", label: "720p" },
  { value: "480", label: "480p" },
  { value: "360", label: "360p" },
]

let youtubeApiPromise

function loadYouTubeIframeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (youtubeApiPromise) return youtubeApiPromise

  youtubeApiPromise = new Promise((resolve, reject) => {
    const previousReadyHandler = window.onYouTubeIframeAPIReady
    const handleReady = () => {
      try {
        previousReadyHandler?.()
      } catch {
        // Another player callback must not block this player.
      }
      resolve(window.YT)
    }

    window.onYouTubeIframeAPIReady = handleReady

    let script = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]',
    )
    let shouldAppend = false

    if (!script) {
      script = document.createElement("script")
      script.src = "https://www.youtube.com/iframe_api"
      script.async = true
      shouldAppend = true
    }

    script.addEventListener(
      "error",
      () => {
        youtubeApiPromise = null
        reject(new Error("Unable to load YouTube player API"))
      },
      { once: true },
    )

    if (shouldAppend) {
      document.head.appendChild(script)
    }
  })

  return youtubeApiPromise
}

let hlsApiPromise

function loadHlsApi() {
  if (window.Hls) return Promise.resolve(window.Hls)
  if (hlsApiPromise) return hlsApiPromise

  hlsApiPromise = new Promise((resolve, reject) => {
    let script = document.querySelector('script[src="/offline-assets/hls.min.js"]')
    let shouldAppend = false

    const handleLoad = () => {
      if (window.Hls) {
        resolve(window.Hls)
      } else {
        hlsApiPromise = null
        reject(new Error("HLS library did not initialize"))
      }
    }
    const handleError = () => {
      hlsApiPromise = null
      reject(new Error("Unable to load HLS library"))
    }

    if (!script) {
      script = document.createElement("script")
      script.src = "/offline-assets/hls.min.js"
      script.async = true
      shouldAppend = true
    }

    script.addEventListener("load", handleLoad, { once: true })
    script.addEventListener("error", handleError, { once: true })

    if (shouldAppend) {
      document.head.appendChild(script)
    }
  })

  return hlsApiPromise
}

const ctrlBtn = "grid shrink-0 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/10 backdrop-blur-sm transition-all hover:bg-white/20 hover:ring-white/30"

function PlayerCore({ url, onNext, onPrevious, onTimeUpdate, forceProvider, streamType, poster, qualitySources, startAt }) {
  const startAtRef = useRef(Number(startAt) || 0)
  startAtRef.current = Number(startAt) || 0
  const [playing, setPlaying] = useState(false)
  const [volume, setVolume] = useState(100)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const [showControls, setShowControls] = useState(true)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [showSettings, setShowSettings] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [hasStartedPlaying, setHasStartedPlaying] = useState(false)
  const [isSeeking, setIsSeeking] = useState(false)
  const [showVolumeSlider, setShowVolumeSlider] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [isSeekingLoading, setIsSeekingLoading] = useState(false)
  const [showVolumeIndicator, setShowVolumeIndicator] = useState(false)
  const [isSwiping, setIsSwiping] = useState(false)
  const [swipeStartY, setSwipeStartY] = useState(0)
  const [swipeStartX, setSwipeStartX] = useState(0)
  const [swipeType, setSwipeType] = useState(null)
  const [seekDelta, setSeekDelta] = useState(0)
  const [showSeekIndicator, setShowSeekIndicator] = useState(false)
  const [showDoubleTapLeft, setShowDoubleTapLeft] = useState(false)
  const [showDoubleTapRight, setShowDoubleTapRight] = useState(false)
  const [doubleTapCount, setDoubleTapCount] = useState({ left: 0, right: 0 })
  const [playbackRates, setPlaybackRates] = useState(DEFAULT_PLAYBACK_RATES)
  const [quality, setQuality] = useState("auto")
  const [settingsView, setSettingsView] = useState("main")
  const [miniPlayer, setMiniPlayer] = useState(false)
  const ctrlSize = miniPlayer ? "h-7 w-7" : "h-8 w-8 sm:h-9 sm:w-9"
  const [hlsLevels, setHlsLevels] = useState([])
  const [sourceOverride, setSourceOverride] = useState(null)
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 })
  const [ytEnded, setYtEnded] = useState(false)
  const resumeTimeRef = useRef(0)
  const activeUrl = sourceOverride || url

  const provider = useMemo(() => {
    if (!url) return "none"
    if (forceProvider) return forceProvider
    if (YOUTUBE_REGEX.test(url)) return "youtube"
    if (DRIVE_REGEX.test(url)) return "drive"
    if (DAILYMOTION_REGEX.test(url)) return "dailymotion"
    if (RUMBLE_REGEX.test(url)) return "rumble"
    return "native"
  }, [url, forceProvider])
  const isYouTube = provider === "youtube"
  const isDrive = provider === "drive"
  const isDailymotion = provider === "dailymotion"
  const isRumble = provider === "rumble"

  const videoRef = useRef(null)
  const containerRef = useRef(null)
  const youtubeContainerRef = useRef(null)
  const playerRef = useRef(null)
  const controlsTimeoutRef = useRef(null)
  const hlsRef = useRef(null)
  const lastTapRef = useRef({ time: 0, side: null })
  const singleTapTimeoutRef = useRef(null)
  const doubleTapTimeoutRef = useRef(null)
  const updateIntervalRef = useRef(null)
  const mouseMoveTimeoutRef = useRef(null)
  const volumeSliderRef = useRef(null)
  const loadTimeoutRef = useRef(null)
  const hlsTimeoutRef = useRef(null)
  const pendingSeekRef = useRef(0)
  const currentTimeRef = useRef(0)
  const onNextRef = useRef(onNext)
  const volumeRef = useRef(volume)
  const playbackRateRef = useRef(playbackRate)

  useEffect(() => {
    onNextRef.current = onNext
  }, [onNext])

  // Lets the page track how much of the class was actually watched (progress / completion).
  const onTimeUpdateRef = useRef(onTimeUpdate)
  useEffect(() => {
    onTimeUpdateRef.current = onTimeUpdate
  }, [onTimeUpdate])
  useEffect(() => {
    if (playing) onTimeUpdateRef.current?.(currentTime, duration)
  }, [currentTime, duration, playing])

  useEffect(() => {
    volumeRef.current = volume
  }, [volume])

  useEffect(() => {
    playbackRateRef.current = playbackRate
  }, [playbackRate])

  useEffect(() => {
    currentTimeRef.current = currentTime
  }, [currentTime])

  useEffect(() => {
    setPlaying(false)
    setCurrentTime(0)
    setDuration(0)
    setBuffered(0)
    setHasStartedPlaying(false)
    setIsBuffering(false)
    setIsSeekingLoading(false)
    setIsSeeking(false)
    setShowSettings(false)
    setPlaybackRates(DEFAULT_PLAYBACK_RATES)
    setQuality("auto")
    setHlsLevels([])
    setSourceOverride(null)
    setYtEnded(false)
    setSettingsView("main")
    resumeTimeRef.current = startAtRef.current
    pendingSeekRef.current = 0
    currentTimeRef.current = 0
    setError(null)
    setLoading(Boolean(url) && !isDrive && !isDailymotion && !isRumble)
  }, [url, isDrive, isDailymotion, isRumble])

  useEffect(() => {
    if (!isYouTube) return
    const element = containerRef.current
    if (!element || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setStageSize({ w: width, h: height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [isYouTube])

  // Bondi-style stage: the YouTube iframe is twice as tall as the video, so YouTube's own
  // title bar / logo / "more videos" overlays sit in the letterbox area that is clipped away.
  const ytStageStyle = useMemo(() => {
    const { w, h } = stageSize
    if (!w || !h) return { position: "absolute", inset: 0 }
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1
    const innerWidth =
      quality === "auto"
        ? Math.min(1920, Math.max(1280, Math.round(w * dpr)))
        : YT_QUALITY_WIDTH[quality] || 1280
    const videoHeight = (innerWidth * 9) / 16
    const scale = Math.min(w / innerWidth, h / videoHeight)
    const left = (w - innerWidth * scale) / 2
    const top = (h - videoHeight * scale) / 2 - (videoHeight / 2) * scale
    return {
      position: "absolute",
      left: 0,
      top: 0,
      width: `${innerWidth}px`,
      height: `${videoHeight * 2}px`,
      transformOrigin: "0 0",
      transform: `translate(${left}px, ${top}px) scale(${scale})`,
    }
  }, [stageSize, quality])

  const qualityOptions = useMemo(() => {
    if (isYouTube) return YT_QUALITY_OPTIONS
    if (hlsLevels.length > 1) return [{ value: "auto", label: "Auto" }, ...hlsLevels]
    if (qualitySources?.length > 1) {
      return [
        { value: "auto", label: "Auto" },
        ...qualitySources.map((item) => ({ value: `src:${item.height}`, label: `${item.height}p` })),
      ]
    }
    return []
  }, [isYouTube, hlsLevels, qualitySources])

  const selectQuality = (value) => {
    setQuality(value)
    setShowSettings(false)
    if (isYouTube) {
      try {
        const resumeAt = currentTimeRef.current
        playerRef.current?.setPlaybackQuality?.(YT_QUALITY_NAMES[value] || "default")
        // Changing quality must never move the playhead: put it back if YouTube jumped.
        setTimeout(() => {
          try {
            const now = playerRef.current?.getCurrentTime?.()
            if (resumeAt > 3 && Number.isFinite(now) && Math.abs(now - resumeAt) > 3) playerRef.current.seekTo(resumeAt, true)
          } catch { /* ignore */ }
        }, 1200)
      } catch {
        // Quality hint is best-effort; the stage size drives the real choice.
      }
      return
    }
    if (String(value).startsWith("src:")) {
      const source = qualitySources?.find((item) => `src:${item.height}` === value)
      if (source?.url && source.url !== activeUrl) {
        resumeTimeRef.current = currentTimeRef.current
        setSourceOverride(source.url)
      }
      return
    }
    if (value === "auto" && sourceOverride) {
      resumeTimeRef.current = currentTimeRef.current
      setSourceOverride(null)
      return
    }
    if (hlsRef.current) {
      hlsRef.current.currentLevel = value === "auto" ? -1 : Number(value)
    }
  }

  const qualityBadge = (() => {
    if (quality === "auto") return ""
    const label = qualityOptions.find((option) => option.value === quality)?.label || ""
    const height = parseInt(label, 10)
    return height >= 720 ? "HD" : ""
  })()

  // "Mini player": native videos use the browser's picture-in-picture window (floats in the
  // corner of the screen, even over other apps); YouTube iframes dock to the page's corner.
  const toggleMiniPlayer = async () => {
    const video = videoRef.current
    if (!isYouTube && video && document.pictureInPictureEnabled && !video.disablePictureInPicture) {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture()
        else await video.requestPictureInPicture()
        return
      } catch {
        // Fall back to the in-page mini player.
      }
    }
    if (document.fullscreenElement) await document.exitFullscreen?.().catch(() => {})
    setMiniPlayer((value) => !value)
  }

  const getYouTubeId = (url) => {
    const match = url.match(YOUTUBE_REGEX)
    return match ? match[1] : null
  }

  const getDriveId = (url) => {
    const match = url.match(DRIVE_REGEX)
    return match ? match[1] : null
  }

  const getDailymotionId = (url) => {
    const match = url.match(DAILYMOTION_REGEX)
    return match ? match[1] : null
  }

  const getRumbleId = (url) => {
    const match = url.match(RUMBLE_REGEX)
    return match ? match[1] : null
  }

  const handleVolumeChange = (newVolume) => {
    const roundedVolume = Math.round(newVolume)
    setVolume(roundedVolume)
    if (isYouTube && playerRef.current) {
      playerRef.current.setVolume(roundedVolume)
    } else if (videoRef.current) {
      videoRef.current.volume = roundedVolume / 100
    }
  }

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (volumeSliderRef.current && !volumeSliderRef.current.contains(event.target)) {
        setShowVolumeSlider(false)
      }
    }

    if (showVolumeSlider) {
      document.addEventListener("mousedown", handleClickOutside)
      document.addEventListener("touchstart", handleClickOutside)
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
      document.removeEventListener("touchstart", handleClickOutside)
    }
  }, [showVolumeSlider])

  useEffect(() => {
    if (!isYouTube || !url) return

    const videoId = getYouTubeId(url)
    if (!videoId) {
      setError("Invalid YouTube URL")
      setLoading(false)
      return
    }

    let cancelled = false
    let youtubePlayer = null
    let captionTimers = []

    const clearReadyTimeout = () => {
      if (loadTimeoutRef.current) {
        clearTimeout(loadTimeoutRef.current)
        loadTimeoutRef.current = null
      }
    }

    const clearCaptionTimers = () => {
      captionTimers.forEach((timer) => clearTimeout(timer))
      captionTimers = []
    }

    const disableYouTubeCaptions = (target) => {
      clearCaptionTimers()

      const turnCaptionsOff = () => {
        if (cancelled) return

        try {
          target.setOption?.("captions", "track", {})
        } catch {
          // Captions may not be initialized yet.
        }

        try {
          target.unloadModule?.("captions")
        } catch {
          // Some YouTube player versions do not expose unloadModule.
        }
      }

      turnCaptionsOff()
      captionTimers = [250, 900, 1800].map((delay) =>
        setTimeout(turnCaptionsOff, delay),
      )
    }

    const syncPlayerMetrics = (target) => {
      try {
        const nextDuration = target.getDuration?.()
        const nextTime = target.getCurrentTime?.()
        const loadedFraction = target.getVideoLoadedFraction?.()

        if (Number.isFinite(nextDuration) && nextDuration > 0) {
          setDuration(nextDuration)
        }
        if (!isSeeking && Number.isFinite(nextTime) && nextTime >= 0) {
          setCurrentTime(nextTime)
        }
        if (Number.isFinite(loadedFraction)) {
          setBuffered(Math.min(100, Math.max(0, loadedFraction * 100)))
        }
      } catch {
        // The iframe may be between states while switching videos.
      }
    }

    loadTimeoutRef.current = setTimeout(() => {
      if (!cancelled && !playerRef.current) {
        setError("Failed to load video player. Please refresh the page.")
        setLoading(false)
      }
    }, 12000)

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !youtubeContainerRef.current) return

        youtubePlayer = new YT.Player(youtubeContainerRef.current, {
          // Privacy-enhanced (no-cookie) host: no YouTube cookies, and fewer download-manager hooks.
          host: "https://www.youtube-nocookie.com",
          width: "100%",
          height: "100%",
          videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            modestbranding: 1,
            rel: 0,
            fs: 0,
            iv_load_policy: 3,
            disablekb: 1,
            playsinline: 1,
            origin: window.location.origin,
            enablejsapi: 1,
            start: Math.floor(startAtRef.current || 0),
            cc_load_policy: 0,
          },
          events: {
            onReady: (event) => {
              if (cancelled) {
                event.target.destroy?.()
                return
              }

              clearReadyTimeout()
              playerRef.current = event.target
              try {
                // Same iframe attributes as a plain YouTube embed (keeps download managers quiet).
                const frame = event.target.getIframe?.()
                frame?.setAttribute("referrerpolicy", "strict-origin-when-cross-origin")
                frame?.setAttribute("tabindex", "-1")
              } catch { /* ignore */ }
              event.target.setVolume(volumeRef.current)

              const availableRates =
                event.target.getAvailablePlaybackRates?.() || []
              if (availableRates.length > 0) {
                setPlaybackRates(availableRates)
              }
              if (availableRates.includes(playbackRateRef.current)) {
                event.target.setPlaybackRate(playbackRateRef.current)
              } else {
                setPlaybackRate(1)
              }

              syncPlayerMetrics(event.target)
              disableYouTubeCaptions(event.target)
              setLoading(false)
              event.target.playVideo()
            },
            onStateChange: (event) => {
              if (cancelled) return

              const state = event.data
              const isPlaying = state === YT.PlayerState.PLAYING
              const isBufferingState = state === YT.PlayerState.BUFFERING

              setPlaying(isPlaying)
              setIsBuffering(isBufferingState)
              syncPlayerMetrics(event.target)

              if (!isBufferingState) {
                setIsSeekingLoading(false)
              }
              if (isPlaying) {
                setHasStartedPlaying(true)
                setLoading(false)
                disableYouTubeCaptions(event.target)
              }
              setYtEnded(state === YT.PlayerState.ENDED)
              if (state === YT.PlayerState.ENDED) {
                setPlaying(false)
                onNextRef.current?.()
              }
            },
            onPlaybackRateChange: (event) => {
              if (!cancelled && Number.isFinite(event.data)) {
                setPlaybackRate(event.data)
              }
            },
            onAutoplayBlocked: () => {
              if (cancelled) return
              setPlaying(false)
              setIsBuffering(false)
              setLoading(false)
              setShowControls(true)
            },
            onError: (event) => {
              if (cancelled) return
              console.error("YouTube player error:", event.data)
              clearReadyTimeout()
              setError("Failed to load video")
              setLoading(false)
            },
          },
        })
      })
      .catch(() => {
        if (cancelled) return
        clearReadyTimeout()
        setError("Failed to load YouTube player. Please check your connection.")
        setLoading(false)
      })

    return () => {
      cancelled = true
      clearReadyTimeout()
      clearCaptionTimers()
      if (updateIntervalRef.current) {
        clearInterval(updateIntervalRef.current)
        updateIntervalRef.current = null
      }
      if (youtubePlayer?.destroy) {
        youtubePlayer.destroy()
      }
      if (playerRef.current === youtubePlayer) {
        playerRef.current = null
      }
    }
  }, [isYouTube, url])

  useEffect(() => {
    if (!isYouTube || !playerRef.current) return

    const syncPlayerMetrics = () => {
      const player = playerRef.current
      if (!player) return

      try {
        if (!isSeeking) {
          const time = player.getCurrentTime?.()
          if (Number.isFinite(time) && time >= 0) {
            setCurrentTime(time)
          }
        }

        const nextDuration = player.getDuration?.()
        if (Number.isFinite(nextDuration) && nextDuration > 0) {
          setDuration(nextDuration)
        }

        const loadedFraction = player.getVideoLoadedFraction?.()
        if (Number.isFinite(loadedFraction)) {
          setBuffered(Math.min(100, Math.max(0, loadedFraction * 100)))
        }
      } catch {
        // Player can briefly be unavailable during navigation.
      }
    }

    syncPlayerMetrics()

    if (playing) {
      updateIntervalRef.current = setInterval(syncPlayerMetrics, 200)
    } else {
      if (updateIntervalRef.current) {
        clearInterval(updateIntervalRef.current)
        updateIntervalRef.current = null
      }
    }

    return () => {
      if (updateIntervalRef.current) {
        clearInterval(updateIntervalRef.current)
        updateIntervalRef.current = null
      }
    }
  }, [isYouTube, playing, isSeeking])

  useEffect(() => {
    if (isYouTube || isDrive || isDailymotion || isRumble || !url || !videoRef.current) return

    const video = videoRef.current
    let cancelled = false

    if (streamType === "hls" || activeUrl.includes(".m3u8")) {
      // Prefer hls.js wherever Media Source Extensions exist (desktop Chrome now reports native
      // HLS as "maybe" but fails on cross-origin playlists); native HLS is only the iOS fallback.
      const hasMse = typeof window !== "undefined" && Boolean(window.MediaSource || window.ManagedMediaSource)
      if (!hasMse && video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = activeUrl
        video.play().catch(() => {
          // Autoplay failed, user interaction needed
        })
        setLoading(false)
      } else {
        hlsTimeoutRef.current = setTimeout(() => {
          if (!cancelled) {
            setError("Failed to load HLS player. Please refresh the page.")
            setLoading(false)
          }
        }, 10000)

        loadHlsApi()
          .then((Hls) => {
            if (cancelled) return

          if (hlsTimeoutRef.current) {
            clearTimeout(hlsTimeoutRef.current)
            hlsTimeoutRef.current = null
          }

          try {
            if (Hls.isSupported()) {
              const hls = new Hls({
                startFragPrefetch: true,
                maxBufferLength: 30,
                backBufferLength: 30,
              })
              let recoveryAttempts = 0
              hlsRef.current = hls
              hls.loadSource(activeUrl)
              hls.attachMedia(video)
              hls.on(Hls.Events.MANIFEST_PARSED, () => {
                recoveryAttempts = 0
                const seen = new Set()
                const levels = (hls.levels || [])
                  .map((level, index) => ({ index, height: level.height || 0 }))
                  .filter((level) => level.height > 0 && !seen.has(level.height) && seen.add(level.height))
                  .sort((a, b) => b.height - a.height)
                  .map((level) => ({ value: String(level.index), label: `${level.height}p` }))
                setHlsLevels(levels)
                if (resumeTimeRef.current > 0) {
                  video.currentTime = resumeTimeRef.current
                  resumeTimeRef.current = 0
                }
                video.playbackRate = playbackRateRef.current
                setLoading(false)
                video.play().catch(() => {
                  // Autoplay failed
                })
              })
              hls.on(Hls.Events.ERROR, (_event, data) => {
                if (!data.fatal || cancelled) return

                if (
                  data.type === Hls.ErrorTypes.NETWORK_ERROR &&
                  recoveryAttempts < 2
                ) {
                  recoveryAttempts += 1
                  hls.startLoad()
                  return
                }

                if (
                  data.type === Hls.ErrorTypes.MEDIA_ERROR &&
                  recoveryAttempts < 2
                ) {
                  recoveryAttempts += 1
                  hls.recoverMediaError()
                  return
                }

                setError("Failed to load video")
                setLoading(false)
              })
            } else {
              setError("HLS not supported in this browser")
              setLoading(false)
            }
          } catch {
            setError("Failed to initialize HLS player")
            setLoading(false)
          }
          })
          .catch(() => {
            if (cancelled) return
            if (hlsTimeoutRef.current) {
              clearTimeout(hlsTimeoutRef.current)
              hlsTimeoutRef.current = null
            }
            setError("Failed to load HLS library. Please check your connection.")
            setLoading(false)
          })
      }
    } else {
      video.src = activeUrl
      video.play().catch(() => {
        // Autoplay failed
      })
      setLoading(false)
    }

    return () => {
      cancelled = true
      if (hlsTimeoutRef.current) {
        clearTimeout(hlsTimeoutRef.current)
        hlsTimeoutRef.current = null
      }
      if (hlsRef.current) {
        hlsRef.current.destroy()
        hlsRef.current = null
      }
      video.removeAttribute("src")
      video.load()
    }
  }, [activeUrl, streamType, isYouTube, isDrive, isDailymotion, isRumble])

  useEffect(() => {
    const video = videoRef.current
    if (!video || isYouTube || isDrive || isDailymotion || isRumble) return

    const handleLoadedMetadata = () => {
      if (Number.isFinite(video.duration)) {
        setDuration(video.duration)
      }
      if (resumeTimeRef.current > 0) {
        try { video.currentTime = resumeTimeRef.current } catch { /* ignore */ }
        resumeTimeRef.current = 0
      }
      setLoading(false)
    }

    const handleTimeUpdate = () => {
      if (!isSeeking) {
        setCurrentTime(video.currentTime)
      }
    }

    const handleProgress = () => {
      if (video.buffered.length > 0 && Number.isFinite(video.duration) && video.duration > 0) {
        const bufferedEnd = video.buffered.end(video.buffered.length - 1)
        setBuffered(Math.min(100, Math.max(0, (bufferedEnd / video.duration) * 100)))
      }
    }

    const handlePlay = () => {
      setPlaying(true)
      setIsSeekingLoading(false)
    }
    const handlePause = () => setPlaying(false)
    const handleEnded = () => {
      setPlaying(false)
      onNextRef.current?.()
    }
    
    const handleWaiting = () => {
      setIsBuffering(true)
    }
    
    const handleCanPlay = () => {
      setIsBuffering(false)
      setIsSeekingLoading(false)
    }

    const handleError = () => {
      setError("Failed to load video")
      setLoading(false)
    }

    video.addEventListener("loadedmetadata", handleLoadedMetadata)
    video.addEventListener("timeupdate", handleTimeUpdate)
    video.addEventListener("progress", handleProgress)
    video.addEventListener("play", handlePlay)
    video.addEventListener("pause", handlePause)
    video.addEventListener("ended", handleEnded)
    video.addEventListener("waiting", handleWaiting)
    video.addEventListener("canplay", handleCanPlay)
    video.addEventListener("error", handleError)

    return () => {
      video.removeEventListener("loadedmetadata", handleLoadedMetadata)
      video.removeEventListener("timeupdate", handleTimeUpdate)
      video.removeEventListener("progress", handleProgress)
      video.removeEventListener("play", handlePlay)
      video.removeEventListener("pause", handlePause)
      video.removeEventListener("ended", handleEnded)
      video.removeEventListener("waiting", handleWaiting)
      video.removeEventListener("canplay", handleCanPlay)
      video.removeEventListener("error", handleError)
    }
  }, [isYouTube, isDrive, isDailymotion, isRumble, isSeeking])

  const commitSeek = (requestedTime) => {
    const maxTime = Number.isFinite(duration) && duration > 0 ? duration : 0
    const newTime = Math.min(maxTime, Math.max(0, requestedTime))
    setIsSeekingLoading(true)

    if (isYouTube && playerRef.current) {
      playerRef.current.seekTo(newTime, true)
    } else if (videoRef.current) {
      videoRef.current.currentTime = newTime
    }

    setCurrentTime(newTime)
    currentTimeRef.current = newTime
    pendingSeekRef.current = newTime
    setTimeout(() => setIsSeekingLoading(false), 800)
  }

  const skipForward = () => {
    commitSeek(currentTimeRef.current + 10)
  }

  const skipBackward = () => {
    commitSeek(currentTimeRef.current - 10)
  }

  const handleTouchStart = (e) => {
    const touch = e.touches[0]
    setSwipeStartY(touch.clientY)
    setSwipeStartX(touch.clientX)
    setIsSwiping(false)
    setSeekDelta(0)
    
    const containerWidth = containerRef.current?.clientWidth || 0
    const touchX = touch.clientX - containerRef.current?.getBoundingClientRect().left
    
    if (touchX > containerWidth * 0.85) {
      setSwipeType('volume')
    } else {
      setSwipeType('seek')
    }
  }

  const handleTouchMove = (e) => {
    if (!swipeType) return
    
    const touch = e.touches[0]
    const deltaY = swipeStartY - touch.clientY
    const deltaX = touch.clientX - swipeStartX
    
    if (swipeType === 'seek' && Math.abs(deltaX) > 10 && Math.abs(deltaY) < 50) {
      setIsSwiping(true)
      e.preventDefault()
      
      const sensitivity = duration > 3600 ? 0.3 : duration > 1800 ? 0.2 : 0.15
      const calculatedDelta = deltaX * sensitivity
      setSeekDelta(calculatedDelta)
      setShowSeekIndicator(true)
    } else if (Math.abs(deltaY) > 10 && Math.abs(deltaX) < 30) {
      setIsSwiping(true)
      e.preventDefault()
      
      if (swipeType === 'volume') {
        const newVolume = Math.min(100, Math.max(0, volume + deltaY))
        handleVolumeChange(newVolume)
        setShowVolumeIndicator(true)
        setSwipeStartY(touch.clientY)
      }
    }
  }

  const handleTouchEnd = () => {
    if (showVolumeIndicator) {
      setTimeout(() => setShowVolumeIndicator(false), 1000)
    }
    
    if (showSeekIndicator && seekDelta !== 0) {
      const newTime = Math.min(duration, Math.max(0, currentTime + seekDelta))
      commitSeek(newTime)
      
      setTimeout(() => {
        setShowSeekIndicator(false)
        setSeekDelta(0)
      }, 500)
    }
    
    setSwipeType(null)
    setIsSwiping(false)
  }

  const revealControlsTemporarily = () => {
    setShowControls(true)

    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current)
    }

    if (playing) {
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false)
        setShowSettings(false)
        setShowVolumeSlider(false)
      }, CONTROLS_HIDE_DELAY_MS)
    }
  }

  const hideControls = () => {
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current)
      controlsTimeoutRef.current = null
    }
    setShowControls(false)
    setShowSettings(false)
    setShowVolumeSlider(false)
  }

  const toggleControls = () => {
    if (showControls) hideControls()
    else revealControlsTemporarily()
  }

  const showDoubleTapFeedback = (side) => {
    const isLeft = side === "left"

    commitSeek(currentTimeRef.current + (isLeft ? -10 : 10))
    hideControls()
    setShowDoubleTapLeft(isLeft)
    setShowDoubleTapRight(!isLeft)
    setDoubleTapCount((previous) => ({
      left: isLeft ? previous.left + 1 : 0,
      right: isLeft ? 0 : previous.right + 1,
    }))

    if (doubleTapTimeoutRef.current) {
      clearTimeout(doubleTapTimeoutRef.current)
    }

    doubleTapTimeoutRef.current = setTimeout(() => {
      setShowDoubleTapLeft(false)
      setShowDoubleTapRight(false)
      setDoubleTapCount({ left: 0, right: 0 })
    }, 750)
  }

  const handleTap = (event, side) => {
    event?.preventDefault()
    if (isSwiping) return

    if (side === "center") {
      if (singleTapTimeoutRef.current) {
        clearTimeout(singleTapTimeoutRef.current)
        singleTapTimeoutRef.current = null
      }
      lastTapRef.current = { time: 0, side: null }
      toggleControls()
      return
    }

    const now = Date.now()
    const previousTap = lastTapRef.current
    const isDoubleTap =
      previousTap.side === side &&
      now - previousTap.time < 320

    if (isDoubleTap) {
      if (singleTapTimeoutRef.current) {
        clearTimeout(singleTapTimeoutRef.current)
        singleTapTimeoutRef.current = null
      }
      lastTapRef.current = { time: 0, side: null }
      showDoubleTapFeedback(side)
      return
    }

    if (singleTapTimeoutRef.current) {
      clearTimeout(singleTapTimeoutRef.current)
    }

    lastTapRef.current = { time: now, side }
    singleTapTimeoutRef.current = setTimeout(() => {
      if (
        lastTapRef.current.time === now &&
        lastTapRef.current.side === side
      ) {
        toggleControls()
        lastTapRef.current = { time: 0, side: null }
      }
    }, 300)
  }

  useEffect(
    () => () => {
      if (singleTapTimeoutRef.current) {
        clearTimeout(singleTapTimeoutRef.current)
      }
      if (doubleTapTimeoutRef.current) {
        clearTimeout(doubleTapTimeoutRef.current)
      }
    },
    [],
  )

  const resetControlsTimeout = () => {
    if (mouseMoveTimeoutRef.current) {
      clearTimeout(mouseMoveTimeoutRef.current)
    }

    revealControlsTemporarily()
  }

  const handleMouseLeave = () => {
    const hasPreciseHover = window.matchMedia?.(
      "(hover: hover) and (pointer: fine)",
    ).matches

    if (playing && hasPreciseHover) {
      hideControls()
    }
  }

  useEffect(() => {
    if (playing) {
      resetControlsTimeout()
    } else {
      setShowControls(true)
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current)
      }
    }

    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current)
      }
      if (mouseMoveTimeoutRef.current) {
        clearTimeout(mouseMoveTimeoutRef.current)
      }
    }
  }, [playing])

  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFullscreen = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      )
      setFullscreen(isFullscreen)

      if (isFullscreen && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock("landscape").catch(() => {})
      }
    }

    document.addEventListener("fullscreenchange", handleFullscreenChange)
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange)
    document.addEventListener("mozfullscreenchange", handleFullscreenChange)
    document.addEventListener("MSFullscreenChange", handleFullscreenChange)

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange)
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange)
      document.removeEventListener("mozfullscreenchange", handleFullscreenChange)
      document.removeEventListener("MSFullscreenChange", handleFullscreenChange)
    }
  }, [])

  const handlePlayPause = () => {
    if (isYouTube && playerRef.current) {
      const player = playerRef.current
      let playerState = null
      try {
        playerState = player.getPlayerState?.()
      } catch {
        playerState = null
      }

      const ytStates = window.YT?.PlayerState
      const shouldPause =
        playerState === ytStates?.PLAYING ||
        playerState === ytStates?.BUFFERING ||
        playerState === 1 ||
        playerState === 3

      if (shouldPause) {
        player.pauseVideo()
        setPlaying(false)
        setShowControls(true)
      } else {
        player.playVideo()
      }
      return
    }

    const video = videoRef.current
    if (!video) return

    if (!video.paused && !video.ended) {
      video.pause()
      setPlaying(false)
      setShowControls(true)
    } else {
      video.play().catch(() => {
        setPlaying(false)
        setShowControls(true)
      })
    }
  }

  const handleSeekChange = (e) => {
    const newTime = Number.parseFloat(e.target.value)
    if (!Number.isFinite(newTime)) return

    setCurrentTime(newTime)
    pendingSeekRef.current = newTime

    if (!isSeeking) {
      commitSeek(newTime)
    }
  }

  const handleSeekMouseDown = (event) => {
    event?.stopPropagation()
    pendingSeekRef.current = currentTime
    setIsSeeking(true)
  }

  const handleSeekMouseUp = (event) => {
    event?.stopPropagation()
    commitSeek(pendingSeekRef.current)
    setIsSeeking(false)
  }

  const handleToggleMute = () => {
    if (isYouTube && playerRef.current) {
      if (volume > 0) {
        playerRef.current.setVolume(0)
        setVolume(0)
      } else {
        playerRef.current.setVolume(100)
        setVolume(100)
      }
    } else if (videoRef.current) {
      videoRef.current.muted = !videoRef.current.muted
      setVolume(videoRef.current.muted ? 0 : 100)
    }
  }

  const handleFullscreen = () => {
    if (!fullscreen) {
      if (containerRef.current?.requestFullscreen) {
        containerRef.current.requestFullscreen()
      } else if (containerRef.current?.webkitRequestFullscreen) {
        containerRef.current.webkitRequestFullscreen()
      } else if (containerRef.current?.mozRequestFullScreen) {
        containerRef.current.mozRequestFullScreen()
      } else if (containerRef.current?.msRequestFullscreen) {
        containerRef.current.msRequestFullscreen()
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen()
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen()
      } else if (document.mozCancelFullScreen) {
        document.mozCancelFullScreen()
      } else if (document.msExitFullscreen) {
        document.msExitFullscreen()
      }
    }
  }

  const handlePrevious = () => {
    if (onPrevious) {
      onPrevious()
    }
  }

  const handleNext = () => {
    if (onNext) {
      onNext()
    }
  }

  const formatTime = (seconds) => {
    if (isNaN(seconds)) return "0:00"
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    const s = Math.floor(seconds % 60)
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
    }
    return `${m}:${s.toString().padStart(2, "0")}`
  }

  const playedPercentage =
    duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0

  if (!url) {
    return (
      <div className="w-full aspect-video bg-gradient-to-br from-gray-900 to-black flex items-center justify-center text-white rounded-xl">
        <div className="text-center">
          <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-500" />
          <p className="text-lg font-semibold">No video URL provided</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="w-full aspect-video bg-gradient-to-br from-gray-900 to-black flex items-center justify-center text-white rounded-xl">
        <div className="text-center">
          <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-500" />
          <p className="text-lg font-semibold">{error}</p>
          <p className="text-sm text-gray-400 mt-2">Please check the video URL</p>
        </div>
      </div>
    )
  }

  if (isDrive) {
    const driveId = getDriveId(url)
    if (!driveId) {
      return (
        <div className="w-full aspect-video bg-gradient-to-br from-gray-900 to-black flex items-center justify-center text-white rounded-xl">
          <div className="text-center">
            <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-500" />
            <p className="text-lg font-semibold">Invalid Google Drive URL</p>
          </div>
        </div>
      )
    }
    return (
      <div
        className="w-full aspect-video bg-black rounded-xl overflow-hidden"
        data-security-zone="video-player"
        onContextMenu={(event) => event.preventDefault()}
      >
        <iframe
          src={`https://drive.google.com/file/d/${driveId}/preview`}
          className="w-full h-full border-0"
          allow="autoplay; encrypted-media"
          allowFullScreen
        />
      </div>
    )
  }

  if (isDailymotion) {
    const dailymotionId = getDailymotionId(url)
    if (!dailymotionId) {
      return (
        <div className="w-full aspect-video bg-gradient-to-br from-gray-900 to-black flex items-center justify-center text-white rounded-xl">
          <div className="text-center">
            <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-500" />
            <p className="text-lg font-semibold">Invalid Dailymotion URL</p>
          </div>
        </div>
      )
    }
    return (
      <div
        className="w-full aspect-video bg-black rounded-xl overflow-hidden"
        data-security-zone="video-player"
        onContextMenu={(event) => event.preventDefault()}
      >
        <iframe
          src={`https://geo.dailymotion.com/player.html?video=${dailymotionId}`}
          className="w-full h-full border-0"
          allow="autoplay; fullscreen; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    )
  }

  if (isRumble) {
    const rumbleId = getRumbleId(url)
    if (!rumbleId) {
      return (
        <div className="w-full aspect-video bg-gradient-to-br from-gray-900 to-black flex items-center justify-center text-white rounded-xl">
          <div className="text-center">
            <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-500" />
            <p className="text-lg font-semibold">Invalid Rumble URL</p>
          </div>
        </div>
      )
    }
    return (
      <div
        className="w-full aspect-video bg-black rounded-xl overflow-hidden"
        data-security-zone="video-player"
        onContextMenu={(event) => event.preventDefault()}
      >
        <iframe
          src={`https://rumble.com/embed/${rumbleId}/`}
          className="w-full h-full border-0"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
        />
      </div>
    )
  }

  return (
    <>
      <style jsx>{`
        #yt-player {
          position: absolute !important;
          inset: 0 !important;
          width: 100% !important;
          height: 100% !important;
          max-width: none !important;
          border: 0 !important;
          pointer-events: none !important;
        }

        #yt-player iframe {
          pointer-events: none !important;
        }

        .provider-top-mask {
          height: clamp(52px, 18%, 74px);
          background: #000;
          box-shadow: 0 10px 20px rgba(0, 0, 0, 0.45);
        }

        .provider-bottom-mask {
          width: clamp(108px, 30%, 180px);
          height: clamp(42px, 15%, 62px);
          background: #000;
          border-top-left-radius: 10px;
          box-shadow: -8px -8px 16px rgba(0, 0, 0, 0.42);
        }

        .player-controls-backdrop {
          background: linear-gradient(
            to top,
            rgba(0, 0, 0, 0.98) 0%,
            rgba(0, 0, 0, 0.78) 52%,
            transparent 100%
          );
        }

        .yt-like-spinner {
          width: clamp(34px, 8vw, 48px);
          height: clamp(34px, 8vw, 48px);
          border: 4px solid rgba(255, 255, 255, 0.28);
          border-top-color: #fff;
          border-radius: 9999px;
          animation: player-spin 0.72s linear infinite;
          filter: drop-shadow(0 2px 5px rgba(0, 0, 0, 0.65));
        }

        @keyframes player-spin {
          to {
            transform: rotate(360deg);
          }
        }

        .double-tap-visual {
          position: absolute;
          top: 50%;
          width: 62%;
          height: 145%;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 9999px;
          background: rgba(0, 0, 0, 0.52);
          transform: translateY(-50%);
          overflow: hidden;
        }

        .double-tap-visual.left {
          left: -22%;
        }

        .double-tap-visual.right {
          right: -22%;
        }

        .double-tap-content {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          color: #fff;
          text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
        }

        .double-tap-visual.left .double-tap-content {
          transform: translateX(34%);
        }

        .double-tap-visual.right .double-tap-content {
          transform: translateX(-34%);
        }

        .double-tap-chevrons {
          display: flex;
          align-items: center;
          gap: 0;
        }

        .double-tap-chevron {
          width: clamp(22px, 6vw, 34px);
          height: clamp(22px, 6vw, 34px);
          margin-inline: -5px;
          animation: chevron-pulse 0.72s ease-in-out infinite;
        }

        .double-tap-chevron:nth-child(2) {
          animation-delay: 0.1s;
        }

        .double-tap-chevron:nth-child(3) {
          animation-delay: 0.2s;
        }

        @keyframes chevron-pulse {
          0%,
          100% {
            opacity: 0.28;
          }
          50% {
            opacity: 1;
          }
        }

        .seek-bar-container {
          position: relative;
          height: 24px;
          display: flex;
          align-items: center;
          cursor: pointer;
          padding: 8px 0;
          touch-action: none;
        }
        
        .seek-bar-track {
          position: absolute;
          width: 100%;
          height: 4px;
          background: rgba(255, 255, 255, 0.2);
          border-radius: 2px;
          overflow: visible;
          transition: height 0.2s ease;
        }
        
        .seek-bar-buffered {
          position: absolute;
          height: 100%;
          background: rgba(255, 255, 255, 0.3);
          border-radius: 2px;
          transition: width 0.3s ease;
        }
        
        .seek-bar-progress {
          position: absolute;
          height: 100%;
          background: linear-gradient(90deg, #ef4444, #dc2626);
          border-radius: 2px;
          transition: width 0.1s linear;
        }
        
        .seek-bar-thumb {
          position: absolute;
          top: 50%;
          width: 14px;
          height: 14px;
          background: white;
          border-radius: 50%;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
          transform: translateY(-50%) scale(0);
          margin-left: -7px;
          transition: transform 0.2s ease;
          pointer-events: none;
        }
        
        .seek-bar-container:hover .seek-bar-thumb,
        .seek-bar-container.seeking .seek-bar-thumb {
          transform: translateY(-50%) scale(1);
        }
        
        .seek-bar-container:hover .seek-bar-track {
          height: 6px;
        }
        
        .seek-bar-input {
          position: absolute;
          width: 100%;
          height: 100%;
          opacity: 0;
          cursor: pointer;
          z-index: 10;
        }
        
        .volume-slider-container {
          position: relative;
          height: 4px;
        }
        
        .volume-slider-thumb {
          position: absolute;
          top: 50%;
          width: 12px;
          height: 12px;
          background: white;
          border-radius: 50%;
          box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
          transform: translateY(-50%);
          margin-left: -6px;
          pointer-events: none;
          transition: transform 0.2s ease;
        }
        
        .volume-slider-container:hover .volume-slider-thumb {
          transform: translateY(-50%) scale(1.2);
        }
        
        .controls-container {
          transition: opacity 0.3s ease, transform 0.3s ease;
        }
        
        .controls-hidden {
          opacity: 0;
          pointer-events: none;
          transform: translateY(10px);
        }

        * {
          -webkit-tap-highlight-color: transparent;
          -webkit-touch-callout: none;
          -webkit-user-select: none;
          -moz-user-select: none;
          -ms-user-select: none;
          user-select: none;
        }

        button:focus,
        button:active,
        input:focus,
        input:active,
        div:focus,
        div:active {
          outline: none !important;
          box-shadow: none !important;
        }

        input[type="range"]:focus {
          outline: none !important;
        }
      `}</style>

      <div className={miniPlayer ? "relative w-full aspect-video rounded-xl bg-black/90 flex items-center justify-center" : "contents"}>
      {miniPlayer && (
        <button
          type="button"
          onClick={() => setMiniPlayer(false)}
          className="flex flex-col items-center gap-2 text-white/80 hover:text-white text-sm"
        >
          <PictureInPicture2 className="w-10 h-10" />
          ভিডিও কোণায় চলছে — এখানে ফিরিয়ে আনতে চাপুন
        </button>
      )}
      <div
        ref={containerRef}
        data-security-zone="video-player"
        className={`relative w-full aspect-video touch-none bg-black group rounded-xl overflow-hidden ${
          fullscreen ? "flex items-center justify-center" : ""
        } ${
          miniPlayer ? "!fixed bottom-4 right-4 z-[200] !w-[min(420px,calc(100vw-2rem))] shadow-2xl ring-1 ring-white/20" : ""
        }`}
        onMouseMove={resetControlsTimeout}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Prevent the legacy DownloadResumeAgent observer from injecting extra visible app notes. */}
        <span className="easy-education-app-download-note hidden" aria-hidden="true" />

        {isYouTube ? (
          <>
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <div style={ytStageStyle}>
                <div
                  key={url}
                  ref={youtubeContainerRef}
                  id="yt-player"
                  className="absolute inset-0 w-full h-full"
                />
              </div>
            </div>
            {(!hasStartedPlaying || ytEnded) && <div className="absolute inset-0 bg-black z-10 pointer-events-none" />}
          </>
        ) : isDrive ? (
          <iframe
            src={`https://drive.google.com/file/d/${getDriveId(url)}/preview`}
            className="absolute inset-0 w-full h-full border-0"
            allow="autoplay; encrypted-media; fullscreen"
            allowFullScreen
            onLoad={() => { setLoading(false); setPlaying(true); }}
          />
        ) : isDailymotion ? (
          <iframe
            src={`https://geo.dailymotion.com/player.html?video=${getDailymotionId(url)}`}
            className="absolute inset-0 w-full h-full border-0"
            allow="autoplay; fullscreen; picture-in-picture; web-share"
            allowFullScreen
            onLoad={() => { setLoading(false); setPlaying(true); }}
          />
        ) : isRumble ? (
          <iframe
            src={`https://rumble.com/embed/${getRumbleId(url)}/`}
            className="absolute inset-0 w-full h-full border-0"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            onLoad={() => { setLoading(false); setPlaying(true); }}
          />
        ) : (
          <video
            ref={videoRef}
            poster={poster || undefined}
            className="absolute inset-0 w-full h-full object-contain transition-all duration-100"
            playsInline
            preload="auto"
            autoPlay
            controlsList="nodownload noremoteplayback"
            disableRemotePlayback
            onContextMenu={(e) => e.preventDefault()}
          />
        )}

        {!isDrive && !isDailymotion && !isRumble && (
          <div className="absolute inset-0 flex z-[40] pointer-events-none">
            <div
              className="w-1/4 h-full pointer-events-auto cursor-pointer"
              onClick={(event) => handleTap(event, "left")}
            />
            <div
              className="w-1/2 h-full pointer-events-auto cursor-pointer"
              onClick={(event) => handleTap(event, "center")}
            />
            <div
              className="w-1/4 h-full pointer-events-auto cursor-pointer"
              onClick={(event) => handleTap(event, "right")}
            />
          </div>
        )}

        {!isDrive && !isDailymotion && !isRumble && (
          <>
            <AnimatePresence>
              {showVolumeIndicator && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="absolute top-1/2 left-1/2 -translate-y-1/2 translate-x-16 z-[55] pointer-events-none"
                >
                  <div className="bg-black/90 backdrop-blur-xl rounded-2xl p-4 min-w-[80px]">
                    <div className="flex flex-col items-center gap-3">
                      <Volume2 className="w-6 h-6 text-white" />
                      <div className="relative w-2 h-32 bg-white/20 rounded-full overflow-hidden">
                        <motion.div
                          className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-red-500 to-red-400 rounded-full"
                          style={{ height: `${volume}%` }}
                          transition={{ type: "spring", stiffness: 300, damping: 30 }}
                        />
                      </div>
                      <span className="text-white font-bold text-sm">{Math.round(volume)}%</span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {showSeekIndicator && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[55] pointer-events-none"
                >
                  <div className="bg-black/90 backdrop-blur-xl rounded-2xl px-6 py-4 min-w-[120px]">
                    <div className="flex flex-col items-center gap-2">
                      <div className="flex items-center gap-2">
                        {seekDelta > 0 ? (
                          <>
                            <RotateCw className="w-8 h-8 text-white" />
                            <span className="text-white font-bold text-2xl">+{Math.abs(Math.round(seekDelta))}s</span>
                          </>
                        ) : (
                          <>
                            <RotateCcw className="w-8 h-8 text-white" />
                            <span className="text-white font-bold text-2xl">-{Math.abs(Math.round(seekDelta))}s</span>
                          </>
                        )}
                      </div>
                      <span className="text-white/70 text-xs">{formatTime(currentTime + seekDelta)}</span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {showDoubleTapLeft && (
                <motion.div
                  key="double-tap-left"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="absolute inset-0 z-[70] pointer-events-none overflow-hidden"
                >
                  <div className="double-tap-visual left">
                    <motion.div
                      key={doubleTapCount.left}
                      initial={{ scale: 0.82 }}
                      animate={{ scale: 1 }}
                      className="double-tap-content"
                    >
                      <div className="double-tap-chevrons">
                        <ChevronLeft className="double-tap-chevron" strokeWidth={3} />
                        <ChevronLeft className="double-tap-chevron" strokeWidth={3} />
                        <ChevronLeft className="double-tap-chevron" strokeWidth={3} />
                      </div>
                      <span className="text-xs font-semibold sm:text-sm">
                        {10 * (doubleTapCount.left || 1)} seconds
                      </span>
                    </motion.div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {showDoubleTapRight && (
                <motion.div
                  key="double-tap-right"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="absolute inset-0 z-[70] pointer-events-none overflow-hidden"
                >
                  <div className="double-tap-visual right">
                    <motion.div
                      key={doubleTapCount.right}
                      initial={{ scale: 0.82 }}
                      animate={{ scale: 1 }}
                      className="double-tap-content"
                    >
                      <div className="double-tap-chevrons">
                        <ChevronRight className="double-tap-chevron" strokeWidth={3} />
                        <ChevronRight className="double-tap-chevron" strokeWidth={3} />
                        <ChevronRight className="double-tap-chevron" strokeWidth={3} />
                      </div>
                      <span className="text-xs font-semibold sm:text-sm">
                        {10 * (doubleTapCount.right || 1)} seconds
                      </span>
                    </motion.div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {loading && (
              <div className="absolute inset-0 z-[80] flex items-center justify-center bg-black">
                <div className="yt-like-spinner" aria-label="Loading video" />
              </div>
            )}

            {(isBuffering || isSeekingLoading) && !loading && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-[65] flex items-center justify-center pointer-events-none"
              >
                <div className="yt-like-spinner" aria-label="Buffering" />
              </motion.div>
            )}

            <AnimatePresence>
              {showControls && !loading && !isBuffering && !isSeekingLoading && (
                <motion.button
                  key={playing ? "center-pause" : "center-play"}
                  type="button"
                  initial={{ opacity: 0, scale: 0.82 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.82 }}
                  transition={{ duration: 0.18 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={(event) => {
                    event.stopPropagation()
                    handlePlayPause()
                  }}
                  className="absolute left-1/2 top-1/2 z-[58] flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white shadow-lg backdrop-blur-sm sm:h-16 sm:w-16"
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? (
                    <Pause className="h-7 w-7 fill-white sm:h-8 sm:w-8" />
                  ) : (
                    <Play className="ml-1 h-7 w-7 fill-white sm:h-8 sm:w-8" />
                  )}
                </motion.button>
              )}
            </AnimatePresence>

            <div
              className={`controls-container player-controls-backdrop absolute bottom-0 left-0 right-0 z-[60] pb-1 sm:pb-2 ${
                !showControls ? "controls-hidden" : ""
              }`}
            >
              <div className="px-3 pt-7 pb-1 sm:px-6 sm:pt-8 sm:pb-3">
                <div
                  className={`seek-bar-container ${isSeeking ? "seeking" : ""}`}
                  onMouseDown={handleSeekMouseDown}
                  onMouseUp={handleSeekMouseUp}
                  onTouchStart={handleSeekMouseDown}
                  onTouchMove={(event) => event.stopPropagation()}
                  onTouchEnd={handleSeekMouseUp}
                >
                  <div className="seek-bar-track">
                    <div className="seek-bar-buffered" style={{ width: `${buffered}%` }} />
                    <div className="seek-bar-progress" style={{ width: `${playedPercentage}%` }} />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.1}
                    value={currentTime}
                    onChange={handleSeekChange}
                    className="seek-bar-input"
                  />
                  <div className="seek-bar-thumb" style={{ left: `${playedPercentage}%` }} />
                </div>
              </div>

              <div className="flex items-center justify-between px-2 sm:px-6 py-1.5 sm:py-2 gap-1 sm:gap-3">
                <div className="flex min-w-0 items-center gap-1 sm:gap-3">
                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={handlePlayPause}
                    className={`${ctrlBtn} ${miniPlayer ? "h-8 w-8" : "h-10 w-10 sm:h-11 sm:w-11"} !bg-gradient-to-br from-red-500 to-rose-600 !ring-red-400/40 shadow-lg shadow-red-600/30 hover:!from-red-400 hover:!to-rose-500`}
                    aria-label={playing ? "Pause" : "Play"}
                  >
                    {playing ? (
                      <Pause className="w-6 h-6 sm:w-7 sm:h-7" />
                    ) : (
                      <Play className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
                    )}
                  </motion.button>

                  <div className={`flex items-center gap-1 md:gap-2 ${miniPlayer ? "" : "border-l border-white/20 pl-1.5 md:pl-3"}`}>
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={skipBackward}
                      className={`${ctrlBtn} ${ctrlSize} relative`}
                      aria-label="Skip backward 10 seconds"
                    >
                      <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 md:w-5 md:h-5 lg:w-6 lg:h-6" />
                      <span className="absolute text-[6px] sm:text-[7px] md:text-[8px] lg:text-[9px] font-bold top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white">10</span>
                    </motion.button>

                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={skipForward}
                      className={`${ctrlBtn} ${ctrlSize} relative`}
                      aria-label="Skip forward 10 seconds"
                    >
                      <RotateCw className="w-3.5 h-3.5 sm:w-4 sm:h-4 md:w-5 md:h-5 lg:w-6 lg:h-6" />
                      <span className="absolute text-[6px] sm:text-[7px] md:text-[8px] lg:text-[9px] font-bold top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white">10</span>
                    </motion.button>
                  </div>

                  <div className={`relative flex items-center gap-1 sm:gap-2 ${miniPlayer ? "" : "border-l border-white/20 pl-1.5 sm:pl-3"}`} ref={volumeSliderRef}>
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => {
                        if (!miniPlayer && window.innerWidth < 768) {
                          setShowVolumeSlider(!showVolumeSlider)
                        } else {
                          handleToggleMute()
                        }
                      }}
                      className={`${ctrlBtn} ${ctrlSize}`}
                      aria-label={volume === 0 ? "Unmute" : "Mute"}
                    >
                      {volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                    </motion.button>

                    <div className={miniPlayer ? "hidden" : "hidden md:flex items-center gap-2"}>
                      <div className="relative w-20 volume-slider-container bg-white/20 rounded-full cursor-pointer">
                        <div
                          className="absolute h-full bg-white rounded-full transition-all"
                          style={{ width: `${volume}%` }}
                        />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={volume}
                          onChange={(e) => handleVolumeChange(Number(e.target.value))}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                          aria-label="Volume"
                        />
                        <div className="volume-slider-thumb" style={{ left: `${volume}%` }} />
                      </div>
                      <span className="text-white text-xs font-medium min-w-[3ch]">{Math.round(volume)}%</span>
                    </div>

                    <AnimatePresence>
                      {showVolumeSlider && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.9 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.9 }}
                          className="md:hidden absolute bottom-full left-0 mb-3 bg-black/95 backdrop-blur-xl rounded-xl p-4 shadow-2xl border border-white/10"
                        >
                          <div className="flex items-center gap-3">
                            <VolumeX className="w-4 h-4 text-white/60" />
                            <div className="relative w-32 volume-slider-container bg-white/20 rounded-full cursor-pointer">
                              <div
                                className="absolute h-full bg-red-500 rounded-full transition-all"
                                style={{ width: `${volume}%` }}
                              />
                              <input
                                type="range"
                                min={0}
                                max={100}
                                step={1}
                                value={volume}
                                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                                aria-label="Volume"
                              />
                              <div className="volume-slider-thumb" style={{ left: `${volume}%` }} />
                            </div>
                            <Volume2 className="w-4 h-4 text-white" />
                          </div>
                          <div className="text-center text-white text-sm font-medium mt-2">{Math.round(volume)}%</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {!miniPlayer && (
                    <div className="whitespace-nowrap border-l border-white/20 pl-1.5 text-[10px] font-medium text-white sm:pl-3 sm:text-sm">
                      {formatTime(currentTime)} / {formatTime(duration)}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1 sm:gap-3">
                  <div className="relative">
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => { setSettingsView("main"); setShowSettings(!showSettings) }}
                      className={`${ctrlBtn} ${ctrlSize}`}
                      aria-label="Settings"
                    >
                      <span className="relative block">
                        <Settings className="w-5 h-5" />
                        {qualityBadge && (
                          <span className="absolute -top-1.5 -right-2 rounded bg-red-600 px-0.5 text-[8px] font-bold leading-3 text-white">
                            {qualityBadge}
                          </span>
                        )}
                      </span>
                    </motion.button>
                    <AnimatePresence>
                      {showSettings && (
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.9 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.9 }}
                          className="absolute bottom-full right-0 z-[70] mb-12 bg-black/95 backdrop-blur-xl rounded-xl p-2 min-w-[200px] shadow-2xl border border-white/10"
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                          onMouseDown={(event) => event.stopPropagation()}
                          onMouseUp={(event) => event.stopPropagation()}
                          onPointerDown={(event) => event.stopPropagation()}
                          onTouchStart={(event) => event.stopPropagation()}
                          onTouchEnd={(event) => event.stopPropagation()}
                        >
                          {settingsView === "main" ? (
                            <div className="space-y-1">
                              <button
                                type="button"
                                onClick={() => setSettingsView("speed")}
                                className="w-full flex items-center justify-between gap-6 px-3 py-2.5 text-sm rounded-lg text-white hover:bg-white/10"
                              >
                                <span className="flex items-center gap-2"><Gauge className="w-4 h-4" /> Speed</span>
                                <span className="flex items-center gap-1 text-white/60">
                                  {playbackRate === 1 ? "Normal" : `${playbackRate}x`}
                                  <ChevronRight className="w-4 h-4" />
                                </span>
                              </button>
                              {qualityOptions.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setSettingsView("quality")}
                                  className="w-full flex items-center justify-between gap-6 px-3 py-2.5 text-sm rounded-lg text-white hover:bg-white/10"
                                >
                                  <span className="flex items-center gap-2"><SlidersHorizontal className="w-4 h-4" /> Quality</span>
                                  <span className="flex items-center gap-1 text-white/60">
                                    {qualityOptions.find((option) => option.value === quality)?.label || "Auto"}
                                    <ChevronRight className="w-4 h-4" />
                                  </span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <div>
                              <button
                                type="button"
                                onClick={() => setSettingsView("main")}
                                className="w-full flex items-center gap-2 px-2 py-2 mb-1 text-sm font-semibold text-white border-b border-white/10"
                              >
                                <ChevronLeft className="w-4 h-4" />
                                {settingsView === "speed" ? "Speed" : "Quality"}
                              </button>
                              <div className="space-y-0.5 max-h-[45vh] overflow-y-auto">
                                {(settingsView === "speed"
                                  ? playbackRates.map((rate) => ({ value: rate, label: rate === 1 ? "Normal" : `${rate}x` }))
                                  : qualityOptions
                                ).map((option) => {
                                  const active = settingsView === "speed" ? playbackRate === option.value : quality === option.value
                                  return (
                                    <button
                                      key={String(option.value)}
                                      type="button"
                                      onClick={() => {
                                        if (settingsView === "speed") {
                                          const rate = option.value
                                          setPlaybackRate(rate)
                                          if (isYouTube && playerRef.current) {
                                            playerRef.current.setPlaybackRate(rate)
                                          } else if (videoRef.current) {
                                            videoRef.current.playbackRate = rate
                                          }
                                          setShowSettings(false)
                                        } else {
                                          selectQuality(option.value)
                                        }
                                      }}
                                      className={`w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-all ${
                                        active ? "text-white font-semibold bg-white/10" : "text-white/80 hover:bg-white/10 hover:text-white"
                                      }`}
                                    >
                                      <Check className={`w-4 h-4 ${active ? "opacity-100 text-red-500" : "opacity-0"}`} />
                                      {option.label}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={toggleMiniPlayer}
                    className={`${ctrlBtn} ${ctrlSize} ${miniPlayer ? "!bg-red-500/30 !ring-red-400/60" : ""}`}
                    aria-label="Mini player"
                    title="Mini player (কোণায় ছোট করে চালান)"
                  >
                    <PictureInPicture2 className="w-5 h-5" />
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.1 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={() => {
                      setMiniPlayer(false)
                      handleFullscreen()
                    }}
                    className={`${ctrlBtn} ${ctrlSize}`}
                    aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                  >
                    {fullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
                  </motion.button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      </div>
    </>
  )
}

// Rumble classes play in our own <video> + hls.js player (no Rumble UI/branding).
// If the stream can't be resolved in the browser, fall back to the Rumble embed.
export default function CustomVideoPlayer(props) {
  const { url } = props
  const isRumbleSource = Boolean(url) && RUMBLE_REGEX.test(url)
  const [rumbleState, setRumbleState] = useState({ key: null, stream: null })

  useEffect(() => {
    if (!isRumbleSource) return
    const controller = new AbortController()
    getRumbleStreams(url, { signal: controller.signal })
      .then((stream) => {
        if (!controller.signal.aborted) setRumbleState({ key: url, stream: stream?.masterUrl ? stream : null })
      })
      .catch(() => {
        if (!controller.signal.aborted) setRumbleState({ key: url, stream: null })
      })
    return () => controller.abort()
  }, [url, isRumbleSource])

  const qualitySources = useMemo(
    () => (rumbleState.stream?.qualities || []).map((item) => ({ height: item.height, url: item.playlistUrl })),
    [rumbleState.stream],
  )

  if (!isRumbleSource) return <PlayerCore {...props} />

  if (rumbleState.key !== url) {
    return (
      <div
        className="w-full aspect-video bg-black rounded-xl flex items-center justify-center"
        data-security-zone="video-player"
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="h-10 w-10 rounded-full border-4 border-white/20 border-t-white animate-spin" />
      </div>
    )
  }

  if (rumbleState.stream) {
    return (
      <PlayerCore
        {...props}
        url={rumbleState.stream.masterUrl}
        forceProvider="native"
        streamType="hls"
        poster={rumbleState.stream.poster}
        qualitySources={qualitySources}
      />
    )
  }

  return <PlayerCore {...props} />
}
