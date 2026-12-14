# Pro Kabaddi: character and motion reference

For the animation workbench and the character pass on `kabaddi/raid/`.
Written 14 Dec 2026.

**How this was made, honestly.** First pass (morning of 14 Dec) came from written sources: Pro Kabaddi League (PKL) explainers, a coaching deck, match reports from PKL Season 12 (Aug–Oct 2025) and sports sites.

**Second pass (evening of 14 Dec), with Monid.** I ran Monid's free TikTok and YouTube tools (search, channel feed, video details, transcripts), 22 calls in all, and $0 spent. What that gave me is **clip metadata, captions and the broadcast commentary transcripts** (English, Hindi and Haryanvi) of official PKL / Star Sports videos. Commentators narrate the body language ("gives that moustache a twirl", "holding it like a piece of sugar cane"), and that's what upgraded several rows below. Still **not** available: the video frames themselves. Thumbnail and frame hosts (i.ytimg.com, TikTok CDN) are blocked from my machine, so I have not *seen* any pose.

Tags used below:
- **(clip-confirmed)**: a PKL broadcast commentator or the player describes it, with the clip linked.
- **(written source)**: from the first pass's articles.
- **(inferred)**: my reading of the rules and descriptions, nothing seen or heard.

**Timings are still slider defaults, not measurements.** Commentary timestamps are cut up by highlight editing, so they can't time a move. Measuring them needs someone to scrub the linked clips frame by frame (section 8 lists the best ones for each move).

---

## 1. Who the characters are

