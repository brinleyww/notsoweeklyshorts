// Name tags shown next to a player's name in the chat (players see them called roles; the code and
// the Worker still say tag). They are earned by referring friends to
// the site or given out by the owner. The Worker (proxy/src/accounts.js) decides who owns what;
// this file only draws them: in the chat, the garage's Roles tab, the Referrals window and Race Control.
(function () {
    const API = window.__nswsApiBase;
    const VISITOR_KEY = "nsws_visitor";
    const PENDING_KEY = "_nswsRefPending";
    // Per account (keyed by its referral code): earned tags and confirmed referrals already announced.
    const SEEN_KEY = "_nswsTagsSeen:";
    const STATE_KEY = "_nswsAccountState";
    const STATE_MAX_AGE_MS = 7 * 86400000;
    const TOKEN = /^[0-9a-f]{64}$/;
    const CODE = /^[A-HJ-NP-Z2-9]{8}$/;
    const TOAST_MS = 7000;
    const TOAST_MIN_MS = 3500;
    const ARM_MS = 4000;
    const REFRESH_MS = 10 * 60_000;

    // Keep in step with TAGS in proxy/src/accounts.js (ids, costs, referral counts, hours and bingos).
    const TAGS = [
        { id: "king", label: "NSWS KING", group: "king" },
        { id: "discord", label: "DISCORD", group: "server", need: "Connect your Discord account and join the Not So Weekly Shorts server." },
        { id: "bingo", label: "BINGO", group: "bingo", bingos: 1 },
        { id: "dauber", label: "DAUBER", group: "bingo", bingos: 5 },
        { id: "fullhouse", label: "FULL HOUSE", group: "bingo", bingos: 15 },
        { id: "jackpot", label: "JACKPOT", group: "bingo", bingos: 30 },
        { id: "cardshark", label: "CARD SHARK", group: "bingo", bingos: 60 },
        { id: "blackout", label: "BLACKOUT", group: "bingo", blackout: true },
        { id: "firstlaps", label: "FIRST LAPS", group: "hours", hours: 1 },
        { id: "regular", label: "REGULAR", group: "hours", hours: 5 },
        { id: "grinder", label: "GRINDER", group: "hours", hours: 10 },
        { id: "veteran", label: "VETERAN", group: "hours", hours: 25 },
        { id: "roadwarrior", label: "ROAD WARRIOR", group: "hours", hours: 50 },
        { id: "centurion", label: "CENTURION", group: "hours", hours: 100 },
        { id: "lifer", label: "LIFER", group: "hours", hours: 250 },
        { id: "rookie", label: "ROOKIE", group: "shop", cost: 1 },
        { id: "pitcrew", label: "PIT CREW", group: "shop", cost: 2 },
        { id: "drifter", label: "DRIFTER", group: "shop", cost: 3 },
        { id: "nitro", label: "NITRO", group: "shop", cost: 4 },
        { id: "ghost", label: "GHOST", group: "shop", cost: 5 },
        { id: "apex", label: "APEX", group: "shop", cost: 6 },
        { id: "turbo", label: "TURBO", group: "shop", cost: 8 },
        { id: "photofinish", label: "PHOTO FINISH", group: "shop", cost: 10 },
        { id: "legend", label: "LEGEND", group: "shop", cost: 15 },
        { id: "spectrum", label: "SPECTRUM", group: "shop", cost: 20 },
        { id: "referred", label: "REFERRED", group: "earned", need: "Join NSWS with a friend's referral code." },
        { id: "recruiter", label: "RECRUITER", group: "earned", referrals: 5, need: "Refer 5 players." },
        { id: "ambassador", label: "AMBASSADOR", group: "earned", referrals: 15, need: "Refer 15 players." },
        { id: "hypetrain", label: "HYPE TRAIN", group: "earned", referrals: 30, need: "Refer 30 players." },
        { id: "winner", label: "NSWS WINNER", group: "discord", need: "Win a week of Not So Weekly Shorts." },
        { id: "sweep", label: "CLEAN SWEEP", group: "discord", need: "Finish #1 on every map of one week." },
        { id: "builder", label: "MAPPO BUILDER", group: "discord", need: "Build a map that gets used in NSWS." },
        { id: "youtuber", label: "YOUTUBER", group: "discord", need: "Run a YouTube channel that covers NSWS." },
        { id: "author", label: "AUTHOR TIME", group: "discord", need: "Set the Author Time medals for a week." },
        { id: "og", label: "OG", group: "discord", need: "Have played NSWS since the early weeks." },
        { id: "cupchamp", label: "CUP CHAMPION", group: "discord", need: "Given by the owner to cup winners." },
        { id: "council", label: "MAPPING COUNCIL", group: "discord", need: "Sit on the NSWS Mapping Council, which reviews submitted maps and picks each week's tracks." },
        { id: "favorite", label: "FAN FAVORITE", group: "fan", need: "Build the most voted track of a week, with at least 10 votes." },
        { id: "horseman", label: "HORSEMAN SLAYER", group: "halloween", need: "Beat the Headless Horseman's time on Haunted - Fall to Hell, Halloween 2026." },
        { id: "haunted", label: "HAUNTED", group: "halloween", haunted: true, need: "Get a bingo on the Halloween card, Halloween 2026." },
        { id: "pumpkin", label: "PUMPKIN", group: "halloween", pumpkin: true, need: "Refer a friend or join with a code during the Halloween event, 2026. Both of you get it once the new player uploads a run." },
        { id: "frontrow", label: "FRONT ROW", group: "holiday", drop: true, need: "Be on the site at the moment the Holiday Campaign opens, New Year 2027." },
        { id: "jolly", label: "JOLLY", group: "holiday", need: "Finish all 4 Christmas tracks of the Holiday Campaign, January 2027." },
        { id: "midnight", label: "MIDNIGHT", group: "holiday", need: "Finish all 4 New Year tracks of the Holiday Campaign, January 2027." },
        { id: "lamplighter", label: "LAMPLIGHTER", group: "holiday", need: "Light at least one window in the Holiday Campaign's town, and have the players light all 2,027." },
    ];
    const BY_ID = new Map(TAGS.map((t) => [t.id, t]));
    const GROUPS = [
        ["king", "NSWS King", "Only one player can wear it: whoever holds the most WRs over every NSWS week. It moves to whoever takes the lead (a tie keeps the current King)."],
        ["fan", "Fan favorite", "Comes by itself to whoever built the most voted track of a week, once it has 10 votes. A tie at the top counts every tied track. If another track passes yours, the role goes."],
        ["server", "Discord server", "Connect your Discord account, then join the NSWS server. The role shows up once you're in."],
        ["bingo", "Bingo", "Earned with bingos on the weekly bingo card (a full row, column or diagonal). BLACKOUT needs every square of one card."],
        ["hours", "Hours played", "Unlocked by playing. Time counts while NSWS is open and focused, on every device with this profile."],
        ["shop", "Referral shop", "Bought with referral points. A role you buy is yours for good."],
        ["earned", "Referral rewards", "Free once you get there."],
        ["discord", "Discord roles", "Only the owner gives these out, to match the roles in the Discord server."],
        ["halloween", "Halloween", "Halloween 2026 only. You keep them for good, but they can't be earned after the event."],
        ["holiday", "Holiday Campaign", "January 2027 only. You keep them for good, but they can't be earned after the event."],
    ];

    const CSS = `
.nsws-tag{display:inline-flex;align-items:center;gap:.35em;padding:.16em .55em .12em;font-family:ForcedSquare,Arial,sans-serif;font-style:italic;font-weight:normal;line-height:1;letter-spacing:.03em;white-space:nowrap;color:#fff;background:#5b6478;clip-path:polygon(.32em 0,100% 0,calc(100% - .32em) 100%,0 100%);vertical-align:middle;}
#nsws-chat .nsws-tag,#nrc-overlay .nsws-tag{font-family:ForcedSquare,Arial,sans-serif;font-style:italic;line-height:1;}
.nsws-tag.t-referred{background:#1f8f7a;}
.nsws-tag.t-recruiter{background:#2f6fe0;}
.nsws-tag.t-ambassador{background:linear-gradient(90deg,#6a3fd6,#a274ff);}
.nsws-tag.t-hypetrain{background:linear-gradient(90deg,#ff3d77,#ff9f1c,#ff3d77);background-size:200% 100%;animation:nsws-tag-slide 2.4s linear infinite;}
.nsws-tag.t-rookie{background:#5b6478;}
.nsws-tag.t-pitcrew{background:#d8452f;}
.nsws-tag.t-drifter{background:linear-gradient(100deg,#ff8a00,#c4002f);}
.nsws-tag.t-nitro{background:#0a3a8c;color:#8ae8ff;text-shadow:0 0 4px #21c8ff,0 0 9px #21c8ff;}
.nsws-tag.t-ghost{background:rgba(255,255,255,.16);color:#f2f5ff;text-shadow:0 0 6px rgba(255,255,255,.85);}
.nsws-tag.t-apex{background:#b6f23a;color:#14200a;}
.nsws-tag.t-turbo{background:repeating-linear-gradient(-45deg,#ffd400 0 6px,#efb300 6px 12px);color:#141414;}
.nsws-tag.t-photofinish{background:repeating-conic-gradient(#fff 0 25%,#c9cede 0 50%) 0 0/10px 10px;color:#111;}
.nsws-tag.t-legend{background:linear-gradient(110deg,#a8740a 0%,#ffd76a 35%,#fff6cf 50%,#ffd76a 65%,#a8740a 100%);background-size:250% 100%;color:#2a1a00;animation:nsws-tag-shine 3s linear infinite;}
.nsws-tag.t-spectrum{background:linear-gradient(90deg,#ff5b5b,#ffb347,#f9f871,#5bff9b,#5bc8ff,#a36bff,#ff5b5b);background-size:300% 100%;color:#14141e;animation:nsws-tag-rainbow 4s linear infinite;}
.nsws-tag.t-winner{background:linear-gradient(180deg,#ffe07a,#e0a400);color:#2b1d00;}
.nsws-tag.t-sweep{background:linear-gradient(90deg,#5b21ff,#c43cff);text-shadow:0 0 6px rgba(255,255,255,.55);}
.nsws-tag.t-builder{background:#2a9d4b;}
.nsws-tag.t-favorite{background:#3a2a66;color:#ffd54a;}
.nsws-tag.t-favorite::before{content:"";flex-shrink:0;width:.8em;height:.8em;background:currentColor;clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);}
.nsws-tag.t-youtuber{background:#ff0033;}
.nsws-tag.t-youtuber::before{content:"";flex-shrink:0;border-style:solid;border-width:.32em 0 .32em .52em;border-color:transparent transparent transparent #fff;}
.nsws-tag.t-author{background:#103d3b;color:#5ff2d6;}
.nsws-tag.t-og{background:#111;color:#ffcc66;}
.nsws-tag.t-council{background:#2b2b70;color:#cfcfff;box-shadow:inset 0 -2px #7272c2;}
.nsws-tag.t-king{background:linear-gradient(90deg,#662edb,#0202b8,#662edb);background-size:200% 100%;color:#ffd76a;box-shadow:inset 0 -2px #ffd76a;animation:nsws-tag-slide 3s linear infinite;}
.nsws-tag.t-king::before{content:"";flex-shrink:0;width:.95em;height:.68em;background:currentColor;clip-path:polygon(0 100%,0 18%,26% 58%,50% 0,74% 58%,100% 18%,100% 100%);}
.nsws-tag>.wr{margin-left:.05em;padding-left:.4em;border-left:1px solid currentColor;font-variant-numeric:tabular-nums;}
.nsws-tag.t-discord{background:linear-gradient(110deg,transparent 38%,rgba(255,255,255,.4) 48%,transparent 58%) 0 0/250% 100% no-repeat,linear-gradient(180deg,#7983ff,#4b55d6 55%,#3c45b8);text-shadow:0 1px 0 rgba(20,24,90,.6);box-shadow:inset 0 1px rgba(255,255,255,.35),inset 0 -2px rgba(20,24,90,.45);animation:nsws-tag-glint 5s ease-in-out infinite;}
.nsws-tag.t-discord::before{content:"";flex-shrink:0;width:.9em;height:.78em;background:currentColor;clip-path:polygon(0 0,100% 0,100% 70%,46% 70%,22% 100%,26% 70%,0 70%);}
.nsws-tags .bar>.head>.button+.button{margin-left:6px;}
.nsws-tags .preview>.info>.button+.button{margin-left:6px;}
.nsws-tags .preview>.info>a.button{display:inline-block;text-decoration:none;}
.nsws-tag.t-cupchamp{background:linear-gradient(110deg,transparent 38%,rgba(255,226,140,.45) 48%,transparent 58%) 0 0/250% 100% no-repeat,linear-gradient(180deg,#3b5ee0,#22308a 55%,#141c52);color:#ffd96b;text-shadow:0 1px 0 #0b1033,0 0 6px rgba(255,210,107,.45);box-shadow:inset 0 0 0 1px rgba(255,214,110,.75),inset 0 -3px #e2a92a;animation:nsws-tag-glint 4s ease-in-out infinite;}
.nsws-tag.t-cupchamp::before{content:"";flex-shrink:0;width:.8em;height:.86em;background:linear-gradient(180deg,#fff2b8,#ffd96b 45%,#d99a1e);clip-path:polygon(0 0,100% 0,100% 12%,90% 12%,86% 38%,64% 56%,58% 74%,76% 82%,76% 100%,24% 100%,24% 82%,42% 74%,36% 56%,14% 38%,10% 12%,0 12%);}
.nsws-tag.t-pumpkin{background:#e8700c;color:#2a1000;box-shadow:inset 0 -2px #4f8a25;}
.nsws-tag.t-haunted{background:#2b1a4d;color:#b7ff7a;text-shadow:0 0 6px rgba(160,255,90,.7);}
.nsws-tag.t-horseman{background:#0d0a12;color:#ff8a1e;box-shadow:inset 0 0 0 1px #ff8a1e;text-shadow:0 0 5px rgba(255,138,30,.8);}
.nsws-tag.t-frontrow{background:#f3f6ff;color:#101a44;box-shadow:inset 0 -2px #d8303f;}
.nsws-tag.t-frontrow::before{content:"";flex-shrink:0;width:.95em;height:.95em;background:#d8303f;clip-path:polygon(50% 0,56% 34%,79% 10%,68% 41%,100% 36%,72% 54%,95% 77%,63% 68%,66% 100%,50% 72%,34% 100%,37% 68%,5% 77%,28% 54%,0 36%,32% 41%,21% 10%,44% 34%);}
.nsws-tag.t-jolly{background:#b3222e;box-shadow:inset 0 -2px #e9eefb;}
.nsws-tag.t-midnight{background:#0b1430;box-shadow:inset 0 -2px #8fb4ff;}
.nsws-tag.t-lamplighter{background:#22305f;color:#ffd98a;}
.nsws-tag.t-lamplighter::before{content:"";flex-shrink:0;width:.72em;height:.82em;background:linear-gradient(#22305f,#22305f) center/.1em 100% no-repeat,linear-gradient(#22305f,#22305f) center/100% .1em no-repeat,currentColor;}
.nsws-tag>.ball{display:inline-flex;align-items:center;justify-content:center;min-width:1.3em;height:1.3em;margin:-.1em .05em -.1em -.25em;padding:0 .2em;box-sizing:border-box;border-radius:.65em;background:#fff;color:#14141e;font-size:.72em;font-style:normal;font-variant-numeric:tabular-nums;box-shadow:inset 0 0 0 .14em rgba(0,0,0,.18);}
.nsws-tag.t-bingo{background:#d23a4c;}
.nsws-tag.t-dauber{background:linear-gradient(100deg,#7a2fd6,#d13bbd);}
.nsws-tag.t-fullhouse{background:#12805c;}
.nsws-tag.t-jackpot{background:linear-gradient(180deg,#ffe07a,#e0a400);color:#2b1d00;}
.nsws-tag.t-cardshark{background:radial-gradient(130% 160% at 50% 0,#22a06a,#0f5a3b 55%,#083823);color:#fff;text-shadow:0 1px 0 #03180f;box-shadow:inset 0 0 0 1px #d9b45a,inset 0 0 0 2.5px #083823,inset 0 0 0 3px rgba(217,180,90,.55);}
.nsws-tag.t-cardshark::after{content:"\\2660";margin-left:.05em;font-family:Arial,sans-serif;font-style:normal;color:#e8c46a;text-shadow:0 1px 0 #03180f;}
.nsws-tag.t-cardshark>.ball{border-radius:.18em;background:#fff;color:#c8102e;box-shadow:inset 0 0 0 .08em #c9c9c9,1px 1px 0 rgba(0,0,0,.35);transform:rotate(-8deg);}
.nsws-tag.t-blackout{background:linear-gradient(110deg,transparent 38%,rgba(255,201,74,.5) 48%,transparent 58%) 0 0/250% 100% no-repeat,radial-gradient(120% 140% at 50% 120%,#2a2110,#000 60%);color:#fff;text-shadow:0 0 6px rgba(255,201,74,.7);box-shadow:inset 0 0 0 1px #ffc94a,inset 0 0 10px rgba(255,201,74,.3);animation:nsws-tag-glint 3.5s ease-in-out infinite;}
.nsws-tag.t-blackout>.ball{background:radial-gradient(circle at 35% 30%,#fff3c4,#ffc94a 55%,#c98a12);box-shadow:0 0 7px rgba(255,201,74,.85);}
.nsws-tag>.h{margin-right:.05em;padding-right:.4em;border-right:1px solid currentColor;opacity:.75;font-variant-numeric:tabular-nums;}
.nsws-tag.t-firstlaps{background:#3d5f86;}
.nsws-tag.t-regular{background:#1d7f74;}
.nsws-tag.t-grinder{background:linear-gradient(100deg,#e2661b,#a83a0b);}
.nsws-tag.t-veteran{background:#4e5d2c;color:#eef3c9;}
.nsws-tag.t-roadwarrior{background:#24272f;color:#fff;box-shadow:inset 0 -2px #ffd400;}
.nsws-tag.t-centurion{background:repeating-linear-gradient(90deg,rgba(0,0,0,.18) 0 1px,rgba(255,255,255,.07) 1px 2px,transparent 2px 6px),linear-gradient(180deg,#c42636,#8a1222 50%,#5a0a15);color:#ffdf80;text-shadow:0 1px 0 #3a0008,0 0 5px rgba(255,200,90,.35);box-shadow:inset 0 2px #f0c24f,inset 0 3px #7a0d1a,inset 0 -2px #f0c24f,inset 0 -3px #7a0d1a;}
.nsws-tag.t-centurion::after{content:"";flex-shrink:0;width:.85em;height:.8em;margin-left:.05em;background:linear-gradient(180deg,#ffe9a3,#e0a832);clip-path:polygon(50% 0,62% 30%,96% 34%,70% 56%,80% 92%,50% 72%,20% 92%,30% 56%,4% 34%,38% 30%);}
.nsws-tag.t-lifer{background:linear-gradient(90deg,#3a1fa8,#1db3d8,#7b2ff0,#3a1fa8);background-size:300% 100%;text-shadow:0 0 5px rgba(255,255,255,.6);animation:nsws-tag-rainbow 6s linear infinite;}
@keyframes nsws-tag-glint{0%{background-position:100% 0,0 0;}45%,100%{background-position:0 0,0 0;}}
@keyframes nsws-tag-shine{from{background-position:0 0;}to{background-position:166.667% 0;}}
@keyframes nsws-tag-slide{from{background-position:0 0;}to{background-position:200% 0;}}
@keyframes nsws-tag-rainbow{from{background-position:0 0;}to{background-position:150% 0;}}
@media (prefers-reduced-motion:reduce){.nsws-tag{animation:none!important;}}

.customization-panel-ui>.panel.nsws-tags{position:absolute;inset:0 0 64px 0;pointer-events:none;}
.nsws-tags .bar{position:absolute;right:var(--safe-area-right);bottom:0;top:64px;display:flex;flex-direction:column;width:min(380px,48vw);box-sizing:border-box;background:var(--surface-secondary-color);pointer-events:auto;}
.nsws-tags .bar>.head{flex-shrink:0;padding:12px 14px;background:var(--surface-color);}
.nsws-tags .bar>.head>.points{font-size:30px;color:#b3c1ff;}
.nsws-tags .bar>.head>.points small{font-size:16px;color:rgba(255,255,255,.65);margin-left:6px;}
.nsws-tags .bar>.head>.sub{font-size:14px;color:rgba(255,255,255,.6);margin:2px 0 8px;}
.nsws-tags .bar>.head>.button{margin:0;font-size:18px;padding:6px 14px;}
.nsws-tags .bar>.list{flex:1;min-height:0;overflow-y:auto;padding:4px 6px 10px;}
.nsws-tags .bar h3{margin:12px 4px 2px;font-size:18px;font-weight:normal;color:#b3c1ff;}
.nsws-tags .bar p{margin:0 4px 6px;font-size:12px;line-height:1.3;color:rgba(255,255,255,.5);}
.nsws-tags .item{display:flex;align-items:center;gap:10px;width:100%;margin:0 0 3px;padding:8px 10px;border:2px solid rgb(38,31,88);background:var(--button-color);color:var(--text-color);font:inherit;text-align:left;cursor:pointer;box-sizing:border-box;}
.nsws-tags .item:hover{background:var(--button-hover-color);}
.nsws-tags .item.selected{background:var(--button-hover-color);border-color:#fff;box-shadow:inset 0 0 5px #fff;}
.nsws-tags .item>.nsws-tag{font-size:18px;}
.nsws-tags .item>.none{font-size:18px;color:rgba(255,255,255,.7);}
.nsws-tags .item>.req{margin-left:auto;font-size:13px;color:rgba(255,255,255,.55);text-align:right;white-space:nowrap;}
.nsws-tags .item.owned>.req{color:#96ff96;}
.nsws-tags .item.on>.req{color:#ffc94a;}
.nsws-tags .item.locked>.nsws-tag{filter:saturate(.35) brightness(.75);}
.nsws-tags .plate{position:absolute;left:50%;top:78px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100% - 2 * min(380px,48vw) - 40px);padding:6px 14px;background:rgba(20,20,30,.55);font-size:24px;white-space:nowrap;text-shadow:0 0 4px #000;}
.nsws-tags .plate>.nick{overflow:hidden;text-overflow:ellipsis;}
.nsws-tags .preview{position:absolute;left:calc(var(--safe-area-left) + 10px);bottom:10px;width:min(430px,calc(100% - min(380px,48vw) - 30px));box-sizing:border-box;background:var(--surface-secondary-color);pointer-events:auto;clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);}
.nsws-tags .preview>.cap{padding:4px 12px;background:var(--surface-color);font-size:20px;}
.nsws-tags .preview>.chat{margin:10px 12px;padding:6px 10px 8px 22px;position:relative;background:#212b58;box-shadow:0 2px 8px rgba(0,0,0,.3);font-size:16px;line-height:1.35;}
.nsws-tags .preview>.chat::before{content:"";position:absolute;left:9px;top:6px;bottom:6px;width:3px;background:var(--c);opacity:.8;}
.nsws-tags .preview>.chat .meta{display:flex;align-items:center;flex-wrap:wrap;gap:0 7px;}
.nsws-tags .preview>.chat .nick{font-weight:bold;color:var(--c);}
.nsws-tags .preview>.chat .nsws-tag{font-size:.72em;}
.nsws-tags .preview>.chat .time{font-size:.7em;opacity:.5;}
.nsws-tags .preview>.info{padding:0 12px 12px;}
.nsws-tags .preview>.info>.need{font-size:15px;line-height:1.3;color:rgba(255,255,255,.8);}
.nsws-tags .preview>.info>.status{min-height:18px;margin:6px 0 0;font-size:14px;color:rgba(255,255,255,.55);}
.nsws-tags .preview>.info>.button{margin:8px 0 0;font-size:20px;}
.nsws-tags .preview>.info>.button.armed{color:#ffc94a;box-shadow:inset 0 -3px 0 #ffc94a;}
.nsws-tags .msg{padding:30px 16px;text-align:center;font-size:16px;color:rgba(255,255,255,.6);}
.nsws-tags .msg>.button{margin-top:12px;font-size:18px;}
@media (max-width:720px){.nsws-tags .plate{display:none;}.nsws-tags .preview>.chat{display:none;}}

#nsws-ref{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.7);}
#nsws-ref *{box-sizing:border-box;}
#nsws-ref>.box{position:relative;display:flex;flex-direction:column;width:min(860px,96vw);max-height:94vh;background:var(--surface-color);color:var(--text-color);clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%);}
#nsws-ref .checker{height:8px;flex-shrink:0;background:repeating-conic-gradient(#fff 0 25%,#112052 0 50%) 0 0/8px 8px;opacity:.85;}
#nsws-ref .top{display:flex;align-items:center;gap:12px;padding:12px 20px;background:var(--surface-secondary-color);}
#nsws-ref .top>h1{margin:0 auto 0 0;font-size:32px;font-weight:normal;color:#b3c1ff;text-shadow:0 2px 0 #112052;}
#nsws-ref .top>.button{margin:0;font-size:20px;padding:6px 14px;}
#nsws-ref .body{overflow-y:auto;padding:16px 20px 20px;}
#nsws-ref .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr));gap:12px;margin-bottom:12px;}
#nsws-ref .card{padding:14px 16px;background:var(--surface-secondary-color);clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);min-width:0;}
#nsws-ref .card>h2{margin:0 0 6px;font-size:20px;font-weight:normal;}
#nsws-ref .card>.sub{margin:0 0 10px;font-size:13px;line-height:1.35;color:rgba(255,255,255,.55);}
#nsws-ref .code{margin:4px 0 10px;font-size:44px;letter-spacing:.12em;color:#ffc94a;text-shadow:0 3px 0 #112052;user-select:all;font-variant-numeric:tabular-nums;}
#nsws-ref .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}
#nsws-ref .row>.button{margin:0;font-size:18px;padding:7px 14px;}
#nsws-ref .row>input{flex:1;min-width:0;margin:0;padding:8px 14px;border:0;outline:0;background:var(--surface-tertiary-color);color:var(--text-color);font-size:24px;letter-spacing:.1em;text-transform:uppercase;clip-path:polygon(0 0,100% 0,calc(100% - 8px) 100%,0 100%);user-select:text;}
#nsws-ref .row>input::placeholder{letter-spacing:normal;text-transform:none;opacity:.35;}
#nsws-ref .note{min-height:20px;margin:8px 0 0;font-size:14px;line-height:1.35;color:rgba(255,255,255,.7);}
#nsws-ref .note.good{color:#96ff96;}
#nsws-ref .note.bad{color:#ff9a9a;}
#nsws-ref .tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:12px;}
#nsws-ref .tile{padding:10px 14px;background:var(--button-color);clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);}
#nsws-ref .tile>.k{font-size:13px;color:rgba(255,255,255,.6);}
#nsws-ref .tile>.v{margin-top:4px;font-size:30px;color:#b3c1ff;}
#nsws-ref ol{margin:0;padding-left:22px;font-size:15px;line-height:1.5;color:rgba(255,255,255,.85);}
#nsws-ref .top5{display:flex;flex-direction:column;gap:6px;font-size:16px;}
#nsws-ref .top5>div{display:flex;gap:10px;}
#nsws-ref .top5>div>span:first-child{width:24px;color:rgba(255,255,255,.45);}
#nsws-ref .top5>div>span:nth-child(2){flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#nsws-ref .top5>div:first-child>span:first-child{color:#ffc94a;}
#nsws-ref .empty{font-size:14px;color:rgba(255,255,255,.45);}
@media (max-width:560px){#nsws-ref .code{font-size:32px;}#nsws-ref .tiles{grid-template-columns:1fr;}}

#nsws-tags-toast{position:fixed;left:50%;bottom:90px;z-index:10003;max-width:min(520px,92vw);padding:10px 16px;transform:translateX(-50%);border-left:4px solid #ffc94a;background:var(--surface-color,#28346a);color:var(--text-color,#fff);font-size:17px;line-height:1.35;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none;transition:opacity .5s;}
#nsws-tags-toast.out{opacity:0;}
`;

    let state = null;
    let loading = null;
    let garage = null;
    let ref = null;

    function storageGet(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function storageSet(key, value) {
        try {
            if (value == null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        } catch {}
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function button(text, onClick) {
        const b = el("button", "button", text);
        b.addEventListener("click", (e) => {
            window.__nswsUIClick?.();
            onClick(e);
        });
        return b;
    }

    function profileToken() {
        const token = window.__nswsProfileToken?.();
        return TOKEN.test(token || "") ? token : null;
    }

    // The same random id the chat and the traffic beat use; the Worker links its hash to the account.
    function visitorId() {
        let id = storageGet(VISITOR_KEY);
        if (!/^[0-9a-f]{32}$/.test(id || "")) {
            id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
            storageSet(VISITOR_KEY, id);
        }
        return id;
    }

    function nickname() {
        try {
            const slot = parseInt(localStorage.getItem("polytrack_v5_prod_user_slot") ?? "0", 10);
            const nick = JSON.parse(localStorage.getItem("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)))?.nickname;
            return typeof nick === "string" && nick.trim() ? nick.trim() : "Guest";
        } catch {
            return "Guest";
        }
    }

    function cleanCode(text) {
        return String(text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    }

    // { status, data }; status 0 when the proxy couldn't be reached.
    async function api(path, body) {
        if (!API) return { status: 0, data: null };
        let response;
        try {
            response = await fetch(API + "nsws/" + path, {
                method: "POST",
                headers: { "Content-Type": "text/plain" },
                body: JSON.stringify(body),
                cache: "no-store",
            });
        } catch {
            return { status: 0, data: null };
        }
        let data = null;
        try {
            data = await response.json();
        } catch {}
        if (response.status === 503) window.__nswsBusy?.fromData(data);
        return { status: response.status, data };
    }

    // How many accounts own each tag, asked for on the first hover (the Worker and browser cache it).
    let counts = null;
    let countsLoad = null;
    function loadCounts() {
        if (!countsLoad && API) {
            countsLoad = fetch(API + "nsws/tag-counts").then((r) => (r.ok ? r.json() : null)).then((data) => {
                if (data?.counts) counts = data.counts;
            }).catch(() => {}).finally(() => {
                if (!counts) setTimeout(() => (countsLoad = null), 60_000);
            });
        }
        return countsLoad ?? Promise.resolve();
    }

    function howText(tag) {
        if (tag.group === "king") return "Held by whoever has the most WRs (first place on a board) over every NSWS week.";
        if (tag.group === "shop") return "Bought in the referral shop for " + requirement(tag) + ".";
        if (tag.group === "discord") return tag.need + " Given out by the owner.";
        if (tag.group === "fan") return tag.need + " Lost when another track passes it.";
        if (tag.group === "server") return "In the NSWS Discord server, with Discord connected to NSWS.";
        if (tag.hours) return "Played NSWS for " + tag.hours + (tag.hours === 1 ? " hour." : " hours.");
        if (tag.blackout) return "Marked every square of one weekly bingo card.";
        if (tag.bingos) return "Made " + bingosText(tag.bingos) + " on the weekly bingo cards.";
        return tag.need;
    }

    function countText(tag) {
        if (tag.group === "king") return "Only one player can have it.";
        const n = counts?.[tag.id];
        if (!Number.isSafeInteger(n)) return null;
        return n === 0 ? "Nobody has it yet." : n === 1 ? "1 player has it." : n.toLocaleString() + " players have it.";
    }

    // The chat sends the King's tag with its WR count ("king:7"). note goes on the hover text's first line.
    function chip(id, note) {
        const [base, count] = String(id ?? "").split(":");
        const tag = BY_ID.get(base);
        if (!tag) return null;
        const span = el("span", "nsws-tag t-" + base);
        let head = tag.label;
        if (tag.group === "king") {
            const wrs = count != null ? Number(count) : owns(base) ? state.wrs : state?.king?.wrs;
            span.appendChild(document.createTextNode(tag.label));
            if (Number.isSafeInteger(wrs)) {
                span.appendChild(el("span", "wr", wrsText(wrs)));
                head = tag.label + " · holds " + wrsText(wrs) + ", the most on NSWS";
            }
        } else {
            if (tag.hours) {
                span.appendChild(el("span", "h", tag.hours + "H"));
                head = tag.label + " · " + tag.hours + (tag.hours === 1 ? " hour" : " hours") + " played";
            } else if (tag.group === "bingo") {
                span.appendChild(el("span", "ball", tag.blackout ? "25" : String(tag.bingos)));
                head = tag.label + " · " + (tag.blackout ? "a whole bingo card" : bingosText(tag.bingos));
            }
            span.appendChild(document.createTextNode(tag.label));
        }
        if (note) head += " · " + note;
        const describe = () => {
            span.title = [head, howText(tag), countText(tag)].filter(Boolean).join("\n");
        };
        describe();
        span.addEventListener("pointerenter", () => {
            if (counts) describe();
            else loadCounts().then(() => counts && describe());
        });
        return span;
    }

    function bingosText(n) {
        return n + (n === 1 ? " bingo" : " bingos");
    }

    function wrsText(n) {
        return n + (n === 1 ? " WR" : " WRs");
    }

    // Tags that come by themselves. Only the player ever puts a tag on.
    const EARNED = [
        { kind: "blackout", has: (t) => !!t.blackout },
        { kind: "bingo", has: (t) => t.bingos > 0 },
        { kind: "hours", has: (t) => t.hours > 0 },
        { kind: "halloween", has: (t) => t.group === "halloween" },
        { kind: "holiday", has: (t) => t.group === "holiday" },
        { kind: "discord", has: (t) => t.group === "server" },
    ];

    function earnedKind(tag) {
        return tag ? EARNED.find((k) => k.has(tag)) ?? null : null;
    }

    function hoursText(hours) {
        return hours < 10 ? (Math.floor(hours * 10) / 10).toFixed(1) : String(Math.floor(hours));
    }

    function setState(next, saved) {
        if (!next || typeof next !== "object" || !Array.isArray(next.owned)) return;
        state = next;
        renderGarage();
        renderRef();
        if (!saved) announce(next);
        window.dispatchEvent(new CustomEvent("nsws-account", { detail: next }));
    }

    function readSeen(code) {
        try {
            const seen = JSON.parse(storageGet(SEEN_KEY + code));
            if (seen && (Array.isArray(seen.earned) || Array.isArray(seen.hours)) && Number.isFinite(seen.refAt)) return seen;
        } catch {}
        return null;
    }

    // New hours tags and friends whose referral just counted get a toast once.
    function announce(next) {
        if (typeof next.code !== "string") return;
        const earned = TAGS.filter((t) => earnedKind(t) && next.owned.includes(t.id));
        const latestRef = Math.max(0, ...(next.recent ?? []).map((r) => r.at));
        const seen = readSeen(next.code);
        const seenIds = seen?.earned ?? seen?.hours ?? [];
        const lines = [];
        if (seen) {
            const fresh = (next.recent ?? []).filter((r) => r.at > seen.refAt);
            if (fresh.length === 1) lines.push(fresh[0].nickname + " finished their first run, so your referral counts! +1 point.");
            else if (fresh.length > 1) lines.push(fresh.length + " friends you referred finished their first run! +" + fresh.length + " points.");
        }
        const king = next.owned.includes("king");
        if (king && !seen?.king) {
            lines.push("You hold the most WRs on NSWS (" + wrsText(next.wrs ?? 0) + "): you're the NSWS KING. Wear the role from Garage → Roles.");
        } else if (!king && seen?.king) {
            lines.push((next.king ? next.king.nickname + " holds more WRs now" : "You no longer hold the most WRs") + ", so the NSWS KING role has moved on.");
        }
        const fan = next.owned.includes("favorite");
        if (fan && !seen?.fan) lines.push("Players voted a track you built the best of its week: the FAN FAVORITE role is yours. Wear it from Garage → Roles.");
        else if (!fan && seen?.fan) lines.push("Another track passed yours in the votes, so the FAN FAVORITE role has moved on.");
        for (const kind of EARNED) {
            const fresh = earned.filter((t) => kind.has(t) && !seenIds.includes(t.id));
            const top = fresh[fresh.length - 1];
            if (!top) continue;
            const what = kind.kind === "hours" ? "You've played " + hoursText(next.hours) + " hours of NSWS: the " + top.hours + "H " + top.label + " role is yours"
                : kind.kind === "bingo" ? "You've made " + bingosText(next.bingo?.total ?? top.bingos) + ": the " + top.label + " role is yours"
                : kind.kind === "halloween" ? "Halloween: the " + top.label + " role is yours"
                : kind.kind === "holiday" ? "Holiday Campaign: the " + top.label + " role is yours"
                : kind.kind === "discord" ? "You're in the NSWS Discord server: the DISCORD role is yours"
                : "You marked a whole bingo card: the BLACKOUT role is yours";
            lines.push(what + ". Wear it from Garage → Roles.");
        }
        storageSet(SEEN_KEY + next.code, JSON.stringify({ earned: earned.map((t) => t.id), refAt: Math.max(latestRef, seen?.refAt ?? 0), king, fan }));
        if (lines.length) toast(lines.join(" "));
    }

    function savedState(token) {
        try {
            const saved = JSON.parse(storageGet(STATE_KEY));
            if (saved?.who === token.slice(0, 12) && Date.now() - saved.at < STATE_MAX_AGE_MS) return saved.data;
        } catch {}
        return null;
    }

    // Also links this browser's chat to the profile, so the chat can show its tag.
    function loadState() {
        const token = profileToken();
        if (!token) return Promise.reject(Object.assign(new Error("no profile"), { status: 0 }));
        if (loading?.token === token) return loading.promise;
        const promise = api("refer/me", { userToken: token, v: visitorId() }).then(({ status, data }) => {
            if (loading?.promise === promise) loading = null;
            if (status !== 200) {
                const saved = savedState(token);
                if (!saved) throw Object.assign(new Error("refer/me " + status), { status });
                if (profileToken() === token) setState(saved, true);
                return saved;
            }
            window.__nswsAccountBan?.receive(token, data?.ban ?? null);
            window.__nswsBlocks?.heard(token, data?.blocks);
            if (profileToken() === token) {
                setState(data);
                storageSet(STATE_KEY, JSON.stringify({ who: token.slice(0, 12), at: Date.now(), data }));
            }
            return data;
        });
        loading = { token, promise };
        return promise;
    }

    // Toasts take turns: a new one waits until the one on screen has been up for TOAST_MIN_MS.
    let toastTimer = 0;
    let toastShownAt = 0;
    const toastQueue = [];
    function toast(text) {
        if (toastQueue.includes(text)) return;
        toastQueue.push(text);
        if (toastQueue.length === 1) showToast();
    }

    function showToast() {
        const text = toastQueue[0];
        if (text == null) return;
        const wait = toastShownAt + TOAST_MIN_MS - Date.now();
        if (wait > 0) {
            setTimeout(showToast, wait);
            return;
        }
        let box = document.getElementById("nsws-tags-toast");
        if (!box) {
            box = el("div");
            box.id = "nsws-tags-toast";
            document.body.appendChild(box);
        }
        box.textContent = text;
        box.classList.remove("out");
        toastShownAt = Date.now();
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => box.classList.add("out"), TOAST_MS);
        toastQueue.shift();
        if (toastQueue.length) setTimeout(showToast, TOAST_MIN_MS);
    }

    const REDEEM_ERRORS = {
        code: "There's no referral code like that. Check it and try again.",
        expired: "That's an old code. Codes don't change any more, so ask your friend for their code again and it will work for good.",
        self: "That's your own code. Send it to a friend instead!",
        already: "This profile has already used a referral code.",
        mutual: "That player joined with your code, so you can't use theirs.",
        limit: "Too many codes were used from your network today. Try again tomorrow.",
    };

    // Resolves to { ok, text, keep }; keep means it's worth trying again later.
    async function redeem(code) {
        const token = profileToken();
        code = cleanCode(code);
        if (!CODE.test(code)) return { ok: false, text: REDEEM_ERRORS.code };
        if (!token) return { ok: false, text: "Your profile isn't ready yet. Try again in a moment.", keep: true };
        const { status, data } = await api("refer/redeem", { userToken: token, code });
        if (status === 200 && data?.ok) {
            setState(data.state);
            return { ok: true, text: "You joined with " + data.referrer + "'s code! The REFERRED role is yours: wear it from Garage → Roles." };
        }
        if (data?.error && REDEEM_ERRORS[data.error]) return { ok: false, text: REDEEM_ERRORS[data.error] };
        if (status === 404) return { ok: false, text: "Referrals aren't switched on yet.", keep: true };
        return { ok: false, text: "Couldn't reach the server. Try again in a moment.", keep: true };
    }

    // ?ref=CODE links: the code is remembered and used as soon as the profile exists.
    function takeRefParam() {
        let params;
        try {
            params = new URLSearchParams(location.search);
        } catch {
            return;
        }
        const code = cleanCode(params.get("ref"));
        if (!params.has("ref")) return;
        params.delete("ref");
        const query = params.toString();
        try {
            history.replaceState(history.state, "", location.pathname + (query ? "?" + query : "") + location.hash);
        } catch {}
        if (CODE.test(code)) storageSet(PENDING_KEY, code);
    }

    async function redeemPending() {
        const code = storageGet(PENDING_KEY);
        if (!code) return;
        const result = await redeem(code);
        if (result.keep) return;
        storageSet(PENDING_KEY, null);
        if (result.ok || result.text !== REDEEM_ERRORS.already) toast(result.text);
    }

    function start() {
        takeRefParam();
        let tries = 0;
        const tick = () => {
            if (!profileToken()) {
                if (++tries < 40) setTimeout(tick, 3000);
                return;
            }
            redeemPending().catch(() => {}).finally(() => loadState().then(() => checkDiscord(false)).catch(() => {}));
            window.addEventListener("focus", discordReturned);
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "visible") discordReturned();
            });
            const apiOrigin = (() => {
                try {
                    return new URL(API).origin;
                } catch {
                    return null;
                }
            })();
            window.addEventListener("message", (e) => {
                if (e.origin !== apiOrigin || typeof e.data?.nswsDiscord !== "string") return;
                discordStarted = Date.now();
                loadState().then(() => checkDiscord(false)).catch(() => {});
            });
            // Hours and streaks change while playing, so a long visit re-reads them now and then.
            setInterval(() => {
                if (document.visibilityState === "visible") loadState().catch(() => {});
            }, REFRESH_MS);
        };
        setTimeout(tick, 4000);
    }

    function owns(id) {
        return !!state?.owned.includes(id);
    }

    function requirement(tag) {
        if (tag.group === "shop") return tag.cost === 1 ? "1 point" : tag.cost + " points";
        if (tag.group === "king") return (state?.wrs ?? 0) + " / " + wrsText((state?.king?.wrs ?? 0) + 1);
        if (tag.referrals) return Math.min(state?.referrals ?? 0, tag.referrals) + " / " + tag.referrals + " referrals";
        if (tag.hours) return hoursText(Math.min(state?.hours ?? 0, tag.hours)) + " / " + tag.hours + " h";
        if (tag.blackout) return "Whole card";
        if (tag.bingos) return Math.min(state?.bingo?.total ?? 0, tag.bingos) + " / " + bingosText(tag.bingos);
        if (tag.group === "discord") return "Owner only";
        if (tag.group === "fan") return "10+ votes";
        if (tag.group === "server") return state?.discord ? "Join the server" : "Connect Discord";
        if (tag.group === "halloween") return "Halloween 2026";
        if (tag.drop) return "At the opening";
        if (tag.group === "holiday") return "January 2027";
        return "Use a code";
    }

    function itemStatus(tag) {
        if (state?.equipped === tag.id) return "Wearing";
        if (owns(tag.id)) return "Owned";
        return requirement(tag);
    }

    function needText(tag) {
        if (tag.group === "shop") return "Costs " + requirement(tag) + " from the referral shop. You get a point for every friend you refer.";
        if (tag.group === "discord") return tag.need + " Only the owner can give this one out.";
        if (tag.group === "fan") {
            return owns(tag.id) ? "A track you built is the most voted of its week. If another track passes it, the role goes."
                : "Build the most voted track of a week, with at least 10 votes (vote from the line on each week in the Play menu). A tie at the top counts every tied track. You keep it while your track stays on top.";
        }
        if (tag.group === "server") {
            const linked = state?.discord;
            if (!linked) return "Connect your Discord account, then join the Not So Weekly Shorts server. The role shows up as soon as you're in.";
            if (!linked.inGuild) return "Discord is connected as " + linked.name + ". Join the Not So Weekly Shorts server to get the role: it shows up here as soon as you're in.";
            return "You're in the NSWS server as " + linked.name + ". It stays yours while Discord is connected.";
        }
        if (tag.group === "king") {
            if (owns(tag.id)) return "You hold the most WRs on NSWS (" + wrsText(state.wrs) + "), so you're the King. If someone takes the lead, the role moves to them.";
            const king = state?.king;
            return "Hold more WRs (first place on a board) than anyone else, counting every NSWS week. Only one player can wear it, and a tie keeps the current King. "
                + (king ? "The King is " + king.nickname + " with " + wrsText(king.wrs) + "." : "Nobody holds it yet.")
                + " You hold " + wrsText(state?.wrs ?? 0) + ".";
        }
        if (tag.hours) {
            const played = "You've played " + hoursText(state?.hours ?? 0) + " hours";
            return "Play NSWS for " + tag.hours + (tag.hours === 1 ? " hour. " : " hours. ")
                + (owns(tag.id) ? played + ", so it's yours for good." : played + " so far. It's yours for good once you get there.");
        }
        if (tag.blackout) return "Mark every square of one weekly bingo card. It's yours for good once you do.";
        if (tag.bingos) {
            const made = "You've made " + bingosText(state?.bingo?.total ?? 0);
            return "Make " + bingosText(tag.bingos) + " on the weekly bingo cards, counting every week. "
                + (owns(tag.id) ? made + ", so it's yours for good." : made + " so far.");
        }
        return tag.need;
    }

    function disarm(view) {
        clearTimeout(view.armTimer);
        view.armed = null;
    }

    async function act(view, kind, tag) {
        const token = profileToken();
        if (!token || view.busy) return;
        view.busy = true;
        view.note = kind === "buy" ? "Buying…" : "Saving…";
        renderGarage();
        const { status, data } = await api(kind === "buy" ? "tags/buy" : "tags/equip", { userToken: token, tag });
        view.busy = false;
        if (status === 200) {
            view.note = kind === "buy" ? "Bought! It's yours for good. Press Wear it to put it on."
                : tag ? "You're wearing it. It shows in the chat on your next message." : "No role now.";
            setState(data);
        } else {
            view.note = data?.error === "points" ? "You don't have enough points for that."
                : data?.error === "locked" ? "You don't have that role yet." : "Couldn't save that. Try again in a moment.";
            renderGarage();
        }
    }

    const DISCORD_INVITE = "https://discord.gg/v5xrXSfvtE";
    const DISCORD_CHECK_MS = 10_000;
    // A sign-in started this long ago may still be finishing in another window or the browser.
    const DISCORD_PENDING_MS = 15 * 60_000;
    let discordStarted = 0;
    let discordChecked = 0;
    let discordChecking = null;

    function discordNote(text) {
        if (!garage) return;
        garage.note = text;
        renderGarage();
    }

    // The window is opened before the request, while the click still counts, or browsers block it.
    // The desktop app sends every new window to the system browser instead.
    async function connectDiscord() {
        const token = profileToken();
        if (!token || garage?.busy) return;
        const desktop = !!window.electron?.captureHidden;
        let popup = null;
        if (!desktop) {
            try {
                popup = window.open("", "nsws-discord", "popup,width=520,height=820");
            } catch {}
        }
        if (garage) garage.discordLink = null;
        discordNote("Opening Discord…");
        const { status, data } = await api("discord/start", { userToken: token, back: location.origin + location.pathname });
        if (status !== 200 || typeof data?.url !== "string") {
            try {
                popup?.close();
            } catch {}
            discordNote(status === 404 ? "Connecting Discord isn't switched on yet." : "Couldn't reach the server. Try again in a moment.");
            return;
        }
        discordStarted = Date.now();
        if (popup && !popup.closed) {
            popup.location.href = data.url;
            discordNote("Finish in the Discord window, then come back here.");
        } else if (desktop) {
            window.open(data.url, "_blank");
            discordNote("Finish in your browser, then come back here.");
        } else {
            if (garage) garage.discordLink = data.url;
            discordNote("Your browser blocked the Discord window. Press Open Discord.");
        }
    }

    // Asks the Worker to look at the server again; it only does once every 10 seconds per account.
    function checkDiscord(force) {
        const token = profileToken();
        if (!token || !state?.discord || state.discord.inGuild) return Promise.resolve();
        if (discordChecking) return discordChecking;
        if (!force && Date.now() - discordChecked < DISCORD_CHECK_MS) return Promise.resolve();
        discordChecked = Date.now();
        discordChecking = api("discord/check", { userToken: token }).then(({ status, data }) => {
            if (status === 200) {
                setState(data);
                if (force && !data?.discord?.inGuild) discordNote("You're not in the NSWS server yet. Join it, then come back.");
            } else if (data?.error === "relink") {
                discordNote("Discord wants you to connect again. Press Connect Discord.");
            } else if (force) {
                discordNote("Couldn't check with Discord. Try again in a moment.");
            }
        }).finally(() => {
            discordChecking = null;
        });
        return discordChecking;
    }

    function discordReturned() {
        if (!profileToken()) return;
        const pending = Date.now() - discordStarted < DISCORD_PENDING_MS;
        if (pending && !state?.discord?.inGuild) {
            loadState().then(() => checkDiscord(false)).catch(() => {});
        } else if (state?.discord && !state.discord.inGuild) {
            checkDiscord(false).catch(() => {});
        }
    }

    async function disconnectDiscord() {
        const token = profileToken();
        if (!token || !garage || garage.busy) return;
        garage.busy = true;
        discordNote("Disconnecting…");
        const { status, data } = await api("discord/unlink", { userToken: token });
        if (!garage) return;
        garage.busy = false;
        if (status === 200) {
            garage.note = "Discord is disconnected.";
            setState(data);
        } else {
            discordNote("Couldn't disconnect. Try again in a moment.");
        }
    }

    function discordActions(view, tag) {
        const linked = state.discord;
        const actions = [];
        if (!linked) {
            if (view.discordLink) {
                const open = el("a", "button", "Open Discord");
                open.href = view.discordLink;
                open.target = "_blank";
                open.rel = "noopener";
                open.addEventListener("click", () => {
                    discordStarted = Date.now();
                    view.discordLink = null;
                    discordNote("Finish in the Discord tab, then come back here.");
                });
                actions.push(open);
            } else {
                actions.push(button("Connect Discord", () => connectDiscord()));
            }
            return actions;
        }
        if (!linked.inGuild) {
            const join = el("a", "button", "Join the NSWS server");
            join.href = DISCORD_INVITE;
            join.target = "_blank";
            join.rel = "noopener";
            join.addEventListener("click", () => {
                window.__nswsUIClick?.();
                discordStarted = Date.now();
                discordNote("Once you've joined, come back here and the role shows up.");
            });
            actions.push(join, button("I've joined", () => checkDiscord(true)));
        } else if (state.equipped !== tag.id) {
            actions.push(button("Wear it", () => act(view, "equip", tag.id)));
        } else {
            actions.push(button("Take it off", () => act(view, "equip", null)));
        }
        const armed = view.armed === "discord-unlink";
        const off = button(armed ? "Click again to disconnect" : "Disconnect", () => {
            if (!armed) {
                disarm(view);
                view.armed = "discord-unlink";
                view.armTimer = setTimeout(() => {
                    disarm(view);
                    renderGarage();
                }, ARM_MS);
                renderGarage();
                return;
            }
            disarm(view);
            disconnectDiscord();
        });
        if (armed) off.classList.add("armed");
        actions.push(off);
        return actions;
    }

    function mountGarage(panel) {
        panel.classList.add("nsws-tags");
        panel.textContent = "";
        const view = {
            panel,
            plate: el("div", "plate"),
            preview: el("div", "preview"),
            bar: el("div", "bar"),
            selected: undefined,
            color: "#b3c1ff",
            busy: false,
            note: "",
            armed: null,
            armTimer: 0,
            failed: null,
        };
        panel.append(view.plate, view.preview, view.bar);
        garage = view;
        window.__nswsChat?.ownColor?.().then((c) => {
            if (c) {
                view.color = c;
                renderGarage();
            }
        }).catch(() => {});
        // The Tags tab is only rebuilt while the garage is open; it re-reads the profile each time.
        const refresh = () => {
            view.failed = null;
            renderGarage();
            loadState().catch((err) => {
                view.failed = err.status === 404 ? "Roles aren't switched on yet." : "Couldn't load your roles.";
                renderGarage();
            });
        };
        view.refresh = refresh;
        refresh();
    }

    function renderGarage() {
        const view = garage;
        if (!view) return;
        if (!view.panel.isConnected) {
            garage = null;
            return;
        }
        const scroll = view.bar.querySelector(".list")?.scrollTop ?? 0;
        view.bar.textContent = "";
        view.preview.textContent = "";
        view.plate.textContent = "";

        if (!state) {
            const msg = el("div", "msg", view.failed || "Loading your roles…");
            if (view.failed) msg.append(el("br"), button("Retry", view.refresh));
            view.bar.appendChild(msg);
            view.preview.style.display = view.plate.style.display = "none";
            return;
        }
        view.preview.style.display = view.plate.style.display = "";
        if (view.selected === undefined) view.selected = state.equipped;

        const head = el("div", "head");
        const points = el("div", "points", String(state.points));
        points.appendChild(el("small", null, state.points === 1 ? "referral point" : "referral points"));
        const sub = el("div", "sub", state.referrals + (state.referrals === 1 ? " referral" : " referrals")
            + (state.pending ? " · " + state.pending + " waiting for their first run" : "")
            + " · " + hoursText(state.hours ?? 0) + " h played");
        head.append(points, sub, button("Referrals", () => openReferrals()));
        if (!state.discord?.inGuild) {
            head.appendChild(button(state.discord ? "Join Discord" : "Connect Discord", () => {
                view.selected = "discord";
                view.note = "";
                disarm(view);
                if (!state.discord) connectDiscord();
                else renderGarage();
            }));
        }
        view.bar.appendChild(head);

        const list = el("div", "list");
        const pick = (id) => {
            if (view.selected !== id) {
                view.selected = id;
                view.note = "";
                disarm(view);
            }
            renderGarage();
        };
        const none = el("button", "item" + (view.selected === null ? " selected" : "") + (state.equipped == null ? " on" : ""));
        none.append(el("span", "none", "No role"), el("span", "req", state.equipped == null ? "Wearing" : ""));
        none.addEventListener("click", () => pick(null));
        list.appendChild(none);
        for (const [group, title, desc] of GROUPS) {
            list.append(el("h3", null, title), el("p", null, desc));
            for (const tag of TAGS.filter((t) => t.group === group)) {
                const owned = owns(tag.id);
                const item = el("button", "item" + (owned ? " owned" : " locked") + (state.equipped === tag.id ? " on" : "")
                    + (view.selected === tag.id ? " selected" : ""));
                item.append(chip(tag.id), el("span", "req", itemStatus(tag)));
                item.title = needText(tag);
                item.addEventListener("click", () => pick(tag.id));
                list.appendChild(item);
            }
        }
        view.bar.appendChild(list);
        list.scrollTop = scroll;

        const selected = view.selected == null ? null : BY_ID.get(view.selected);
        const nick = nickname();
        const plateNick = el("span", "nick", nick);
        view.plate.appendChild(plateNick);
        if (selected) view.plate.appendChild(chip(selected.id));

        view.preview.appendChild(el("div", "cap", "Preview"));
        const chat = el("div", "chat");
        chat.style.setProperty("--c", view.color);
        const meta = el("div", "meta");
        meta.appendChild(el("span", "nick", nick));
        if (selected) meta.appendChild(chip(selected.id));
        meta.appendChild(el("span", "time", "Today at " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })));
        chat.append(meta, el("div", null, "gg, see you on the leaderboard"));
        view.preview.appendChild(chat);

        const info = el("div", "info");
        info.appendChild(el("div", "need", selected ? needText(selected) : "No role next to your name."));
        let action = null;
        if (selected?.group === "server") {
            for (const a of discordActions(view, selected)) {
                if (a.tagName === "BUTTON") a.disabled = view.busy;
                info.appendChild(a);
            }
        } else if (!selected) {
            if (state.equipped != null) action = button("Wear no role", () => act(view, "equip", null));
        } else if (state.equipped === selected.id) {
            action = button("Take it off", () => act(view, "equip", null));
        } else if (owns(selected.id)) {
            action = button("Wear it", () => act(view, "equip", selected.id));
        } else if (selected.group === "shop") {
            const short = selected.cost - state.points;
            if (short > 0) {
                action = button("Need " + short + " more " + (short === 1 ? "point" : "points"), () => openReferrals());
                action.title = "Refer friends to earn points";
            } else {
                const armed = view.armed === selected.id;
                action = button(armed ? "Click again to buy" : "Buy for " + requirement(selected), () => {
                    if (view.armed !== selected.id) {
                        disarm(view);
                        view.armed = selected.id;
                        view.armTimer = setTimeout(() => {
                            disarm(view);
                            renderGarage();
                        }, ARM_MS);
                        renderGarage();
                        return;
                    }
                    disarm(view);
                    act(view, "buy", selected.id);
                });
                if (armed) action.classList.add("armed");
            }
        }
        if (action) {
            action.disabled = view.busy;
            info.appendChild(action);
        }
        info.appendChild(el("div", "status", view.note || (selected && !owns(selected.id) && selected.group !== "shop"
            ? (selected.hours || selected.bingos ? "Locked · " + requirement(selected) : "Locked") : "")));
        view.preview.appendChild(info);
    }

    function copyText(text) {
        if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
        return new Promise((resolve, reject) => {
            const area = el("textarea");
            area.value = text;
            area.style.cssText = "position:fixed;left:-9999px;top:0;";
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand("copy");
            area.remove();
            ok ? resolve() : reject(new Error("copy failed"));
        });
    }

    function refLink(code) {
        return (window.__nswsShareBase || location.origin + location.pathname) + "?ref=" + code;
    }

    function stopKeys(e) {
        e.stopPropagation();
    }

    function onRefKey(e) {
        if (e.key !== "Escape" && e.code !== "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closeReferrals();
    }

    function closeReferrals() {
        if (!ref) return;
        ref.overlay.remove();
        window.removeEventListener("keydown", onRefKey, true);
        ref = null;
    }

    function openReferrals() {
        if (ref) return;
        const overlay = el("div");
        overlay.id = "nsws-ref";
        const box = el("div", "box");
        box.appendChild(el("div", "checker"));
        const top = el("div", "top");
        top.append(el("h1", null, "Referrals"), button("✕", closeReferrals));
        box.appendChild(top);
        const body = el("div", "body");
        box.appendChild(body);
        overlay.appendChild(box);
        overlay.addEventListener("pointerdown", (e) => {
            if (e.target === overlay) closeReferrals();
        });
        for (const type of ["keydown", "keyup", "keypress"]) overlay.addEventListener(type, stopKeys);
        document.body.appendChild(overlay);
        window.addEventListener("keydown", onRefKey, true);
        ref = { overlay, body, draft: storageGet(PENDING_KEY) || "", note: "", noteKind: "", busy: false, copied: "", failed: null };
        renderRef();
        loadState().catch((err) => {
            if (!ref) return;
            ref.failed = err.status === 404 ? "Referrals aren't switched on yet." : "Couldn't reach the server.";
            renderRef();
        });
    }

    function tileEl(k, v) {
        const t = el("div", "tile");
        t.append(el("div", "k", k), el("div", "v", v));
        return t;
    }

    function renderRef() {
        if (!ref) return;
        const view = ref;
        const active = document.activeElement;
        const typing = active?.tagName === "INPUT" && view.body.contains(active);
        const caret = typing ? active.selectionStart : null;
        view.body.textContent = "";
        const grid = el("div", "grid");

        const mine = el("div", "card");
        mine.append(el("h2", null, "Your code"), el("p", "sub", "It's yours for good, so post your link anywhere: Discord, a video, your bio. Friends open the link, or type the code in here (Referrals on the main menu)."));
        mine.appendChild(el("div", "code", state?.code ?? (view.failed ? "—" : "…")));
        const copyRow = el("div", "row");
        const copy = (what, text) => copyText(text).then(() => {
            if (!ref) return;
            view.copied = what;
            renderRef();
        }).catch(() => {});
        const copyCode = button(view.copied === "code" ? "Copied!" : "Copy code", () => state && copy("code", state.code));
        const copyLink = button(view.copied === "link" ? "Copied!" : "Copy link", () => state && copy("link", refLink(state.code)));
        copyCode.disabled = copyLink.disabled = !state;
        copyRow.append(copyCode, copyLink);
        mine.appendChild(copyRow);
        if (view.failed && !state) mine.appendChild(el("p", "note bad", view.failed));
        grid.appendChild(mine);

        const theirs = el("div", "card");
        theirs.appendChild(el("h2", null, "Got a code from a friend?"));
        if (state?.referredBy) {
            theirs.appendChild(el("p", "sub", "Every profile can use one code."));
            theirs.appendChild(el("p", "note good", "You joined with " + state.referredBy.nickname + "'s code. The REFERRED role is yours."));
        } else {
            theirs.appendChild(el("p", "sub", "Type it in to give them a point. You get the REFERRED role."));
            const row = el("div", "row");
            const input = el("input");
            input.type = "text";
            input.maxLength = 12;
            input.placeholder = "e.g. K7QM3PXA";
            input.autocomplete = "off";
            input.spellcheck = false;
            input.value = view.draft;
            input.addEventListener("input", () => {
                view.draft = input.value;
            });
            const go = async () => {
                if (view.busy) return;
                view.busy = true;
                view.note = "Checking…";
                view.noteKind = "";
                renderRef();
                const result = await redeem(view.draft);
                if (!ref) return;
                view.busy = false;
                view.note = result.ok ? "" : result.text;
                view.noteKind = result.ok ? "good" : "bad";
                if (result.ok) {
                    storageSet(PENDING_KEY, null);
                    toast(result.text);
                }
                renderRef();
            };
            input.addEventListener("keydown", (e) => {
                if (e.key === "Enter") go();
            });
            const redeemButton = button("Use code", go);
            redeemButton.disabled = view.busy;
            row.append(input, redeemButton);
            theirs.appendChild(row);
            if (typing) {
                requestAnimationFrame(() => {
                    input.focus();
                    if (caret != null) input.setSelectionRange(caret, caret);
                });
            }
        }
        theirs.appendChild(el("p", "note " + view.noteKind, view.note));
        grid.appendChild(theirs);
        view.body.appendChild(grid);

        const tiles = el("div", "tiles");
        tiles.append(
            tileEl("Points to spend", state ? String(state.points) : "–"),
            tileEl("Friends referred", state ? String(state.referrals) : "–"),
            tileEl("Waiting for a first run", state ? String(state.pending) : "–"),
        );
        view.body.appendChild(tiles);

        const lower = el("div", "grid");
        const how = el("div", "card");
        how.appendChild(el("h2", null, "How it works"));
        const steps = el("ol");
        for (const step of [
            "Send a friend your link or code. It never changes.",
            "They open the link or type the code in (one code per profile).",
            "You get a point once they finish a run on any NSWS track, and we'll tell you when they do.",
            "Spend points on roles in Garage → Roles. Your role shows next to your name in the chat.",
            "Referring 5, 15 and 30 players unlocks free reward roles.",
        ]) steps.appendChild(el("li", null, step));
        how.appendChild(steps);
        lower.appendChild(how);

        const top = el("div", "card");
        top.appendChild(el("h2", null, "Top recruiters"));
        const rows = state?.top ?? [];
        if (!rows.length) {
            top.appendChild(el("div", "empty", state ? "Nobody yet. You could be first!" : "…"));
        } else {
            const listEl = el("div", "top5");
            rows.forEach((r, i) => {
                const row = el("div");
                row.append(el("span", null, String(i + 1)), el("span", null, r.nickname), el("span", null, String(r.referrals)));
                listEl.appendChild(row);
            });
            top.appendChild(listEl);
        }
        lower.appendChild(top);
        view.body.appendChild(lower);
    }

    if (!document.getElementById("nsws-tags-style")) {
        const style = el("style");
        style.id = "nsws-tags-style";
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    window.__nswsTags = {
        catalog: TAGS.map((t) => ({ ...t })),
        chip,
        mountGarage,
        openReferrals,
        refresh: () => loadState(),
        // For other modules whose own requests answer with the account state (mod/nsws_bingo.js).
        api,
        profileToken,
        apply: setState,
        state: () => state,
        refLink: () => (state?.code ? refLink(state.code) : null),
        toast,
    };

    start();
})();
