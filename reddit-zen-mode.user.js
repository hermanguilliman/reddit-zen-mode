// ==UserScript==
// @name         Reddit Zen Mode
// @namespace    http://tampermonkey.net/
// @version      1.0.1
// @description  Добавляет розовую кнопку Zen в шапку Reddit. Скрывает боковые панели, рекламу и лишние элементы, центрирует ленту и включает плавную пошаговую навигацию по одному посту стрелками или колёсиком мыши.
// @description:en Adds a clean pink Zen toggle in the Reddit header. Hides sidebars, ads, and clutter, centers the feed, and enables smooth one-post-at-a-time navigation via mouse wheel or keyboard arrows.
// @author       Herman Guilliman (hermanguilliman@proton.me)
// @license      MIT
// @icon         data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2216%22%20fill%3D%22%231a1a1b%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%2217%22%20fill%3D%22none%22%20stroke%3D%22%23ff7eb3%22%20stroke-width%3D%226%22%20stroke-linecap%3D%22round%22%20stroke-dasharray%3D%2288%2022%22%20transform%3D%22rotate(-35%2032%2032)%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2232%22%20r%3D%224.5%22%20fill%3D%22%23f48fb1%22%2F%3E%3C%2Fsvg%3E
// @match        https://www.reddit.com/*
// @match        https://reddit.com/*
// @match        https://sh.reddit.com/*
// @exclude      https://www.reddit.com/login*
// @exclude      https://www.reddit.com/register*
// @run-at       document-start
// @grant        none
// @homepageURL  https://github.com/hermanguilliman/reddit-zen-mode
// @supportURL   https://github.com/hermanguilliman/reddit-zen-mode/issues
// @downloadURL  https://raw.githubusercontent.com/hermanguilliman/reddit-zen-mode/main/reddit-zen-mode.user.js
// @updateURL    https://raw.githubusercontent.com/hermanguilliman/reddit-zen-mode/main/reddit-zen-mode.user.js
// ==/UserScript==

