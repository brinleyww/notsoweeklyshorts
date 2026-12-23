// The universal chat window. Off until the player turns it on in Settings ("Chat"). The
// Worker censors every message and nickname before anyone sees them, so nothing here is
// trusted to do that.
(function () {
    const API = window.__nswsApiBase;
    if (!API || !window.WebSocket) return;

    const ENABLED_KEY = "_nswsChatEnabled";
    const LAYOUT_KEY = "_nswsChatLayout";
    const VISITOR_KEY = "nsws_visitor";
    const PING_SOUND_KEY = "_nswsChatPingSound";
    const RECENT_EMOJI_KEY = "_nswsChatRecentEmoji";
    const WS_URL = API.replace(/^http/, "ws") + "nsws/chat";
    // The same chat over plain HTTPS long-polling, for networks (often school or work) whose
    // firewall blocks WebSockets but lets ordinary requests like the leaderboard's through.
    const HTTP_URL = API + "nsws/chat/";
    const TRANSPORT_KEY = "_nswsChatHttpAt";
    const WS_OPEN_TIMEOUT_MS = 8000;
    const WS_FAILS_BEFORE_HTTP = 2;
    const HTTP_REMEMBER_MS = 12 * 3600000;
    const POLL_ABORT_MS = 35000;
    const HIDDEN_DROP_MS = 60000;
    const MAX_POLL_GAP_MS = 10000;
    const MAX_BUSY_MS = 15 * 60000;
    // The last messages, shown while the chat can't connect (mod/nsws_offline.js has the busy state).
    const LOG_KEY = "_nswsChatLog";
    const LOG_KEEP = 40;
    const LOG_MAX_AGE_MS = 24 * 3600000;
    const BUSY_CHECK_MS = 10 * 60000;
    const SEND_ABORT_MS = 15000;
    const EMOJI_URL = "mod/nsws_emoji.json";
    // Uploads, served by the Worker. Images are checked by its model first (proxy/src/chatmedia.js);
    // other files only for programs (proxy/src/chatfiles.js).
    const FILE_URL = API + "nsws/chat/file/";
    const MAX_UPLOAD = 10 * 1024 * 1024;
    // The owner's files (not images) can be bigger. They go up in pieces, one at a time (ChatRoom.uploadBig).
    const OWNER_MAX_UPLOAD = 100 * 1024 * 1024;
    const BIG_PIECE = 8000000;
    // Other images are redrawn as WebP at most this many pixels across, which also drops their metadata.
    const STILL_SIDE = 1600;
    // GIF search comes from KLIPY, called straight from the page as their terms require. The key
    // (window.__nswsKlipyKey, index.html) is a public app key; without one only favourites show.
    const KLIPY_KEY = window.__nswsKlipyKey || "";
    const KLIPY_API = "https://api.klipy.com/api/v1/";
    const KLIPY_URL = /^https:\/\/static[12]?\.klipy\.com\/[A-Za-z0-9._~\/-]{1,250}(\?[A-Za-z0-9._~=&%-]{0,200})?$/;
    const GIF_PAGE = 24;
    const GIF_STARS_KEY = "_nswsChatGifStars";
    const MAX_STARS = 100;
    const MEDIA_KEY = "_nswsChatMedia";
    const MEDIA_MODES = [{ id: "show", title: "Show" }, { id: "click", title: "Click to show" }];
    // Searches the page won't send, on top of KLIPY's PG-13 filter and the chat's slur list.
    const GIF_BLOCKED = /(?:^|[^a-z])(?:porn\w*|sex(?:y|ier|iest|ual\w*|ting|t|ts)?|nsfw|nudes?|nudity|naked|hentai|boobs?|boobies|tits|titty|titties|dicks?|cocks?|penis\w*|vagina\w*|puss(?:y|ies)|cum(?:s|ming|shot\w*)?|horny|onlyfans|rule ?34|milfs?|thots?|strip(?:per|pers|ping|tease)|xxx+|erotic\w*|fetish\w*|bdsm|nipples?|orgasm\w*|blowjob\w*|handjob\w*|anal|dildos?|vibrators?|lingerie|twerk\w*|booty|ahegao|futa\w*|lewd\w*|kinky?|bondage|camgirls?|thicc|jerk ?off|masturbat\w*|genital\w*|seductive|sensual)(?![a-z])/;
    const MAX_TEXT = 200;
    const MAX_ITEMS = 200;
    const KEEPALIVE_MS = 30000;
    const STABLE_MS = 60000;
    const SLOW_MS = 1000;
    const PING_SOUND_GAP_MS = 4000;
    const WHO_MS = 5000;
    // Messages from one player closer together than this share one name header.
    const GROUP_MS = 5 * 60000;
    const WHISPER_COLOR = "#b48cff";
    const RECENT_EMOJI = 27;
    const MAX_SUGGEST = 12;
    // Messages of only emoji, up to this many, are shown large.
    const JUMBO_MAX = 27;
    const LINK = /\bhttps?:\/\/[^\s<>"]+/gi;
    const TITLE_MARK = "(@) ";
    const MIN_W = 260;
    const MIN_H = 180;
    const MARGIN = 8;
    const LOG_BG = [0x21, 0x2b, 0x58];
    const FONT_KEY = "_nswsChatFont";
    const DEVICE_EMOJI = "'NSWS Flags','Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji'";
    // The chat's own font choice (Settings > Chat). Discord draws emoji with Twemoji, so its look does too.
    const FONTS = [
        { id: "polytrack", title: "PolyTrack", text: "ForcedSquare,Arial", emoji: DEVICE_EMOJI, style: "italic", nameWeight: "bold" },
        { id: "discord", title: "Discord", text: "'NSWS Figtree'", emoji: "'NSWS Twemoji'," + DEVICE_EMOJI, style: "normal", nameWeight: "600" },
        { id: "rounded", title: "Rounded", text: "'NSWS Nunito'", emoji: DEVICE_EMOJI, style: "normal", nameWeight: "800" },
        { id: "system", title: "System", text: "system-ui,-apple-system,'Segoe UI',Roboto,Arial", emoji: DEVICE_EMOJI, style: "normal", nameWeight: "600" },
    ];
    const icon = (...codes) => String.fromCodePoint(...codes);
    const QUICK_REACTIONS = [0x1f44d, 0x1f602, 0x1f525].map((c) => String.fromCodePoint(c));
    const EDIT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 8.5l3 3"/></svg>';
    const DELETE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>';
    const REPLY_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 7 5 12l5 5"/><path d="M5 12h9a5 5 0 0 1 5 5v1"/></svg>';
    const ADD_REACTION_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20.6 13.4A9 9 0 1 1 13 3.1"/><path d="M8.5 14.5s1.2 1.6 3.5 1.6 3.5-1.6 3.5-1.6"/><path d="M9 9.5h.01M15 9.5h.01"/><path d="M19 2.5v6M16 5.5h6"/></svg>';
    const STAR_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8z"/></svg>';
    const STARRED_ICON = STAR_ICON.replace('fill="none"', 'fill="currentColor"');
    const ATTACH_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>';
    const FILE_ICON = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
    const TAB_ICONS = [0x1f600, 0x1f44b, 0x1f43b, 0x1f354, 0x1f697, 0x26bd, 0x1f4a1, 0x1f523, 0x1f3c1];

    // A font only downloads once something on screen uses it. Credits: mod/fonts/LICENSES.txt.
    // NSWS Flags is there because Windows has no flag emoji; it covers only flag characters, so it
    // goes first, ahead of text fonts that would otherwise draw a flag as two letters.
    const FONT_CSS = `
@font-face{font-family:'NSWS Flags';src:url(mod/fonts/TwemojiCountryFlags.woff2) format('woff2');unicode-range:U+1F1E6-1F1FF,U+1F3F4,U+E0061-E007F;font-display:swap;}
@font-face{font-family:'NSWS Figtree';src:url(mod/fonts/Figtree.woff2) format('woff2');font-weight:300 900;font-display:swap;}
@font-face{font-family:'NSWS Nunito';src:url(mod/fonts/Nunito.woff2) format('woff2');font-weight:200 1000;font-display:swap;}
@font-face{font-family:'NSWS Twemoji';src:url(mod/fonts/Twemoji.woff2) format('woff2');font-display:swap;}
`;

    // The game's stylesheet sets ForcedSquare italic on every element (*), so everything in the
    // chat inherits from the window instead, which holds the chosen font.
    const CSS = `
#nsws-chat,#nsws-chat-toast{font-style:var(--nsws-chat-font-style);line-height:1.2;}
#nsws-chat *,#nsws-chat-toast *{font-family:inherit;font-style:inherit;line-height:inherit;}
#nsws-chat{position:fixed;z-index:90;display:flex;flex-direction:column;min-width:${MIN_W}px;min-height:${MIN_H}px;background:var(--surface-color,#28346a);color:var(--text-color,#fff);font-family:'NSWS Flags',var(--nsws-chat-text),var(--nsws-chat-emoji),sans-serif;font-size:16px;box-shadow:0 8px 28px rgba(0,0,0,.45);pointer-events:auto;touch-action:none;}
#nsws-chat.min{min-height:0;height:auto!important;width:230px!important;min-width:0;}
#nsws-chat.min>:not(.bar){display:none!important;}
#nsws-chat.full{left:0!important;top:0!important;width:100%!important;height:100%!important;z-index:10002;font-size:19px;}
#nsws-chat.full>.grip{display:none;}
#nsws-chat>.bar{display:flex;align-items:center;gap:6px;height:36px;flex-shrink:0;padding:0 4px 0 10px;background:var(--button-color,#112052);cursor:move;user-select:none;}
#nsws-chat.full>.bar{cursor:default;}
#nsws-chat>.bar>.title{flex-shrink:0;}
#nsws-chat>.bar>.online{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:13px;opacity:.75;}
#nsws-chat>.bar>.online::before{content:"";display:inline-block;width:8px;height:8px;margin-right:5px;border-radius:50%;background:#3ba55d;vertical-align:1px;}
#nsws-chat>.bar>.online:empty::before{display:none;}
#nsws-chat>.bar>.unread{display:none;min-width:20px;padding:0 6px;border-radius:10px;background:#e0464b;font-size:14px;line-height:20px;text-align:center;}
#nsws-chat.min>.bar>.unread.on{display:block;}
#nsws-chat>.bar>.unread.ping{background:#f0b232;color:#1a1a1a;}
#nsws-chat>.bar>button{width:30px;height:28px;padding:0;border:0;background:transparent;color:inherit;font:inherit;font-size:18px;line-height:28px;cursor:pointer;}
#nsws-chat>.bar>button:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat.ping-flash{animation:nsws-chat-ping 1.8s ease-out;}
@keyframes nsws-chat-ping{0%,35%{box-shadow:0 0 0 3px #f0b232,0 8px 28px rgba(0,0,0,.45);}100%{box-shadow:0 0 0 0 rgba(240,178,50,0),0 8px 28px rgba(0,0,0,.45);}}
#nsws-chat>.log{flex:1;min-height:0;overflow-y:auto;padding:4px 0 8px;background:var(--surface-secondary-color,#212b58);user-select:text;touch-action:pan-y;overflow-wrap:anywhere;}
#nsws-chat .m{position:relative;padding:1px 10px 1px 24px;line-height:1.35;}
#nsws-chat .m::before{content:"";position:absolute;left:11px;top:0;bottom:0;width:3px;background:var(--c);opacity:.8;}
#nsws-chat .m.head{margin-top:12px;padding-top:2px;}
#nsws-chat .m.head::before{border-radius:2px 2px 0 0;}
#nsws-chat .m:hover,#nsws-chat .m.open{background:rgba(0,0,0,.14);}
#nsws-chat .m>.meta{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 7px;}
#nsws-chat .m>.meta>.nick{font-weight:var(--nsws-chat-name-weight);}
#nsws-chat .m>.meta>.nick.link{cursor:pointer;}
#nsws-chat .m>.meta>.nick.link:hover{text-decoration:underline;}
#nsws-chat .m>.meta>.badge{align-self:center;padding:0 5px;background:#e6a23c;color:#1a1a1a;font-family:ForcedSquare,Arial,sans-serif;font-style:italic;font-weight:normal;font-size:.7em;line-height:1;}
#nsws-chat .m>.meta>.nsws-tag{align-self:center;font-size:.68em;}
#nsws-chat .m>.meta>.time{font-size:.7em;opacity:.5;}
#nsws-chat .m>.text.jumbo{font-family:var(--nsws-chat-emoji),sans-serif;font-size:2.3em;line-height:1.2;}
#nsws-chat .m.pinged{background:rgba(240,178,50,.12);box-shadow:inset 3px 0 0 #f0b232;}
#nsws-chat .m.pinged:hover,#nsws-chat .m.pinged.open{background:rgba(240,178,50,.18);}
#nsws-chat .mention{padding:0 2px;background:rgba(88,101,242,.35);color:#d4d8ff;}
#nsws-chat a.link{color:#00a8fc;text-decoration:none;cursor:pointer;}
#nsws-chat a.link:hover{text-decoration:underline;}
#nsws-chat .m>.actions{position:absolute;top:-14px;right:10px;z-index:1;display:none;align-items:center;gap:1px;padding:2px;border-radius:6px;background:var(--surface-color,#28346a);box-shadow:0 2px 10px rgba(0,0,0,.45);}
#nsws-chat .m:first-child>.actions{top:2px;}
#nsws-chat .m:hover>.actions,#nsws-chat .m.open>.actions{display:flex;}
#nsws-chat .m>.actions>.time{padding:0 6px;font-size:11px;white-space:nowrap;opacity:.6;}
#nsws-chat .m>.actions>button{display:flex;align-items:center;justify-content:center;width:28px;height:26px;padding:0;border:0;border-radius:4px;background:transparent;color:inherit;font-family:var(--nsws-chat-emoji),sans-serif;font-size:16px;cursor:pointer;}
#nsws-chat .m>.actions>button.more{font-family:inherit;font-weight:bold;}
#nsws-chat .m>.actions>button:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat .m>.reactions{display:flex;flex-wrap:wrap;gap:4px;margin:3px 0 2px;}
#nsws-chat .reaction{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 7px;border:1px solid transparent;border-radius:8px;background:rgba(255,255,255,.08);color:inherit;font:inherit;font-size:13px;cursor:pointer;}
#nsws-chat .reaction:hover{border-color:rgba(255,255,255,.28);}
#nsws-chat .reaction.mine{border-color:#5865f2;background:rgba(88,101,242,.3);}
#nsws-chat .reaction>.e{font-family:var(--nsws-chat-emoji),sans-serif;font-size:16px;line-height:1;}
#nsws-chat .reaction.add{display:none;opacity:.75;}
#nsws-chat .m:hover .reaction.add,#nsws-chat .m.open .reaction.add{display:inline-flex;}
#nsws-chat svg{display:block;pointer-events:none;}
#nsws-chat>.log>.sys{padding:6px 14px 2px;font-size:.8em;font-style:italic;text-align:center;opacity:.6;}
#nsws-chat>.log>.sys>button{margin-left:6px;padding:0;border:0;background:none;color:#00a8fc;font:inherit;font-style:normal;cursor:pointer;}
#nsws-chat>.log>.sys>button:hover{text-decoration:underline;}
#nsws-chat .folded>.fold-bar{display:flex;align-items:center;gap:8px;margin:2px 0;padding:3px 14px;font-size:.85em;}
#nsws-chat .folded>.fold-bar>span{opacity:.6;}
#nsws-chat .folded>.fold-bar>button{padding:0;border:0;background:none;color:#00a8fc;font:inherit;cursor:pointer;}
#nsws-chat .folded>.fold-bar>button:hover{text-decoration:underline;}
#nsws-chat .folded>.fold-body{display:none;}
#nsws-chat .folded.open>.fold-body{display:block;}
#nsws-chat .log .tools{display:flex;flex-wrap:wrap;gap:4px;padding:3px 10px 6px 24px;}
#nsws-chat .log .tools>button,#nsws-chat>form>button{border:0;background:var(--button-color,#112052);color:inherit;font:inherit;font-size:14px;padding:3px 8px;cursor:pointer;}
#nsws-chat .log .tools>button:hover,#nsws-chat>form>button:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat .log .tools>input{flex:1 0 100%;min-width:0;box-sizing:border-box;border:0;outline:0;background:var(--surface-tertiary-color,#192042);color:inherit;font:inherit;font-size:14px;padding:3px 8px;user-select:text;}
#nsws-chat>.status{flex-shrink:0;padding:3px 10px;font-size:14px;background:var(--surface-tertiary-color,#192042);opacity:.8;}
#nsws-chat>.status:empty{display:none;}
#nsws-chat .m.reply::before{top:22px;}
#nsws-chat .m>.text>.edited{margin-left:5px;font-size:.62em;opacity:.5;white-space:nowrap;}
#nsws-chat .m.editing,#nsws-chat .m.editing:hover{background:rgba(0,0,0,.14);}
#nsws-chat .m>.editor{margin:2px 0 4px;}
#nsws-chat .m>.editor>textarea{display:block;width:100%;box-sizing:border-box;min-height:32px;padding:6px 9px;border:0;border-radius:6px;outline:0;resize:none;overflow:hidden;background:var(--surface-tertiary-color,#192042);color:inherit;font:inherit;line-height:1.35;user-select:text;}
#nsws-chat .m>.editor>.hint{margin-top:4px;font-size:.7em;opacity:.8;}
#nsws-chat .m>.editor>.hint>a{color:#00a8fc;cursor:pointer;}
#nsws-chat .m>.editor>.hint>a:hover{text-decoration:underline;}
#nsws-chat .m>.actions>button.danger:hover{background:#da373c;color:#fff;}
#nsws-chat>.confirm{position:absolute;inset:36px 0 0 0;z-index:6;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);}
#nsws-chat>.confirm>.box{width:min(380px,calc(100% - 24px));overflow:hidden;border-radius:8px;background:var(--surface-color,#28346a);box-shadow:0 8px 28px rgba(0,0,0,.5);}
#nsws-chat>.confirm>.box>h3{margin:0;padding:16px 16px 6px;font-size:1.15em;}
#nsws-chat>.confirm>.box>p{margin:0;padding:0 16px 12px;font-size:.9em;line-height:1.35;opacity:.85;}
#nsws-chat>.confirm>.box>.preview{max-height:120px;margin:0 16px 12px;padding:8px 10px;overflow:hidden;border-radius:6px;background:var(--surface-secondary-color,#212b58);box-shadow:0 2px 8px rgba(0,0,0,.3);line-height:1.35;overflow-wrap:anywhere;}
#nsws-chat>.confirm>.box>.preview>.nick{margin-right:6px;font-weight:var(--nsws-chat-name-weight);}
#nsws-chat>.confirm>.box>.tip{padding:0 16px 12px;font-size:.7em;line-height:1.3;opacity:.65;}
#nsws-chat>.confirm>.box>.tip>b{color:#3ba55d;}
#nsws-chat>.confirm>.box>.buttons{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;background:var(--surface-tertiary-color,#192042);}
#nsws-chat>.confirm>.box>.buttons>button{padding:7px 16px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;font-size:.9em;cursor:pointer;}
#nsws-chat>.confirm>.box>.buttons>button:hover{text-decoration:underline;}
#nsws-chat>.confirm>.box>.buttons>button.delete{background:#da373c;}
#nsws-chat>.confirm>.box>.buttons>button.delete:hover{background:#a12d2f;text-decoration:none;}
#nsws-chat .m>.ref{position:relative;display:flex;align-items:center;gap:5px;min-width:0;height:18px;margin-bottom:2px;font-size:.8em;cursor:pointer;}
#nsws-chat .m>.ref::before{content:"";position:absolute;left:-12px;top:9px;width:9px;height:11px;border:2px solid rgba(255,255,255,.3);border-right:0;border-bottom:0;border-top-left-radius:6px;}
#nsws-chat .m>.ref>.who{flex-shrink:0;white-space:nowrap;font-weight:var(--nsws-chat-name-weight);opacity:.9;}
#nsws-chat .m>.ref>.quote{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;opacity:.7;}
#nsws-chat .m>.ref>.quote.gone{font-style:italic;}
#nsws-chat .m>.ref:hover>.quote,#nsws-chat .m>.ref:hover>.who{opacity:1;}
#nsws-chat .m.target,#nsws-chat .m.target:hover{background:rgba(88,101,242,.14);box-shadow:inset 3px 0 0 #5865f2;}
#nsws-chat .m.flash{animation:nsws-chat-flash 1.8s ease-out;}
@keyframes nsws-chat-flash{0%,30%{background:rgba(88,101,242,.4);}100%{background:transparent;}}
#nsws-chat>.replying{display:none;flex-shrink:0;align-items:center;gap:6px;padding:5px 6px 5px 12px;background:var(--surface-tertiary-color,#192042);font-size:14px;}
#nsws-chat>.replying.on{display:flex;}
#nsws-chat>.replying>.what{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;opacity:.85;}
#nsws-chat>.replying>.what>b{font-weight:var(--nsws-chat-name-weight);}
#nsws-chat>.replying>button{flex-shrink:0;padding:3px 7px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer;}
#nsws-chat>.replying>button:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat>.replying>.ping{font-weight:bold;color:#949cf7;}
#nsws-chat>.replying>.ping.off{color:rgba(255,255,255,.45);}
#nsws-chat>form>.whisper-to{display:none;flex-shrink:1;align-items:center;max-width:42%;min-width:0;padding:0 0 0 9px;background:var(--surface-tertiary-color,#192042);box-shadow:inset 3px 0 0 ${WHISPER_COLOR};color:${WHISPER_COLOR};font-size:14px;white-space:nowrap;}
#nsws-chat.whispering>form>.whisper-to{display:flex;}
#nsws-chat>form>.whisper-to>span{overflow:hidden;text-overflow:ellipsis;}
#nsws-chat>form>.whisper-to>button{flex-shrink:0;align-self:stretch;padding:0 7px;border:0;background:transparent;color:var(--text-color,#fff);font:inherit;cursor:pointer;opacity:.6;}
#nsws-chat>form>.whisper-to>button:hover{opacity:1;}
#nsws-chat.whispering>form>.icon-button,#nsws-chat.whispering>form>.gif-button{display:none;}
#nsws-chat .m.whisper{background:rgba(180,140,255,.08);}
#nsws-chat .m.whisper>.meta>.dir{opacity:.65;}
#nsws-chat.has-reply>.suggest,#nsws-chat.has-reply>.emoji-panel{bottom:80px;}
#nsws-chat>form{display:flex;flex-shrink:0;gap:6px;padding:6px;}
#nsws-chat>form>input{flex:1;min-width:0;padding:6px 8px;border:0;outline:0;background:var(--surface-tertiary-color,#192042);color:inherit;font:inherit;user-select:text;}
#nsws-chat>form>input:focus{box-shadow:inset 0 0 0 2px var(--button-hover-color,#334b77);}
#nsws-chat>form>button{font-size:16px;padding:0 14px;}
#nsws-chat>form>button.emoji-button{padding:0 6px;background:transparent;font-family:var(--nsws-chat-emoji),sans-serif;font-size:20px;filter:grayscale(1);opacity:.75;}
#nsws-chat>form>button.emoji-button:hover,#nsws-chat>form>button.emoji-button.on{background:transparent;filter:none;opacity:1;transform:scale(1.12);}
#nsws-chat>.suggest{position:absolute;left:6px;right:6px;bottom:48px;z-index:2;display:none;flex-direction:column;max-height:min(300px,calc(100% - 90px));background:var(--surface-tertiary-color,#192042);box-shadow:0 -4px 16px rgba(0,0,0,.4);}
#nsws-chat>.suggest.on{display:flex;}
#nsws-chat>.suggest>.head{flex-shrink:0;padding:7px 10px 5px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;opacity:.65;}
#nsws-chat>.suggest>.list{overflow-y:auto;padding-bottom:4px;}
#nsws-chat>.suggest>.list>div{display:flex;align-items:center;gap:9px;padding:5px 10px;cursor:pointer;}
#nsws-chat>.suggest>.list>div.sel{background:var(--button-hover-color,#334b77);}
#nsws-chat>.suggest>.list>div>.e{width:24px;font-family:var(--nsws-chat-emoji),sans-serif;font-size:20px;text-align:center;}
#nsws-chat>.suggest>.list>div>.dot{width:12px;height:12px;margin:0 6px;border-radius:50%;}
#nsws-chat>.emoji-panel{position:absolute;right:6px;bottom:48px;z-index:3;display:none;flex-direction:column;width:min(352px,calc(100% - 12px));height:min(340px,calc(100% - 90px));background:var(--surface-tertiary-color,#192042);box-shadow:0 -4px 20px rgba(0,0,0,.5);}
#nsws-chat>.emoji-panel.on{display:flex;}
#nsws-chat>.emoji-panel>input{flex-shrink:0;margin:8px 8px 6px;padding:6px 8px;border:0;outline:0;background:var(--surface-secondary-color,#212b58);color:inherit;font:inherit;font-size:15px;user-select:text;}
#nsws-chat>.emoji-panel>.tabs{display:flex;flex-shrink:0;gap:2px;padding:0 6px 6px;overflow-x:auto;}
#nsws-chat>.emoji-panel>.tabs>button{flex:1 0 auto;min-width:28px;height:28px;padding:0;border:0;background:transparent;font-family:var(--nsws-chat-emoji),sans-serif;font-size:17px;cursor:pointer;filter:grayscale(1);opacity:.6;}
#nsws-chat>.emoji-panel>.tabs>button:hover,#nsws-chat>.emoji-panel>.tabs>button.on{background:var(--button-hover-color,#334b77);filter:none;opacity:1;}
#nsws-chat>.emoji-panel>.grid{position:relative;flex:1;min-height:0;overflow-y:auto;padding:0 6px 6px;touch-action:pan-y;}
#nsws-chat>.emoji-panel>.grid>section>h4{position:sticky;top:0;z-index:1;margin:0;padding:6px 4px 4px;background:var(--surface-tertiary-color,#192042);color:rgba(255,255,255,.7);font-size:12px;font-weight:normal;letter-spacing:.04em;text-transform:uppercase;}
#nsws-chat>.emoji-panel>.grid>section>.set{display:grid;grid-template-columns:repeat(auto-fill,minmax(34px,1fr));}
#nsws-chat>.emoji-panel>.grid>section>.set>span{display:flex;align-items:center;justify-content:center;height:34px;font-family:var(--nsws-chat-emoji),sans-serif;font-size:22px;cursor:pointer;}
#nsws-chat>.emoji-panel>.grid>section>.set>span:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat>.emoji-panel>.grid>.none{padding:20px;text-align:center;opacity:.6;}
#nsws-chat>.emoji-panel>.preview{display:flex;flex-shrink:0;align-items:center;gap:8px;height:40px;padding:0 10px;background:var(--surface-secondary-color,#212b58);font-size:14px;overflow:hidden;white-space:nowrap;}
#nsws-chat>.emoji-panel>.preview>.big{font-family:var(--nsws-chat-emoji),sans-serif;font-size:24px;}
#nsws-chat-toast{position:fixed;z-index:91;max-width:320px;padding:8px 12px 8px 10px;border-left:3px solid #f0b232;background:var(--surface-color,#28346a);color:var(--text-color,#fff);font-family:'NSWS Flags',var(--nsws-chat-text),var(--nsws-chat-emoji),sans-serif;font-size:15px;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none;overflow-wrap:anywhere;transition:opacity .6s;}
#nsws-chat-toast.out{opacity:0;}
#nsws-chat>.chans{display:none;flex-shrink:0;background:var(--button-color,#112052);}
#nsws-chat.incup>.chans{display:flex;}
#nsws-chat>.chans>button{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 8px;border:0;border-bottom:2px solid transparent;background:transparent;color:inherit;font:inherit;font-size:15px;opacity:.65;cursor:pointer;}
#nsws-chat>.chans>button:hover{background:var(--button-hover-color,#334b77);opacity:1;}
#nsws-chat>.chans>button.on{border-bottom-color:var(--text-color,#fff);opacity:1;}
#nsws-chat>.chans>button>.count:not(:empty){min-width:18px;padding:0 5px;border-radius:9px;background:#e0464b;font-size:12px;line-height:18px;}
#nsws-chat>.log>.off{display:flex;flex-direction:column;align-items:center;gap:8px;padding:18px 14px;font-size:.9em;text-align:center;}
#nsws-chat>.log>.off>button{border:0;background:var(--button-color,#112052);color:inherit;font:inherit;font-size:14px;padding:5px 12px;cursor:pointer;}
#nsws-chat>.log>.off>button:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat .m>.meta>.muted{font-size:.7em;color:#ff9a9a;}
body.nsws-incup #nsws-chat{z-index:100060;}
body.nsws-incup #nsws-chat-feed,body.nsws-incup #nsws-chat-toast{z-index:100061;}
body.nsws-incup #nsws-chat-lightbox,body.nsws-incup #nsws-profile{z-index:100070;}
body:has(#nsws-editor:not(.hidden)) #nsws-chat:not(.full),body:has(#nsws-editor:not(.hidden)) #nsws-chat-toast{z-index:10001;}
#nsws-chat-feed{position:fixed;z-index:89;display:flex;flex-direction:column;gap:4px;width:min(380px,calc(100vw - 24px));font-family:'NSWS Flags',var(--nsws-chat-text),var(--nsws-chat-emoji),sans-serif;font-style:var(--nsws-chat-font-style);font-size:15px;line-height:1.25;color:var(--text-color,#fff);pointer-events:none;}
#nsws-chat-feed .line{align-self:flex-start;max-width:100%;padding:5px 10px;background:rgba(25,32,66,.9);overflow-wrap:anywhere;animation:nsws-feed-fade 12s ease both;}
#nsws-chat-feed.typing .line{animation:none;}
#nsws-chat-feed .line b{margin-right:6px;font-weight:var(--nsws-chat-name-weight,bold);}
#nsws-chat-feed form{display:flex;pointer-events:auto;}
#nsws-chat-feed input{flex:1;font:inherit;font-size:16px;color:var(--text-color,#fff);background:#141a38;border:none;outline:none;padding:7px 10px;}
@keyframes nsws-feed-fade{0%,80%{opacity:1;}100%{opacity:0;}}
#nsws-chat>.grip{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 50%,rgba(255,255,255,.35) 50%);}
#nsws-chat .m>.media{position:relative;width:fit-content;max-width:100%;margin:4px 0 2px;}
#nsws-chat .m>.media>img{display:block;max-width:100%;height:auto;border-radius:6px;background:rgba(0,0,0,.25);cursor:zoom-in;}
#nsws-chat .m>.media>.star{position:absolute;top:5px;right:5px;display:none;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:0;border-radius:6px;background:rgba(17,32,82,.85);color:#fff;cursor:pointer;}
#nsws-chat .m>.media:hover>.star,#nsws-chat .m.open>.media>.star{display:flex;}
#nsws-chat .m>.media>.star.on{display:flex;color:#f0b232;}
#nsws-chat .m>.media>.star:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat .m>.media>.reveal{padding:10px 14px;border:0;border-radius:6px;background:rgba(0,0,0,.25);color:inherit;font:inherit;font-size:.85em;cursor:pointer;}
#nsws-chat .m>.media>.reveal:hover{background:var(--button-hover-color,#334b77);}
#nsws-chat .m>.media>video{display:block;max-width:min(100%,360px);max-height:240px;border-radius:6px;background:#000;}
#nsws-chat .m>.media>audio{display:block;width:min(300px,100%);}
#nsws-chat .m>.media>.file{display:flex;align-items:center;gap:10px;width:min(300px,100%);box-sizing:border-box;padding:8px 10px;border-radius:6px;background:rgba(0,0,0,.25);}
#nsws-chat .m>.media>video+.file,#nsws-chat .m>.media>audio+.file{margin-top:4px;padding:4px 8px;}
#nsws-chat .m>.media>.file>svg{flex-shrink:0;opacity:.75;}
#nsws-chat .m>.media>.file>div{min-width:0;}
#nsws-chat .m>.media>.file a{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:#00a8fc;text-decoration:none;}
#nsws-chat .m>.media>.file a:hover{text-decoration:underline;}
#nsws-chat .m>.media>.file .size{font-size:.75em;opacity:.6;}
#nsws-chat .m>.media>.gone{padding:8px 12px;border-radius:6px;background:rgba(0,0,0,.2);font-size:.8em;font-style:italic;opacity:.6;}
#nsws-chat>form>button.icon-button{display:flex;align-items:center;justify-content:center;padding:0 6px;background:transparent;opacity:.75;}
#nsws-chat>form>button.icon-button:hover,#nsws-chat>form>button.icon-button.on{background:transparent;opacity:1;}
#nsws-chat>form>button.gif-button{padding:0 5px;background:transparent;opacity:.75;}
#nsws-chat>form>button.gif-button>span{display:block;padding:1px 4px;border:2px solid currentColor;border-radius:4px;font-family:Arial,sans-serif;font-style:normal;font-size:11px;font-weight:bold;line-height:1.2;}
#nsws-chat>form>button.gif-button:hover,#nsws-chat>form>button.gif-button.on{background:transparent;opacity:1;}
#nsws-chat>.attach{display:none;flex-shrink:0;align-items:center;gap:10px;padding:6px 6px 0 8px;font-size:14px;}
#nsws-chat>.attach.on{display:flex;}
#nsws-chat>.attach>img{width:48px;height:48px;flex-shrink:0;object-fit:cover;border-radius:6px;background:rgba(0,0,0,.25);}
#nsws-chat>.attach>img.file{object-fit:none;}
#nsws-chat>.attach>.what{flex:1;min-width:0;}
#nsws-chat>.attach>.what>div{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
#nsws-chat>.attach>.what>.state{font-size:.85em;opacity:.7;}
#nsws-chat>.attach>.what>.state.bad{color:#f38b8d;opacity:1;}
#nsws-chat>.attach>button{flex-shrink:0;width:30px;height:30px;padding:0;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;cursor:pointer;}
#nsws-chat>.attach>button:hover{background:#da373c;}
#nsws-chat.has-attach>.suggest,#nsws-chat.has-attach>.emoji-panel,#nsws-chat.has-attach>.gif-panel{bottom:102px;}
#nsws-chat.has-attach.has-reply>.suggest,#nsws-chat.has-attach.has-reply>.emoji-panel,#nsws-chat.has-attach.has-reply>.gif-panel{bottom:134px;}
#nsws-chat.has-reply>.gif-panel{bottom:80px;}
#nsws-chat.drop::after{content:"Drop a file to attach it";position:absolute;inset:36px 0 0 0;z-index:7;display:flex;align-items:center;justify-content:center;border:2px dashed rgba(255,255,255,.6);background:rgba(17,32,82,.85);font-size:15px;pointer-events:none;}
#nsws-chat>.gif-panel{position:absolute;right:6px;bottom:48px;z-index:3;display:none;flex-direction:column;width:min(420px,calc(100% - 12px));height:min(420px,calc(100% - 90px));background:var(--surface-tertiary-color,#192042);box-shadow:0 -4px 20px rgba(0,0,0,.5);}
#nsws-chat>.gif-panel.on{display:flex;}
#nsws-chat>.gif-panel>input{flex-shrink:0;margin:8px 8px 6px;padding:6px 8px;border:0;outline:0;background:var(--surface-secondary-color,#212b58);color:inherit;font:inherit;font-size:15px;user-select:text;}
#nsws-chat>.gif-panel>.tabs{display:flex;flex-shrink:0;gap:4px;padding:0 8px 6px;}
#nsws-chat>.gif-panel>.tabs>button{padding:4px 10px;border:0;background:transparent;color:inherit;font:inherit;font-size:14px;cursor:pointer;opacity:.7;}
#nsws-chat>.gif-panel>.tabs>button:hover,#nsws-chat>.gif-panel>.tabs>button.on{background:var(--button-hover-color,#334b77);opacity:1;}
#nsws-chat>.gif-panel>.grid{flex:1;min-height:0;overflow-y:auto;padding:0 8px 8px;touch-action:pan-y;}
#nsws-chat>.gif-panel>.grid>.cols{display:flex;align-items:flex-start;gap:6px;}
#nsws-chat>.gif-panel>.grid>.cols>.col{flex:1;min-width:0;}
#nsws-chat>.gif-panel .tile{position:relative;margin-bottom:6px;border-radius:6px;background:rgba(255,255,255,.06);cursor:pointer;overflow:hidden;}
#nsws-chat>.gif-panel .tile>img{display:block;width:100%;height:auto;}
#nsws-chat>.gif-panel .tile:hover{outline:2px solid #fff;}
#nsws-chat>.gif-panel .tile>.star{position:absolute;top:4px;right:4px;display:none;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:rgba(17,32,82,.85);color:#fff;cursor:pointer;}
#nsws-chat>.gif-panel .tile:hover>.star,#nsws-chat>.gif-panel .tile>.star.on{display:flex;}
#nsws-chat>.gif-panel .tile>.star.on{color:#f0b232;}
#nsws-chat>.gif-panel>.grid>.note{padding:24px 12px;text-align:center;font-size:14px;opacity:.65;}
#nsws-chat>.gif-panel>.grid>.note>button{margin-top:10px;padding:6px 14px;border:0;border-radius:4px;background:var(--button-color,#334b77);color:inherit;font:inherit;font-size:14px;cursor:pointer;}
#nsws-chat>.gif-panel>.grid>.note>button:hover{background:var(--button-hover-color,#3d5a8f);}
#nsws-chat>.gif-panel .tile.blocked{min-height:60px;}
#nsws-chat>.gif-panel .tile.blocked>img{visibility:hidden;}
#nsws-chat>.gif-panel .tile.blocked::after{content:"Blocked on this network";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:4px;font-size:12px;text-align:center;opacity:.6;}
#nsws-chat>.gif-panel>.foot{flex-shrink:0;padding:4px 10px 6px;font-size:11px;text-align:right;opacity:.55;}
#nsws-chat-lightbox{position:fixed;inset:0;z-index:10005;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(0,0,0,.82);cursor:zoom-out;}
#nsws-chat-lightbox>img{max-width:92vw;max-height:84vh;object-fit:contain;}
#nsws-chat-lightbox>a{color:#c9cdfb;font:14px Arial,sans-serif;font-style:normal;}
`;

    function currentFont() {
        const id = storageGet(FONT_KEY);
        return FONTS.find((f) => f.id === id) || FONTS[0];
    }

    function applyFont() {
        const font = currentFont();
        const style = document.documentElement.style;
        style.setProperty("--nsws-chat-text", font.text);
        style.setProperty("--nsws-chat-emoji", font.emoji);
        style.setProperty("--nsws-chat-name-weight", font.nameWeight);
        style.setProperty("--nsws-chat-font-style", font.style);
    }

    function storageGet(key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function storageSet(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch {}
    }

    function readNickname() {
        try {
            const slot = parseInt(localStorage.getItem("polytrack_v5_prod_user_slot") ?? "0", 10);
            const nick = JSON.parse(localStorage.getItem("polytrack_v5_prod_user_" + (slot >= 0 ? slot : 0)))?.nickname;
            return typeof nick === "string" && nick.trim() ? nick.trim() : "Guest";
        } catch {
            return "Guest";
        }
    }

    function visitorId() {
        let id = storageGet(VISITOR_KEY);
        if (!/^[0-9a-f]{32}$/.test(id || "")) {
            id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
            storageSet(VISITOR_KEY, id);
        }
        return id;
    }

    // The Competitions cup chat (competitions/src/chat.ts) joins its own room as the same player.
    window.__nswsChatIdentity = { visitorId, nickname: readNickname, ownerKey };

    function luminance(rgb) {
        const [r, g, b] = rgb.map((v) => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function hslToRgb(h, s, l) {
        const k = (n) => (n + h / 30) % 12;
        const a = s * Math.min(l, 1 - l);
        return [0, 8, 4].map((n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
    }

    // Each player's own colour, from the random hex of their id, so everyone sees the same one.
    // Greys get some colour, and dark colours are lightened (keeping their hue) until they reach
    // 4.5:1 contrast on the chat's dark blue.
    const colors = new Map();
    function nickColor(uid) {
        if (colors.has(uid)) return colors.get(uid);
        const [r, g, b] = [0, 2, 4].map((i) => (parseInt(uid.slice(i, i + 2), 16) || 0) / 255);
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        let l = (max + min) / 2;
        const d = max - min;
        let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let h = d === 0 ? (parseInt(uid.slice(6, 8), 16) || 0) * 360 / 256
            : max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
        h = (h + 360) % 360;
        s = Math.max(s, 0.5);
        const target = 4.5 * (luminance(LOG_BG) + 0.05) - 0.05;
        let rgb = hslToRgb(h, s, l);
        while (luminance(rgb) < target && l < 0.97) rgb = hslToRgb(h, s, l = Math.min(0.97, l + 0.02));
        const hex = "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
        colors.set(uid, hex);
        return hex;
    }

    function sameDay(a, b) {
        return new Date(a).toDateString() === new Date(b).toDateString();
    }

    function shortTime(at) {
        return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }

    function headerTime(at) {
        const now = Date.now();
        if (sameDay(at, now)) return "Today at " + shortTime(at);
        if (sameDay(at, now - 86400000)) return "Yesterday at " + shortTime(at);
        return new Date(at).toLocaleDateString() + " " + shortTime(at);
    }

    let jumboTest = null;
    let emojiCount = null;
    try {
        jumboTest = new RegExp("^(?:\\p{RGI_Emoji}|\\s)+$", "v");
        emojiCount = new RegExp("\\p{RGI_Emoji}", "gv");
    } catch {}

    function isJumbo(text) {
        if (!jumboTest || !jumboTest.test(text)) return false;
        return (text.match(emojiCount) || []).length <= JUMBO_MAX;
    }

    let root = null;
    // In a cup (Cuppa calls setCup) the window has two channels: "cup", the cup's own room, and "all".
    // `ctx` is the channel whose messages the variables below hold; the other's wait in `store`. It is
    // the shown `channel` except while inChannel() updates the hidden one, with `log` null meanwhile.
    let channel = "all";
    let ctx = "all";
    const store = {};
    const unseen = { all: 0, cup: 0 };
    const statusText = { all: "", cup: "" };
    let cup = null;
    let trollTimer = 0;
    let logEl = null;
    let titleEl = null;
    let chanTabs = null;
    let feed = null;
    let feedInput = null;
    let log = null;
    let input = null;
    let statusLine = null;
    let onlineLabel = null;
    let unreadBadge = null;
    let minButton = null;
    let fullButton = null;
    let bellButton = null;
    let trollButton = null;
    let emojiButton = null;
    let suggestBox = null;
    let panel = null;
    let socket = null;
    // The long-polling connection, when WebSockets are blocked: { epoch, seq, key, controllers }.
    let http = null;
    let wsFails = 0;
    let keepAliveTimer = null;
    let retryTimer = null;
    let retryDelay = 2000;
    let logTimer = null;
    let me = null;
    let items = [];
    let unread = 0;
    let mentions = 0;
    let suggest = { kind: null, items: [], index: 0 };
    let users = [];
    let usersAt = 0;
    let toast = null;
    let audio = null;
    let lastChime = 0;
    // The page title from before a ping marked it, or null while it isn't marked.
    let titleBefore = null;
    // Sending waits until readyAt: one second after each message (slow mode), or the end of a timeout.
    let readyAt = 0;
    let timedOut = false;
    let lastText = "";
    // The message being answered: { id, uid, nick, ping }. lastReply is what the last send
    // answered, put back if the server refuses that message.
    let replyTo = null;
    let lastReply = null;
    let replyBar = null;
    // Whispers: the name the box is whispering to (or null), the last name that whispered us (for /r),
    // the name the last send whispered (put back if the server refuses it), and the newest whisper id seen (polling).
    let whisperTo = null;
    let whisperFrom = null;
    let lastWhisper = null;
    let whisperIds = new Set();
    let whisperSeen = 0;
    let whisperChip = null;
    // The message being edited in place: { id, draft }. It survives re-renders of the log.
    let editing = null;
    let confirmBox = null;
    // Deleted message ids, and the oldest id the history went back to, so a reply can tell a
    // deleted original from one that is only too old to be shown.
    let deletedIds = new Set();
    const revealedRuns = new Set();
    let oldestId = null;
    let sendTimer = null;
    let waitTimer = null;
    let layout = loadLayout();
    let shown = null;

    // { groups: [{ name, emojis: [{ e, names, words }] }], byName: Map }, loaded on first use.
    let emoji = null;
    let emojiLoading = null;
    // The message the emoji panel is picking a reaction for, or null while it types into the box.
    let reactTarget = null;
    let lastPointer = "mouse";
    // The image waiting in the composer: { blob, name, url, state: "working" | "ready" | "bad",
    // file (the Worker's { id, type, w, h } once uploaded), error, send (send when ready) }.
    let attachment = null;
    let lastAttachment = null;
    let attachBar = null;
    let attachButton = null;
    let fileInput = null;
    let gifButton = null;
    let gifPanel = null;
    // What the GIF panel shows: tab "stars" | "trending" | "search", and the pages loaded so far.
    let gifView = null;
    // A GIF picked while slow mode still holds the last message.
    let queuedGif = null;
    let lightbox = null;

    function loadEmoji() {
        if (emoji || emojiLoading) return emojiLoading;
        emojiLoading = fetch(EMOJI_URL).then((r) => r.json()).then((groups) => {
            const byName = new Map();
            const all = [];
            for (const g of groups) {
                g.emojis = g.emojis.map(([e, names, words], i) => {
                    const entry = { e, names: names.split(" "), words, order: all.length + i };
                    for (const name of entry.names) if (!byName.has(name)) byName.set(name, e);
                    return entry;
                });
                all.push(...g.emojis);
            }
            emoji = { groups, all, byName };
            return emoji;
        }).catch(() => {
            emojiLoading = null;
            return null;
        });
        return emojiLoading;
    }

    function recentEmoji() {
        try {
            const list = JSON.parse(storageGet(RECENT_EMOJI_KEY));
            return Array.isArray(list) ? list.filter((e) => typeof e === "string").slice(0, RECENT_EMOJI) : [];
        } catch {
            return [];
        }
    }

    function useEmoji(e) {
        storageSet(RECENT_EMOJI_KEY, JSON.stringify([e, ...recentEmoji().filter((x) => x !== e)].slice(0, RECENT_EMOJI)));
    }

    function emojiName(e) {
        return emoji?.all.find((x) => x.e === e)?.names[0] ?? "";
    }

    // ":sob:" becomes the emoji itself, wherever it is in the text.
    function replaceShortcodes(text) {
        if (!emoji) return text;
        return text.replace(/:([a-z0-9_+-]+):/gi, (whole, name) => {
            const e = emoji.byName.get(name.toLowerCase());
            if (!e) return whole;
            useEmoji(e);
            return e;
        });
    }

    function insertAtCaret(text, from, to) {
        const start = from ?? input.selectionStart ?? input.value.length;
        const end = to ?? input.selectionEnd ?? start;
        const value = input.value.slice(0, start) + text + input.value.slice(end);
        if ([...value].length > MAX_TEXT) return;
        input.value = value;
        const pos = start + text.length;
        input.setSelectionRange(pos, pos);
    }

    function loadLayout() {
        let saved = null;
        try {
            saved = JSON.parse(storageGet(LAYOUT_KEY));
        } catch {}
        const w = Math.max(MIN_W, Number(saved?.w) || 380);
        const h = Math.max(MIN_H, Number(saved?.h) || 340);
        return {
            w,
            h,
            x: Number.isFinite(saved?.x) ? saved.x : 12,
            // Clears the home menu's bottom bar, which holds the Chat on/off button.
            y: Number.isFinite(saved?.y) ? saved.y : window.innerHeight - h - 64,
            min: !!saved?.min,
            full: !!saved?.full,
        };
    }

    function saveLayout() {
        storageSet(LAYOUT_KEY, JSON.stringify(layout));
    }

    // Keeps the title bar on screen, so the window can always be dragged back. Only a drag
    // commits the clamped values: a viewport that shrinks for a moment (a phone keyboard,
    // a resized window) mustn't shrink the saved layout.
    function applyLayout(commit) {
        if (!root) return;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const w = Math.min(Math.max(MIN_W, layout.w), vw - 2 * MARGIN);
        const h = Math.min(Math.max(MIN_H, layout.h), vh - 2 * MARGIN);
        const width = layout.min ? root.offsetWidth || 230 : w;
        shown = {
            w,
            h,
            x: Math.min(Math.max(0, layout.x), Math.max(0, vw - width)),
            y: Math.min(Math.max(0, layout.y), Math.max(0, vh - (layout.min ? 36 : h))),
        };
        if (commit === true) Object.assign(layout, shown);
        root.style.left = shown.x + "px";
        root.style.top = shown.y + "px";
        root.style.width = shown.w + "px";
        root.style.height = shown.h + "px";
        root.classList.toggle("min", layout.min);
        root.classList.toggle("full", layout.full && !layout.min);
        minButton.textContent = layout.min ? icon(0x25a1) : icon(0x2013);
        minButton.title = layout.min ? "Restore" : "Minimize";
        fullButton.textContent = layout.full ? icon(0x2750) : icon(0x26f6);
        fullButton.title = layout.full ? "Exit fullscreen" : "Fullscreen";
    }

    function setMinimized(min) {
        layout.min = min;
        if (min) {
            hideSuggest();
            closePanel();
            // Keys pressed while focus is inside the chat never reach the game.
            root.contains(document.activeElement) && document.activeElement.blur();
        } else {
            unread = mentions = 0;
            updateUnread();
        }
        applyLayout();
        saveLayout();
        if (!min) scrollToEnd(true);
    }

    function setFullscreen(full) {
        layout.full = full;
        if (full) {
            layout.min = false;
            unread = mentions = 0;
            updateUnread();
        }
        applyLayout();
        saveLayout();
        scrollToEnd(true);
    }

    function updateUnread() {
        if (!unreadBadge) return;
        const count = mentions || unread;
        unreadBadge.textContent = (mentions ? "@" : "") + (count > 99 ? "99+" : String(count));
        unreadBadge.classList.toggle("on", count > 0);
        unreadBadge.classList.toggle("ping", mentions > 0);
    }

    function updateOnline() {
        if (!onlineLabel) return;
        // Away players (hidden tabs) are already in the count.
        const n = window.__nswsPlayersOnline;
        onlineLabel.textContent = Number.isSafeInteger(n) ? n + " online" : "";
    }

    function pingSoundOn() {
        return storageGet(PING_SOUND_KEY) !== "false";
    }

    function updateBell() {
        const on = pingSoundOn();
        bellButton.textContent = icon(on ? 0x1f514 : 0x1f515);
        bellButton.title = on ? "Ping sound: on" : "Ping sound: off";
    }

    // A soft two-note chime through its own AudioContext; nothing touches the game's audio.
    function playPing() {
        try {
            audio = audio || new AudioContext();
            if (audio.state === "suspended") audio.resume();
            const t = audio.currentTime;
            const gain = audio.createGain();
            gain.connect(audio.destination);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(0.1, t + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
            for (const [freq, delay] of [[880, 0], [1320, 0.09]]) {
                const osc = audio.createOscillator();
                osc.type = "sine";
                osc.frequency.value = freq;
                osc.connect(gain);
                osc.start(t + delay);
                osc.stop(t + 0.42);
            }
        } catch {}
    }

    // Never takes focus, opens the window or catches clicks, so driving carries on untouched.
    function notifyPing(m) {
        if (layout.min) {
            mentions++;
            updateUnread();
            showToast(m);
        }
        root.classList.remove("ping-flash");
        void root.offsetWidth;
        root.classList.add("ping-flash");
        if (pingSoundOn() && Date.now() - lastChime > PING_SOUND_GAP_MS) {
            lastChime = Date.now();
            playPing();
        }
        if (document.visibilityState === "hidden" && titleBefore == null) {
            titleBefore = document.title;
            document.title = TITLE_MARK + (titleBefore || "PolyTrack");
        }
    }

    function showToast(m) {
        toast?.remove();
        toast = document.createElement("div");
        toast.id = "nsws-chat-toast";
        const who = document.createElement("b");
        if (window.__nswsClubTag) window.__nswsClubTag.name(who, m.nick);
        else who.textContent = m.nick;
        who.style.color = nickColor(m.uid);
        const text = lineText(m);
        toast.append(who, m.to ? " whispered: " : m.reply?.uid === me?.uid ? " replied to you: " : " pinged you: ",text.length > 90 ? text.slice(0, 90) + "..." : text);
        document.body.appendChild(toast);
        const bar = root.getBoundingClientRect();
        const below = bar.bottom + 6 + toast.offsetHeight <= window.innerHeight;
        toast.style.left = Math.max(0, Math.min(bar.left, window.innerWidth - toast.offsetWidth)) + "px";
        toast.style.top = (below ? bar.bottom + 6 : Math.max(0, bar.top - 6 - toast.offsetHeight)) + "px";
        const shownToast = toast;
        setTimeout(() => shownToast.classList.add("out"), 5000);
        setTimeout(() => shownToast.remove(), 5600);
    }

    function pingsMe(m) {
        return !!me && m.uid !== me.uid && (m.pings || []).some((p) => p.uid === me.uid || p.uid === "*");
    }

    function appendText(el, text, pings) {
        let at = 0;
        for (const match of text.matchAll(LINK)) {
            const raw = linkEnd(match[0]);
            const link = linkElement(raw);
            if (!link) continue;
            appendMentions(el, text.slice(at, match.index), pings);
            el.appendChild(link);
            at = match.index + raw.length;
        }
        appendMentions(el, text.slice(at), pings);
    }

    // Punctuation after a link usually ends the sentence, and a ")" closes a bracket opened before the link.
    function linkEnd(raw) {
        for (;;) {
            const trimmed = raw.replace(/[.,!?;:'*_~]+$/, "");
            if (!trimmed.endsWith(")") || trimmed.split("(").length >= trimmed.split(")").length) return trimmed;
            raw = trimmed.slice(0, -1);
        }
    }

    // The link shows exactly what was typed; the hover title shows where it really goes (punycode for look-alike domains).
    // Links with a user name ("https://google.com@evil.com") stay plain text.
    function linkElement(raw) {
        let url;
        try {
            url = new URL(raw);
        } catch {
            return null;
        }
        if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname || url.username || url.password) return null;
        const a = document.createElement("a");
        a.className = "link";
        a.href = url.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.title = url.href;
        a.textContent = raw;
        return a;
    }

    function appendMentions(el, text, pings) {
        if (!text) return;
        const nicks = (pings || []).map((p) => p.nick).filter(Boolean).sort((a, b) => b.length - a.length);
        if (!nicks.length) return el.append(text);
        const re = new RegExp("@(?:" + nicks.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "giu");
        let at = 0;
        for (const match of text.matchAll(re)) {
            el.append(text.slice(at, match.index));
            const mention = document.createElement("span");
            mention.className = "mention";
            mention.textContent = match[0];
            el.appendChild(mention);
            at = match.index + match[0].length;
        }
        el.append(text.slice(at));
    }

    // What the text before the caret is asking to complete: ":so" (emoji), "/w na" or "@na" (a player).
    function completionQuery() {
        const before = input.value.slice(0, input.selectionStart ?? input.value.length);
        const colon = /(^|[\s([{"'])(:([a-z0-9_+-]{2,32}))$/i.exec(before);
        if (colon) return { kind: "emoji", at: before.length - colon[2].length, query: colon[3].toLowerCase() };
        const to = !whisperTo && /^\/w\s+@?((?:[^\s@].{0,31})?)$/i.exec(before);
        if (to) return { kind: "mention", whisper: true, at: before.length - to[1].length, query: to[1].toLowerCase() };
        const troll = !whisperTo && ctx === "cup" && me?.owner && /^\/(?:t|tr|tro|trol|troll|troll\s+(\S*)|troll\s+(\S+)\s+@?((?:[^\s@].{0,31})?))$/i.exec(before);
        if (troll) {
            const query = (troll[3] ?? troll[1] ?? "").toLowerCase();
            const step = troll[3] != null ? "name" : troll[1] != null ? "effect" : "command";
            return { kind: "troll", step, fx: troll[2]?.toLowerCase(), at: step === "command" ? 0 : before.length - query.length, query };
        }
        const at = before.lastIndexOf("@");
        if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return null;
        const query = before.slice(at + 1);
        return query.length > 32 || /^\s/.test(query) ? null : { kind: "mention", at, query: query.toLowerCase() };
    }

    // Discord's order: names that start with the query, then names with a word that does, then
    // names that contain it, then emoji whose description does; shorter names first within each.
    function emojiMatches(query, limit) {
        const scored = [];
        for (const entry of emoji.all) {
            let score = 9;
            for (const name of entry.names) {
                const s = name === query ? 0 : name.startsWith(query) ? 1 : name.includes("_" + query) ? 2 : name.includes(query) ? 3 : 9;
                score = Math.min(score, s);
            }
            if (score === 9 && entry.words.split(" ").some((w) => w.startsWith(query))) score = 4;
            if (score < 9) scored.push([score, entry]);
        }
        const best = (entry) => entry.names.find((n) => n.includes(query)) ?? entry.names[0];
        scored.sort((a, b) => a[0] - b[0] || best(a[1]).length - best(b[1]).length || a[1].order - b[1].order);
        return scored.slice(0, limit).map(([, entry]) => entry);
    }

    function hideSuggest() {
        suggest = { kind: null, items: [], index: 0 };
        suggestBox?.classList.remove("on");
    }

    function updateSuggest() {
        if (!input || panel?.classList.contains("on")) return hideSuggest();
        const q = me && completionQuery();
        if (!q) return hideSuggest();
        const index = suggest.kind === q.kind ? suggest.index : 0;
        let list;
        if (q.kind === "emoji") {
            if (!emoji) {
                loadEmoji().then(() => emoji && updateSuggest());
                return hideSuggest();
            }
            list = emojiMatches(q.query, MAX_SUGGEST).map((entry) => ({ label: ":" + entry.names[0] + ":", e: entry.e, insert: entry.e }));
        } else if (q.kind === "troll" && q.step !== "name") {
            list = (q.step === "command" ? [{ id: "/troll", help: "Prank players in this cup" }] : trollEffects().filter((t) => t.id.startsWith(q.query)))
                .map((t) => ({ label: t.id + " - " + t.help, insert: t.id }));
        } else {
            if (Date.now() - usersAt > WHO_MS) {
                usersAt = Date.now();
                send({ t: "who" });
            }
            const seen = new Set();
            list = users.filter((u) => {
                const key = u.nick.toLowerCase();
                if (u.uid === me.uid || seen.has(key) || !key.startsWith(q.query)) return false;
                seen.add(key);
                return true;
            }).sort((a, b) => a.nick.length - b.nick.length).slice(0, 6).map((u) => {
                const name = (q.whisper || q.kind === "troll" ? "" : "@") + u.nick;
                return { label: name, uid: u.uid, insert: name };
            });
            if (q.kind === "troll") {
                const all = ["everyone", "everyone+me"].filter((name) => name.startsWith(q.query)).map((name) => ({ label: name, insert: name }));
                list[q.fx === "stop" ? "unshift" : "push"](...all);
            } else if (me.owner && !q.whisper && "everyone".startsWith(q.query)) list.push({ label: "@everyone", insert: "@everyone" });
        }
        if (!list.length) return hideSuggest();
        suggest = { kind: q.kind, items: list, index: Math.min(index, list.length - 1) };

        suggestBox.textContent = "";
        const head = document.createElement("div");
        head.className = "head";
        head.textContent = q.kind === "emoji" ? "Emoji matching :" + q.query
            : q.kind === "troll" ? (q.step === "name" ? "Who gets it?" : "Troll (only you can use this)")
            : q.whisper ? "Whisper to a player online"
            : q.at === 0 && !whisperTo ? "Ping a player (/w name to whisper)" : "Players online";
        const box = document.createElement("div");
        box.className = "list";
        list.forEach((item, i) => {
            const row = document.createElement("div");
            if (i === suggest.index) row.className = "sel";
            const lead = document.createElement("span");
            if (item.e) {
                lead.className = "e";
                lead.textContent = item.e;
            } else {
                lead.className = "dot";
                lead.style.background = item.uid ? nickColor(item.uid) : "#f0b232";
            }
            row.append(lead, item.label);
            row.addEventListener("mousedown", (e) => {
                e.preventDefault();
                pickSuggest(i);
            });
            box.appendChild(row);
        });
        suggestBox.append(head, box);
        suggestBox.classList.add("on");
        box.children[suggest.index]?.scrollIntoView({ block: "nearest" });
    }

    function pickSuggest(i) {
        const q = completionQuery();
        const item = suggest.items[i];
        if (!q || !item) return;
        insertAtCaret(item.insert + " ", q.at, input.selectionStart ?? input.value.length);
        if (item.e) useEmoji(item.e);
        hideSuggest();
        if (q.kind === "troll") return q.step === "name" ? undefined : updateSuggest();
        if (!item.e) whisperStart(true);
    }

    function suggestKeys(e) {
        if (!suggest.items.length) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            suggest.index = (suggest.index + (e.key === "ArrowDown" ? 1 : -1) + suggest.items.length) % suggest.items.length;
            updateSuggest();
        } else if (e.key === "Tab" || e.key === "Enter") {
            e.preventDefault();
            pickSuggest(suggest.index);
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopImmediatePropagation();
            hideSuggest();
        }
    }

    // Typing the closing colon of a known ":name:" turns it into the emoji straight away.
    function onInput() {
        const caret = input.selectionStart ?? input.value.length;
        const done = /:([a-z0-9_+-]+):$/i.exec(input.value.slice(0, caret));
        const e = done && emoji?.byName.get(done[1].toLowerCase());
        if (e) {
            insertAtCaret(e, caret - done[0].length, caret);
            useEmoji(e);
        }
        whisperStart();
        updateSuggest();
    }

    function closePanel() {
        reactTarget = null;
        if (!panel?.classList.contains("on")) return;
        panel.classList.remove("on");
        emojiButton.classList.remove("on");
        document.removeEventListener("pointerdown", outsidePanel, true);
    }

    function outsidePanel(e) {
        if (!panel.contains(e.target) && e.target !== emojiButton) closePanel();
    }

    function renderPanelGrid() {
        const grid = panel.querySelector(".grid");
        const tabs = panel.querySelector(".tabs");
        const query = panel.querySelector("input").value.trim().toLowerCase();
        grid.textContent = "";
        // Each header sits in its own section, so it only sticks while that section is in view.
        const section = (title, list) => {
            const box = document.createElement("section");
            const h = document.createElement("h4");
            h.textContent = title;
            const set = document.createElement("div");
            set.className = "set";
            for (const e of list) {
                const cell = document.createElement("span");
                cell.textContent = e;
                set.appendChild(cell);
            }
            box.append(h, set);
            grid.appendChild(box);
            return box;
        };
        tabs.style.display = query ? "none" : "";
        if (query) {
            const words = query.split(/\s+/);
            const found = emojiMatches(words[0], 400).filter((entry) => words.slice(1).every((w) => (entry.names.join(" ") + " " + entry.words).includes(w)));
            if (found.length) section("Search results", found.map((entry) => entry.e));
            else {
                const none = document.createElement("div");
                none.className = "none";
                none.textContent = "No emoji found";
                grid.appendChild(none);
            }
            grid.scrollTop = 0;
            return;
        }
        const sets = [];
        const recent = recentEmoji();
        if (recent.length) sets.push(section("Frequently used", recent));
        for (const g of emoji.groups) sets.push(section(g.name, g.emojis.map((entry) => entry.e)));
        tabs.textContent = "";
        const tabFor = [];
        if (recent.length) tabFor.push([icon(0x1f552), "Frequently used", sets[0]]);
        emoji.groups.forEach((g, i) => tabFor.push([icon(TAB_ICONS[i] || 0x2753), g.name, sets[i + (recent.length ? 1 : 0)]]));
        for (const [glyph, title, box] of tabFor) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = glyph;
            b.title = title;
            b.addEventListener("click", () => {
                grid.scrollTop = box.offsetTop;
            });
            tabs.appendChild(b);
        }
        markTab();
    }

    function markTab() {
        const grid = panel.querySelector(".grid");
        let current = 0;
        [...grid.querySelectorAll("section")].forEach((box, i) => {
            if (box.offsetTop <= grid.scrollTop + 8) current = i;
        });
        [...panel.querySelectorAll(".tabs>button")].forEach((b, i) => b.classList.toggle("on", i === current));
    }

    function buildPanel() {
        panel = document.createElement("div");
        panel.className = "emoji-panel";
        const search = document.createElement("input");
        search.type = "text";
        search.placeholder = "Find the perfect emoji";
        search.autocomplete = "off";
        search.spellcheck = false;
        const tabs = document.createElement("div");
        tabs.className = "tabs";
        const grid = document.createElement("div");
        grid.className = "grid";
        const preview = document.createElement("div");
        preview.className = "preview";
        preview.textContent = "Shift-click to pick several";
        panel.append(search, tabs, grid, preview);

        search.addEventListener("input", renderPanelGrid);
        search.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                closePanel();
                input.focus();
            } else if (e.key === "Enter") {
                e.preventDefault();
                const first = grid.querySelector(".set>span");
                if (first) pickPanelEmoji(first.textContent, false);
            }
        });
        grid.addEventListener("scroll", markTab, { passive: true });
        grid.addEventListener("click", (e) => {
            const cell = e.target.closest(".set>span");
            if (cell) pickPanelEmoji(cell.textContent, e.shiftKey);
        });
        grid.addEventListener("mouseover", (e) => {
            const cell = e.target.closest(".set>span");
            if (!cell) return;
            preview.textContent = "";
            const big = document.createElement("span");
            big.className = "big";
            big.textContent = cell.textContent;
            preview.append(big, ":" + emojiName(cell.textContent) + ":");
        });
        root.appendChild(panel);
    }

    // Like Discord, shift-click adds several without closing the panel.
    function pickPanelEmoji(e, keepOpen) {
        if (reactTarget != null) {
            send({ t: "react", id: reactTarget, e });
        } else {
            input.focus();
            insertAtCaret(e);
        }
        useEmoji(e);
        if (!keepOpen) closePanel();
    }

    async function togglePanel(target) {
        const forReaction = Number.isSafeInteger(target) ? target : null;
        if (panel?.classList.contains("on") && reactTarget === forReaction) {
            closePanel();
            return;
        }
        if (!(await loadEmoji())) {
            addSystem("Couldn't load the emoji list.");
            return;
        }
        if (!panel) buildPanel();
        hideSuggest();
        closeGifPanel();
        reactTarget = forReaction;
        panel.querySelector("input").value = "";
        panel.querySelector("input").placeholder = forReaction != null ? "Pick a reaction" : "Find the perfect emoji";
        renderPanelGrid();
        panel.classList.add("on");
        emojiButton.classList.add("on");
        panel.querySelector(".grid").scrollTop = 0;
        panel.querySelector("input").focus();
        document.addEventListener("pointerdown", outsidePanel, true);
    }

    function mediaMode() {
        return storageGet(MEDIA_KEY) === "click" ? "click" : "show";
    }

    // Uploads that aren't images carry their name.
    function fileKind(f) {
        if (f.name == null) return "image";
        return /^video\//.test(f.type) ? "video" : /^audio\//.test(f.type) ? "audio" : "file";
    }

    function mediaLabel(m) {
        if (m?.media?.g) return "GIF";
        if (!m?.media?.f) return "";
        const kind = fileKind(m.media.f);
        if (kind === "image") return m.media.f.type === "image/gif" ? "GIF" : "Image";
        return kind === "video" ? "Video" : kind === "audio" ? "Audio" : "File";
    }

    // A message as one line of text, for places that show no images (toasts, race previews, Cuppa).
    function lineText(m) {
        let label = mediaLabel(m);
        if (m.media?.f?.name != null) label += ": " + m.media.f.name;
        if (!label) return m.text;
        return m.text ? m.text + " [" + label + "]" : "[" + label + "]";
    }

    function mediaSource(media) {
        if (media.g) return { src: media.g.url, w: media.g.w, h: media.g.h, gif: true, title: media.g.title || "GIF" };
        const gif = media.f.type === "image/gif";
        return { src: FILE_URL + media.f.id, w: media.f.w, h: media.f.h, gif, title: gif ? "GIF" : "Image" };
    }

    // The space is held before the image loads, so the log doesn't jump.
    function sizeImage(img, w, h, maxW, maxH) {
        const scale = Math.min(1, maxW / w, maxH / h);
        img.width = Math.max(1, Math.round(w * scale));
        img.height = Math.max(1, Math.round(h * scale));
        img.style.aspectRatio = w + " / " + h;
    }

    function formatSize(bytes) {
        if (bytes < 1024) return bytes + " B";
        return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + " MB" : Math.round(bytes / 1024) + " KB";
    }

    // Every file gets a card that downloads it (the Worker sends it as an attachment). Video and audio
    // also play in the chat; preload none, so nothing is fetched until someone presses play.
    function fileElement(m) {
        const f = m.media.f;
        const kind = fileKind(f);
        const src = FILE_URL + f.id;
        const box = document.createElement("div");
        box.className = "media";
        const card = () => {
            const row = document.createElement("div");
            row.className = "file";
            row.innerHTML = FILE_ICON;
            const info = document.createElement("div");
            const link = document.createElement("a");
            link.href = src;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.download = f.name;
            link.title = "Download " + f.name;
            link.textContent = f.name;
            const size = document.createElement("div");
            size.className = "size";
            size.textContent = formatSize(f.size);
            info.append(link, size);
            row.appendChild(info);
            return row;
        };
        const show = () => {
            box.textContent = "";
            const player = document.createElement(kind);
            player.controls = true;
            player.preload = "none";
            if (kind === "video") player.playsInline = true;
            player.addEventListener("error", () => player.remove(), { once: true });
            player.src = src;
            box.append(player, card());
        };
        if (kind === "file") {
            box.appendChild(card());
        } else if (mediaMode() === "click" && m.uid !== me?.uid) {
            const reveal = document.createElement("button");
            reveal.type = "button";
            reveal.className = "reveal";
            reveal.textContent = "Show " + mediaLabel(m);
            reveal.addEventListener("click", show);
            box.appendChild(reveal);
        } else {
            show();
        }
        return box;
    }

    function mediaElement(m) {
        if (m.media.f && fileKind(m.media.f) !== "image") return fileElement(m);
        const box = document.createElement("div");
        box.className = "media";
        const source = mediaSource(m.media);
        const show = () => {
            box.textContent = "";
            const img = document.createElement("img");
            img.alt = source.title;
            img.decoding = "async";
            img.referrerPolicy = "no-referrer";
            sizeImage(img, source.w, source.h, 300, 240);
            img.addEventListener("error", () => {
                const gone = document.createElement("div");
                gone.className = "gone";
                // KLIPY answers a removed GIF with a placeholder image, so a failed load means the network.
                if (m.media.g) klipyBlocked = true;
                gone.textContent = m.media.g ? "GIF blocked on this network (KLIPY)" : source.gif ? "GIF unavailable" : "Image unavailable";
                if (m.media.g) gone.title = "This network blocks klipy.com, where search GIFs come from. Uploaded GIFs still show.";
                img.replaceWith(gone);
            });
            img.addEventListener("click", () => openLightbox(source));
            img.src = source.src;
            box.appendChild(img);
            if (source.gif) box.appendChild(starButton(starFor(m.media)));
        };
        if (mediaMode() === "click" && m.uid !== me?.uid) {
            const reveal = document.createElement("button");
            reveal.type = "button";
            reveal.className = "reveal";
            reveal.textContent = "Show " + mediaLabel(m);
            reveal.addEventListener("click", show);
            box.appendChild(reveal);
        } else {
            show();
        }
        return box;
    }

    function openLightbox(source) {
        closeLightbox();
        lightbox = document.createElement("div");
        lightbox.id = "nsws-chat-lightbox";
        const img = document.createElement("img");
        img.alt = source.title;
        img.referrerPolicy = "no-referrer";
        img.src = source.src;
        const link = document.createElement("a");
        link.href = source.src;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Open original";
        link.addEventListener("click", stop);
        lightbox.append(img, link);
        lightbox.addEventListener("click", (e) => {
            e.stopPropagation();
            closeLightbox();
        });
        for (const type of ["pointerdown", "mousedown", "mouseup", "touchstart", "touchend", "wheel", "contextmenu"]) lightbox.addEventListener(type, stop);
        document.body.appendChild(lightbox);
        window.addEventListener("keydown", lightboxKey, true);
    }

    function lightboxKey(e) {
        if (e.key !== "Escape" && e.code !== "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        closeLightbox();
    }

    function closeLightbox() {
        lightbox?.remove();
        lightbox = null;
        window.removeEventListener("keydown", lightboxKey, true);
    }

    // Favourite GIFs, newest first: KLIPY ones by their URLs, uploads by id with a copy of the file
    // in IndexedDB, since an upload leaves the server once the chat has moved on.
    function loadStars() {
        try {
            const list = JSON.parse(storageGet(GIF_STARS_KEY));
            return Array.isArray(list) ? list.filter((s) => s && (s.k === "g" ? KLIPY_URL.test(s.url) && KLIPY_URL.test(s.prev) : /^[0-9a-f]{32}$/.test(s.id))) : [];
        } catch {
            return [];
        }
    }

    function starKey(s) {
        return s.k === "g" ? "g:" + s.slug : "f:" + s.id;
    }

    function starFor(media) {
        if (media.g) return { k: "g", url: media.g.url, prev: media.g.prev, slug: media.g.slug, w: media.g.w, h: media.g.h, title: media.g.title || "" };
        return { k: "f", id: media.f.id, w: media.f.w, h: media.f.h };
    }

    function isStarred(star, list = loadStars()) {
        const key = starKey(star);
        return list.some((s) => starKey(s) === key);
    }

    let gifDb = null;
    function idb(op, key, value) {
        gifDb = gifDb || new Promise((resolve, reject) => {
            const req = indexedDB.open("nsws-chat", 1);
            req.onupgradeneeded = () => req.result.createObjectStore("gifs");
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        }).catch((err) => {
            gifDb = null;
            throw err;
        });
        return gifDb.then((db) => new Promise((resolve, reject) => {
            const store = db.transaction("gifs", op === "get" ? "readonly" : "readwrite").objectStore("gifs");
            const req = op === "get" ? store.get(key) : op === "put" ? store.put(value, key) : store.delete(key);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        }));
    }

    async function toggleStar(star) {
        const list = loadStars();
        const key = starKey(star);
        if (isStarred(star, list)) {
            storageSet(GIF_STARS_KEY, JSON.stringify(list.filter((s) => starKey(s) !== key)));
            if (star.k === "f") idb("delete", star.id).catch(() => {});
            return;
        }
        if (star.k === "f") {
            try {
                const res = await fetch(FILE_URL + star.id);
                if (!res.ok) throw new Error();
                await idb("put", star.id, await res.blob());
            } catch {
                addSystem("Couldn't save that GIF on this device.");
                return;
            }
        }
        if (list.length >= MAX_STARS) addSystem("You have " + MAX_STARS + " favourite GIFs, so the oldest one was dropped.");
        storageSet(GIF_STARS_KEY, JSON.stringify([star, ...list].slice(0, MAX_STARS)));
    }

    function paintStar(b, on) {
        b.classList.toggle("on", on);
        b.innerHTML = on ? STARRED_ICON : STAR_ICON;
        b.title = on ? "Remove from favourites" : "Add to favourites";
    }

    function starButton(star) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "star";
        b.dataset.star = starKey(star);
        paintStar(b, isStarred(star));
        b.addEventListener("click", async (e) => {
            e.stopPropagation();
            await toggleStar(star);
            const keys = new Set(loadStars().map(starKey));
            for (const other of root?.querySelectorAll("button.star") ?? []) paintStar(other, keys.has(other.dataset.star));
        });
        return b;
    }

    let fileRules = null;

    // GIFs keep their animation and bytes (and are checked frame by frame on the server). Other
    // images are redrawn as a still WebP, which also strips metadata such as where a photo was
    // taken. Anything else goes up as it is, with its name: { blob, name }.
    async function prepareUpload(file) {
        if (file.size > (me?.owner ? OWNER_MAX_UPLOAD : MAX_UPLOAD)) throw new Error("Files can be up to " + (me?.owner ? OWNER_MAX_UPLOAD : MAX_UPLOAD) / 1024 / 1024 + " MB.");
        const head = new Uint8Array(await file.slice(0, 6).arrayBuffer());
        if (String.fromCharCode(...head.slice(0, 4)) === "GIF8") {
            if (file.size > MAX_UPLOAD) throw new Error("GIFs can be up to 10 MB.");
            return { blob: file };
        }
        const name = file.name || "file";
        let bitmap = null;
        if (/^image\//.test(file.type)) {
            try {
                bitmap = await createImageBitmap(file);
            } catch {}
        }
        if (!bitmap) {
            fileRules = fileRules || import(new URL("proxy/src/chatfiles.js", document.baseURI).href).catch(() => null);
            const why = (await fileRules)?.blockedName(name);
            if (why) throw new Error(why);
            return { blob: file, name };
        }
        const scale = Math.min(1, STILL_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();
        const encode = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
        let blob = await encode("image/webp", 0.9);
        // Browsers without a WebP encoder hand back a PNG instead.
        if (!blob || blob.type !== "image/webp" || blob.size > 4 * 1024 * 1024) blob = await encode("image/jpeg", 0.85);
        if (!blob) throw new Error("Couldn't read that image.");
        return { blob };
    }

    // A text/plain body, like the chat's other requests, so there is no CORS preflight. Files over
    // MAX_UPLOAD (the owner's) go up BIG_PIECE at a time; `progress` hears the share sent so far and
    // `wanted` stops it when the attachment is gone.
    async function uploadBlob(blob, name, progress, wanted) {
        if (blob.size <= MAX_UPLOAD) return (await uploadPiece(blob, name)).file;
        let big = { size: blob.size, at: 0 };
        for (;;) {
            if (wanted && !wanted()) throw new Error("Cancelled");
            const data = await uploadPiece(blob.slice(big.at, big.at + BIG_PIECE), name, big);
            if (data.file) return data.file;
            big = { size: blob.size, at: data.got, id: data.upload };
            progress?.(data.got / blob.size);
        }
    }

    async function uploadPiece(blob, name, big) {
        const head = { v: visitorId() };
        if (name != null) head.name = name;
        if (big) head.big = big;
        const key = await ownerKey();
        if (key) head.key = key;
        const header = new TextEncoder().encode(JSON.stringify(head));
        const size = new Uint8Array(4);
        new DataView(size.buffer).setUint32(0, header.length, true);
        let res;
        try {
            res = await fetch(HTTP_URL + "upload", {
                method: "POST",
                headers: { "Content-Type": "text/plain" },
                body: new Blob([size, header, blob], { type: "text/plain" }),
                cache: "no-store",
            });
        } catch {
            throw new Error("Couldn't upload that. Check your connection.");
        }
        if (res.status === 413) throw new Error("That file is too big (10 MB at most).");
        const data = await res.json().catch(() => null);
        if (data?.error === "busy") {
            window.__nswsBusy?.fromData(data);
            throw new Error("Uploads are paused until " + (window.__nswsBusy?.label() ?? "later") + ".");
        }
        if (data?.error) throw new Error(data.error);
        if (!res.ok || !(data?.file || (big && Number.isSafeInteger(data?.got)))) throw new Error("Couldn't upload that. Try again.");
        return data;
    }

    async function attachFile(file) {
        if (!root) return;
        setAttachment(null);
        const image = /^image\//.test(file.type);
        const item = { name: file.name || (image ? "Pasted image" : "file"), state: "working", url: null, plain: !image, file: null, error: null, send: false };
        try {
            if (image) item.url = URL.createObjectURL(file);
        } catch {}
        setAttachment(item);
        input?.focus();
        try {
            const { blob, name } = await prepareUpload(file);
            if (attachment !== item) return;
            if (name != null && !item.plain) {
                item.plain = true;
                updateAttachBar();
            }
            item.file = await uploadBlob(blob, name, (share) => {
                item.progress = share;
                if (attachment === item) updateAttachBar();
            }, () => attachment === item);
            if (attachment !== item) return;
            item.state = "ready";
        } catch (err) {
            if (attachment !== item) return;
            item.state = "bad";
            item.error = err.message;
            item.send = false;
        }
        updateAttachBar();
        if (item.send) trySend();
    }

    function setAttachment(item) {
        if (attachment?.url && attachment !== lastAttachment && attachment !== item) URL.revokeObjectURL(attachment.url);
        attachment = item;
        updateAttachBar();
    }

    function updateAttachBar() {
        if (!attachBar) return;
        root.classList.toggle("has-attach", !!attachment);
        attachBar.classList.toggle("on", !!attachment);
        if (!attachment) return;
        const [thumb, what] = attachBar.children;
        thumb.classList.toggle("file", attachment.plain);
        thumb.src = attachment.plain ? "data:image/svg+xml," + encodeURIComponent(FILE_ICON.replace("currentColor", "#fff")) : attachment.url || "";
        what.firstChild.textContent = attachment.name;
        const state = what.lastChild;
        state.classList.toggle("bad", attachment.state === "bad");
        state.textContent = attachment.state === "bad" ? attachment.error
            : attachment.state === "ready" ? "Ready to send"
                : (attachment.send ? "Uploading... it sends when it's ready" : attachment.plain ? "Uploading..." : "Uploading and checking...")
                    + (attachment.progress != null ? " " + Math.floor(attachment.progress * 100) + "%" : "");
    }

    // Sends a GIF on its own, like Discord, leaving whatever is typed in the box.
    function sendMedia(media) {
        if (!connected()) return addSystem("Not connected yet.");
        const wait = me.owner ? 0 : readyAt - Date.now();
        if (wait > 0) {
            if (timedOut) return showWait();
            const first = !queuedGif;
            queuedGif = media;
            if (first) {
                setTimeout(() => {
                    const next = queuedGif;
                    queuedGif = null;
                    if (next) sendMedia(next);
                }, wait);
            }
            return;
        }
        lastText = "";
        lastReply = replyTo;
        lastAttachment = null;
        const data = { t: "msg", text: "", nick: readNickname(), media };
        if (replyTo) data.reply = { id: replyTo.id, ping: replyTo.ping && replyTo.uid !== me.uid };
        send(data);
        cancelReply();
        readyAt = Date.now() + SLOW_MS;
    }

    let klipyId = null;
    // Set when this network can't reach KLIPY (schools often block it). KLIPY's terms don't let the
    // Worker fetch its GIFs instead, so the chat says so and points at uploads, which the Worker serves.
    let klipyBlocked = false;
    const KLIPY_BLOCKED_NOTE = "GIF search can't reach KLIPY on this network (schools and workplaces often block it). Uploaded GIFs still work.";
    async function klipyCustomer() {
        if (!klipyId) {
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nsws-klipy:" + visitorId()));
            klipyId = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
        }
        return klipyId;
    }

    function klipyStar(item) {
        const f = item?.file;
        if (!f || typeof item.slug !== "string") return null;
        const pick = (sizes) => {
            for (const size of sizes) {
                for (const format of ["webp", "gif"]) {
                    const x = f[size]?.[format];
                    if (x && KLIPY_URL.test(x.url ?? "") && x.width > 0 && x.height > 0) return x;
                }
            }
            return null;
        };
        const full = pick(["md", "hd", "sm"]);
        const prev = pick(["sm", "xs", "md"]);
        if (!full || !prev) return null;
        return { k: "g", url: full.url, prev: prev.url, slug: item.slug, w: full.width, h: full.height, title: typeof item.title === "string" ? item.title.slice(0, 100) : "" };
    }

    async function klipyPage(kind, query, page) {
        const params = new URLSearchParams({ page: String(page), per_page: String(GIF_PAGE), customer_id: await klipyCustomer(), content_filter: "low", format_filter: "webp,gif" });
        if (kind === "search") params.set("q", query);
        // A network that blocks KLIPY either refuses the connection or answers with its own page, not KLIPY's JSON.
        const blocked = () => {
            klipyBlocked = true;
            return Object.assign(new Error("KLIPY blocked"), { blocked: true });
        };
        let res;
        try {
            res = await fetch(KLIPY_API + encodeURIComponent(KLIPY_KEY) + "/gifs/" + kind + "?" + params, { referrerPolicy: "no-referrer" });
        } catch {
            throw blocked();
        }
        if (!/json/i.test(res.headers.get("Content-Type") || "")) throw blocked();
        if (!res.ok) throw new Error("HTTP " + res.status);
        let body;
        try {
            body = await res.json();
        } catch {
            throw blocked();
        }
        klipyBlocked = false;
        const data = body?.data;
        const list = (Array.isArray(data?.data) ? data.data : []).map(klipyStar).filter(Boolean);
        return { list, more: !!data?.has_next && list.length > 0 };
    }

    // KLIPY ranks GIFs by what gets sent.
    function klipyShared(slug, query) {
        klipyCustomer().then((id) => fetch(KLIPY_API + encodeURIComponent(KLIPY_KEY) + "/gifs/share/" + encodeURIComponent(slug), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ customer_id: id, q: query || "" }),
            referrerPolicy: "no-referrer",
        })).catch(() => {});
    }

    // The chat's own slur list (the same file the Worker censors with), loaded on first search.
    let slurCheck = null;
    async function blockedSearch(query) {
        const q = query.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
        const leet = q.replace(/[0134578@$]/g, (c) => ({ 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", "$": "s" })[c]);
        if (GIF_BLOCKED.test(q) || GIF_BLOCKED.test(leet) || GIF_BLOCKED.test(leet.replace(/[^a-z]+/g, ""))) return true;
        slurCheck = slurCheck || import(new URL("proxy/src/chatfilter.js", document.baseURI).href).then((m) => m.findSlurs).catch(() => () => []);
        return (await slurCheck)(query).length > 0;
    }

    function gifNote(text, withUpload) {
        const note = document.createElement("div");
        note.className = "note";
        note.textContent = text;
        if (withUpload) {
            const upload = document.createElement("button");
            upload.type = "button";
            upload.textContent = "Upload a GIF";
            upload.addEventListener("click", () => {
                closeGifPanel();
                fileInput?.click();
            });
            note.append(document.createElement("br"), upload);
        }
        gifPanel.querySelector(".grid").appendChild(note);
    }

    function gifTile(star) {
        const tile = document.createElement("div");
        tile.className = "tile";
        tile.title = star.title || "";
        const img = document.createElement("img");
        img.alt = star.title || "GIF";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        sizeImage(img, star.w, star.h, 200, 4000);
        if (star.k === "g") {
            img.addEventListener("error", () => {
                klipyBlocked = true;
                tile.classList.add("blocked");
                tile.title = "This network blocks KLIPY";
            }, { once: true });
            img.src = star.prev;
        } else {
            idb("get", star.id).then((blob) => {
                if (!blob) throw new Error();
                const url = URL.createObjectURL(blob);
                img.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
                img.src = url;
            }).catch(() => {
                img.src = FILE_URL + star.id;
            });
        }
        tile.append(img, starButton(star));
        tile.addEventListener("click", () => pickGif(star));
        return tile;
    }

    // Two columns, each tile going to the shorter one, so GIFs of any shape pack without gaps.
    function addGifTiles(list) {
        const grid = gifPanel.querySelector(".grid");
        let cols = grid.querySelector(".cols");
        if (!cols) {
            cols = document.createElement("div");
            cols.className = "cols";
            for (let i = 0; i < 2; i++) {
                const col = document.createElement("div");
                col.className = "col";
                col.dataset.h = "0";
                cols.appendChild(col);
            }
            grid.prepend(cols);
        }
        for (const star of list) {
            const [a, b] = cols.children;
            const col = Number(a.dataset.h) <= Number(b.dataset.h) ? a : b;
            col.dataset.h = String(Number(col.dataset.h) + star.h / star.w);
            col.appendChild(gifTile(star));
        }
    }

    async function pickGif(star) {
        const query = gifView?.tab === "search" ? gifView.query : "";
        closeGifPanel();
        input?.focus();
        if (star.k === "g") {
            sendMedia({ g: { url: star.url, prev: star.prev, slug: star.slug, w: star.w, h: star.h, title: star.title } });
            if (KLIPY_KEY) klipyShared(star.slug, query);
            return;
        }
        // The server keeps one copy per file and remembers its check, so sending it again is cheap.
        let blob = await idb("get", star.id).catch(() => null);
        if (!blob) {
            try {
                const res = await fetch(FILE_URL + star.id);
                if (res.ok) blob = await res.blob();
            } catch {}
        }
        if (!blob) return addSystem("That GIF isn't saved on this device any more.");
        setStatus("Sending GIF...");
        try {
            const file = await uploadBlob(blob);
            if (connected()) setStatus("");
            sendMedia({ f: file.id });
        } catch (err) {
            if (connected()) setStatus("");
            addSystem(err.message);
        }
    }

    function showGifs(tab, query) {
        gifView = { tab, query, page: 0, more: tab !== "stars", loading: false };
        for (const b of gifPanel.querySelectorAll(".tabs>button")) b.classList.toggle("on", b.dataset.tab === tab);
        const grid = gifPanel.querySelector(".grid");
        grid.textContent = "";
        grid.scrollTop = 0;
        if (tab === "stars") {
            const stars = loadStars();
            if (!stars.length) gifNote("Star a GIF in the chat" + (KLIPY_KEY ? " or in search" : "") + " to keep it here.");
            addGifTiles(stars);
            if (klipyBlocked && KLIPY_KEY) gifNote(KLIPY_BLOCKED_NOTE, true);
            return;
        }
        loadMoreGifs();
    }

    async function loadMoreGifs() {
        const view = gifView;
        if (!view || !view.more || view.loading) return;
        view.loading = true;
        let page;
        try {
            if (view.tab === "search" && view.page === 0 && await blockedSearch(view.query)) {
                page = { list: [], more: false };
            } else {
                page = await klipyPage(view.tab === "search" ? "search" : "trending", view.query, view.page + 1);
            }
        } catch (err) {
            page = err.blocked ? "blocked" : null;
        }
        if (gifView !== view) return;
        view.loading = false;
        if (!page || page === "blocked") {
            view.more = false;
            if (page === "blocked" && view.page === 0) return gifNote(KLIPY_BLOCKED_NOTE, true);
            return gifNote("Couldn't load GIFs. Try again in a moment.");
        }
        view.page++;
        view.more = page.more;
        if (view.page === 1 && !page.list.length) gifNote("No GIFs found.");
        const grid = gifPanel.querySelector(".grid");
        addGifTiles(page.list);
        // A short first page can't be scrolled, and only scrolling asks for more.
        if (view.more && grid.scrollHeight <= grid.clientHeight + 200) loadMoreGifs();
    }

    function buildGifPanel() {
        gifPanel = document.createElement("div");
        gifPanel.className = "gif-panel";
        const search = document.createElement("input");
        search.type = "text";
        search.placeholder = "Search KLIPY";
        search.autocomplete = "off";
        search.spellcheck = false;
        search.maxLength = 50;
        const tabs = document.createElement("div");
        tabs.className = "tabs";
        for (const [tab, label] of [["stars", "Favourites"], ["trending", "Trending"]]) {
            if (tab === "trending" && !KLIPY_KEY) continue;
            const b = document.createElement("button");
            b.type = "button";
            b.dataset.tab = tab;
            b.textContent = label;
            b.addEventListener("click", () => {
                search.value = "";
                showGifs(tab, "");
            });
            tabs.appendChild(b);
        }
        const grid = document.createElement("div");
        grid.className = "grid";
        const foot = document.createElement("div");
        foot.className = "foot";
        foot.textContent = KLIPY_KEY ? "Powered by KLIPY" : "GIF search isn't set up on this site yet.";
        if (!KLIPY_KEY) search.style.display = "none";
        gifPanel.append(search, tabs, grid, foot);
        let timer = null;
        search.addEventListener("input", () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const query = search.value.trim();
                if (query) showGifs("search", query);
                else showGifs(loadStars().length ? "stars" : "trending", "");
            }, 350);
        });
        search.addEventListener("keydown", (e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            closeGifPanel();
            input.focus();
        });
        grid.addEventListener("scroll", () => {
            if (grid.scrollHeight - grid.scrollTop - grid.clientHeight < 300) loadMoreGifs();
        }, { passive: true });
        root.appendChild(gifPanel);
    }

    function outsideGifPanel(e) {
        if (!gifPanel.contains(e.target) && !gifButton.contains(e.target)) closeGifPanel();
    }

    function closeGifPanel() {
        if (!gifPanel?.classList.contains("on")) return;
        gifPanel.classList.remove("on");
        gifButton.classList.remove("on");
        gifView = null;
        document.removeEventListener("pointerdown", outsideGifPanel, true);
    }

    function toggleGifPanel() {
        if (gifPanel?.classList.contains("on")) return closeGifPanel();
        closePanel();
        hideSuggest();
        if (!gifPanel) buildGifPanel();
        const search = gifPanel.querySelector("input");
        search.value = "";
        gifPanel.classList.add("on");
        gifButton.classList.add("on");
        showGifs(loadStars().length || !KLIPY_KEY || klipyBlocked ? "stars" : "trending", "");
        if (KLIPY_KEY) search.focus();
        document.addEventListener("pointerdown", outsideGifPanel, true);
    }

    function setStatus(text) {
        statusText[ctx] = text;
        if (statusLine && ctx === channel) statusLine.textContent = text;
    }

    function mainStatus(text) {
        inChannel("all", () => setStatus(text));
    }

    // ---- Channels ----

    function channelState() {
        return { items, oldestId, deletedIds, me, readyAt, timedOut, users, usersAt };
    }

    function useState(s) {
        ({ items, oldestId, deletedIds, me, readyAt, timedOut, users, usersAt } = s);
    }

    function freshState() {
        return { items: [], oldestId: null, deletedIds: new Set(), me: null, readyAt: 0, timedOut: false, users: [], usersAt: 0 };
    }

    function stateOf(id) {
        return id === ctx ? channelState() : store[id];
    }

    function mainMe() {
        return stateOf("all")?.me ?? null;
    }

    function mainConnected() {
        return !!mainMe() && (socket?.readyState === WebSocket.OPEN || !!http);
    }

    function inChannel(id, fn) {
        if (id === ctx) return fn();
        if (!store[id]) return;
        const was = ctx;
        store[was] = channelState();
        useState(store[id]);
        delete store[id];
        ctx = id;
        log = ctx === channel ? logEl : null;
        try {
            return fn();
        } finally {
            store[id] = channelState();
            useState(store[was]);
            delete store[was];
            ctx = was;
            log = ctx === channel ? logEl : null;
        }
    }

    function showChannel(id) {
        if (id === channel || ctx !== channel || !store[id]) return;
        if (editing) stopEdit(true);
        cancelReply();
        closeConfirm();
        closeTools();
        hideSuggest();
        closePanel();
        closeGifPanel();
        closeQuick();
        store[channel] = channelState();
        useState(store[id]);
        delete store[id];
        channel = ctx = id;
        unseen[id] = 0;
        updateChannel();
        renderLog();
        scrollToEnd(true);
    }

    function updateChannel() {
        if (!root) return;
        const inCup = !!cup;
        root.classList.toggle("incup", inCup);
        document.body.classList.toggle("nsws-incup", inCup);
        if (titleEl) titleEl.textContent = inCup && channel === "cup" ? "Cup chat" : "Chat";
        if (statusLine) statusLine.textContent = statusText[channel];
        for (const b of chanTabs?.children ?? []) {
            const id = b.dataset.chan;
            b.classList.toggle("on", id === channel);
            b.querySelector(".count").textContent = id !== channel && unseen[id] ? String(Math.min(unseen[id], 99)) : "";
        }
        setWhisper(whisperTo);
        updateTrollButton();
    }

    function updateTrollButton() {
        const on = !!cup && channel === "cup" && !!me?.owner;
        if (trollButton) trollButton.style.display = on ? "" : "none";
        if (!on) window.__nswsTroll?.closePanel();
    }

    // The panel's Use buttons.
    function trollUse(command) {
        if (channel !== "cup" || !connected() || !trollCommand(command)) window.__nswsTroll?.reply("The cup chat is offline. Try again in a moment.");
    }

    function trollNames() {
        return channel === "cup" ? users.filter((u) => u.uid !== me?.uid).map((u) => u.nick) : [];
    }

    function cupMuted() {
        return channel === "cup" && !!me && !!cup?.mutes.has(me.uid);
    }

    function placeholder() {
        if (whisperTo) return "Whisper to " + whisperTo + "...";
        if (!cup) return "Say something...";
        if (channel === "cup") return cupMuted() ? "The organizer muted you for this cup" : "Message the cup...";
        return "Message everyone...";
    }

    // Cuppa's call: the room of the cup the player is in ({ code, secret }), or null after leaving.
    function setCup(room) {
        const code = typeof room?.code === "string" && room.code ? room.code : null;
        if (cup && code === cup.code) {
            cup.secret = room.secret || null;
            return;
        }
        if (cup) leaveCup();
        if (!code) return;
        if (!root) enable(true);
        cup = { code, secret: room.secret || null, ws: null, timer: 0, keepAlive: 0, fails: 0, heard: 0, pinged: 0, mutes: new Set(), host: false };
        store.cup = freshState();
        statusText.cup = "Connecting...";
        unseen.cup = 0;
        showChannel("cup");
        updateChannel();
        cupConnect();
    }

    function leaveCup() {
        const c = cup;
        window.__nswsTroll?.stop();
        clearTimeout(trollTimer);
        if (channel === "cup") showChannel("all");
        cup = null;
        delete store.cup;
        clearTimeout(c.timer);
        clearInterval(c.keepAlive);
        const ws = c.ws;
        c.ws = null;
        try {
            ws?.close();
        } catch {}
        updateChannel();
        if (!isEnabled()) disable();
    }

    function cupRetry(c) {
        clearTimeout(c.timer);
        c.timer = setTimeout(() => cupConnect(), Math.min(30000, 3000 * 2 ** c.fails++));
    }

    // The cup's room on the same chat server; the HTTPS fallback (mod/nsws_socket.js) when this
    // network blocks WebSockets. A hidden tab waits to reconnect until it is looked at again.
    function cupConnect() {
        const c = cup;
        if (!c || c.ws || !root) return;
        if (document.visibilityState === "hidden") return;
        let ws;
        try {
            ws = new (window.__nswsSocket || WebSocket)(WS_URL + "?cup=" + encodeURIComponent(c.code));
        } catch {
            return cupRetry(c);
        }
        c.ws = ws;
        ws.addEventListener("open", async () => {
            const hello = { t: "hello", v: visitorId(), nick: readNickname() };
            const key = await ownerKey();
            if (key) hello.key = key;
            if (c.secret) hello.host = c.secret;
            if (c.ws !== ws) return;
            ws.send(JSON.stringify(hello));
            c.heard = Date.now();
            c.pinged = 0;
            clearInterval(c.keepAlive);
            c.keepAlive = setInterval(() => {
                if (ws.readyState !== WebSocket.OPEN) return;
                if (document.visibilityState === "hidden") return void (c.pinged = 0);
                // The room answers pings itself, so an unanswered one means a firewall is holding this
                // socket's traffic; stale() also moves the next socket to HTTPS.
                if (c.pinged && c.heard < c.pinged && ws.transport !== "https") {
                    if (!ws.stale?.()) ws.close();
                    return;
                }
                c.pinged = Date.now();
                ws.send("ping");
            }, KEEPALIVE_MS);
        });
        ws.addEventListener("message", (e) => {
            if (c.ws !== ws) return;
            c.heard = Date.now();
            if (e.data === "pong") return;
            let data;
            try {
                data = JSON.parse(e.data);
            } catch {
                return;
            }
            if (!data || typeof data !== "object") return;
            if (data.t === "init") {
                c.fails = 0;
                c.host = !!data.you?.host;
                c.mutes = new Set(Array.isArray(data.mutes) ? data.mutes : []);
            } else if (data.t === "mutes") {
                c.mutes = new Set(Array.isArray(data.uids) ? data.uids : []);
                if (channel === "cup") {
                    setWhisper(whisperTo);
                    renderLog();
                }
                return;
            }
            inChannel("cup", () => onServer(data));
            if (data.t === "init") updateTrollButton();
        });
        ws.addEventListener("close", () => {
            if (c.ws !== ws) return;
            c.ws = null;
            clearInterval(c.keepAlive);
            if (cup !== c) return;
            inChannel("cup", () => {
                me = null;
                setStatus("Cup chat is offline. Reconnecting...");
            });
            cupRetry(c);
        });
    }

    function cupMute(uid, on) {
        if (cup?.ws?.readyState === WebSocket.OPEN) cup.ws.send(JSON.stringify({ t: "cupmute", uid, on }));
    }

    // The chat key in a cup, and Cuppa's Chat button: the quick line over a race while the window is
    // minimized (keys only), otherwise the window's own box.
    function openChat() {
        if (!root) return false;
        if (previewing() && !matchMedia("(pointer: coarse)").matches) {
            openQuick();
            return true;
        }
        if (layout.min) setMinimized(false);
        input?.focus();
        return true;
    }

    function nearBottom() {
        return log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    }

    function scrollToEnd(force) {
        if (log && (force || nearBottom())) log.scrollTop = log.scrollHeight;
    }

    function closeTools() {
        log?.querySelector(".tools")?.remove();
    }

    // Whether a message or whisper is from someone this player blocked or ignored. The owner is never hidden.
    function hiddenKind(m) {
        if (!m || m.owner || (me && m.uid === me.uid)) return null;
        return window.__nswsBlocks?.relation(m.uid, m.nick) ?? null;
    }

    function unblockAction(nick) {
        const blocks = window.__nswsBlocks;
        return {
            label: "Unblock",
            run: () => blocks?.set({ ref: blocks.entryFor(null, nick)?.ref, nick }, null)
                .then(() => addSystem("Unblocked " + nick + "."))
                .catch(() => addSystem("Couldn't unblock " + nick + ". Try again in a moment.")),
        };
    }

    function blockTools(tools, m) {
        const blocks = window.__nswsBlocks;
        if (!blocks || !me || m.uid === me.uid || m.owner) return;
        const target = { uid: m.uid, nick: m.nick };
        const kind = blocks.relation(m.uid, m.nick);
        const add = (label, run) => {
            const b = document.createElement("button");
            b.textContent = label;
            b.addEventListener("click", () => {
                closeTools();
                run();
            });
            tools.appendChild(b);
        };
        const undo = (k) => add(blocks.words[k].undo, () => blocks.set({ ref: blocks.entryFor(m.uid, m.nick)?.ref, ...target }, null)
            .catch(() => addSystem("Couldn't " + blocks.words[k].undo.toLowerCase() + " " + m.nick + ". Try again in a moment.")));
        if (kind === "block") return undo("block");
        if (kind === "ignore") undo("ignore");
        else add("Ignore", () => blocks.ask(target, "ignore"));
        add("Block", () => blocks.ask(target, "block"));
    }

    function ownerTools(el, m) {
        const open = el.nextElementSibling?.classList.contains("tools");
        closeTools();
        if (open) return;
        const tools = document.createElement("div");
        tools.className = "tools";
        if (!me?.owner) blockTools(tools, m);
        const add = (label, data) => {
            const b = document.createElement("button");
            b.textContent = label;
            b.addEventListener("click", () => {
                send(typeof data === "function" ? data() : data);
                closeTools();
            });
            tools.appendChild(b);
        };
        if (ctx === "cup" && cup && (cup.host || me?.owner) && !m.to && m.uid !== me?.uid) {
            const muted = cup.mutes.has(m.uid);
            const b = document.createElement("button");
            b.textContent = muted ? "Unmute in this cup" : "Mute in this cup";
            b.addEventListener("click", () => {
                cupMute(m.uid, !muted);
                closeTools();
            });
            tools.appendChild(b);
        }
        if (!me?.owner) return void el.after(tools);
        // A whisper (m.to) has no public message to delete; bans find it by its whisper id.
        const whisper = !!m.to;
        if (!whisper) add("Delete", { t: "del", id: m.id });
        add("Mute 10m", { t: "mute", uid: m.uid, minutes: 10 });
        add("Mute 1h", { t: "mute", uid: m.uid, minutes: 60 });
        add("Mute 1d", { t: "mute", uid: m.uid, minutes: 1440 });
        if (!whisper) add("Delete all theirs", { t: "clear", uid: m.uid });
        if (m.media) add("Ban this " + (mediaLabel(m) === "GIF" ? "GIF" : mediaLabel(m).toLowerCase()), { t: "ban", id: m.id });
        if (!m.owner) {
            const openers = [];
            const banMenu = (title, label, data) => {
                const open = document.createElement("button");
                open.textContent = title;
                openers.push(open);
                open.addEventListener("click", () => {
                    for (const b of openers) b.remove();
                    const reason = document.createElement("input");
                    reason.placeholder = "Ban message (optional)";
                    reason.maxLength = 200;
                    tools.appendChild(reason);
                    for (const [days, span] of [[1, "1d"], [7, "7d"], [30, "30d"], [0, "for good"]]) {
                        add(label + " " + span, () => ({ ...data, [whisper ? "wid" : "id"]: m.id, days, reason: reason.value }));
                    }
                    reason.focus();
                });
                tools.appendChild(open);
            };
            banMenu("Chat ban…", "Chat ban", { t: "userban", chat: true });
            banMenu("Ban account…", "Ban account", { t: "userban", chat: false });
            banMenu("IP ban…", "IP ban", { t: "ipban" });
        }
        el.after(tools);
    }

    // Starts a new name header unless the last item is a message by the same player, under the
    // same name, badge and tag, sent within GROUP_MS on the same day.
    function startsGroup(prev, m) {
        if (prev?.kind !== "msg" || m.reply) return true;
        const p = prev.m;
        return p.uid !== m.uid || p.nick !== m.nick || p.owner !== m.owner || (p.tag ?? null) !== (m.tag ?? null) || m.at - p.at > GROUP_MS || !sameDay(p.at, m.at);
    }

    function quickReactions() {
        return [...new Set([...recentEmoji(), ...QUICK_REACTIONS])].slice(0, 3);
    }

    function reactionButton(m, kind) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = kind.users.some((u) => u.uid === me?.uid) ? "reaction mine" : "reaction";
        const e = document.createElement("span");
        e.className = "e";
        e.textContent = kind.e;
        b.append(e, String(kind.users.length));
        const names = kind.users.map((u) => u.nick);
        const who = names.length > 6 ? names.slice(0, 6).join(", ") + " and " + (names.length - 6) + " more" : names.join(", ");
        const name = emojiName(kind.e);
        b.title = who + " reacted with " + (name ? ":" + name + ":" : kind.e);
        b.addEventListener("click", () => send({ t: "react", id: m.id, e: kind.e }));
        return b;
    }

    function actionButton(label, title, onClick, html) {
        const b = document.createElement("button");
        b.type = "button";
        b.title = title;
        if (html) b.innerHTML = label;
        else b.textContent = label;
        b.addEventListener("click", onClick);
        return b;
    }

    // Shown on hover, or by a tap on touch screens: the time, quick reactions, the reaction
    // picker and, for the owner, the moderation tools.
    function actionsBar(el, m, head) {
        const bar = document.createElement("div");
        bar.className = "actions";
        if (!head) {
            const time = document.createElement("span");
            time.className = "time";
            time.textContent = shortTime(m.at);
            time.title = headerTime(m.at);
            bar.appendChild(time);
        }
        for (const e of quickReactions()) bar.appendChild(actionButton(e, "React with " + e, () => send({ t: "react", id: m.id, e })));
        bar.appendChild(actionButton(ADD_REACTION_ICON, "Add reaction", () => togglePanel(m.id), true));
        const own = !!me && m.uid === me.uid;
        if (own) bar.appendChild(actionButton(EDIT_ICON, "Edit", () => startEdit(m), true));
        bar.appendChild(actionButton(REPLY_ICON, "Reply", () => startReply(m), true));
        if (own) {
            const del = actionButton(DELETE_ICON, "Delete (hold Shift to skip the question)", (e) => confirmDelete(m, e.shiftKey), true);
            del.classList.add("danger");
            bar.appendChild(del);
        }
        if (me?.owner || (ctx === "cup" && cup?.host && !own)) {
            const more = actionButton(icon(0x22ef), "Moderate", () => ownerTools(el, m));
            more.classList.add("more");
            bar.appendChild(more);
        } else if (!own && !m.owner && window.__nswsBlocks) {
            const more = actionButton(icon(0x22ef), "More", () => ownerTools(el, m));
            more.classList.add("more");
            bar.appendChild(more);
        }
        return bar;
    }

    function isDeleted(id) {
        return deletedIds.has(id) || (oldestId != null && id >= oldestId && !items.some((item) => item.kind === "msg" && item.m.id === id));
    }

    // Above a reply: who it answers ("@Name" only when it pinged them) and the start of what
    // they said. Clicking it goes to the original.
    function replyRef(r) {
        const ref = document.createElement("div");
        ref.className = "ref";
        const who = document.createElement("span");
        who.className = "who";
        who.style.color = nickColor(r.uid);
        who.textContent = (r.ping ? "@" : "") + r.nick;
        const quote = document.createElement("span");
        quote.className = "quote";
        const hidden = !r.owner && window.__nswsBlocks?.relation(r.uid, r.nick);
        if (isDeleted(r.id)) {
            quote.classList.add("gone");
            quote.textContent = "Original message was deleted";
        } else if (hidden && r.uid !== me?.uid) {
            quote.classList.add("gone");
            quote.textContent = hidden === "block" ? "Blocked message" : "Ignored message";
        } else {
            // The original's current text when it is still here, so edits show in the quote.
            const live = items.find((item) => item.kind === "msg" && item.m.id === r.id)?.m;
            const text = live ? live.text : r.text;
            if (!text && (live?.media || r.media)) {
                quote.classList.add("gone");
                quote.textContent = "Click to see attachment";
            } else {
                quote.textContent = text;
            }
        }
        ref.append(who, quote);
        ref.addEventListener("click", () => jumpTo(r.id));
        return ref;
    }

    function jumpTo(id) {
        const el = log?.querySelector('.m[data-id="' + id + '"]');
        if (!el) {
            setStatus("That message is too old to show.");
            setTimeout(() => {
                if (statusLine?.textContent === "That message is too old to show." && connected()) setStatus("");
            }, 2500);
            return;
        }
        const run = el.closest(".folded");
        if (run && !run.classList.contains("open")) run.querySelector(".fold-bar>button")?.click();
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        el.classList.remove("flash");
        void el.offsetWidth;
        el.classList.add("flash");
    }

    function startReply(m) {
        if (whisperTo) setWhisper(null);
        replyTo = { id: m.id, uid: m.uid, nick: m.nick, ping: true };
        updateReplyBar();
        for (const other of log.querySelectorAll(".m.open")) other.classList.remove("open");
        input.focus();
    }

    function cancelReply() {
        replyTo = null;
        updateReplyBar();
    }

    function updateReplyBar() {
        if (!replyBar) return;
        root.classList.toggle("has-reply", !!replyTo);
        replyBar.classList.toggle("on", !!replyTo);
        for (const el of log.querySelectorAll(".m.target")) el.classList.remove("target");
        if (!replyTo) return;
        log.querySelector('.m[data-id="' + replyTo.id + '"]')?.classList.add("target");
        const what = replyBar.querySelector(".what");
        what.textContent = "Replying to ";
        const who = document.createElement("b");
        who.style.color = nickColor(replyTo.uid);
        who.textContent = replyTo.nick;
        what.appendChild(who);
        const ping = replyBar.querySelector(".ping");
        ping.style.display = replyTo.uid === me?.uid ? "none" : "";
        ping.textContent = "@ " + (replyTo.ping ? "ON" : "OFF");
        ping.classList.toggle("off", !replyTo.ping);
        ping.title = replyTo.ping ? "Click to not ping " + replyTo.nick : "Click to ping " + replyTo.nick;
    }

    // ---- Whispers ----

    function setWhisper(nick) {
        whisperTo = nick || null;
        if (whisperTo) cancelReply();
        root?.classList.toggle("whispering", !!whisperTo);
        if (whisperChip) {
            whisperChip.firstChild.textContent = whisperTo ? "To " + whisperTo : "";
            whisperChip.title = whisperTo ? "Only " + whisperTo + " sees these. Backspace in the empty box goes back to everyone." : "";
        }
        if (input) input.placeholder = placeholder();
    }

    // "/w name text" or "/r text" at the start: { to, text }, or null for a public message. "@name" is always a ping.
    // A name can hold spaces, so the longest online name that fits wins; otherwise the first word.
    function typedWhisper(value) {
        if (/^\/r(\s|$)/i.test(value)) return { to: whisperFrom, text: value.slice(2).trim(), reply: true };
        const m = /^\/w\s+@?(\S.*)$/i.exec(value);
        if (!m || !me) return null;
        const rest = m[1];
        const lower = rest.toLowerCase();
        let name = null;
        for (const u of users) {
            const nick = u.nick.toLowerCase();
            if (u.uid === me.uid || (name && nick.length <= name.length)) continue;
            if (lower.startsWith(nick) && (rest.length === nick.length || /\s/.test(rest[nick.length]))) name = u.nick;
        }
        name ??= rest.split(/\s/)[0];
        return { to: name, text: rest.slice(name.length).trim() };
    }

    function trollEffects() {
        return [...(window.__nswsTroll?.effects ?? []), { id: "stop", help: "End every effect" }];
    }

    // The owner's "/troll effect name text" in a cup. True if the text was one, so it is never posted as a message.
    function trollCommand(text) {
        const m = me?.owner ? /^\/troll(?:\s+(\S+))?(?:\s+(.*))?$/i.exec(text) : null;
        if (!m) return false;
        const fx = m[1]?.toLowerCase();
        if (ctx !== "cup") addSystem("/troll only works in a cup's chat.");
        else if (!fx) {
            window.__nswsTroll?.openPanel(trollNames(), trollUse);
            send({ t: "who" });
        }
        else if (!trollEffects().some((t) => t.id === fx)) addSystem("/troll effect name, or everyone, or everyone+me. Effects: " + trollEffects().map((t) => t.id).join(", ") + ".");
        else {
            send({ t: "troll", fx, rest: m[2] ?? "" });
            clearTimeout(trollTimer);
            trollTimer = setTimeout(() => {
                const text = "The chat server didn't answer /troll. It may still be updating.";
                window.__nswsTroll?.reply(text);
                if (cup) inChannel("cup", () => addSystem(text));
            }, 5000);
        }
        return true;
    }

    // Typing the space after "/w name" or "/r" switches the box to whispering, as /w did in Roblox.
    function whisperStart(picked) {
        if (whisperTo || !me || !input) return;
        const value = input.value;
        if (!/\s$/.test(value) || /\s\s$/.test(value)) return;
        const typed = typedWhisper(value.trimEnd());
        if (!typed || typed.text) return;
        if (typed.reply && !typed.to) {
            input.value = "";
            addSystem("Nobody has whispered you yet. Start one with /w name.");
            return;
        }
        // "/w Bob" of "/w Bob Smith": wait while a longer online name could still be on its way.
        const lower = typed.to.toLowerCase();
        if (!picked && !typed.reply && users.some((u) => u.uid !== me.uid && u.nick.toLowerCase().startsWith(lower + " "))) return;
        input.value = "";
        setWhisper(typed.to);
        hideSuggest();
    }

    function addWhisper(m, live) {
        if (!m || typeof m.text !== "string" || typeof m.nick !== "string" || !m.to || whisperIds.has(m.id)) return;
        whisperIds.add(m.id);
        whisperSeen = Math.max(whisperSeen, Number(m.id) || 0);
        const mine = m.uid === me?.uid;
        const hidden = hiddenKind(m);
        if (!mine && !hidden) whisperFrom = m.nick;
        if (!live) return;
        addItem({ kind: "whisper", m });
        if (mine || hidden) return;
        if (layout.min) {
            unread++;
            updateUnread();
        }
        notifyPing(m);
    }

    function whisperElement(m) {
        const el = document.createElement("div");
        el.className = "m head whisper";
        el.dataset.wid = m.id;
        const mine = m.uid === me?.uid;
        const other = mine ? m.to : { uid: m.uid, nick: m.nick };
        el.style.setProperty("--c", WHISPER_COLOR);
        const meta = document.createElement("div");
        meta.className = "meta";
        const dir = document.createElement("span");
        dir.className = "dir";
        dir.textContent = mine ? "To" : "From";
        const nick = document.createElement("span");
        nick.className = "nick link";
        nick.style.color = nickColor(other.uid);
        if (window.__nswsClubTag) window.__nswsClubTag.name(nick, other.nick);
        else nick.textContent = other.nick;
        nick.title = "Whisper to " + other.nick;
        nick.addEventListener("click", (e) => {
            e.stopPropagation();
            setWhisper(other.nick);
            input.focus();
        });
        meta.append(dir, nick);
        if (!mine && m.owner) {
            const badge = document.createElement("span");
            badge.className = "badge";
            badge.textContent = "OWNER";
            meta.appendChild(badge);
        }
        const time = document.createElement("span");
        time.className = "time";
        time.textContent = headerTime(m.at);
        meta.appendChild(time);
        const text = document.createElement("div");
        text.className = "text";
        appendText(text, m.text, []);
        const bar = document.createElement("div");
        bar.className = "actions";
        bar.appendChild(actionButton(REPLY_ICON, "Whisper back", () => {
            setWhisper(other.nick);
            input.focus();
        }, true));
        if (!mine && (me?.owner || (!m.owner && window.__nswsBlocks))) {
            const more = actionButton(icon(0x22ef), me?.owner ? "Moderate" : "More", () => ownerTools(el, m));
            more.classList.add("more");
            bar.appendChild(more);
        }
        el.append(meta, text, bar);
        return el;
    }

    function messageElement(m, head) {
        const el = document.createElement("div");
        el.className = head ? "m head" : "m";
        el.dataset.id = m.id;
        const color = nickColor(m.uid);
        el.style.setProperty("--c", color);
        if (m.reply) {
            el.classList.add("reply");
            el.appendChild(replyRef(m.reply));
        }
        if (replyTo?.id === m.id) el.classList.add("target");
        if (head) {
            const meta = document.createElement("div");
            meta.className = "meta";
            const nick = document.createElement("span");
            nick.className = "nick";
            nick.style.color = color;
            if (window.__nswsClubTag) window.__nswsClubTag.name(nick, m.nick);
            else nick.textContent = m.nick;
            if (window.__nswsProfile) {
                nick.classList.add("link");
                nick.title = "View profile";
                nick.addEventListener("click", (e) => {
                    e.stopPropagation();
                    window.__nswsProfile.open(m.nick, { chatUid: m.uid });
                });
            }
            meta.appendChild(nick);
            if (m.owner) {
                const badge = document.createElement("span");
                badge.className = "badge";
                badge.textContent = "OWNER";
                meta.appendChild(badge);
            }
            const tag = m.tag ? window.__nswsTags?.chip(m.tag) : null;
            if (tag) meta.appendChild(tag);
            if (ctx === "cup" && cup?.mutes.has(m.uid)) {
                const muted = document.createElement("span");
                muted.className = "muted";
                muted.textContent = "muted";
                muted.title = "The organizer muted them for this cup";
                meta.appendChild(muted);
            }
            const time = document.createElement("span");
            time.className = "time";
            time.textContent = headerTime(m.at);
            meta.appendChild(time);
            el.appendChild(meta);
        }
        if (editing?.id === m.id) {
            el.classList.add("editing");
            el.appendChild(editorElement());
        } else if (m.text || !m.media) {
            const text = document.createElement("div");
            text.className = isJumbo(m.text) ? "text jumbo" : "text";
            const crate = window.__nswsCrates?.chatLine?.(m.text);
            if (crate) text.appendChild(crate);
            else appendText(text, m.text, m.pings);
            if (m.edited) {
                const edited = document.createElement("span");
                edited.className = "edited";
                edited.textContent = "(edited)";
                edited.title = headerTime(m.edited);
                text.appendChild(edited);
            }
            el.appendChild(text);
        }
        if (m.media) el.appendChild(mediaElement(m));
        if (m.reactions?.length) {
            const row = document.createElement("div");
            row.className = "reactions";
            for (const kind of m.reactions) row.appendChild(reactionButton(m, kind));
            const add = actionButton(ADD_REACTION_ICON, "Add reaction", () => togglePanel(m.id), true);
            add.className = "reaction add";
            row.appendChild(add);
            el.appendChild(row);
        }
        el.appendChild(actionsBar(el, m, head));
        if (pingsMe(m)) el.classList.add("pinged");
        // Touch screens have no hover, so a tap opens the action bar.
        el.addEventListener("click", (e) => {
            if (lastPointer !== "touch" || e.target.closest("button, a")) return;
            const open = !el.classList.contains("open");
            for (const other of log.querySelectorAll(".m.open")) other.classList.remove("open");
            el.classList.toggle("open", open);
        });
        return el;
    }

    function rerenderMessage(id) {
        const index = items.findIndex((item) => item.kind === "msg" && item.m.id === id);
        const old = log?.querySelector('.m[data-id="' + id + '"]');
        if (index < 0 || !old) return;
        const stick = nearBottom();
        const typing = old.contains(document.activeElement);
        const el = itemElement(items[index], items[index - 1]);
        if (old.classList.contains("open")) el.classList.add("open");
        old.replaceWith(el);
        if (typing) focusEditor();
        scrollToEnd(stick);
    }

    function editorElement() {
        const box = document.createElement("div");
        box.className = "editor";
        const field = document.createElement("textarea");
        field.rows = 1;
        field.maxLength = MAX_TEXT * 2;
        field.spellcheck = false;
        field.value = editing.draft;
        const fit = () => {
            field.style.height = "auto";
            field.style.height = field.scrollHeight + "px";
        };
        field.addEventListener("input", () => {
            editing.draft = field.value;
            fit();
        });
        field.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                stopEdit();
            } else if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                saveEdit();
            }
        });
        requestAnimationFrame(fit);
        const hint = document.createElement("div");
        hint.className = "hint";
        const cancel = document.createElement("a");
        cancel.textContent = "cancel";
        cancel.addEventListener("click", stopEdit);
        const save = document.createElement("a");
        save.textContent = "save";
        save.addEventListener("click", saveEdit);
        hint.append("escape to ", cancel, " " + icon(0x2022) + " enter to ", save);
        box.append(field, hint);
        return box;
    }

    function focusEditor() {
        const field = log?.querySelector(".m.editing textarea");
        if (!field) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
    }

    function startEdit(m) {
        if (editing) stopEdit(true);
        editing = { id: m.id, draft: m.text };
        rerenderMessage(m.id);
        for (const other of log.querySelectorAll(".m.open")) other.classList.remove("open");
        log.querySelector('.m[data-id="' + m.id + '"]')?.scrollIntoView({ block: "nearest" });
        focusEditor();
    }

    function stopEdit(keepFocus) {
        const id = editing?.id;
        editing = null;
        if (id != null) rerenderMessage(id);
        if (!keepFocus) input?.focus();
    }

    // Like Discord, saving an empty message asks to delete it instead.
    function saveEdit() {
        if (!editing) return;
        const m = items.find((item) => item.kind === "msg" && item.m.id === editing.id)?.m;
        const text = [...replaceShortcodes(editing.draft).replace(/\s+/g, " ").trim()].slice(0, MAX_TEXT).join("");
        stopEdit();
        if (!m) return;
        if (!text && !m.media) return confirmDelete(m, false);
        if (text !== m.text) send({ t: "edit", id: m.id, text });
    }

    function closeConfirm() {
        confirmBox?.remove();
        confirmBox = null;
    }

    function confirmDelete(m, skip) {
        if (skip) return send({ t: "del", id: m.id });
        closeConfirm();
        confirmBox = document.createElement("div");
        confirmBox.className = "confirm";
        const box = document.createElement("div");
        box.className = "box";
        const title = document.createElement("h3");
        title.textContent = "Delete Message";
        const question = document.createElement("p");
        question.textContent = "Are you sure you want to delete this message?";
        const preview = document.createElement("div");
        preview.className = "preview";
        const nick = document.createElement("span");
        nick.className = "nick";
        nick.style.color = nickColor(m.uid);
        if (window.__nswsClubTag) window.__nswsClubTag.name(nick, m.nick);
        else nick.textContent = m.nick;
        preview.appendChild(nick);
        appendText(preview, lineText(m), m.pings);
        const tip = document.createElement("div");
        tip.className = "tip";
        const pro = document.createElement("b");
        pro.textContent = "PROTIP: ";
        tip.append(pro, "Hold Shift when you click delete to skip this question.");
        const buttons = document.createElement("div");
        buttons.className = "buttons";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = "Cancel";
        cancel.addEventListener("click", () => {
            closeConfirm();
            input?.focus();
        });
        const del = document.createElement("button");
        del.type = "button";
        del.className = "delete";
        del.textContent = "Delete";
        del.addEventListener("click", () => {
            send({ t: "del", id: m.id });
            closeConfirm();
            input?.focus();
        });
        buttons.append(cancel, del);
        box.append(title, question, preview, tip, buttons);
        confirmBox.appendChild(box);
        confirmBox.addEventListener("click", (e) => {
            if (e.target === confirmBox) cancel.click();
        });
        confirmBox.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                e.preventDefault();
                cancel.click();
            } else if (e.key === "Enter") {
                e.preventDefault();
                del.click();
            }
        });
        root.appendChild(confirmBox);
        del.focus();
    }

    function applyEdit(data) {
        const m = items.find((item) => item.kind === "msg" && item.m.id === data.id)?.m;
        if (!m) return;
        m.text = data.text;
        m.edited = data.edited;
        rerenderMessage(m.id);
        for (const item of items) if (item.kind === "msg" && item.m.reply?.id === m.id) rerenderMessage(item.m.id);
    }

    function applyReaction(data) {
        const m = items.find((item) => item.kind === "msg" && item.m.id === data.id)?.m;
        if (!m) return;
        m.reactions = m.reactions || [];
        let kind = m.reactions.find((k) => k.e === data.e);
        if (data.on) {
            if (!kind) m.reactions.push(kind = { e: data.e, users: [] });
            if (!kind.users.some((u) => u.uid === data.uid)) kind.users.push({ uid: data.uid, nick: data.nick });
        } else if (kind) {
            kind.users = kind.users.filter((u) => u.uid !== data.uid);
            if (!kind.users.length) m.reactions = m.reactions.filter((k) => k !== kind);
        }
        rerenderMessage(m.id);
    }

    function itemElement(item, prev) {
        if (item.kind === "msg") return messageElement(item.m, startsGroup(prev, item.m));
        if (item.kind === "whisper") return whisperElement(item.m);
        const el = document.createElement("div");
        el.className = "sys";
        el.textContent = item.text;
        if (item.action) {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = item.action.label;
            b.addEventListener("click", () => {
                b.remove();
                item.action.run();
                item.action = null;
            });
            el.appendChild(b);
        }
        return el;
    }

    // Messages from people this player blocked or ignored sit in folded runs, like Discord's
    // "3 blocked messages - Show". An opened run stays open through redraws.
    function placeItem(item, prev) {
        const el = itemElement(item, prev);
        const kind = item.kind === "msg" || item.kind === "whisper" ? hiddenKind(item.m) : null;
        if (!kind) return void log.appendChild(el);
        let run = log.lastElementChild;
        if (!run?.classList.contains("folded") || run.dataset.kind !== kind) {
            run = foldedRun(kind, (item.kind === "whisper" ? "w" : "") + item.m.id);
            log.appendChild(run);
        }
        run.lastElementChild.appendChild(el);
        countRun(run);
    }

    function foldedRun(kind, key) {
        const run = document.createElement("div");
        run.className = revealedRuns.has(key) ? "folded open" : "folded";
        run.dataset.kind = kind;
        const bar = document.createElement("div");
        bar.className = "fold-bar";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.addEventListener("click", () => {
            const stick = nearBottom();
            const open = run.classList.toggle("open");
            if (open) revealedRuns.add(key);
            else revealedRuns.delete(key);
            countRun(run);
            if (!open) closeTools();
            scrollToEnd(stick);
        });
        const body = document.createElement("div");
        body.className = "fold-body";
        bar.append(document.createElement("span"), toggle);
        run.append(bar, body);
        return run;
    }

    function countRun(run) {
        const n = run.lastElementChild.querySelectorAll(":scope>.m").length;
        const [label, toggle] = run.firstElementChild.children;
        label.textContent = n + (run.dataset.kind === "block" ? " blocked message" : " ignored message") + (n === 1 ? "" : "s");
        toggle.textContent = run.classList.contains("open") ? "Hide" : "Show";
    }

    function renderLog() {
        if (!log) return;
        const stick = nearBottom();
        log.textContent = "";
        items.forEach((item, i) => placeItem(item, items[i - 1]));
        if (ctx === "all" && cup && !isEnabled()) log.appendChild(offNotice());
        scrollToEnd(stick);
    }

    function offNotice() {
        const el = document.createElement("div");
        el.className = "off";
        const text = document.createElement("div");
        text.textContent = "The main chat is off. Turn it on to talk to everyone online.";
        const on = document.createElement("button");
        on.type = "button";
        on.textContent = "Turn it on";
        on.addEventListener("click", () => window.__nswsChat.setEnabled(true));
        el.append(text, on);
        return el;
    }

    function addItem(item) {
        items.push(item);
        if (items.length > MAX_ITEMS + 20) {
            items = items.slice(-MAX_ITEMS);
            renderLog();
            return;
        }
        if (!log) return;
        const stick = nearBottom();
        placeItem(item, items[items.length - 2]);
        scrollToEnd(stick);
    }

    function addSystem(text, action) {
        addItem({ kind: "sys", text, action: action ?? null });
    }

    function connected() {
        if (ctx === "cup") return !!me && cup?.ws?.readyState === WebSocket.OPEN;
        return mainConnected();
    }

    // Whispers always go through the main room, which is the only one that delivers them.
    function send(data) {
        if (ctx === "cup" && data.t !== "whisper") {
            if (cup?.ws?.readyState !== WebSocket.OPEN) return;
            cup.ws.send(JSON.stringify(data));
        } else if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
        else if (http && mainMe()) httpSend(data);
        else {
            if (data.t === "whisper") addSystem(isEnabled() ? "Whispers need the main chat. It is still connecting." : "Whispers need the main chat. Turn it on to whisper.");
            return;
        }
        if (data.t === "msg") window.dispatchEvent(new CustomEvent("nsws-activity", { detail: { kind: "chat" } }));
    }

    function saveLog() {
        clearTimeout(logTimer);
        logTimer = setTimeout(() => {
            const main = stateOf("all");
            if (!main?.me) return;
            const messages = main.items.filter((item) => item.kind === "msg").slice(-LOG_KEEP).map((item) => item.m);
            storageSet(LOG_KEY, JSON.stringify({ at: Date.now(), messages }));
        }, 2000);
    }

    function showSavedLog() {
        if (items.some((item) => item.kind === "msg")) return;
        let saved = null;
        try {
            saved = JSON.parse(storageGet(LOG_KEY));
        } catch {}
        if (!Array.isArray(saved?.messages) || !saved.messages.length || !(Date.now() - saved.at < LOG_MAX_AGE_MS)) return;
        const when = new Date(saved.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        items = saved.messages.map((m) => ({ kind: "msg", m }));
        items.push({ kind: "sys", text: "Saved messages, up to " + when + "." });
        renderLog();
        scrollToEnd(true);
    }

    // The server is over its free daily limit: wait for the reset instead of retrying every few seconds,
    // and look again every 10 minutes in case it comes back sooner.
    function pauseForBusy() {
        clearTimeout(retryTimer);
        if (!root) return;
        const busy = window.__nswsBusy;
        inChannel("all", () => {
            setStatus("Chat is paused until " + (busy?.label() ?? "later") + ". The server hit its free daily limit.");
            showSavedLog();
        });
        const left = (busy?.until() || 0) - Date.now();
        retryTimer = setTimeout(() => connect(true), Math.max(30000, Math.min(left, BUSY_CHECK_MS)));
    }

    // Whispers and the refusals of one go to the channel on screen, since they are sent from either.
    function fromMain(data) {
        if (data?.t === "whisper" || (data?.t === "err" && data.wfail)) onServer(data);
        else inChannel("all", () => onServer(data));
    }

    function onServer(data) {
        if (!data || typeof data !== "object") return;
        // Replies, edits and the box belong to the channel on screen; message ids are per room.
        const shown = ctx === channel;
        if (ctx === "all") saveLog();
        if (data.t === "init") {
            if (ctx === "all") window.__nswsBusy?.clear();
            me = data.you;
            items = data.messages.map((m) => ({ kind: "msg", m }));
            oldestId = data.messages[0]?.id ?? null;
            deletedIds = new Set();
            if (Array.isArray(data.whispers)) whisperIds = new Set();
            for (const w of Array.isArray(data.whispers) ? data.whispers : []) {
                if (whisperIds.has(w?.id)) continue;
                addWhisper(w, false);
                if (whisperIds.has(w?.id)) items.push({ kind: "whisper", m: w });
            }
            items.sort((a, b) => a.m.at - b.m.at);
            items.push({ kind: "sys", text: ctx === "cup" ? "Cup chat: only people in this cup see it." : "Connected. Be nice - slurs are filtered." });
            setStatus("");
            renderLog();
            scrollToEnd(true);
        } else if (data.t === "msg") {
            addItem({ kind: "msg", m: data.m });
            if (hiddenKind(data.m)) return;
            previewMessage(data.m);
            if (data.m.uid !== me?.uid) {
                if (layout.min) {
                    unread++;
                    updateUnread();
                }
                if (!shown) {
                    unseen[ctx]++;
                    updateChannel();
                }
            }
            if (pingsMe(data.m)) notifyPing(data.m);
        } else if (data.t === "whisper") {
            addWhisper(data.m, true);
        } else if (data.t === "who") {
            users = Array.isArray(data.users) ? data.users : [];
            if (ctx === "cup" && shown) window.__nswsTroll?.setPlayers(trollNames());
            if (shown && (suggest.kind === "mention" || suggest.kind === "troll" || document.activeElement === input)) updateSuggest();
        } else if (data.t === "edit") {
            applyEdit(data);
        } else if (data.t === "del") {
            deletedIds.add(data.id);
            if (shown && replyTo?.id === data.id) cancelReply();
            if (shown && editing?.id === data.id) editing = null;
            items = items.filter((item) => item.kind !== "msg" || item.m.id !== data.id);
            renderLog();
        } else if (data.t === "react") {
            applyReaction(data);
        } else if (data.t === "clear") {
            for (const item of items) if (item.kind === "msg" && item.m.uid === data.uid) deletedIds.add(item.m.id);
            if (shown && replyTo?.uid === data.uid) cancelReply();
            items = items.filter((item) => item.kind !== "msg" || item.m.uid !== data.uid);
            for (const item of items) {
                if (item.kind !== "msg" || !item.m.reactions) continue;
                for (const kind of item.m.reactions) kind.users = kind.users.filter((u) => u.uid !== data.uid);
                item.m.reactions = item.m.reactions.filter((kind) => kind.users.length);
            }
            renderLog();
        } else if (data.t === "ann") {
            window.__nswsAnnounce?.receive(data.a);
        } else if (data.t === "ann-stop") {
            window.__nswsAnnounce?.stop(data.id);
        } else if (data.t === "ctags") {
            // Spread out, so the first page to ask fills the Worker's cache for the rest.
            setTimeout(() => window.__nswsClubTag?.heard(data.v), Math.random() * 2000);
        } else if (data.t === "troll") {
            if (ctx === "cup") window.__nswsTroll?.run(data.fx, data.text);
        } else if (data.t === "trollseen") {
            if (ctx === "cup") window.__nswsTroll?.seen(data.fx, data.text, data.names);
        } else if (data.t === "trolled") {
            clearTimeout(trollTimer);
            window.__nswsTroll?.reply(data.text);
            addSystem(data.text);
        } else if (data.t === "err") {
            // A refused whisper goes back in the box, still to the same name, so it can't slip out to everyone.
            if (data.wfail && lastWhisper && input && shown) {
                if (!input.value) input.value = lastText;
                if (!whisperTo) setWhisper(lastWhisper);
                lastWhisper = null;
            }
            addSystem(data.text, typeof data.unblock === "string" ? unblockAction(data.unblock) : null);
        } else if (data.t === "slow" || data.t === "timeout") {
            if (!shown || !input) {
                readyAt = Math.max(readyAt, Date.now() + Number(data.ms || SLOW_MS));
                if (data.t === "timeout") addSystem(data.text);
                return;
            }
            // The server refused the last message, so it goes back in the box.
            if (!input.value) {
                input.value = lastText;
                if ((lastWhisper || null) !== whisperTo) setWhisper(lastWhisper);
                if (!lastWhisper && !replyTo && lastReply && !isDeleted(lastReply.id)) {
                    replyTo = lastReply;
                    updateReplyBar();
                }
            }
            if (!attachment && lastAttachment) setAttachment(lastAttachment);
            lastAttachment = null;
            readyAt = Math.max(readyAt, Date.now() + Number(data.ms || SLOW_MS));
            if (data.t === "timeout") {
                timedOut = true;
                addSystem(data.text);
            } else {
                sendTimer = setTimeout(trySend, readyAt - Date.now());
            }
            showWait();
        }
    }

    function waitLabel(ms) {
        const seconds = Math.ceil(ms / 1000);
        return seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s";
    }

    function showWait() {
        clearInterval(waitTimer);
        const tick = () => {
            const left = readyAt - Date.now();
            if (left <= 0 || !root) {
                clearInterval(waitTimer);
                timedOut = false;
                if (connected()) setStatus("");
                return;
            }
            setStatus(timedOut ? "Timed out for spamming: " + waitLabel(left) : "Slow mode: one message a second");
        };
        tick();
        waitTimer = setInterval(tick, 250);
    }

    async function connect(force) {
        clearTimeout(retryTimer);
        if (!root || socket || http) return;
        if (force !== true && window.__nswsBusy?.active()) return pauseForBusy();
        // This network blocked WebSockets recently: go straight to HTTPS, and check quietly
        // whether sockets work again so the next visit can use them.
        if (httpRecently()) {
            probeWebSocket();
            return connectHttp();
        }
        mainStatus("Connecting...");
        let ws;
        try {
            ws = new WebSocket(WS_URL);
        } catch {
            return wsFailed();
        }
        socket = ws;
        let ready = false;
        // Some filters hold a blocked socket open forever instead of refusing it.
        const openTimer = setTimeout(() => {
            if (socket === ws && ws.readyState === WebSocket.CONNECTING) ws.close();
        }, WS_OPEN_TIMEOUT_MS);
        let upSince = 0;
        ws.addEventListener("open", async () => {
            clearTimeout(openTimer);
            mainStatus("");
            const hello = { t: "hello", v: visitorId(), nick: readNickname() };
            const key = await ownerKey();
            if (key) hello.key = key;
            if (socket === ws) ws.send(JSON.stringify(hello));
            keepAliveTimer = setInterval(() => {
                if (ws.readyState === WebSocket.OPEN) ws.send("ping");
            }, KEEPALIVE_MS);
        });
        ws.addEventListener("message", (e) => {
            if (socket !== ws || e.data === "pong") return;
            let data;
            try {
                data = JSON.parse(e.data);
            } catch {
                return;
            }
            fromMain(data);
            if (data?.t === "init") {
                ready = true;
                upSince = Date.now();
                wsFails = 0;
                storageSet(TRANSPORT_KEY, "");
            }
        });
        ws.addEventListener("close", () => {
            clearTimeout(openTimer);
            if (socket !== ws) return;
            socket = null;
            clearInterval(keepAliveTimer);
            // A socket that worked and then dropped just reconnects; one that never got going
            // counts towards falling back to HTTPS. The backoff only starts over after a socket
            // that stayed up, so one the server keeps closing can't reconnect every 2 s.
            if (ready && Date.now() - upSince >= STABLE_MS) retryDelay = 2000;
            if (ready) retry();
            else wsFailed();
        });
    }

    async function ownerKey() {
        try {
            return (await window.__nswsOwner?.token?.()) || null;
        } catch {
            return null;
        }
    }

    function wsFailed() {
        socket = null;
        if (++wsFails >= WS_FAILS_BEFORE_HTTP) return connectHttp();
        retry();
    }

    function retry() {
        if (!root) return;
        inChannel("all", () => {
            setStatus("Chat is offline. Reconnecting...");
            showSavedLog();
        });
        retryTimer = setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 30000);
    }

    function httpRecently() {
        const at = Number(storageGet(TRANSPORT_KEY));
        return at > 0 && Date.now() - at < HTTP_REMEMBER_MS;
    }

    // Opens a socket and closes it straight away. If it opens, this network allows WebSockets
    // again and the next visit tries them first. It never says hello, so it never joins.
    function probeWebSocket() {
        let ws;
        try {
            ws = new WebSocket(WS_URL);
        } catch {
            return;
        }
        const timer = setTimeout(() => ws.close(), WS_OPEN_TIMEOUT_MS);
        ws.addEventListener("open", () => {
            clearTimeout(timer);
            storageSet(TRANSPORT_KEY, "");
            ws.close();
        });
        ws.addEventListener("close", () => clearTimeout(timer));
    }

    async function connectHttp() {
        clearTimeout(retryTimer);
        if (!root || http) return;
        const session = { epoch: null, seq: 0, key: null, controllers: new Set(), offline: false };
        http = session;
        mainStatus("Connecting...");
        session.key = await ownerKey();
        pollLoop(session);
    }

    // Plain POSTs with a text/plain body, so the browser sends them as-is with no CORS preflight.
    async function httpPost(session, path, extra, timeout) {
        const controller = new AbortController();
        session.controllers.add(controller);
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const body = { v: visitorId(), nick: readNickname(), ...extra };
            if (session.key) body.key = session.key;
            const res = await fetch(HTTP_URL + path, {
                method: "POST",
                headers: { "Content-Type": "text/plain" },
                body: JSON.stringify(body),
                cache: "no-store",
                signal: controller.signal,
            });
            if (!res.ok) {
                const data = await res.json().catch(() => null);
                throw { status: res.status, retry: Number(data?.retry) || 0, until: Number(data?.until) || 0, busy: data?.error === "busy" };
            }
            return await res.json();
        } finally {
            clearTimeout(timer);
            session.controllers.delete(controller);
        }
    }

    // Each poll waits on the server until something happens (or about 25 s pass). The server answers
    // a stale or missing position with a full reload.
    async function pollLoop(session) {
        let delay = 2000;
        while (http === session) {
            try {
                const data = await httpPost(session, "poll", { epoch: session.epoch, after: session.seq, wafter: whisperSeen }, POLL_ABORT_MS);
                if (http !== session) return;
                delay = 2000;
                session.epoch = data.epoch;
                session.seq = data.seq;
                if (data.init) {
                    fromMain({ t: "init", ...data.init });
                    storageSet(TRANSPORT_KEY, String(Date.now()));
                }
                if (data.init || session.offline) {
                    session.offline = false;
                    mainStatus("");
                }
                for (const event of data.events || []) fromMain(event);
                for (const m of data.whispers || []) fromMain({ t: "whisper", m });
                if (data.gap > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(data.gap, MAX_POLL_GAP_MS)));
            } catch (err) {
                if (http !== session) return;
                if (err?.busy) {
                    window.__nswsBusy?.note(err.until, err.retry);
                    http = null;
                    wsFails = 0;
                    for (const c of session.controllers) c.abort();
                    return pauseForBusy();
                }
                session.offline = true;
                inChannel("all", () => {
                    setStatus("Chat is offline. Reconnecting...");
                    showSavedLog();
                });
                const wait = err?.retry > 0 ? Math.min(err.retry * 1000, MAX_BUSY_MS) : delay;
                await new Promise((resolve) => setTimeout(resolve, wait));
                delay = Math.min(delay * 2, 30000);
            }
        }
    }

    async function httpSend(data) {
        const session = http;
        try {
            const reply = await httpPost(session, "send", { msg: data }, SEND_ABORT_MS);
            if (http === session) for (const r of reply.replies || []) fromMain(r);
        } catch (err) {
            if (http !== session || data.t !== "msg") return;
            if (input && !input.value) input.value = data.text;
            if (data.media?.f && !attachment && lastAttachment) setAttachment(lastAttachment);
            if (err?.busy) window.__nswsBusy?.note(err.until, err.retry);
            addSystem(err?.busy ? "Couldn't send that: chat is paused until " + (window.__nswsBusy?.label() ?? "later") + "." : "Couldn't send that. Try again.");
        }
    }

    function disconnect() {
        clearTimeout(retryTimer);
        clearTimeout(sendTimer);
        clearInterval(waitTimer);
        clearInterval(keepAliveTimer);
        const ws = socket;
        socket = null;
        const session = http;
        http = null;
        inChannel("all", () => (me = null));
        wsFails = 0;
        retryDelay = 2000;
        try {
            ws?.close();
        } catch {}
        for (const c of session?.controllers || []) c.abort();
    }

    function trySend() {
        clearTimeout(sendTimer);
        if (!input) return;
        let text = replaceShortcodes(input.value).replace(/\s+/g, " ").trim();
        if (!text && !attachment) return;
        if (text && trollCommand(text)) {
            input.value = "";
            hideSuggest();
            return;
        }
        let to = whisperTo;
        const typed = to ? null : typedWhisper(text);
        if (typed) {
            if (!typed.to) return addSystem("Nobody has whispered you yet. Start one with /w name.");
            to = typed.to;
            text = typed.text;
            input.value = typed.text;
            setWhisper(to);
            if (!text) return;
        }
        if (to && attachment) return addSystem("Whispers are text only. Remove the attachment, or press x next to \"To " + to + "\" to post it to everyone.");
        if (attachment?.state === "bad") return addSystem(attachment.error + " Remove the attachment to send.");
        if (!connected()) {
            addSystem("Not connected yet.");
            return;
        }
        if (to) {
            if (!mainConnected()) return addSystem(isEnabled() ? "Whispers need the main chat. It is still connecting." : "Whispers need the main chat. Turn it on to whisper.");
            if (window.__nswsBlocks?.relation(null, to) === "block") return addSystem("You blocked " + to + ". Unblock them to whisper.", unblockAction(to));
            const wait = me.owner ? 0 : readyAt - Date.now();
            if (wait > 0) {
                if (!timedOut) sendTimer = setTimeout(trySend, wait);
                showWait();
                return;
            }
            lastText = [...text].slice(0, MAX_TEXT).join("");
            lastReply = null;
            lastAttachment = null;
            lastWhisper = to;
            send({ t: "whisper", to, text: lastText, nick: readNickname() });
            input.value = "";
            hideSuggest();
            readyAt = Date.now() + SLOW_MS;
            clearInterval(waitTimer);
            setStatus("");
            return;
        }
        if (attachment?.state === "working") {
            attachment.send = true;
            updateAttachBar();
            return;
        }
        const wait = me.owner ? 0 : readyAt - Date.now();
        if (wait > 0) {
            // Slow mode sends it the moment it may; after a timeout the player presses Enter again.
            if (!timedOut) sendTimer = setTimeout(trySend, wait);
            showWait();
            return;
        }
        lastText = [...text].slice(0, MAX_TEXT).join("");
        lastReply = replyTo;
        lastAttachment = attachment;
        lastWhisper = null;
        const data = { t: "msg", text: lastText, nick: readNickname() };
        if (replyTo) data.reply = { id: replyTo.id, ping: replyTo.ping && replyTo.uid !== me.uid };
        if (attachment) data.media = { f: attachment.file.id };
        send(data);
        input.value = "";
        setAttachment(null);
        cancelReply();
        hideSuggest();
        readyAt = Date.now() + SLOW_MS;
        clearInterval(waitTimer);
        setStatus("");
    }

    // ---- Previews over a normal race, while the window is minimized ----

    function inRace() {
        const ui = document.querySelector(".game-ui");
        return !!ui && ui.offsetParent !== null;
    }

    function previewing() {
        return !!root && layout.min && inRace();
    }

    // The feed sits just above the minimized chat bar (below it when there is no room).
    function placeFeed() {
        if (!feed || !root) return;
        const bar = root.getBoundingClientRect();
        feed.style.left = Math.max(8, Math.min(bar.left, window.innerWidth - feed.offsetWidth - 8)) + "px";
        // Away from the screen edge the bar is nearest to, so it never covers the game's corner info.
        const above = bar.top > window.innerHeight / 2 && bar.top - 6 - feed.offsetHeight >= 0;
        feed.style.top = (above ? bar.top - 6 - feed.offsetHeight : bar.bottom + 6) + "px";
    }

    function ensureFeed() {
        if (feed) return feed;
        feed = document.createElement("div");
        feed.id = "nsws-chat-feed";
        for (const type of ["keydown", "keyup", "keypress"]) feed.addEventListener(type, stop);
        document.body.appendChild(feed);
        return feed;
    }

    function previewMessage(m) {
        if (ctx !== channel || !previewing() || !m || typeof m.text !== "string") return;
        const el = ensureFeed();
        if (m.id != null && el.querySelector('.line[data-id="' + m.id + '"]')) return;
        const line = document.createElement("div");
        if (m.id != null) line.dataset.id = String(m.id);
        line.className = "line";
        const who = document.createElement("b");
        if (window.__nswsClubTag) window.__nswsClubTag.name(who, m.nick);
        else who.textContent = m.nick;
        who.style.color = nickColor(m.uid);
        line.append(who, lineText(m));
        line.addEventListener("animationend", () => line.remove());
        el.insertBefore(line, feedInput?.parentElement ?? null);
        const lines = el.querySelectorAll(".line");
        if (lines.length > 5) lines[0].remove();
        placeFeed();
    }

    function closeQuick() {
        feedInput?.parentElement?.remove();
        feedInput = null;
        feed?.classList.remove("typing");
        for (const line of feed?.querySelectorAll(".line") ?? []) line.remove();
    }

    // The cup chat key types a message without opening the window.
    function openQuick() {
        const el = ensureFeed();
        if (feedInput) return feedInput.focus();
        el.classList.add("typing");
        for (const item of items.slice(-5)) if (item.kind === "msg" && !hiddenKind(item.m)) previewMessage(item.m);
        const form = document.createElement("form");
        feedInput = document.createElement("input");
        feedInput.maxLength = MAX_TEXT;
        feedInput.placeholder = (channel === "cup" ? "Message the cup" : "Message everyone") + " (Enter to send, Esc to close)";
        feedInput.autocomplete = "off";
        feedInput.addEventListener("keydown", (e) => {
            if (e.key === "Escape") closeQuick();
        });
        form.appendChild(feedInput);
        form.addEventListener("submit", (e) => {
            e.preventDefault();
            const text = feedInput.value.trim();
            closeQuick();
            if (text) postText(text).catch((err) => addSystem(err.message));
        });
        el.appendChild(form);
        placeFeed();
        feedInput.focus();
    }

    function quickKey(e) {
        if (!previewing() || window.__nswsKeyBindCapturing || e.repeat) return;
        if (e.composedPath().some((t) => t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
        const keys = window.__nswsCupKeys;
        if (!keys?.matches(e, keys.chat())) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        openQuick();
    }

    // Sends text from outside the window (the race previews, Cuppa).
    function postText(text) {
        text = [...replaceShortcodes(String(text)).replace(/\s+/g, " ").trim()].slice(0, MAX_TEXT).join("");
        if (!text) return Promise.reject(new Error("Write something first."));
        if (!connected()) return Promise.reject(new Error("Chat is connecting. Try again in a moment."));
        if (trollCommand(text)) return Promise.resolve();
        if (!me.owner && readyAt > Date.now()) return Promise.reject(new Error("Slow mode: one message a second."));
        const typed = typedWhisper(text);
        if (typed && !typed.to) return Promise.reject(new Error("Nobody has whispered you yet."));
        if (typed && !typed.text) return Promise.reject(new Error("Write the whisper after the name: /w name your message"));
        if (typed && !mainConnected()) return Promise.reject(new Error("Whispers need the main chat."));
        lastText = typed ? typed.text : text;
        lastReply = null;
        lastWhisper = typed ? typed.to : null;
        if (typed) send({ t: "whisper", to: typed.to, text: typed.text, nick: readNickname() });
        else send({ t: "msg", text, nick: readNickname() });
        readyAt = Date.now() + SLOW_MS;
        return Promise.resolve();
    }

    function submit(e) {
        e.preventDefault();
        trySend();
    }

    // Pointer drags for moving (the title bar) and resizing (the corner grip).
    function drag(handle, onMove, onEnd) {
        handle.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 || e.target.closest("button")) return;
            e.preventDefault();
            const start = { x: e.clientX, y: e.clientY, layout: { ...shown } };
            let moved = false;
            handle.setPointerCapture(e.pointerId);
            const move = (ev) => {
                const dx = ev.clientX - start.x;
                const dy = ev.clientY - start.y;
                if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
                moved = true;
                onMove(start.layout, dx, dy);
                applyLayout(true);
            };
            const up = () => {
                handle.removeEventListener("pointermove", move);
                handle.removeEventListener("pointerup", up);
                handle.removeEventListener("pointercancel", up);
                if (moved) saveLayout();
                onEnd?.(moved);
            };
            handle.addEventListener("pointermove", move);
            handle.addEventListener("pointerup", up);
            handle.addEventListener("pointercancel", up);
        });
    }

    function stop(e) {
        e.stopPropagation();
    }

    function build() {
        if (!document.getElementById("nsws-chat-style")) {
            const style = document.createElement("style");
            style.id = "nsws-chat-style";
            style.textContent = CSS;
            document.head.appendChild(style);
        }
        root = document.createElement("div");
        root.id = "nsws-chat";

        const bar = document.createElement("div");
        bar.className = "bar";
        const title = titleEl = document.createElement("span");
        title.className = "title";
        title.textContent = "Chat";
        onlineLabel = document.createElement("span");
        onlineLabel.className = "online";
        onlineLabel.title = "People playing on the site right now";
        unreadBadge = document.createElement("span");
        unreadBadge.className = "unread";
        minButton = document.createElement("button");
        minButton.addEventListener("click", () => setMinimized(!layout.min));
        fullButton = document.createElement("button");
        fullButton.addEventListener("click", () => setFullscreen(!layout.full));
        bellButton = document.createElement("button");
        bellButton.addEventListener("click", () => {
            storageSet(PING_SOUND_KEY, pingSoundOn() ? "false" : "true");
            updateBell();
        });
        updateBell();
        // The owner's, in a cup: every /troll command with Use and Copy buttons (mod/nsws_troll.js).
        trollButton = document.createElement("button");
        trollButton.textContent = icon(0x1f608);
        trollButton.title = "Troll commands";
        trollButton.addEventListener("click", () => {
            window.__nswsTroll?.togglePanel(trollNames(), trollUse);
            if (channel === "cup") send({ t: "who" });
        });
        updateTrollButton();
        for (const button of [minButton, fullButton, bellButton, trollButton]) button.addEventListener("mousedown", (e) => e.preventDefault());
        bar.append(title, onlineLabel, unreadBadge, trollButton, bellButton, fullButton, minButton);

        chanTabs = document.createElement("div");
        chanTabs.className = "chans";
        for (const [id, label, tip] of [["cup", "Cup", "Only people in this cup"], ["all", "Everyone", "Everyone online"]]) {
            const b = document.createElement("button");
            b.type = "button";
            b.dataset.chan = id;
            b.title = tip;
            const count = document.createElement("span");
            count.className = "count";
            b.append(label, count);
            b.addEventListener("mousedown", (e) => e.preventDefault());
            b.addEventListener("click", () => {
                showChannel(id);
                if (lastPointer !== "touch") input?.focus();
            });
            chanTabs.appendChild(b);
        }
        log = logEl = document.createElement("div");
        log.className = "log";
        log.addEventListener("pointerdown", (e) => {
            lastPointer = e.pointerType;
        }, true);
        statusLine = document.createElement("div");
        statusLine.className = "status";

        const form = document.createElement("form");
        input = document.createElement("input");
        input.type = "text";
        input.maxLength = MAX_TEXT * 2;
        input.placeholder = placeholder();
        input.autocomplete = "off";
        input.spellcheck = false;
        emojiButton = document.createElement("button");
        emojiButton.type = "button";
        emojiButton.className = "emoji-button";
        emojiButton.title = "Emoji";
        emojiButton.textContent = icon(0x1f600);
        emojiButton.addEventListener("click", () => togglePanel(null));
        const sendButton = document.createElement("button");
        sendButton.type = "submit";
        sendButton.textContent = "Send";
        fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.style.display = "none";
        fileInput.addEventListener("change", () => {
            const file = fileInput.files?.[0];
            fileInput.value = "";
            if (file) attachFile(file);
        });
        attachButton = document.createElement("button");
        attachButton.type = "button";
        attachButton.className = "icon-button";
        attachButton.title = "Upload a file";
        attachButton.innerHTML = ATTACH_ICON;
        attachButton.addEventListener("click", () => fileInput.click());
        gifButton = document.createElement("button");
        gifButton.type = "button";
        gifButton.className = "gif-button";
        gifButton.title = "GIFs";
        const gifLabel = document.createElement("span");
        gifLabel.textContent = "GIF";
        gifButton.appendChild(gifLabel);
        gifButton.addEventListener("click", toggleGifPanel);
        whisperChip = document.createElement("div");
        whisperChip.className = "whisper-to";
        const whisperClose = document.createElement("button");
        whisperClose.type = "button";
        whisperClose.title = "Stop whispering";
        whisperClose.textContent = icon(0x2715);
        whisperClose.addEventListener("mousedown", (e) => e.preventDefault());
        whisperClose.addEventListener("click", () => {
            setWhisper(null);
            input.focus();
        });
        whisperChip.append(document.createElement("span"), whisperClose);
        form.append(fileInput, attachButton, whisperChip, input, gifButton, emojiButton, sendButton);
        form.addEventListener("submit", submit);

        attachBar = document.createElement("div");
        attachBar.className = "attach";
        const attachThumb = document.createElement("img");
        attachThumb.alt = "";
        const attachWhat = document.createElement("div");
        attachWhat.className = "what";
        const attachName = document.createElement("div");
        const attachState = document.createElement("div");
        attachState.className = "state";
        attachWhat.append(attachName, attachState);
        const attachRemove = document.createElement("button");
        attachRemove.type = "button";
        attachRemove.title = "Remove attachment";
        attachRemove.textContent = icon(0x2715);
        attachRemove.addEventListener("click", () => {
            setAttachment(null);
            input.focus();
        });
        attachBar.append(attachThumb, attachWhat, attachRemove);

        replyBar = document.createElement("div");
        replyBar.className = "replying";
        const replyWhat = document.createElement("span");
        replyWhat.className = "what";
        const replyPing = document.createElement("button");
        replyPing.type = "button";
        replyPing.className = "ping";
        replyPing.addEventListener("click", () => {
            if (!replyTo) return;
            replyTo.ping = !replyTo.ping;
            updateReplyBar();
            input.focus();
        });
        const replyClose = document.createElement("button");
        replyClose.type = "button";
        replyClose.title = "Cancel reply";
        replyClose.textContent = icon(0x2715);
        replyClose.addEventListener("click", () => {
            cancelReply();
            input.focus();
        });
        replyBar.append(replyWhat, replyPing, replyClose);

        const grip = document.createElement("div");
        grip.className = "grip";
        suggestBox = document.createElement("div");
        suggestBox.className = "suggest";
        root.append(bar, chanTabs, log, statusLine, suggestBox, attachBar, replyBar, form, grip);

        // The game listens for keys and clicks on window; none of the chat's should reach it.
        for (const type of ["keydown", "keyup", "keypress"]) root.addEventListener(type, stop);
        input.addEventListener("keydown", suggestKeys);
        // Up in an empty box edits your last message, as in Discord.
        input.addEventListener("keydown", (e) => {
            if (e.key !== "Backspace" || !whisperTo || input.value) return;
            e.preventDefault();
            setWhisper(null);
        });
        input.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowUp" || e.defaultPrevented || input.value || !me) return;
            const last = items.findLast?.((item) => item.kind === "msg" && item.m.uid === me.uid);
            if (!last) return;
            e.preventDefault();
            startEdit(last.m);
        });
        input.addEventListener("keydown", (e) => {
            if (e.key !== "Escape") return;
            if (panel?.classList.contains("on")) closePanel();
            else if (gifPanel?.classList.contains("on")) closeGifPanel();
            else if (replyTo) cancelReply();
            else input.blur();
        });
        const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
        root.addEventListener("dragover", (e) => {
            if (!hasFiles(e) || layout.min) return;
            e.preventDefault();
            e.stopPropagation();
            root.classList.add("drop");
        });
        root.addEventListener("dragleave", (e) => {
            if (!root.contains(e.relatedTarget)) root.classList.remove("drop");
        });
        root.addEventListener("drop", (e) => {
            root.classList.remove("drop");
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.stopPropagation();
            const file = e.dataTransfer.files?.[0];
            if (file) attachFile(file);
        });
        input.addEventListener("input", onInput);
        input.addEventListener("click", updateSuggest);
        input.addEventListener("blur", hideSuggest);
        root.addEventListener("animationend", () => root?.classList.remove("ping-flash"));
        for (const type of ["pointerdown", "mousedown", "mouseup", "click", "touchstart", "touchend", "wheel", "contextmenu"]) {
            root.addEventListener(type, stop);
        }

        drag(bar, (from, dx, dy) => {
            if (layout.full) return;
            layout.x = from.x + dx;
            layout.y = from.y + dy;
        }, (moved) => {
            if (!moved && layout.min) setMinimized(false);
        });
        drag(grip, (from, dx, dy) => {
            layout.w = from.w + dx;
            layout.h = from.h + dy;
        });

        document.body.appendChild(root);
        applyLayout();
        updateChannel();
        updateOnline();
        window.__nswsTraffic?.refreshOnline?.();
        renderLog();
        scrollToEnd(true);
    }

    function onKey(e) {
        if (e.code !== "Escape" || !root || !layout.full || root.contains(document.activeElement)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        setFullscreen(false);
    }

    // Works wherever the focus is while the window is open, except in another text box or the editor,
    // which pastes parts on the same key.
    function onPaste(e) {
        if (!root || layout.min || document.querySelector(".editor-ui")) return;
        const file = e.clipboardData?.files?.[0];
        if (!file) return;
        if (e.composedPath().some((t) => t !== input && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable))) return;
        e.preventDefault();
        attachFile(file);
    }

    // cupOnly: a cup needs the window while the main chat is off, so it opens without joining.
    function enable(cupOnly) {
        if (root) {
            if (cupOnly === true) return;
            if (channel === "all") renderLog();
            if (document.visibilityState === "hidden") dropped = true;
            else connect();
            return;
        }
        build();
        document.addEventListener("paste", onPaste);
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("keydown", quickKey, true);
        window.addEventListener("resize", applyLayout);
        if (cupOnly === true) {
        } else if (document.visibilityState === "hidden") dropped = true;
        else connect();
        setTimeout(loadEmoji, 2000);
    }

    function disable() {
        // The cup's channel stays; only the main chat leaves.
        if (cup && root) {
            disconnect();
            inChannel("all", () => {
                items = [];
                oldestId = null;
                setStatus("");
            });
            if (channel === "all") renderLog();
            return;
        }
        disconnect();
        closePanel();
        closeGifPanel();
        closeLightbox();
        setAttachment(null);
        lastAttachment = queuedGif = null;
        whisperTo = null;
        document.removeEventListener("paste", onPaste);
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("keydown", quickKey, true);
        window.removeEventListener("resize", applyLayout);
        closeQuick();
        feed?.remove();
        feed = null;
        root?.remove();
        toast?.remove();
        document.body.classList.remove("nsws-incup");
        root = log = logEl = titleEl = chanTabs = input = statusLine = onlineLabel = unreadBadge = replyBar = null;
        replyTo = lastReply = null;
        editing = confirmBox = null;
        minButton = fullButton = bellButton = trollButton = emojiButton = suggestBox = panel = toast = null;
        attachBar = attachButton = fileInput = gifButton = gifPanel = null;
        items = [];
        suggest = { kind: null, items: [], index: 0 };
        unread = mentions = 0;
    }

    window.addEventListener("nsws-players-online", updateOnline);
    // The limit lifted (another request got a normal reply): stop waiting for the estimated reset.
    window.addEventListener("nsws-busy", (e) => {
        if (!e.detail?.until && root && !socket && !http && !dropped) connect();
    });

    // A tab in the background for a minute lets go of the chat and joins again when it is shown,
    // unless a cup is reading the chat through it.
    let dropTimer = null;
    let dropped = false;

    function dropIfHidden() {
        if (!root || cup || document.visibilityState !== "hidden") return;
        dropped = true;
        disconnect();
    }

    document.addEventListener("visibilitychange", () => {
        clearTimeout(dropTimer);
        if (document.visibilityState === "hidden") {
            dropTimer = setTimeout(dropIfHidden, HIDDEN_DROP_MS);
        } else {
            if (dropped) {
                dropped = false;
                if (root) connect();
            }
            if (cup && !cup.ws) cupConnect();
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || titleBefore == null) return;
        if (document.title.startsWith(TITLE_MARK)) document.title = titleBefore;
        titleBefore = null;
    });

    function isEnabled() {
        return storageGet(ENABLED_KEY) === "true";
    }

    const fontStyle = document.createElement("style");
    fontStyle.id = "nsws-chat-fonts";
    fontStyle.textContent = FONT_CSS;
    document.head.appendChild(fontStyle);
    applyFont();

    window.__nswsBlocks?.onChange(() => {
        if (!log) return;
        closeTools();
        renderLog();
    });

    window.__nswsChat = {
        isEnabled,
        // The colour the chat gives this browser's player; the Worker derives the same uid.
        async ownColor() {
            const visitor = storageGet(VISITOR_KEY);
            if (!/^[0-9a-f]{32}$/.test(visitor || "") || !crypto.subtle) return null;
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("nsws-chat:" + visitor));
            return nickColor(Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16));
        },
        fonts: FONTS.map(({ id, title, text, style }) => ({ id, title, preview: text, style })),
        getFont: () => currentFont().id,
        setFont(id) {
            storageSet(FONT_KEY, id);
            applyFont();
        },
        // Settings > Chat > "Images, GIFs and videos".
        media: {
            modes: MEDIA_MODES,
            get: mediaMode,
            set(id) {
                storageSet(MEDIA_KEY, id === "click" ? "click" : "show");
                renderLog();
            },
        },
        setEnabled(on) {
            storageSet(ENABLED_KEY, on ? "true" : "false");
            on ? enable() : disable();
        },
        // For Cuppa: the cup's room as the window's second channel, and its chat key.
        setCup,
        open: openChat,
        typing: () => {
            const el = document.activeElement;
            return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && !!el.closest("#nsws-chat, #nsws-chat-feed");
        },
    };

    if (isEnabled()) {
        if (document.body) enable();
        else document.addEventListener("DOMContentLoaded", enable);
    }
})();
