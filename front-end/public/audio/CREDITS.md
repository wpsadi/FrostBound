# Audio credits

All tracks were downloaded from Pixabay (https://pixabay.com/music/ and /sound-effects/) on 2026-12-19.
License: **Pixabay Content License** (https://pixabay.com/service/license-summary/) — free for commercial
and non-commercial use, no attribution required (credited here anyway). Not to be redistributed as standalone
audio files / sold unaltered.

| File | Title | Artist (Pixabay user) | Source | Length |
|---|---|---|---|---|
| music-light.mp3 | Christmas Tune | Twisterium | https://pixabay.com/music/christmas-christmas-tune-645249/ | 1:34 |
| music-lobby.mp3 | Christmas Fireplace Music | alex-morgan | https://pixabay.com/music/meditationspiritual-christmas-fireplace-music-579471/ | 2:02 |
| music-dark.mp3 | Dark Ambient Winter Music | DeusLower | https://pixabay.com/music/ambient-dark-ambient-winter-music-446448/ | 1:37 |
| music-finale.mp3 | Christmas Celebration | The_Mountain | https://pixabay.com/music/christmas-christmas-celebration-618209/ | 1:13 |
| music-login.mp3 | Let it Snow Music Box | Music_For_Videos | https://pixabay.com/music/christmas-let-it-snow-music-box-122772/ | 0:46 |
| amb-wind.mp3 | Whiteout Valley - Blizzard Ambient Loop with Howling Hillside Winds | NickPanek | https://pixabay.com/sound-effects/nature-whiteout-valley-blizzard-ambient-loop-with-howling-hillside-winds-563822/ | 0:39 |
| amb-fire.mp3 | Crackling Fire | Universfield | https://pixabay.com/sound-effects/nature-crackling-fire-229156/ | 1:00 (trimmed from 1:08) |

**Re-encoded 2026-12-20** (ffmpeg 7.0.2 / LAME) to cut download size: music → 96 kbps CBR stereo 44.1 kHz,
ambience → 64 kbps CBR mono 44.1 kHz; metadata stripped. `amb-fire.mp3` was trimmed to 60 s with a 1.5 s
crossfade of its tail into its head so the loop is seamless. No other edits. Originals (256 kbps) are kept
outside the repo. Files are streamed lazily by `lib/audio/music.ts` (nothing is fetched before a user gesture).

If any file is missing or fails to decode, `lib/audio/music.ts` falls back to procedurally synthesized
public-domain carols (Jingle Bells, Deck the Halls, We Wish You a Merry Christmas, God Rest Ye Merry Gentlemen,
Carol of the Bells ostinato, O Christmas Tree) and synthesized wind/fire noise.