(function () {
    'use strict';

    const STORAGE_KEY = 'reddit_zen_mode_enabled';
    const SETTINGS_KEY = 'reddit_zen_settings';
    const ZEN_CLASS = 'reddit-zen-active';
    const PURE_CLASS = 'reddit-zen-pure';
    const BTN_CLASS = 'reddit-zen-toggle-btn';
    const STYLE_ID = 'reddit-zen-styles';
    const POPOVER_ID = 'reddit-zen-settings-popover';

    const DEFAULT_SETTINGS = {
        feedWidth: 780,        // 680 | 780 | 920
        dimInactive: true,     // затемнять неактивные посты
        smartTallPosts: true,  // сначала докручивать длинный пост до конца
        autoPauseVideo: true,  // ставить видео на паузу при уходе с поста
        pureZen: false         // скрывать счётчики кармы, флейры и награды
    };

    let settings = loadSettings();
    let isZenEnabled = localStorage.getItem(STORAGE_KEY) === 'true';
    let activePostEl = null;

    // Состояние защиты от инерции колёсика / тачпада и зажатых клавиш
    let wheelLockUntil = 0;
    let inertiaGuardUntil = 0;
    let lastWheelTime = 0;
    let lastAbsDeltaY = 0;
    let keyRepeatLockUntil = 0;
    let galleryRepeatLockUntil = 0;
    let programmaticScrollUntil = 0;
    let scrollAnimFrame = null;

    function loadSettings() {
        try {
            const raw = localStorage.getItem(SETTINGS_KEY);
            if (!raw) return { ...DEFAULT_SETTINGS };
            return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function saveSettings() {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        } catch {
            // ignore storage errors
        }
    }

    // -------------------------------------------------------------------------
    // 1. Стили
    // -------------------------------------------------------------------------
    const CSS = `
        :root {
            --zen-feed-width: 780px;
            --zen-inactive-opacity: 0.32;
        }

        html.${ZEN_CLASS} {
            scroll-behavior: auto !important;
        }

        /* --- Надпись "Zen" в шапке: розовая, жирная, выровнена по логотипу --- */
        .${BTN_CLASS} {
            position: relative;
            top: 2px;
            display: inline-flex;
            align-items: center;
            height: 32px;
            margin-left: 4px;
            padding: 0 4px;
            border: none !important;
            outline: none !important;
            background: transparent !important;
            box-shadow: none !important;
            color: #f48fb1;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 22px;
            font-weight: 800;
            letter-spacing: -0.01em;
            line-height: 1;
            cursor: pointer;
            user-select: none;
            opacity: 0.85;
            transition: color 0.25s ease, opacity 0.25s ease, text-shadow 0.25s ease, transform 0.25s ease;
            flex-shrink: 0;
        }

        .${BTN_CLASS}:hover {
            color: #ff9ec0;
            opacity: 1;
            transform: translateY(-0.5px);
            text-shadow: 0 0 12px rgba(255, 143, 177, 0.45);
        }

        html.${ZEN_CLASS} .${BTN_CLASS} {
            color: #ff7eb3;
            opacity: 1;
            text-shadow: 0 0 14px rgba(255, 126, 179, 0.6);
        }

        /* Светлая тема */
        html:not(.theme-dark) .${BTN_CLASS} {
            color: #e86f9c;
        }
        html:not(.theme-dark).${ZEN_CLASS} .${BTN_CLASS} {
            color: #e04d86;
            text-shadow: 0 0 10px rgba(224, 77, 134, 0.28);
        }

        /* --- Меню настроек (ПКМ по надписи Zen) --- */
        #${POPOVER_ID} {
            position: fixed;
            z-index: 2147483647;
            width: 300px;
            padding: 14px 16px;
            border-radius: 14px;
            background: rgba(24, 25, 28, 0.94);
            border: 1px solid rgba(255, 126, 179, 0.28);
            box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
            backdrop-filter: blur(16px);
            color: #eef0f3;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            font-size: 13px;
            line-height: 1.4;
            display: none;
        }

        html:not(.theme-dark) #${POPOVER_ID} {
            background: rgba(255, 255, 255, 0.96);
            color: #1c1e21;
            border-color: rgba(224, 77, 134, 0.25);
            box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16);
        }

        #${POPOVER_ID}[data-open="true"] {
            display: block;
        }

        #${POPOVER_ID} .zen-pop-title {
            font-size: 14px;
            font-weight: 700;
            color: #ff7eb3;
            margin-bottom: 10px;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }

        html:not(.theme-dark) #${POPOVER_ID} .zen-pop-title {
            color: #e04d86;
        }

        #${POPOVER_ID} .zen-pop-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 7px 0;
        }

        #${POPOVER_ID} .zen-width-group {
            display: inline-flex;
            gap: 4px;
        }

        #${POPOVER_ID} .zen-width-btn {
            padding: 4px 9px;
            border-radius: 8px;
            border: 1px solid rgba(128, 128, 128, 0.3);
            background: transparent;
            color: inherit;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.2s ease;
        }

        #${POPOVER_ID} .zen-width-btn[data-active="true"] {
            background: rgba(255, 126, 179, 0.22);
            border-color: #ff7eb3;
            color: #ff7eb3;
        }

        html:not(.theme-dark) #${POPOVER_ID} .zen-width-btn[data-active="true"] {
            color: #d63a75;
            border-color: #e04d86;
        }

        #${POPOVER_ID} label.zen-switch-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 6px 0;
            cursor: pointer;
            user-select: none;
        }

        #${POPOVER_ID} input[type="checkbox"] {
            accent-color: #ff7eb3;
            width: 16px;
            height: 16px;
            cursor: pointer;
        }

        #${POPOVER_ID} .zen-pop-hints {
            margin-top: 10px;
            padding-top: 9px;
            border-top: 1px solid rgba(128, 128, 128, 0.2);
            font-size: 11px;
            opacity: 0.72;
            line-height: 1.5;
        }

        /* --- ZEN РЕЖИМ: Очистка и центровка (большая и малая шапка) --- */
        html.${ZEN_CLASS} #left-sidebar-container,
        html.${ZEN_CLASS} #left-sidebar,
        html.${ZEN_CLASS} flex-left-nav-container,
        html.${ZEN_CLASS} reddit-sidebar-nav,
        html.${ZEN_CLASS} #right-sidebar-container,
        html.${ZEN_CLASS} aside[aria-label*="Community" i],
        html.${ZEN_CLASS} reddit-header-large [noun="hamburger_menu"],
        html.${ZEN_CLASS} reddit-header-small [noun="hamburger_menu"],
        html.${ZEN_CLASS} reddit-header-large button[aria-controls*="left-sidebar" i],
        html.${ZEN_CLASS} reddit-header-small button[aria-controls*="left-sidebar" i],
        html.${ZEN_CLASS} reddit-header-large button[aria-label*="navigation" i],
        html.${ZEN_CLASS} reddit-header-small button[aria-label*="navigation" i],
        html.${ZEN_CLASS} shreddit-ad-post,
        html.${ZEN_CLASS} shreddit-sidebar-ad,
        html.${ZEN_CLASS} shreddit-comments-page-ad,
        html.${ZEN_CLASS} shreddit-comment-tree-ad,
        html.${ZEN_CLASS} shreddit-async-loader[bundlename^="ad_"],
        html.${ZEN_CLASS} shreddit-async-loader[bundlename*="_ad_"],
        html.${ZEN_CLASS} shreddit-async-loader[bundlename*="sidebar_ad"],
        html.${ZEN_CLASS} shreddit-app-selector,
        html.${ZEN_CLASS} [data-testid="get-app"],
        html.${ZEN_CLASS} [noun="get_app"],
        html.${ZEN_CLASS} [noun="advertise"],
        html.${ZEN_CLASS} [noun="discovery_unit"],
        html.${ZEN_CLASS} community-highlight-carousel,
        html.${ZEN_CLASS} recent-posts,
        html.${ZEN_CLASS} shreddit-recommended-posts,
        html.${ZEN_CLASS} shreddit-related-posts {
            display: none !important;
        }

        /* Компактная шапка сабреддита в Zen-режиме */
        html.${ZEN_CLASS} shreddit-subreddit-header .banner,
        html.${ZEN_CLASS} [data-testid="subreddit-banner"] {
            max-height: 72px !important;
            overflow: hidden !important;
        }

        /* Строгая центровка ленты без смещения влево */
        html.${ZEN_CLASS} .grid-container {
            display: block !important;
            grid-template-columns: 1fr !important;
            width: 100% !important;
        }

        html.${ZEN_CLASS} #subgrid-container {
            width: 100% !important;
            max-width: var(--zen-feed-width, 780px) !important;
            margin-left: auto !important;
            margin-right: auto !important;
            padding-left: 16px !important;
            padding-right: 16px !important;
            box-sizing: border-box !important;
        }

        html.${ZEN_CLASS} .main-container,
        html.${ZEN_CLASS} #main-content,
        html.${ZEN_CLASS} main.main {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 auto !important;
        }

        /* Воздушная шапка (large и small) */
        html.${ZEN_CLASS} reddit-header-large header,
        html.${ZEN_CLASS} reddit-header-small header {
            border-bottom-color: rgba(128, 128, 128, 0.12) !important;
            backdrop-filter: blur(12px);
        }

        html.${ZEN_CLASS} reddit-header-large nav > *:not(:first-child),
        html.${ZEN_CLASS} reddit-header-small nav > *:not(:first-child) {
            opacity: 0.22;
            transition: opacity 0.25s ease;
        }

        html.${ZEN_CLASS} reddit-header-large nav > *:not(:first-child):hover,
        html.${ZEN_CLASS} reddit-header-large nav > *:not(:first-child):focus-within,
        html.${ZEN_CLASS} reddit-header-small nav > *:not(:first-child):hover,
        html.${ZEN_CLASS} reddit-header-small nav > *:not(:first-child):focus-within {
            opacity: 1;
        }

        /* --- Оформление постов в ленте (пошаговый фокус) --- */
        html.${ZEN_CLASS} shreddit-feed shreddit-post {
            border-radius: 16px !important;
            padding: 16px 20px !important;
            margin-top: 24px !important;
            margin-bottom: 24px !important;
            border: 1px solid transparent !important;
            transition: opacity 0.35s ease, box-shadow 0.35s ease, border-color 0.35s ease !important;
        }

        html.${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed shreddit-post:not([data-zen-active="true"]) {
            opacity: var(--zen-inactive-opacity, 0.32);
        }

        html.${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed shreddit-post:not([data-zen-active="true"]):hover {
            opacity: 0.85;
        }

        html.${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed shreddit-post[data-zen-active="true"] {
            opacity: 1;
            border-color: rgba(255, 255, 255, 0.09) !important;
            box-shadow: 0 8px 30px rgba(0, 0, 0, 0.2);
        }

        html:not(.theme-dark).${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed shreddit-post[data-zen-active="true"] {
            border-color: rgba(0, 0, 0, 0.08) !important;
            box-shadow: 0 8px 28px rgba(0, 0, 0, 0.08);
        }

        html.${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed shreddit-post shreddit-aspect-ratio {
            --max-height: 66vh !important;
        }

        html.${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed shreddit-post img:not([slot="icon"]) {
            max-height: 66vh !important;
            object-fit: contain;
        }

        html.${ZEN_CLASS}.reddit-zen-feed-mode shreddit-feed {
            padding-bottom: 42vh !important;
            display: block;
        }

        html.${ZEN_CLASS} shreddit-feed hr {
            display: none !important;
        }

        /* Уютное чтение комментариев в Zen-режиме */
        html.${ZEN_CLASS} shreddit-comment-tree {
            padding-bottom: 20vh !important;
        }

        /* --- Pure Zen: скрытие счётчиков, флейров и наград --- */
        html.${ZEN_CLASS}.${PURE_CLASS} shreddit-post-flair,
        html.${ZEN_CLASS}.${PURE_CLASS} shreddit-distinguished-post-tags,
        html.${ZEN_CLASS}.${PURE_CLASS} award-button,
        html.${ZEN_CLASS}.${PURE_CLASS} [noun="award"],
        html.${ZEN_CLASS}.${PURE_CLASS} [slot="credit-bar"] faceplate-number {
            display: none !important;
        }
    `;

    function injectStyles() {
        const existing = document.getElementById(STYLE_ID);
        if (existing) {
            if (existing.textContent !== CSS) existing.textContent = CSS;
            return;
        }
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        (document.head || document.documentElement).appendChild(style);
    }

    function applyCSSVars() {
        const root = document.documentElement;
        root.style.setProperty('--zen-feed-width', `${settings.feedWidth}px`);
        root.style.setProperty('--zen-inactive-opacity', settings.dimInactive ? '0.32' : '1');
        if (isZenEnabled && settings.pureZen) {
            root.classList.add(PURE_CLASS);
        } else {
            root.classList.remove(PURE_CLASS);
        }
        applyPureZenShadowStyles();
    }

    function applyPureZenShadowStyles() {
        const shouldHide = isZenEnabled && settings.pureZen;
        document.querySelectorAll('shreddit-post').forEach((post) => {
            if (!post.shadowRoot) return;
            const existing = post.shadowRoot.querySelector('style[data-zen-pure="true"]');
            if (shouldHide && !existing) {
                const s = document.createElement('style');
                s.setAttribute('data-zen-pure', 'true');
                s.textContent = `
                    faceplate-number,
                    [data-testid="post-comment-count"],
                    award-button {
                        display: none !important;
                    }
                `;
                post.shadowRoot.appendChild(s);
            } else if (!shouldHide && existing) {
                existing.remove();
            }
        });
    }

    // -------------------------------------------------------------------------
    // 2. Поиск логотипа в large/small шапке и вставка кнопки + меню настроек
    // -------------------------------------------------------------------------
    function querySelectorDeep(selector, root) {
        if (!root) return null;
        const direct = root.querySelector(selector);
        if (direct) return direct;
        const all = root.querySelectorAll('*');
        for (const el of all) {
            if (el.shadowRoot) {
                const found = querySelectorDeep(selector, el.shadowRoot);
                if (found) return found;
            }
        }
        return null;
    }

    function createZenButton(isPrimary) {
        const btn = document.createElement('button');
        if (isPrimary) btn.id = 'reddit-zen-toggle-btn';
        btn.className = BTN_CLASS;
        btn.type = 'button';
        btn.textContent = 'Zen';
        btn.title = 'ЛКМ — переключить Zen-режим | ПКМ — настройки';

        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleZenMode();
        });

        btn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleSettingsPopover(btn);
        });

        return btn;
    }

    function ensureZenButtons() {
        const headers = document.querySelectorAll('reddit-header-large, reddit-header-small');
        if (!headers.length) return;

        headers.forEach((header) => {
            if (header.querySelector(`.${BTN_CLASS}`)) return;
            const logoEl = querySelectorDeep('#reddit-logo', header);
            if (!logoEl) return;

            let anchor = logoEl;
            while (anchor.parentElement && anchor.hasAttribute('slot')) {
                anchor = anchor.parentElement;
            }
            if (anchor.nextElementSibling && anchor.nextElementSibling.classList.contains(BTN_CLASS)) {
                return;
            }

            const isPrimary = !document.getElementById('reddit-zen-toggle-btn');
            anchor.insertAdjacentElement('afterend', createZenButton(isPrimary));
        });
    }

    // -------------------------------------------------------------------------
    // 3. Всплывающее меню настроек (ПКМ по Zen)
    // -------------------------------------------------------------------------
    function ensureSettingsPopover() {
        let pop = document.getElementById(POPOVER_ID);
        if (pop) return pop;

        pop = document.createElement('div');
        pop.id = POPOVER_ID;
        pop.innerHTML = `
            <div class="zen-pop-title">
                <span>Настройки Zen</span>
                <span style="font-size:11px;opacity:0.65;font-weight:500;">v1.0.1</span>
            </div>
            <div class="zen-pop-row">
                <span>Ширина ленты</span>
                <div class="zen-width-group">
                    <button type="button" class="zen-width-btn" data-width="680">680</button>
                    <button type="button" class="zen-width-btn" data-width="780">780</button>
                    <button type="button" class="zen-width-btn" data-width="920">920</button>
                </div>
            </div>
            <label class="zen-switch-row">
                <span>Затемнять соседние посты</span>
                <input type="checkbox" data-setting="dimInactive">
            </label>
            <label class="zen-switch-row">
                <span>Умная докрутка длинных постов</span>
                <input type="checkbox" data-setting="smartTallPosts">
            </label>
            <label class="zen-switch-row">
                <span>Автопауза видео вне фокуса</span>
                <input type="checkbox" data-setting="autoPauseVideo">
            </label>
            <label class="zen-switch-row">
                <span>Pure Zen (скрыть карму/флейры)</span>
                <input type="checkbox" data-setting="pureZen">
            </label>
            <div class="zen-pop-hints">
                <b>↑ / ↓</b> — посты · <b>← / →</b> — фото в галерее<br>
                <b>M</b> — звук · <b>Enter / O</b> — открыть<br>
                <b>Z</b> — вкл/выкл · <b>Esc</b> — выход
            </div>
        `;

        pop.addEventListener('click', (e) => e.stopPropagation());
        pop.addEventListener('mousedown', (e) => e.stopPropagation());

        pop.querySelectorAll('.zen-width-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                settings.feedWidth = Number(btn.dataset.width);
                saveSettings();
                applyCSSVars();
                syncPopoverUI();
            });
        });

        pop.querySelectorAll('input[data-setting]').forEach((input) => {
            input.addEventListener('change', () => {
                settings[input.dataset.setting] = input.checked;
                saveSettings();
                applyCSSVars();
                if (input.dataset.setting === 'autoPauseVideo' && settings.autoPauseVideo && activePostEl) {
                    pauseInactivePostVideos(activePostEl);
                }
            });
        });

        (document.body || document.documentElement).appendChild(pop);
        syncPopoverUI();
        return pop;
    }

    function syncPopoverUI() {
        const pop = document.getElementById(POPOVER_ID);
        if (!pop) return;

        pop.querySelectorAll('.zen-width-btn').forEach((btn) => {
            btn.setAttribute('data-active', String(Number(btn.dataset.width) === settings.feedWidth));
        });

        pop.querySelectorAll('input[data-setting]').forEach((input) => {
            input.checked = Boolean(settings[input.dataset.setting]);
        });
    }

    function toggleSettingsPopover(anchorBtn) {
        const pop = ensureSettingsPopover();
        const isOpen = pop.getAttribute('data-open') === 'true';
        if (isOpen) {
            closeSettingsPopover();
            return;
        }
        syncPopoverUI();
        const rect = anchorBtn.getBoundingClientRect();
        pop.style.top = `${Math.round(rect.bottom + 8)}px`;
        pop.style.left = `${Math.max(12, Math.round(rect.left))}px`;
        pop.setAttribute('data-open', 'true');
    }

    function closeSettingsPopover() {
        const pop = document.getElementById(POPOVER_ID);
        if (pop) pop.removeAttribute('data-open');
    }

    // -------------------------------------------------------------------------
    // 4. Логика Zen-режима
    // -------------------------------------------------------------------------
    function isFeedView() {
        const path = window.location.pathname;
        if (path.includes('/comments/')) return false;
        return Boolean(document.querySelector('shreddit-feed'));
    }

    function updateZenClasses() {
        const html = document.documentElement;
        if (isZenEnabled) {
            html.classList.add(ZEN_CLASS);
            if (isFeedView()) {
                html.classList.add('reddit-zen-feed-mode');
            } else {
                html.classList.remove('reddit-zen-feed-mode');
            }
        } else {
            html.classList.remove(ZEN_CLASS);
            html.classList.remove('reddit-zen-feed-mode');
            clearActivePostHighlight();
        }
        applyCSSVars();
    }

    function toggleZenMode(forceState) {
        cancelSmoothScroll();
        const previousPost = activePostEl;
        isZenEnabled = typeof forceState === 'boolean' ? forceState : !isZenEnabled;
        localStorage.setItem(STORAGE_KEY, String(isZenEnabled));
        updateZenClasses();

        if (isZenEnabled && isFeedView()) {
            const posts = getFeedPosts();
            if (posts.length > 0) {
                const nearest = findNearestPostToViewport(posts);
                scrollToPost(nearest, false);
            }
        } else if (!isZenEnabled && previousPost && document.contains(previousPost)) {
            requestAnimationFrame(() => {
                previousPost.scrollIntoView({ block: 'center', behavior: 'auto' });
            });
        }
    }

    // -------------------------------------------------------------------------
    // 5. Медиа-контроль: автопауза, звук, галереи
    // -------------------------------------------------------------------------
    function findElementsDeep(root, selector, results = []) {
        if (!root) return results;
        if (root.querySelectorAll) {
            root.querySelectorAll(selector).forEach((el) => results.push(el));
            root.querySelectorAll('*').forEach((el) => {
                if (el.shadowRoot) findElementsDeep(el.shadowRoot, selector, results);
            });
        }
        return results;
    }

    function getCurrentTargetPost() {
        if (isFeedView()) {
            if (activePostEl && document.contains(activePostEl)) return activePostEl;
            const posts = getFeedPosts();
            return posts.length ? findNearestPostToViewport(posts) : null;
        }
        return document.querySelector('shreddit-post');
    }

    function pauseInactivePostVideos(currentPost) {
        if (!settings.autoPauseVideo) return;
        const posts = document.querySelectorAll('shreddit-feed shreddit-post');
        posts.forEach((post) => {
            if (post === currentPost) return;
            const videos = findElementsDeep(post, 'video');
            videos.forEach((video) => {
                if (!video.paused) {
                    try { video.pause(); } catch {}
                }
            });
            post.querySelectorAll('shreddit-player, shreddit-player-2').forEach((player) => {
                if (typeof player.pause === 'function') {
                    try { player.pause(); } catch {}
                }
            });
        });
    }

    function toggleActiveVideoMute() {
        const post = getCurrentTargetPost();
        if (!post) return false;
        const buttons = findElementsDeep(
            post,
            'button[aria-label*="mute" i], button[aria-label*="unmute" i], button[aria-label*="sound" i], button[aria-label*="звук" i]'
        );
        const visibleBtn = buttons.find((b) => b.offsetParent !== null || b.getBoundingClientRect().width > 0);
        if (visibleBtn) {
            visibleBtn.click();
            return true;
        }
        const videos = findElementsDeep(post, 'video');
        if (videos.length > 0) {
            videos.forEach((v) => { v.muted = !v.muted; });
            return true;
        }
        return false;
    }

    function isCarouselButtonAvailable(btn) {
        if (!btn) return false;
        if (btn.disabled || btn.hidden) return false;
        if (btn.getAttribute('aria-disabled') === 'true' || btn.getAttribute('aria-hidden') === 'true') {
            return false;
        }
        const style = window.getComputedStyle(btn);
        if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
            return false;
        }
        const rect = btn.getBoundingClientRect();
        return rect.width >= 20 && rect.height >= 20;
    }

    function stepActiveGallery(direction) {
        const post = getCurrentTargetPost();
        if (!post) return false;

        const carousels = findElementsDeep(
            post,
            'gallery-carousel, shreddit-gallery-carousel, faceplate-carousel'
        );
        if (!carousels.length) return false;

        const semanticSelector = direction > 0
            ? 'button[aria-label*="next" i], button[aria-label*="следующ" i], button[aria-label*="вперёд" i], button[aria-label*="вперед" i], a[aria-label*="next" i], a[aria-label*="следующ" i], [slot="nextButton"], [slot="next-button"], [part*="next" i]'
            : 'button[aria-label*="prev" i], button[aria-label*="предыдущ" i], button[aria-label*="назад" i], a[aria-label*="prev" i], a[aria-label*="предыдущ" i], [slot="prevButton"], [slot="prev-button"], [part*="prev" i]';

        for (const carousel of carousels) {
            const semanticBtns = findElementsDeep(carousel, semanticSelector);
            const target = semanticBtns.find(isCarouselButtonAvailable);
            if (target) {
                target.click();
                return true;
            }
        }

        for (const carousel of carousels) {
            const cRect = carousel.getBoundingClientRect();
            if (cRect.width < 60 || cRect.height < 60) continue;

            const centerX = cRect.left + cRect.width / 2;
            const candidates = findElementsDeep(carousel, 'button, a[role="button"]').filter((btn) => {
                if (!isCarouselButtonAvailable(btn)) return false;
                const r = btn.getBoundingClientRect();
                const btnCenterY = r.top + r.height / 2;
                return btnCenterY >= cRect.top && btnCenterY <= cRect.bottom;
            });

            const target = candidates.find((btn) => {
                const r = btn.getBoundingClientRect();
                const btnCenterX = r.left + r.width / 2;
                return direction > 0 ? btnCenterX > centerX : btnCenterX < centerX;
            });

            if (target) {
                target.click();
                return true;
            }
        }

        return true;
    }

    function openActivePost() {
        if (!activePostEl) return false;
        const link =
            activePostEl.querySelector('a[slot="full-post-link"]') ||
            activePostEl.querySelector('a[slot="title"]') ||
            activePostEl.querySelector('a[href*="/comments/"]');
        if (link) {
            link.click();
            return true;
        }
        return false;
    }

    // -------------------------------------------------------------------------
    // 6. Пошаговая навигация и плавная контролируемая прокрутка
    // -------------------------------------------------------------------------
    function cancelSmoothScroll() {
        if (scrollAnimFrame !== null) {
            cancelAnimationFrame(scrollAnimFrame);
            scrollAnimFrame = null;
        }
    }

    function smoothScrollTo(targetY, duration = 230) {
        cancelSmoothScroll();
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const clampedTarget = Math.max(0, Math.min(maxScroll, Math.round(targetY)));
        const startY = window.scrollY;
        const diff = clampedTarget - startY;

        if (Math.abs(diff) < 2 || duration <= 0) {
            programmaticScrollUntil = Date.now() + 180;
            window.scrollTo({ top: clampedTarget, behavior: 'instant' });
            return;
        }

        const startTime = performance.now();
        programmaticScrollUntil = Date.now() + duration + 180;

        function tick(now) {
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / duration);
            // easeOutCubic: сразу начинает движение без стартовой паузы и мягко останавливается
            const eased = 1 - Math.pow(1 - t, 3);
            const currentY = Math.round(startY + diff * eased);

            window.scrollTo({ top: currentY, behavior: 'instant' });
            programmaticScrollUntil = Date.now() + 180;

            if (t < 1) {
                scrollAnimFrame = requestAnimationFrame(tick);
            } else {
                scrollAnimFrame = null;
            }
        }

        scrollAnimFrame = requestAnimationFrame(tick);
    }

    function getFeedPosts() {
        const rawPosts = Array.from(document.querySelectorAll('shreddit-feed shreddit-post'));
        return rawPosts.filter((post) => {
            if (post.closest('shreddit-ad-post')) return false;
            const style = window.getComputedStyle(post);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            return post.getBoundingClientRect().height > 20;
        });
    }

    function getHeaderHeight() {
        const headers = document.querySelectorAll('reddit-header-large, reddit-header-small, header');
        for (const h of headers) {
            const rect = h.getBoundingClientRect();
            if (rect.height > 20) return rect.height;
        }
        return 56;
    }

    function clearActivePostHighlight() {
        document.querySelectorAll('shreddit-post[data-zen-active="true"]').forEach((el) => {
            el.removeAttribute('data-zen-active');
        });
        activePostEl = null;
    }

    function setActivePost(postEl) {
        if (!postEl || postEl === activePostEl) return;
        document.querySelectorAll('shreddit-post[data-zen-active="true"]').forEach((el) => {
            el.removeAttribute('data-zen-active');
        });
        postEl.setAttribute('data-zen-active', 'true');
        activePostEl = postEl;
        pauseInactivePostVideos(postEl);
    }

    function findNearestPostToViewport(posts) {
        const headerH = getHeaderHeight();
        const viewportCenter = headerH + (window.innerHeight - headerH) / 2;
        let bestPost = posts[0];
        let minDistance = Infinity;

        for (const post of posts) {
            const rect = post.getBoundingClientRect();
            const postCenter = rect.top + rect.height / 2;
            const dist = Math.abs(postCenter - viewportCenter);
            if (dist < minDistance) {
                minDistance = dist;
                bestPost = post;
            }
        }
        return bestPost;
    }

    function scrollToPost(postEl, smooth = true) {
        if (!postEl) return;
        setActivePost(postEl);

        const headerH = getHeaderHeight();
        const rect = postEl.getBoundingClientRect();
        const postTop = window.scrollY + rect.top;
        const availH = window.innerHeight - headerH;

        let targetY;
        if (rect.height < availH - 32) {
            targetY = postTop - headerH - (availH - rect.height) / 2;
        } else {
            targetY = postTop - headerH - 16;
        }

        targetY = Math.max(0, Math.round(targetY));
        smoothScrollTo(targetY, smooth ? 230 : 0);
    }

    function tryScrollWithinTallPost(direction) {
        if (!settings.smartTallPosts || !activePostEl || !document.contains(activePostEl)) {
            return false;
        }
        const headerH = getHeaderHeight();
        const rect = activePostEl.getBoundingClientRect();
        const availH = window.innerHeight - headerH;
        if (rect.height <= availH - 24) return false;

        if (direction > 0 && rect.bottom > window.innerHeight + 16) {
            const step = Math.min(availH * 0.65, rect.bottom - window.innerHeight + 24);
            smoothScrollTo(window.scrollY + step, 210);
            return true;
        }

        if (direction < 0 && rect.top < headerH - 16) {
            const step = Math.min(availH * 0.65, headerH + 16 - rect.top);
            smoothScrollTo(window.scrollY - step, 210);
            return true;
        }

        return false;
    }

    function stepPost(direction) {
        if (tryScrollWithinTallPost(direction)) return;

        const posts = getFeedPosts();
        if (!posts.length) return;

        let currentIndex = activePostEl ? posts.indexOf(activePostEl) : -1;
        if (currentIndex === -1) {
            const nearest = findNearestPostToViewport(posts);
            currentIndex = posts.indexOf(nearest);
        }

        const nextIndex = Math.max(0, Math.min(posts.length - 1, currentIndex + direction));

        if (direction > 0 && currentIndex === posts.length - 1) {
            smoothScrollTo(window.scrollY + 380, 230);
            return;
        }

        scrollToPost(posts[nextIndex], true);
    }

    function hasOpenModal() {
        const modals = document.querySelectorAll(
            'faceplate-modal[open], rpl-modal[open], shreddit-media-lightbox[open], [role="dialog"]'
        );
        for (const m of modals) {
            if (m.id === POPOVER_ID) continue;
            const r = m.getBoundingClientRect();
            if (r.width > 20 && r.height > 20) return true;
        }
        return false;
    }

    function isUserInteractingWithUI(target) {
        if (!target || !(target instanceof Element)) return false;
        if (target.closest('input, textarea, select, [contenteditable="true"]')) return true;
        if (target.closest(`#${POPOVER_ID}, [role="dialog"], faceplate-modal, #search-dropdown-results-container`)) return true;
        return false;
    }

    function onWheel(e) {
        if (!isZenEnabled || !isFeedView()) return;
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (hasOpenModal() || isUserInteractingWithUI(e.target)) return;

        e.preventDefault();

        const now = Date.now();
        const absDelta = Math.abs(e.deltaY);
        const dt = now - lastWheelTime;
        lastWheelTime = now;

        if (absDelta < 4) return;

        if (now < wheelLockUntil || now < inertiaGuardUntil) {
            const isDecayTail = dt < 90 && absDelta <= lastAbsDeltaY * 1.25;
            if (isDecayTail) {
                inertiaGuardUntil = now + 110;
            }
            lastAbsDeltaY = absDelta;
            return;
        }

        lastAbsDeltaY = absDelta;
        wheelLockUntil = now + 340;
        inertiaGuardUntil = now + 120;

        stepPost(e.deltaY > 0 ? 1 : -1);
    }

    function onKeyDown(e) {
        if (e.ctrlKey || e.metaKey) return;

        if (e.key === 'Escape') {
            const pop = document.getElementById(POPOVER_ID);
            if (pop && pop.getAttribute('data-open') === 'true') {
                e.preventDefault();
                closeSettingsPopover();
                return;
            }
            if (isZenEnabled && !hasOpenModal()) {
                e.preventDefault();
                toggleZenMode(false);
            }
            return;
        }

        if (isUserInteractingWithUI(document.activeElement) || isUserInteractingWithUI(e.target)) return;
        if (hasOpenModal()) return;

        // Клавиша Z (или Alt+Z) — вкл/выкл Zen на любой раскладке (без автоповтора)
        if (e.code === 'KeyZ' && !e.shiftKey) {
            e.preventDefault();
            if (!e.repeat) toggleZenMode();
            return;
        }

        if (!isZenEnabled || e.altKey) return;

        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            const dir = e.key === 'ArrowRight' ? 1 : -1;
            const now = Date.now();
            if (e.repeat && now < galleryRepeatLockUntil) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            if (stepActiveGallery(dir)) {
                galleryRepeatLockUntil = now + 200;
                e.preventDefault();
                e.stopPropagation();
            }
            return;
        }

        if (e.code === 'KeyM') {
            if (!e.repeat && toggleActiveVideoMute()) {
                e.preventDefault();
                e.stopPropagation();
            }
            return;
        }

        if (!isFeedView()) return;

        if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'ArrowUp' || e.key === 'PageUp') {
            e.preventDefault();
            e.stopPropagation();

            const now = Date.now();
            if (e.repeat && now < keyRepeatLockUntil) return;
            keyRepeatLockUntil = now + (e.repeat ? 260 : 180);

            const dir = (e.key === 'ArrowDown' || e.key === 'PageDown') ? 1 : -1;
            stepPost(dir);
        } else if (e.key === 'Enter' || e.code === 'KeyO') {
            if (!e.repeat && openActivePost()) {
                e.preventDefault();
                e.stopPropagation();
            }
        }
    }

    function onKeyUp(e) {
        if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'ArrowUp' || e.key === 'PageUp') {
            keyRepeatLockUntil = 0;
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            galleryRepeatLockUntil = 0;
        }
    }

    let scrollSyncTimer = null;
    function onScroll() {
        if (!isZenEnabled || !isFeedView()) return;
        if (Date.now() < programmaticScrollUntil) return;

        clearTimeout(scrollSyncTimer);
        scrollSyncTimer = setTimeout(() => {
            const posts = getFeedPosts();
            if (posts.length > 0) {
                setActivePost(findNearestPostToViewport(posts));
            }
        }, 120);
    }

    // -------------------------------------------------------------------------
    // 7. Инициализация и слежение за SPA-переходами Reddit
    // -------------------------------------------------------------------------
    function syncState() {
        injectStyles();
        ensureZenButtons();
        updateZenClasses();

        if (isZenEnabled && isFeedView() && (!activePostEl || !document.contains(activePostEl))) {
            const posts = getFeedPosts();
            if (posts.length > 0) {
                setActivePost(findNearestPostToViewport(posts));
            }
        }
    }

    function hookHistoryMethod(method) {
        const orig = history[method];
        if (!orig || orig.__zenHooked) return;
        const wrapped = function (...args) {
            cancelSmoothScroll();
            const res = orig.apply(this, args);
            closeSettingsPopover();
            setTimeout(syncState, 150);
            return res;
        };
        wrapped.__zenHooked = true;
        history[method] = wrapped;
    }

    function init() {
        injectStyles();
        updateZenClasses();

        window.addEventListener('wheel', onWheel, { passive: false, capture: true });
        window.addEventListener('keydown', onKeyDown, { capture: true });
        window.addEventListener('keyup', onKeyUp, { capture: true });
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('popstate', () => {
            cancelSmoothScroll();
            closeSettingsPopover();
            setTimeout(syncState, 150);
        });
        document.addEventListener('mousedown', (e) => {
            const pop = document.getElementById(POPOVER_ID);
            if (pop && pop.getAttribute('data-open') === 'true' && !pop.contains(e.target)) {
                closeSettingsPopover();
            }
        });

        hookHistoryMethod('pushState');
        hookHistoryMethod('replaceState');

        let observerTimer = null;
        const observer = new MutationObserver(() => {
            if (observerTimer) return;
            observerTimer = setTimeout(() => {
                observerTimer = null;
                syncState();
            }, 150);
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });

        syncState();
    }

    if (document.readyState === 'loading') {
        injectStyles();
        updateZenClasses();
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();