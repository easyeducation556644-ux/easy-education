// Site-wide tutorial videos (e.g. how to buy a course), managed in Admin → Tutorial Videos.
export const TUTORIAL_VIDEOS_DOC = ["settings", "tutorialVideos"]

export const youtubeIdFromUrl = (url) => {
  const match = String(url || "").match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|shorts\/|live\/|watch\?v=|&v=)([^#&?]*).*/)
  return match && match[2].length === 11 ? match[2] : null
}
