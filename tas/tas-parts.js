// Auto-segment: a run made faster part by part, from its start to the place the objective is about. In one search over the
// whole run a change near the start ruins everything after it, as the keys that follow stay at their old times. Here
// gates are put along the run, and each part is searched up to the gates of the part after it, so what it ends with can be
// driven on from. The keys after it move by the time it won. Once round is a pass; a pass counts when it is faster whole.
(() => {
    "use strict";
    const K = window.TASBruteCore;
    const RAD = 180 / Math.PI;
    const GATE = [18, 12, 0.5];
    // Gates for each part, how much longer a part may take to get through them, and how often to go back
    // for another way: more often when the run is this many ms ahead by then.
    const FINE = 3, WORTH = 10, TUNE = { back: [0, 1], patience: 3, speed: 0.15, late: 10, spare: 1 };
    // How many parts are searched at once: the one that is kept, and those after it.
    const LOOK = 2;
    const frames = (T) => Math.ceil(T - 1e-9);

    const unit = (v) => {
        const l = Math.hypot(...v);
        return l > 0.02 ? v.map((x) => x / l) : null;
    };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    /** A box across the way the car goes at frame f, leaning as the car does. */
    function gateAt(replay, f, last, size = GATE) {
        const at = (k) => replay.getFrame(Math.max(0, Math.min(last, k))), s = at(f), a = at(f - 15).position, b = at(f + 15).position, p = s.position, q = s.quaternion;
        const car = K.carBox(p.x, p.y, p.z, q.x, q.y, q.z, q.w), fwd = unit([b.x - a.x, b.y - a.y, b.z - a.z]) || car.u[2];
        const yaw = Math.atan2(fwd[0], fwd[2]), pitch = Math.asin(Math.max(-1, Math.min(1, -fwd[1]))), sy = Math.sin(yaw), cy = Math.cos(yaw);
        const up = car.u[1], roll = Math.atan2(-dot(up, [cy, 0, -sy]), dot(up, [sy * Math.sin(pitch), Math.cos(pitch), cy * Math.sin(pitch)]));
        const r3 = (v) => Math.round(v * 1000) / 1000;
        return { c: car.c.map(r3), rot: [yaw, pitch, roll].map((v) => r3(v * RAD)), size: size.slice() };
    }
    /** The frame the run first touches one of these boxes at, from `from` on. */
    function reach(replay, boxes, from, last) {
        for (let f = from; f <= last; f++) {
            const s = replay.getFrame(f), p = s.position, q = s.quaternion, car = K.carBox(p.x, p.y, p.z, q.x, q.y, q.z, q.w);
            if (boxes.some((b) => K.overlaps(car, b))) return f;
        }
        return Infinity;
    }

    class Parts {
        found = null;
        /** why: what is missing, when this run can't be cut. */
        constructor(brute, { groups, from, changes, alpha }) {
            const s = brute.model.settings, k = brute.api.focus(), entry = brute.api.cars()[k], replay = entry.replay, last = replay.getLastFrame().numberOfFrames;
            this.brute = brute;
            this.alpha = alpha;
            this.from = from;
            this.each = this.least = s.partTime * 1000;
            const cps = entry.checkpointTimes.map((t) => t.numberOfFrames), fin = brute.tas.finishOf(k);
            const when = (g, after) => Math.min(...g.members.map((m) => (m.kind === "cp" ? (cps[m.k] >= after ? cps[m.k] : Infinity) : m.kind === "fin" ? (fin != null && fin >= after ? fin : Infinity) : reach(replay, [m.box], after, last))));
            // what the run has to go through: the objective's triggers, and the track's checkpoints before the last of them
            const must = [];
            let t = from + 1;
            for (const g of groups) {
                t = when(g, t);
                if (t === Infinity) return void (this.why = `Auto-segment needs a run that reaches ${g.name} after Start`);
                must.push({ t, g });
            }
            const end = (this.goal = must[must.length - 1]);
            cps.forEach((at, n) => {
                if (at > from && at < end.t && !must.some((m) => m.g.members.some((x) => x.kind === "cp" && x.k === n))) must.push({ t: at, g: { name: `Checkpoint ${n + 1}`, names: [], ids: [`cp${n}`], members: [{ kind: "cp", k: n, boxes: brute.track.cpBoxes[n] }] } });
            });
            must.sort((a, b) => a.t - b.t);
            const size = Math.max(300, s.partLength * 1000), step = size / FINE;
            this.goals = must;
            if (end.t - from > size * 1.5) {
                for (let n = 1, f; (f = Math.round(from + n * step)) < end.t - step; n++) {
                    const o = { id: `part${n}`, kind: "box", enabled: true, ...gateAt(replay, f, last) }, box = K.triggerBox(o);
                    let at = f;
                    while (at > from + 1 && f - at < 400 && reach(replay, [box], at - 1, at - 1) === at - 1) at--;
                    must.push({ t: at, gate: n, g: { name: `Part gate ${n}`, names: [], ids: [o.id], members: [{ kind: "box", box }] } });
                }
                must.sort((a, b) => a.t - b.t || (a.gate ? -1 : 1));
            }
            this.best = { keys: K.statesOf(changes, 0, last + 2000), times: must.map((m) => m.t), speeds: must.map((m) => Math.abs(replay.getFrame(Math.min(last, m.t)).speedKmh)), score: null };
            this.goalSpeed = Math.max(10, this.best.speeds[must.length - 1]);
            this.pass = 0;
            this.begin();
        }

        /** A new pass over the best run there is, cut at other gates than the last one. */
        begin() {
            // a pass that won nothing: the next one takes longer over each part
            if (this.pass) this.each = this.best === this.last ? Math.min(this.each * 1.5, this.least * 20) : Math.max(this.least, this.each / 1.5);
            this.last = this.best;
            const turn = (this.pass++ * 2) % FINE;
            this.cuts = this.goals.map((m, i) => i).filter((i) => this.goals[i].gate % FINE === turn);
            this.now = this.best;
            this.at = 0;
            this.before = [];
            this.spare = [];
            this.failed = [];
            this.part = this.make();
            this.part.line = this.best.keys.slice(this.from, frames(this.best.times[this.goals.length - 1]) + 50);
        }
        get count() { return Math.max(1, this.cuts.length + 2 - (this.brute.testLook || LOOK)); }

        /** The part to search now: from its first cut, through the gates of this part and the next. */
        make() {
            const { now, cuts, at, goals } = this, first = at > 0 ? cuts[at - 1] : -1, S = first < 0 ? this.from : frames(now.times[first]);
            const ahead = this.brute.testLook || LOOK, final = at + ahead > cuts.length, to = final ? goals.length - 1 : cuts[at + ahead - 1], end = frames(now.times[to]);
            const base = this.changesOf(now.keys, now.keys.length);
            const list = goals.slice(first + 1, to + 1);
            return { S, E: Math.max(S + 1, end - 1), C: end + 400, from: S, base, groups: list.map((m) => m.g), alpha: final ? this.alpha : TUNE.speed, scoreMode: "hit", first, to, final };
        }

        /** Keys as a list of changes, up to frame `to`. */
        changesOf(keys, to) {
            const out = [];
            let was = 0;
            for (let t = 0; t < to; t++) if (keys[t] !== was) out.push({ t, bits: (was = keys[t]) });
            return out;
        }

        /** Whether the run can go on from a part that ended like this: it got through, and is not behind the best run. */
        good(score) {
            return score.clean && score.hits === score.n && (this.now === this.best || (this.gain(score) >= 0 && (this.part.final || score.T < this.best.times[this.part.to] + TUNE.late)));
        }
        /** This part is over: the best of its searches goes into the run, and the next part begins. The others are kept in case that leads nowhere. */
        next(list) {
            const [first, ...others] = list.filter((x) => this.good(x.score));
            if (!first) return this.back();
            this.before[this.at] = this.now;
            this.spare[this.at] = others.filter((x) => x.win && x.score.T !== first.score.T).map((x) => ({ score: x.score, win: x.win })).slice(0, TUNE.spare);
            this.take(first);
        }
        take({ score, win }) {
            const { part: p, now } = this, n = this.goals.length;
            if (!win) {
                if (p.final) return this.over(score);
                this.at++;
                return void (this.part = this.make());
            }
            const times = now.times.slice(), speeds = now.speeds.slice(), had = frames(now.times[p.to]), has = frames(score.times[score.n - 1]);
            const keys = now.keys.slice();
            keys.set(win, p.S);
            for (let t = has; t < keys.length; t++) keys[t] = now.keys[Math.min(keys.length - 1, t - has + had)];
            score.times.forEach((t, i) => ((times[p.first + 1 + i] = t), (speeds[p.first + 1 + i] = score.speeds[i])));
            for (let i = p.to + 1; i < n; i++) times[i] += has - had;
            this.now = { keys, times, speeds, exact: p.to };
            if (p.final) return this.over(score);
            this.at++;
            this.part = this.make();
        }
        /** No good way on from here: a part before it once more, or else on from the best run as it was. */
        back() {
            const n = (this.failed[this.at] = (this.failed[this.at] || 0) + 1), tries = TUNE.back[this.ahead() > WORTH ? 1 : 0];
            const again = this.now !== this.best && this.spare[this.at - 1]?.shift();
            if (again) {
                this.failed[this.at]--;
                this.now = this.before[--this.at];
                this.part = this.make();
                return this.take(again);
            }
            if (this.now === this.best) return this.at + 1 < this.count ? (this.at++, void (this.part = this.make())) : this.begin();
            if (n > tries) this.now = this.best;
            else this.now = this.before[(this.at = Math.max(0, this.at - (n > 2 ? 2 : 1)))];
            this.part = this.make();
        }
        /** How much better this score is than the best run at the same gate, in metres. */
        gain(score) {
            const i = this.part.to;
            if (this.part.final) return this.worth(score) - this.worth(this.best.score);
            return (((this.best.times[i] - score.T) / 1000) * score.V) / 3.6 + ((score.V - this.best.speeds[i]) * TUNE.speed) / (1 - TUNE.speed);
        }
        /** A whole run's score on one scale, whichever part it came from: metres sooner and km/h, as the objective's slider says. */
        worth(s) {
            return ((this.alpha - 1) * s.T * this.goalSpeed) / 3600 + this.alpha * s.V;
        }
        over(score) {
            if (this.worth(score) > this.worth(this.best.score)) this.found = this.best = { ...this.now, score };
            this.begin();
        }
        /** The gates the last part drove through, which this part's run from its start has to reach at the same times. */
        differs(score) {
            const { part: p, now } = this;
            // the run it started from: when it reaches each gate was only known to the frame
            if (now === this.best && !now.exact) for (let i = 0; i < score.hits; i++) if (Math.abs(score.times[i] - now.times[p.first + 1 + i]) < 1.5) { now.times[p.first + 1 + i] = score.times[i]; now.speeds[p.first + 1 + i] = score.speeds[i]; }
            for (let i = p.first + 1; now.exact && i <= Math.min(p.to, now.exact); i++) {
                const got = score.times[i - p.first - 1];
                // (a whole number: only known to the frame)
                if (got !== now.times[i] && !Number.isInteger(now.times[i])) return { gate: this.goals[i].g.name, got, want: now.times[i], part: this.at, S: p.S };
            }
            return null;
        }
        /** How far ahead of the run it started from this pass is at the end of what it has done, ms. */
        ahead() {
            const i = this.part.first;
            return i < 0 ? 0 : this.best.times[i] - this.now.times[i];
        }
        /** How long to stay on this part, ms: longer while the best of it does not get through, or comes out behind. */
        patience(score) {
            return this.each * (this.good(score) ? 1 : this.spare[this.at - 1]?.length ? 2 : TUNE.patience);
        }
    }

    window.TASParts = { Parts, gateAt, TUNE };
})();
