/**
 * ARKENYA — 50-Level Headless Match-3 Difficulty Simulator
 * Reads LEVEL_DATA & LEVEL_DIFFICULTY_CONFIG directly from www/index.html
 * Runs 5 player profiles x 50 levels x N seeds with real board/cascade/cap rules.
 */
const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'www', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const mData = html.match(/const LEVEL_DATA = (\{[\s\S]*?\n        \});/);
if (!mData) throw new Error('LEVEL_DATA not found in www/index.html');
const LEVEL_DATA = eval('(' + mData[1] + ')');

const mCfg = html.match(/const LEVEL_DIFFICULTY_CONFIG = (\([\s\S]*?\)\(\);)/);
if (!mCfg) throw new Error('LEVEL_DIFFICULTY_CONFIG not found in www/index.html');
const LEVEL_DIFFICULTY_CONFIG = eval(mCfg[1]);

const GEM_TYPES = ['red', 'blue', 'green', 'yellow', 'purple', 'cyan'];
const SEEDS_PER_LEVEL = Number(process.argv[2]) || 200;

function mulberry32(a) {
    return function() {
        let t = a += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function getStageGemVal(lvl) {
    const ld = LEVEL_DATA[lvl];
    const cfg = LEVEL_DIFFICULTY_CONFIG[lvl];
    const avgPerMove = ld.targetScore / Math.max(12, ld.maxMoves);
    return Math.max(25, Math.round((avgPerMove / 6.24) * cfg.targetRatio));
}

function getSilentMult(lvl, movesLeft) {
    const cfg = LEVEL_DIFFICULTY_CONFIG[lvl];
    if (!cfg || !cfg.hiddenAssist) return 1.0;
    const maxMult = cfg.assistMaxMult || 1.10;
    if (movesLeft <= 2) return maxMult;
    if (movesLeft <= 4) return +(1 + (maxMult - 1) * 0.5).toFixed(3);
    return 1.0;
}

function initBoard(rng) {
    const g = Array.from({ length: 8 }, () => Array(8).fill(null));
    const s = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const forb = new Set();
            if (c >= 2 && g[r][c - 1] === g[r][c - 2]) forb.add(g[r][c - 1]);
            if (r >= 2 && g[r - 1][c] === g[r - 2][c]) forb.add(g[r - 1][c]);
            const pool = GEM_TYPES.filter(t => !forb.has(t));
            g[r][c] = pool[Math.floor(rng() * pool.length)];
        }
    }
    return { g, s };
}

function findMatches(g, s) {
    const matched = Array.from({ length: 8 }, () => Array(8).fill(false));
    const runs = [];
    for (let r = 0; r < 8; r++) {
        let c = 0;
        while (c < 8) {
            const t = g[r][c];
            if (!t || s[r][c] === 'color_bomb') { c++; continue; }
            let end = c + 1;
            while (end < 8 && g[r][end] === t && s[r][end] !== 'color_bomb') end++;
            if (end - c >= 3) {
                runs.push({ dir: 'h', r, c, len: end - c, type: t });
                for (let k = c; k < end; k++) matched[r][k] = true;
            }
            c = end;
        }
    }
    for (let c = 0; c < 8; c++) {
        let r = 0;
        while (r < 8) {
            const t = g[r][c];
            if (!t || s[r][c] === 'color_bomb') { r++; continue; }
            let end = r + 1;
            while (end < 8 && g[end][c] === t && s[end][c] !== 'color_bomb') end++;
            if (end - r >= 3) {
                runs.push({ dir: 'v', r, c, len: end - r, type: t });
                for (let k = r; k < end; k++) matched[k][c] = true;
            }
            r = end;
        }
    }
    return { matched, runs };
}

function findValidMoves(g, s) {
    const moves = [];
    const dirs = [[0, 1], [1, 0]];
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            for (const [dr, dc] of dirs) {
                const nr = r + dr, nc = c + dc;
                if (nr >= 8 || nc >= 8) continue;
                const s1 = s[r][c], s2 = s[nr][nc];
                if ((s1 && s2) || s1 === 'color_bomb' || s2 === 'color_bomb') {
                    moves.push({ r1: r, c1: c, r2: nr, c2: nc, score: (s1 && s2) ? 100 : 80, isSpecial: true });
                    continue;
                }
                if (g[r][c] === g[nr][nc]) continue;
                const tmp = g[r][c]; g[r][c] = g[nr][nc]; g[nr][nc] = tmp;
                const { runs } = findMatches(g, s);
                g[nr][nc] = g[r][c]; g[r][c] = tmp;
                if (runs.length > 0) {
                    const maxLen = Math.max(...runs.map(x => x.len));
                    const total = runs.reduce((a, x) => a + x.len, 0);
                    moves.push({
                        r1: r, c1: c, r2: nr, c2: nc,
                        score: total + (maxLen >= 5 ? 50 : maxLen === 4 ? 20 : 0) + (runs.length >= 2 ? 15 : 0) + r * 0.5,
                        isSpecial: maxLen >= 4 || runs.length >= 2
                    });
                }
            }
        }
    }
    return moves;
}

