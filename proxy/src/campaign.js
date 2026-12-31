// The Holiday Campaign (PROXY.md "Holiday Campaign"): eight tracks for January 2027 and a town of windows every player
// lights together. These dates are the Worker's only copy; keep them in step with mod/nsws_campaign.js. The week is a
// number of its own, above any real week, and is never renumbered once runs exist: runs are stored under ids derived from it.
export const CAMPAIGN = {
    week: 1225,
    from: Date.UTC(2027, 0, 1),
    until: Date.UTC(2027, 0, 31),
    goal: 2027,
    steps: [250, 750, 1400, 2027],
    // Windows one player can light on one track: the first finish and the next two improvements.
    perTrack: 3,
    tracks: [
        { id: "adea8e183fc1173ee244b4a9b664d1e7575507e6a1721544986ae89e60d32a53", side: "cm" },
        { id: "62cb39d5085ca9b1204b507725124302d6a3f743741a43c5807f3dcb840d6729", side: "ny" },
        { id: "ee452971c973106a7b0a89681b03e5adeb0050f68c7fc49d5634554a96c32df7", side: "cm" },
        { id: "2d26b51776b659ccd9db03e654a1c48c18b2566316b8ea65096e2306e16eeaf8", side: "ny" },
        { id: "6d9d55d419e527217d763f86a2ebf4728e1eb1bceff5b7c234d5d034c692a50f", side: "cm" },
        { id: "0b2b25e1183bf8940a324ccd7831dd0ab406a5a51c1df27035a29fe029497548", side: "ny" },
        { id: "50746b9fd567df8a24a826f7ee4f90244ceb7df8433e3fc43a5d36df032c231e", side: "cm" },
        { id: "0bcfedac8fb7b485ad0dc38fda231f5339820658fe3eb3e6956592858ca7cc6b", side: "ny" },
    ],
};

// What the anti-cheat checks a campaign run against until the owner's page has synced the track: all of them are
// Better Editor tracks, so it is what the sync would store.
export const CAMPAIGN_PAYLOAD = { trusted: "be", physics: 36 };

// The newest windows kept for the page. More than it shows, since banned players are taken out on the way.
export const CAMPAIGN_RECENT_KEPT = 24;
export const CAMPAIGN_RECENT_SHOWN = 8;

export function campaignLive(now = Date.now()) {
    return now >= CAMPAIGN.from && now < CAMPAIGN.until;
}

// FRONT ROW, the role for everyone who was on the site when it opened: who came in the first LATE_MS counts, and may be
// told to us until DROP_MS: a page checks in once a minute, but up to 15 minutes apart when the site is very busy.
const LATE_MS = 2 * 60_000;
const DROP_MS = 16 * 60_000;
export const DROP_TAG = "frontrow";

export function dropLive(now = Date.now()) {
    return now >= CAMPAIGN.from && now < CAMPAIGN.from + DROP_MS;
}

// start: when that visit began.
export function sawDrop(start, now = Date.now()) {
    return dropLive(now) && start < CAMPAIGN.from + LATE_MS;
}

export function campaignTrack(id) {
    return CAMPAIGN.tracks.find((t) => t.id === id) ?? null;
}

export function emptyTown() {
    return { lit: 0, players: 0, reached: CAMPAIGN.steps.map(() => null), finishers: {}, recent: [] };
}
