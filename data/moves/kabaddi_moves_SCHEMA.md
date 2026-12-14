# Kabaddi moves database — schema

Allowed values and formats are enforced by [`schema.mjs`](schema.mjs) (`npm test`); this page explains what the columns mean.

File: `kabaddi_moves.csv` (same folder). One row = one **view** of one move: a time range in one video, from one camera angle.
Several rows can share an `instance_id` when they show the **same real-world move** (live wide shot, slow-mo replay, review replay, a re-cut in another compilation).

Built from official Pro Kabaddi League / Star Sports / team-channel videos found with Monid's free YouTube and TikTok tools. Long-lived: meant to drive animation now and to feed better motion-capture / video-to-motion models later.

## Columns

| column | meaning |
|---|---|
| `instance_id` | ID of the real-world move. Rows sharing it are the same move from different angles or replays. |
| `clip_id` | Unique ID of this row (one view). |
| `move_id` | Move from the controlled vocabulary below (matches the workbench clip names). |
| `move_name` | Human-readable name. |
| `category` | `raid`, `defence`, `celebration`, `reaction`, `foul`. |
| `player` | Player performing the move (blank if commentary doesn't name them). |
| `team` | That player's team, if known. |
| `opponent` | Player or team on the other side of the move, if known. |
| `season` | PKL season number (blank if unknown). |
| `match` | Match description if known. |
| `video_id` | YouTube id, or `tt:<id>` for TikTok. |
| `video_url` | Link that opens at `start_s` when possible. |
| `video_title`, `channel` | As published. |
| `start_s`, `end_s` | Seconds into the video. See `timestamp_method`. |
| `camera_angle` | `wide`, `side`, `behind`, `close`, `overhead`, `slow-mo replay`, `review replay`, or `unknown`. |
| `is_replay` | `y` if this view is a replay of an instance already logged, `n` otherwise. |
| `outcome` | Result of the action from the mover's side, blank for celebrations. |
| `points` | Points from the action if stated. |
| `contact_point` | `ankle`, `thigh`, `waist`, `arm`, `hand`, `toe`, `back`, etc., if stated. |
| `defenders_on_mat` | Number if stated (super tackle needs 3 or fewer, bonus needs 6 or more). |
| `situation` | `;`-separated tags: `do_or_die`, `super_tackle_on`, `all_out`, `first_raid`, `last_raid`, `review`, `semi-final`, etc. |
| `commentary_quote` | The words the timestamp is anchored on (transliterated if Hindi or Haryanvi). |
| `notes` | Anything else. |
| `verified` | `n` until a human has scrubbed the video and confirmed the time range and move. Change to `y` once checked. |
| `timestamp_method` | `commentary_anchor`: the range sits around the moment the commentator names the move. Expect roughly ±3 s of error, and the move usually starts *before* the commentary does. `chapter`: from the video's own chapter list. `manual`: scrubbed by hand. |
| `source` | Tool that produced the row. |
| `found_date` | Date the row was added. |

## Move vocabulary (`move_id`)

Raid: `raid_hand_touch`, `raid_running_hand_touch`, `raid_turning_hand_touch`, `raid_toe_touch`, `raid_bonus`, `raid_side_kick`, `raid_back_kick`, `raid_scorpion_kick`, `raid_dubki`, `raid_frog_jump`, `raid_lion_jump`, `raid_jump_escape`, `raid_escape_reach`, `raid_dragged`, `raider_feint`, `raid_super_raid`
Defence: `def_ankle_hold`, `def_thigh_hold`, `def_thigh_dive`, `def_waist_hold`, `def_block`, `def_dash`, `def_chain_close`, `def_chain_tackle`, `def_pile_support`, `def_super_tackle`, `def_tackle` (hold type not named), `def_taunt_clap`
Celebration and reaction: `cel_moustache_twirl`, `cel_tear_book`, `cel_thigh_slap_roar`, `def_roar_stare`, `cel_team_highfive`, `cel_smile`, `cel_team_jump`, `cel_title_dance`, `cel_touch_mat`, `react_dejected`, `react_revival_jog`
Foul: `foul_neck_hold`

Added by the swarm (also valid): `raid_touch_point` (a raid point where the commentary doesn't say what kind of touch), `raid_unspecified` (TikTok caption names only the player, so it needs tagging), `raid_toe_touch_double`, `raid_toe_touch_reverse`, `raid_hand_fend`, `raid_shoulder_vault`, `def_out_of_bounds`, `foul_line_out`, `react_disbelief`, `cel_lie_on_mat`, `cel_bow_arrow`, `cel_tears_of_joy`, `cel_sportsmanship_handshake`, `cel_trophy_lift`, `cel_taunt`.

A new move can be added if none fits. Use the same `prefix_name` form.

## Honest limits

- Nothing here was watched. Frames and thumbnails are blocked from the machine that built this, so every row comes from **commentary transcripts plus video metadata**. `camera_angle` is `unknown` unless the commentary says it's a replay.
- Every row starts as `verified = n`. The best next step is a human (or, later, a vision model) scrubbing each range, tightening `start_s`/`end_s`, and filling in `camera_angle` and `contact_point`.
- PKL highlight videos are the copyright of their owners. The database stores links and times only, never video.

## Status (14 Dec 2026, first build)

- 358 rows covering 335 real-world instances, from 53 videos (official PKL / Star Sports YouTube, @prokabaddi11 TikTok, team channels, one coaching channel).
- 22 instances already have more than one view: slow-mo replays, TV-review replays, and the same moment in two different broadcast cuts (for example, Devank's moustache twirl appears in 3 videos).
- Split: raid 175, defence 154, celebration 26, reaction 2, foul 1.
- `timestamp_method`: `commentary_anchor` for most rows; `caption_whole_clip` for short TikToks (the whole clip is the move); `description_chapter` for one coaching video.
- Monid's free tier (50 calls an hour, shared) throttled the build hard: about 70% of calls were rate-limited. Videos worth adding on the next run, because they were found but not transcribed: s4hh_v1ftkU (Pardeep top 20 raids), iamDm4nxIlY (Pawan 14 raid points), OB2qHRwzV-E (Jaideep top 5), V53EXOl5Gcc (Rahul Sethpal), eTTjUFVTgiI (Surender Nada ankle holds), YJR5LV2y0TM (Haryana super tackles), SrdnIwbzyT0 (chain tackles), 9jOyQUtOR-4 (solo tackles), BWBQcUq3TZc (Fazel S8), Scyioo9tNJ8 (top 10 ankle holds), LCgz6Q8MFo0, 7PihdqzR69w, BZPTUunSoZQ (match highlights), the PKL 12 final and playoffs, and ProKabaddi YouTube Shorts.