function pickMove(moves, profile, rng) {
    if (moves.length === 0) return null;
    if (profile === 'beginner') {
        if (rng() < 0.15) {
            const sp = moves.find(m => m.isSpecial);
            if (sp) return sp;
        }
        return moves[0];
    }
    if (profile === 'average' || profile === 'resource') {
        if (rng() < 0.60) {
            const sp = moves.filter(m => m.isSpecial).sort((a, b) => b.score - a.score)[0];
            if (sp) return sp;
        }
        return moves[Math.floor(rng() * Math.min(3, moves.length))];
    }
    if (profile === 'good') {
        const sorted = [...moves].sort((a, b) => b.score - a.score);
        return rng() < 0.90 ? sorted[0] : sorted[Math.min(1, sorted.length - 1)];
    }
    // strategic
    return [...moves].sort((a, b) => b.score - a.score)[0];
}

function simulateLevel(lvl, profile, seed, extraMoves = 0, useArmor = false) {
    const rng = mulberry32(seed * 7919 + lvl * 97 + 13);
    const ld = LEVEL_DATA[lvl];
    const cfg = LEVEL_DIFFICULTY_CONFIG[lvl];
    const target = Math.max(100, Math.round(ld.targetScore * 0.20));
    const gemVal = getStageGemVal(lvl);
    const maxMoves = ld.maxMoves + extraMoves;
    let movesLeft = maxMoves;
    let score = 0;
    let movesMade = 0;
    let { g, s } = initBoard(rng);

    while (movesLeft > 0 && score < target) {
        let valid = findValidMoves(g, s);
        if (valid.length === 0) {
            ({ g, s } = initBoard(rng));
            valid = findValidMoves(g, s);
            if (valid.length === 0) break;
        }
        const mv = pickMove(valid, profile, rng);
        movesLeft--;
        movesMade++;
        let currentMoveEarned = 0;

        const addCapped = (raw) => {
            const scaled = Math.max(0, Math.round(raw * 0.20));
            const clutch = (cfg.hiddenAssist && movesLeft <= 3) ? 1.25 : 1.0;
            const cap = Math.max(70, Math.floor(target * cfg.scoreCap * clutch));
            const rem = Math.max(0, cap - currentMoveEarned);
            const app = Math.min(scaled, rem);
            currentMoveEarned += app;
            score += app;
        };

        const s1 = s[mv.r1][mv.c1], s2 = s[mv.r2][mv.c2];
        if ((s1 && s2) || s1 === 'color_bomb' || s2 === 'color_bomb') {
            let cleared = 0;
            if (s1 === 'color_bomb' && s2 === 'color_bomb') {
                cleared = 64;
                for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { g[r][c] = null; s[r][c] = null; }
            } else if (s1 === 'color_bomb' || s2 === 'color_bomb') {
                const targetCol = s1 === 'color_bomb' ? g[mv.r2][mv.c2] : g[mv.r1][mv.c1];
                for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
                    if (g[r][c] === targetCol || (r === mv.r1 && c === mv.c1) || (r === mv.r2 && c === mv.c2)) {
                        g[r][c] = null; s[r][c] = null; cleared++;
                    }
                }
            } else {
                // Dual special (bomb+bomb / line+bomb / line+line)
                for (let r = 0; r < 8; r++) { g[r][mv.c2] = null; s[r][mv.c2] = null; cleared++; }
                for (let c = 0; c < 8; c++) { if (g[mv.r2][c] !== null) { g[mv.r2][c] = null; s[mv.r2][c] = null; cleared++; } }
            }
            let raw = cleared * gemVal * 1.20;
            if (useArmor) raw *= 1.25;
            raw *= getSilentMult(lvl, movesLeft);
            addCapped(raw);
        } else {
            const tmpG = g[mv.r1][mv.c1]; g[mv.r1][mv.c1] = g[mv.r2][mv.c2]; g[mv.r2][mv.c2] = tmpG;
            const tmpS = s[mv.r1][mv.c1]; s[mv.r1][mv.c1] = s[mv.r2][mv.c2]; s[mv.r2][mv.c2] = tmpS;
        }

        // Cascade loop
        let combo = 1;
        while (combo <= 15) {
            const { matched, runs } = findMatches(g, s);
            let popCount = 0;
            let hadSpecial = false;
            const newSpecials = [];
            for (const run of runs) {
                if (run.len >= 5) newSpecials.push({ r: run.r, c: run.c, sp: 'color_bomb', t: 'yellow' });
                else if (run.len === 4) newSpecials.push({ r: run.r, c: run.c, sp: run.dir === 'h' ? 'line_h' : 'line_v', t: run.type });
            }
            for (let r = 0; r < 8; r++) {
                for (let c = 0; c < 8; c++) {
                    if (matched[r][c]) {
                        if (s[r][c] === 'line_h') { hadSpecial = true; for (let cc = 0; cc < 8; cc++) matched[r][cc] = true; }
                        else if (s[r][c] === 'line_v') { hadSpecial = true; for (let rr = 0; rr < 8; rr++) matched[rr][c] = true; }
                        else if (s[r][c] === 'bomb') { hadSpecial = true; for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (r+dr>=0&&r+dr<8&&c+dc>=0&&c+dc<8) matched[r+dr][c+dc] = true; }
                    }
                }
            }
            for (let r = 0; r < 8; r++) {
                for (let c = 0; c < 8; c++) {
                    if (matched[r][c]) { g[r][c] = null; s[r][c] = null; popCount++; }
                }
            }
            for (const ns of newSpecials) { g[ns.r][ns.c] = ns.t; s[ns.r][ns.c] = ns.sp; }

            if (popCount > 0) {
                const damped = combo <= 1 ? 1 : Math.min(2.6, 1 + (combo - 1) * 0.35);
                let raw = popCount * gemVal * damped * ((hadSpecial || popCount >= 8) ? 1.20 : 1.0);
                if (useArmor) raw *= 1.25;
                raw *= getSilentMult(lvl, movesLeft);
                addCapped(raw);
            }

            // Gravity & Refill
            let anyEmpty = false;
            const suppress = (movesMade <= 3) || (combo >= 2);
            for (let c = 0; c < 8; c++) {
                let emptyRow = 7;
                for (let r = 7; r >= 0; r--) {
                    if (g[r][c] !== null) {
                        g[emptyRow][c] = g[r][c]; s[emptyRow][c] = s[r][c];
                        if (emptyRow !== r) { g[r][c] = null; s[r][c] = null; }
                        emptyRow--;
                    }
                }
                for (let r = emptyRow; r >= 0; r--) {
                    anyEmpty = true;
                    let pool = GEM_TYPES;
                    if (suppress) {
                        const forb = new Set();
                        if (r + 2 < 8 && g[r + 1][c] && g[r + 1][c] === g[r + 2][c]) forb.add(g[r + 1][c]);
                        if (c >= 2 && g[r][c - 1] && g[r][c - 1] === g[r][c - 2]) forb.add(g[r][c - 1]);
                        const safe = GEM_TYPES.filter(t => !forb.has(t));
                        if (safe.length > 0) pool = safe;
                    }
                    g[r][c] = pool[Math.floor(rng() * pool.length)];
                    s[r][c] = null;
                }
            }
            if (popCount === 0 && !anyEmpty) break;
            if (popCount === 0) break;
            combo++;
        }
    }
    return { won: score >= target, movesLeft, score, target, deficit: Math.max(0, target - score) };
}

