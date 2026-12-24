/* ============================================================================
 * ARKENYA - HEROES SCREEN & 50-LEVEL STAGE CHRONICLE V2 (Stage E)
 * Independent feature flag: window.ARKENYA_FLAGS.heroChronicleV2 (default true)
 * Runtime toggle: window.setArkenyaHeroChronicleV2(bool, persist?)
 * - Zero mutations to arkenya_save_v11, scoring, difficulty, or motor state
 * - Previewing a hero NEVER mutates gameState.selectedHero or calls saveGame()
 * - Chronicle renders all 50 levels across 5 stages with non-bypassable locks
 * ============================================================================ */
(function () {
    'use strict';

    window.ARKENYA_FLAGS = Object.assign(
        { mapVisualV2: true, boardVisualV2: true, heroChronicleV2: true },
        window.ARKENYA_FLAGS || {}
    );

    const LS_FLAG_KEY = 'arkenya_flag_heroChronicleV2';
    const HERO_IDS = ['arkenya', 'asterion', 'nyra', 'thalor', 'athena', 'zeus'];
    const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };
    const ZONE_RANGES = { 1: '1–10', 2: '11–20', 3: '21–30', 4: '31–40', 5: '41–50' };

    function parseBoolOverride(val) {
        if (val === null || val === undefined) return null;
        const s = String(val).trim().toLowerCase();
        if (s === '1' || s === 'true' || s === 'on' || s === 'yes') return true;
        if (s === '0' || s === 'false' || s === 'off' || s === 'no') return false;
        return null;
    }

    try {
        if (typeof window !== 'undefined' && window.location && window.location.search) {
            const params = new URLSearchParams(window.location.search);
            const urlVal = parseBoolOverride(params.get('heroChronicleV2'));
            if (urlVal !== null) {
                window.ARKENYA_FLAGS.heroChronicleV2 = urlVal;
            }
        }
        if (typeof localStorage !== 'undefined') {
            const storedVal = parseBoolOverride(localStorage.getItem(LS_FLAG_KEY));
            if (storedVal !== null) {
                window.ARKENYA_FLAGS.heroChronicleV2 = storedVal;
            }
        }
    } catch (_) {}

    const state = {
        hooksInstalled: false,
        legacy: {}
    };

    function isActive() {
        return !!(window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.heroChronicleV2 === true);
    }

    function isEnglish() {
        return typeof gameState !== 'undefined' && gameState && gameState.language === 'en';
    }

    function getUnlockedLevel() {
        if (typeof gameState !== 'undefined' && gameState && Number.isFinite(Number(gameState.unlockedLevel))) {
            return Math.max(1, Math.min(50, Math.floor(Number(gameState.unlockedLevel))));
        }
        return 1;
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const SVG_LOCK =
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<rect x="5" y="11" width="14" height="10" rx="2"/>' +
            '<path d="M8 11V7a4 4 0 0 1 8 0v4"/>' +
        '</svg>';

    const SVG_CHECK =
        '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<polyline points="20 6 9 17 4 12"/>' +
        '</svg>';

    function computeHeroScaling(heroId, level) {
        const lv = Math.max(1, Math.min(5, Math.floor(Number(level) || 1)));
        if (typeof window.getHeroPowerScaling === 'function') {
            try {
                const s = window.getHeroPowerScaling(heroId, lv);
                if (s && typeof s === 'object') return s;
            } catch (_) {}
        }
        const delta = lv - 1;
        return {
            heroId: heroId,
            level: lv,
            maxLevel: 5,
            maxUses: lv >= 3 ? 2 : 1,
            gaugeBonusPct: delta * 10,
            gaugeBonusMult: Number((1 + delta * 0.10).toFixed(2)),
            passiveBonusPct: Number((delta * 2.5).toFixed(1)),
            passiveScoreMult: Number((1 + delta * 0.025).toFixed(3)),
            abilityExtraTargets: delta,
            abilityBonusPct: delta * 10,
            abilityScoreMult: Number((1 + delta * 0.10).toFixed(2))
        };
    }

    function moveSelectedBadgeOffPortrait(active) {
        const card = document.querySelector('#screen-hero .hero-card-epic');
        const portrait = document.getElementById('hero-portrait-img');
        const selectedTag = document.getElementById('selected-hero-tag');
        if (!card || !portrait || !selectedTag) return;

        let topBar = document.getElementById('hc-hero-top-meta');
        if (active) {
            if (!topBar) {
                topBar = document.createElement('div');
                topBar.id = 'hc-hero-top-meta';
                topBar.className = 'hc-hero-top-meta';
                const slot = document.createElement('div');
                slot.className = 'hc-selected-slot';
                slot.id = 'hc-selected-slot';
                topBar.appendChild(slot);
                card.insertBefore(topBar, portrait);
            }
            const slotEl = document.getElementById('hc-selected-slot') || topBar;
            if (selectedTag.parentElement !== slotEl) {
                slotEl.appendChild(selectedTag);
            }
        } else {
            if (selectedTag.parentElement !== portrait) {
                portrait.insertBefore(selectedTag, portrait.firstChild);
            }
            if (topBar) topBar.remove();
            const effectsEl = document.getElementById('hc-power-effects');
            if (effectsEl) effectsEl.remove();
        }
    }

    function syncBodyClass(active) {
        if (typeof document !== 'undefined' && document.body) {
            document.body.classList.toggle('hero-chronicle-v2', !!active);
        }
        moveSelectedBadgeOffPortrait(!!active);
    }

    // =========================================================================
    // 1. HEROES SCREEN ENHANCEMENTS (Preview NEVER mutates selectedHero / save)
    // =========================================================================
    function enhanceHeroScreenUI(heroId) {
        if (!isActive()) return;
        syncBodyClass(true);

        const en = isEnglish();
        const selectedHero = (typeof gameState !== 'undefined' && gameState && gameState.selectedHero) || 'arkenya';
        const curLvl = (typeof gameState !== 'undefined' && gameState && gameState.heroLevels && gameState.heroLevels[heroId]) || 1;
        const unlocked = (typeof isHeroUnlocked === 'function') ? isHeroUnlocked(heroId) : (heroId === 'arkenya');
        const hero = (typeof getHeroData === 'function')
            ? getHeroData(heroId)
            : ((typeof HEROES !== 'undefined' && HEROES[heroId]) ? HEROES[heroId] : null);

        // Update hero strip badges (equipped dot + crisp SVG lock + a11y labels)
        HERO_IDS.forEach(function (id) {
            const tab = document.getElementById('tab-' + id);
            if (!tab) return;
            const tabUnlocked = (typeof isHeroUnlocked === 'function') ? isHeroUnlocked(id) : (id === 'arkenya');
            const isEquipped = (id === selectedHero);
            const isViewed = (id === heroId);

            tab.classList.toggle('hc-is-equipped', isEquipped);
            tab.classList.toggle('hc-is-locked', !tabUnlocked);
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', isViewed ? 'true' : 'false');
            tab.setAttribute(
                'aria-label',
                id.toUpperCase() +
                (isEquipped ? (en ? ' — Equipped' : ' — Seçili') : '') +
                (!tabUnlocked ? (en ? ' — Locked' : ' — Kilitli') : '')
            );

            const lockEl = document.getElementById('lock-icon-' + id);
            if (lockEl) {
                lockEl.innerHTML = SVG_LOCK;
                lockEl.style.display = tabUnlocked ? 'none' : 'flex';
            }
        });

        // Move selected badge off portrait and replace emoji with crisp SVG check
        const selectedTag = document.getElementById('selected-hero-tag');
        if (selectedTag) {
            const isEquippedHero = (unlocked && selectedHero === heroId);
            selectedTag.classList.toggle('hc-hidden', !isEquippedHero);
            selectedTag.style.display = isEquippedHero ? 'inline-flex' : 'none';
            selectedTag.innerHTML = SVG_CHECK + '<span>' + (en ? 'SELECTED HERO' : 'SEÇİLİ KAHRAMAN') + '</span>';
        }

        // 5-seal power level indicator (◆ ◇ ◇ ◇ ◇) + real gameplay scaling breakdown
        const lvlBadgeEl = document.getElementById('hero-level-badge');
        const clampedLvl = Math.max(1, Math.min(5, Number(curLvl) || 1));
        const scaling = computeHeroScaling(heroId, clampedLvl);
        if (lvlBadgeEl && hero) {
            if (unlocked) {
                let sealsHtml = '';
                for (let s = 1; s <= 5; s++) {
                    sealsHtml += '<span class="hc-seal-glyph' + (s <= clampedLvl ? ' filled' : '') + '" aria-hidden="true">' + (s <= clampedLvl ? '◆' : '◇') + '</span>';
                }
                const lbl = en ? ('POWER LEVEL ' + clampedLvl + ' / 5') : ('GÜÇ SEVİYESİ ' + clampedLvl + ' / 5');
                lvlBadgeEl.innerHTML =
                    '<span>' + lbl + '</span>' +
                    '<span class="hc-seals-row" aria-label="' + lbl + '">' + sealsHtml + '</span>';
            } else {
                const reqLbl = en
                    ? ('UNLOCK REQUIREMENT: LEVEL ' + hero.unlockReqLvl)
                    : ('AÇILIŞ ŞARTI: BÖLÜM ' + hero.unlockReqLvl);
                lvlBadgeEl.innerHTML = '<span>' + reqLbl + '</span><span class="hc-seals-row" aria-hidden="true">' + SVG_LOCK + '</span>';
            }

            // Render real gameplay scaling pills right under #hero-level-badge
            let effectsEl = document.getElementById('hc-power-effects');
            if (!effectsEl && lvlBadgeEl.parentElement) {
                effectsEl = document.createElement('div');
                effectsEl.id = 'hc-power-effects';
                effectsEl.className = 'hc-power-effects';
                lvlBadgeEl.parentElement.insertBefore(effectsEl, lvlBadgeEl.nextSibling);
            }
            if (effectsEl) {
                const chargePct = Math.round(Number(scaling.gaugeBonusPct != null ? scaling.gaugeBonusPct : (clampedLvl - 1) * 10));
                const scorePct = Number(scaling.passiveBonusPct != null ? scaling.passiveBonusPct : ((clampedLvl - 1) * 2.5));
                const extraTgt = Number(scaling.abilityExtraTargets != null ? scaling.abilityExtraTargets : (clampedLvl - 1));
                const uses = Number(scaling.maxUses != null ? scaling.maxUses : (clampedLvl >= 3 ? 2 : 1));
                if (unlocked) {
                    effectsEl.style.display = 'flex';
                    effectsEl.innerHTML =
                        '<span class="hc-power-pill">' + (en ? 'Charge: +' : 'Şarj: +') + chargePct + '%</span>' +
                        '<span class="hc-power-pill is-gold">' + (en ? 'Score Bonus: +' : 'Skor Bonusu: +') + scorePct + '%</span>' +
                        '<span class="hc-power-pill">' + (en ? 'Ability Power: +' : 'Yetenek Gücü: +') + extraTgt + '</span>' +
                        '<span class="hc-power-pill">' + uses + (en ? ' Use/Stage' : ' Kullanım') + '</span>';
                } else {
                    effectsEl.style.display = 'none';
                }
            }
        }

        // Update upgrade footnote with real Lv1 -> Lv5 gameplay scaling summary
        const footnoteEl = document.getElementById('hero-upgrade-footnote');
        if (footnoteEl && unlocked) {
            if (clampedLvl < 5) {
                const nextS = computeHeroScaling(heroId, clampedLvl + 1);
                const nextCharge = Math.round(Number(nextS.gaugeBonusPct != null ? nextS.gaugeBonusPct : (clampedLvl * 10)));
                const nextScore = Number(nextS.passiveBonusPct != null ? nextS.passiveBonusPct : (clampedLvl * 2.5));
                const nextTgt = Number(nextS.abilityExtraTargets != null ? nextS.abilityExtraTargets : clampedLvl);
                footnoteEl.innerHTML = en
                    ? ('Next Lv.' + (clampedLvl + 1) + ': <b>+' + nextCharge + '% Charge</b> · <b>+' + nextScore + '% Score</b> · <b>+' + nextTgt + ' Ability Power</b>')
                    : ('Sonraki Sv.' + (clampedLvl + 1) + ': <b>+' + nextCharge + '% Şarj</b> · <b>+' + nextScore + '% Skor</b> · <b>+' + nextTgt + ' Yetenek Gücü</b>');
            } else {
                footnoteEl.innerHTML = en
                    ? '<b>Maximum Power Reached (Lv.5):</b> +40% Charge · +10% Score · +4 Ability Power · 2 Uses'
                    : '<b>Maksimum Güç (Sv.5):</b> +%40 Şarj · +%10 Skor · +4 Yetenek Gücü · 2 Kullanım';
            }
        }

        // Sync gold/gems balance display on hero screen (read-only)
        if (typeof gameState !== 'undefined' && gameState) {
            const gEl = document.getElementById('hero-screen-gold');
            const dEl = document.getElementById('hero-screen-gems');
            if (gEl) gEl.textContent = (gameState.gold || 0).toLocaleString();
            if (dEl) dEl.textContent = (gameState.gems || 0).toLocaleString();
        }
    }

    // =========================================================================
    // 2. 50-LEVEL STAGE CHRONICLE / HISTORY (#map-list-view)
    // =========================================================================
    function getZoneThumbnail(zoneNum) {
        if (zoneNum === 2 && window.ARKENYA_FLAGS && window.ARKENYA_FLAGS.mapVisualV2) {
            return 'Assets/Art/poseidon_zone2_v2.webp';
        }
        if (typeof ZONE_DATA !== 'undefined' && ZONE_DATA[zoneNum] && ZONE_DATA[zoneNum].bgUrl) {
            return ZONE_DATA[zoneNum].bgUrl;
        }
        return 'Assets/Art/main_menu_clean_bg.jpg';
    }

    function renderChronicle50V2(forceRebuild, targetZone) {
        const listContainer = document.getElementById('wooden-cards-container');
        if (!listContainer) return;

        syncBodyClass(true);

        const unlockedLvl = getUnlockedLevel();
        const completedLvl = (typeof gameState !== 'undefined' && gameState && gameState.completedLevels) ? gameState.completedLevels : {};
        const highScores = (typeof gameState !== 'undefined' && gameState && gameState.levelHighScores) ? gameState.levelHighScores : {};
        const en = isEnglish();

        const frag = document.createDocumentFragment();

        for (let z = 1; z <= 5; z++) {
            const startLvl = (z - 1) * 10 + 1;
            const endLvl = z * 10;
            const zData = (typeof ZONE_DATA !== 'undefined' && ZONE_DATA[z])
                ? ZONE_DATA[z]
                : { id: z, title: 'BÖLGE ' + z, name: 'Bölge ' + z };
            const zoneTitle = (typeof getZoneTitle === 'function') ? getZoneTitle(z) : (zData.title || zData.name);
            const thumbUrl = getZoneThumbnail(z);

            let completedInZone = 0;
            let starsInZone = 0;
            for (let l = startLvl; l <= endLvl; l++) {
                const st = Math.min(3, Math.max(0, Number(completedLvl[l]) || 0));
                if (st > 0) completedInZone++;
                starsInZone += st;
            }
            const stageLocked = startLvl > unlockedLvl;
            const pct = Math.round((completedInZone / 10) * 100);

            const section = document.createElement('section');
            section.className = 'hc-stage-group' + (stageLocked ? ' hc-stage-locked' : '');
            section.id = 'hc-stage-group-' + z;
            section.setAttribute('data-zone', String(z));

            const kicker = en
                ? ('STAGE ' + ROMAN[z] + ' · LEVELS ' + ZONE_RANGES[z])
                : ('ETAP ' + ROMAN[z] + ' · BÖLÜM ' + ZONE_RANGES[z]);
            const progressText = en
                ? (completedInZone + ' / 10 Completed')
                : (completedInZone + ' / 10 Tamamlandı');
            const starsText = '★ ' + starsInZone + ' / 30';

            const transitionLabel = en
                ? ('STAGE ' + ROMAN[z] + ' • ' + String(zoneTitle).toUpperCase() + ' (Levels ' + ZONE_RANGES[z] + ')')
                : ('ETAP ' + ROMAN[z] + ' • ' + String(zoneTitle).toUpperCase() + ' (Bölüm ' + ZONE_RANGES[z] + ')');
            const transitionMeta = completedInZone + '/10 · ' + starsText;

            const transitionBanner = document.createElement('div');
            transitionBanner.className = 'hc-stage-transition-banner' + (stageLocked ? ' is-locked-stage' : '');
            transitionBanner.id = 'hc-stage-transition-' + z;
            transitionBanner.setAttribute('role', 'region');
            transitionBanner.setAttribute('aria-label', transitionLabel);
            transitionBanner.innerHTML =
                '<span class="hc-stage-transition-title">' + escapeHtml(transitionLabel) + '</span>' +
                '<span class="hc-stage-transition-meta">' + escapeHtml(transitionMeta) + '</span>';
            frag.appendChild(transitionBanner);

            section.innerHTML =
                '<div class="hc-stage-header">' +
                    '<img class="hc-stage-thumb" src="' + escapeHtml(thumbUrl) + '" alt="" loading="lazy" decoding="async">' +
                    '<div class="hc-stage-head-info">' +
                        '<div class="hc-stage-kicker">' + kicker + '</div>' +
                        '<h3 class="hc-stage-title">' + escapeHtml(zoneTitle) + '</h3>' +
                        '<div class="hc-stage-summary">' +
                            '<span>' + progressText + '</span>' +
                            '<span class="hc-stage-stars">' + starsText + '</span>' +
                        '</div>' +
                    '</div>' +
                '</div>' +
                '<div class="hc-progress-track" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + escapeHtml(zoneTitle) + '">' +
                    '<div class="hc-progress-fill" style="width:' + pct + '%;"></div>' +
                '</div>';

            const listEl = document.createElement('div');
            listEl.className = 'hc-levels-list';

            for (let i = startLvl; i <= endLvl; i++) {
                const isUnlocked = i <= unlockedLvl;
                const stars = Math.min(3, Math.max(0, Number(completedLvl[i]) || 0));
                const isCompleted = stars > 0;
                const isActive = (i === unlockedLvl);
                const isBoss = (i % 10 === 0);

                const lvlInfo = (typeof LEVEL_DATA !== 'undefined' && LEVEL_DATA[i])
                    ? LEVEL_DATA[i]
                    : { title: 'Bölüm ' + i, targetScore: 4000 };
                const title = (typeof getLevelTitle === 'function') ? getLevelTitle(i) : (lvlInfo.title || ('Bölüm ' + i));
                const targetScore = Number(lvlInfo.targetScore || 4000).toLocaleString();
                const bestScore = Number(highScores[i] || 0);

                const card = document.createElement('div');
                card.id = 'wood-stage-card-' + i;
                card.setAttribute('data-level', String(i));
                card.className = [
                    'wood-stage-card',
                    'hc-level-card',
                    isBoss ? 'boss is-boss' : '',
                    isActive ? 'is-active' : '',
                    !isUnlocked ? 'is-locked' : (isCompleted ? 'is-completed' : 'is-unlocked')
                ].filter(Boolean).join(' ');

                const starsHtml = isCompleted
                    ? ('<span class="hc-meta-stars" aria-label="' + stars + '/3">' +
                        '★'.repeat(stars) +
                        '<span class="hc-meta-star-empty">' + '★'.repeat(3 - stars) + '</span>' +
                       '</span>')
                    : '';

                const recordHtml = bestScore > 0
                    ? ('<span class="hc-meta-record">' + (en ? 'Best: ' : 'Rekor: ') + bestScore.toLocaleString() + '</span>')
                    : '';

                const targetHtml = '<span>' + (en ? 'Goal: ' : 'Hedef: ') + targetScore + '</span>';
                const bossBadge = isBoss ? ('<span class="hc-boss-tag">BOSS</span>') : '';

                const ctaClass = !isUnlocked ? 'cta-locked' : (isCompleted ? 'cta-review' : 'cta-play');
                const ctaLabel = !isUnlocked
                    ? (SVG_LOCK + '<span>' + (en ? 'Locked' : 'Kilitli') + '</span>')
                    : (isCompleted ? (en ? 'Review' : 'İncele') : (en ? 'Play' : 'Oyna'));

                card.innerHTML =
                    '<div class="hc-level-left">' +
                        '<div class="hc-level-num-badge" style="background-image:url(\'' + escapeHtml(thumbUrl) + '\')">' +
                            '<span class="hc-level-num-txt">' + i + '</span>' +
                        '</div>' +
                        '<div class="hc-level-details">' +
                            '<div class="hc-level-title">' + escapeHtml(title) + bossBadge + '</div>' +
                            '<div class="hc-level-meta">' + targetHtml + starsHtml + recordHtml + '</div>' +
                        '</div>' +
                    '</div>';

                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'wood-card-btn hc-level-cta ' + ctaClass + (!isUnlocked ? ' locked' : '');
                btn.innerHTML = ctaLabel;
                btn.setAttribute(
                    'aria-label',
                    (en ? 'Level ' : 'Bölüm ') + i + ': ' + title + ' — ' +
                    (!isUnlocked ? (en ? 'Locked' : 'Kilitli') : (isCompleted ? (en ? 'Review' : 'İncele') : (en ? 'Play' : 'Oyna')))
                );

                if (!isUnlocked) {
                    // Strictly non-bypassable lock on levels > gameState.unlockedLevel
                    btn.disabled = true;
                    btn.setAttribute('aria-disabled', 'true');
                    card.setAttribute('aria-disabled', 'true');
                } else {
                    const openLvl = function (e) {
                        if (e && e.stopPropagation) e.stopPropagation();
                        if (i > getUnlockedLevel()) return;
                        if (typeof openLevelPreview === 'function') {
                            openLevelPreview(i);
                        }
                    };
                    card.style.cursor = 'pointer';
                    card.onclick = openLvl;
                    btn.onclick = openLvl;
                }

                card.appendChild(btn);
                listEl.appendChild(card);
            }

            section.appendChild(listEl);
            frag.appendChild(section);
        }

        listContainer.innerHTML = '';
        listContainer.appendChild(frag);
        window.__stageCardsRendered = true;

        // If user clicked a specific zone pill while in list tab, scroll that stage into view
        if (targetZone && typeof currentMapTab !== 'undefined' && currentMapTab === 'list') {
            const groupEl = document.getElementById('hc-stage-group-' + targetZone);
            const scrollEl = document.getElementById('screen-worldmap');
            if (groupEl && scrollEl) {
                const topBar = scrollEl.querySelector('.map-top-bar');
                const barH = topBar ? topBar.offsetHeight : 0;
                const scRect = scrollEl.getBoundingClientRect();
                const gRect = groupEl.getBoundingClientRect();
                const targetTop = Math.max(0, scrollEl.scrollTop + (gRect.top - scRect.top) - barH - 8);
                scrollEl.scrollTop = Math.round(targetTop);
            }
        }
    }

    // =========================================================================
    // 3. HOOK INSTALLATION & RUNTIME TOGGLE
    // =========================================================================
    function installHooks() {
        if (state.hooksInstalled) return;
        state.hooksInstalled = true;

        syncBodyClass(isActive());

        state.legacy.viewHeroTab = window.viewHeroTab;
        state.legacy.renderWoodenStageCards = window.renderWoodenStageCards;

        window.viewHeroTab = function (heroId) {
            // Preserve invariant: previewing a hero NEVER mutates gameState.selectedHero or saves
            const prevSelected = (typeof gameState !== 'undefined' && gameState) ? gameState.selectedHero : undefined;
            const res = state.legacy.viewHeroTab ? state.legacy.viewHeroTab(heroId) : undefined;
            if (typeof gameState !== 'undefined' && gameState && prevSelected !== undefined) {
                gameState.selectedHero = prevSelected;
            }
            if (isActive()) {
                enhanceHeroScreenUI(heroId);
            }
            return res;
        };

        window.renderWoodenStageCards = function (forceRebuild, targetZone) {
            if (isActive()) {
                return renderChronicle50V2(forceRebuild, targetZone);
            }
            syncBodyClass(false);
            return state.legacy.renderWoodenStageCards
                ? state.legacy.renderWoodenStageCards(forceRebuild, targetZone)
                : undefined;
        };
    }

    window.setArkenyaHeroChronicleV2 = function (enabled, persist) {
        const next = !!enabled;
        window.ARKENYA_FLAGS.heroChronicleV2 = next;
        syncBodyClass(next);

        if (persist === true) {
            try {
                if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(LS_FLAG_KEY, next ? 'true' : 'false');
                }
            } catch (_) {}
        }

        // Re-render current screen if on Hero or World Map list
        const screenHero = document.getElementById('screen-hero');
        if (screenHero && screenHero.classList.contains('active')) {
            const heroId = (typeof gameState !== 'undefined' && gameState && (gameState.viewedHero || gameState.selectedHero)) || 'arkenya';
            if (typeof window.viewHeroTab === 'function') {
                window.viewHeroTab(heroId);
            }
        }
        const screenMap = document.getElementById('screen-worldmap');
        if (screenMap && screenMap.classList.contains('active')) {
            if (typeof window.renderWoodenStageCards === 'function') {
                window.renderWoodenStageCards(true);
            }
        }
        return next;
    };

    window.ArkenyaHeroChronicleV2 = {
        isActive: isActive,
        getHeroIds: function () { return HERO_IDS.slice(); }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installHooks);
    } else {
        installHooks();
    }
})();
