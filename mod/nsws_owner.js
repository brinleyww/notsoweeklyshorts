// Race Control: the owner's site traffic dashboard. Loaded by nsws_traffic.js only after
// the profile's token matches the owner hash; the Worker checks the token again.
(function () {
    if (window.__nswsOwnerPanel) return;

    const ACCENT = "#b3c1ff";
    const GOOD = "#3ddc84";
    const GOLD = "#ffc94a";
    const STATE_COLORS = { menu: "#3987e5", race: "#d95926", editor: "#199e70", watch: "#c98500", garage: "#d55181", away: "#7c8597" };
    const STATE_LABELS = { menu: "In menus", race: "Racing", editor: "In the editor", watch: "Watching replays", garage: "In the garage", away: "Away (tab hidden)" };
    const RANGES = [["day", "24H"], ["3d", "3D"], ["week", "7D"], ["month", "30D"], ["all", "All"]];
    const TABS = [["overview", "Overview"], ["live", "Live"], ["drivers", "Drivers"], ["tracks", "Tracks"], ["audience", "Audience"], ["anticheat", "Anti-cheat"], ["announce", "Announce"], ["tags", "Roles"], ["bans", "Bans"], ["subs", "Submissions"], ["economy", "Economy"], ["feedback", "Feedback"]];
    const SUB_FILTERS = [["new", "New"], ["planned", "Planned"], ["rejected", "Rejected"], ["all", "All"]];
    const SUB_MODES = { normal: "Normal", rocket: "Rocket League", royale: "Royale" };
    // Maps in a week, for the map number picker.
    const PLAN_MAPS = 5;
    const SUB_TRACKS_KEPT = 12;
    // Add all rejected tracks goes to this club (https://notweeklyshorts.github.io/?club=7NUE4M).
    const REJECT_CLUB = "7NUE4M";
    const REJECT_CAMPAIGN = "Rejected tracks";
    const SUB_EMPTY = {
        new: "No new submissions. Players send tracks with Submit to Weekly Shorts in the track editor.",
        planned: "Nothing planned yet.",
        rejected: "Nothing rejected.",
        all: "Nobody has sent a track yet.",
    };
    const BAN_TIMES = [[1, "1 day"], [7, "7 days"], [30, "30 days"], [0, "For good"]];
    const DRIVER_SORTS = {
        runtime: ["Most time on the site", "combined runtime across all their visits"],
        driving: ["Most time driving", "time racing with the game in focus"],
        opens: ["Most visits", "how many times they opened the site"],
        attempts: ["Most races", "races started, restarts included"],
        finishes: ["Most finishes", "races finished"],
        lastSeen: ["Seen most recently", "when their latest visit started"],
    };
    const ANN_SHOW = [[6, "6s"], [10, "10s"], [15, "15s"], [30, "30s"]];
    const ANN_REACH = [[5, "Online now"], [60, "+ next hour"], [1440, "+ next day"]];
    const ANN_MAX = 160;
    const POLL_MAX = 10;
    const POLL_TEXT = 40;
    // Every request costs the Worker reads on Cloudflare's free plan, so Race Control never refreshes by
    // itself: each tab shows what this browser last fetched until Refresh is pressed.
    const CACHE_KEY = "_nswsRaceControl";
    // How long the runtime odometer keeps counting on from the last numbers before it waits for a Refresh.
    const ODO_GUESS_S = 120;
    const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const REASONS = {
        "no-finish": "Doesn't cross the finish on its time",
        "not-uploaded-here": "Uploaded outside this site",
        "no-recording": "Recording missing",
        "unreadable": "Recording unreadable",
        "bad-time": "Impossible time",
        "owner-hidden": "You hid it (lobby PB review)",
        "owner-picked": "You hid it",
        "macro-speed": "Macro: presses faster than a finger",
        "macro-click": "Macro: clicks faster than a finger",
        "macro-hold": "Macro: presses too short for a finger",
        "macro-metronome": "Macro: machine-perfect timing",
        "macro-replay": "Macro: repeated an attempt to the ms",
        "macro-script": "Macro: keys sent by a script",
    };
    // Tripwires (PROXY.md): what a player's page, or the server at upload, saw. Listed in this order.
    const TRIPS = {
        tas: "TAS tool on the page",
        code: "Outside code reaching into the game",
        natives: "Browser functions replaced",
        ext: "Extension script on the page",
        files: "Game files differ from the site's",
        host: "Page not loaded from the site",
        late: "Run picked up part-way in (savestate)",
        rewind: "Race clock went back (savestate loaded)",
        skip: "Race clock jumped ahead",
        paused: "Race clock ran while paused",
        slow: "Race clock slower than real time",
        fast: "Race clock faster than real time",
        nokeys: "Inputs with no key presses behind them",
        offsite: "Uploaded with no site tab open",
        nobeat: "Uploaded from a tab that never reached the server (an ad blocker looks the same)",
        quick: "Run longer than the site had been open",
    };
    const TRIP_ORDER = Object.keys(TRIPS);
    const BAD = "#ff6b6b";
    // From the top 40 runs on 11 boards (PROXY.md "Check run"): one of ~400 ordinary runs set one off, every TAS or AI run did.
    const FLAG_FAST_PRESS_MS = 10;
    const FLAG_FAST_PRESSES = 3;
    const FLAG_KEYS_PER_SECOND = 15;
    const FLAG_SAME_LENGTH_SHARE = 0.4;
    const FLAG_MIN_PRESSES = 20;
    const FLAG_BURST_PRESSES = 20;
    const FLAG_BURST_RATIO = 2;
    const FINDER_PAGE = 25;
    const COMPARE_SHOWN = 6;
    const COMPARE_MAX_WIDTH = 16000;
    const SAME_INPUTS_FLAG = 10;

    const CSS = `
#nrc-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.75);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}
#nrc-overlay *{box-sizing:border-box;}
.nrc-panel{position:relative;width:min(1200px,96vw);height:min(880px,94vh);background:var(--surface-color);color:var(--text-color);display:flex;flex-direction:column;overflow:hidden;clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%);}
.nrc-checker{height:8px;flex-shrink:0;background:repeating-conic-gradient(#fff 0 25%,#112052 0 50%) 0 0/8px 8px;opacity:.85;}
.nrc-head{display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding:14px 24px 12px;background:var(--surface-secondary-color);border-bottom:1px solid rgba(255,255,255,.08);flex-shrink:0;}
.nrc-title{display:flex;align-items:baseline;gap:12px;margin-right:auto;}
.nrc-title h1{margin:0;font-size:34px;font-weight:400;color:${ACCENT};text-shadow:0 2px 0 #112052;}
.nrc-tag{font-size:12px;padding:3px 10px;background:${GOLD};color:#1b1f3a;clip-path:polygon(5px 0,100% 0,calc(100% - 5px) 100%,0 100%);letter-spacing:1px;}
.nrc-live{display:flex;align-items:center;gap:8px;font-size:16px;padding:6px 14px;background:var(--surface-tertiary-color);clip-path:polygon(6px 0,100% 0,calc(100% - 6px) 100%,0 100%);}
.nrc-dot{width:10px;height:10px;border-radius:50%;background:${GOOD};box-shadow:0 0 0 0 rgba(61,220,132,.6);animation:nrc-pulse 1.6s infinite;}
.nrc-dot.off{background:#5d6a7c;animation:none;}
@keyframes nrc-pulse{0%{box-shadow:0 0 0 0 rgba(61,220,132,.55);}70%{box-shadow:0 0 0 9px rgba(61,220,132,0);}100%{box-shadow:0 0 0 0 rgba(61,220,132,0);}}
.nrc-chips{display:flex;gap:6px;}
.nrc-chip.button{font-size:18px;padding:7px 16px;}
.nrc-chip.button.on{background:var(--button-hover-color);box-shadow:inset 0 -3px 0 ${ACCENT};}
.nrc-refresh{display:flex;align-items:center;gap:10px;font-size:13px;color:rgba(255,255,255,.5);}
.nrc-refresh .button{font-size:18px;padding:7px 16px;}
.nrc-close.button{font-size:22px;padding:6px 16px;}
.nrc-tabs{display:flex;gap:6px;padding:10px 24px 0;background:var(--surface-secondary-color);flex-shrink:0;overflow-x:auto;}
.nrc-tab.button{font-size:20px;padding:9px 22px;background:var(--surface-tertiary-color);}
.nrc-tab.button.on{background:var(--surface-color);color:${ACCENT};}
.nrc-body{flex:1;overflow-y:auto;padding:20px 24px 28px;scrollbar-color:#7272c2 #223;}
.nrc-status{padding:60px 0;text-align:center;font-size:22px;color:rgba(255,255,255,.6);}
.nrc-status .button{margin-top:18px;font-size:20px;}
.nrc-hero{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:14px;margin-bottom:14px;}
.nrc-card{background:var(--surface-secondary-color);padding:16px 18px;clip-path:polygon(0 0,100% 0,calc(100% - 10px) 100%,0 100%);min-width:0;}
.nrc-card h2{margin:0 0 4px;font-size:20px;font-weight:400;display:flex;align-items:center;gap:10px;}
.nrc-card h2 img{width:22px;height:22px;}
.nrc-sub{font-size:13px;color:rgba(255,255,255,.55);margin:0 0 12px;line-height:1.35;}
.nrc-odo{font-size:clamp(34px,5vw,56px);color:${ACCENT};letter-spacing:1px;margin:6px 0 8px;white-space:nowrap;font-variant-numeric:tabular-nums;text-shadow:0 3px 0 #112052;}
.nrc-odo small{font-size:.5em;color:rgba(179,193,255,.7);margin:0 6px 0 2px;}
.nrc-rate{font-size:15px;color:rgba(255,255,255,.75);}
.nrc-rate b{color:${GOOD};font-weight:400;}
.nrc-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;margin-bottom:14px;}
.nrc-tile{background:var(--button-color);padding:12px 16px 12px 18px;clip-path:polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%);position:relative;min-width:0;}
.nrc-tile::before{content:"";position:absolute;left:8px;right:0;top:0;height:3px;background:${ACCENT};opacity:.55;}
.nrc-tile .k{font-size:13px;color:rgba(255,255,255,.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nrc-tile .v{font-size:28px;margin-top:6px;white-space:nowrap;font-variant-numeric:tabular-nums;}
.nrc-tile .d{font-size:12px;color:rgba(255,255,255,.5);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nrc-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:14px;margin-bottom:14px;}
.nrc-charthead{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap;}
.nrc-charthead>div:first-child{margin-right:auto;}
.nrc-big{font-size:26px;color:${ACCENT};margin:2px 0 10px;font-variant-numeric:tabular-nums;}
.nrc-toggle{display:flex;gap:4px;}
.nrc-toggle .button{font-size:13px;padding:5px 11px;background:var(--surface-tertiary-color);}
.nrc-toggle .button.on{background:var(--button-hover-color);box-shadow:inset 0 -2px 0 ${ACCENT};}
.nrc-chart{position:relative;width:100%;height:220px;background:var(--surface-tertiary-color);}
.nrc-chart svg{display:block;width:100%;height:100%;}
.nrc-chart text{font-size:11px;fill:rgba(255,255,255,.5);font-style:italic;}
.nrc-tip{position:fixed;z-index:10002;pointer-events:none;background:#0d1533;color:#fff;border:1px solid rgba(179,193,255,.35);padding:8px 11px;font-size:13px;line-height:1.4;white-space:nowrap;display:none;box-shadow:0 8px 20px rgba(0,0,0,.45);}
.nrc-tip b{color:${ACCENT};font-weight:400;font-size:15px;}
.nrc-heat{display:grid;grid-template-columns:38px repeat(24,minmax(0,1fr));gap:2px;}
.nrc-heat .c{aspect-ratio:1;min-height:10px;background:var(--surface-tertiary-color);}
.nrc-heat .l{font-size:11px;color:rgba(255,255,255,.5);display:flex;align-items:center;}
.nrc-heat .hl{font-size:10px;color:rgba(255,255,255,.45);text-align:center;}
.nrc-legend{display:flex;align-items:center;gap:8px;font-size:11px;color:rgba(255,255,255,.5);margin-top:8px;}
.nrc-legend .ramp{width:120px;height:8px;background:linear-gradient(90deg,#192042,${ACCENT});}
.nrc-podium{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;}
.nrc-rec{background:var(--surface-tertiary-color);padding:12px 14px;border-left:3px solid ${GOLD};}
.nrc-rec .k{font-size:12px;color:${GOLD};letter-spacing:.5px;}
.nrc-rec .v{font-size:24px;margin:6px 0 4px;}
.nrc-rec .d{font-size:12px;color:rgba(255,255,255,.55);}
.nrc-table{width:100%;border-collapse:collapse;font-size:15px;}
.nrc-table th{font-size:12px;font-weight:400;color:rgba(255,255,255,.5);text-align:left;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.08);white-space:nowrap;}
.nrc-table td{padding:8px;border-bottom:1px solid rgba(255,255,255,.05);white-space:nowrap;font-variant-numeric:tabular-nums;}
.nrc-table tr:hover td{background:rgba(255,255,255,.03);}
.nrc-table .num{text-align:right;}
.nrc-table td.wrap{white-space:normal;min-width:220px;}
.nrc-sort{margin:0;padding:4px 0;border:0;background:none;color:inherit;font:inherit;white-space:nowrap;cursor:pointer;}
.nrc-sort:hover{color:#fff;}
.nrc-sort.on{color:${ACCENT};}
.nrc-sort::after{content:"";display:inline-block;margin-left:5px;vertical-align:middle;border:4px solid transparent;border-bottom:0;border-top-color:currentColor;opacity:.35;}
.nrc-sort.on::after{opacity:1;}
.nrc-table .name{max-width:260px;overflow:hidden;text-overflow:ellipsis;}
.nrc-table .rank{color:rgba(255,255,255,.45);width:32px;}
.nrc-table .p1 .rank{color:${GOLD};}.nrc-table .p2 .rank{color:#d7dce8;}.nrc-table .p3 .rank{color:#e0a36b;}
.nrc-scroll{overflow-x:auto;}
.nrc-flag{width:22px;height:15px;object-fit:cover;vertical-align:-2px;margin-right:8px;box-shadow:0 0 0 1px rgba(255,255,255,.12);}
.nrc-bars{display:flex;flex-direction:column;gap:9px;}
.nrc-bar{display:grid;grid-template-columns:minmax(90px,170px) 1fr auto;align-items:center;gap:10px;font-size:14px;}
.nrc-bar .lab{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.nrc-bar .track{height:12px;background:var(--surface-tertiary-color);position:relative;}
.nrc-bar .fill{position:absolute;left:0;top:0;bottom:0;background:${ACCENT};border-radius:0 4px 4px 0;min-width:2px;}
.nrc-bar .val{font-size:13px;color:rgba(255,255,255,.7);white-space:nowrap;font-variant-numeric:tabular-nums;}
.nrc-stack{display:flex;height:22px;gap:2px;margin:10px 0 12px;background:var(--surface-tertiary-color);}
.nrc-stack>div{height:100%;min-width:3px;}
.nrc-keys{display:flex;flex-wrap:wrap;gap:8px 18px;font-size:13px;}
.nrc-keys span{display:inline-flex;align-items:center;gap:7px;}
.nrc-keys i{display:inline-block;width:12px;height:12px;border-radius:2px;}
.nrc-pill{display:inline-block;font-size:12px;padding:3px 9px;color:#fff;clip-path:polygon(4px 0,100% 0,calc(100% - 4px) 100%,0 100%);}
.nrc-alert{background:rgba(217,89,38,.2);border-left:3px solid #d95926;padding:10px 14px;margin-bottom:14px;font-size:15px;color:#fff;}
.nrc-empty{padding:26px 0;text-align:center;color:rgba(255,255,255,.45);font-size:15px;}
.nrc-foot{font-size:12px;color:rgba(255,255,255,.4);margin-top:16px;line-height:1.5;}
.nrc-compose{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:14px;margin-bottom:14px;align-items:start;}
.nrc-field{margin-bottom:14px;}
.nrc-field>label{display:flex;justify-content:space-between;font-size:13px;color:rgba(255,255,255,.6);margin-bottom:7px;}
.nrc-field textarea{display:block;width:100%;height:96px;resize:none;margin:0;padding:10px 16px;border:none;outline:none;clip-path:polygon(0 0,100% 0,calc(100% - 8px) 100%,0 100%);background:var(--surface-tertiary-color);color:var(--text-color);font-size:20px;line-height:1.25;}
.nrc-field textarea::placeholder{color:var(--text-color);opacity:.25;}
.nrc-send{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;}
.nrc-send .button{font-size:20px;padding:8px 20px;}
.nrc-send .button.go{background:#3987e5;}
.nrc-send .button.armed,.nrc-card>.button.armed{color:${GOLD};box-shadow:inset 0 -3px 0 ${GOLD};}
.nrc-annline{position:relative;font-size:20px;line-height:1.35;padding:10px 16px 10px 28px;background:var(--surface-tertiary-color);overflow-wrap:anywhere;font-family:var(--nsws-chat-text,ForcedSquare,Arial),sans-serif;font-style:var(--nsws-chat-font-style,italic);}
.nrc-annline::before{content:"";position:absolute;left:13px;top:10px;bottom:10px;width:4px;border-radius:2px;background:var(--c);opacity:.8;}
.nrc-annline b{color:var(--c);font-weight:var(--nsws-chat-name-weight,bold);}
@media (max-width:720px){.nrc-compose{grid-template-columns:1fr;}}
.nrc-find{display:flex;gap:8px;}
.nrc-find input{flex:1;min-width:0;margin:0;padding:8px 14px;border:none;outline:none;clip-path:polygon(0 0,100% 0,calc(100% - 8px) 100%,0 100%);background:var(--surface-tertiary-color);color:var(--text-color);font-size:20px;user-select:text;}
.nrc-find input.small{flex:0 0 110px;}
.nrc-find select{flex:1;min-width:0;margin:0;padding:8px 14px;border:none;outline:none;background:var(--surface-tertiary-color);color:var(--text-color);font-size:18px;}
#nrc-check{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.75);}
#nrc-check *{box-sizing:border-box;}
.nrc-sheet{width:min(880px,96vw);max-height:94vh;overflow-y:auto;padding:18px 20px;background:var(--surface-color);color:var(--text-color);}
.nrc-sheet h1{margin:0;font-size:28px;font-weight:normal;overflow-wrap:anywhere;}
.nrc-smell{padding:6px 12px;margin-bottom:4px;font-size:15px;background:var(--surface-secondary-color);border-left:4px solid var(--c);}
.nrc-trip{margin:0 0 12px;}
.nrc-trip h3{margin:0 0 4px;font-size:16px;font-weight:normal;}
.nrc-trip pre{margin:0;padding:8px 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:1.45;background:var(--surface-tertiary-color);}
.nrc-trip.served{opacity:.5;}
.nrc-compare{margin-top:14px;}
.nrc-compare canvas{display:block;margin-bottom:8px;background:var(--surface-tertiary-color);}
.nrc-compare .lanes{overflow-x:auto;margin-top:10px;}
.nrc-compare .lane-name{font-size:12px;color:rgba(255,255,255,.6);margin-bottom:2px;white-space:nowrap;}
.nrc-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;}
.nrc-acts .button{font-size:18px;padding:6px 16px;}
.nrc-opts{display:flex;flex-direction:column;gap:6px;}
.nrc-opts .button{font-size:16px;padding:6px 14px;}
.nrc-annline .nrc-bars{margin-top:10px;font-style:normal;}
.nrc-table .poll,.nrc-table .tabs{margin-left:8px;font-size:12px;color:rgba(255,255,255,.5);}
.nrc-table tr.pick{cursor:pointer;}
.nrc-table tr.sel td{background:rgba(179,193,255,.1);}
.nrc-table tr.nrc-subdetail td,.nrc-table tr.nrc-subdetail:hover td{white-space:normal;padding:2px 0 16px;background:none;font-variant-numeric:normal;}
.nrc-subbox{position:sticky;left:0;}
.nrc-plan .nrc-toggle{flex-wrap:wrap;margin-top:10px;}
.nrc-plan .nrc-toggle .button{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nrc-plan .nrc-toggle .button.taken{color:rgba(255,255,255,.6);}
.nrc-plan .nrc-toggle .button:disabled{opacity:.5;pointer-events:none;}
.nrc-planlab{font-size:15px;color:rgba(255,255,255,.55);}
.nrc-planinfo{display:block;margin-top:8px;font-size:13px;color:rgba(255,255,255,.55);line-height:1.35;align-self:center;}
.nrc-acts .nrc-planinfo{margin-top:0;}
.nrc-acts .nrc-planlab{align-self:center;font-size:13px;}
.nrc-weeks{flex-wrap:wrap;}
.nrc-acts .nrc-weeks .button{font-size:13px;padding:5px 11px;}
.nrc-weeks .button:disabled{opacity:.5;pointer-events:none;}
.nrc-acts .button.armed.del{color:${BAD};}
.nrc-plan .nrc-acts .button.armed{color:${GOLD};box-shadow:inset 0 -3px 0 ${GOLD};}
.nrc-pollacts{display:flex;gap:8px;flex-wrap:wrap;}
.nrc-pollacts .button{font-size:18px;}
.nrc-find .button{margin:0;font-size:18px;padding:7px 16px;}
.nrc-who{margin:14px 0 0;}
.nrc-who h3{margin:0 0 4px;font-size:24px;font-weight:400;color:${ACCENT};}
.nrc-who .line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0;font-size:15px;color:rgba(255,255,255,.75);}
.nrc-who .nsws-tag{font-size:15px;}
.nrc-grants{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 14px;}
.nrc-grant.button{display:flex;align-items:center;gap:8px;margin:0;font-size:14px;padding:6px 10px;background:var(--surface-tertiary-color);opacity:.6;}
.nrc-grant.button.on{opacity:1;background:var(--button-hover-color);box-shadow:inset 0 -3px 0 ${GOOD};}
.nrc-grant.button .nsws-tag{font-size:15px;}
.nrc-hits{margin:6px 0 0;max-height:360px;overflow-y:auto;background:var(--surface-tertiary-color);}
.nrc-hits:empty{display:none;}
.nrc-hit{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:8px 12px;border:0;background:transparent;color:var(--text-color);font:inherit;font-size:18px;text-align:left;cursor:pointer;}
.nrc-hit:hover,.nrc-hit.sel{background:var(--button-hover-color);}
.nrc-hit .who{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.nrc-hit mark{background:none;color:${GOLD};}
.nrc-hit .alt{flex-shrink:0;font-size:13px;color:rgba(255,255,255,.5);}
.nrc-hit .chips{display:flex;gap:4px;margin-left:auto;flex-shrink:0;}
.nrc-hit .nsws-tag{font-size:13px;}
.nrc-subnote{margin:0 0 12px;padding:10px 14px;background:var(--surface-tertiary-color);font-size:16px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere;}
.nrc-talk{margin:14px 0 0;max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;}
.nrc-talk>div{max-width:80%;padding:8px 12px;background:var(--surface-tertiary-color);font-size:16px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere;}
.nrc-talk>div.me{align-self:flex-end;box-shadow:inset -3px 0 0 ${ACCENT};}
.nrc-talk>div.them{align-self:flex-start;box-shadow:inset 3px 0 0 ${GOLD};}
.nrc-talk b{display:block;margin-bottom:3px;font-size:12px;font-weight:400;color:rgba(255,255,255,.55);}
.nrc-reply{margin-left:8px;color:${GOLD};}
.nrc-subnote b{display:block;margin-bottom:4px;font-size:13px;font-weight:400;color:rgba(255,255,255,.55);}
.nrc-acts .button.armed{color:${BAD};box-shadow:inset 0 -3px 0 ${BAD};}
.nrc-acts .button:disabled,.nrc-find .button:disabled{opacity:.5;pointer-events:none;}
.nrc-hits .none{padding:10px 12px;font-size:14px;color:rgba(255,255,255,.5);}
@media (max-width:720px){.nrc-hero{grid-template-columns:1fr;}.nrc-close.button{position:absolute;right:18px;top:20px;}.nrc-title{margin-right:64px;}.nrc-bar{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;}.nrc-bar .track{grid-column:1/-1;order:3;}.nrc-head{padding:10px 14px;}.nrc-tabs{padding:8px 14px 0;}.nrc-body{padding:14px;}.nrc-title h1{font-size:26px;}.nrc-chip.button{font-size:15px;padding:6px 11px;}}
`;

    const regionNames = (() => {
        try {
            return new Intl.DisplayNames(["en"], { type: "region" });
        } catch {
            return null;
        }
    })();
    const countryName = (code) => {
        if (!code || code === "?") return "Unknown";
        try {
            return regionNames?.of(code) || code;
        } catch {
            return code;
        }
    };
    const nf = new Intl.NumberFormat("en-US");
    const num = (n) => nf.format(Math.round(n || 0));
    const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) + "%" : "–");

    function duration(seconds) {
        const s = Math.max(0, Math.round(seconds || 0));
        if (s < 60) return s + "s";
        const m = Math.floor(s / 60);
        if (m < 60) return m + "m " + String(s % 60).padStart(2, "0") + "s";
        const h = Math.floor(m / 60);
        if (h < 48) return h + "h " + String(m % 60).padStart(2, "0") + "m";
        const d = Math.floor(h / 24);
        return d + "d " + (h % 24) + "h";
    }

    function hours(seconds) {
        const h = (seconds || 0) / 3600;
        return h >= 100 ? num(h) + "h" : h >= 1 ? h.toFixed(1) + "h" : duration(seconds);
    }

    function el(tag, className, text) {
        const e = document.createElement(tag);
        if (className) e.className = className;
        if (text != null) e.textContent = text;
        return e;
    }

    function flag(code) {
        const img = el("img", "nrc-flag");
        img.alt = "";
        img.src = code && code !== "?" ? "images/countries/" + code.toLowerCase() + ".svg" : "images/blank_flag.svg";
        img.onerror = () => {
            img.onerror = null;
            img.src = "images/blank_flag.svg";
        };
        return img;
    }

    function trackName(id) {
        if (!id) return "Unknown track";
        for (const w of window.__nswsWeeks || []) {
            const tracks = window.__nswsTracksForWeek ? window.__nswsTracksForWeek(w.week) : w.tracks || [];
            const t = tracks.find((x) => x.id === id || x.contentId === id);
            if (t) return "Week " + w.week + " · " + t.name;
        }
        try {
            const name = window.__bw_getTrackName?.(id);
            if (name) return name;
        } catch {}
        return "Track " + id.slice(0, 8) + "…";
    }

    const fmt = {
        time: (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        dayTime: (ms) => new Date(ms).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }),
        date: (ms) => new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" }),
        dateTime: (ms) => new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
        fullDate: (ms) => new Date(ms).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" }),
    };

    function stepLabels(step) {
        const end = (ms) => ms + step * 1000;
        if (step < 3600) {
            return { tick: fmt.time, tip: (ms) => fmt.dayTime(ms) + " – " + fmt.time(end(ms)), upTo: (ms) => fmt.dayTime(end(ms)) };
        }
        if (step < 86400) {
            return {
                tick: step === 3600 ? fmt.dayTime : fmt.date,
                tip: (ms) => fmt.dateTime(ms) + " – " + fmt.time(end(ms)),
                upTo: (ms) => fmt.dateTime(end(ms)),
            };
        }
        const day = (ms) => new Date(ms).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" });
        return { tick: fmt.date, tip: day, upTo: (ms) => "end of " + day(ms) };
    }

    function niceMax(v) {
        if (!(v > 0)) return 1;
        const p = Math.pow(10, Math.floor(Math.log10(v)));
        for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
        return 10 * p;
    }

    // Seconds scale nicely only in whole minutes and hours.
    function niceTimeMax(v) {
        if (!(v > 0)) return 60;
        for (const unit of [60, 3600, 86400]) {
            if (v <= unit * 60 || unit === 86400) return niceMax(v / unit) * unit;
        }
        return v;
    }

    const tip = el("div", "nrc-tip");

    function showTip(html, x, y) {
        tip.innerHTML = html;
        tip.style.display = "block";
        const r = tip.getBoundingClientRect();
        let left = x + 14;
        let top = y - r.height - 12;
        if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
        if (top < 8) top = y + 16;
        tip.style.left = left + "px";
        tip.style.top = top + "px";
    }
    const hideTip = () => {
        tip.style.display = "none";
    };
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    const SVG = "http://www.w3.org/2000/svg";
    function svgEl(tag, attrs) {
        const e = document.createElementNS(SVG, tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        return e;
    }

    // points: [{t (ms), v}]. kind: "area" or "bars". isTime: values are seconds.
    function drawChart(box, points, opts) {
        box.textContent = "";
        const W = Math.max(280, box.clientWidth);
        const H = box.clientHeight || 220;
        const pad = { l: 58, r: 14, t: 14, b: 26 };
        const pw = W - pad.l - pad.r;
        const ph = H - pad.t - pad.b;
        const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" });
        box.appendChild(svg);
        const n = points.length;
        if (!n) return;
        const maxV = Math.max(...points.map((p) => p.v));
        const top = opts.isTime ? niceTimeMax(maxV) : niceMax(Math.max(maxV, opts.minMax || 0));
        const yOf = (v) => pad.t + ph - (v / top) * ph;
        const valueText = opts.isTime ? (v) => (top >= 7200 ? hours(v) : duration(v)) : (v) => num(v);

        for (let i = 0; i <= 4; i++) {
            const v = (top * i) / 4;
            const y = yOf(v);
            svg.appendChild(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: y, y2: y, stroke: "rgba(255,255,255," + (i ? 0.07 : 0.18) + ")", "stroke-width": 1 }));
            const label = svgEl("text", { x: pad.l - 8, y: y + 4, "text-anchor": "end" });
            label.textContent = opts.isTime ? (top >= 7200 ? hours(v) : duration(v)) : num(v);
            svg.appendChild(label);
        }

        const slot = pw / n;
        const xOf = opts.kind === "bars" ? (i) => pad.l + slot * i + slot / 2 : (i) => pad.l + (n === 1 ? pw / 2 : (pw * i) / (n - 1));
        const ticks = Math.min(n, Math.max(2, Math.floor(pw / 110)));
        for (let k = 0; k < ticks; k++) {
            const i = ticks === 1 ? 0 : Math.round((k * (n - 1)) / (ticks - 1));
            const label = svgEl("text", { x: xOf(i), y: H - 8, "text-anchor": k === 0 ? "start" : k === ticks - 1 ? "end" : "middle" });
            label.textContent = opts.labels.tick(points[i].t);
            svg.appendChild(label);
        }

        if (opts.kind === "bars") {
            const bw = Math.max(1, slot - 2);
            const r = Math.min(4, bw / 2);
            points.forEach((p, i) => {
                if (!(p.v > 0)) return;
                const h = Math.max(1.5, (p.v / top) * ph);
                const x = xOf(i) - bw / 2;
                const y = pad.t + ph - h;
                const rr = Math.min(r, h);
                svg.appendChild(svgEl("path", {
                    d: `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + bw - rr}Q${x + bw},${y} ${x + bw},${y + rr}V${y + h}Z`,
                    fill: ACCENT,
                    opacity: 0.85,
                }));
            });
        } else {
            const gradId = "nrc-grad-" + Math.random().toString(36).slice(2);
            const defs = svgEl("defs", {});
            const grad = svgEl("linearGradient", { id: gradId, x1: 0, x2: 0, y1: 0, y2: 1 });
            grad.appendChild(svgEl("stop", { offset: "0", "stop-color": ACCENT, "stop-opacity": 0.35 }));
            grad.appendChild(svgEl("stop", { offset: "1", "stop-color": ACCENT, "stop-opacity": 0.02 }));
            defs.appendChild(grad);
            svg.appendChild(defs);
            const line = points.map((p, i) => (i ? "L" : "M") + xOf(i).toFixed(1) + "," + yOf(p.v).toFixed(1)).join("");
            svg.appendChild(svgEl("path", { d: line + `L${xOf(n - 1)},${pad.t + ph}L${xOf(0)},${pad.t + ph}Z`, fill: `url(#${gradId})` }));
            svg.appendChild(svgEl("path", { d: line, fill: "none", stroke: ACCENT, "stroke-width": 2, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" }));
        }

        const cross = svgEl("line", { y1: pad.t, y2: pad.t + ph, stroke: "rgba(255,255,255,.35)", "stroke-width": 1, visibility: "hidden" });
        const dot = svgEl("circle", { r: 5, fill: ACCENT, stroke: "#192042", "stroke-width": 2, visibility: "hidden" });
        svg.appendChild(cross);
        svg.appendChild(dot);
        const hit = svgEl("rect", { x: pad.l, y: 0, width: pw, height: H, fill: "transparent" });
        svg.appendChild(hit);
        const move = (e) => {
            const rect = svg.getBoundingClientRect();
            const x = ((e.clientX - rect.left) / rect.width) * W;
            const i = opts.kind === "bars"
                ? Math.floor((x - pad.l) / slot)
                : Math.round(((x - pad.l) / pw) * (n - 1));
            const idx = Math.max(0, Math.min(n - 1, i));
            const p = points[idx];
            const cx = xOf(idx);
            cross.setAttribute("x1", cx);
            cross.setAttribute("x2", cx);
            cross.setAttribute("visibility", "visible");
            dot.setAttribute("cx", cx);
            dot.setAttribute("cy", yOf(p.v));
            dot.setAttribute("visibility", "visible");
            showTip(`${esc(opts.labels.tip(p.t))}<br><b>${esc(valueText(p.v))}</b> ${esc(opts.unit || "")}`, e.clientX, e.clientY);
        };
        hit.addEventListener("pointermove", move);
        hit.addEventListener("pointerdown", move);
        hit.addEventListener("pointerleave", () => {
            cross.setAttribute("visibility", "hidden");
            dot.setAttribute("visibility", "hidden");
            hideTip();
        });
    }

    function tile(key, value, detail) {
        const t = el("div", "nrc-tile");
        t.appendChild(el("div", "k", key));
        t.appendChild(el("div", "v", value));
        if (detail) t.appendChild(el("div", "d", detail));
        return t;
    }

    function card(title, icon, sub) {
        const c = el("div", "nrc-card");
        const h = el("h2");
        if (icon) {
            const img = el("img");
            img.src = "images/" + icon + ".svg";
            img.alt = "";
            h.appendChild(img);
        }
        h.appendChild(document.createTextNode(title));
        c.appendChild(h);
        if (sub) c.appendChild(el("p", "nrc-sub", sub));
        return c;
    }

    function toggle(options, current, onPick) {
        const wrap = el("div", "nrc-toggle");
        for (const [key, label] of options) {
            const b = el("button", "button" + (key === current ? " on" : ""), label);
            b.addEventListener("click", () => {
                for (const other of wrap.children) other.classList.remove("on");
                b.classList.add("on");
                onPick(key);
            });
            wrap.appendChild(b);
        }
        return wrap;
    }

    function barList(rows, label, value, max) {
        const list = el("div", "nrc-bars");
        if (!rows.length) {
            list.appendChild(el("div", "nrc-empty", "Nothing yet"));
            return list;
        }
        const top = max ?? Math.max(...rows.map(value));
        for (const row of rows) {
            const r = el("div", "nrc-bar");
            const lab = el("div", "lab");
            label(row, lab);
            const track = el("div", "track");
            const fill = el("div", "fill");
            fill.style.width = (top > 0 ? (value(row) / top) * 100 : 0) + "%";
            track.appendChild(fill);
            r.appendChild(lab);
            r.appendChild(track);
            r.appendChild(el("div", "val", num(row.opens) + " opens · " + hours(row.runtime)));
            list.appendChild(r);
        }
        return list;
    }

    function table(headers, rows, sort) {
        const wrap = el("div", "nrc-scroll");
        const t = el("table", "nrc-table");
        const thead = el("thead");
        const hr = el("tr");
        for (const [text, cls, sortKey] of headers) {
            const th = el("th", cls || "", sortKey ? null : text);
            if (sortKey) {
                const on = sortKey === sort.key;
                const b = el("button", "nrc-sort" + (on ? " on" : ""), text);
                b.addEventListener("click", () => sort.pick(sortKey));
                th.appendChild(b);
                if (on) th.setAttribute("aria-sort", "descending");
            }
            hr.appendChild(th);
        }
        thead.appendChild(hr);
        t.appendChild(thead);
        const tbody = el("tbody");
        rows.forEach((cells, i) => {
            const tr = el("tr", i < 3 ? "p" + (i + 1) : "");
            cells.forEach((cell, j) => {
                const td = el("td", headers[j][1] || "");
                if (cell instanceof Node) td.appendChild(cell);
                else td.textContent = cell;
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });
        t.appendChild(tbody);
        wrap.appendChild(t);
        return wrap;
    }

    function withFlag(code, text) {
        const span = el("span");
        span.appendChild(flag(code));
        span.appendChild(document.createTextNode(text));
        return span;
    }

    const ui = {
        overlay: null,
        body: null,
        liveText: null,
        liveDot: null,
        range: "day",
        tab: "overview",
        stats: null,
        live: null,
        liveAt: 0,
        liveClockOffset: 0,
        error: null,
        // cache key -> when its data was fetched
        fetchedAt: {},
        refreshBtn: null,
        updatedText: null,
        raf: 0,
        charts: [],
        runtimeMode: "total",
        opensMode: "rate",
        driverSort: "runtime",
        loading: 0,
        anti: null,
        antiError: null,
        liveError: null,
        antiBusy: "",
        ann: null,
        annError: null,
        annRoot: null,
        annLive: null,
        annList: null,
        annStatus: null,
        annPollBox: null,
        annChangeField: null,
        annDetail: null,
        annPick: null,
        annShowField: null,
        annArmed: false,
        annArmTimer: 0,
        annDraft: { text: "", show: 10, reach: 5, poll: false, options: ["", ""], pollChange: false },
        tagsRoot: null,
        tagsWho: null,
        tagsLists: null,
        tags: null,
        tagsError: null,
        tagsQuery: "",
        tagsFound: null,
        tagsNote: "",
        tagsBusy: false,
        subsAll: null,
        subsError: null,
        subsFilter: "new",
        // Weeks the Planned list shows (0 = no week); empty shows every week. Kept until the page reloads.
        subsWeeks: new Set(),
        subsNew: null,
        subsReplies: 0,
        subsThreads: new Map(),
        subsTicket: 0,
        subsLoading: null,
        subsPick: null,
        subsNote: "",
        subsBusy: false,
        subsDraft: {},
        subsArm: null,
        subsArmTimer: 0,
        subsRoot: null,
        subsTracks: new Map(),
        subsToggleBox: null,
        subsToolsBox: null,
        subsListBox: null,
        subsDetailBox: null,
        subsNoteBox: null,
        subsPlanArm: null,
        subsResume: null,
    };

    async function post(path, extra) {
        const token = await window.__nswsOwner.token();
        if (!token) throw Object.assign(new Error("not owner"), { status: 403 });
        const response = await fetch(window.__nswsOwner.api + "nsws/" + path, {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: JSON.stringify({ token, ...extra }),
            credentials: "omit",
            cache: "no-store",
        });
        if (!response.ok) {
            let reason = "";
            try {
                reason = String((await response.json())?.error || "");
            } catch {}
            throw Object.assign(new Error("HTTP " + response.status), { status: response.status, reason });
        }
        return response.json();
    }

    function cacheAll() {
        try {
            return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
        } catch {
            return {};
        }
    }

    function cacheGet(key) {
        const hit = cacheAll()[key];
        if (!hit || hit.data == null) return null;
        ui.fetchedAt[key] = hit.at;
        return hit.data;
    }

    function cachePut(key, data) {
        const at = Date.now();
        ui.fetchedAt[key] = at;
        try {
            const all = cacheAll();
            all[key] = { at, data };
            localStorage.setItem(CACHE_KEY, JSON.stringify(all));
        } catch {}
    }

    function statsKey() {
        return "stats:" + ui.range + ":" + -new Date().getTimezoneOffset();
    }

    // The cache key whose data the open tab shows.
    function tabKey() {
        if (ui.tab === "live") return "live";
        if (ui.tab === "anticheat") return "anti";
        if (ui.tab === "announce") return "ann";
        if (ui.tab === "tags") return "tags";
        if (ui.tab === "bans") return "bans";
        if (ui.tab === "subs") return "subs";
        if (ui.tab === "feedback") return "feedback";
        if (ui.tab === "economy") return "econ";
        return statsKey();
    }

    function acceptLive(live, at = Date.now()) {
        ui.live = live;
        ui.liveAt = performance.now() - Math.min(Date.now() - at, ODO_GUESS_S * 1000);
        ui.liveClockOffset = at - live.now;
        if (!ui.liveDot) return;
        ui.liveDot.classList.toggle("off", !live.online);
        ui.liveText.textContent = live.online === 1 ? "1 online" : num(live.online) + " online";
    }

    async function loadStats() {
        const ticket = ++ui.loading;
        const key = statsKey();
        try {
            const data = await post("stats", { range: ui.range, tz: -new Date().getTimezoneOffset() });
            cachePut(key, data);
            cachePut("live", data.live);
            ui.liveError = null;
            if (ticket !== ui.loading || !ui.overlay) return;
            ui.stats = data;
            ui.error = null;
            acceptLive(data.live);
        } catch (err) {
            if (ticket !== ui.loading || !ui.overlay) return;
            ui.error = err;
        }
        render();
    }

    async function loadAnti() {
        checkCache.clear();
        compareCache.clear();
        try {
            ui.anti = await post("anticheat", {});
            cachePut("anti", ui.anti);
            ui.antiError = null;
        } catch (err) {
            ui.antiError = err;
        }
        if (ui.overlay && ui.tab === "anticheat") render();
    }

    async function loadLive() {
        try {
            const live = await post("live", {});
            cachePut("live", live);
            ui.liveError = null;
            if (!ui.overlay) return;
            acceptLive(live);
        } catch (err) {
            ui.liveError = err;
            if (!ui.overlay) return;
        }
        if (ui.tab === "live") render();
    }

    function setAnn(data) {
        ui.ann = data;
        cachePut("ann", data);
    }

    // Shows the open tab from memory or this browser's cache, and asks the Worker only when neither has it.
    function ensureTab() {
        if (!ui.live) {
            const live = cacheGet("live");
            if (live) acceptLive(live, ui.fetchedAt.live);
        }
        const loads = [];
        if (ui.tab === "anticheat") {
            ui.anti ??= cacheGet("anti");
            if (!ui.anti) loads.push(loadAnti);
        } else if (ui.tab === "announce") {
            ui.ann ??= cacheGet("ann");
            if (!ui.ann) loads.push(loadAnnouncements);
        } else if (ui.tab === "tags") {
            ui.tags ??= cacheGet("tags");
            if (!ui.tags) loads.push(loadTags);
        } else if (ui.tab === "bans") {
            ui.bans ??= cacheGet("bans");
            if (!ui.bans) loads.push(loadBans);
        } else if (ui.tab === "subs") {
            if (!ui.subsLoading && (!ui.subsAll || Date.now() - (ui.fetchedAt.subs || 0) > 15000)) loads.push(loadSubs);
        } else if (ui.tab === "feedback") {
            if (!window.__nswsFeedback?.inbox.loaded()) loads.push(loadFeedback);
        } else if (ui.tab === "economy") {
            ui.econ ??= cacheGet("econ");
            if (!ui.econ) loads.push(loadEcon);
        } else {
            if (!ui.stats) {
                ui.stats = cacheGet(statsKey());
                if (ui.stats && !ui.live) acceptLive(ui.stats.live, ui.fetchedAt[statsKey()]);
            }
            if (!ui.stats) loads.push(loadStats);
            else if (ui.tab === "live" && !ui.live) loads.push(loadLive);
        }
        render();
        return Promise.all(loads.map((load) => load()));
    }

    async function refreshTab() {
        if (!ui.refreshBtn || ui.refreshBtn.disabled) return;
        ui.refreshBtn.disabled = true;
        ui.refreshBtn.textContent = "Refreshing…";
        const tab = ui.tab;
        if (tab === "live") await loadLive();
        else if (tab === "anticheat") await loadAnti();
        else if (tab === "announce") await loadAnnouncements();
        else if (tab === "tags") await loadTags();
        else if (tab === "bans") await loadBans();
        else if (tab === "subs") await loadSubs();
        else if (tab === "feedback") await loadFeedback();
        else if (tab === "economy") await loadEcon();
        else await loadStats();
        if (!ui.refreshBtn) return;
        ui.refreshBtn.disabled = false;
        ui.refreshBtn.textContent = "Refresh";
    }

    function updatedLabel() {
        const at = ui.fetchedAt[tabKey()];
        if (!at) return "";
        const s = Math.max(0, (Date.now() - at) / 1000);
        if (s < 60) return "Updated just now";
        if (s < 3600) return "Updated " + Math.floor(s / 60) + " min ago";
        if (s < 86400) return "Updated " + Math.floor(s / 3600) + " h ago";
        return "Updated " + fmt.dateTime(at);
    }

    function seriesPoints(stats, pick, cumulative) {
        const { step, firstG, nowG, tz } = stats.range;
        const byG = new Map(stats.series.map((r) => [r.g, r]));
        const points = [];
        let running = 0;
        for (let g = firstG; g <= nowG; g++) {
            const v = pick(byG.get(g), g) || 0;
            running += v;
            points.push({ t: (g * step - tz) * 1000, v: cumulative ? running : v });
        }
        return points;
    }

    // All-time runtime: every person online, away ones too, adds a second each second.
    function odometerSeconds() {
        const live = ui.live;
        if (!live) return 0;
        return live.totalRuntime + live.pending + live.online * Math.min((performance.now() - ui.liveAt) / 1000, ODO_GUESS_S);
    }

    function odometerText(seconds) {
        const s = Math.floor(seconds);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        return `${num(h)}<small>h</small>${String(m).padStart(2, "0")}<small>m</small>${String(s % 60).padStart(2, "0")}<small>s</small>`;
    }

    function tick() {
        ui.raf = requestAnimationFrame(tick);
        const odo = ui.body?.querySelector("[data-odo]");
        if (odo) {
            const html = odometerText(odometerSeconds());
            if (odo.innerHTML !== html) odo.innerHTML = html;
        }
        if (ui.updatedText) {
            const label = updatedLabel();
            if (ui.updatedText.textContent !== label) ui.updatedText.textContent = label;
        }
        const now = Date.now() - ui.liveClockOffset;
        for (const e of ui.body?.querySelectorAll("[data-since]") || []) {
            const text = duration((now - Number(e.dataset.since)) / 1000);
            if (e.textContent !== text) e.textContent = text;
        }
    }

    function rangeLabel() {
        return { day: "the past 24 hours", "3d": "the past 3 days", week: "the past 7 days", month: "the past 30 days", all: "all time" }[ui.range];
    }

    function renderOverview(body, s) {
        const t = s.totals;
        const live = ui.live;
        const hero = el("div", "nrc-hero");

        const odoCard = card("Total runtime · all time", "timer", "Every player online, away ones too, adds a second each second. 10 players online means +10s every second.");
        const odo = el("div", "nrc-odo");
        odo.dataset.odo = "1";
        odo.innerHTML = odometerText(odometerSeconds());
        odoCard.appendChild(odo);
        const rate = el("div", "nrc-rate");
        rate.innerHTML = live.online
            ? `Climbing <b>+${num(live.online)}s</b> every second right now · ${num(live.totalOpens)} opens all time`
            : `Nobody online right now · ${num(live.totalOpens)} opens all time`;
        odoCard.appendChild(rate);
        hero.appendChild(odoCard);

        const liveCard = card("Online now", "multiplayer");
        const big = el("div", "nrc-odo", num(live.online));
        liveCard.appendChild(big);
        liveCard.appendChild(stateStack(live.sessions));
        hero.appendChild(liveCard);
        body.appendChild(hero);

        const avg = t.sessions ? t.runtime / t.sessions : 0;
        const tiles = el("div", "nrc-tiles");
        tiles.appendChild(tile("Runtime", hours(t.runtime), pct(t.focus, t.runtime) + " with the tab in focus"));
        tiles.appendChild(tile("Site opens", num(t.opens), num(t.sessions) + " sessions"));
        tiles.appendChild(tile("Unique visitors", num(t.visitors), num(t.newVisitors) + " first-timers"));
        tiles.appendChild(tile("Returning", pct(t.returningOpens, t.sessions), "of opens came back"));
        tiles.appendChild(tile("Avg session", duration(avg), "per open"));
        tiles.appendChild(tile("Peak online", num(t.peak), "at once"));
        tiles.appendChild(tile("Time driving", hours(t.driving), pct(t.driving, t.focus) + " of focused time"));
        tiles.appendChild(tile("Races started", num(t.attempts), num(t.finishes) + " finished · " + pct(t.finishes, t.attempts)));
        tiles.appendChild(tile("Runs uploaded", num(t.uploads), "new personal bests"));
        tiles.appendChild(tile("Replays watched", num(t.replays), num(t.clips) + " clips saved"));
        body.appendChild(tiles);

        const labels = stepLabels(s.range.step);
        const charts = el("div", "nrc-grid2");

        const runCard = card("Site runtime", "graph");
        const runHead = el("div", "nrc-charthead");
        const runInfo = el("div");
        runInfo.appendChild(el("p", "nrc-sub", "Combined time the site was open, " + rangeLabel()));
        runInfo.appendChild(el("div", "nrc-big", hours(t.runtime)));
        runHead.appendChild(runInfo);
        const runBox = el("div", "nrc-chart");
        const drawRun = () => {
            const total = ui.runtimeMode === "total";
            drawChart(runBox, seriesPoints(s, (r) => r?.runtime, total), {
                kind: total ? "area" : "bars", isTime: true, labels: total ? { tick: labels.tick, tip: (ms) => "Up to " + labels.upTo(ms) } : labels,
                unit: total ? "total" : "of runtime",
            });
        };
        runHead.appendChild(toggle([["total", "Running total"], ["rate", "Per interval"]], ui.runtimeMode, (k) => {
            ui.runtimeMode = k;
            drawRun();
        }));
        runCard.appendChild(runHead);
        runCard.appendChild(runBox);
        charts.appendChild(runCard);

        const openCard = card("Site opens", "play");
        const openHead = el("div", "nrc-charthead");
        const openInfo = el("div");
        openInfo.appendChild(el("p", "nrc-sub", "Times the site was loaded, " + rangeLabel()));
        openInfo.appendChild(el("div", "nrc-big", num(t.opens)));
        openHead.appendChild(openInfo);
        const openBox = el("div", "nrc-chart");
        const drawOpens = () => {
            const total = ui.opensMode === "total";
            drawChart(openBox, seriesPoints(s, (r) => r?.opens, total), {
                kind: total ? "area" : "bars", labels: total ? { tick: labels.tick, tip: (ms) => "Up to " + labels.upTo(ms) } : labels,
                unit: "opens", minMax: 4,
            });
        };
        openHead.appendChild(toggle([["rate", "Per interval"], ["total", "Running total"]], ui.opensMode, (k) => {
            ui.opensMode = k;
            drawOpens();
        }));
        openCard.appendChild(openHead);
        openCard.appendChild(openBox);
        charts.appendChild(openCard);

        const peakCard = card("Players online", "multiplayer", "Most players on the site at the same moment in each interval");
        const peakBox = el("div", "nrc-chart");
        peakCard.appendChild(peakBox);
        charts.appendChild(peakCard);

        const uniqCard = card("Unique visitors", "helmet", "Different people who opened the site in each interval");
        const uniqBox = el("div", "nrc-chart");
        uniqCard.appendChild(uniqBox);
        charts.appendChild(uniqCard);
        body.appendChild(charts);

        const uniques = new Map(s.uniques);
        ui.charts = [drawRun, drawOpens,
            () => drawChart(peakBox, seriesPoints(s, (r) => r?.peak), { kind: "bars", labels, unit: "online at once", minMax: 4 }),
            () => drawChart(uniqBox, seriesPoints(s, (r, g) => uniques.get(g)), { kind: "bars", labels, unit: "visitors", minMax: 4 })];

        const lower = el("div", "nrc-grid2");
        lower.appendChild(heatCard(s));
        lower.appendChild(recordsCard(s));
        body.appendChild(lower);
    }

    function stateStack(sessions) {
        const wrap = el("div");
        const counts = {};
        for (const x of sessions) counts[x.state] = (counts[x.state] || 0) + 1;
        const total = sessions.length;
        const stack = el("div", "nrc-stack");
        const keys = el("div", "nrc-keys");
        for (const state of Object.keys(STATE_COLORS)) {
            const c = counts[state] || 0;
            if (c) {
                const seg = el("div");
                seg.style.flex = String(c);
                seg.style.background = STATE_COLORS[state];
                seg.title = STATE_LABELS[state] + ": " + c;
                stack.appendChild(seg);
            }
            const key = el("span");
            const sw = el("i");
            sw.style.background = STATE_COLORS[state];
            key.appendChild(sw);
            key.appendChild(document.createTextNode(STATE_LABELS[state] + " " + c));
            if (!c) key.style.opacity = ".45";
            keys.appendChild(key);
        }
        if (!total) stack.appendChild(el("div"));
        wrap.appendChild(stack);
        wrap.appendChild(keys);
        return wrap;
    }

    function heatCard(s) {
        const c = card("When people play", "timer", "Runtime by weekday and hour, in your local time, " + rangeLabel());
        const grid = el("div", "nrc-heat");
        const cells = new Map(s.heat.map((r) => [r.wd * 24 + r.h, r]));
        const max = Math.max(1, ...s.heat.map((r) => r.runtime));
        grid.appendChild(el("div"));
        for (let h = 0; h < 24; h++) grid.appendChild(el("div", "hl", h % 3 === 0 ? String(h).padStart(2, "0") : ""));
        for (const wd of [1, 2, 3, 4, 5, 6, 0]) {
            grid.appendChild(el("div", "l", DAY_NAMES[wd]));
            for (let h = 0; h < 24; h++) {
                const cell = el("div", "c");
                const r = cells.get(wd * 24 + h);
                if (r && r.runtime > 0) {
                    const k = Math.sqrt(r.runtime / max);
                    cell.style.background = mix("#192042", ACCENT, 0.12 + 0.88 * k);
                }
                cell.addEventListener("pointermove", (e) => {
                    showTip(`${DAY_NAMES[wd]} ${String(h).padStart(2, "0")}:00–${String((h + 1) % 24).padStart(2, "0")}:00<br><b>${esc(hours(r?.runtime || 0))}</b> runtime · ${num(r?.opens || 0)} opens`, e.clientX, e.clientY);
                });
                cell.addEventListener("pointerleave", hideTip);
                grid.appendChild(cell);
            }
        }
        c.appendChild(grid);
        const legend = el("div", "nrc-legend");
        legend.appendChild(document.createTextNode("Less"));
        legend.appendChild(el("span", "ramp"));
        legend.appendChild(document.createTextNode("More"));
        c.appendChild(legend);
        return c;
    }

    function mix(a, b, k) {
        const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
        const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
        return "rgb(" + pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(",") + ")";
    }

    function recordsCard(s) {
        const c = card("Hall of fame", "trophy", "All-time records");
        const r = s.records;
        const grid = el("div", "nrc-podium");
        const rec = (k, v, d) => {
            const x = el("div", "nrc-rec");
            x.appendChild(el("div", "k", k));
            x.appendChild(el("div", "v", v));
            x.appendChild(el("div", "d", d));
            grid.appendChild(x);
        };
        rec("MOST ONLINE AT ONCE", r.peak ? num(r.peak.online) : "–", r.peak ? fmt.dateTime(r.peak.at) : "No data yet");
        rec("BUSIEST DAY", r.busiestDay ? hours(r.busiestDay.runtime) : "–",
            r.busiestDay ? fmt.fullDate(r.busiestDay.day * 86400000 - s.range.tz * 1000) + " · " + num(r.busiestDay.opens) + " opens" : "No data yet");
        rec("LONGEST SESSION" + (ui.range === "all" ? "" : " (" + RANGES.find((x) => x[0] === ui.range)[1] + ")"),
            r.longest ? duration(r.longest.runtime) : "–",
            r.longest ? (r.longest.nickname || "Someone") + " · " + fmt.dateTime(r.longest.start) : "No sessions in range");
        rec("VISITORS EVER", num(r.visitorsEver), r.firstSeen ? "Counting since " + fmt.fullDate(r.firstSeen) : "Counting starts now");
        const mau = r.months;
        if (mau) {
            const month = (m) => new Date(m.from).toLocaleDateString([], { month: "long" });
            rec("MONTHLY ACTIVE USERS · " + month(mau.thisMonth).toUpperCase(), num(mau.thisMonth.people),
                month(mau.lastMonth) + ": " + num(mau.lastMonth.people) + " visitors");
        }
        c.appendChild(grid);
        return c;
    }

    function renderLive(body) {
        const live = ui.live;
        if (ui.liveError) {
            const err = ui.liveError;
            const why = err.status === 503 || err.status === 429 ? "the Worker is busy (HTTP " + err.status + ")"
                : err.status ? "HTTP " + err.status : "couldn't reach the Worker";
            const age = updatedLabel();
            body.appendChild(el("div", "nrc-alert", "Refresh failed: " + why + ". This list is still the old one" +
                (age ? " (" + age.charAt(0).toLowerCase() + age.slice(1) + ")." : ".")));
        }
        const hero = el("div", "nrc-hero");
        const now = card("Online now", "multiplayer", "As of the last refresh");
        now.appendChild(el("div", "nrc-odo", num(live.online)));
        now.appendChild(stateStack(live.sessions));
        hero.appendChild(now);

        const ringCard = card("Last 3 hours", "graph", "Most players online in each minute");
        const ringBox = el("div", "nrc-chart");
        ringBox.style.height = "150px";
        ringCard.appendChild(ringBox);
        hero.appendChild(ringCard);
        body.appendChild(hero);
        const byMinute = new Map(live.ring);
        const lastMinute = Math.floor(live.now / 60000);
        const points = [];
        // Background tabs only check in every 4 minutes, so a quiet minute keeps the last count.
        let carried = 0;
        let quiet = 0;
        for (let m = lastMinute - 179; m <= lastMinute; m++) {
            if (byMinute.has(m)) {
                carried = byMinute.get(m);
                quiet = 0;
            } else if (++quiet > 4) {
                carried = 0;
            }
            points.push({ t: m * 60000 + ui.liveClockOffset, v: m === lastMinute ? live.online : carried });
        }
        ui.charts = [() => drawChart(ringBox, points, { kind: "area", labels: { tick: fmt.time, tip: fmt.time }, unit: "online", minMax: 4 })];

        const list = card("On the site", "helmet");
        if (!live.sessions.length) {
            list.appendChild(el("div", "nrc-empty", "Nobody is on the site right now."));
        } else {
            const rows = live.sessions.map((x) => {
                const doing = el("span");
                const pill = el("span", "nrc-pill", STATE_LABELS[x.state] || x.state);
                pill.style.background = STATE_COLORS[x.state] || "#3987e5";
                doing.appendChild(pill);
                if (x.state === "race" && x.track) doing.appendChild(document.createTextNode("  " + trackName(x.track)));
                const since = el("span", null, duration((Date.now() - ui.liveClockOffset - x.since) / 1000));
                since.dataset.since = String(x.since);
                // An older Worker sends one row per tab, without `tabs`.
                const device = el("span", null, x.device + " · " + x.os + " · " + x.browser);
                if (x.tabs > 1) device.appendChild(el("span", "tabs", num(x.tabs) + " tabs"));
                return [withFlag(x.country, x.nickname || "Unnamed"), doing, since, device, x.site || ""];
            });
            list.appendChild(table([["Player", "name"], ["Doing"], ["On site for", "num"], ["Device"], ["Site"]], rows));
        }
        body.appendChild(list);
    }

    function renderDrivers(body, s) {
        const t = s.totals;
        const tiles = el("div", "nrc-tiles");
        tiles.appendChild(tile("Unique visitors", num(t.visitors), rangeLabel()));
        tiles.appendChild(tile("First-timers", num(t.newVisitors), pct(t.newVisitors, t.visitors) + " of visitors"));
        tiles.appendChild(tile("Opens per visitor", t.visitors ? (t.sessions / t.visitors).toFixed(1) : "–", "average"));
        tiles.appendChild(tile("Avg session", duration(t.sessions ? t.runtime / t.sessions : 0), "per open"));
        body.appendChild(tiles);

        const sortKey = ui.driverSort;
        const [sortTitle, sortBy] = DRIVER_SORTS[sortKey];
        // A reply saved before playersTop holds only the top 25 by time, so another column's real leaders may be missing.
        const partial = !s.playersTop && sortKey !== "runtime";
        const top = card(sortTitle, "trophy", "Top drivers " + rangeLabel() + ", by " + sortBy + ". " +
            (partial ? "These numbers only hold the top 25 by time on site; press Refresh for this column's real top 25." : "Click a column to sort by it."));
        if (!s.players.length) top.appendChild(el("div", "nrc-empty", "No visitors in this range yet."));
        else {
            const rows = [...s.players].sort((a, b) => b[sortKey] - a[sortKey] || b.runtime - a.runtime).slice(0, s.playersTop || 25);
            top.appendChild(table(
                [["#", "rank"], ["Driver", "name"], ["Time on site", "num", "runtime"], ["Driving", "num", "driving"], ["Visits", "num", "opens"], ["Races", "num", "attempts"], ["Finishes", "num", "finishes"], ["Last seen", "num", "lastSeen"]],
                rows.map((p, i) => [String(i + 1), withFlag(p.country, p.nickname || "Unnamed"), duration(p.runtime), duration(p.driving),
                    num(p.opens), num(p.attempts), num(p.finishes), fmt.dateTime(p.lastSeen)]),
                {
                    key: sortKey,
                    pick(key) {
                        ui.driverSort = key;
                        render();
                    },
                }));
        }
        body.appendChild(top);

        const grid = el("div", "nrc-grid2");
        grid.style.marginTop = "14px";
        const lenCard = card("How long people stay", "timer", "Sessions by length, " + rangeLabel());
        const edges = s.lengths.edges;
        const names = ["< " + duration(edges[0])].concat(edges.slice(1).map((e, i) => duration(edges[i]) + " – " + duration(e)), [duration(edges[edges.length - 1]) + "+"]);
        const lenRows = s.lengths.counts.map((c, i) => ({ key: names[i], opens: c }));
        const lenMax = Math.max(1, ...lenRows.map((r) => r.opens));
        const lenList = el("div", "nrc-bars");
        for (const r of lenRows) {
            const row = el("div", "nrc-bar");
            row.appendChild(el("div", "lab", r.key));
            const track = el("div", "track");
            const fill = el("div", "fill");
            fill.style.width = (r.opens / lenMax) * 100 + "%";
            track.appendChild(fill);
            row.appendChild(track);
            row.appendChild(el("div", "val", num(r.opens) + " sessions"));
            lenList.appendChild(row);
        }
        lenCard.appendChild(lenList);
        grid.appendChild(lenCard);

        const loyal = card("New vs returning", "refresh", "Opens by people who had visited before");
        const stack = el("div", "nrc-stack");
        const newOpens = t.sessions - t.returningOpens;
        for (const [n, color] of [[newOpens, STATE_COLORS.menu], [t.returningOpens, STATE_COLORS.race]]) {
            if (!n) continue;
            const seg = el("div");
            seg.style.flex = String(n);
            seg.style.background = color;
            stack.appendChild(seg);
        }
        loyal.appendChild(stack);
        const keys = el("div", "nrc-keys");
        for (const [label, n, color] of [["First visit", newOpens, STATE_COLORS.menu], ["Came back", t.returningOpens, STATE_COLORS.race]]) {
            const k = el("span");
            const sw = el("i");
            sw.style.background = color;
            k.appendChild(sw);
            k.appendChild(document.createTextNode(label + " " + num(n) + " (" + pct(n, t.sessions) + ")"));
            keys.appendChild(k);
        }
        loyal.appendChild(keys);
        grid.appendChild(loyal);
        body.appendChild(grid);
    }

    function renderTracks(body, s) {
        const t = s.totals;
        const tiles = el("div", "nrc-tiles");
        tiles.appendChild(tile("Races started", num(t.attempts), "every start and restart"));
        tiles.appendChild(tile("Finishes", num(t.finishes), pct(t.finishes, t.attempts) + " finish rate"));
        tiles.appendChild(tile("Runs uploaded", num(t.uploads), "to the leaderboards"));
        tiles.appendChild(tile("Replays watched", num(t.replays), "Watch view opened"));
        tiles.appendChild(tile("Clips saved", num(t.clips), "with the clip key"));
        tiles.appendChild(tile("Editor opens", num(t.editor), "track editor"));
        tiles.appendChild(tile("Garage visits", num(t.garage), "car customising"));
        tiles.appendChild(tile("Standings checks", num(t.standings), "weekly standings"));
        body.appendChild(tiles);

        const c = card("Most played tracks", "checkpoint", "By races started, " + rangeLabel());
        if (!s.tracks.length) c.appendChild(el("div", "nrc-empty", "No races in this range yet."));
        else {
            c.appendChild(table(
                [["#", "rank"], ["Track", "name"], ["Races", "num"], ["Finishes", "num"], ["Finish rate", "num"], ["Uploads", "num"]],
                s.tracks.map((x, i) => [String(i + 1), trackName(x.track), num(x.attempts), num(x.finishes), pct(x.finishes, x.attempts), num(x.uploads)])));
        }
        body.appendChild(c);
    }

    function renderAudience(body, s) {
        const grid = el("div", "nrc-grid2");
        const countries = card("Countries", "blank_flag", "Where visitors are, by opens, " + rangeLabel());
        countries.appendChild(barList(s.countries, (row, lab) => lab.appendChild(withFlag(row.key, countryName(row.key))), (r) => r.opens));
        grid.appendChild(countries);

        const right = el("div");
        right.style.cssText = "display:flex;flex-direction:column;gap:14px;min-width:0;";
        const devices = card("Devices", "fullscreen");
        devices.appendChild(barList(s.devices, (row, lab) => (lab.textContent = row.key), (r) => r.opens));
        right.appendChild(devices);
        const oses = card("Systems", "settings");
        oses.appendChild(barList(s.oses, (row, lab) => (lab.textContent = row.key), (r) => r.opens));
        right.appendChild(oses);
        grid.appendChild(right);
        body.appendChild(grid);

        const grid2 = el("div", "nrc-grid2");
        const browsers = card("Browsers", "search");
        browsers.appendChild(barList(s.browsers, (row, lab) => (lab.textContent = row.key), (r) => r.opens));
        grid2.appendChild(browsers);
        const refs = card("Came from", "share", "The site that linked them here");
        refs.appendChild(barList(s.referrers, (row, lab) => (lab.textContent = row.key === "direct" ? "Direct / bookmark" : row.key), (r) => r.opens));
        grid2.appendChild(refs);
        const sites = card("Site copies", "load", "Which address they played on");
        sites.appendChild(barList(s.sites, (row, lab) => (lab.textContent = row.key), (r) => r.opens));
        grid2.appendChild(sites);
        body.appendChild(grid2);
    }

    function raceTime(frames) {
        const ms = Math.max(0, Math.round(frames || 0));
        const m = Math.floor(ms / 60000);
        return m + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0") + "." + String(ms % 1000).padStart(3, "0");
    }

    function allTrackIds() {
        const ids = new Set();
        for (const w of window.__nswsWeeks || []) {
            for (const t of window.__nswsTracksForWeek ? window.__nswsTracksForWeek(w.week) : []) ids.add(t.id);
        }
        return ids;
    }

    async function syncTracks(force) {
        ui.antiBusy = force ? "Re-sending every track…" : "Sending missing tracks…";
        render();
        try {
            const { synced, total } = await window.__nswsOwner.syncTracks(force);
            ui.antiBusy = total ? `Sent ${synced} of ${total} tracks.` : "Every track is already synced.";
        } catch {
            ui.antiBusy = "Sync failed. Try again in a moment.";
        }
        await loadAnti();
    }

    function renderAntiCheat(body) {
        if (ui.antiError && !ui.anti) {
            body.appendChild(el("div", "nrc-status", "Couldn't load the anti-cheat status."));
            return;
        }
        const a = ui.anti;
        if (!a) {
            body.appendChild(el("div", "nrc-status", "Loading anti-cheat…"));
            return;
        }
        const count = (pred) => a.counts.filter(pred).reduce((n, r) => n + r.n, 0);
        const passed = count((r) => r.state === "valid");
        const hidden = count((r) => r.state === "invalid");
        const outside = count((r) => r.state === "invalid" && r.source === "outside");
        const ids = allTrackIds();
        const synced = a.tracks.filter((t) => ids.has(t.id)).length;

        const rules = card("How runs are checked", "verified");
        const list = el("div", "nrc-keys");
        list.style.cssText = "flex-direction:column;gap:8px;font-size:14px;";
        for (const text of [
            "Every run is replayed with the game's own physics. It must pass every checkpoint and cross the finish on exactly the time it claims.",
            "Runs must be uploaded through this site. Runs sent to Kodub any other way are hidden.",
            "Your owner key skips every check: your runs always show, and your uploads are never replayed.",
            "Browsers on any site but brinleyww.github.io and notweeklyshorts.github.io are refused. A script outside a browser can fake this, and TAS runs replay fine, so check Suspicious runs below.",
            "Runs already on a board when anti-cheat started stay up while they're replayed once in the background.",
        ]) {
            const row = el("span");
            row.style.alignItems = "flex-start";
            const tick = el("i");
            tick.style.cssText = "background:" + GOOD + ";flex-shrink:0;margin-top:2px;";
            row.appendChild(tick);
            row.appendChild(document.createTextNode(text));
            list.appendChild(row);
        }
        rules.appendChild(list);
        body.appendChild(rules);

        const tiles = el("div", "nrc-tiles");
        tiles.style.marginTop = "14px";
        tiles.appendChild(tile("Runs passed", num(passed), "shown on the boards"));
        tiles.appendChild(tile("Hidden runs", num(hidden), num(outside) + " uploaded elsewhere"));
        tiles.appendChild(tile("Rejected uploads", num(a.rejectTotals.runs), num(a.rejectTotals.attempts) + " attempts blocked"));
        tiles.appendChild(tile("Waiting for replay", num(a.queue.n), a.queue.waiting ? num(a.queue.waiting) + " need a track sync" : "background check"));
        tiles.appendChild(tile("Tracks synced", num(synced) + " / " + num(ids.size), num(a.boards) + " boards watched"));
        body.appendChild(tiles);

        const sync = card("Track sync", "refresh", "The Worker can't read the encrypted tracks, so your game sends each track's physics data. That happens by itself when you open the site; use these after changing a track.");
        const buttons = el("div", "nrc-toggle");
        const missing = el("button", "button", "Send missing tracks");
        missing.addEventListener("click", () => syncTracks(false));
        const all = el("button", "button", "Re-send all tracks");
        all.addEventListener("click", () => syncTracks(true));
        buttons.appendChild(missing);
        buttons.appendChild(all);
        sync.appendChild(buttons);
        if (ui.antiBusy) {
            const note = el("p", "nrc-sub", ui.antiBusy);
            note.style.margin = "10px 0 0";
            sync.appendChild(note);
        }
        const unsynced = [...ids].filter((id) => !a.tracks.some((t) => t.id === id));
        if (unsynced.length) {
            const note = el("p", "nrc-sub", "Not synced yet: " + unsynced.map(trackName).join(", "));
            note.style.margin = "10px 0 0";
            sync.appendChild(note);
        }
        sync.style.marginBottom = "14px";
        body.appendChild(sync);
        body.appendChild(buildRunFinder());
        body.appendChild(buildFlagged(a));
        body.appendChild(buildTrips(a));

        const rej = card("Rejected uploads", "cancel", "Runs refused at upload because the replay didn't match. They never reached Kodub. Inputs are kept for the newest 60 refused after this feature shipped.");
        if (!a.rejects.length) rej.appendChild(el("div", "nrc-empty", "No rejected uploads."));
        else {
            rej.appendChild(table(
                [["Last try", "num"], ["Player", "name"], ["Track", "name"], ["Claimed", "num"], ["Why"], ["Tries", "num"], [""]],
                a.rejects.map((r) => [fmt.dateTime(r.last), r.nickname || "Unnamed", trackName(r.track), raceTime(r.frames), REASONS[r.reason] || r.reason, num(r.attempts),
                    r.has_recording ? inputsButton(() => post("anticheat/reject/run", { key: r.key }), r) : ""])));
        }
        rej.style.marginBottom = "14px";
        body.appendChild(rej);

        const blocked = card("Hidden from the boards", "state_invalid", "Runs on Kodub that the boards no longer show. Allow one if you're sure it's fine.");
        if (!a.blocked.length) blocked.appendChild(el("div", "nrc-empty", "Nothing hidden."));
        else {
            blocked.appendChild(table(
                [["Player", "name"], ["Track", "name"], ["Time", "num"], ["Why"], ["Found", "num"], [""]],
                a.blocked.map((r) => {
                    const allow = el("button", "button", "Allow");
                    allow.style.cssText = "font-size:13px;padding:4px 12px;";
                    allow.addEventListener("click", async () => {
                        allow.disabled = true;
                        try {
                            await post("anticheat/approve", { id: r.id });
                        } catch {}
                        loadAnti();
                    });
                    const check = el("button", "button", "Check");
                    check.style.cssText = "font-size:13px;padding:4px 12px;margin-right:4px;";
                    check.addEventListener("click", () => checkRun({ id: r.id, track: r.track, userId: r.user_id, nickname: r.nickname, frames: r.frames, hidden: true }));
                    const actions = el("span");
                    actions.style.whiteSpace = "nowrap";
                    actions.append(check, allow);
                    return [r.nickname || "Unnamed", trackName(r.track), raceTime(r.frames), REASONS[r.reason] || r.reason || "", fmt.dateTime(r.at), actions];
                })));
        }
        body.appendChild(blocked);
        const bans = card("Banned from a track", "cancel", "Their runs on that track stay off its board, new ones too, under any name. Ban someone from Check run on a leaderboard row or in Find a run above.");
        bans.style.marginTop = "14px";
        const banned = a.trackBans || [];
        if (!banned.length) bans.appendChild(el("div", "nrc-empty", "Nobody is banned from a track."));
        else {
            bans.appendChild(table(
                [["Player", "name"], ["Track", "name"], ["Since", "num"], [""]],
                banned.map((r) => {
                    const lift = el("button", "button", "Lift ban");
                    lift.style.cssText = "font-size:13px;padding:4px 12px;";
                    lift.addEventListener("click", async () => {
                        lift.disabled = true;
                        try {
                            await post("anticheat/ban", { track: r.track, userId: r.user_id, on: false });
                        } catch {}
                        loadAnti();
                    });
                    return [r.nickname || "Unnamed", trackName(r.track), fmt.dateTime(r.at), lift];
                })));
        }
        body.appendChild(bans);
        body.appendChild(el("div", "nrc-foot", "Owner only. Press Refresh for new numbers."));
        renderLobbyRuns(body, a, blocked);
    }

    // One press of Scan older runs: at most 20,000 runs, 500 requests and about 500 row writes.
    const FLAG_SCAN_STEPS = 500;

    function flagReasons(raw) {
        let f = {};
        try {
            f = JSON.parse(raw);
        } catch {}
        const why = [];
        if (f.fast != null) why.push(num(f.fast) + " presses under 10 ms");
        if (f.rate != null) why.push(f.rate + " key changes a second");
        if (f.same != null) why.push(f.same + "% of presses exactly " + f.len + " ms");
        if (f.burst != null) why.push(f.burst + " presses in one second, " + f.usual + " in a usual one");
        if (f.driven != null) why.push("page drove only " + spell(f.driven) + " since the last PB");
        if (f.tries != null) why.push("page counted no attempts since the last PB");
        if (f.macro) why.push(REASONS["macro-" + f.macro] || "Macro: " + f.macro);
        if (f.pageMacro) why.push((REASONS["macro-" + f.pageMacro] || "Macro: " + f.pageMacro).replace("Macro:", "Page saw a macro:"));
        const trips = (codes) => codes.split(",").map((k) => TRIPS[k] || k).join(", ");
        if (f.trip) why.push("Page saw: " + trips(f.trip));
        if (f.site) why.push(TRIPS[f.site] || f.site);
        if (f.tw) why.push("Tripwires on this player: " + trips(f.tw));
        return why.join(", ");
    }

    function tripTitle(row) {
        return (TRIPS[row.kind] || row.kind) + (row.track ? " · " + trackName(row.track) : "");
    }

    // One block per finding, laid out like a log: what, the detail the page or server wrote, then where and when.
    function tripRows(rows) {
        const wrap = el("div");
        const sorted = [...rows].sort((x, y) => (TRIP_ORDER.indexOf(x.kind) - TRIP_ORDER.indexOf(y.kind)) || y.last - x.last);
        for (const r of sorted) {
            const block = el("div", "nrc-trip" + (r.served ? " served" : ""));
            block.appendChild(el("h3", null, tripTitle(r) + (r.n > 1 ? " · " + num(r.n) + " times" : "")));
            const when = r.first === r.last ? fmt.dateTime(r.last) : "first " + fmt.dateTime(r.first) + "   last " + fmt.dateTime(r.last);
            const where = [r.client, r.site].filter(Boolean).join(" · ");
            block.appendChild(el("pre", null, r.detail + "\n" + where + "   " + when
                + (r.served ? "\nA site has since served this exact file: an older or newer version, not an edit." : "")));
            wrap.appendChild(block);
        }
        return wrap;
    }

    function tripSheet(nickname, userId, rows) {
        closeCheck();
        ensureStyle();
        const overlay = el("div");
        overlay.id = "nrc-check";
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) closeCheck();
        });
        const box = el("div", "nrc-sheet");
        box.appendChild(el("h1", null, nickname || "Unnamed"));
        box.appendChild(el("p", "nrc-sub", "Player " + userId.slice(0, 8) + " · times in your time zone. A tripwire isn't proof on its own: a TAS tool, savestates or edited files leave several."));
        box.appendChild(tripRows(rows));
        const acts = el("div", "nrc-acts");
        const forget = el("button", "button", "Forget these");
        forget.addEventListener("click", async () => {
            forget.disabled = true;
            await post("anticheat/trips/forget", { userId }).catch(() => null);
            closeCheck();
            loadAnti();
        });
        const close = el("button", "button", "Close");
        close.addEventListener("click", closeCheck);
        acts.append(forget, close);
        box.appendChild(acts);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        sheet = overlay;
        window.addEventListener("keydown", checkKeys, true);
    }

    function buildTrips(a) {
        const box = card("Tripwires", "state_invalid", "What players' pages saw: TAS tools and outside code on the page, replaced browser functions, edited game files, savestates, a race clock that ran slow, fast or backwards, and inputs no key pressed. Nobody is stopped. Faded rows turned out to be another site version.");
        const players = new Map();
        for (const r of a.trips || []) (players.get(r.user_id) ?? players.set(r.user_id, []).get(r.user_id)).push(r);
        const list = [...players.entries()].map(([userId, rows]) => {
            const live = rows.filter((r) => !r.served);
            const kinds = TRIP_ORDER.filter((k) => live.some((r) => r.kind === k));
            return { userId, rows, live, kinds, last: Math.max(...rows.map((r) => r.last)), nickname: rows.find((r) => r.nickname)?.nickname };
        }).sort((x, y) => (y.live.length ? 1 : 0) - (x.live.length ? 1 : 0) || y.last - x.last);
        if (!list.length) box.appendChild(el("div", "nrc-empty", "No tripwires set off."));
        else {
            box.appendChild(table(
                [["Player", "name"], ["What", "wrap"], ["Last", "num"], [""]],
                list.map((p) => {
                    const look = el("button", "button", "Details");
                    look.style.cssText = "font-size:13px;padding:4px 12px;";
                    look.addEventListener("click", () => tripSheet(p.nickname, p.userId, p.rows));
                    return [p.nickname || "Unnamed", p.kinds.length ? p.kinds.map((k) => TRIPS[k]).join(", ") : "Only other site versions", fmt.dateTime(p.last), look];
                })));
        }
        box.style.marginBottom = "14px";
        return box;
    }

    // Older runs have no verdict until scanned; new uploads get theirs at upload.
    function buildFlagged(a) {
        const box = card("Suspicious runs", "state_invalid", "Runs whose inputs look machine-made. They stay on the boards until you decide. A flag isn't proof. Clear removes the flag.");
        const flagged = a.flagged || [];
        if (!flagged.length) box.appendChild(el("div", "nrc-empty", "No runs flagged."));
        else {
            box.appendChild(table(
                [["Player", "name"], ["Track", "name"], ["Time", "num"], ["Why", "wrap"], [""]],
                flagged.map((r) => {
                    const check = el("button", "button", "Check");
                    check.style.cssText = "font-size:13px;padding:4px 12px;margin-right:4px;";
                    check.addEventListener("click", () => checkRun({ id: r.id, track: r.track, userId: r.user_id, nickname: r.nickname, frames: r.frames }));
                    const clear = el("button", "button", "Clear");
                    clear.style.cssText = "font-size:13px;padding:4px 12px;";
                    clear.addEventListener("click", async () => {
                        clear.disabled = true;
                        try {
                            await post("anticheat/unflag", { id: r.id });
                        } catch {}
                        loadAnti();
                    });
                    const actions = el("span");
                    actions.style.whiteSpace = "nowrap";
                    actions.append(check, clear);
                    return [r.nickname || "Unnamed", trackName(r.track), raceTime(r.frames), flagReasons(r.flags), actions];
                })));
        }
        const scan = el("button", "button", "Scan older runs");
        scan.style.marginTop = "10px";
        const note = el("p", "nrc-sub", "");
        note.style.margin = "10px 0 0";
        scan.addEventListener("click", async () => {
            scan.disabled = true;
            let scanned = 0, found = 0, done = false;
            try {
                for (let i = 0; i < FLAG_SCAN_STEPS && !done; i++) {
                    const step = await post("anticheat/scanflags", {});
                    found += step.flagged;
                    scanned += step.scanned;
                    done = step.done;
                    note.textContent = "Scanned " + num(scanned) + " runs, " + num(found) + " flagged…";
                }
                note.textContent = done ? "Done. " + num(found) + " newly flagged." : num(scanned) + " runs scanned, " + num(found) + " flagged. There are more: press it again, or tomorrow if the day's usage is high.";
                scan.disabled = done;
                loadAnti();
            } catch {
                note.textContent = "Scan stopped. Press it again to carry on from where it stopped.";
                scan.disabled = false;
            }
        });
        box.append(scan, note);
        box.style.marginBottom = "14px";
        return box;
    }

    // Cup PBs once waited here before going on the boards. They go straight up now, so this only shows
    // if an old one is somehow still waiting. Watch plays the uploaded run, then comes back to this tab.
    function renderLobbyRuns(body, a, before) {
        if (!(a.lobby || []).length) return;
        const counts = Object.fromEntries((a.lobbyCounts || []).map((c) => [c.state, c.n]));
        const box = card("Lobby PBs to review", "multiplayer",
            "Personal bests set in multiplayer lobbies stay off the boards until you Verify them (the player still sees their own). Watch each one, then Verify it to put it up or Hide it for good. " +
            num(counts.verified || 0) + " verified, " + num(counts.hidden || 0) + " hidden so far.");
        box.style.marginBottom = "14px";
        const list = a.lobby || [];
        if (!list.length) box.appendChild(el("div", "nrc-empty", "Nothing waiting."));
        else {
            const waiting = Math.max(counts.review || 0, list.length);
            const label = "Verify all " + num(waiting);
            const all = el("button", "button", label);
            all.style.cssText = "font-size:16px;padding:6px 16px;margin:0 0 10px;";
            let armTimer = 0;
            all.addEventListener("click", async () => {
                if (!all.classList.contains("armed")) {
                    all.classList.add("armed");
                    all.textContent = "Click again to put all " + num(waiting) + " on the boards";
                    armTimer = setTimeout(() => {
                        all.classList.remove("armed");
                        all.textContent = label;
                    }, 4000);
                    return;
                }
                clearTimeout(armTimer);
                all.disabled = true;
                all.textContent = "Verifying…";
                try {
                    await post("anticheat/lobby/all", {});
                } catch {}
                loadAnti();
            });
            box.appendChild(all);
            const small = (text, onClick) => {
                const b = el("button", "button", text);
                b.style.cssText = "font-size:13px;padding:4px 12px;margin-left:4px;";
                b.addEventListener("click", () => onClick(b));
                return b;
            };
            const decide = async (r, verdict, b) => {
                b.disabled = true;
                try {
                    await post("anticheat/lobby", { id: r.id, verdict });
                } catch {}
                loadAnti();
            };
            box.appendChild(table(
                [["Set", "num"], ["Player", "name"], ["Track", "name"], ["Time", "num"], ["Lobby"], [""]],
                list.map((r) => {
                    const actions = el("span");
                    actions.style.whiteSpace = "nowrap";
                    actions.appendChild(small("Watch", (b) => watchLobbyRun(r, b)));
                    actions.appendChild(inputsButton(() => post("anticheat/lobby/run", { id: r.id }), r));
                    actions.appendChild(small("Verify", (b) => decide(r, "verified", b)));
                    actions.appendChild(small("Hide", (b) => decide(r, "hidden", b)));
                    return [fmt.dateTime(r.at), r.nickname || "Unnamed", trackName(r.track), raceTime(r.frames), r.lobby || "", actions];
                })));
        }
        body.insertBefore(box, before);
    }

    function saveInputs(recording, trackId, nickname, frames) {
        const text = window.__clipRecordingClass?.deserialize(recording)?.inputsText();
        if (!text) return false;
        const total = String(Math.floor(frames / 60000)).padStart(2, "0") + "." + String(Math.floor(frames / 1000) % 60).padStart(2, "0") + "." + String(frames % 1000).padStart(3, "0");
        const name = `${trackName(trackId).replace(/^Week \d+ · /, "")} - ${nickname || "Unnamed"} - ${total}.txt`.replace(/[\\/:*?"<>|]+/g, "_");
        const a = el("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        return true;
    }

    function inputsButton(fetchRun, r) {
        const b = el("button", "button", "Inputs");
        b.style.cssText = "font-size:13px;padding:4px 12px;margin-left:4px;";
        b.addEventListener("click", async () => {
            b.disabled = true;
            let run = null;
            try {
                run = await fetchRun();
            } catch {}
            b.disabled = false;
            if (!run?.recording || !saveInputs(run.recording, r.track, r.nickname, r.frames)) b.textContent = "No recording";
        });
        return b;
    }

    // The input habits Check run shows, from the export's "frame,keys" lines.
    function inputHabits(text, frames) {
        const down = new Map();
        const lengths = [];
        const changes = [];
        const starts = [];
        let keys = "";
        for (const line of text.trim().split("\n")) {
            const [at, now = ""] = line.split(",");
            const frame = Number(at);
            for (const k of new Set(keys + now)) {
                // Royale tracks press reset for a few ms on every run.
                if (k === "r" || now.includes(k) === keys.includes(k)) continue;
                changes.push(frame);
                if (now.includes(k)) {
                    down.set(k, frame);
                    if ("wasd".includes(k)) starts.push(frame);
                } else {
                    lengths.push(frame - down.get(k));
                }
            }
            keys = now;
        }
        const counts = new Map();
        for (const n of lengths) counts.set(n, (counts.get(n) || 0) + 1);
        const [topLength, topCount] = [...counts].sort((x, y) => y[1] - x[1])[0] ?? [0, 0];
        let busiest = 0;
        for (let i = 0, j = 0; i < changes.length; i++) {
            while (changes[i] - changes[j] >= 1000) j++;
            busiest = Math.max(busiest, i - j + 1);
        }
        let peak = 0;
        const seconds = new Map();
        for (let i = 0, j = 0; i < starts.length; i++) {
            while (starts[i] - starts[j] >= 1000) j++;
            peak = Math.max(peak, i - j + 1);
            const second = Math.floor(starts[i] / 1000);
            seconds.set(second, (seconds.get(second) || 0) + 1);
        }
        const perSecond = [...seconds.values()].sort((x, y) => x - y);
        return {
            peak,
            usual: perSecond[perSecond.length >> 1] ?? 0,
            presses: lengths.length,
            perSecond: changes.length / Math.max(frames / 1000, 0.001),
            busiest,
            shortest: lengths.length ? Math.min(...lengths) : null,
            fast: lengths.filter((n) => n < FLAG_FAST_PRESS_MS).length,
            topLength,
            topShare: lengths.length ? topCount / lengths.length : 0,
        };
    }

    function spell(ms) {
        if (ms == null) return "–";
        const s = Math.round(ms / 1000);
        if (s < 60) return s + " s";
        if (s < 3600) return Math.floor(s / 60) + " min " + (s % 60) + " s";
        if (s < 86400) return Math.floor(s / 3600) + " h " + Math.floor(s / 60) % 60 + " min";
        return Math.floor(s / 86400) + " d " + Math.floor(s / 3600) % 24 + " h";
    }

    // Reopening a run costs no request; anything the owner changes clears these.
    const checkCache = new Map();
    const compareCache = new Map();

    function keyChanges(text) {
        return text.trim().split("\n").map((line) => {
            const [at, keys = ""] = line.split(",");
            return [Number(at), keys];
        });
    }

    // How far two runs press exactly the same keys on exactly the same ms. People can't repeat that; an edited run does.
    function sameInputs(a, b) {
        let i = 0;
        while (i < a.length && i < b.length && a[i][0] === b[i][0] && a[i][1] === b[i][1]) i++;
        return { changes: i, until: i ? Math.min(a[i]?.[0] ?? Infinity, b[i]?.[0] ?? Infinity) : 0 };
    }

    function drawInputs(canvas, run, reference, scale, width) {
        const LANES = [["w", GOOD], ["a", ACCENT], ["s", BAD], ["d", GOLD]];
        const laneHeight = 6;
        canvas.width = width;
        canvas.height = (LANES.length + 1) * laneHeight;
        const g = canvas.getContext("2d");
        const end = (list, i, frames) => list[i + 1]?.[0] ?? frames;
        run.changes.forEach(([at, keys], i) => {
            const x = at * scale;
            const w = Math.max(1, (end(run.changes, i, run.frames) - at) * scale);
            LANES.forEach(([key, color], lane) => {
                if (!keys.includes(key)) return;
                g.fillStyle = color;
                g.fillRect(x, lane * laneHeight, w, laneHeight - 1);
            });
        });
        if (!reference || reference === run) return;
        let i = -1;
        let j = -1;
        const a = run.changes;
        const b = reference.changes;
        g.fillStyle = "#ffffff";
        for (let at = 0; at < Math.min(run.frames, reference.frames);) {
            while (a[i + 1]?.[0] <= at) i++;
            while (b[j + 1]?.[0] <= at) j++;
            const next = Math.min(a[i + 1]?.[0] ?? Infinity, b[j + 1]?.[0] ?? Infinity, Math.min(run.frames, reference.frames));
            if ((a[i]?.[1] ?? "") !== (b[j]?.[1] ?? "")) g.fillRect(at * scale, LANES.length * laneHeight, Math.max(1, (next - at) * scale), laneHeight - 1);
            at = next;
        }
    }

    function watchGhosts(run, picked) {
        const panelOpen = !!ui.overlay;
        closeCheck();
        if (panelOpen) close();
        const back = () => {
            if (panelOpen) {
                ui.tab = "anticheat";
                open();
            }
            checkRun(run);
        };
        window.__nswsWatchRuns(picked.map((r) => ({
            trackId: run.track, recording: r.recording, carStyle: r.carStyle, frames: r.frames,
            nickname: (run.nickname || "Unnamed") + " " + raceTime(r.frames) + (r.rejected ? " rejected" : ""),
        })), back).then((started) => started || back(), back);
    }

    async function compareRuns(run, info, box, button) {
        const key = run.track + "|" + run.userId;
        let data = compareCache.get(key);
        if (!data) {
            button.disabled = true;
            box.replaceChildren(el("div", "nrc-empty", "Loading their runs…"));
            data = await post("anticheat/runs", { track: run.track, userId: run.userId }).catch(() => null);
            button.disabled = false;
            if (!data) {
                box.replaceChildren(el("div", "nrc-empty", "Couldn't load their runs."));
                return;
            }
            compareCache.set(key, data);
        }
        const kept = new Map(data.kept.map((r) => [r.id, r]));
        const list = info.history.map((h) => ({
            frames: h.frames, when: h.uploaded ?? h.at, hidden: h.state === "invalid",
            recording: kept.get(h.id)?.recording ?? (h.id === info.runId ? info.recording : null), carStyle: kept.get(h.id)?.car_style,
        }));
        if (!info.history.length && info.recording) list.push({ frames: run.frames, when: null, recording: info.recording });
        for (const r of data.rejected) list.push({ frames: r.frames, when: r.last, rejected: true, recording: r.recording });
        for (const r of list) {
            const text = r.recording ? window.__clipRecordingClass?.deserialize(r.recording)?.inputsText() : null;
            if (!text) continue;
            r.text = text;
            r.changes = keyChanges(text);
            r.habits = inputHabits(text, r.frames);
        }
        list.filter((r) => r.text).slice(0, COMPARE_SHOWN).forEach((r) => (r.on = true));
        let zoom = 1;

        const render = () => {
            box.replaceChildren();
            const picked = list.filter((r) => r.on);
            const reference = picked.find((r) => !r.rejected) ?? picked[0];
            const panel = card("Compare their runs", "list", "Fastest first. Only uploaded PBs exist, and Kodub deletes a beaten run, so ones beaten before v11.42 have no replay. Same inputs: how far a run presses the same keys on the same ms as the fastest one ticked, which people can't do.");
            panel.appendChild(table(
                [[""], ["Time", "num"], ["Uploaded", "num"], ["Presses", "num"], ["Keys/s", "num"], ["Fastest s", "num"], ["Shortest", "num"], ["Same inputs", "num"], [""]],
                list.map((r) => {
                    const tick = el("input");
                    tick.type = "checkbox";
                    tick.checked = !!r.on;
                    tick.disabled = !r.text;
                    tick.addEventListener("change", () => {
                        r.on = tick.checked;
                        render();
                    });
                    const time = raceTime(r.frames) + (r.rejected ? " rejected" : r.hidden ? " hidden" : "");
                    if (!r.text) return [tick, time, r.when ? fmt.dateTime(r.when) : "–", "No replay", "–", "–", "–", "–", ""];
                    const same = reference && reference !== r ? sameInputs(r.changes, reference.changes) : null;
                    const copied = el("span", null, same ? (same.until / 1000).toFixed(1) + " s, " + num(same.changes) + " keys" : "–");
                    if (same?.changes >= SAME_INPUTS_FLAG) copied.style.color = BAD;
                    const save = el("button", "button", "Inputs");
                    save.style.cssText = "font-size:13px;padding:4px 12px;";
                    save.addEventListener("click", () => saveInputs(r.recording, run.track, run.nickname, r.frames));
                    return [tick, time, r.when ? fmt.dateTime(r.when) : "–", num(r.habits.presses), r.habits.perSecond.toFixed(1), num(r.habits.peak),
                        r.habits.shortest != null ? r.habits.shortest + " ms" : "–", copied, save];
                })));
            const tools = el("div", "nrc-acts");
            if (picked.length) {
                const ghosts = el("button", "button", "Watch as ghosts");
                ghosts.addEventListener("click", () => watchGhosts(run, picked));
                tools.appendChild(ghosts);
                tools.appendChild(toggle([[1, "1x"], [4, "4x"], [16, "16x"]], zoom, (z) => {
                    zoom = z;
                    render();
                }));
            }
            panel.appendChild(tools);
            if (picked.length) {
                const longest = Math.max(...picked.map((r) => r.frames));
                const room = Math.max(300, box.clientWidth - 60);
                const width = Math.min(COMPARE_MAX_WIDTH, Math.ceil(room * zoom));
                const lanes = el("div", "lanes");
                lanes.appendChild(el("p", "nrc-sub", "Top to bottom: W green, A blue, S red, D gold. The white strip is where it differs from the fastest one ticked."));
                for (const r of picked) {
                    lanes.appendChild(el("div", "lane-name", raceTime(r.frames) + (r.rejected ? " rejected" : "") + (r === reference ? " (fastest ticked)" : "")));
                    const canvas = el("canvas");
                    drawInputs(canvas, r, reference, width / longest, width);
                    lanes.appendChild(canvas);
                }
                panel.appendChild(lanes);
            }
            box.appendChild(panel);
        };
        render();
        box.scrollIntoView({ block: "nearest" });
    }

    let sheet = null;
    function closeCheck() {
        sheet?.remove();
        sheet = null;
        window.removeEventListener("keydown", checkKeys, true);
    }

    function checkKeys(e) {
        if (e.key !== "Escape") return;
        e.stopImmediatePropagation();
        closeCheck();
    }

    async function boardAround(run, token) {
        const week = window.__nswsTrackWeek?.(run.track);
        const tag = week == null ? "" : "&nswsWeek=" + week + "&userToken=" + encodeURIComponent(token);
        const amount = Math.min(500, (run.position || 0) + 1);
        const response = await fetch(window.__nswsOwner.api + "v6/leaderboard?version=0.6.2&trackId=" + run.track + "&skip=0&amount=" + amount + "&onlyVerified=false" + tag, { credentials: "omit", cache: "no-store" });
        return response.ok ? response.json() : null;
    }

    function checkFlags(run, info, habits) {
        const flags = [];
        const add = (level, text) => flags.push({ level, text });
        if (habits) {
            if (habits.fast >= FLAG_FAST_PRESSES) add(BAD, num(habits.fast) + " key presses under " + FLAG_FAST_PRESS_MS + " ms. Top runs almost never have more than one.");
            if (habits.perSecond > FLAG_KEYS_PER_SECOND) add(BAD, habits.perSecond.toFixed(1) + " key changes a second. Top runs stay under 10.");
            if (habits.presses >= FLAG_MIN_PRESSES && habits.topShare >= FLAG_SAME_LENGTH_SHARE) add(BAD, Math.round(habits.topShare * 100) + "% of presses last exactly " + habits.topLength + " ms. Top runs stay at 25% or less.");
        }
        if (habits && habits.peak >= FLAG_BURST_PRESSES && habits.peak >= FLAG_BURST_RATIO * habits.usual) {
            add(BAD, habits.peak + " presses in one second, but " + habits.usual + " in a usual second. No ordinary run checked went above 16.");
        }
        const trips = TRIP_ORDER.filter((k) => (info.trips ?? []).some((r) => r.kind === k && !r.served));
        if (trips.length) add(BAD, "Tripwires: " + trips.map((k) => TRIPS[k]).join(", ") + ". Details below.");
        const self = info.run;
        if (self?.driven_ms != null && self.driven_ms < run.frames) add(BAD, "Their page drove " + spell(self.driven_ms) + " since the last PB, less than this run takes.");
        else if (self?.tries === 0) add(BAD, "Their page counted no attempts on this track since the last PB.");
        if (info.rejects.runs) add(GOLD, num(info.rejects.runs) + " rejected upload" + (info.rejects.runs === 1 ? "" : "s") + " from this player, " + num(info.rejects.total) + " tries.");
        if (info.hidden) add(GOLD, num(info.hidden) + " hidden run" + (info.hidden === 1 ? "" : "s") + " from this player.");
        if (info.player && info.player.hours < 1 && run.position && run.position <= 10) add(GOLD, "Top 10 with under an hour on the site.");
        return flags;
    }

    async function checkRun(run) {
        closeCheck();
        ensureStyle();
        const overlay = el("div");
        overlay.id = "nrc-check";
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) closeCheck();
        });
        const box = el("div", "nrc-sheet");
        box.appendChild(el("h1", null, run.nickname || "Unnamed"));
        const sub = (run.position ? "#" + num(run.position) + " · " : "") + raceTime(run.frames) + " · " + trackName(run.track);
        box.appendChild(el("p", "nrc-sub", sub));
        const content = el("div", "nrc-status", "Checking…");
        box.appendChild(content);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        sheet = overlay;
        window.addEventListener("keydown", checkKeys, true);

        const token = await window.__nswsOwner.token();
        const [info, board] = checkCache.get(run.id) ?? await Promise.all([
            post("anticheat/inspect", { id: run.id, track: run.track, userId: run.userId }).catch(() => null),
            run.position ? boardAround(run, token).catch(() => null) : null,
        ]);
        if (info) checkCache.set(run.id, [info, board]);
        if (sheet !== overlay) return;
        if (!info) {
            content.textContent = "Couldn't load this run.";
            return;
        }
        content.className = "";
        content.textContent = "";
        const text = info.recording ? window.__clipRecordingClass?.deserialize(info.recording)?.inputsText() : null;
        const habits = text ? inputHabits(text, run.frames) : null;

        const flags = checkFlags(run, info, habits);
        if (!flags.length) {
            const quiet = el("div", "nrc-smell", "Nothing stands out.");
            quiet.style.setProperty("--c", GOOD);
            content.appendChild(quiet);
        }
        for (const f of flags) {
            const row = el("div", "nrc-smell", f.text);
            row.style.setProperty("--c", f.level);
            content.appendChild(row);
        }

        const self = info.run;
        const older = info.history.filter((h) => h.frames > run.frames && h.state !== "invalid").sort((x, y) => x.frames - y.frames)[0];
        const tiles = el("div", "nrc-tiles");
        tiles.style.marginTop = "12px";
        tiles.appendChild(tile("Driving since last PB", self?.driven_ms != null ? spell(self.driven_ms) : "Not recorded",
            self?.driven_ms != null ? num(self.tries ?? 0) + " attempts, from their page" : "Only runs uploaded after this update"));
        tiles.appendChild(tile("Time since last PB", older?.uploaded && self?.uploaded ? spell(self.uploaded - older.uploaded) : "–",
            older ? (older.frames - run.frames) / 1000 + " s faster than " + raceTime(older.frames) : "No earlier PB on record"));
        if (older?.played_s != null && self?.played_s != null) tiles.appendChild(tile("Site time between PBs", spell((self.played_s - older.played_s) * 1000), "from the server, all tracks"));
        tiles.appendChild(tile("Total site time", info.player ? spell(info.player.hours * 3600000) : "–", info.player ? num(info.player.wrs ?? 0) + " WRs" : "No account found"));
        const entries = board?.entries ?? [];
        const at = entries.findIndex((e) => e.id === run.id);
        if (at >= 0) {
            const next = entries[at + 1];
            const first = entries[0];
            tiles.appendChild(tile("Lead over next place", next ? ((next.frames - run.frames) / 1000).toFixed(3) + " s" : "–", next ? next.nickname : ""));
            tiles.appendChild(tile("Behind first place", at ? ((run.frames - first.frames) / 1000).toFixed(3) + " s" : "It is first", at ? first.nickname : ""));
        }
        if (habits) {
            tiles.appendChild(tile("Key changes a second", habits.perSecond.toFixed(1), "busiest second: " + num(habits.busiest)));
            tiles.appendChild(tile("Fastest second", num(habits.peak) + " presses", "a usual second: " + num(habits.usual)));
            tiles.appendChild(tile("Shortest press", habits.shortest != null ? habits.shortest + " ms" : "–", num(habits.fast) + " under " + FLAG_FAST_PRESS_MS + " ms"));
            tiles.appendChild(tile("Commonest press", habits.topLength + " ms", Math.round(habits.topShare * 100) + "% of " + num(habits.presses)));
        } else {
            tiles.appendChild(tile("Inputs", "No recording", "Kodub drops a run once it's beaten"));
        }
        tiles.appendChild(tile("Anti-cheat", self ? self.state : "Not seen", self ? self.source + (info.lobby ? ", lobby " + info.lobby.lobby : "") : "Not an NSWS board, or never read"));
        tiles.appendChild(tile("Rejected uploads", num(info.rejects.runs), num(info.rejects.thisTrack) + " on this track"));
        content.appendChild(tiles);

        const names = (info.player?.names ?? []).filter((n) => n !== run.nickname);
        if (names.length) content.appendChild(el("p", "nrc-sub", "Also seen as: " + names.join(", ")));
        if (info.history.length) {
            const past = card("Their runs on this track", "list");
            past.appendChild(table(
                [["Time", "num"], ["State"], ["Uploaded", "num"], ["Driving", "num"], ["Attempts", "num"]],
                info.history.map((h) => [raceTime(h.frames), h.state === "invalid" ? "Hidden" : h.source === "held" ? "Kept here" : "Shown or replaced",
                    h.uploaded ? fmt.dateTime(h.uploaded) : "–", spell(h.driven_ms), h.tries ?? "–"])));
            content.appendChild(past);
        }
        if (info.trips?.length) {
            const trips = card("Tripwires on this player", "state_invalid");
            trips.appendChild(tripRows(info.trips));
            content.appendChild(trips);
        }

        const acts = el("div", "nrc-acts");
        const say = el("p", "nrc-sub");
        say.style.margin = "10px 0 0";
        if (text) {
            const save = el("button", "button", "Export inputs");
            save.addEventListener("click", () => saveInputs(info.recording, run.track, run.nickname, run.frames));
            acts.appendChild(save);
        }
        const compareBox = el("div", "nrc-compare");
        if (run.userId) {
            const compare = el("button", "button", "Compare runs");
            compare.addEventListener("click", () => compareRuns(run, info, compareBox, compare));
            acts.appendChild(compare);
        }
        const week = window.__nswsTrackWeek?.(run.track);
        if (week != null && !info.owner) {
            if (!run.hidden) {
                const hide = el("button", "button", "Hide run");
                hide.addEventListener("click", async () => {
                    hide.disabled = true;
                    const done = await post("anticheat/hide", { id: run.id, track: run.track, week, userId: run.userId, nickname: run.nickname, frames: run.frames }).catch(() => null);
                    if (!done?.ok) {
                        hide.disabled = false;
                        say.textContent = "Couldn't hide it. Try again in a moment.";
                        return;
                    }
                    hide.textContent = "Hidden";
                    checkCache.clear();
                    compareCache.clear();
                    document.querySelector('[data-rec="' + run.id + '"]')?.remove();
                    say.textContent = older ? "Hidden. They're back on " + raceTime(older.frames) + ". Everyone sees it within 5 minutes; Allow on Race Control's Anti-cheat tab undoes it." : "Hidden. No earlier PB on record, so they're off this board until they set a new time. Allow on Race Control's Anti-cheat tab undoes it.";
                    if (ui.tab === "anticheat" && ui.overlay) loadAnti();
                });
                acts.appendChild(hide);
            }
            if (run.userId) {
                let banned = info.banned;
                const ban = el("button", "button", banned ? "Lift track ban" : "Ban from track");
                ban.addEventListener("click", async () => {
                    ban.disabled = true;
                    const done = await post("anticheat/ban", { track: run.track, userId: run.userId, nickname: run.nickname, on: !banned }).catch(() => null);
                    ban.disabled = false;
                    if (!done?.ok) {
                        say.textContent = "That didn't work. Try again in a moment.";
                        return;
                    }
                    banned = !banned;
                    checkCache.clear();
                    ban.textContent = banned ? "Lift track ban" : "Ban from track";
                    say.textContent = banned ? "Banned from this track under any name. Everyone sees it within 5 minutes." : "Track ban lifted.";
                    if (ui.tab === "anticheat" && ui.overlay) loadAnti();
                });
                acts.appendChild(ban);
            }
        } else if (info.owner) {
            say.textContent = "This is your own run: the anti-cheat skips it, and it sets the medal times, so it can't be hidden here.";
        }
        const shut = el("button", "button", "Close");
        shut.addEventListener("click", closeCheck);
        acts.appendChild(shut);
        content.append(acts, say, compareBox);
    }

    function buildRunFinder() {
        const f = (ui.finder ??= { track: "", query: "", entries: null, status: "", shown: FINDER_PAGE });
        const box = card("Find a run", "list", "Pick a track to check, export, hide or ban from any run on its board. Every leaderboard row has the same Check button.");
        box.style.marginBottom = "14px";
        const row = el("div", "nrc-find");
        const select = el("select");
        select.appendChild(new Option("Pick a track", ""));
        for (const w of [...(window.__nswsWeeks || [])].reverse()) {
            for (const t of window.__nswsTracksForWeek ? window.__nswsTracksForWeek(w.week) : []) select.appendChild(new Option(trackName(t.id), t.id));
        }
        select.value = f.track;
        const input = el("input");
        input.placeholder = "Player name";
        input.autocomplete = "off";
        input.spellcheck = false;
        input.value = f.query;
        for (const type of ["keydown", "keyup", "keypress"]) input.addEventListener(type, (e) => e.stopPropagation());
        row.append(select, input);
        box.appendChild(row);
        const list = el("div");
        list.style.marginTop = "10px";
        box.appendChild(list);

        const draw = () => {
            list.textContent = "";
            if (f.status) list.appendChild(el("div", "nrc-empty", f.status));
            if (!f.entries) return;
            const needle = f.query.trim().toLowerCase();
            const hits = f.entries.map((e, i) => ({ e, position: i + 1 })).filter(({ e }) => e.id > 0 && !e.hidden && (e.nickname || "").toLowerCase().includes(needle));
            if (!hits.length) {
                list.appendChild(el("div", "nrc-empty", "No runs match."));
                return;
            }
            list.appendChild(table(
                [["#", "num"], ["Player", "name"], ["Time", "num"], [""]],
                hits.slice(0, f.shown).map(({ e, position }) => {
                    const check = el("button", "button", "Check");
                    check.style.cssText = "font-size:13px;padding:4px 12px;";
                    check.addEventListener("click", () => checkRun({ id: e.id, track: f.track, userId: e.userId, nickname: e.nickname, frames: e.frames, position }));
                    return [num(position), e.nickname || "Unnamed", raceTime(e.frames), check];
                })));
            if (hits.length > f.shown) {
                const more = el("button", "button", "Show more");
                more.style.cssText = "font-size:14px;padding:4px 14px;margin-top:8px;";
                more.addEventListener("click", () => {
                    f.shown += FINDER_PAGE;
                    draw();
                });
                list.appendChild(more);
            }
        };
        select.addEventListener("change", async () => {
            f.track = select.value;
            f.entries = null;
            f.shown = FINDER_PAGE;
            f.status = f.track ? "Loading the board…" : "";
            draw();
            if (!f.track) return;
            const picked = f.track;
            const data = await boardAround({ track: picked, position: 499 }, await window.__nswsOwner.token()).catch(() => null);
            if (f.track !== picked) return;
            f.entries = data?.entries ?? null;
            f.status = data ? "" : "Couldn't load the board.";
            draw();
        });
        input.addEventListener("input", () => {
            f.query = input.value;
            f.shown = FINDER_PAGE;
            draw();
        });
        draw();
        return box;
    }

    async function watchLobbyRun(r, b) {
        b.disabled = true;
        let run = null;
        try {
            run = await post("anticheat/lobby/run", { id: r.id });
        } catch {}
        b.disabled = false;
        if (!run || !window.__nswsWatchRun) {
            b.textContent = "No replay";
            return;
        }
        close();
        const back = () => {
            ui.tab = "anticheat";
            open();
        };
        const started = await window.__nswsWatchRun({ trackId: run.track, recording: run.recording, frames: run.frames, nickname: run.nickname, carStyle: run.carStyle }, back);
        if (!started) back();
    }

    function annName() {
        try {
            const slot = parseInt(localStorage.getItem("polytrack_v5_prod_user_slot") ?? "0", 10);
            const nick = JSON.parse(localStorage.getItem("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)))?.nickname;
            return typeof nick === "string" && nick.trim() ? nick.trim() : "Owner";
        } catch {
            return "Owner";
        }
    }

    async function loadAnnouncements() {
        try {
            setAnn(await post("announce/list", {}));
            ui.annError = null;
        } catch (err) {
            ui.annError = err;
        }
        if (ui.overlay && ui.tab === "announce") renderAnnLists();
    }

    function annStatus(text) {
        if (ui.annStatus) ui.annStatus.textContent = text;
    }

    function disarm(button) {
        clearTimeout(ui.annArmTimer);
        ui.annArmed = false;
        button.classList.remove("armed");
        button.textContent = "Send to everyone";
    }

    // The draft's poll answers, or null when it isn't a poll. Throws a message when it can't be sent.
    function annPoll() {
        const d = ui.annDraft;
        if (!d.poll) return null;
        const options = [];
        for (const o of d.options) {
            const text = o.trim();
            if (text && !options.some((x) => x.toLowerCase() === text.toLowerCase())) options.push(text);
        }
        if (options.length < 2) throw "A poll needs at least two different answers.";
        return options;
    }

    async function sendAnnouncement(button, textarea, count) {
        const d = ui.annDraft;
        const text = d.text.trim();
        if (!text) {
            annStatus(d.poll ? "Write the question first." : "Write a message first.");
            return;
        }
        let poll;
        try {
            poll = annPoll();
        } catch (problem) {
            annStatus(problem);
            return;
        }
        if (!ui.annArmed) {
            ui.annArmed = true;
            button.classList.add("armed");
            button.textContent = "Click again to send";
            ui.annArmTimer = setTimeout(() => disarm(button), 4000);
            return;
        }
        disarm(button);
        button.disabled = true;
        annStatus("Sending…");
        try {
            const data = await post("announce", { name: annName(), color: await annColor(), text, show: d.show, reach: d.reach, poll, pollChange: d.pollChange });
            setAnn(data);
            d.text = textarea.value = "";
            count();
            if (poll) {
                d.options = ["", ""];
                renderPollFields();
            }
            annStatus("Sent. " + (data.online === 1 ? "1 player is" : num(data.online) + " players are") + " online; they get it within a minute, instantly with the chat open.");
            window.__nswsAnnounce?.receive(data.current);
        } catch (err) {
            annStatus(err.status === 404 ? "The Worker hasn't been deployed with announcements yet." : "Couldn't send it. Try again in a moment.");
        }
        button.disabled = false;
        renderAnnLists();
    }

    async function stopAnnouncement(button) {
        button.disabled = true;
        try {
            const data = await post("announce/stop", {});
            setAnn(data);
            if (data.stopped != null) window.__nswsAnnounce?.stop(data.stopped);
            annStatus("Stopped. Nobody new will get it, and it leaves screens with their next beat.");
        } catch {
            annStatus("Couldn't stop it. Try again in a moment.");
        }
        renderAnnLists();
    }

    async function closeVoting(id, button) {
        button.disabled = true;
        try {
            setAnn(await post("announce/close-poll", { id }));
            annStatus("Voting closed. Players who still have the poll open see the final results.");
        } catch {
            annStatus("Couldn't close voting. Try again in a moment.");
        }
        renderAnnLists();
    }

    function pollActions(r, extra) {
        const row = el("div", "nrc-pollacts");
        if (extra) row.appendChild(extra);
        if (r.open) {
            const close = el("button", "button", "Close voting");
            close.addEventListener("click", () => closeVoting(r.id, close));
            row.appendChild(close);
        }
        return row;
    }

    function pollTiles(r) {
        const sum = r.votes.reduce((s, n) => s + n, 0);
        const tiles = el("div", "nrc-tiles");
        tiles.style.cssText = "margin:12px 0;grid-template-columns:repeat(3,minmax(0,1fr));";
        tiles.appendChild(tile("Votes", num(sum), num(r.seen) + " saw it"));
        tiles.appendChild(tile("Voting", r.open ? "Open" : "Closed", r.open ? "until you close it, up to 7 days" : ""));
        tiles.appendChild(tile("Changing votes", r.change ? "Allowed" : "Off"));
        return tiles;
    }

    // The owner's name colour in the chat, so an announcement looks like their chat messages.
    async function annColor() {
        return (await window.__nswsChat?.ownColor?.().catch(() => null)) || ACCENT;
    }

    function annLine(a) {
        const line = el("div", "nrc-annline");
        line.style.setProperty("--c", a.color || ACCENT);
        line.append(el("b", null, a.name), ": " + a.text);
        if (a.poll) line.appendChild(pollBars(a));
        return line;
    }

    function pollBars(a) {
        const sum = a.votes.reduce((s, n) => s + n, 0);
        const list = el("div", "nrc-bars");
        a.poll.forEach((option, i) => {
            const r = el("div", "nrc-bar");
            const lab = el("div", "lab", option);
            lab.title = option;
            const track = el("div", "track");
            const fill = el("div", "fill");
            fill.style.width = (sum ? (a.votes[i] / sum) * 100 : 0) + "%";
            track.appendChild(fill);
            r.append(lab, track, el("div", "val", num(a.votes[i]) + (sum ? " · " + Math.round((a.votes[i] / sum) * 100) + "%" : "")));
            list.appendChild(r);
        });
        return list;
    }

    function pollSummary(r) {
        const sum = r.votes.reduce((s, n) => s + n, 0);
        const span = el("span", "poll", "poll · " + (sum === 1 ? "1 vote" : num(sum) + " votes") + (r.open ? " · open" : ""));
        span.title = r.poll.map((o, i) => o + ": " + r.votes[i]).join("\n");
        return span;
    }

    function renderPollFields() {
        const d = ui.annDraft;
        const box = ui.annPollBox;
        if (!box) return;
        box.style.display = d.poll ? "" : "none";
        if (ui.annChangeField) ui.annChangeField.style.display = d.poll ? "" : "none";
        if (ui.annShowField) ui.annShowField.style.display = d.poll ? "none" : "";
        const list = box.lastChild;
        list.textContent = "";
        d.options.forEach((value, i) => {
            const row = el("div", "nrc-find");
            const input = el("input");
            input.maxLength = POLL_TEXT;
            input.placeholder = "Answer " + (i + 1);
            input.value = value;
            input.addEventListener("input", () => (d.options[i] = input.value));
            for (const type of ["keydown", "keyup", "keypress"]) input.addEventListener(type, (e) => e.stopPropagation());
            row.appendChild(input);
            if (d.options.length > 2) {
                const remove = el("button", "button", "Remove");
                remove.addEventListener("click", () => {
                    d.options.splice(i, 1);
                    renderPollFields();
                });
                row.appendChild(remove);
            }
            list.appendChild(row);
        });
        if (d.options.length < POLL_MAX) {
            const add = el("button", "button", "Add an answer");
            add.style.alignSelf = "flex-start";
            add.addEventListener("click", () => {
                d.options.push("");
                renderPollFields();
                list.querySelectorAll("input")[d.options.length - 1]?.focus();
            });
            list.appendChild(add);
        }
    }

    function buildAnnounce() {
        const d = ui.annDraft;
        const root = el("div");
        const grid = el("div", "nrc-compose");

        const form = card("New announcement", "invite", "Shows at the top of every player's screen like a chat message from you, then fades away. Each player sees it once. Links starting with https:// or www. can be clicked. Turn on Poll to ask a question with up to ten answers.");
        const field = el("div", "nrc-field");
        const label = el("label");
        const counter = el("span");
        label.append(el("span", null, "Message"), counter);
        const textarea = el("textarea");
        textarea.maxLength = ANN_MAX;
        textarea.placeholder = "Week 10 is live! Go set some times.";
        textarea.value = d.text;
        const count = () => {
            counter.textContent = [...textarea.value].length + " / " + ANN_MAX;
        };
        count();
        textarea.addEventListener("input", () => {
            d.text = textarea.value;
            count();
        });
        for (const type of ["keydown", "keyup", "keypress"]) textarea.addEventListener(type, (e) => e.stopPropagation());
        field.append(label, textarea);
        form.appendChild(field);

        const option = (title, picker) => {
            const f = el("div", "nrc-field");
            f.append(el("label", null, title), picker);
            form.appendChild(f);
            return f;
        };
        option("Poll", toggle([[false, "Off"], [true, "On"]], d.poll, (k) => {
            d.poll = k;
            renderPollFields();
        }));
        ui.annPollBox = el("div", "nrc-field");
        ui.annPollBox.append(el("label", null, "Answers (players pick one; the poll stays on their screen until they close it)"), el("div", "nrc-opts"));
        form.appendChild(ui.annPollBox);
        ui.annChangeField = option("Players can change their vote", toggle([[false, "Off"], [true, "On"]], d.pollChange, (k) => (d.pollChange = k)));
        ui.annShowField = option("On screen for", toggle(ANN_SHOW, d.show, (k) => (d.show = k)));
        option("Who gets it", toggle(ANN_REACH, d.reach, (k) => (d.reach = k)));
        renderPollFields();

        const buttons = el("div", "nrc-send");
        const preview = el("button", "button", "Preview");
        preview.addEventListener("click", async () => {
            const text = d.text.trim();
            if (!text) return annStatus(d.poll ? "Write the question first." : "Write a message first.");
            let poll;
            try {
                poll = annPoll();
            } catch (problem) {
                return annStatus(problem);
            }
            window.__nswsAnnounce?.preview({ name: annName(), color: await annColor(), text, show: d.show, poll });
            annStatus("Only you can see a preview" + (poll ? "; a vote in it isn't counted." : "."));
        });
        const send = el("button", "button go", "Send to everyone");
        send.addEventListener("click", () => sendAnnouncement(send, textarea, count));
        buttons.append(preview, send);
        form.appendChild(buttons);
        ui.annStatus = el("p", "nrc-sub");
        ui.annStatus.style.margin = "12px 0 0";
        form.appendChild(ui.annStatus);

        ui.annLive = card("On screen now", "graph");
        grid.append(form, ui.annLive);
        root.appendChild(grid);
        ui.annDetail = card("Poll results", "graph");
        ui.annDetail.style.marginBottom = "14px";
        root.appendChild(ui.annDetail);
        ui.annList = card("Recent announcements", "list");
        root.appendChild(ui.annList);
        root.appendChild(el("div", "nrc-foot", "Owner only. Players with the chat open get it instantly; everyone else with their next beat, within a minute. A newer announcement replaces the live one."));
        return root;
    }

    function renderAnnLists() {
        if (!ui.annLive) return;
        for (const box of [ui.annLive, ui.annList, ui.annDetail]) {
            while (box.children.length > 1) box.lastChild.remove();
        }
        if (!ui.ann) {
            ui.annLive.appendChild(el("div", "nrc-empty", ui.annError ? "Couldn't load announcements." : "Loading…"));
            return;
        }
        const a = ui.ann;
        const live = a.list.find((r) => r.live);
        if (!live) {
            ui.annLive.appendChild(el("div", "nrc-empty", "Nothing live right now."));
        } else {
            ui.annLive.appendChild(annLine(live));
            const tiles = el("div", "nrc-tiles");
            tiles.style.cssText = "margin:12px 0;grid-template-columns:repeat(3,minmax(0,1fr));";
            tiles.appendChild(tile("Seen by", num(live.seen), num(live.online) + " online when sent"));
            tiles.appendChild(tile("Likes", num(live.likes ?? 0)));
            tiles.appendChild(tile("Reaches new players", "until " + fmt.time(live.until), fmt.date(live.until)));
            ui.annLive.appendChild(tiles);
            const stop = el("button", "button", "Stop it");
            stop.style.fontSize = "18px";
            stop.addEventListener("click", () => stopAnnouncement(stop));
            ui.annLive.appendChild(live.poll ? pollActions(live, stop) : stop);
        }
        const picked = a.list.find((r) => r.id === ui.annPick && r.poll);
        ui.annDetail.style.display = picked ? "" : "none";
        if (picked) {
            ui.annDetail.appendChild(el("p", "nrc-sub", "Sent " + fmt.dateTime(picked.at) + (picked.live ? ", live now" : "")));
            ui.annDetail.appendChild(annLine(picked));
            ui.annDetail.appendChild(pollTiles(picked));
            const hide = el("button", "button", "Hide");
            hide.addEventListener("click", () => {
                ui.annPick = null;
                renderAnnLists();
            });
            ui.annDetail.appendChild(pollActions(picked, hide));
        }
        if (!a.list.length) {
            ui.annList.appendChild(el("div", "nrc-empty", "No announcements yet."));
            return;
        }
        ui.annList.appendChild(table(
            [["Sent", "num"], ["Message", "name"], ["Shown", "num"], ["Seen by", "num"], ["Likes", "num"], ["Status"]],
            a.list.map((r) => {
                const msg = el("span", null, r.text);
                msg.title = r.text;
                const status = r.live ? "Live" : r.stopped != null && r.stopped < r.until ? "Stopped" : "Ended";
                const cell = r.poll ? el("span") : msg;
                if (r.poll) cell.append(msg, pollSummary(r));
                return [fmt.dateTime(r.at), cell, r.poll ? "Poll" : r.show + "s", num(r.seen) + " / " + num(r.online), num(r.likes ?? 0), status];
            })));
        ui.annList.querySelectorAll("tbody tr").forEach((tr, i) => {
            const r = a.list[i];
            if (!r?.poll) return;
            tr.classList.add("pick");
            if (r.id === ui.annPick) tr.classList.add("sel");
            tr.title = "Click to see the results";
            tr.addEventListener("click", () => {
                ui.annPick = ui.annPick === r.id ? null : r.id;
                renderAnnLists();
                if (ui.annPick) ui.annDetail.scrollIntoView({ block: "nearest", behavior: "smooth" });
            });
        });
    }

    function renderAnnounce(body) {
        if (!ui.annRoot) ui.annRoot = buildAnnounce();
        if (ui.annRoot.parentNode !== body) {
            body.textContent = "";
            body.appendChild(ui.annRoot);
        }
        renderAnnLists();
    }

    function tagChip(id) {
        return window.__nswsTags?.chip(id) || el("span", null, id);
    }

    async function loadTags() {
        try {
            ui.tags = await post("tagadmin", {});
            cachePut("tags", ui.tags);
            ui.tagsError = null;
        } catch (err) {
            ui.tagsError = err;
        }
        if (ui.overlay && ui.tab === "tags") renderTagLists();
    }

    // Opens one player, by account (a search result) or by their exact nickname.
    async function findPlayer(by) {
        if (!by || ui.tagsBusy) return;
        ui.tagsBusy = true;
        ui.tagsNote = "Looking…";
        renderTagLists();
        try {
            ui.tagsFound = await post("tagadmin/lookup", by);
            ui.tagsNote = "";
        } catch (err) {
            ui.tagsFound = null;
            ui.tagsNote = err.status === 404 ? "Nobody on the site has that nickname." : "Couldn't look that up. Try again in a moment.";
        }
        ui.tagsBusy = false;
        renderTagLists();
    }

    // Compared the way the Worker compares names: no case, width variants or spaces.
    const NAME_IGNORED = /[\p{Cc}\p{Cf}\p{Z}\s]/gu;
    function nameChars(text) {
        return [...String(text).normalize("NFKC").toLowerCase().replace(NAME_IGNORED, "")];
    }

    // The nickname with the letters that matched the search in gold: the typed text as one
    // run if it's in there, otherwise its letters in order.
    function highlighted(name, query) {
        const q = nameChars(query);
        const keys = [];
        [...name].forEach((ch, i) => {
            for (const c of nameChars(ch)) keys.push({ c, i });
        });
        const marked = new Set();
        let at = -1;
        for (let start = 0; start + q.length <= keys.length && at < 0; start++) {
            if (q.every((c, j) => keys[start + j].c === c)) at = start;
        }
        if (at >= 0) {
            for (let j = 0; j < q.length; j++) marked.add(keys[at + j].i);
        } else {
            let j = 0;
            for (const k of keys) {
                if (j < q.length && k.c === q[j]) {
                    marked.add(k.i);
                    j++;
                }
            }
            if (j < q.length) marked.clear();
        }
        const out = el("span", "who");
        let run = "";
        let runMarked = false;
        const flush = () => {
            if (run) out.appendChild(runMarked ? el("mark", null, run) : document.createTextNode(run));
            run = "";
        };
        [...name].forEach((ch, i) => {
            if (marked.has(i) !== runMarked) {
                flush();
                runMarked = marked.has(i);
            }
            run += ch;
        });
        flush();
        return out;
    }

    // A type-ahead over every name an account has been seen with (tagadmin/search). onPick gets the chosen
    // result ({ userId, nickname, matched, ... }); onText gets the typed text when nothing matched.
    function playerSearch({ placeholder, query = "", onInput, onPick, onText }) {
        const s = { query, hits: null, sel: 0, note: "", seq: 0, timer: 0 };
        const row = el("div", "nrc-find");
        const input = el("input");
        input.placeholder = placeholder;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.value = query;
        const go = el("button", "button", "Find");
        const box = el("div", "nrc-hits");

        function render() {
            box.textContent = "";
            if (s.note) box.appendChild(el("div", "none", s.note));
            (s.hits || []).forEach((hit, i) => {
                const b = el("button", "nrc-hit" + (i === s.sel ? " sel" : ""));
                const shown = hit.matched && hit.matched !== hit.nickname;
                b.appendChild(highlighted(hit.nickname, shown ? "" : s.query));
                if (shown) {
                    const alt = el("span", "alt", "seen as ");
                    alt.appendChild(highlighted(hit.matched, s.query));
                    b.appendChild(alt);
                }
                const chips = el("span", "chips");
                for (const id of new Set([hit.equipped, ...(hit.granted ?? [])].filter(Boolean))) chips.appendChild(tagChip(id));
                b.appendChild(chips);
                b.addEventListener("mouseenter", () => {
                    s.sel = i;
                    for (const other of box.querySelectorAll(".nrc-hit")) other.classList.toggle("sel", other === b);
                });
                b.addEventListener("click", () => pick(hit));
                box.appendChild(b);
            });
        }

        function search() {
            clearTimeout(s.timer);
            const q = s.query.trim();
            if (!q) {
                s.seq++;
                s.hits = null;
                s.note = "";
                render();
                return;
            }
            s.timer = setTimeout(async () => {
                const seq = ++s.seq;
                try {
                    const data = await post("tagadmin/search", { query: q });
                    if (seq !== s.seq || !ui.overlay) return;
                    s.hits = data.results;
                    s.note = data.results.length ? "" : "Nobody's name has those letters.";
                } catch (err) {
                    if (seq !== s.seq || !ui.overlay) return;
                    s.hits = [];
                    s.note = err.status === 404 ? "The Worker hasn't been deployed with search yet." : "Couldn't search. Try again in a moment.";
                }
                s.sel = 0;
                render();
            }, 150);
        }

        function pick(hit) {
            s.seq++;
            clearTimeout(s.timer);
            s.query = input.value = hit.nickname;
            onInput?.(s.query);
            s.hits = null;
            s.note = "";
            render();
            onPick(hit);
        }

        function choose() {
            const hits = s.hits || [];
            if (hits.length) pick(hits[Math.min(s.sel, hits.length - 1)]);
            else if (s.query.trim()) onText(s.query.trim());
        }

        input.addEventListener("input", () => {
            s.query = input.value;
            onInput?.(s.query);
            search();
        });
        input.addEventListener("keydown", (e) => {
            const hits = s.hits || [];
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                if (!hits.length) return;
                e.preventDefault();
                s.sel = (s.sel + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
                render();
                box.querySelector(".nrc-hit.sel")?.scrollIntoView({ block: "nearest" });
            } else if (e.key === "Enter") {
                e.preventDefault();
                choose();
            }
        });
        for (const type of ["keydown", "keyup", "keypress"]) input.addEventListener(type, (e) => e.stopPropagation());
        go.addEventListener("click", choose);
        row.append(input, go);
        render();
        return { row, box };
    }

    async function changeTags(path, extra) {
        const found = ui.tagsFound;
        if (!found || ui.tagsBusy) return;
        ui.tagsBusy = true;
        renderTagLists();
        try {
            const data = await post(path, { userId: found.userId, ...extra });
            if (ui.tagsFound === found) Object.assign(found, data);
            ui.tagsNote = "Saved. Their next chat message shows it.";
        } catch {
            ui.tagsNote = "Couldn't save that. Try again in a moment.";
        }
        ui.tagsBusy = false;
        renderTagLists();
        loadTags();
    }

    function buildTags() {
        const root = el("div");
        const find = card("Find a player", "list", "Type any part of a player's name (or a name they used before) to give or take Discord roles, or to add bonus points.");
        const search = playerSearch({
            placeholder: "A few letters of their name",
            query: ui.tagsQuery,
            onInput: (q) => {
                ui.tagsQuery = q;
            },
            onPick: (hit) => findPlayer({ userId: hit.userId }),
            onText: (q) => findPlayer({ nickname: q }),
        });
        find.append(search.row, search.box);
        ui.tagsWho = el("div", "nrc-who");
        find.appendChild(ui.tagsWho);
        root.appendChild(find);
        ui.tagsLists = el("div");
        root.appendChild(ui.tagsLists);
        root.appendChild(el("div", "nrc-foot", "Owner only. Discord roles here match the roles in the Discord server; giving one here doesn't change anything on Discord. A player earns a referral point once the friend who used their code uploads a run on an NSWS track."));
        return root;
    }

    function renderWho() {
        const box = ui.tagsWho;
        box.textContent = "";
        const f = ui.tagsFound;
        if (f) {
            const st = f.state;
            box.appendChild(el("h3", null, f.nickname));
            box.appendChild(el("div", "line", num(st.referrals) + " referrals · " + num(st.pending) + " waiting · " + num(st.points) + " points"
                + (st.bonus ? " (" + (st.bonus > 0 ? "+" : "") + num(st.bonus) + " bonus)" : "")
                + (st.referredBy ? " · joined with " + st.referredBy.nickname + "'s code" : "")));
            const wearing = el("div", "line", "Wearing:");
            wearing.appendChild(st.equipped ? tagChip(st.equipped) : el("span", null, "no role"));
            box.appendChild(wearing);
            const owned = el("div", "line", "Has:");
            if (!st.owned.length) owned.appendChild(el("span", null, "nothing yet"));
            for (const id of st.owned) owned.appendChild(tagChip(id));
            box.appendChild(owned);
            const grants = el("div", "nrc-grants");
            for (const t of (window.__nswsTags?.catalog ?? []).filter((t) => t.group === "discord")) {
                const on = f.granted.includes(t.id);
                const b = el("button", "button nrc-grant" + (on ? " on" : ""));
                b.append(tagChip(t.id), on ? "Take away" : "Give");
                b.title = t.need;
                b.disabled = ui.tagsBusy;
                b.addEventListener("click", () => changeTags("tagadmin/grant", { tag: t.id, on: !on }));
                grants.appendChild(b);
            }
            box.appendChild(grants);
            const bonus = el("div", "nrc-find");
            const amount = el("input", "small");
            amount.type = "number";
            amount.step = "1";
            amount.value = "1";
            for (const type of ["keydown", "keyup", "keypress"]) amount.addEventListener(type, (e) => e.stopPropagation());
            const add = el("button", "button", "Add bonus points");
            add.title = "A negative number takes points away";
            add.disabled = ui.tagsBusy;
            add.addEventListener("click", () => {
                const n = Math.trunc(Number(amount.value));
                if (Number.isSafeInteger(n) && n !== 0) changeTags("tagadmin/bonus", { amount: n });
            });
            bonus.append(amount, add);
            box.appendChild(bonus);
        }
        if (ui.tagsNote) box.appendChild(el("p", "nrc-sub", ui.tagsNote));
    }

    function renderTagLists() {
        if (!ui.tagsLists) return;
        renderWho();
        const box = ui.tagsLists;
        box.textContent = "";
        if (!ui.tags) {
            box.appendChild(el("div", "nrc-empty", ui.tagsError
                ? (ui.tagsError.status === 404 ? "The Worker hasn't been deployed with roles yet." : "Couldn't load roles.")
                : "Loading…"));
            return;
        }
        const t = ui.tags;
        const tiles = el("div", "nrc-tiles");
        tiles.style.marginTop = "14px";
        tiles.appendChild(tile("Codes used", num(t.referrals), num(t.referrals - t.confirmed) + " still waiting for a first run"));
        tiles.appendChild(tile("Referral points earned", num(t.confirmed)));
        const popular = t.bought[0] ? window.__nswsTags?.catalog.find((c) => c.id === t.bought[0].tag)?.label ?? t.bought[0].tag : null;
        tiles.appendChild(tile("Roles bought", num(t.bought.reduce((n, b) => n + b.count, 0)), popular ? "Most popular: " + popular : "None yet"));
        tiles.appendChild(tile("Discord roles given", num(t.grants.length)));
        box.appendChild(tiles);
        const grid = el("div", "nrc-grid2");
        const given = card("Discord roles given", "trophy");
        if (!t.grants.length) given.appendChild(el("div", "nrc-empty", "None yet."));
        else {
            given.appendChild(table([["Player", "name"], ["Role"], ["Given", "num"], [""]], t.grants.map((g) => {
                const take = el("button", "button", "Take away");
                take.style.cssText = "margin:0;font-size:13px;padding:4px 10px;";
                take.addEventListener("click", async () => {
                    take.disabled = true;
                    try {
                        await post("tagadmin/grant", { userId: g.userId, tag: g.tag, on: false });
                    } catch {}
                    if (ui.tagsFound?.userId === g.userId) ui.tagsFound.granted = ui.tagsFound.granted.filter((id) => id !== g.tag);
                    loadTags();
                });
                return [g.nickname, tagChip(g.tag), fmt.date(g.at), take];
            })));
        }
        const top = card("Top recruiters", "invite");
        if (!t.top.length) top.appendChild(el("div", "nrc-empty", "Nobody has used a code yet."));
        else top.appendChild(table([["#", "rank"], ["Player", "name"], ["Referrals", "num"], ["Waiting", "num"]],
            t.top.map((r, i) => [String(i + 1), r.nickname, num(r.referrals), num(r.pending)])));
        grid.append(given, top);
        box.appendChild(grid);
    }

    function renderTagsTab(body) {
        if (!ui.tagsRoot) ui.tagsRoot = buildTags();
        if (ui.tagsRoot.parentNode !== body) {
            body.textContent = "";
            body.appendChild(ui.tagsRoot);
        }
        renderTagLists();
    }

    async function loadBans() {
        try {
            ui.bans = await post("ipban", {});
            cachePut("bans", ui.bans);
            ui.bansError = null;
        } catch (err) {
            ui.bansError = err;
        }
        if (ui.overlay && ui.tab === "bans") renderBanLists();
    }

    async function changeBans(path, extra, done) {
        ui.bansNote = "Saving…";
        renderBanLists();
        try {
            const data = await post(path, extra);
            if (data.error === "self") {
                ui.bansNote = path === "ipban/user/ban" ? "That's your own account, so it wasn't banned." : "That's your own address, so it wasn't banned.";
            } else {
                ui.bans = data;
                cachePut("bans", data);
                ui.bansNote = done;
                if (path === "ipban/ban" || path === "ipban/user/ban") ui.bansReason.value = "";
            }
        } catch (err) {
            ui.bansNote = err.status === 400 && path === "ipban/ban" ? "That isn't an IP address." : "Couldn't save that. Try again in a moment.";
        }
        renderBanLists();
    }

    function banInput(placeholder) {
        const input = el("input");
        input.placeholder = placeholder;
        input.autocomplete = "off";
        input.spellcheck = false;
        for (const type of ["keydown", "keyup", "keypress"]) input.addEventListener(type, (e) => e.stopPropagation());
        return input;
    }

    function banButtons(target) {
        const box = el("div");
        box.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;";
        for (const [days, label] of BAN_TIMES) {
            const b = el("button", "button", label);
            b.style.cssText = "margin:0;font-size:13px;padding:4px 10px;";
            b.addEventListener("click", () => {
                const extra = target();
                if (extra) changeBans("ipban/ban", { ...extra, days, reason: ui.bansReason.value }, "Banned. Other server copies pick it up within a few minutes.");
            });
            box.appendChild(b);
        }
        return box;
    }

    function accountBanButtons(userId, chat) {
        const box = el("div");
        box.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;align-items:center;";
        box.appendChild(el("span", null, chat ? "Chat ban" : "Ban"));
        for (const [days, label] of BAN_TIMES) {
            const b = el("button", "button", label);
            b.style.cssText = "margin:0;font-size:13px;padding:4px 10px;";
            b.addEventListener("click", () => changeBans("ipban/user/ban", { userId, chat, days, reason: ui.bansReason.value },
                (chat ? "Banned from the chat." : "Account banned.") + " Other server copies pick it up within a few minutes."));
            box.appendChild(b);
        }
        return box;
    }

    function buildBans() {
        const root = el("div");
        const message = card("Ban message", "list", "Optional. Goes with the next ban you press, and they see it in the ban notice.");
        const messageRow = el("div", "nrc-find");
        ui.bansReason = banInput("Ban message");
        ui.bansReason.maxLength = 200;
        ui.bansReason.spellcheck = true;
        messageRow.appendChild(ui.bansReason);
        message.appendChild(messageRow);

        const typed = card("Ban an address", "list", "Only for a real IP address you already know. The address ids shown on this tab aren't IPs: ban those with the buttons on their row.");
        const typedInput = banInput("IP address");
        const typedRow = el("div", "nrc-find");
        typedRow.appendChild(typedInput);
        typed.append(typedRow, banButtons(() => {
            const ip = typedInput.value.trim();
            if (!ip) return null;
            typedInput.value = "";
            return { ip };
        }));

        const account = card("Find a player", "list", "Type any part of their name (or a name they used before), or paste their user id. Ban their account, or any address it played from. An account ban hides their runs from every board and all standings and stops uploads; a chat ban only stops them posting in the chat. Either way they can't rename or delete the profile while it lasts.");
        const findAccount = async (query) => {
            ui.bansNote = "Looking…";
            renderBanLists();
            try {
                ui.bansAccount = { typed: query.nickname ?? null, ...(await post("ipban/user/lookup", query)) };
                ui.bansNote = "";
            } catch {
                ui.bansNote = "Couldn't look that up. Try again in a moment.";
            }
            renderBanLists();
        };
        const accountSearch = playerSearch({
            placeholder: "A few letters of their name, or their user id",
            onPick: (hit) => findAccount({ userId: hit.userId }),
            onText: (q) => findAccount(/^[0-9a-f]{64}$/i.test(q) ? { userId: q.toLowerCase() } : { nickname: q }),
        });
        account.append(accountSearch.row, accountSearch.box);
        ui.bansAccountBox = el("div");
        account.appendChild(ui.bansAccountBox);

        ui.bansNoteBox = el("div", "nrc-sub");
        ui.bansListBox = el("div");
        root.append(message, account, typed, ui.bansNoteBox, ui.bansListBox);
        return root;
    }

    function renderBanLists() {
        if (!ui.bansRoot) return;
        const banned = new Map((ui.bans?.bans ?? []).map((b) => [b.hash, b]));
        const users = new Map((ui.bans?.users ?? []).map((b) => [b.userId, b]));
        const accountBox = ui.bansAccountBox;
        accountBox.textContent = "";
        const target = ui.bansAccount?.found;
        const addresses = ui.bansAccount?.addresses ?? [];
        if (ui.bansAccount && !target && !addresses.length) {
            accountBox.appendChild(el("div", "nrc-empty", "Nobody has that name. Pick one from the list as you type."));
        } else if (target) {
            const names = el("div", null, target.names.join(", "));
            names.style.whiteSpace = "normal";
            const current = users.get(target.userId);
            const action = el("div");
            action.style.cssText = "display:flex;flex-direction:column;gap:4px;";
            if (current) action.appendChild(el("span", null, current.chat ? "Banned from the chat" : "Banned"));
            action.append(accountBanButtons(target.userId, false), accountBanButtons(target.userId, true));
            accountBox.appendChild(table([["Account"], ["Player", "name"], ["Names", "name"], ["Chats", "num"], [""]],
                [[target.userId.slice(0, 8), target.nickname || "", names, num(target.chats), action]]));
        }
        if (ui.bansAccount && (target || addresses.length)) {
            const who = target?.nickname || ui.bansAccount.typed;
            accountBox.appendChild(el("h3", null, "Addresses they played from"));
            if (!addresses.length) {
                accountBox.appendChild(el("div", "nrc-empty", "No address saved for their names. Only visits made after IP bans went live have one."));
            } else {
                accountBox.appendChild(el("div", "nrc-sub", "The site never keeps real IPs, only a one-way hash, so each address shows as a short id. Ban it with the buttons on its row."));
                accountBox.appendChild(table([["Address id"], ["Last seen", "num"], ["Visits", "num"], ["Where"], ["Names on it", "name"], ["IP ban"]], addresses.map((m) => {
                    const names = el("div", null, m.names.join(", "));
                    names.style.whiteSpace = "normal";
                    if (m.people > 3) {
                        const warn = el("div", null, m.people + " browsers use this address. It may be a school or workplace.");
                        warn.style.color = GOLD;
                        names.appendChild(warn);
                    }
                    const action = banned.has(m.hash) ? el("span", null, "Banned") : banButtons(() => ({ hash: m.hash, who }));
                    return [m.hash.slice(0, 8), fmt.dateTime(m.last), num(m.visits), [m.country, m.device, m.browser].filter(Boolean).join(" · "), names, action];
                })));
            }
        }
        ui.bansNoteBox.textContent = ui.bansNote || "";
        const list = ui.bansListBox;
        list.textContent = "";
        const accounts = card("Banned accounts", "list", "Banned: they can still play, but their runs are off every board and all standings, nothing they drive uploads, no chat, and a notice on their next visit. Chat only: they can't post in the chat. Neither can change name or country, or delete or import a profile.");
        if (ui.bansError && !ui.bans) accounts.appendChild(el("div", "nrc-empty", "Couldn't load the list. Press Refresh."));
        else if (!ui.bans) accounts.appendChild(el("div", "nrc-empty", "Loading…"));
        else if (!users.size) accounts.appendChild(el("div", "nrc-empty", "No account is banned."));
        else accounts.appendChild(table([["Account"], ["Player", "name"], ["Ban"], ["Hidden names", "name"], ["Message", "name"], ["Banned", "num"], ["Ends", "num"], [""]], [...users.values()].map((b) => {
            const lift = el("button", "button", "Unban");
            lift.style.cssText = "margin:0;font-size:13px;padding:4px 10px;";
            lift.addEventListener("click", () => changeBans("ipban/user/unban", { userId: b.userId }, "Unbanned. Other server copies pick it up within a few minutes."));
            const reason = el("div", null, b.reason || "");
            reason.style.cssText = "white-space:normal;overflow-wrap:anywhere;";
            const hidden = el("div", null, b.chat ? "" : (b.names ?? []).join(", "));
            hidden.style.cssText = "white-space:normal;overflow-wrap:anywhere;";
            return [b.userId.slice(0, 8), b.who || "", b.chat ? "Chat only" : "Banned", hidden, reason, fmt.date(b.at), b.until ? fmt.dateTime(b.until) : "Never", lift];
        })));
        list.appendChild(accounts);
        const c = card("Banned addresses", "list", "A banned address can still play and read leaderboards, but nothing it drives uploads, and it can't reach chat or cups, change a name or country, or delete or import a profile. Cups already running keep their connection until it drops. Hidden names, and the accounts that used them under any later name, are off every board and all standings until the ban ends.");
        if (ui.bansError && !ui.bans) c.appendChild(el("div", "nrc-empty", "Couldn't load the list. Press Refresh."));
        else if (!ui.bans) c.appendChild(el("div", "nrc-empty", "Loading…"));
        else if (!banned.size) c.appendChild(el("div", "nrc-empty", "Nobody is banned."));
        else c.appendChild(table([["Address id"], ["Player", "name"], ["Hidden names", "name"], ["Message", "name"], ["Banned", "num"], ["Ends", "num"], [""]], ui.bans.bans.map((b) => {
            const lift = el("button", "button", "Unban");
            lift.style.cssText = "margin:0;font-size:13px;padding:4px 10px;";
            lift.addEventListener("click", () => changeBans("ipban/unban", { hash: b.hash }, "Unbanned. Other server copies pick it up within a few minutes."));
            const reason = el("div", null, b.reason || "");
            reason.style.cssText = "white-space:normal;overflow-wrap:anywhere;";
            const hidden = el("div", null, [...new Set([...(b.names ?? []), ...(b.users ?? []).flatMap(([, ...names]) => names)])].join(", "));
            hidden.style.cssText = "white-space:normal;overflow-wrap:anywhere;";
            return [b.hash.slice(0, 8), b.who || "", hidden, reason, fmt.date(b.at), b.until ? fmt.dateTime(b.until) : "Never", lift];
        })));
        list.appendChild(c);
    }

    function renderBansTab(body) {
        if (!ui.bansRoot) ui.bansRoot = buildBans();
        if (ui.bansRoot.parentNode !== body) {
            body.textContent = "";
            body.appendChild(ui.bansRoot);
        }
        renderBanLists();
    }

    function feedbackLabel(n) {
        const b = ui.overlay?.querySelector('[data-tab="feedback"]');
        if (b) b.textContent = n ? "Feedback (" + num(n) + ")" : "Feedback";
    }

    // The list lives in mod/nsws_feedback.js; listing it marks it read, so it is fetched only on opening the tab or Refresh.
    async function loadFeedback() {
        const inbox = window.__nswsFeedback?.inbox;
        if (!inbox) return;
        ui.feedbackRoot ??= el("div");
        await inbox.refresh(ui.feedbackRoot, window.__nswsOwner, feedbackLabel);
        ui.fetchedAt.feedback = Date.now();
    }

    function renderFeedbackTab(body) {
        const inbox = window.__nswsFeedback?.inbox;
        body.textContent = "";
        if (!inbox) {
            body.appendChild(el("div", "nrc-empty", "Feedback didn't load. Reload the page."));
            return;
        }
        ui.feedbackRoot ??= el("div");
        const head = card("Feedback", "paper", "What players sent with Give feedback on the main menu: up to 200 words and up to 3 images or videos each. Only you can read it. Opening this tab marks it read.");
        body.append(head, ui.feedbackRoot);
        inbox.render(ui.feedbackRoot, window.__nswsOwner, feedbackLabel);
    }

    async function loadEcon() {
        try {
            ui.econ = await post("crates/admin/economy", {});
            cachePut("econ", ui.econ);
            ui.econError = null;
        } catch (err) {
            ui.econError = err;
        }
        if (ui.overlay && ui.tab === "economy") render();
    }

    // Bolts live in each browser; pages report their lifetime figures (mod/nsws_crates.js figures(), proxy/src/crates.js ECON_KEYS).
    function renderEconomyTab(body) {
        body.textContent = "";
        const e = ui.econ;
        if (!e) {
            body.appendChild(el("div", "nrc-status", !ui.econError ? "Loading\u2026"
                : ui.econError.status === 404 ? "The Worker hasn't been deployed with the Bolts economy yet."
                    : ui.econError.status === 403 ? "This profile isn't the owner." : "Couldn't load the economy."));
            return;
        }
        const s = e.sum || {};
        const v = (o, k) => o?.[k] ?? 0;
        const earned = (o) => v(o, "er") + v(o, "eq") + v(o, "ew") + v(o, "es");
        const spent = (o) => v(o, "sc") + v(o, "sw");
        const signed = (n) => (n > 0 ? "+" : n < 0 ? "\u2212" : "") + num(Math.abs(n));
        const days = (e.days || []).slice().sort((a, b) => b.day - a.day);
        const today = days.find((d) => d.day === e.day) || {};
        const dayLabel = (day) => fmt.date(day * 86400000 + 43200000);

        const wrap = el("div");
        wrap.appendChild(card("Bolts economy", null, "Bolts are kept in each player's browser, so these are the figures their pages last reported (every 10 minutes or so while they play). Days are UTC days; a profile's first report brings in its whole balance as start + legacy."));
        const crates = window.__nswsCrates?.crates ?? [];
        const rarities = window.__nswsCrates?.rarities ?? [];
        const partsMade = (e.parts || []).reduce((n, r) => n + r.made - r.gone, 0);
        const tiles = el("div", "nrc-tiles");
        tiles.style.marginTop = "14px";
        tiles.appendChild(tile("Bolts in circulation", num(s.b), num(s.u) + " profiles \u00b7 average " + num(s.u ? s.b / s.u : 0)));
        tiles.appendChild(tile("Earned today", num(earned(today)), num(today.p) + " players earning \u00b7 " + num(today.n) + " new profiles"));
        tiles.appendChild(tile("Spent today", num(spent(today)), num(v(today, "cp") + v(today, "cr") + v(today, "ce") + v(today, "cb")) + " crates \u00b7 " + num(today.nw) + " spins"));
        tiles.appendChild(tile("Earned all time", num(earned(s) + v(s, "el")), num(s.el) + " of it start + legacy"));
        tiles.appendChild(tile("Spent all time", num(spent(s) + v(s, "ls")), num(s.ls) + " of it before tracking"));
        tiles.appendChild(tile("Wheel net for players", signed(v(s, "ew") - v(s, "sw")), num(s.nw) + " spins \u00b7 " + num(s.sw) + " bet \u00b7 " + num(s.ew) + " paid"));
        tiles.appendChild(tile("Paid driving", hours(s.ns), num(s.nr) + " runs \u00b7 " + (s.nr ? (v(s, "er") / s.nr).toFixed(1) : "0") + " Bolts a run"));
        tiles.appendChild(tile("Quests claimed", num(s.nq), num(s.eq) + " Bolts paid"));
        tiles.appendChild(tile("Parts in inventories", num(s.it), num(partsMade) + " counted as existing"));
        tiles.appendChild(tile("Unexplained Bolts", num(s.dr), num(s.dn) + " profiles hold more than they earned"));
        wrap.appendChild(tiles);

        // Days without a report are zero, so the charts always span the last 14 UTC days.
        const byDay = new Map(days.map((d) => [d.day, d]));
        const series = (f) => {
            const out = [];
            for (let d = e.day - 13; d <= e.day; d++) out.push({ t: d * 86400000 + 43200000, v: f(byDay.get(d) || {}) });
            return out;
        };
        const dayTip = (ms) => new Date(ms).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
        const crateCount = (d) => v(d, "cp") + v(d, "cr") + v(d, "ce") + v(d, "cb");
        const charts = el("div", "nrc-grid2");
        charts.style.marginTop = "14px";
        const draws = [];
        for (const [title, sub, f, unit, isTime] of [
            ["Bolts earned", "Runs, quests, Wheel payouts and sold parts, per day", earned, "Bolts earned"],
            ["Bolts spent", "Crates and Wheel bets, per day", spent, "Bolts spent"],
            ["Players earning", "Profiles that reported Bolts earned that day", (d) => v(d, "p"), "players"],
            ["Crates opened", "All four crates, per day", crateCount, "crates"],
            ["Paid driving", "Run time that paid Bolts, per day", (d) => v(d, "ns"), "of driving", true],
            ["Quests claimed", "Daily quests claimed, per day", (d) => v(d, "nq"), "quests"],
        ]) {
            const c = card(title, null, sub);
            const box = el("div", "nrc-chart");
            c.appendChild(box);
            charts.appendChild(c);
            const points = series(f);
            draws.push(() => drawChart(box, points, { kind: "bars", isTime: !!isTime, labels: { tick: fmt.date, tip: dayTip }, unit, minMax: 4 }));
        }
        wrap.appendChild(charts);
        ui.charts = draws;

        const grid = el("div", "nrc-grid2");
        const sources = card("Earned by source");
        sources.appendChild(table([["Source", "name"], ["Today", "num"], ["All time", "num"]], [
            ["Runs", num(today.er), num(s.er)],
            ["Quests", num(today.eq), num(s.eq)],
            ["Wheel payouts", num(today.ew), num(s.ew)],
            ["Sold parts", num(today.es), num(s.es)],
            ["Start + legacy", "\u2013", num(s.el)],
        ]));
        const sinks = card("Spent by sink");
        sinks.appendChild(table([["Sink", "name"], ["Today", "num"], ["All time", "num"]], [
            ["Crates", num(today.sc), num(s.sc)],
            ["Wheel bets", num(today.sw), num(s.sw)],
            ["Crates before tracking", "\u2013", num(s.ls)],
        ]));
        grid.append(sources, sinks);
        wrap.appendChild(grid);

        const grid2 = el("div", "nrc-grid2");
        const opened = card("Crates opened");
        const keys = { patterns: "cp", rims: "cr", exhausts: "ce", bodies: "cb" };
        opened.appendChild(table([["Crate", "name"], ["Today", "num"], ["All time", "num"]], [
            ...crates.map((c) => [c.name, num(today[keys[c.kind]]), num(s[keys[c.kind]])]),
            ["Before tracking (any crate)", "\u2013", num(s.lo)],
        ]));
        const byRarity = card("Parts existing by rarity", null, "Counted by the Worker as parts are opened, traded up, traded away and sold.");
        const rarityOf = new Map();
        for (const list of Object.values(window.__nswsCrateParts?.PARTS ?? {})) for (const part of list) if (part.g != null) rarityOf.set(part.g, part.r);
        const rows = rarities.map((r) => {
            const mine = (e.parts || []).filter((x) => rarityOf.get(x.i) === r.id);
            const made = mine.reduce((n, x) => n + x.made, 0);
            const gone = mine.reduce((n, x) => n + x.gone, 0);
            const name = el("span", null, r.name);
            name.style.color = r.color;
            return [name, num(made - gone), num(made), num(gone)];
        });
        byRarity.appendChild(table([["Rarity", "name"], ["Exist", "num"], ["Made", "num"], ["Gone", "num"]], rows));
        grid2.append(opened, byRarity);
        wrap.appendChild(grid2);

        const daily = card("Last 14 days");
        if (!days.length) daily.appendChild(el("div", "nrc-empty", "No reports yet."));
        else daily.appendChild(table([["Day", "name"], ["Earning", "num"], ["New", "num"], ["Earned", "num"], ["Spent", "num"], ["Runs", "num"], ["Driving", "num"], ["Quests", "num"], ["Crates", "num"], ["Wheel net", "num"]],
            days.map((d) => [dayLabel(d.day), num(d.p), num(d.n), num(earned(d)), num(spent(d)), num(d.nr), hours(d.ns), num(d.nq),
                num(v(d, "cp") + v(d, "cr") + v(d, "ce") + v(d, "cb")), signed(v(d, "ew") - v(d, "sw"))])));
        daily.style.marginBottom = "14px";
        wrap.appendChild(daily);

        const top = card("Top balances", null, "Unexplained is how many Bolts a profile holds beyond what it earned minus what it spent, which only an edited save makes.");
        if (!(e.top || []).length) top.appendChild(el("div", "nrc-empty", "No reports yet."));
        else top.appendChild(table([["#", "rank"], ["Player", "name"], ["Balance", "num"], ["Earned", "num"], ["Unexplained", "num"], ["Reported", "num"]],
            e.top.map((r, i) => [String(i + 1), r.name || r.userId.slice(0, 10), num(r.bal), num(r.earned), r.drift ? num(r.drift) : "\u2013", fmt.dateTime(r.at)])));
        wrap.appendChild(top);
        body.appendChild(wrap);
    }

    function subsLabel() {
        const b = ui.overlay?.querySelector('[data-tab="subs"]');
        ui.subsReplies = (ui.subsAll || []).filter((s) => s.replies).length;
        const bits = [ui.subsNew ? num(ui.subsNew) + (ui.subsReplies ? " new" : "") : "", ui.subsReplies ? num(ui.subsReplies) + (ui.subsReplies === 1 ? " reply" : " replies") : ""].filter(Boolean);
        if (b) b.textContent = bits.length ? "Submissions (" + bits.join(", ") + ")" : "Submissions";
    }

    // Every submission comes in one list (no codes), so switching between New, Planned and Rejected needs no request.
    async function loadSubs() {
        const ticket = ++ui.subsTicket;
        ui.subsLoading = true;
        try {
            const data = await post("tracks/admin/submissions?status=all", { status: "all" });
            if (ticket !== ui.subsTicket) return;
            const list = Array.isArray(data?.submissions) ? data.submissions : [];
            list.sort((a, b) => (b.created || 0) - (a.created || 0));
            ui.subsAll = list;
            ui.subsThreads.clear();
            ui.fetchedAt.subs = Date.now();
            ui.subsError = null;
            ui.subsNew = list.filter((s) => s.status === "new").length;
            if (ui.subsPick && !list.some((s) => s.id === ui.subsPick)) ui.subsPick = null;
        } catch (err) {
            if (ticket !== ui.subsTicket) return;
            ui.subsError = err;
        } finally {
            if (ticket === ui.subsTicket) ui.subsLoading = false;
        }
        subsLabel();
        if (ui.overlay && ui.tab === "subs") renderSubLists();
    }

    function subsCounts() {
        const n = { new: 0, planned: 0, rejected: 0, all: 0 };
        for (const s of ui.subsAll || []) {
            n.all++;
            if (n[s.status] != null) n[s.status]++;
        }
        return n;
    }

    function byPlan(a, b) {
        return (a.week ?? 1e9) - (b.week ?? 1e9) || (a.slot ?? 1e9) - (b.slot ?? 1e9) || (b.created || 0) - (a.created || 0);
    }

    // What the open filter shows: newest first, Planned in week and map order.
    function subsRows() {
        if (!ui.subsAll) return null;
        const f = ui.subsFilter;
        const rows = f === "all" ? ui.subsAll.slice() : ui.subsAll.filter((s) => s.status === f);
        if (f !== "planned") return rows;
        const weeks = ui.subsWeeks;
        return (weeks.size ? rows.filter((s) => weeks.has(s.week || 0)) : rows).sort(byPlan);
    }

    // Weeks with planned tracks and how many each, plus picked weeks that have none left.
    function plannedWeeks() {
        const count = new Map();
        for (const s of ui.subsAll || []) if (s.status === "planned") count.set(s.week || 0, (count.get(s.week || 0) || 0) + 1);
        for (const w of ui.subsWeeks) if (!count.has(w)) count.set(w, 0);
        return [...count].sort((a, b) => (a[0] || 1e9) - (b[0] || 1e9));
    }

    function weeksText(weeks) {
        const names = [...weeks].sort((a, b) => (a || 1e9) - (b || 1e9)).map((w) => (w ? String(w) : "no week"));
        const list = names.length > 1 ? names.slice(0, -1).join(", ") + " or " + names[names.length - 1] : names[0];
        return names[0] === "no week" ? list : "week " + list;
    }

    function subsProblem(err) {
        if (typeof err === "string") return err;
        if (err?.reason) return err.reason;
        if (err?.status === 429) return "Too many requests. Wait a minute and try again.";
        if (err?.message && !/^HTTP \d/.test(err.message) && err.message !== "not owner") return err.message;
        return "Couldn't do that. Try again in a moment.";
    }

    function subSize(n) {
        if (!n) return "–";
        if (n < 1024) return n + " B";
        if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
        return (n / 1048576).toFixed(1) + " MB";
    }

    function planText(s) {
        return "Week " + s.week + (s.slot ? ", map " + s.slot : "");
    }

    function subStatus(s) {
        if (s.status === "planned") return s.week ? planText(s) : "Planned";
        if (s.status === "rejected") return "Rejected";
        return "New";
    }

    function nextWeek() {
        let top = 0;
        for (const w of window.__nswsWeeks || []) {
            const n = Number(w.week);
            // Event pseudo weeks (like Halloween's 1031) aren't part of the weekly count.
            if (Number.isFinite(n) && n < 1000) top = Math.max(top, n);
        }
        return top + 1;
    }

    function weekLineup(week, except) {
        return (ui.subsAll || []).filter((x) => x.status === "planned" && x.week === week && x.id !== except);
    }

    function freeSlot(week, except) {
        const taken = new Set(weekLineup(week, except).map((x) => x.slot));
        for (let n = 1; n <= PLAN_MAPS; n++) if (!taken.has(n)) return n;
        return null;
    }

    // A planned track keeps its week and map; a new one gets the first free map from the coming week on.
    function planDefault(s) {
        if (s.status === "planned" && s.week) return { week: s.week, slot: s.slot ?? null };
        let week = nextWeek();
        for (let i = 0; i < 50 && freeSlot(week, s.id) == null; i++) week++;
        return { week, slot: freeSlot(week, s.id) };
    }

    // The track's own code and mode: submissions are NSWS Track codes now (older ones are plain PolyTrack codes).
    // Fetched once per submission, as soon as its row is opened, so Play and Copy don't wait.
    function subTrack(s) {
        let job = ui.subsTracks.get(s.id);
        if (job) return job;
        job = (async () => {
            const data = await post("tracks/admin/submission/" + encodeURIComponent(s.id), {});
            const code = data?.submission?.code;
            if (typeof code !== "string" || !code) throw "That submission has no track code.";
            if (code.startsWith("NSWSPack1")) {
                if (!window.__nswsTracks?.readPack) throw "Custom tracks haven't loaded yet. Try again in a moment.";
                const first = (await window.__nswsTracks.readPack(code))?.tracks?.[0];
                if (!first) throw "That submission's NSWS Track code couldn't be read.";
                return { code: first.code, mode: first.mode || s.mode || "normal", nsws: code };
            }
            return { code, mode: s.mode || "normal", nsws: null };
        })();
        ui.subsTracks.set(s.id, job);
        while (ui.subsTracks.size > SUB_TRACKS_KEPT) ui.subsTracks.delete(ui.subsTracks.keys().next().value);
        job.catch(() => {
            if (ui.subsTracks.get(s.id) === job) ui.subsTracks.delete(s.id);
        });
        return job;
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {}
        const area = el("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch {}
        area.remove();
        return ok;
    }

    function subsWorking(text) {
        ui.subsNote = text;
        if (ui.subsNoteBox) {
            ui.subsNoteBox.textContent = text;
            ui.subsNoteBox.hidden = !text;
        }
    }

    async function subAction(working, run) {
        if (ui.subsBusy) return;
        ui.subsBusy = true;
        for (const b of ui.subsRoot?.querySelectorAll("button") ?? []) b.disabled = true;
        subsWorking(working);
        try {
            ui.subsNote = (await run()) || "";
        } catch (err) {
            ui.subsNote = subsProblem(err);
        }
        ui.subsBusy = false;
        if (ui.overlay && ui.tab === "subs") renderSubLists();
    }

    function subTrackLike(s, code) {
        return { id: null, code, kind: code.startsWith("PolyTrackBE") ? "be" : "stock", name: s.name || "", author: s.author || "", trackId: s.trackId || null, env: s.env ?? null, mode: s.mode || "normal", source: "import" };
    }

    // When the open submission leaves the list on screen, the one after it opens.
    function pickAfter(rows, at) {
        const left = rows.filter((_, i) => i !== at);
        const next = at >= 0 ? left[Math.min(at, left.length - 1)] : null;
        ui.subsPick = next ? next.id : null;
        ui.subsArm = ui.subsPlanArm = null;
        if (next) subTrack(next).catch(() => {});
        return next;
    }

    async function setSubStatus(s, status, week, slot) {
        // An empty box keeps the note the submission already has.
        const ownerNote = (ui.subsDraft.note || "").trim().slice(0, 500) || undefined;
        const change = { status, week: status === "planned" ? week : null, slot: status === "planned" ? slot ?? null : null, ownerNote };
        if (ownerNote === undefined) delete change.ownerNote;
        await post("tracks/admin/submission/" + encodeURIComponent(s.id) + "/status", change);
        // A list that was on its way may be older than this change.
        if (ui.subsLoading) {
            ui.subsTicket++;
            ui.subsLoading = false;
        }
        const rows = subsRows() || [];
        const at = rows.findIndex((x) => x.id === s.id);
        for (const x of new Set([s, ui.subsAll?.find((y) => y.id === s.id)])) if (x) Object.assign(x, change);
        ui.subsNew = (ui.subsAll || []).filter((x) => x.status === "new").length;
        subsLabel();
        // It leaves the list when its filter (or the Planned week picker) no longer shows it.
        const gone = at >= 0 && !(subsRows() || []).some((x) => x.id === s.id);
        const next = gone ? pickAfter(rows, at) : null;
        const name = s.name || "The track";
        const then = next ? " Next up: " + (next.name || "Untitled") + "." : "";
        const hidden = gone && status === "planned" && ui.subsFilter === "planned" ? " Week " + week + " isn't one of the weeks shown." : "";
        if (status === "planned") return name + " is planned for week " + week + (change.slot ? ", map " + change.slot : "") + ". The player sees that in My submissions." + hidden + then;
        if (status === "rejected") return name + " was rejected." + (ownerNote ? " The player sees your note." : "") + then;
        return name + " is back in New." + then;
    }

    // Opening a thread marks the player's replies as read.
    async function loadThread(s) {
        if (s.threadLoading) return;
        s.threadLoading = true;
        try {
            const data = await post("tracks/admin/submission/" + encodeURIComponent(s.id) + "/messages", {});
            ui.subsThreads.set(s.id, Array.isArray(data?.messages) ? data.messages : []);
            for (const x of new Set([s, ui.subsAll?.find((y) => y.id === s.id)])) if (x) x.replies = 0;
        } catch {
            ui.subsThreads.set(s.id, []);
        }
        s.threadLoading = false;
        subsLabel();
        if (!ui.overlay || ui.tab !== "subs" || ui.subsPick !== s.id || ui.subsBusy) return;
        const typing = ui.subsDetailBox?.contains(document.activeElement) && document.activeElement.tagName === "INPUT";
        renderSubLists();
        if (typing) ui.subsDetailBox?.querySelector(".nrc-find input:not(.small)")?.focus();
    }

    function subsInput(placeholder, value) {
        const input = banInput(placeholder);
        input.value = value ?? "";
        return input;
    }

    const tracksText = (n) => num(n) + (n === 1 ? " track" : " tracks");

    // Every rejected track into the club's campaign (then "... 2" and on, 25 each); ones already there are skipped.
    async function addRejectedToClub() {
        const clubs = window.__nswsClubs;
        if (!clubs?.fillCampaigns) throw "Clubs haven't loaded yet. Try again in a moment.";
        const list = (ui.subsAll || []).filter((s) => s.status === "rejected").sort((a, b) => (a.created || 0) - (b.created || 0));
        if (!list.length) return "Nothing is rejected.";
        const tracks = new Array(list.length).fill(null);
        let done = 0, failed = 0, next = 0;
        const worker = async () => {
            while (next < list.length) {
                const i = next++;
                const s = list[i];
                try {
                    const t = await subTrack(s);
                    tracks[i] = { code: t.code, mode: t.mode, name: s.name || "", author: s.author || "", trackId: s.trackId || null };
                } catch {
                    failed++;
                }
                subsWorking("Getting the tracks (" + ++done + " of " + list.length + ")…");
            }
        };
        await Promise.all([worker(), worker(), worker()]);
        const r = await clubs.fillCampaigns({ code: REJECT_CLUB, base: REJECT_CAMPAIGN, tracks: tracks.filter(Boolean), progress: subsWorking });
        const bits = [r.added ? tracksText(r.added) + " added to " + r.club + " (" + r.saved.join(", ") + ")" : "Nothing new to add to " + r.club];
        if (r.dup) bits.push(tracksText(r.dup) + (r.dup === 1 ? " was" : " were") + " in the campaign already");
        if (r.big) bits.push(tracksText(r.big) + " too big for a campaign (1 MB at most)");
        if (r.full) bits.push(tracksText(r.full) + " left out: the club has 20 campaigns");
        if (failed) bits.push(tracksText(failed) + " couldn't be read");
        return bits.join(". ") + ".";
    }

    function buildSubs() {
        const root = el("div");
        const head = card("Track submissions", "list", "Tracks players sent with Submit to Weekly Shorts in the track editor. Click a row to open it; ↑ and ↓ move through the list. Plan a track for a week and map number or reject it; the player sees the status and your note under My submissions. Send puts your note in front of them the next time they open the site, and their replies show up here.");
        ui.subsToggleBox = el("div");
        ui.subsToolsBox = el("div", "nrc-acts");
        head.append(ui.subsToggleBox, ui.subsToolsBox);
        ui.subsNoteBox = el("div", "nrc-sub");
        ui.subsNoteBox.style.margin = "12px 0";
        ui.subsListBox = el("div");
        root.append(head, ui.subsNoteBox, ui.subsListBox);
        return root;
    }

    function renderSubsHead() {
        const n = subsCounts();
        const options = SUB_FILTERS.map(([key, label]) => [key, ui.subsAll && key !== "all" && n[key] ? label + " (" + num(n[key]) + ")" : label]);
        ui.subsToggleBox.textContent = "";
        ui.subsToggleBox.appendChild(toggle(options, ui.subsFilter, (key) => {
            if (ui.subsFilter === key) return;
            ui.subsFilter = key;
            ui.subsPick = ui.subsArm = ui.subsPlanArm = null;
            ui.subsNote = "";
            renderSubLists();
        }));
        const tools = ui.subsToolsBox;
        tools.textContent = "";
        if (ui.subsFilter === "planned" && (n.planned || ui.subsWeeks.size)) {
            tools.hidden = false;
            weekPicker(tools);
            return;
        }
        tools.hidden = !(ui.subsFilter === "rejected" && n.rejected);
        if (tools.hidden) return;
        const b = el("button", "button", "Add all " + num(n.rejected) + " to the club campaign");
        b.title = "Puts every rejected track into the campaign “" + REJECT_CAMPAIGN + "” of club " + REJECT_CLUB + " (then “" + REJECT_CAMPAIGN + " 2” and on, 25 tracks each). Tracks already there are skipped, so pressing it again only adds new ones.";
        b.disabled = ui.subsBusy;
        b.addEventListener("click", () => subAction("Getting the tracks…", addRejectedToClub));
        tools.appendChild(b);
        tools.appendChild(el("span", "nrc-planinfo", "Club " + REJECT_CLUB + ", campaign “" + REJECT_CAMPAIGN + "”. Already added ones are skipped."));
    }

    // Click a week to see only it, more weeks to add them, All weeks to see everything again.
    function weekPicker(tools) {
        const picked = ui.subsWeeks;
        const box = el("div", "nrc-toggle nrc-weeks");
        const pick = (change) => {
            change();
            ui.subsNote = "";
            ui.subsArm = ui.subsPlanArm = null;
            if (!(subsRows() || []).some((s) => s.id === ui.subsPick)) ui.subsPick = null;
            renderSubLists();
        };
        const all = el("button", "button" + (picked.size ? "" : " on"), "All weeks");
        all.disabled = ui.subsBusy;
        all.addEventListener("click", () => picked.size && pick(() => picked.clear()));
        box.appendChild(all);
        for (const [w, c] of plannedWeeks()) {
            const b = el("button", "button" + (picked.has(w) ? " on" : ""), (w ? "Week " + w : "No week") + " (" + num(c) + ")");
            b.title = picked.has(w) ? "Stop showing " + weeksText([w]) : picked.size ? "Show " + weeksText([w]) + " too" : "Show only " + weeksText([w]);
            b.disabled = ui.subsBusy;
            b.addEventListener("click", () => pick(() => (picked.has(w) ? picked.delete(w) : picked.add(w))));
            box.appendChild(b);
        }
        tools.append(el("span", "nrc-planlab", "Weeks"), box);
    }

    function pickSub(s, keyboard) {
        ui.subsPick = ui.subsPick === s.id && !keyboard ? null : s.id;
        ui.subsNote = "";
        ui.subsArm = ui.subsPlanArm = null;
        if (ui.subsPick) subTrack(s).catch(() => {});
        renderSubLists();
        ui.subsDetailBox?.scrollIntoView({ block: "nearest" });
        ui.subsListBox.querySelector("tr.sel")?.scrollIntoView({ block: "nearest" });
    }

    function subsKey(e) {
        if (ui.tab !== "subs" || (e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return false;
        const t = e.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return false;
        const rows = subsRows();
        if (!rows?.length || ui.subsBusy) return false;
        const at = rows.findIndex((s) => s.id === ui.subsPick);
        const to = at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
        if (rows[to].id !== ui.subsPick) pickSub(rows[to], true);
        return true;
    }

    function renderSubDetail(s) {
        const box = ui.subsDetailBox;
        box.textContent = "";
        if (ui.subsDraft.id !== s.id) {
            const d = planDefault(s);
            ui.subsDraft = { id: s.id, week: String(d.week), slot: d.slot, note: s.msgs ? "" : s.ownerNote || "" };
        }
        const draft = ui.subsDraft;
        const sent = [s.author ? "by " + s.author : "", "sent by " + (s.nickname || "someone"), s.created ? fmt.dateTime(s.created) : ""].filter(Boolean).join(" · ");
        const c = card(s.name || "Untitled track", null, sent + " · " + (SUB_MODES[s.mode] || "Normal") + " · " + subStatus(s));
        if (s.note) {
            const note = el("div", "nrc-subnote");
            note.append(el("b", null, "Their note"), document.createTextNode(s.note));
            c.appendChild(note);
        }

        const acts = el("div", "nrc-acts");
        const act = (label, working, run) => {
            const b = el("button", "button", label);
            b.disabled = ui.subsBusy;
            b.addEventListener("click", () => subAction(working, run));
            acts.appendChild(b);
            return b;
        };
        act("Play", "Getting the track…", async () => {
            const tracks = window.__nswsTracks;
            if (!tracks?.play) throw "Custom tracks haven't loaded yet. Try again in a moment.";
            const t = await subTrack(s);
            // Leaving the race comes back here, on this submission.
            ui.subsResume = { filter: ui.subsFilter, pick: s.id };
            close();
            let ok = false;
            try {
                ok = await tracks.play(t.code, { mode: t.mode, start: true, onExit: resumeSubs });
            } finally {
                if (!ok) resumeSubs();
            }
        });
        act("Copy code", "Getting the code…", async () => {
            const t = await subTrack(s);
            const code = t.nsws || t.code;
            if (!(await copyText(code))) throw "Couldn't reach the clipboard. Try again with the page focused.";
            return (t.nsws ? "NSWS Track code copied, " + SUB_MODES[t.mode] + " mode included" : "Code copied") + " (" + subSize(code.length) + ")." + (!t.nsws && t.mode !== "normal" ? " Mode isn't kept in a plain code: it's " + SUB_MODES[t.mode] + "." : "");
        });
        act("Copy PolyTrack code", "Getting the code…", async () => {
            const t = await subTrack(s);
            if (!(await copyText(t.code))) throw "Couldn't reach the clipboard. Try again with the page focused.";
            return (t.code.startsWith("PolyTrackBE") ? "Better Editor code copied; only the Better Editor and NSWS read it" : "PolyTrack code copied") + " (" + subSize(t.code.length) + ")." + (t.mode !== "normal" ? " It plays in " + SUB_MODES[t.mode] + ", which a plain code doesn't keep." : "");
        });
        act("Save to My Tracks", "Saving…", async () => {
            const tracks = window.__nswsTracks;
            if (!tracks?.add) throw "Custom tracks haven't loaded yet. Try again in a moment.";
            const t = await subTrack(s);
            const saved = await tracks.add(t.code, { mode: t.mode, source: "import" });
            return "Saved \"" + (saved?.name || s.name || "the track") + "\" to My Tracks.";
        });
        act("Open in editor", "Getting the track…", async () => {
            const editor = window.__nswsEditor;
            if (!editor?.open) throw "The track editor hasn't loaded yet. Try again in a moment.";
            const t = await subTrack(s);
            close();
            await editor.open({ ...subTrackLike(s, t.code), mode: t.mode });
        });
        c.appendChild(acts);

        const thread = ui.subsThreads.get(s.id);
        if (s.msgs && !thread) loadThread(s);
        if (thread?.length) {
            const talk = el("div", "nrc-talk");
            for (const m of thread) {
                const mine = m.who === "owner";
                const line = el("div", mine ? "me" : "them");
                line.append(el("b", null, (mine ? "You" : s.nickname || "Player") + " · " + fmt.dateTime(m.at) + (mine ? (m.seen ? " · seen" : " · not seen yet") : "")), document.createTextNode(m.text));
                talk.appendChild(line);
            }
            c.appendChild(talk);
            requestAnimationFrame(() => (talk.scrollTop = talk.scrollHeight));
        } else if (s.msgs) {
            c.appendChild(el("p", "nrc-sub", "Loading messages…"));
        }

        const noteRow = el("div", "nrc-find");
        noteRow.style.marginTop = "14px";
        const noteInput = subsInput(s.msgs ? "Write back to " + (s.nickname || "the player") : "Note for the player (optional)", draft.note);
        noteInput.maxLength = 500;
        noteInput.spellcheck = true;
        noteInput.addEventListener("input", () => (draft.note = noteInput.value));
        const send = el("button", "button", "Send");
        send.title = "Sends this to the player now. It pops up the next time they open the site, and they can reply.";
        send.disabled = ui.subsBusy;
        const sendNow = () => {
            const text = (draft.note || "").trim().slice(0, 500);
            if (!text) return noteInput.focus();
            subAction("Sending…", async () => {
                const data = await post("tracks/admin/submission/" + encodeURIComponent(s.id) + "/message", { text });
                const messages = Array.isArray(data?.messages) ? data.messages : [];
                ui.subsThreads.set(s.id, messages);
                for (const x of new Set([s, ui.subsAll?.find((y) => y.id === s.id)])) if (x) Object.assign(x, { msgs: messages.length, replies: 0, ownerNote: data?.ownerNote ?? text });
                if (ui.subsDraft.id === s.id) ui.subsDraft.note = "";
                subsLabel();
                return "Sent. " + (s.nickname || "The player") + " sees it the next time they open the site.";
            });
        };
        send.addEventListener("click", sendNow);
        noteInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.isComposing) sendNow();
        });
        noteRow.append(noteInput, send);
        c.appendChild(noteRow);

        c.appendChild(planBox(s));

        const danger = el("div", "nrc-acts");
        const armed = ui.subsArm === s.id;
        const del = el("button", "button" + (armed ? " armed" : ""), armed ? "Press again to delete for good" : "Delete");
        del.disabled = ui.subsBusy;
        del.addEventListener("click", () => {
            if (ui.subsArm !== s.id) {
                clearTimeout(ui.subsArmTimer);
                ui.subsArm = s.id;
                del.classList.add("armed");
                del.textContent = "Press again to delete for good";
                // The list may have been drawn again since, so the button on screen is looked up.
                ui.subsArmTimer = setTimeout(() => {
                    ui.subsArm = null;
                    for (const b of ui.subsDetailBox?.querySelectorAll("button.armed.del") ?? []) {
                        b.classList.remove("armed");
                        b.textContent = "Delete";
                    }
                }, 4000);
                return;
            }
            clearTimeout(ui.subsArmTimer);
            ui.subsArm = null;
            subAction("Deleting…", async () => {
                await post("tracks/admin/submission/" + encodeURIComponent(s.id) + "/delete", {});
                const rows = subsRows() || [];
                const at = rows.findIndex((x) => x.id === s.id);
                if (ui.subsAll) ui.subsAll = ui.subsAll.filter((x) => x.id !== s.id);
                ui.subsTracks.delete(s.id);
                const next = pickAfter(rows, at);
                ui.subsNew = (ui.subsAll || []).filter((x) => x.status === "new").length;
                subsLabel();
                return "Deleted " + (s.name || "the submission") + "." + (next ? " Next up: " + (next.name || "Untitled") + "." : "");
            });
        });
        del.classList.add("del");
        danger.appendChild(del);
        c.appendChild(danger);
        box.appendChild(c);
    }

    // Week number, then a map number picked from the week's lineup (taken ones show their track).
    function planBox(s) {
        const draft = ui.subsDraft;
        const wrap = el("div", "nrc-plan");
        const weekRow = el("div", "nrc-find");
        weekRow.style.cssText = "margin-top:8px;align-items:center;";
        const weekInput = subsInput("Week", draft.week);
        weekInput.className = "small";
        weekInput.type = "number";
        weekInput.min = "1";
        weekInput.step = "1";
        weekInput.inputMode = "numeric";
        weekInput.title = "Week";
        weekRow.append(el("span", "nrc-planlab", "Week"), weekInput);
        const dyn = el("div");
        wrap.append(weekRow, dyn);

        const draw = () => {
            dyn.textContent = "";
            const week = parseInt(draft.week, 10);
            const okWeek = week > 0 && week < 10000;
            const lineup = okWeek ? weekLineup(week, s.id) : [];
            const maps = el("div", "nrc-toggle");
            const top = Math.max(PLAN_MAPS, draft.slot || 0, ...lineup.map((x) => x.slot || 0));
            for (let n = 1; n <= top; n++) {
                const here = lineup.filter((x) => x.slot === n);
                const b = el("button", "button" + (draft.slot === n ? " on" : "") + (here.length ? " taken" : ""), "Map " + n + (here.length ? ": " + (here[0].name || "Untitled") + (here.length > 1 ? " +" + (here.length - 1) : "") : ""));
                b.title = here.length ? "Map " + n + " of week " + week + ": " + here.map((x) => x.name || "Untitled").join(", ") : "Map " + n + " is free";
                b.disabled = ui.subsBusy || !okWeek;
                b.addEventListener("click", () => {
                    draft.slot = draft.slot === n ? null : n;
                    ui.subsPlanArm = null;
                    draw();
                });
                maps.appendChild(b);
            }
            const none = el("button", "button" + (draft.slot == null ? " on" : ""), "No number");
            none.disabled = ui.subsBusy || !okWeek;
            none.addEventListener("click", () => {
                draft.slot = null;
                ui.subsPlanArm = null;
                draw();
            });
            maps.appendChild(none);
            dyn.appendChild(maps);
            const loose = lineup.filter((x) => !x.slot);
            if (okWeek) dyn.appendChild(el("div", "nrc-planinfo", (lineup.length ? "Week " + week + " has " + tracksText(lineup.length) + " planned" : "Nothing planned for week " + week + " yet") + (loose.length ? "; without a map number: " + loose.map((x) => x.name || "Untitled").join(", ") : "") + "."));

            const row = el("div", "nrc-acts");
            const slot = draft.slot ?? null;
            const clash = okWeek && slot ? lineup.filter((x) => x.slot === slot) : [];
            const armKey = s.id + ":" + week + ":" + slot;
            const armed = clash.length && ui.subsPlanArm === armKey;
            const plan = el("button", "button" + (armed ? " armed" : ""), !okWeek ? "Plan for week…" : armed ? "Press again: map " + slot + " has " + (clash[0].name || "a track") : "Plan for week " + week + (slot ? ", map " + slot : ""));
            plan.disabled = ui.subsBusy;
            plan.addEventListener("click", () => {
                const w = parseInt(draft.week, 10);
                if (!(w > 0 && w < 10000)) {
                    subsWorking("Type the week number first.");
                    weekInput.focus();
                    return;
                }
                const sl = draft.slot ?? null;
                const taken = sl ? weekLineup(w, s.id).some((x) => x.slot === sl) : false;
                const key = s.id + ":" + w + ":" + sl;
                if (taken && ui.subsPlanArm !== key) {
                    ui.subsPlanArm = key;
                    draw();
                    return;
                }
                ui.subsPlanArm = null;
                subAction("Saving…", () => setSubStatus(s, "planned", w, sl));
            });
            row.appendChild(plan);
            if (s.status !== "rejected") {
                const reject = el("button", "button", "Reject");
                reject.disabled = ui.subsBusy;
                reject.addEventListener("click", () => subAction("Saving…", () => setSubStatus(s, "rejected", null, null)));
                row.appendChild(reject);
            }
            if (s.status !== "new") {
                const back = el("button", "button", "Move back to New");
                back.disabled = ui.subsBusy;
                back.addEventListener("click", () => subAction("Saving…", () => setSubStatus(s, "new", null, null)));
                row.appendChild(back);
            }
            dyn.appendChild(row);
        };

        weekInput.addEventListener("input", () => {
            draft.week = weekInput.value;
            const w = parseInt(draft.week, 10);
            // Another week starts on its first free map.
            if (w > 0 && w < 10000) draft.slot = s.status === "planned" && s.week === w ? s.slot ?? null : freeSlot(w, s.id);
            ui.subsPlanArm = null;
            draw();
        });
        weekInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") dyn.querySelector(".nrc-acts .button")?.click();
        });
        draw();
        return wrap;
    }

    function renderSubLists() {
        if (!ui.subsRoot) return;
        renderSubsHead();
        ui.subsNoteBox.textContent = ui.subsNote || "";
        ui.subsNoteBox.hidden = !ui.subsNote;
        const list = ui.subsListBox;
        list.textContent = "";
        ui.subsDetailBox = null;
        const rows = subsRows();
        if (ui.subsError && !rows) {
            list.appendChild(el("div", "nrc-empty", ui.subsError.status === 403 ? "This profile isn't the owner, so submissions stay closed." : "Couldn't load submissions. " + (ui.subsError.reason ? ui.subsError.reason + " " : "") + "Press Refresh."));
            return;
        }
        if (!rows) {
            list.appendChild(el("div", "nrc-empty", "Loading…"));
            return;
        }
        if (!rows.length) {
            const weeks = ui.subsFilter === "planned" && ui.subsWeeks.size;
            list.appendChild(el("div", "nrc-empty", weeks ? "Nothing planned for " + weeksText(ui.subsWeeks) + "." : SUB_EMPTY[ui.subsFilter] || SUB_EMPTY.all));
            return;
        }
        const headers = [["Track", "name"], ["Author", "name"], ["Sent by", "name"], ["Mode"], ["Scenery"], ["Sent", "num"], ["Size", "num"], ["Note", "name"], ["Status"]];
        const wrap = table(headers, rows.map((s) => {
            const who = el("span", null, s.nickname || "–");
            if (s.userId12) who.appendChild(el("span", "tabs", s.userId12.slice(0, 8)));
            const note = el("span", null, s.note || "");
            note.title = s.note || "";
            const status = el("span", null, subStatus(s));
            if (s.replies) status.appendChild(el("span", "nrc-reply", s.replies === 1 ? "new reply" : s.replies + " new replies"));
            else if (s.msgs) status.appendChild(el("span", "tabs", "messaged"));
            if (s.status === "planned") status.style.color = ACCENT;
            else if (s.status === "rejected") status.style.color = "rgba(255,255,255,.45)";
            return [s.name || "Untitled", s.author || "–", who, SUB_MODES[s.mode] || "Normal", s.env != null && s.env !== "" ? String(s.env) : "–", s.created ? fmt.dateTime(s.created) : "–", subSize(s.size), note, status];
        }));
        list.appendChild(wrap);
        const trs = wrap.querySelectorAll("tbody tr");
        trs.forEach((tr, i) => {
            const s = rows[i];
            tr.className = "pick" + (s.id === ui.subsPick ? " sel" : "");
            tr.title = "Click for actions";
            tr.addEventListener("click", () => pickSub(s, false));
        });
        // The open submission's actions drop down right under its row.
        const at = rows.findIndex((s) => s.id === ui.subsPick);
        if (at < 0) return;
        const detail = el("tr", "nrc-subdetail");
        const td = el("td");
        td.colSpan = headers.length;
        ui.subsDetailBox = el("div", "nrc-subbox");
        td.appendChild(ui.subsDetailBox);
        detail.appendChild(td);
        trs[at].after(detail);
        // A wide table scrolls sideways; the actions stay in view.
        if (wrap.clientWidth) ui.subsDetailBox.style.maxWidth = wrap.clientWidth + "px";
        renderSubDetail(rows[at]);
    }

    function resumeSubs() {
        const r = ui.subsResume;
        ui.subsResume = null;
        if (!r || ui.overlay) return;
        ui.tab = "subs";
        ui.subsFilter = r.filter;
        ui.subsPick = r.pick;
        open();
    }

    function renderSubsTab(body) {
        if (!ui.subsRoot) ui.subsRoot = buildSubs();
        if (ui.subsRoot.parentNode !== body) {
            body.textContent = "";
            body.appendChild(ui.subsRoot);
        }
        renderSubLists();
    }

    function render() {
        if (!ui.overlay) return;
        const body = ui.body;
        const scroll = body.scrollTop;
        hideTip();
        ui.charts = [];
        for (const b of ui.overlay.querySelectorAll("[data-range]")) b.classList.toggle("on", b.dataset.range === ui.range);
        for (const b of ui.overlay.querySelectorAll("[data-tab]")) b.classList.toggle("on", b.dataset.tab === ui.tab);
        if (ui.tab === "announce") {
            renderAnnounce(body);
            return;
        }
        if (ui.tab === "tags") {
            renderTagsTab(body);
            return;
        }
        if (ui.tab === "bans") {
            renderBansTab(body);
            return;
        }
        if (ui.tab === "subs") {
            renderSubsTab(body);
            return;
        }
        if (ui.tab === "feedback") {
            renderFeedbackTab(body);
            return;
        }
        if (ui.tab === "economy") {
            renderEconomyTab(body);
            for (const draw of ui.charts) draw();
            body.scrollTop = scroll;
            return;
        }
        body.textContent = "";

        if (ui.error && !ui.stats) {
            const box = el("div", "nrc-status", ui.error.status === 403
                ? "This profile isn't the owner, so Race Control stays closed."
                : "Couldn't reach Race Control.");
            if (ui.error.status !== 403) {
                box.appendChild(document.createElement("br"));
                const retry = el("button", "button", "Retry");
                retry.addEventListener("click", () => {
                    ui.error = null;
                    render();
                    loadStats();
                });
                box.appendChild(retry);
            }
            body.appendChild(box);
            return;
        }
        if (ui.tab === "anticheat") {
            renderAntiCheat(body);
            return;
        }
        if (!ui.stats || !ui.live) {
            body.appendChild(el("div", "nrc-status", "Loading telemetry…"));
            return;
        }

        const s = ui.stats;
        if (ui.tab === "overview") renderOverview(body, s);
        else if (ui.tab === "live") renderLive(body);
        else if (ui.tab === "drivers") renderDrivers(body, s);
        else if (ui.tab === "tracks") renderTracks(body, s);
        else renderAudience(body, s);

        const foot = el("div", "nrc-foot",
            "Owner only. Times are in your time zone. Visitors are anonymous ids kept in each browser, so one person on two devices counts twice. " +
            (ui.error ? "Last refresh failed; showing the previous numbers." : "Press Refresh for new numbers."));
        body.appendChild(foot);
        for (const draw of ui.charts) draw();
        body.scrollTop = scroll;
    }

    function onResize() {
        for (const draw of ui.charts) draw();
    }

    function onKey(e) {
        if (subsKey(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if (e.code === "Escape" || e.key === "Escape") {
            e.preventDefault();
            e.stopImmediatePropagation();
            close();
        }
    }

    function close() {
        if (!ui.overlay) return;
        ui.overlay.remove();
        tip.remove();
        ui.overlay = null;
        ui.stats = null;
        ui.charts = [];
        ui.annRoot = ui.annLive = ui.annList = ui.annStatus = null;
        ui.tagsRoot = ui.tagsWho = ui.tagsLists = null;
        ui.bansRoot = null;
        ui.subsRoot = ui.subsNoteBox = ui.subsDetailBox = ui.subsListBox = ui.subsToggleBox = ui.subsToolsBox = null;
        ui.subsError = ui.subsPick = ui.subsArm = ui.subsPlanArm = null;
        ui.subsLoading = false;
        ui.subsTicket++;
        ui.subsFilter = "new";
        ui.subsNote = "";
        ui.subsBusy = false;
        if (!ui.subsResume) {
            ui.subsDraft = {};
            ui.subsTracks.clear();
        }
        clearTimeout(ui.subsArmTimer);
        ui.annArmed = false;
        clearTimeout(ui.annArmTimer);
        ui.refreshBtn = ui.updatedText = ui.liveDot = ui.liveText = null;
        cancelAnimationFrame(ui.raf);
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("resize", onResize);
    }

    function ensureStyle() {
        if (document.getElementById("nrc-style")) return;
        const style = el("style");
        style.id = "nrc-style";
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    function open() {
        if (ui.overlay) return;
        ensureStyle();
        const overlay = el("div");
        overlay.id = "nrc-overlay";
        const panel = el("div", "nrc-panel");
        panel.appendChild(el("div", "nrc-checker"));

        const head = el("div", "nrc-head");
        const title = el("div", "nrc-title");
        title.appendChild(el("h1", null, "Race Control"));
        title.appendChild(el("span", "nrc-tag", "OWNER ONLY"));
        head.appendChild(title);
        const live = el("div", "nrc-live");
        ui.liveDot = el("span", "nrc-dot off");
        ui.liveText = el("span", null, "…");
        live.appendChild(ui.liveDot);
        live.appendChild(ui.liveText);
        head.appendChild(live);
        const chips = el("div", "nrc-chips");
        for (const [key, label] of RANGES) {
            const b = el("button", "button nrc-chip", label);
            b.dataset.range = key;
            b.addEventListener("click", () => {
                if (ui.range === key) return;
                ui.range = key;
                ui.stats = null;
                ui.error = null;
                ensureTab();
            });
            chips.appendChild(b);
        }
        head.appendChild(chips);
        const refresh = el("div", "nrc-refresh");
        ui.updatedText = el("span", null, "");
        ui.refreshBtn = el("button", "button", "Refresh");
        ui.refreshBtn.addEventListener("click", refreshTab);
        refresh.appendChild(ui.updatedText);
        refresh.appendChild(ui.refreshBtn);
        head.appendChild(refresh);
        const closeBtn = el("button", "button nrc-close", "✕");
        closeBtn.setAttribute("aria-label", "Close");
        closeBtn.addEventListener("click", close);
        head.appendChild(closeBtn);
        panel.appendChild(head);

        const tabs = el("div", "nrc-tabs");
        for (const [key, label] of TABS) {
            const b = el("button", "button nrc-tab", label);
            b.dataset.tab = key;
            b.addEventListener("click", () => {
                ui.tab = key;
                ui.body.scrollTop = 0;
                ensureTab();
            });
            tabs.appendChild(b);
        }
        panel.appendChild(tabs);
        ui.body = el("div", "nrc-body");
        ui.body.addEventListener("scroll", hideTip, { passive: true });
        panel.appendChild(ui.body);
        overlay.appendChild(panel);
        overlay.addEventListener("pointerdown", (e) => {
            if (e.target === overlay) close();
        });
        document.body.appendChild(overlay);
        document.body.appendChild(tip);
        ui.overlay = overlay;

        window.addEventListener("keydown", onKey, true);
        window.addEventListener("resize", onResize);
        ui.raf = requestAnimationFrame(tick);
        ui.live = null;
        ensureTab();
        // One request per opening puts the count of new submissions on the tab label, and one the count of unread feedback.
        if (ui.tab !== "subs") loadSubs();
        if (ui.tab !== "feedback") window.__nswsFeedback?.inbox.unseen(window.__nswsOwner).then(feedbackLabel, () => {});
    }

    window.__nswsOwnerPanel = { open, close, checkRun };
})();