console.log(`Running Arkenya 50-Level Headless Simulation (${SEEDS_PER_LEVEL} seeds/level)...`);
console.log('Lvl | Tier       | Beg% | Avg% | Good% | Str% | Avg+5Vid% | Avg+Armor% | AvgRemMoves');
for (let lvl = 1; lvl <= 50; lvl++) {
    const cfg = LEVEL_DIFFICULTY_CONFIG[lvl];
    const run = (prof, ex = 0, arm = false) => {
        let wins = 0, remSum = 0;
        for (let sd = 1; sd <= SEEDS_PER_LEVEL; sd++) {
            const res = simulateLevel(lvl, prof, sd, ex, arm);
            if (res.won) { wins++; remSum += res.movesLeft; }
        }
        return { pct: Math.round((wins / SEEDS_PER_LEVEL) * 100), rem: wins ? (remSum / wins).toFixed(1) : '0.0' };
    };
    const beg = run('beginner');
    const avg = run('average');
    const good = run('good');
    const str = run('strategic');
    const vid5 = run('average', 5, false);
    const arm = run('average', 0, true);
    console.log(
        String(lvl).padStart(3), '|',
        cfg.tier.padEnd(10), '|',
        String(beg.pct).padStart(3) + '% |',
        String(avg.pct).padStart(3) + '% |',
        String(good.pct).padStart(4) + '% |',
        String(str.pct).padStart(3) + '% |',
        String(vid5.pct).padStart(8) + '% |',
        String(arm.pct).padStart(9) + '% |',
        avg.rem
    );
}