### Body types
- **PKL men play under an 85 kg weight cap**, so nobody is huge. Think lean wrestlers and sprinters, not rugby props. ([Sportskeeda on the 85 kg limit](https://sportskeeda.com/kabaddi/for-height-tough-weigh-85kg-impacting-performance-telugu-titans-star-raider-siddharth-desai-pro-kabaddi-2022-challenges))
- **Raiders span about 5'7" to 6'1"** (170–185 cm). Written examples: Rohit Kumar 6'1" with long strides and arm span, Pardeep Narwal 5'10" who wins with low dives, Monu Goyat 5'9" ("shorter players tend to be quicker"), Nitin Tomar 5'7". ([PKL: does size matter](https://www.prokabaddi.com/features/does-size-really-matter-analysing-the-importance-of-height-for-raiders))
- So the game needs **three raider builds**:
  - **Tall reacher:** long arms and legs, upright, wins with touches and bonus. Reach slider high.
  - **Low dodger:** compact, low centre of gravity, wins with dubki and quick turns. Agility high, reach low.
  - **Power raider:** thick through the chest and thighs, drags defenders to the line. Strength high. (Alireza Mirzaian and Maninder Singh are described this way.)
- **Defenders (inferred from the holds they do):** heavier legs and forearms, thick neck, wide stance. **Corners** are the strongest grip-and-pull players. **Covers** are quicker and dive more.

### Kit
- **Tight, stretchy short-sleeve or sleeveless jersey and matching shorts.** Nothing loose, because loose cloth gets grabbed. Big number on the back. Shorts often match the shirt.
- **Light court shoes** with grippy soles, plus **knee sleeves or caps** and often **ankle or knee tape** (inferred from match photos described in reports, and standard for mat sports).
- **Team looks are bold two-colour schemes**: orange/white, red/blue gradient, pink/light blue with white stripes, yellow/green with red trim, all-blue shades. ([PKL 10 jersey ranking](https://charlie-www.soapcentral.com/kabaddi/pro-kabaddi-2023-ranking-jerseys-12-teams-pkl-10))
- **For our game:** use that style (two strong colours, a gradient or stripe, a small team emblem) but **invent our own teams, names and crests**. Don't copy real PKL kits or logos.

### Field positions (who stands where)
Seven defenders, left to right from the defending side: **left corner, left cover (in), centre, right cover (in), right corner**, with two "ins" depending on the formation. Corners grab ankles and pull; covers dive at thighs and dash. ([Sportskeeda on defensive positions](https://www.sportskeeda.com/kabaddi/explaining-defensive-positions-in-kabaddi-and-their-significance))

---

## 2. Base stances and idles

| Clip | What it looks like | Notes |
|---|---|---|
| **Raider walk-in** | Upright, calm, small steps to the midline, sometimes a slap of the thighs or a shake of the hands. Says "kabaddi, kabaddi" under his breath the whole raid (the chant is a rule). | **(inferred)** Mouth loop and a light chest pulse sell the chant. |
| **Raider ready / prowl** | Knees bent, hips low, chest forward, both hands out in front at waist height, palms open. Constant small shuffling steps, never flat-footed. | Weight shifts side to side every 0.3–0.5 s **(inferred)**. |
| **Raider feint** | A sharp hip and shoulder dip one way, a half step, then back. Meant to pull the corner out. | Very short, 0.2–0.3 s. |
| **Defender ready** | Wide stance, knees bent, weight on the front foot, upper body leaning in, **neck up and eyes on the raider**, arms forward. ([coaching deck](https://www.slideshare.net/slideshow/modern-coaching-in-kabaddi-amit/73058519)) | |
| **Linked defenders** | Pairs or threes hold hands or wrists, moving sideways together in a low crouch, keeping the gap. | Hand IK between neighbours. |
| **Bench/lobby idle** | Out players sit at the back, stand up and slap hands when revived. | For the out zone. |

---

## 3. Raiding moves

Timings are first guesses for the workbench sliders.

| Move | Phases | Who's known for it | Source |
|---|---|---|---|
| **Hand touch (stooping)** | Lean in, quick dab of the palm at a defender's arm, shoulder or chest, snap back. ~0.25 s reach, 0.2 s return. | Most raiders | [Soapcentral](https://charlie-www.soapcentral.com/kabaddi/how-to-raid-in-kabaddi) |
| **Running hand touch** | Accelerate across the mat, full arm stretch to tag a defender who's backing off, then sprint straight home. The arm reaches while the legs keep running. | Rahul Chaudhari, Arjun Deshwal (PKL 12 top 5) | [PKL: 5 raiding moves](https://www.prokabaddi.com/features/5-raiding-moves-that-create-an-impact-in-kabaddi) |
| **Turning hand touch** | Spin on the planted foot while the trailing arm sweeps a defender, then spin out. | | [PKL fundamentals](https://www.prokabaddi.com/features/fundamental-kabaddi-skills-of-raiders-defenders-fans-must-know-pro-kabaddi) |
| **Toe touch** | Stay at a safe distance, drop low under the defenders' hands, flick the leg straight out to tap a defender's foot with the toe tip, pull back. | Anup Kumar (to beat corners) | [PKL: 5 raiding moves](https://www.prokabaddi.com/features/5-raiding-moves-that-create-an-impact-in-kabaddi) |
| **Bonus** | Only with 6+ defenders. One foot lands past the bonus line, **the other foot is in the air** at that moment, then retreat. A one-leg balance pose. | | [Soapcentral](https://charlie-www.soapcentral.com/kabaddi/how-to-raid-in-kabaddi) |
| **Side kick** | Kick sideways to touch a defender while keeping the hips and balance over the standing leg. | | [PKL fundamentals](https://www.prokabaddi.com/features/fundamental-kabaddi-skills-of-raiders-defenders-fans-must-know-pro-kabaddi) |
| **Back kick / mule kick** | Turn your back on the defence and kick straight backward. | | [Khel Now](https://khelnow.com/kabaddi/kabaddi-pro-kabaddi-league-moves-tricks-skills) |
| **Scorpion kick** | Turn away from a crouching defender and curl one leg back **up and over** your own body to touch him, like a sting. Done from far away, so it's safe. | Jang Kun Lee, Jasveer Singh | [PKL: 5 raiding moves](https://www.prokabaddi.com/features/5-raiding-moves-that-create-an-impact-in-kabaddi) |
| **Dubki** | Squat and pass **underneath** a linked chain of defenders' arms toward the midline. Low, diving, can end on hands and knees. | Pardeep Narwal ("Dubki King"); Ayan Lohchab did one near the right corner in PKL 12 for 3 points | [PKL](https://www.prokabaddi.com/features/5-raiding-moves-that-create-an-impact-in-kabaddi), [Free Press Journal](https://www.freepressjournal.in/sports/phenomenal-ayan-lohchab-executes-spectacular-dubki-to-grab-3-points-against-puneri-paltan-in-pro-kabaddi-league-season-12-video) |
| **Frog jump** | Leap over an incoming defender and **push off his back with both hands** in mid-air to get over. | Rohit Kumar, Ajay Thakur | [PKL: 5 raiding moves](https://www.prokabaddi.com/features/5-raiding-moves-that-create-an-impact-in-kabaddi) |
| **Lion jump** | Big leg-powered leap over a defender or a whole chain to land at the midline. No hands on anyone. Can score 2–3 at once. | Pawan Sehrawat | [SportsCafe](https://sportscafe.in/kabaddi/articles/2021/dec/15/vivo-pro-kabaddi-legendary-moves-in-pkl-and-players-who-made-them-famous) |
| **Escape lunge / reach** | Once grabbed, drag the pile toward the midline and throw a hand or foot across it. Strong raiders carry defenders. | All | [PKL: the guile of agility](https://prokabaddi.com/features/the-guile-of-agility-the-art-behind-mercurial-moves-on-the-mat) |

### Raid notes added from clips (Monid pass)

- **Lion jump is a choice made against a dubki chain (clip-confirmed).** Commentary on Pawan Sehrawat: "he tried the dubki last time and got caught; this time... **even if the chain was ready for the dubki, he goes up, he comes down**." So a lion jump is the counter to a chain that's set low, and the arc is a clean up-and-down with no hands on anyone. For AI: if the chain is crouched low, the raider picks the jump. ([Pawan Sehrawat's top-5 lion jumps](https://www.youtube.com/watch?v=ij4TsUFgMbA))
- **Dubki is used against a super-tackle setup (clip-confirmed).** "There's a super tackle opportunity, so where does Pardeep go? He goes with the dubki." When 3 or fewer defenders are left and they link up, the raider ducks under the arms. The commentator also stresses "**big reach, the extension is good**" on the touch before the dubki. ([Pardeep Narwal's top-5 dubkis](https://www.youtube.com/watch?v=Fkj9fqS6NsA))
- **Bonus under a defender's arm (clip-confirmed).** Devank "took the bonus **from under Vinay**". He went for the bonus line while the defender's arm was over him, so the bonus pose can have the raider ducked low. ([Star Sports PKL 12 highlights](https://www.youtube.com/watch?v=qeN03V8lCZs))
- **Show the hand, strike with the leg (clip-confirmed as a known tactic).** Dabang Delhi's own anthem in their trophy video describes their raiding: "*haath dikhakar maare tangdi*", which means show the hand, then hit with the leg. That's a hand feint followed by a toe touch, so chain `raider_feint` into `raid_toe_touch`. ([Dabang Delhi with the PKL 12 trophy](https://www.youtube.com/watch?v=oe6uMq2Ip6Q))
- **Dangling-hand finish (clip-confirmed).** On a classic tackle, the commentator notes "**the dangling hand was still going**" toward the midline while the raider was held. Keep `raid_escape_reach` playing (the arm keeps reaching) even after a hold lands, until the pile wins. ([Top 5 tackles, PKL Season 2](https://www.youtube.com/watch?v=y8Ic1ZTvXrA))
- **The chant is audible on broadcast (clip-confirmed).** Commentary audio runs "kabaddi kabaddi kabaddi..." under long raids, so a mouth loop plus an audio chant is right for the raider. ([Star Sports PKL 12 highlights](https://www.youtube.com/watch?v=qeN03V8lCZs))

---

## 4. Defending moves

The coaching-deck detail is the most precise source I found, so the ankle and thigh holds are the most reliable rows here.

| Move | Phases | Who's known for it | Source |
|---|---|---|---|
| **Ankle hold** | Wide stance, weight on the leading leg, knee bent, upper body tipped at the raider's leg. **Both hands on the ankle**, inner hand on the joint, and don't regrip. Then one of three finishes: **lift** (lighter raider), **pull back** toward the end line using the inner shoulder (tall raider, near the midline), or **walk him back** in small steps with your weight on him. A diving version exists. | Surender Nada, Ravinder Pahal | [coaching deck](https://www.slideshare.net/slideshow/modern-coaching-in-kabaddi-amit/73058519), [PKL](https://www.prokabaddi.com/features/5-defence-moves-in-kabaddi-that-are-tough-to-escape) |
| **Thigh hold** | Bend the upper body level with the raider's hip, lead leg between his feet, wrap the thigh with the free arm (elbow grip), inner hand below his knee. Turn him with the elbow while twisting toward the end line. Variants: same-stance, a skip step to reach, one step forward to take the back leg, or a corner taking him from behind. | Mohit Chhillar | [coaching deck](https://www.slideshare.net/slideshow/modern-coaching-in-kabaddi-amit/73058519) |
| **Thigh dive** | Dive from a distance at the thigh and use your body weight to bring him down. Teammates pile on. A mistimed dive misses. | Covers | [PKL](https://www.prokabaddi.com/features/5-defence-moves-in-kabaddi-that-are-tough-to-escape) |
| **Waist / back hold** | Grab the waist from behind or the side, lift him off the mat and pin him. Pure strength. | Sandeep Narwal, Rann Singh | [Khel Now](https://khelnow.com/kabaddi/kabaddi-pro-kabaddi-league-moves-tricks-skills) |
| **Block** | Wait until he goes deep, step in front of him, set your body and grip, then push him back. Raiders beat it with a dubki or frog jump. | Manjeet Chhillar | [PKL](https://www.prokabaddi.com/features/5-defence-moves-in-kabaddi-that-are-tough-to-escape) |
| **Dash** | Sprint across and shove him out of the side line before he crosses back. Keep part of your own body in bounds. | Fazel Atrachali (left corner) | [PKL](https://www.prokabaddi.com/features/5-defence-moves-in-kabaddi-that-are-tough-to-escape) |
| **Chain tackle** | Two defenders lock hands, close in together to squeeze his space, then both go for holds. A second pair joins a beat later. | Team move | [PKL](https://www.prokabaddi.com/features/5-defence-moves-in-kabaddi-that-are-tough-to-escape) |
| **Pile-on / support** | After one player has a hold, the nearest ones grab waist, other leg and arms, and all lean back away from the midline. | | **(inferred)** |

### Defence notes added from clips (Monid pass)

- **Ankle hold grip (clip-confirmed).** The commentator on a Shadloui super tackle says "He ain't going to let go. He's going to crush that ankle. He's **holding it like it's a piece of sugar cane**." So both hands wrap the ankle like a stalk and stay locked while he's dragged, and he never re-grips. That matches the coaching deck's "don't regrip". ([PKL Top 10 ft. Shadloui](https://www.youtube.com/watch?v=p5R0RgK1--I))
- **Deposit behind the end line (clip-confirmed).** After the hold, the assist comes in and the two "deposit him behind the end line". The pile drives *backward*, away from the midline. ([same clip](https://www.youtube.com/watch?v=p5R0RgK1--I))
- **Kick into the corner, then a dash from the cover (clip-confirmed, from a coach).** The Haryana coach describes the PKL 11 final plan: when the raider **kicks at the left corner, the cover comes forward for a dash**. That's a good scripted AI response: `raid_side_kick` at the corner triggers `def_dash` from the adjacent cover. ([PKL 11 final presser, Hindi](https://www.youtube.com/watch?v=WRj8jnZ9i5c))
- **Tall raiders are taken at the ankle (clip-confirmed, from a coach).** The same coach says the tall raider "is easy to tackle from the ankle, harder from the upper body or a chain". For AI, the tall-reacher build should get a higher chance of `def_ankle_hold` succeeding and a lower chance for `def_chain_close`.
- **Neck holds are illegal (clip-confirmed).** A super tackle in PKL 12 drew "a warning here **for neck holding**". **Never animate a hold on the neck or head.** Waist, thigh, ankle, arm and trunk only. ([Top Super Tackles PKL 12](https://www.youtube.com/watch?v=lJMCn_u5LXo))
- **Super tackle hand slide (clip-confirmed).** On a 1-vs-3 super tackle "the hand slides from the inside" while the defender keeps part of his body in the field. Use a dash or dive with a trailing hand that stays inside the line. ([same clip](https://www.youtube.com/watch?v=lJMCn_u5LXo))

---

## 5. Celebrations and reactions

The Monid pass found the two signature celebrations of the last two seasons and what they actually are, both narrated on the broadcast. The others below are still inferred.

### 5a. Confirmed from clips

| Clip | What it looks like | Source |
|---|---|---|
| **Moustache twirl (`cel_moustache_twirl`)** | After a big raid, the raider stops, faces the crowd and **twirls his moustache with thumb and finger, "a few times"**, chin up. The message is "I'm here, and I know I'm the best." It's a taunt aimed at the other bench. Devank Dalal did it against Haryana Steelers in PKL 12 match 6 (it was voted the **Fans' Choice Iconic Moment of Season 12**). Commentators say Pardeep Narwal did it before him. The rival coach answered by twirling his own moustache back. **Animation:** one hand to the upper lip, 3–4 small twists (~0.3 s each), head turned to the crowd, other hand on the hip or loose. Do it once, then hold the pose for about 1 s. | **(clip-confirmed)** [PKL: "That moustache had a moment of its own"](https://www.youtube.com/watch?v=nFf-20-C3RE), [Star Sports PKL 12 highlights (Haryanvi commentary)](https://www.youtube.com/watch?v=qeN03V8lCZs) |
| **Tear the book (`cel_tear_book`)** | Both hands mime holding a book at chest height, then **rip it apart** outward and fling the halves away. Origin: the other team said "we'll turn the pages" (*panne palat denge*), and Jaideep answered "we'll tear the whole book" (*kitaab phaad denge*). He did it on the last raid of the PKL 11 final, and Devank did it back at Haryana in PKL 12 ("he's doing what Jaideep did after the win last season... I will rewrite the book"). **Animation:** hold the book about 0.4 s, rip in 0.2 s with the shoulders thrown back, toss both halves, then roar. | **(clip-confirmed)** [Jaideep explains it, PKL 11 final presser (Hindi)](https://www.youtube.com/watch?v=WRj8jnZ9i5c), [Devank does it back](https://www.youtube.com/watch?v=nFf-20-C3RE) |
| **Taal thokna: thigh / arm slap challenge (`cel_thigh_slap_roar`)** | The wrestler's dare: **slap your own thigh (or upper arm) hard**, square up and stare at the defence. Commentary on Devank's raid: "*taal thoki hai*" (he's slapped the challenge). It used to be inferred; now it's heard on broadcast. Exact hand placement isn't described, so use the classic akhara slap: open palm on the outer thigh, 1–2 times, chest forward. | **(clip-confirmed)** that it happens: [Star Sports PKL 12](https://www.youtube.com/watch?v=qeN03V8lCZs). Pose details **(inferred)**. |
| **Defender's roar and stare** | After a tackle, the corner looks straight at the raider with "**the fire and the intensity in those eyes**", then breaks into a smile and turns to his team. | **(clip-confirmed)** Shadloui: [PKL Top 10 ft. Shadloui](https://www.youtube.com/watch?v=p5R0RgK1--I), [Chiyaneh top-5 ankle holds](https://www.youtube.com/watch?v=DPoSvvMRs4o) |
| **High-five (`cel_team_highfive`)** | Defender who made the tackle gets a **high-five** from the teammate who assisted ("a celebration worthy of a high five"). Short and quick, not a huddle. | **(clip-confirmed)** [Chiyaneh top-5 ankle holds](https://www.youtube.com/watch?v=DPoSvvMRs4o) |
| **Team "roaring, jumping, soaring" after a super tackle** | The whole defending side jumps on the spot and roars, then swarms. Commentary on Patna Pirates after a Shadloui super tackle. | **(clip-confirmed)** that it happens: [PKL Top 10 ft. Shadloui](https://www.youtube.com/watch?v=p5R0RgK1--I). Exact choreography **(inferred)**. |
| **Title-win dance** | PKL 12 champions Dabang Delhi K.C. broke into "spontaneous dance celebrations on the mat" and lifted the trophy. The team's own trophy video is set to their kabaddi anthem. Bhangra-style shoulder bounce, arms up. | **(written source)** [Free Press Journal](https://www.freepressjournal.in/sports/joyful-scenes-dabang-delhi-players-dance-in-jubilation-after-beating-puneri-paltan-to-lift-pro-kabaddi-league-season-12-trophy-video). Video: [Dabang Delhi with the PKL 12 trophy](https://www.youtube.com/watch?v=oe6uMq2Ip6Q). Dance steps **(inferred)**. |
| **Bow to the mat / touch the mat** | Touch the mat and then the forehead or chest, a mark of respect. Pardeep Narwal is written up for a gesture of respect after a final. | **(written source)** [Sportskeeda](https://sportskeeda.com/kabaddi/pro-kabaddi-2017-final-patna-pirates-pardeep-narwal-wins-hearts-with-incredible-gesture-of-respect-after-win-over-gujarat) |

### 5b. Pre-raid taunts (new, clip-confirmed)

| Clip | What it looks like | Source |
|---|---|---|
| **Corner's dare (`def_taunt_clap`)** | Before the raider commits, the corner is "**threatening, clapping**", then "**crouching like a bat**": very wide and low, arms spread out to the sides. He's tempting the raider to kick at him. | **(clip-confirmed)** Shadloui: [PKL Top 10 ft. Shadloui](https://www.youtube.com/watch?v=p5R0RgK1--I) |

### 5c. Still inferred (nothing found on video yet)

| Clip | What it looks like | Source |
|---|---|---|
| **Raider home, arms wide** | Lands back across the midline, turns to the crowd, arms out, shouts. | **(inferred)** |
| **Chest thump** | Fist to chest twice, pointing at the team badge. | **(inferred)** |
| **Super tackle knee slide** | One defender slides on his knees. | **(inferred)** |
| **Dejected raider** | Hands on head walking back, or lying flat on the mat after a tackle. | **(inferred)** |
| **Revival** | Out player jogs back in from the lobby, clapping. | **(inferred)** |

**Keep in our game:** these are gestures, so they're fair to use, but don't name them after or tie them to real players. Call them "Twirl", "Tear the Book", "Taal" and so on, on our own invented characters.

---

## 6. Official highlight pages (first pass; see section 8 for the Monid finds)

These are the official PKL Season 12 highlight pages I found. Each one is a video I could not watch.
- [Fans' Choice favourite super raid, PKL 12 (Bharat Hooda)](https://www.prokabaddi.com/videos/fans-choice-favourite-super-raid-from-pkl-season-12-bharat-hooda-pro-kabaddi-league)
- [Fans' Choice clutch raider, PKL 12 (Arjun Deshwal)](https://www.prokabaddi.com/videos/fans-choice-favourite-clutch-raider-of-season-12-arjun-deshwal-pro-kabaddi-league)
- [Fans' Choice match-winning moment, PKL 12 (Ankit Jaglan)](https://www.prokabaddi.com/videos/fans-choice-favourite-match-winning-moment-from-season-12-ankit-jaglan-pro-kabaddi-league)
- [Most do-or-die raid points, PKL 12](https://www.prokabaddi.com/videos/top-5-players-with-the-most-do-or-die-raid-points-in-pkl-season-12-pro-kabaddi-league)
- [Defenders with the most tackle points in a match, PKL 12](https://www.prokabaddi.com/videos/defenders-with-the-most-tackle-points-in-a-match-pkl-season-12-pro-kabaddi-league)
- [PKL 12 final highlights, Dabang Delhi K.C. vs Puneri Paltan](https://www.prokabaddi.com/videos/pro-kabaddi-final-highlights-dabang-delhi-kc-vs-puneri-paltan-october-31-pkl-season-12) (for the title dance)
- [Jaideep explains his title celebration (PKL 11)](https://www.prokabaddi.com/videos/jaideep-explains-his-epic-match-winning-celebration-final-press-conference-dec-29-pkl-season-11)

PKL 12 top raiders to model the three raider builds on: Ayan Lohchab (Patna Pirates), Devank (Bengal Warriorz), Bharat Hooda (Telugu Titans), Arjun Deshwal (Tamil Thalaivas), Alireza Mirzaian (Bengaluru Bulls). ([PKL top 5 raiders S12](https://www.prokabaddi.com/features/top-5-raiders-pkl-season-12))

---

## 7. Clip list for the workbench (suggested names)

```
idle_raider_walkin   idle_raider_prowl   raider_feint_L/R
raid_hand_touch      raid_running_hand_touch   raid_turning_hand_touch
raid_toe_touch       raid_bonus          raid_side_kick   raid_back_kick
raid_scorpion_kick   raid_dubki          raid_frog_jump   raid_lion_jump
raid_escape_reach    raid_dragged
idle_def_ready       def_chain_shuffle   def_ankle_hold(+lift/+pull/+walk)
def_thigh_hold       def_thigh_dive      def_waist_hold   def_block
def_dash             def_chain_close     def_pile_support
cel_arms_wide        cel_thigh_slap_roar cel_chest_thump  cel_team_huddle
cel_super_tackle     cel_touch_mat       cel_title_dance
cel_moustache_twirl  cel_tear_book       cel_team_highfive def_taunt_clap
def_roar_stare
react_dejected       react_revival_jog
```

Priority for the workbench, best evidence first: `cel_moustache_twirl`, `cel_tear_book`, `def_taunt_clap`, `cel_thigh_slap_roar`, `def_roar_stare`, `cel_team_highfive`.

---

## 8. Clips found with Monid (14 Dec 2026)

### Best clips to scrub for each move (official PKL / Star Sports)

| Move | Clip |
|---|---|
| Moustache twirl + tear the book | [That moustache had a moment of its own (PKL, Sep 2026)](https://www.youtube.com/watch?v=nFf-20-C3RE) |
| Tear the book, origin | [Jaideep explains his match-winning celebration (PKL 11)](https://www.youtube.com/watch?v=WRj8jnZ9i5c) |
| Title celebration | [Dabang Delhi K.C. with the PKL 12 trophy](https://www.youtube.com/watch?v=oe6uMq2Ip6Q), [Season 11 trophy lift, Haryana Steelers](https://www.youtube.com/watch?v=13lhv-YgCAE) |
| Dubki | [Pardeep Narwal's top-5 dubkis](https://www.youtube.com/watch?v=Fkj9fqS6NsA) |
| Lion jump | [Pawan Sehrawat's top-5 lion jumps](https://www.youtube.com/watch?v=ij4TsUFgMbA) |
| Ankle hold | [Chiyaneh's top-5 ankle holds](https://www.youtube.com/watch?v=DPoSvvMRs4o), [Top 10 ft. Shadloui](https://www.youtube.com/watch?v=p5R0RgK1--I) |
| Super tackle | [Top super tackles, PKL 12](https://www.youtube.com/watch?v=lJMCn_u5LXo) |
| Chain / corner tackle | [Top 5 chain (corner) tackles](https://www.youtube.com/watch?v=SrdnIwbzyT0) (fan channel) |
| Classic tackles (16M views) | [Top 5 tackles, PKL Season 2](https://www.youtube.com/watch?v=y8Ic1ZTvXrA) |
| Do-or-die raids, PKL 12 | [Top 5 do-or-die raid points](https://www.youtube.com/watch?v=09MPq3wYTHw) |

### TikTok: official PKL clips this month (@prokabaddi11)

Short vertical cuts, good for single moves:
- [Shadloui ankle hold (7 Dec)](https://www.tiktok.com/@prokabaddi11/video/7716586300840693013)
- [Match-deciding super tackle (8 Dec)](https://www.tiktok.com/@prokabaddi11/video/7716961927183748358)
- [Pankaj Mohite's "impossible jump escape" (9 Dec)](https://www.tiktok.com/@prokabaddi11/video/7717322565848501525)
- [Five-point super raid (12 Dec)](https://www.tiktok.com/@prokabaddi11/video/7718427518746840341)
- [Ankit tackle (14 Dec)](https://www.tiktok.com/@prokabaddi11/video/7719181743143603457)
- [Lion jump masterclass, Pankaj and Pawan (Aug)](https://www.tiktok.com/@prokabaddi11/video/7679115011482078485)

### A warning about TikTok search

The most-liked "kabaddi" TikToks (up to 47M views, e.g. [@kabaddimax92](https://www.tiktok.com/@kabaddimax92/video/7707681878773370114)) are almost all **circle-style (Punjabi / Pakistani) kabaddi**, not PKL. Players there are shirtless on grass, play one-on-one, and use slaps and chest pushes. That's a different sport with different moves, so don't use those clips for PKL characters. The only PKL-relevant TikTok results were the official @prokabaddi11 account and a [Uganda ankle hold from AFCON Kabaddi 2026](https://www.tiktok.com/@afrikabaddi/video/7672032713943076116) (mat-style rules).

---

## 9. The sport itself: rules, roles, tactics, numbers (research pass, 14 Dec 2026)

This section is for designing the game, not just animating it. Tags: **(rule)** is from the official rules or sports sources; **(stat)** is measured data; **(derived)** is my arithmetic on that data; **(inferred)** is a judgement call.

### 9.1 Rules as played in PKL (rule)
- **Court (men):** 13 m × 10 m. **Baulk line** 3.75 m from the midline. **Bonus line** 1 m beyond the baulk line. Lobbies are strips about 1 m wide along each side, and they're **only in play once the raider has touched a defender** (the "struggle"). ([Olympics.com](https://olympics.com/en/news/kabaddi-rules-regulations-how-to-play), [Wikipedia glossary](https://en.wikipedia.org/wiki/Glossary_of_kabaddi_terms))
- **Teams:** 7 on the mat, 12 in the squad (5 subs). **Match:** two 20-minute halves with a 5-minute break. ([Khel Now](https://khelnow.com/kabaddi/kabaddi-rules-history-pkl))
- **Raid:** a **30-second** limit. The raider must cross the baulk line (one foot over, the other in the air) and keep chanting "kabaddi". Losing the chant puts him out. ([Olympics.com](https://olympics.com/en/news/kabaddi-rules-regulations-how-to-play), [Sportskeeda](https://www.sportskeeda.com/kabaddi/pro-kabaddi-rules))
- **Do-or-die:** after **two empty raids in a row**, the third raid must score. If it's empty, the raider is out and the defence gets 1 point.
- **Bonus:** 1 point for planting a foot past the bonus line with the trailing foot in the air. It's only available when **6 or more defenders** are on the mat.
- **Super raid:** 3 or more points in one raid. **Super tackle:** a tackle made when **3 or fewer** defenders are on the mat, worth 2 points.
- **All out (lona):** all 7 defenders out gives **+2 points**, and the whole team comes back.
- **Revival:** one player comes back per point your side scores, in the order they went out.
- **Technical point:** a defender stepping out of bounds before any contact gives the raider's team a point.
- **Holds:** only limbs and torso. **No neck, hair or clothing** (a neck hold drew a warning on the PKL 12 broadcast: section 4 notes).
- **Officials and tactics:** 2 timeouts per team per half. One coach consultation per half (up to 20 s). One unsuccessful **referral** (TV review) per team in the playoffs. ([Olympics.com](https://olympics.com/en/news/kabaddi-rules-regulations-how-to-play), [Sportskeeda](https://www.sportskeeda.com/kabaddi/pro-kabaddi-rules))
- **PKL 12 tie-breaker (league stage):** a **5-raid shootout** with 7 a side, no outs or revivals, and the baulk line counting as the bonus line. If still tied, a **golden raid**, then a coin toss. **League format:** 12 teams, double round-robin (18 matches each), top 8 into playoffs with play-ins. ([Wikipedia: 2025 PKL](https://en.wikipedia.org/wiki/2025_Pro_Kabaddi_League))

### 9.2 Positions and roles (rule + written source)
Left to right across the defence: **left corner, left cover, left in, centre, right in, right cover, right corner**. ([Wikipedia glossary](https://en.wikipedia.org/wiki/Glossary_of_kabaddi_terms))
- **Corners** are the best defenders, and they start the tackle at the right moment: ankle hold, thigh hold, dash. Against a **right raider** (who attacks the left corner), the left corner sits **deep behind the bonus line to lure him in** while the right corner **cuts off the route back**. ([Sportskeeda](https://www.sportskeeda.com/kabaddi/explaining-defensive-positions-in-kabaddi-and-their-significance))
- **Covers** support the corners and the chain: double knee hold, waist hold. Some teams use a cover as a back-up raider.
- **Ins** are usually **raiders** who stand in the chain with the corners. Their job is to block and force the raider into harder moves (dubki, jump).
- **Raiders** are specialised: left raider, right raider, reach raider, lure-and-sprint raider. **All-rounders** raid and defend.
- **For our game:** each of the 7 slots needs its own AI personality. Corners are aggressive grabbers, covers are support divers and dashers, ins are chain-linkers. Raiders get a "side" preference.

### 9.3 Tactics that shape gameplay
- **5 defenders is the hardest defence to raid, then 4.** 6 or 7 is easier "because the bonus is available". ([PKL](https://www.prokabaddi.com/features/might-of-the-mind-the-strategic-side-of-kabaddi)) So the game should get harder in the middle of an all-out cycle.
- **The super tackle threat** at 3 or fewer defenders flips risk onto the raider. It's the main comeback mechanic before an all out.
- **Situational raiders:** teams use specialist raiders for do-or-die, deep lures and bonus hunting. When a team is down to 3 raiders on the mat, a raider is swapped for a defender. ([PKL](https://www.prokabaddi.com/features/might-of-the-mind-the-strategic-side-of-kabaddi))
- **Scouted counters (clip-confirmed, coach):** a raider's kick at the corner triggers a cover's dash. A tall raider gets the ankle hold rather than the chain. With a lead, play slow and run the clock on the third raid. ([PKL 11 final presser](https://www.youtube.com/watch?v=WRj8jnZ9i5c))
- **Defence counters (clip-confirmed):** a low chain set for a dubki is beaten by a lion jump, and a dubki is the answer to a super-tackle setup (section 3 notes).

### 9.4 The numbers (stat), for tuning AI and difficulty
From a notational analysis of **all 7 PKL seasons up to then (653 matches)**, per team ([Dialnet PDF](https://dialnet.unirioja.es/descarga/articulo/9236043.pdf)):

| Metric | Value |
|---|---|
| Raid points per match | **18.2 ± 2.6** |
| Tackle points per match | **9.6 ± 1.2** |
| Successful raid rate | **34.0% ± 5.6** |
| Empty raid rate | **43.4% ± 5.8** |
| Raider caught (derived: 100 − success − empty) | **≈ 23%** |
| Successful tackle rate | **38.1% ± 5.2** |
| Super raid rate | **≈ 1.2%** of raids |
| Super tackle rate | **≈ 3.8%** of tackles |
| Raids per team-season | **819 ± 183** |
| All outs inflicted per team-season | **22.9** |

- **Best predictors of league position:** all outs inflicted (r = −0.55), then successful tackle rate (r = −0.48). Defence and all outs win leagues.
- **Season 11 team successful-raid %** ranged from **30.4% (Bengaluru) to 41.9% (Patna)**. ([PKL stats](https://www.prokabaddi.com/stats/147-17-team-successful-raid-percent-statistics))
- **PKL 12 leaders:** Ayan Lohchab 316 raid points in 22 matches (about 14 a game). Navdeep 73 tackle points in 21 matches. MVP Fazel Atrachali. Champion Dabang Delhi K.C. ([Wikipedia](https://en.wikipedia.org/wiki/2025_Pro_Kabaddi_League))
- **Pacing (derived):** about 819 raids over roughly 22 matches is ~37 raids per team per match, so ~74 raids in 40 minutes, one about every 32 s of match clock including resets. Most raids end well before the 30-second cap. **(inferred:** typically 8–20 s).
- **All outs (derived):** about 1 per team per match.
- **Design targets:** with even teams, the AI should land close to these numbers: raider scores about 1 in 3 raids, about 4 in 10 raids come back empty, and the raider is caught about 1 in 4 times. The defence wins about 38% of tackle attempts, super tackles are rare (about 4%), and there's roughly one all out each per match. A final score around **30–35 per team** fits real PKL.

### 9.5 Star styles to base our (fictional) archetypes on
| Real player | Style | Our archetype |
|---|---|---|
| Pardeep Narwal, "Dubki King" / "Record Breaker" | ducks under chains | low dodger |
| Pawan Sehrawat, "Hi-Flyer" | lion jump and frog jump over defenders | jumper |
| Naveen Kumar, "Naveen Express" | pure speed and dodging | sprinter |
| Maninder Singh, "Super Mani" | brute strength, drags defenders | power raider |
| Ajay Thakur | running hand touch | reacher |
| Jasvir Singh | scorpion kick | trickster |
| Anup Kumar | toe touch | technician |
| Devank Dalal (PKL 12) | multi-point power raids, moustache-twirl showman | showman |
| Fazel Atrachali, "Sultan" | left corner, waist hold, "iron grip" | anchor corner |
| Mohammadreza Shadloui, "Showstopper" | left corner ankle hold, clap-and-crouch taunts | taunting corner |
| Surender Nada / Ravinder Pahal | ankle hold / double thigh hold specialists | grip specialist |

Sources: [PKL nicknames](https://prokabaddi.com/features/players-with-famous-nicknames-in-vivo-pro-kabaddi-league), [signature moves](https://charlie-www.soapcentral.com/kabaddi/top-5-signature-moves-of-pkl-raiders). **Use invented names and looks in the game.**

### 9.6 Broadcast presentation (for the camera and UI)
- **Cameras:** about **27 camera feeds** per venue. ([SVG](https://www.sportsvideo.org/2019/01/15/tata-communications-nep-group-conduct-remote-production-of-vivo-pro-kabaddi-league-2018/))
- **Graphics:** tracked-camera **VR graphics drawn on the mat floor** (phases of play, player profiles, scores) and an **AR "jumbotron"** on a jib. ([AE Live](https://ae.live/news/ae-delivers-a-new-graphics-style-for-the-pkl))
- **Clock:** stadium countdown clocks drive the raid timer.
- **Commentary languages:** English, Hindi, Tamil, Kannada and Telugu, plus Haryanvi and Bhojpuri feeds in PKL 12.
- **Rhythm (clip-confirmed from transcripts):** live action, then "take another look" slow-mo, then TV review replays for close calls. Sponsor-branded moments ("first successful tackle celebrated by…", "winning moment"). Stock commentary lines like "**magar ki jakad**" (the crocodile's grip) for a super tackle. The raider's "kabaddi kabaddi" chant is audible under the commentary.
- **For our game:** a raid-clock ring, a do-or-die badge, a players-on-mat strip, floor-projected callouts ("SUPER TACKLE ON", "BONUS LIVE"), and an auto slow-mo replay of every multi-point raid or super tackle.

### 9.7 The moves database
The clip-level evidence now lives in `kabaddi_moves.csv` (schema in `kabaddi_moves_SCHEMA.md`): **358 views of 335 real moves from 53 videos**, each with a timestamp and a commentary quote. Use it to pick reference clips for each animation, and later as a training and reference set.
