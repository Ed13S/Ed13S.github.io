/* EDDIE13S — shared site script.
 * Renders every page from posts.json + content.json, so posts never 404.
 * Admin: type "admin" in the home-page search box. Edits are committed to this
 * repo through the GitHub API, so everyone sees them once Pages rebuilds (~1 min). */
(() => {
    'use strict';

    const REPO = { owner: 'ed13s', repo: 'ed13s.github.io', branch: 'main' };

    // ===== AI WRITE KEY ==========================================================
    // Paste your OpenRouter key between the quotes on the next line (it starts with sk-or-).
    // Leave it as '' and the editor will ask for the key instead and keep it in your browser.
    const OPENROUTER_KEY = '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';
    // =============================================================================
    const API = `https://api.github.com/repos/${REPO.owner}/${REPO.repo}`;
    const FORMSPREE = 'https://formspree.io/f/xgooelrv';
    const TOKEN_KEY = 'ed_gh_token';
    const LOGO = 'https://eddie13s.wordpress.com/wp-content/uploads/2026/01/img_4202-removebg-preview.png';
    const PAGE = document.body.dataset.page || 'home';

    const DEFAULT_CONTENT = {
        siteName: 'EDDIE13S',
        birthday: '2010-04-06',
        bio: 'I am Eddie, {age} years old. Specializing in cyber security software and secure programming.',
        about: '<p>My name is Eddie, I am {age}. I like to program software relating to cyber security.</p>',
        projects: '<p>Projects coming soon.</p>',
        feedbackIntro: '',
        contactIntro: '',
        footer: '© Eddie13S',
        goatcounter: '',        // GoatCounter site code (set from the admin panel: Visitor counting)
        countingSince: '',
        visitsBefore: 0,        // optional number of visits from before counting started
        showViewsPublic: false,
        commentsEnabled: false,  // comments on posts
        commentsApi: '',         // address of the comments worker (lets anyone comment without logging in)
        subscribersEnabled: false // show the "email me when you post" box (needs the worker + Buttondown)
    };

    const state = { posts: [], updates: [], comments: [], content: { ...DEFAULT_CONTENT }, loadError: null };

    /* ---------- tiny helpers ---------- */
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const store = {
        get: k => { try { return localStorage.getItem(k); } catch { return null; } },
        set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
        del: k => { try { localStorage.removeItem(k); } catch { /* ignore */ } }
    };
    const isAdmin = () => !!store.get(TOKEN_KEY);
    const fmtDate = iso => {
        const d = new Date(iso);
        return isNaN(d) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
    };
    const stripTags = html => { const t = document.createElement('template'); t.innerHTML = html || ''; return t.content.textContent || ''; };
    const slugify = t => t.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '') || 'post';
    const todayISO = () => new Date().toISOString();
    const sortPosts = posts => posts.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const randId = () => Math.random().toString(36).slice(2, 8);

    // drafts are hidden from everyone except the logged-in admin
    const visiblePosts = () => state.posts.filter(p => isAdmin() || !p.draft);

    // tags: "GitHub", "github" and "Git-Hub" are the same tag
    const tagKey = t => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const parseTags = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
    function tagIndex(posts) {
        const map = new Map();
        posts.forEach(p => {
            const seen = new Set();
            (p.categories || []).forEach(name => {
                const k = tagKey(name);
                if (!k || seen.has(k)) return;
                seen.add(k);
                const e = map.get(k) || { key: k, count: 0, names: new Map() };
                e.count++;
                e.names.set(String(name), (e.names.get(String(name)) || 0) + 1);
                map.set(k, e);
            });
        });
        return [...map.values()]
            .map(e => ({ key: e.key, count: e.count, name: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }
    function lev(a, b) {
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        let prev = [...Array(b.length + 1).keys()];
        for (let i = 1; i <= a.length; i++) {
            const cur = [i];
            for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            prev = cur;
        }
        return prev[b.length];
    }
    // exact = same tag spelled differently; near = probably a typo / plural / longer form of an existing tag
    function similarTags(name, existing) {
        const k = tagKey(name);
        const exact = existing.find(e => e.key === k) || null;
        if (exact) return { exact, near: [] };
        const near = existing.filter(e => {
            if (k.length < 3 || e.key.length < 3) return false;
            const d = lev(k, e.key), m = Math.min(k.length, e.key.length);
            return d <= (m >= 8 ? 2 : 1) || (m >= 4 && (e.key.includes(k) || k.includes(e.key)));
        }).slice(0, 3);
        return { exact: null, near };
    }
    const currentTag = () => new URLSearchParams(location.search).get('tag') || '';

    function toast(msg, isErr = false) {
        const t = $('#toast');
        if (!t) return;
        t.textContent = msg;
        t.className = 'show' + (isErr ? ' err' : '');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => { t.className = ''; }, isErr ? 6000 : 4000);
    }

    /* ---------- content safety: bodies are admin-written HTML, so strip anything scripty ---------- */
    function sanitize(html) {
        const t = document.createElement('template');
        t.innerHTML = html || '';
        t.content.querySelectorAll('script,style,iframe,object,embed,link,meta,base,noscript').forEach(n => n.remove());
        t.content.querySelectorAll('*').forEach(el => {
            [...el.attributes].forEach(a => {
                const n = a.name.toLowerCase();
                const v = a.value.replace(/\s/g, '').toLowerCase();
                if (n === 'style') {
                    const al = /text-align\s*:\s*(left|right|center|justify)/i.exec(a.value);
                    if (al) el.setAttribute('style', 'text-align:' + al[1].toLowerCase()); else el.removeAttribute('style');
                } else if (n.startsWith('on') || n === 'srcdoc') el.removeAttribute(a.name);
                else if (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(n) && /^(javascript|data|vbscript):/.test(v)) el.removeAttribute(a.name);
            });
            if (el.tagName === 'A' && el.getAttribute('target') === '_blank') el.setAttribute('rel', 'noopener noreferrer');
        });
        return t.innerHTML;
    }
    // {age} in any text is replaced with the age worked out from content.birthday
    function ageNow() {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(state.content.birthday || '');
        if (!m) return '';
        const now = new Date();
        let age = now.getFullYear() - +m[1];
        if (now.getMonth() + 1 < +m[2] || (now.getMonth() + 1 === +m[2] && now.getDate() < +m[3])) age--;
        return age;
    }
    const tokens = t => String(t ?? '').replace(/\{age\}/g, ageNow());
    // YouTube: posts store <div class="video-embed" data-yt="ID"></div>; the player is only built here, never stored
    const ytId = u => { const m = String(u || '').trim().match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([\w-]{11})(?![\w-])/i); return m ? m[1] : ''; };
    const ytPlayer = id => `<div class="video-wrap"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" loading="lazy" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
    const render = html => sanitize(tokens(html))
        .replace(/<div[^>]*data-yt="([\w-]{11})"[^>]*>\s*<\/div>/g, (_, id) => ytPlayer(id))
        .replace(/\[feedback-form\]/g, formHTML('feedback'))
        .replace(/\[contact-form\]/g, formHTML('contact'))
        .replace(/\[downloads\]/g, () => `<div class="dl-embed">${DL_APPS.map(dlCardHTML).join('')}</div>`);

    function formHTML(kind) {
        const fb = kind === 'feedback';
        return `<form class="site-form" data-formspree="${FORMSPREE}" data-kind="${kind}">
            <label>Name<input name="name" required></label>
            <label>Email<input type="email" name="email" required></label>
            ${fb ? `<label>Website rating<select name="rating" required>
                <option value="">Choose…</option><option value="5">5 – Excellent</option><option value="4">4 – Good</option>
                <option value="3">3 – Average</option><option value="2">2 – Poor</option><option value="1">1 – Very bad</option></select></label>` : ''}
            <label>${fb ? 'How could the site be improved?' : 'Message'}<textarea name="message" rows="6" ${fb ? '' : 'required'}></textarea></label>
            <input type="text" name="_gotcha" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
            <input type="hidden" name="_subject" value="${fb ? 'Website feedback' : 'Contact form'}">
            <button class="btn primary" type="submit">${fb ? 'Send Feedback' : 'Contact Me'}</button>
            <p class="form-status" role="status"></p>
        </form>`;
    }

    document.addEventListener('submit', async e => {
        const f = e.target.closest && e.target.closest('form[data-formspree]');
        if (!f) return;
        e.preventDefault();
        const status = $('.form-status', f);
        const btn = $('button[type=submit]', f);
        btn.disabled = true;
        status.textContent = 'Sending…';
        try {
            const r = await fetch(f.dataset.formspree, { method: 'POST', body: new FormData(f), headers: { Accept: 'application/json' } });
            if (!r.ok) throw new Error('bad status');
            f.reset();
            status.textContent = 'Thank you for your response. ✨';
        } catch {
            status.textContent = 'Something went wrong. Please try again.';
        }
        btn.disabled = false;
    });

    /* ---------- data loading ---------- */
    async function loadJSON(file) {
        const r = await fetch(`${file}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-cache' });
        if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
        return r.json();
    }
    async function loadPublic() {
        try {
            const [p, c, u, cm] = await Promise.all([
                loadJSON('posts.json'), loadJSON('content.json'),
                loadJSON('updates.json').catch(() => ({ updates: [] })),   // optional file
                loadJSON('comments.json').catch(() => ({ comments: [] }))  // optional file
            ]);
            state.comments = Array.isArray(cm.comments) ? cm.comments : [];
            state.posts = sortPosts(p.posts || []);
            state.content = { ...DEFAULT_CONTENT, ...c };
            state.updates = Array.isArray(u.updates) ? u.updates : [];
        } catch (err) {
            state.loadError = err.message;
        }
    }

    /* ---------- GitHub (admin writes) ---------- */
    function toB64(str) {
        const bytes = new TextEncoder().encode(str);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(bin);
    }
    function fromB64(b64) {
        const bin = atob(b64.replace(/\s/g, ''));
        return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
    }
    async function gh(path, opts = {}) {
        const r = await fetch(API + path, {
            cache: 'no-store',
            ...opts,
            headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + store.get(TOKEN_KEY), ...(opts.headers || {}) }
        });
        if (!r.ok) {
            let m = '';
            try { m = (await r.json()).message; } catch { /* ignore */ }
            const hint = r.status === 401 ? ' (token invalid or expired, log out and connect again)' : r.status === 403 || r.status === 404 ? ' (does the token have Contents: read and write on this repo?)' : '';
            throw new Error(`GitHub ${r.status}: ${m}${hint}`);
        }
        return r.json();
    }
    // fallback = what to start from if the file doesn't exist yet (it is then created on the first save)
    async function ghRead(file, fallback) {
        try {
            const j = await gh(`/contents/${file}?ref=${REPO.branch}`);
            return { data: JSON.parse(fromB64(j.content)), sha: j.sha };
        } catch (e) {
            if (fallback !== undefined && /GitHub 404/.test(e.message)) return { data: JSON.parse(JSON.stringify(fallback)), sha: undefined };
            throw e;
        }
    }
    // read -> change -> write, retrying once if someone else committed in between
    async function mutate(file, fn, message, fallback) {
        for (let attempt = 0; ; attempt++) {
            const { data, sha } = await ghRead(file, fallback);
            fn(data);
            try {
                await gh(`/contents/${file}`, {
                    method: 'PUT',
                    body: JSON.stringify({ message, content: toB64(JSON.stringify(data, null, 2) + '\n'), sha, branch: REPO.branch })
                });
                return data;
            } catch (e) {
                if (attempt === 0 && /GitHub (409|422)/.test(e.message)) continue;
                throw e;
            }
        }
    }
    async function adminRefresh() {
        const [p, c, u, cm] = await Promise.all([ghRead('posts.json'), ghRead('content.json'), ghRead('updates.json', { updates: [] }), ghRead('comments.json', { comments: [] })]);
        state.comments = Array.isArray(cm.data.comments) ? cm.data.comments : [];
        state.posts = sortPosts(p.data.posts || []);
        state.content = { ...DEFAULT_CONTENT, ...c.data };
        state.updates = Array.isArray(u.data.updates) ? u.data.updates : [];
    }
    const SAVED_MSG = 'Saved. Everyone will see it in about a minute, once GitHub Pages rebuilds.';

    /* ---------- theme + matrix ---------- */
    function applyTheme() {
        document.documentElement.setAttribute('data-theme', store.get('theme') === 'light' ? 'light' : 'dark');
    }
    function startMatrix() {
        const c = $('#matrix-canvas');
        const ctx = c && c.getContext && c.getContext('2d');
        if (!ctx) return;
        const fs = 16, letters = '0101SECUREEDDIE13SHACKER';
        let drops = [];
        const size = () => { c.width = innerWidth; c.height = innerHeight; drops = Array(Math.floor(c.width / fs)).fill(1); };
        size();
        addEventListener('resize', size);
        setInterval(() => {
            const light = document.documentElement.dataset.theme === 'light';
            ctx.fillStyle = light ? 'rgba(221,207,255,0.15)' : 'rgba(13,2,17,0.15)';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.fillStyle = light ? '#040DE1' : '#00ff41';
            ctx.font = fs + 'px monospace';
            drops.forEach((y, i) => {
                ctx.fillText(letters.charAt(Math.floor(Math.random() * letters.length)), i * fs, y * fs);
                if (y * fs > c.height && Math.random() > 0.975) drops[i] = 0;
                drops[i]++;
            });
        }, 50);
    }

    /* ---------- page shell ---------- */
    const NAV = [
        ['index.html', 'Home', 'home'],
        ['about.html', 'About me', 'about'],
        ['projects.html', 'All projects', 'projects'],
        ['downloads.html', 'Downloads', 'downloads'],
        ['updates.html', 'Updates', 'updates'],
        ['feedback.html', 'Feedback', 'feedback'],
        ['contact.html', 'Contact Me', 'contact']
    ];

    function renderShell() {
        const current = PAGE === 'post' ? 'home' : PAGE;
        const name = esc(state.content.siteName);
        $('#root').innerHTML = `
            <div id="firewall-overlay"><div class="firewall-content">
                <h1>UNAUTHORIZED ACCESS DETECTED</h1>
                <p>FIREWALL PROTOCOL 0-9 ACTIVATED. YOUR IP HAS BEEN LOGGED.</p>
                <button id="firewall-btn" type="button">RE-AUTHENTICATE</button>
            </div></div>
            <div id="custom-alert"><div class="alert-header">_SYSTEM_NOTIFICATION</div>
                <p id="alert-msg"></p><button id="alert-btn" type="button">ACKNOWLEDGE</button></div>
            ${PAGE === 'home' ? `<div class="system-dashboard">
                <div class="dash-item">STATUS: <span class="dash-ok">ENCRYPTED</span></div>
                <div class="dash-item" id="live-clock">00:00:00</div>
                <div class="dash-item" id="user-ip">IP: FETCHING...</div>
                <div class="dash-item dash-scan">SCANNING: <span id="port-scanner">PORT 80</span></div>
            </div>` : ''}
            <div class="container">
                <header class="custom-header"><div class="inner-header">
                    <a href="index.html" class="home-link">
                        <img class="logo" src="${LOGO}" alt="" onerror="this.remove()">
                        <span class="glitch" data-text="${name}">${name}</span>
                    </a>
                    <nav class="nav-links" aria-label="Main">
                        ${NAV.map(([href, label, key]) => `<a class="nav-btn" href="${href}"${key === current ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
                        <button id="theme-toggle" type="button" title="Toggle light/dark">MODE</button>
                    </nav>
                </div></header>
                <main id="main"></main>
                <div id="subscribe-area"></div>
                <footer class="site-footer">${esc(state.content.footer)}<span id="footer-views"></span></footer>
            </div>
            <button id="backToTop" type="button" aria-label="Back to top">⬆</button>
            <div id="toast" role="status"></div>`;

        $('#theme-toggle').onclick = () => {
            const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
            store.set('theme', next);
            applyTheme();
        };
        const btt = $('#backToTop');
        if (!renderShell.scrollBound) {
            renderShell.scrollBound = true;
            addEventListener('scroll', () => { const b = $('#backToTop'); if (b) b.style.display = scrollY > 300 ? 'block' : 'none'; });
        }
        btt.onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
        $('#alert-btn').onclick = closeAlert;
        $('#firewall-btn').onclick = deactivateFirewall;
    }

    function showAlert(msg) { $('#alert-msg').textContent = '> ' + msg; $('#custom-alert').style.display = 'block'; }
    function closeAlert() { $('#custom-alert').style.display = 'none'; }
    function activateFirewall() { $('#firewall-overlay').style.display = 'flex'; }
    function deactivateFirewall() {
        $('#firewall-overlay').style.display = 'none';
        const s = $('#post-search');
        if (s) { s.value = ''; filterPosts(''); $('#admin-panel').hidden = true; }
    }

    /* ---------- pages ---------- */
    const chips = p => (p.categories || []).map(c => `<a class="chip" href="index.html?tag=${encodeURIComponent(c)}" title="Show all posts tagged ${esc(c)}">${esc(c)}</a>`).join('');

    function postCard(p) {
        return `<div class="post-wrapper"><article class="post-card">
            <div class="post-date">${fmtDate(p.date)}${p.draft ? ' <span class="badge-draft">DRAFT</span>' : ''}</div>
            <a class="post-title" href="post.html?p=${encodeURIComponent(p.slug)}">${esc(p.title)}</a>
            <div class="post-category">${chips(p)}</div></article></div>`;
    }

    const FEATURED_PROJECTS = [
        ['MakeSpec', 'https://ed13s.github.io/MakeSpec/'],
        ['WireFrame', 'https://ed13s.github.io/WireFrame/'],
        ['Parts Generator', 'https://ed13s.github.io/Parts-Generator/'],
        ['Enclosure Generator', 'https://ed13s.github.io/Enclosure-Generator/'],
        ['CAS-OS', 'https://ed13s.github.io/cas-os/'],
        ['OTP Station', 'https://message-encryptor-yvo6.onrender.com/'],
        ['ONYX', 'https://ed13s.github.io/ONYX/']
    ];

    function featuredProjectsInnerHTML() {
        return `<h2 id="featured-projects-heading" class="project-launch-label">// PROJECTS</h2>
            <nav class="project-launch-grid" aria-label="Live projects">${
                FEATURED_PROJECTS.map(([label, href]) =>
                    `<a class="btn project-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`
                ).join('')
            }</nav>`;
    }

    function ensureFeaturedProjects() {
        let el = $('#featured-projects');
        if (el && el.closest('#main')) document.body.appendChild(el);
        if (!el) {
            el = document.createElement('section');
            el.id = 'featured-projects';
            el.setAttribute('aria-labelledby', 'featured-projects-heading');
            el.innerHTML = featuredProjectsInnerHTML();
        }
        el.className = 'project-launch';
        return el;
    }

    function renderHome() {
        document.title = `${state.content.siteName} // SECURE`;
        const featured = ensureFeaturedProjects();
        $('#main').innerHTML = `
            <div class="custom-header"><p id="typing-text" style="margin:0;min-height:1.2rem"></p></div>
            <div id="featured-projects-slot"></div>
            <div id="deadline-banner"></div>
            <input type="text" id="post-search" placeholder="Search all posts..." aria-label="Search posts" autocomplete="off">
            <div id="admin-panel" hidden></div>
            <div id="tag-area"></div>
            <div id="posts-container"></div>`;
        $('#featured-projects-slot').replaceWith(featured);
        drawTags();
        drawBanner();
        filterPosts('');
        $('#post-search').oninput = e => {
            const val = e.target.value.toLowerCase().trim();
            if (['hack', 'root', 'exploit'].includes(val)) { activateFirewall(); return; }
            const admin = val === 'admin';
            $('#admin-panel').hidden = !admin;
            if (admin) renderAdminPanel();
            filterPosts(admin ? '' : val);
        };
        typeWriter(tokens(state.content.bio));
        startStats();
        if (!store.get('alerted')) { showAlert('SECURITY PROTOCOL ENGAGED.'); store.set('alerted', 'true'); }
    }

    const PAGE_SIZE = 8;
    function pagerHTML(page, pages) {
        const tag = currentTag();
        const href = n => `index.html?${tag ? `tag=${encodeURIComponent(tag)}&` : ''}page=${n}`;
        const nums = [];
        for (let n = 1; n <= pages; n++) if (n === 1 || n === pages || Math.abs(n - page) <= 1) nums.push(n);
        let out = '', prev = 0;
        nums.forEach(n => { if (n - prev > 1) out += '<span class="pg-gap">…</span>'; out += n === page ? `<span class="pg cur" aria-current="page">${n}</span>` : `<a class="pg" href="${href(n)}">${n}</a>`; prev = n; });
        return `<nav class="pager" aria-label="Pages of posts">${page > 1 ? `<a class="pg" href="${href(page - 1)}">‹ Newer</a>` : ''}${out}${page < pages ? `<a class="pg" href="${href(page + 1)}">Older ›</a>` : ''}</nav>`;
    }
    function drawPosts(list, paged) {
        const box = $('#posts-container');
        if (!box) return;
        if (state.loadError) {
            box.innerHTML = `<div class="custom-header">Could not load posts (${esc(state.loadError)}). Try refreshing.</div>`;
        } else if (!list.length) {
            box.innerHTML = '<div class="custom-header">No posts found.</div>';
        } else {
            let page = 1, pages = 1, shown = list;
            if (paged) {
                pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
                page = Math.min(pages, Math.max(1, parseInt(new URLSearchParams(location.search).get('page'), 10) || 1));
                shown = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
            }
            box.innerHTML = shown.map(postCard).join('') + (pages > 1 ? pagerHTML(page, pages) : '');
        }
    }
    function filterPosts(val) {
        const ck = tagKey(currentTag());
        let list = visiblePosts();
        if (ck) list = list.filter(p => (p.categories || []).some(c => tagKey(c) === ck));
        if (val) {
            const hay = p => `${p.title} ${(p.categories || []).join(' ')} ${stripTags(p.body)}`.toLowerCase();
            list = list.filter(p => hay(p).includes(val));
        }
        drawPosts(list, !val);   // while searching, show every match; otherwise page through the posts
        drawTags();
    }
    // the tag bar: every tag in use (with how many posts), click one to show only those posts
    function drawTags() {
        const box = $('#tag-area');
        if (!box) return;
        const tags = tagIndex(visiblePosts());
        const cur = currentTag(), ck = tagKey(cur);
        const curName = (tags.find(t => t.key === ck) || {}).name || cur;
        if (!tags.length && !cur) { box.innerHTML = ''; return; }
        box.innerHTML = `${cur ? `<p class="tag-filter">Showing posts tagged <b>“${esc(curName)}”</b> · <a href="index.html">show all posts ✕</a></p>` : ''}
            <div class="tag-bar" aria-label="Tags"><span class="tag-bar-label">Tags:</span>${tags.map(t =>
                `<a class="chip${t.key === ck ? ' active' : ''}" href="index.html?tag=${encodeURIComponent(t.name)}">${esc(t.name)} <small>${t.count}</small></a>`).join('')}</div>`;
    }

    function typeWriter(text) {
        const el = $('#typing-text');
        let i = 0;
        (function step() { if (el && i < text.length) { el.textContent += text.charAt(i++); setTimeout(step, 40); } })();
    }

    function startStats() {
        if (startStats.started) return;
        startStats.started = true;
        fetch('https://api.ipify.org?format=json').then(r => r.json())
            .then(d => { const el = $('#user-ip'); if (el) el.textContent = 'IP: ' + d.ip; })
            .catch(() => { const el = $('#user-ip'); if (el) el.textContent = 'IP: 127.0.0.1'; });
        setInterval(() => { const el = $('#live-clock'); if (el) el.textContent = new Date().toLocaleTimeString(); }, 1000);
        const ports = [21, 22, 23, 25, 53, 80, 443, 3306];
        let i = 0;
        setInterval(() => { const el = $('#port-scanner'); if (el) el.textContent = 'PORT ' + ports[i] + '... OPEN'; i = (i + 1) % ports.length; }, 1500);
    }

    function renderPost() {
        const slug = new URLSearchParams(location.search).get('p');
        const p = visiblePosts().find(x => x.slug === slug);
        if (!p) {
            document.title = `Post not found - ${state.content.siteName}`;
            $('#main').innerHTML = `<article class="custom-header"><h1 class="post-heading">Post not found</h1>
                <p>${state.loadError ? 'The posts could not be loaded. Try refreshing.' : "That post doesn't exist (it may have been renamed or deleted)."}</p>
                <a class="btn" href="index.html">← All posts</a></article>`;
            return;
        }
        document.title = `${p.title} - ${state.content.siteName}`;
        $('#main').innerHTML = `<article class="custom-header">
            ${p.draft ? '<p class="draft-note">📝 <b>Draft.</b> Only you can see this post. Untick “Draft” when you edit it to publish it.</p>' : ''}
            <div class="post-date">${fmtDate(p.date)} <span class="post-views" id="post-views" hidden></span></div>
            <h1 class="post-heading">${esc(p.title)}</h1>
            <div class="post-category">${chips(p)}</div>
            <div class="post-body">${render(p.body)}</div>
            <div class="post-actions">
                <a class="btn" href="index.html">← All posts</a>
                ${isAdmin() ? '<button id="edit-post" type="button">Edit post</button><button id="del-post" class="danger" type="button">Delete</button>' : ''}
            </div></article>`;
        if (isAdmin()) {
            $('#edit-post').onclick = () => openPostEditor(p);
            $('#del-post').onclick = () => deletePost(p.slug, p.title).then(ok => { if (ok) location.href = 'index.html'; });
        }
        showPostViews(p.slug);
        if ($('.dl-embed')) hydrateDownloads($('.dl-embed'));
        if (state.content.commentsEnabled && !p.draft) renderComments(p);
        if (isAdmin()) enableHighlightLinks(p.slug);   // admin-only tool
    }

    /* ---------- comments: anyone can write one (no login); it reaches you by email and shows once you approve it ---------- */
    // comment text -> safe html: YouTube links become players, picture links become pictures, other links stay links
    function commentHTML(text) {
        return esc(text).replace(/https?:\/\/[^\s<]+/g, raw => {
            const url = raw.replace(/&amp;/g, '&');
            const id = ytId(url);
            if (id) return ytPlayer(id);
            if (/\.(png|jpe?g|gif|webp|avif)(\?[^\s]*)?$/i.test(url) || /^https?:\/\/i\.ibb\.co\//i.test(url) || /^images\//.test(url)) return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"><img class="comment-img" src="${esc(url)}" alt="picture in comment" loading="lazy"></a>`;
            return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${raw}</a>`;
        }).replace(/\n/g, '<br>');
    }
    function renderComments(p, replyTo = null) {
        let box = $('#comments');
        if (!box) { box = document.createElement('section'); box.id = 'comments'; box.className = 'comments'; $('#main article').appendChild(box); }
        const api = String(state.content.commentsApi || '').trim();
        const all = state.comments.filter(c => c.slug === p.slug).sort((a, b) => String(a.date).localeCompare(String(b.date)));
        const ids = new Set(all.map(c => c.id));
        const tops = all.filter(c => !c.parent || !ids.has(c.parent));
        const kids = id => all.filter(c => c.parent === id);
        const form = () => `<form class="site-form" id="c-form" ${api || isAdmin() ? '' : `data-formspree="${FORMSPREE}"`}>
                <label>Name${isAdmin() ? '' : ' (optional)'}<input name="name" maxlength="60" value="${isAdmin() ? 'Eddie' : ''}"></label>
                <label>${replyTo ? 'Your reply' : 'Leave a comment'}<textarea name="${api || isAdmin() ? 'text' : 'message'}" rows="${replyTo ? 3 : 4}" required maxlength="1500"></textarea></label>
                <input type="text" name="${api || isAdmin() ? 'website' : '_gotcha'}" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
                <input type="hidden" name="_subject" value="${replyTo ? 'Reply' : 'Comment'} on: ${esc(p.title)} [${esc(p.slug)}]">
                <input type="hidden" name="post" value="${esc(p.slug)}">
                <button class="btn primary" type="submit">${replyTo ? 'Post reply' : api || isAdmin() ? 'Post comment' : 'Send comment'}</button>
                ${replyTo ? '<button class="btn" type="button" id="c-cancel">Cancel</button>' : ''}
                <p class="form-status" role="status"></p>
                <p class="hint">${api || isAdmin() ? '' : 'Your comment is sent privately to Eddie. '}To include a photo or video, paste its web address (a picture link or a YouTube link) and it will be shown.</p>
            </form>`;
        const one = (c, root) => `<div class="comment${c.parent ? ' reply' : ''}" id="c-${esc(c.id)}"><b>${esc(c.name || 'Anonymous')}</b>${c.author ? ' <span class="badge-author">Author</span>' : ''} <small>${esc(fmtDate(c.date))}</small>
                ${api || isAdmin() ? `<button class="small" data-creply="${esc(root.id)}" data-cwho="${esc(c.name || 'Anonymous')}" type="button">Reply</button>` : ''}
                ${isAdmin() ? `<button class="small danger" data-cdel="${esc(c.id)}" type="button">Delete</button>` : ''}
                <p>${commentHTML(c.text)}</p>${c.photo && /^images\/[\w.-]+$/.test(c.photo) ? `<a href="${esc(c.photo)}" target="_blank"><img class="comment-img" src="${esc(c.photo)}" alt="photo in comment" loading="lazy"></a>` : ''}</div>`;
        const thread = c => `<div class="thread">${one(c, c)}${kids(c.id).map(k => one(k, c)).join('')}${replyTo && replyTo.id === c.id ? `<div class="reply-form">${form()}</div>` : ''}</div>`;
        box.innerHTML = `<h2>Comments${all.length ? ` (${all.length})` : ''}</h2>
            ${tops.map(thread).join('') || '<p class="muted">No comments yet.</p>'}
            ${replyTo ? '' : form()}
            ${isAdmin() ? '<button id="c-add" type="button">+ Publish a comment (from an email)</button>' : ''}`;
        $$('[data-creply]', box).forEach(b => b.onclick = () => {
            renderComments(p, { id: b.dataset.creply, who: b.dataset.cwho });
            const ta = $('#c-form textarea', box);
            if (ta) { ta.value = '@' + b.dataset.cwho + ' '; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollIntoView({ block: 'center' }); }
        });
        const cancel = $('#c-cancel', box); if (cancel) cancel.onclick = () => renderComments(p);
        const f = $('#c-form', box);
        if (f && (api || isAdmin())) {
            f.onsubmit = async e => {
                e.preventDefault();
                const st = $('.form-status', f), btn = $('button[type=submit]', f), fd = new FormData(f);
                const text = String(fd.get('text') || '').trim();
                if (!text) { st.textContent = 'Write a comment first.'; return; }
                btn.disabled = true; st.textContent = 'Posting…';
                const base = { slug: p.slug, name: String(fd.get('name') || '').trim().slice(0, 60), text, ...(replyTo ? { parent: replyTo.id } : {}) };
                try {
                    if (isAdmin()) {                    // your own comments/replies are saved straight to the repo and marked "Author"
                        const c = { id: randId() + randId(), ...base, date: todayISO(), author: true };
                        const d = await mutate('comments.json', x => { x.comments = x.comments || []; x.comments.push(c); }, `Admin: ${replyTo ? 'reply' : 'comment'} on "${p.title}"`, { comments: [] });
                        state.comments = d.comments; renderComments(p); toast(SAVED_MSG); return;
                    }
                    const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base, website: fd.get('website') }) });
                    const j = await r.json().catch(() => ({}));
                    if (!r.ok || j.error) throw new Error(j.error || 'bad status');
                    if (j.comment) state.comments.push({ ...j.comment, ...(replyTo ? { parent: replyTo.id } : {}) });
                    renderComments(p);
                    toast('Posted. It may take a minute to show for other people.');
                } catch (err) { st.textContent = err.message && err.message !== 'bad status' ? err.message : 'Something went wrong. Please try again.'; btn.disabled = false; }
            };
        }
        if (!isAdmin()) return;
        $('#c-add', box).onclick = () => {
            const m = modal('Publish a comment', `<label>Name<input id="c-name" placeholder="Anonymous"></label>
                <label>Comment<textarea id="c-text" rows="5"></textarea></label>
                <label>Attach a photo<input type="file" id="c-file" accept="image/*"></label>
                <p class="hint">A YouTube link or picture link written in the comment is shown as a player or picture.</p>
                <div class="actions"><button class="primary" id="c-save" type="button">Publish</button><button data-close type="button">Cancel</button></div><p class="form-status" id="c-st"></p>`);
            $('#c-save', m.el).onclick = async () => {
                const text = $('#c-text', m.el).value.trim();
                if (!text && !$('#c-file', m.el).files[0]) { $('#c-st', m.el).textContent = 'Write a comment or attach a photo first.'; return; }
                const c = { id: randId() + randId(), slug: p.slug, name: $('#c-name', m.el).value.trim(), text, date: todayISO() };
                $('#c-st', m.el).textContent = 'Saving to GitHub…';
                try {
                    const f = $('#c-file', m.el).files[0];
                    if (f) {
                        $('#c-st', m.el).textContent = 'Uploading photo…';
                        const { blob, ext } = await shrinkImage(f);
                        const name = `images/${Date.now().toString(36)}-${randId()}.${ext}`;
                        await gh(`/contents/${name}`, { method: 'PUT', body: JSON.stringify({ message: 'Admin: upload comment photo', content: await blobToB64(blob), branch: REPO.branch }) });
                        c.photo = name;
                    }
                    const d = await mutate('comments.json', x => { x.comments = x.comments || []; x.comments.push(c); }, `Admin: publish comment on "${p.title}"`, { comments: [] });
                    state.comments = d.comments; m.close(); renderComments(p); toast(SAVED_MSG);
                } catch (e) { $('#c-st', m.el).textContent = e.message; }
            };
        };
        $$('[data-cdel]', box).forEach(b => b.onclick = async () => {
            if (!confirm('Delete this comment (and any replies to it)?')) return;
            try {
                const d = await mutate('comments.json', x => { x.comments = (x.comments || []).filter(c => c.id !== b.dataset.cdel && c.parent !== b.dataset.cdel); }, 'Admin: delete comment', { comments: [] });
                state.comments = d.comments; renderComments(p); toast('Deleted. ' + SAVED_MSG);
            } catch (e) { toast(e.message, true); }
        });
    }
    // select text in a post -> "Copy link to highlight" (a link that opens the post with that passage highlighted)
    function enableHighlightLinks(slug) {
        let btn = $('#hl-btn');
        if (!btn) {
            btn = document.createElement('button');
            btn.id = 'hl-btn'; btn.type = 'button'; btn.hidden = true; btn.textContent = '🔗 Copy link to highlight';
            document.body.appendChild(btn);
        }
        const body = $('.post-body');
        const place = () => {
            const sel = getSelection();
            if (!sel || sel.isCollapsed || !body || !body.contains(sel.anchorNode) || !String(sel).trim()) { btn.hidden = true; return; }
            const r = sel.getRangeAt(0).getBoundingClientRect();
            btn.hidden = false;
            btn.style.top = (window.scrollY + r.bottom + 8) + 'px';
            btn.style.left = Math.max(8, Math.min(window.scrollX + r.left, document.documentElement.clientWidth - 220)) + 'px';
        };
        document.addEventListener('selectionchange', place);
        btn.onmousedown = e => e.preventDefault();       // keep the selection while clicking
        btn.onclick = async () => {
            const t = String(getSelection()).replace(/\s+/g, ' ').trim();
            const enc = x => encodeURIComponent(x).replace(/-/g, '%2D');
            const text = t.length > 100 ? `${enc(t.slice(0, 40).trim())},${enc(t.slice(-40).trim())}` : enc(t);
            const url = `${location.origin}${location.pathname}?p=${encodeURIComponent(slug)}#:~:text=${text}`;
            try { await navigator.clipboard.writeText(url); toast('Link copied. Opening it highlights that passage (Chrome, Edge, Safari, Firefox).'); }
            catch { prompt('Copy this link:', url); }
            btn.hidden = true;
        };
    }

    const PAGES = {
        about: { title: 'About me', field: 'about' },
        projects: { title: 'All projects', field: 'projects' },
        feedback: { title: 'Feedback', field: 'feedbackIntro', form: 'feedback' },
        contact: { title: 'Contact Me', field: 'contactIntro', form: 'contact' },
        updates: { title: 'Updates', custom: true },
        downloads: { title: 'Downloads', custom: true }
    };
    function renderPage() {
        const cfg = PAGES[PAGE];
        if (PAGE === 'updates') return renderUpdates();
        if (PAGE === 'downloads') return renderDownloads();
        document.title = `${cfg.title} - ${state.content.siteName}`;
        $('#main').innerHTML = `<section class="custom-header">
            <h1 class="post-heading">${cfg.title}</h1>
            <div class="post-body">${render(state.content[cfg.field])}${cfg.form ? formHTML(cfg.form) : ''}</div>
            ${isAdmin() ? `<div class="post-actions"><button id="edit-page" type="button">Edit this page's text</button></div>` : ''}
        </section>`;
        if (isAdmin()) $('#edit-page').onclick = () => openSiteEditor(cfg.field);
        if (PAGE === 'about') {
            const box = document.createElement('section');
            box.className = 'c3d-box';
            $('#main .custom-header').appendChild(box);
            drawContrib3D(box);
        }
    }

    /* ---------- admin: modal + editors ---------- */
    function modal(title, inner) {
        const m = document.createElement('div');
        m.className = 'modal-backdrop';
        m.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
            <div class="modal-head"><h2>${esc(title)}</h2><button class="small" data-close type="button" aria-label="Close">✕</button></div>${inner}</div>`;
        document.body.appendChild(m);
        const onKey = e => { if (e.key === 'Escape') close(); };
        const close = () => { m.remove(); document.removeEventListener('keydown', onKey); };
        document.addEventListener('keydown', onKey);
        m.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
        return { el: m, close };
    }



    /* ---------- email subscribers (through the worker + Buttondown) ---------- */
    const workerUrl = () => String(state.content.commentsApi || '').trim().replace(/\/+$/, '');
    const subsOn = () => !!(state.content.subscribersEnabled && workerUrl());
    function drawSubscribe(box) {
        if (!box || !subsOn()) { if (box) box.innerHTML = ''; return; }
        box.innerHTML = `<form class="site-form subscribe-box" id="sub-form">
            <b>📬 Get an email when I post or add an update</b>
            <div class="sub-row"><input type="email" name="email" required placeholder="you@example.com" aria-label="Your email address" autocomplete="email">
            <input type="text" name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
            <button class="btn primary" type="submit">Subscribe</button></div>
            <p class="form-status" role="status"></p>
            <p class="hint">Only new posts and updates, no edits. You'll get a confirmation email first, and every email has an unsubscribe link.</p></form>`;
        const f = $('#sub-form', box);
        f.onsubmit = async e => {
            e.preventDefault();
            const st = $('.form-status', f), btn = $('button', f), fd = new FormData(f);
            btn.disabled = true; st.textContent = 'Subscribing…';
            try {
                const r = await fetch(workerUrl() + '/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: fd.get('email'), website: fd.get('website') }) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok || j.error) throw new Error(j.error || 'bad');
                f.innerHTML = '<p>✅ Almost done: check your inbox and press the confirm link. (Look in spam if it doesn\'t arrive.)</p>';
            } catch (err) { st.textContent = err.message && err.message !== 'bad' ? err.message : 'Something went wrong. Please try again.'; btn.disabled = false; }
        };
    }
    // admin only: emails every subscriber. kind = 'post' | 'update'
    async function notifySubscribers(subject, html) {
        try {
            const r = await fetch(workerUrl() + '/notify', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + store.get(TOKEN_KEY) }, body: JSON.stringify({ subject, html }) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok || j.error) throw new Error(j.error || 'bad');
            toast('Subscribers will get the email within a few minutes.');
        } catch (err) { toast("Saved, but the subscriber email wasn't sent: " + (err.message === 'bad' ? 'unknown error' : err.message), true); }
    }
    const siteBase = () => location.origin + location.pathname.replace(/[^/]*$/, '');

    /* ---------- visitor counting (GoatCounter) ---------- */
    const gcCode = () => String(state.content.goatcounter || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\.goatcounter\.com.*$/, '').replace(/[^a-z0-9-]/g, '');
    const virtualPath = () => PAGE === 'home' ? '/' : PAGE === 'post' ? '/post/' + (new URLSearchParams(location.search).get('p') || '') : '/' + PAGE;
    function trackPageview() {
        const code = gcCode();
        if (!code || isAdmin()) return;               // your own visits are never counted
        window.goatcounter = { no_onload: true };
        const sc = document.createElement('script');
        sc.async = true;
        sc.src = 'https://gc.zgo.at/count.js';
        sc.dataset.goatcounter = `https://${code}.goatcounter.com/count`;
        sc.onload = () => { try { window.goatcounter.count({ path: virtualPath(), title: document.title }); } catch { /* ignore */ } };
        document.head.appendChild(sc);
    }
    const gcCache = {};
    // number of views for a path ('TOTAL' = whole site); null = unavailable, 0 = none yet
    function gcCount(path) {
        const code = gcCode();
        if (!code) return Promise.resolve(null);
        if (!gcCache[path]) {
            const url = `https://${code}.goatcounter.com/counter/${path === 'TOTAL' ? 'TOTAL' : encodeURIComponent(path)}.json`;
            gcCache[path] = fetch(url).then(async r => {
                if (r.status === 404) return 0;
                if (!r.ok) return null;
                const j = await r.json();
                return parseInt(String(j.count).replace(/\D/g, ''), 10) || 0;
            }).catch(() => null);
        }
        return gcCache[path];
    }
    const fmtNum = n => Number(n).toLocaleString('en-AU');
    async function showPostViews(slug) {
        const el = $('#post-views');
        if (!el || !(isAdmin() || state.content.showViewsPublic)) return;
        const n = await gcCount('/post/' + slug);
        if (n === null) return;
        el.hidden = false;
        el.textContent = `· 👁 ${fmtNum(n)} view${n === 1 ? '' : 's'}`;
    }
    async function showFooterViews() {
        const el = $('#footer-views');
        if (!el || !state.content.showViewsPublic) return;
        const n = await gcCount('TOTAL');
        if (n === null) return;
        el.textContent = ` · ${fmtNum(n + (Number(state.content.visitsBefore) || 0))} visits`;
    }
    function openVisitorSettings() {
        const c = state.content;
        const m = modal('Visitor counting', `
            <p class="hint"><b>How to turn it on (free, 2 minutes):</b> 1) Sign up at <a href="https://www.goatcounter.com/signup" target="_blank" rel="noopener noreferrer">goatcounter.com/signup</a> and pick a site code (e.g. <i>eddie13s</i>).
            2) In GoatCounter go to <b>Settings → Site</b> and tick <b>Allow adding visitor counts on your website</b>. 3) Type the code below and save.
            Counts are cached for up to 4 hours. Your own visits (while logged in as admin) are not counted.</p>
            <label>GoatCounter site code<input id="vs-code" value="${esc(c.goatcounter)}" placeholder="eddie13s" autocomplete="off"></label>
            <div class="row">
                <label>Counting started on (shown to you)<input type="date" id="vs-since" value="${esc(c.countingSince)}"></label>
                <label>Visits from before that (optional)<input type="number" min="0" id="vs-before" value="${esc(c.visitsBefore || 0)}"></label>
            </div>
            <p class="hint"><b>About back-dating:</b> a static site keeps no visitor log, so past visits can't be recovered. If you know an older number (e.g. all-time views from your old WordPress stats), type it above and it is added to the total.</p>
            <label class="check"><input type="checkbox" id="vs-public" ${c.showViewsPublic ? 'checked' : ''}> Show view counts to everyone (footer total + views on each post). Off = only you see them.</label>
            <label class="check"><input type="checkbox" id="vs-comments" ${c.commentsEnabled ? 'checked' : ''}> Allow comments on posts.</label>
            <label class="check"><input type="checkbox" id="vs-subs" ${c.subscribersEnabled ? 'checked' : ''}> Show the "email me when you post" box (needs the Buttondown steps in worker/README.md)</label>
            <label>Comments server address (so anyone can comment without logging in; see worker/README.md)<input id="vs-capi" value="${esc(c.commentsApi || '')}" placeholder="https://comments.yourname.workers.dev"></label>
            <div class="actions"><button class="primary" id="vs-save" type="button">Save</button><button data-close type="button">Cancel</button></div>
            <p class="form-status" id="vs-status"></p>`);
        $('#vs-save', m.el).onclick = async () => {
            const vals = {
                goatcounter: $('#vs-code', m.el).value.trim(),
                countingSince: $('#vs-since', m.el).value,
                visitsBefore: Math.max(0, parseInt($('#vs-before', m.el).value, 10) || 0),
                showViewsPublic: $('#vs-public', m.el).checked,
                commentsEnabled: $('#vs-comments', m.el).checked,
                subscribersEnabled: $('#vs-subs', m.el).checked,
                commentsApi: $('#vs-capi', m.el).value.trim().replace(/\/+$/, '')
            };
            const st = $('#vs-status', m.el); st.textContent = 'Saving to GitHub…';
            try {
                const data = await mutate('content.json', d => Object.assign(d, vals), 'Admin: visitor counting settings');
                state.content = { ...DEFAULT_CONTENT, ...data };
                Object.keys(gcCache).forEach(k => delete gcCache[k]);
                m.close(); renderAdminPanel(); toast(SAVED_MSG);
            } catch (e) { st.textContent = e.message; }
        };
    }
    // the admin panel's visitors card + per-post numbers
    async function fillAdminStats(el) {
        const box = $('#ap-visits', el);
        if (!box) return;
        if (!gcCode()) { box.innerHTML = `<b>Visitors:</b> not set up yet. <button class="small" id="ap-vs" type="button">Set up visitor counting</button>`; $('#ap-vs', el).onclick = openVisitorSettings; return; }
        box.innerHTML = '<b>Visitors:</b> loading…';
        const total = await gcCount('TOTAL');
        const before = Number(state.content.visitsBefore) || 0;
        const since = state.content.countingSince ? ` since ${esc(fmtDate(state.content.countingSince))}` : '';
        box.innerHTML = total === null
            ? `<b>Visitors:</b> couldn't read the counter. Check the code and that "Allow adding visitor counts" is ticked in GoatCounter. <button class="small" id="ap-vs" type="button">Settings</button>`
            : `<b>Visitors:</b> <span class="big-num">${fmtNum(total + before)}</span> total views${since}${before ? ` <small>(includes ${fmtNum(before)} from before counting)</small>` : ''}
               <button class="small" id="ap-vs" type="button">Settings</button> <a class="small-link" href="https://${gcCode()}.goatcounter.com" target="_blank" rel="noopener noreferrer">full stats ↗</a>`;
        const b = $('#ap-vs', el); if (b) b.onclick = openVisitorSettings;
        for (const sp of $$('[data-views]', el)) {
            const n = await gcCount('/post/' + sp.dataset.views);
            sp.textContent = n === null ? '' : `👁 ${fmtNum(n)}`;
        }
    }


    /* ---------- 3D contribution graph: drag to rotate, sliders for angle ---------- */
    async function drawContrib3D(box) {
        box.innerHTML = `<h2>My GitHub activity in 3D</h2>
            <canvas id="c3d" width="960" height="420" aria-label="3D contribution graph"></canvas>
            <div class="c3d-ctl"><label>Rotate <input type="range" id="c3-yaw" min="0" max="360" value="30"></label>
            <label>Tilt <input type="range" id="c3-tilt" min="12" max="85" value="48"></label>
            <label class="check"><input type="checkbox" id="c3-spin" checked> Auto-spin</label></div>
            <p class="hint" id="c3-note">Loading…</p>`;
        let days;
        try {
            const r = await fetch(`https://github-contributions-api.jogruber.de/v4/${REPO.owner}?y=last`);
            if (!r.ok) throw new Error();
            days = (await r.json()).contributions;
            if (!Array.isArray(days) || !days.length) throw new Error();
        } catch { $('#c3-note', box).textContent = "Couldn't load the contribution data right now."; return; }
        const total = days.reduce((a, d) => a + d.count, 0);
        $('#c3-note', box).textContent = `${fmtNum(total)} contributions in the last year. Drag the graph to rotate it.`;
        const start = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
        const cells = days.map((d, i) => ({ x: Math.floor((i + start) / 7) - 26, y: (i + start) % 7 - 3, h: d.count ? 0.4 + Math.min(d.count, 15) * 0.45 : 0.12, lv: d.level }));
        const cv = $('#c3d', box), g = cv.getContext('2d');
        const yawEl = $('#c3-yaw', box), tiltEl = $('#c3-tilt', box), spinEl = $('#c3-spin', box);
        const light = () => document.documentElement.getAttribute('data-theme') === 'light';
        const pal = () => light() ? ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'] : ['#2a2f3a', '#0e4429', '#006d32', '#26a641', '#39d353'];
        const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) * k | 0},${(n >> 8 & 255) * k | 0},${(n & 255) * k | 0})`; };
        const faces = [[[0, 1, 0], [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], .8], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], .8],
            [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], .65], [[-1, 0, 0], [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]], .65], [[0, 0, 1], [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], 1]];
        function draw() {
            const yaw = yawEl.value * Math.PI / 180, th = tiltEl.value * Math.PI / 180;
            const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(th), st = Math.sin(th);
            const W = cv.width, H = cv.height, sc = 15;
            g.clearRect(0, 0, W, H);
            const rot = (x, y, z) => { const xr = x * cy - y * sy, yr = x * sy + y * cy; return [W / 2 + xr * sc, H * 0.6 + (yr * st - z * ct) * sc, yr]; };
            const list = cells.map(c => { const m = rot(c.x + .5, c.y + .5, 0); return { c, d: m[2] }; }).sort((a, b) => a.d - b.d);
            const colors = pal();
            for (const { c } of list) {
                const base = colors[c.lv] || colors[0];
                for (const [n, quad, k] of faces) {
                    const nx = n[0] * cy - n[1] * sy, ny = n[0] * sy + n[1] * cy;
                    if (ny * st + n[2] * ct <= 0 && !(n[2] === 1)) continue;   // facing away
                    g.beginPath();
                    quad.forEach(([qx, qy, qz], i) => { const p = rot(c.x + qx * .86, c.y + qy * .86, qz * c.h); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
                    g.closePath(); g.fillStyle = shade(base, k); g.fill();
                    void nx;
                }
            }
        }
        let drag = null;
        cv.style.touchAction = 'pan-y'; cv.style.cursor = 'grab';
        cv.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, yaw: +yawEl.value, tilt: +tiltEl.value }; spinEl.checked = false; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'; };
        cv.onpointermove = e => {
            if (!drag) return;
            yawEl.value = ((drag.yaw - (e.clientX - drag.x) * 0.5) % 360 + 360) % 360;
            tiltEl.value = Math.max(12, Math.min(85, drag.tilt + (e.clientY - drag.y) * 0.3));
            draw();
        };
        cv.onpointerup = cv.onpointercancel = () => { drag = null; cv.style.cursor = 'grab'; };
        yawEl.oninput = tiltEl.oninput = draw;
        draw();
        const spin = () => {
            if (!cv.isConnected) return;
            if (spinEl.checked && !document.hidden) { yawEl.value = (+yawEl.value + 0.25) % 360; draw(); }
            requestAnimationFrame(spin);
        };
        requestAnimationFrame(spin);
    }


    /* ---------- downloads page: every app links to its newest GitHub release ---------- */
    const DL_APPS = [
        { id: 'makespec', name: 'MakeSpec', repo: 'Ed13S/MakeSpec', note: 'Turn a project idea into a parts list, build steps and a 3D layout.' },
        { id: 'wireframe', name: 'WireFrame', repo: 'Ed13S/WireFrame', note: 'Design circuits as schematics, breadboards and PCBs, and simulate them.' },
        { id: 'onyx', name: 'ONYX', repo: 'Ed13S/ONYX', note: 'A study vault with notes, equations, mind maps, flashcards and an AI tutor.' },
        { id: 'cas-os', name: 'CAS-OS', repo: 'Ed13S/cas-os', note: 'A calculator for algebra and calculus with graphs.' }
    ];
    // turn a release asset into a friendly label (null = not something to download, e.g. update metadata)
    function assetLabel(name) {
        if (/\.(blockmap|ya?ml|sha\d*|txt|json|sig)$/i.test(name)) return null;
        if (/\.zip$/i.test(name)) return null;
        if (/\.dmg$/i.test(name)) {
            if (/universal/i.test(name)) return ['universal', 'mac'];
            if (/intel|x64/i.test(name)) return ['Mac (Intel)', 'mac'];
            return ['Mac (Apple Silicon)', 'mac'];
        }
        if (/\.(exe|msi)$/i.test(name)) return ['Windows', 'win'];
        if (/\.AppImage$/i.test(name)) return ['Linux (AppImage)', 'linux'];
        if (/\.deb$/i.test(name)) return ['Linux (.deb)', 'linux'];
        return null;
    }
    const fmtMB = b => b >= 1e8 ? (b / 1e9).toFixed(2) + ' GB' : Math.round(b / 1e6) + ' MB';
    async function latestRelease(repo) {
        const key = 'ed_rel_' + repo;
        try { const c = JSON.parse(sessionStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 6e5) return c.d; } catch { /* ignore */ }
        const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
        if (!r.ok) throw new Error('GitHub ' + r.status);
        const j = await r.json();
        const seen = new Set(), files = [];
        (j.assets || []).forEach(a => {
            const l = assetLabel(a.name);
            if (!l) return;
            // a universal Mac app runs on both, so it appears under both Mac buttons
            (l[0] === 'universal' ? ['Mac (Apple Silicon)', 'Mac (Intel)'] : [l[0]]).forEach(lab => {
                if (seen.has(lab)) return;
                seen.add(lab); files.push({ label: lab, os: l[1], url: a.browser_download_url, size: a.size });
            });
        });
        const d = { tag: j.tag_name, name: j.name || j.tag_name, date: j.published_at, page: j.html_url, files };
        try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch { /* ignore */ }
        return d;
    }
    // works out which download suits this computer
    async function detectPlatform() {
        const ua = navigator.userAgent || '';
        const pl = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
        if (/Android|iPhone|iPod/i.test(ua)) return { os: 'mobile', name: 'a phone' };
        if (/Win/i.test(pl) || /Windows/.test(ua)) return { os: 'win', label: 'Windows', name: 'Windows' };
        if (/Mac/i.test(pl) || /Macintosh/.test(ua)) {
            const si = { os: 'mac', label: 'Mac (Apple Silicon)', name: 'a Mac with Apple Silicon' }, intel = { os: 'mac', label: 'Mac (Intel)', name: 'an Intel Mac' };
            try {
                const h = navigator.userAgentData && await navigator.userAgentData.getHighEntropyValues(['architecture']);
                if (h && /arm/i.test(h.architecture)) return si;
                if (h && /x86/i.test(h.architecture)) return intel;
            } catch { /* not supported */ }
            try {
                const gl = document.createElement('canvas').getContext('webgl');
                const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
                const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
                if (/Intel|AMD|Radeon|NVIDIA/i.test(r)) return intel;
                if (/Apple/i.test(r)) return si;
            } catch { /* no webgl */ }
            return { ...si, guess: true };
        }
        if (/Linux|X11|CrOS/i.test(pl + ua)) return { os: 'linux', name: 'Linux' };
        return { os: '', name: '' };
    }
    const dlCardHTML = a => `<div class="dl-app" id="${a.id}"><h2>${esc(a.name)} <small class="dl-ver" data-ver="${a.id}"></small></h2><p>${esc(a.note)}</p>
        <div class="dl-buttons" data-dl="${a.id}"><a class="btn-link" href="https://github.com/${a.repo}/releases/latest" target="_blank" rel="noopener noreferrer">Get the latest release on GitHub</a></div></div>`;
    // fills every download card inside root: one button for this computer + an "Other versions" list
    async function hydrateDownloads(root) {
        const plat = await detectPlatform();
        const ORDER = ['Mac (Apple Silicon)', 'Mac (Intel)', 'Windows', 'Linux (AppImage)', 'Linux (.deb)'];
        DL_APPS.forEach(async a => {
            const box = root.querySelector(`[data-dl="${a.id}"]`);
            if (!box) return;
            try {
                const rel = await latestRelease(a.repo);
                if (!rel.files.length) return;
                const files = [...rel.files].sort((x, y) => ORDER.indexOf(x.label) - ORDER.indexOf(y.label));
                const btn = (f, cls) => `<a class="btn-link${cls ? ' ' + cls : ''}" href="${esc(f.url)}">⬇ ${cls ? 'Download for ' : ''}${esc(f.label)} <small>${fmtMB(f.size)}</small></a>`;
                const mine = files.find(f => f.label === plat.label) || (plat.os === 'linux' ? files.find(f => f.os === 'linux') : null);
                const others = files.filter(f => f !== mine);
                let top;
                if (mine) top = btn(mine, 'primary-dl') + (plat.guess ? '<p class="hint">We think you\'re on a Mac with Apple Silicon. On an Intel Mac? Choose it under Other versions.</p>' : `<p class="hint">Detected: ${esc(plat.name)}.</p>`);
                else if (plat.os === 'mobile') top = '<p class="hint">These are desktop apps. Open this page on a computer, or pick a version below.</p>';
                else top = `<p class="hint">${plat.name ? `There isn't a build for ${esc(plat.name)} yet.` : 'Pick the version for your computer.'}</p>`;
                box.innerHTML = top + (others.length ? `<details class="dl-other"${mine ? '' : ' open'}><summary>Other versions</summary>${others.map(f => btn(f)).join('')}</details>` : '') +
                    `<p><a class="small-link" href="${esc(rel.page)}" target="_blank" rel="noopener noreferrer">Release notes on GitHub ↗</a></p>`;
                const v = root.querySelector(`[data-ver="${a.id}"]`); if (v) v.textContent = `${rel.tag} · ${fmtDate(rel.date)}`;
            } catch { /* keep the plain GitHub link */ }
        });
    }
    function renderDownloads() {
        document.title = `Downloads - ${state.content.siteName}`;
        $('#main').innerHTML = `<section class="custom-header">
            <h1 class="post-heading">Downloads</h1>
            <div class="post-body"><p>Desktop apps, always the newest version. We pick the download for your computer, and every other version is under "Other versions".</p></div>
            ${DL_APPS.map(dlCardHTML).join('')}
            <p class="hint">Mac: if it says the app can't be opened, right-click it and choose Open the first time. Not sure which Mac you have? Apple menu → About This Mac: "Apple M…" means Apple Silicon, "Intel" means Intel.</p>
        </section>`;
        if (location.hash) { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) t.scrollIntoView(); }
        hydrateDownloads($('#main'));
    }

    /* ---------- updates page: several timed events with live countdowns ---------- */
    const dhms = ms => {
        let t = Math.max(0, Math.floor(ms / 1000));
        const d = Math.floor(t / 86400); t -= d * 86400;
        const h = Math.floor(t / 3600); t -= h * 3600;
        const m = Math.floor(t / 60), sec = t - m * 60;
        return d ? `${d}d ${h}h ${m}m ${sec}s` : h ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
    };
    const evTime = u => new Date(u.date).getTime();
    const fmtDateTime = d => new Date(d).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' });
    const upcoming = () => state.updates.filter(u => evTime(u) > Date.now()).sort((a, b) => evTime(a) - evTime(b));
    let tickTimer = null;
    function startTicker() {
        clearInterval(tickTimer);
        const tick = () => {
            $$('[data-countdown]').forEach(el => {
                const ms = Number(el.dataset.countdown) - Date.now();
                if (ms <= 0 && !el.dataset.done) { el.dataset.done = '1'; if (PAGE === 'updates') renderUpdates(); else drawBanner(); }
                else el.textContent = dhms(ms);
            });
        };
        tick();
        tickTimer = setInterval(tick, 1000);
    }
    function drawBanner() {
        const box = $('#deadline-banner');
        if (!box) return;
        const next = upcoming()[0];
        if (!next) { box.innerHTML = ''; return; }
        box.innerHTML = `<a class="deadline-banner" href="updates.html">⏳ <b>${esc(next.title)}</b> in <span data-countdown="${evTime(next)}"></span> <small>(all updates →)</small></a>`;
        startTicker();
    }
    function eventLink(u) {
        if (u.postSlug) {
            const p = state.posts.find(x => x.slug === u.postSlug);
            if (p && (!p.draft || isAdmin())) return `<a href="post.html?p=${encodeURIComponent(p.slug)}">${p.draft ? '📝 Draft: ' : 'Read: '}${esc(p.title)}</a>`;
            return `<span class="muted">Post coming soon</span>`;
        }
        const url = normalizeUrl(u.url);
        return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">More info ↗</a>` : '';
    }
    function eventCard(u, isUp) {
        return `<li class="event${isUp ? ' up' : ''}">
            <div class="event-main"><span class="event-title">${esc(u.title)}</span>
            <span class="event-when">${esc(fmtDateTime(u.date))}</span></div>
            ${isUp ? `<div class="event-count" data-countdown="${evTime(u)}"></div>` : ''}
            ${u.note ? `<p class="event-note">${esc(u.note)}</p>` : ''}
            <div class="event-links">${eventLink(u)}</div>
            ${isAdmin() ? `<div class="actions"><button class="small" data-ev-edit="${esc(u.id)}" type="button">Edit</button><button class="small danger" data-ev-del="${esc(u.id)}" type="button">Delete</button></div>` : ''}</li>`;
    }
    function renderUpdates() {
        document.title = `Updates - ${state.content.siteName}`;
        const up = upcoming();
        const past = state.updates.filter(u => evTime(u) <= Date.now()).sort((a, b) => evTime(b) - evTime(a));
        $('#main').innerHTML = `<section class="custom-header">
            <h1 class="post-heading">Updates</h1>
            <div class="post-body"><p>Things I'm working on, with timers for when they're due.</p></div>
            ${isAdmin() ? `<div class="post-actions"><button class="primary" id="ev-new" type="button">+ Add event / deadline</button></div>` : ''}
            <h2>Coming up</h2>
            ${up.length ? `<ul class="events">${up.map(u => eventCard(u, true)).join('')}</ul>` : '<p class="muted">Nothing scheduled right now.</p>'}
            ${past.length ? `<h2>Past</h2><ul class="events">${past.map(u => eventCard(u, false)).join('')}</ul>` : ''}
        </section>`;
        startTicker();
        if (isAdmin()) {
            $('#ev-new').onclick = () => openEventEditor(null);
            $$('[data-ev-edit]').forEach(b => b.onclick = () => openEventEditor(state.updates.find(u => u.id === b.dataset.evEdit)));
            $$('[data-ev-del]').forEach(b => b.onclick = async () => {
                const u = state.updates.find(x => x.id === b.dataset.evDel);
                if (!confirm(`Delete "${u.title}"?`)) return;
                try {
                    const d = await mutate('updates.json', x => { x.updates = (x.updates || []).filter(e => e.id !== u.id); }, `Admin: delete event "${u.title}"`, { updates: [] });
                    state.updates = d.updates; renderUpdates(); toast('Deleted. ' + SAVED_MSG);
                } catch (e) { toast(e.message, true); }
            });
        }
    }
    const toLocalInput = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
    function openEventEditor(ev) {
        const isNew = !ev;
        const e0 = ev || { id: randId() + randId(), title: '', date: new Date(Date.now() + 7 * 864e5).toISOString(), note: '', postSlug: '', url: '' };
        const m = modal(isNew ? 'New event' : 'Edit event', `
            <label>What is happening?<input id="ev-title" value="${esc(e0.title)}" placeholder="e.g. MakeSpec v4 release"></label>
            <label>When (your local time)<input type="datetime-local" id="ev-date" value="${esc(toLocalInput(e0.date))}"></label>
            <label>Note (optional)<input id="ev-note" value="${esc(e0.note)}"></label>
            <label>Link to a post (drafts work too)<select id="ev-post"><option value="">— none —</option>${state.posts.map(p => `<option value="${esc(p.slug)}" ${p.slug === e0.postSlug ? 'selected' : ''}>${p.draft ? '[draft] ' : ''}${esc(p.title)}</option>`).join('')}</select></label>
            <label>…or any web address (optional)<input id="ev-url" value="${esc(e0.url)}" placeholder="https://"></label>
            ${subsOn() && isNew ? '<label class="check"><input type="checkbox" id="ev-notify" checked> Email subscribers about this update</label>' : ''}
            <div class="actions"><button class="primary" id="ev-save" type="button">Save</button><button data-close type="button">Cancel</button></div>
            <p class="form-status" id="ev-status"></p>`);
        $('#ev-save', m.el).onclick = async () => {
            const st = $('#ev-status', m.el), title = $('#ev-title', m.el).value.trim(), dv = $('#ev-date', m.el).value;
            if (!title || !dv) { st.textContent = 'Give it a title and a date and time.'; return; }
            const next = { id: e0.id, title, date: new Date(dv).toISOString(), note: $('#ev-note', m.el).value.trim(), postSlug: $('#ev-post', m.el).value, url: $('#ev-url', m.el).value.trim() };
            st.textContent = 'Saving to GitHub…';
            try {
                const d = await mutate('updates.json', x => {
                    x.updates = x.updates || [];
                    const i = x.updates.findIndex(e => e.id === next.id);
                    if (i >= 0) x.updates[i] = next; else x.updates.push(next);
                }, `Admin: ${isNew ? 'add' : 'edit'} event "${title}"`, { updates: [] });
                state.updates = d.updates; m.close(); renderUpdates(); toast(SAVED_MSG);
                const en = $('#ev-notify', m.el);
                if (en && en.checked) notifySubscribers(`Update: ${next.title}`, `<p><b>${esc(next.title)}</b></p><p>${esc(fmtDateTime(next.date))}</p>${next.note ? `<p>${esc(next.note)}</p>` : ''}<p><a href="${esc(siteBase() + 'updates.html')}">See all updates and timers</a></p>`);
            } catch (e) { st.textContent = e.message; }
        };
    }

    /* ---------- pictures: pasted / dropped / chosen images are uploaded to the repo's images/ folder on save ---------- */
    function shrinkImage(file) {
        return new Promise(resolve => {
            const ext0 = (file.name.match(/\.(\w+)$/) || [, ''])[1].toLowerCase();
            const keep = { blob: file, ext: /^(gif|svg|webp|png|jpe?g)$/.test(ext0) ? ext0 : (file.type.split('/')[1] || 'png').replace('svg+xml', 'svg').replace('jpeg', 'jpg') };
            if (/gif|svg/.test(file.type)) return resolve(keep);
            const img = new Image(), u = URL.createObjectURL(file);
            img.onload = () => {
                try {
                    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
                    const c = document.createElement('canvas');
                    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
                    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                    c.toBlob(b => {
                        if (b && b.type === 'image/webp') resolve({ blob: b, ext: 'webp' });
                        else c.toBlob(j => resolve(j ? { blob: j, ext: 'jpg' } : keep), 'image/jpeg', 0.9);
                    }, 'image/webp', 0.9);
                } catch { resolve(keep); }
                URL.revokeObjectURL(u);
            };
            img.onerror = () => { URL.revokeObjectURL(u); resolve(keep); };
            img.src = u;
        });
    }
    const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
    // replaces every blob: picture in the html with a real file committed to images/
    async function uploadImages(html, rich, onStatus) {
        const urls = [...new Set([...html.matchAll(/src="(blob:[^"]+)"/g)].map(m => m[1]))];
        let n = 0;
        for (const u of urls) {
            const file = rich.pending.get(u);
            if (!file) { html = html.split(`src="${u}"`).join('src=""'); continue; }
            onStatus(`Uploading picture ${++n} of ${urls.length}…`);
            const { blob, ext } = await shrinkImage(file);
            const name = `images/${Date.now().toString(36)}-${randId()}.${ext}`;
            await gh(`/contents/${name}`, { method: 'PUT', body: JSON.stringify({ message: 'Admin: upload picture', content: await blobToB64(blob), branch: REPO.branch }) });
            html = html.split(u).join(name);
        }
        return html;
    }

    /* ---------- Word-style editor: "Simple editor" tab + "Code" tab ---------- */
    const pageLinks = () => [
        ['index.html', 'Home'], ['about.html', 'About me'], ['projects.html', 'All projects'],
        ['feedback.html', 'Feedback'], ['contact.html', 'Contact Me'], ['updates.html', 'Updates'], ['downloads.html', 'Downloads'],
        ...state.posts.map(p => ['post.html?p=' + encodeURIComponent(p.slug), 'Post: ' + p.title])
    ];

    // turns what people type ("example.com", "me@mail.com", "about.html") into a working address
    function normalizeUrl(u) {
        u = (u || '').trim();
        if (!u || /\s/.test(u) || /^(javascript|data|vbscript):/i.test(u)) return '';
        if (/^(https?:\/\/|mailto:|tel:|#|\/|\.\.?\/)/i.test(u)) return u;
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return 'mailto:' + u;
        if (/^[\w-]+\.html?(\?|#|$)/i.test(u)) return u;
        return 'https://' + u;
    }

    const BLOCK_TAG = /^(P|H[1-6]|UL|OL|LI|BLOCKQUOTE|DIV|TABLE|PRE|HR|FORM|SECTION|ARTICLE|FIGURE)$/;
    // clean up what the browser's editor produced: paragraphs instead of loose text / <div>s, no empty lines
    function tidyHTML(html) {
        const t = document.createElement('template');
        t.innerHTML = sanitize(html);
        const walker = document.createTreeWalker(t.content, 128 /* comments */);
        const comments = [];
        while (walker.nextNode()) comments.push(walker.currentNode);
        comments.forEach(c => c.remove());
        const out = document.createElement('div');
        let p = null;
        [...t.content.childNodes].forEach(n => {
            if (n.nodeType === 1 && BLOCK_TAG.test(n.tagName)) { p = null; out.appendChild(n); return; }
            if (!p && ((n.nodeType === 3 && !n.textContent.trim()) || (n.nodeType === 1 && n.tagName === 'BR'))) return;
            if (!p) { p = document.createElement('p'); out.appendChild(p); }
            p.appendChild(n);
        });
        [...out.children].forEach(el => {
            if (el.tagName === 'DIV' && !el.hasAttribute('data-yt') && !el.querySelector('p,div,ul,ol,h1,h2,h3,h4,h5,h6,blockquote,table,form')) {
                const q = document.createElement('p');
                q.innerHTML = el.innerHTML;
                if (el.getAttribute('style')) q.setAttribute('style', el.getAttribute('style'));
                el.replaceWith(q);
            }
        });
        [...out.querySelectorAll('p')].forEach(el => { if (!el.textContent.trim() && !el.querySelector('img,hr')) el.remove(); });
        return out.innerHTML;
    }
    const prettyHTML = html => html.replace(/(<\/(?:p|h[1-6]|ul|ol|li|blockquote|table|tr)>|<hr\s*\/?>)(?!\n)/gi, '$1\n').replace(/\n+$/, '');

    /* ---------- AI writing (OpenRouter free models) ----------
     * The key is pasted by the admin and kept only in this browser (never in the repo),
     * and the browser talks to OpenRouter directly. */
    const OR = { url: 'https://openrouter.ai/api/v1', keyK: 'ed_or_key', modelK: 'ed_or_model', auto: 'openrouter/free' };
    const orKey = () => OPENROUTER_KEY.trim() || store.get(OR.keyK) || '';
    const AI_SYSTEM = 'You are a writing assistant for Eddie\'s personal website about cyber security and programming. '
        + 'Reply with ONLY the finished text as simple HTML using <p>, <h2>, <h3>, <strong>, <em>, <ul>, <ol>, <li>, <a href> and <blockquote>. '
        + 'No markdown, no code fences, no introduction and no explanation. '
        + 'Keep placeholders such as {age}, [contact-form] and [feedback-form] exactly as written. '
        + 'Write in the first person as Eddie unless told otherwise. Do not invent links, facts or personal details; if unsure, keep it general.';
    const AI_MODES = {
        write:    { label: 'Write something new at the cursor', ph: 'e.g. a short intro about my cyber security projects', needsText: true },
        rewrite:  { label: 'Rewrite the selected text', ph: 'Optional: how? e.g. friendlier, more professional', needsSel: true },
        fix:      { label: 'Fix spelling and grammar in the selected text', needsSel: true },
        shorter:  { label: 'Make the selected text shorter', needsSel: true },
        longer:   { label: 'Make the selected text longer', needsSel: true },
        continue: { label: 'Continue writing from the cursor', ph: 'Optional: where should it go?', needsBefore: true }
    };
    function aiPrompt(mode, instr, label, sel, before) {
        const i = (instr || '').trim();
        const page = `The text is for the "${label}" part of the website.`;
        switch (mode) {
            case 'write': return `${page}\nWrite this: ${i}`;
            case 'rewrite': return `${page}\nRewrite the text below${i ? ' (' + i + ')' : ' so it reads better'}, keeping its meaning and any links. Reply with just the rewritten text.\n\nTEXT:\n${sel}`;
            case 'fix': return `${page}\nFix the spelling and grammar of the text below. Do not change the meaning, wording style or links. Reply with just the corrected text.\n\nTEXT:\n${sel}`;
            case 'shorter': return `${page}\nMake the text below shorter while keeping the key points and links. Reply with just the shortened text.\n\nTEXT:\n${sel}`;
            case 'longer': return `${page}\nMake the text below a bit longer by adding relevant detail, without inventing facts. Keep its links. Reply with just the longer text.\n\nTEXT:\n${sel}`;
            default: return `${page}\nContinue the text naturally with one or two more paragraphs${i ? '. Direction: ' + i : ''}. Reply with ONLY the new text, not the text that already exists.\n\nTEXT SO FAR:\n${before}`;
        }
    }
    // tiny markdown -> HTML, for models that ignore "reply in HTML"
    function markdownLite(t) {
        const inline = x => esc(x)
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,!?;:]|$)/g, '$1<em>$2</em>')
            .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
        const out = [];
        let list = null, para = [];
        const flushP = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
        const flushL = () => { if (list) { out.push(`<${list.t}>` + list.items.map(x => '<li>' + inline(x) + '</li>').join('') + `</${list.t}>`); list = null; } };
        for (const raw of String(t).split('\n')) {
            const line = raw.trim();
            let m;
            if (!line) { flushP(); flushL(); continue; }
            if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flushP(); flushL(); const h = m[1].length <= 2 ? 2 : 3; out.push(`<h${h}>${inline(m[2])}</h${h}>`); continue; }
            if ((m = /^[-*•]\s+(.*)$/.exec(line))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); continue; }
            if ((m = /^\d+[.)]\s+(.*)$/.exec(line))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); continue; }
            flushL(); para.push(line);
        }
        flushP(); flushL();
        return out.join('');
    }
    function aiToHTML(text) {
        let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*```(?:html)?\s*\n?/i, '').replace(/\n?```\s*$/, '').trim();
        if (!t) return '';
        if (!/<\/?(p|h[1-6]|ul|ol|li|strong|em|a|br|blockquote|b|i)\b/i.test(t)) t = markdownLite(t);
        return tidyHTML(t);
    }
    const AIERR_HINTS = {
        401: 'OpenRouter did not accept your key. Check it was copied in full (it starts with sk-or-) or make a new one.',
        402: 'OpenRouter says your account has no credit left. Free models still need a balance that is not negative.',
        429: 'Too many requests. Free models allow about 20 a minute and 50 a day. Wait a bit and try again.'
    };
    async function aiGenerate(user, signal) {
        const key = orKey();
        const wanted = store.get(OR.modelK) || OR.auto;
        const call = async model => {
            let r, j = null;
            try {
                r = await fetch(OR.url + '/chat/completions', {
                    method: 'POST', signal,
                    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ model, messages: [{ role: 'system', content: AI_SYSTEM }, { role: 'user', content: user }], temperature: 0.7, max_tokens: 1200 })
                });
            } catch (e) {
                if (e && e.name === 'AbortError') throw e;
                return { status: 0, j };
            }
            try { j = await r.json(); } catch { /* not JSON */ }
            const status = r.ok && j && j.error ? (Number(j.error.code) || 502) : r.status;
            return { status, j };
        };
        let res = await call(wanted);
        // that model is busy / gone: let OpenRouter pick any working free model instead
        if (res.status !== 200 && wanted !== OR.auto && [0, 404, 429, 500, 502, 503].includes(res.status)) res = await call(OR.auto);
        if (res.status !== 200) {
            const detail = res.j && res.j.error && res.j.error.message ? String(res.j.error.message) : '';
            let msg = AIERR_HINTS[res.status];
            if (!msg && res.status === 404 && /data policy|privacy/i.test(detail)) msg = 'OpenRouter blocked the free model by your privacy settings. In your OpenRouter account, open Settings → Privacy and allow free models, then try again.';
            if (!msg && res.status === 0) msg = "Couldn't reach OpenRouter. Check your internet connection and try again.";
            if (!msg) msg = `OpenRouter error ${res.status}${detail ? ': ' + detail.slice(0, 160) : ''}. Try again, or pick another model in Key & model.`;
            const err = new Error(msg); err.status = res.status; throw err;
        }
        const c = res.j && res.j.choices && res.j.choices[0] && res.j.choices[0].message && res.j.choices[0].message.content;
        const text = Array.isArray(c) ? c.map(x => (x && x.text) || '').join('') : c;
        const html = aiToHTML(text);
        if (!html) throw new Error('The AI sent back nothing. Try again, or word your request differently.');
        return { html, model: (res.j && res.j.model) || wanted };
    }
    async function aiFreeModels() {
        const r = await fetch(OR.url + '/models');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        return (j.data || []).filter(m => /:free$/.test(m.id || '')).map(m => ({ id: m.id, name: m.name || m.id })).sort((a, b) => a.name.localeCompare(b.name));
    }

    function richEditor(initialHTML, { label = 'Text' } = {}) {
        const el = document.createElement('div');
        el.className = 'rte';
        const cmdBtn = (cmd, title, inner) => `<button type="button" class="small" data-cmd="${cmd}" title="${title}" aria-label="${title}">${inner}</button>`;
        el.innerHTML = `
            <div class="rte-tabs" role="tablist">
                <button type="button" class="rte-tab active" data-mode="visual" role="tab" aria-selected="true">Simple editor</button>
                <button type="button" class="rte-tab" data-mode="code" role="tab" aria-selected="false">Code</button>
            </div>
            <div class="rte-toolbar" role="toolbar" aria-label="Formatting">
                <span class="rte-group">${cmdBtn('undo', 'Undo', '↶')}${cmdBtn('redo', 'Redo', '↷')}</span>
                <span class="rte-group"><select class="rte-style" title="Text style" aria-label="Text style">
                    <option value="p">Normal text</option><option value="h2">Big heading</option><option value="h3">Medium heading</option>
                    <option value="h4">Small heading</option><option value="blockquote">Quote</option></select></span>
                <span class="rte-group">${cmdBtn('bold', 'Bold (Ctrl+B)', '<b>B</b>')}${cmdBtn('italic', 'Italic (Ctrl+I)', '<i>I</i>')}${cmdBtn('underline', 'Underline (Ctrl+U)', '<u>U</u>')}</span>
                <span class="rte-group">${cmdBtn('insertUnorderedList', 'Bulleted list', '• List')}${cmdBtn('insertOrderedList', 'Numbered list', '1. List')}</span>
                <span class="rte-group">${cmdBtn('justifyLeft', 'Align left', 'Left')}${cmdBtn('justifyCenter', 'Centre', 'Centre')}${cmdBtn('justifyRight', 'Align right', 'Right')}</span>
                <span class="rte-group">
                    <button type="button" class="small" data-act="link" title="Add or edit a link (Ctrl+K)">🔗 Link</button>
                    <button type="button" class="small" data-act="unlink" title="Remove the link">Unlink</button>
                    <button type="button" class="small" data-act="image" title="Add a picture from a web address">🖼 Picture</button>
                    <button type="button" class="small" data-act="button" title="Add a big clickable button">🔘 Button</button>
                    <button type="button" class="small" data-act="video" title="Embed a YouTube video">▶ Video</button>
                    <button type="button" class="small" data-act="ai" title="Let AI write or rewrite text">✨ AI write</button>
                </span>
                <span class="rte-group">
                    <select class="rte-insert" title="Insert" aria-label="Insert">
                        <option value="">Insert…</option><option value="hr">Divider line</option><option value="age">My age</option>
                        <option value="contact">Contact form</option><option value="feedback">Feedback form</option></select>
                    <button type="button" class="small" data-act="clear" title="Remove formatting">Clear</button>
                </span>
            </div>
            <div class="rte-panel" hidden></div>
            <div class="rte-visual post-body" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}"></div>
            <textarea class="rte-code" hidden spellcheck="false" aria-label="${esc(label)} (HTML code)"></textarea>
            <p class="hint rte-hint"></p>`;
        const visual = $('.rte-visual', el), code = $('.rte-code', el), panel = $('.rte-panel', el), bar = $('.rte-toolbar', el), hint = $('.rte-hint', el);
        const HINTS = {
            visual: 'Select some text, then use the buttons above. Press <b>🔗 Link</b> to make it a clickable link. Forms show as [contact-form] here and appear as the real form on the site.',
            code: 'You are editing the raw HTML. {age}, [contact-form] and [feedback-form] work here too. Switch back to <b>Simple editor</b> to see it formatted.'
        };
        let mode = 'visual', saved = null;
        const hasExec = () => typeof document.execCommand === 'function';
        visual.innerHTML = sanitize(initialHTML);
        hint.innerHTML = HINTS.visual;

        /* remember where the cursor / selection was, because clicking a button or dialog field moves focus */
        let restoring = false;
        const saveRange = () => {
            if (restoring) return;
            const sel = getSelection();
            if (sel && sel.rangeCount && visual.contains(sel.anchorNode)) saved = sel.getRangeAt(0).cloneRange();
        };
        const restoreRange = () => {
            // focusing the editor makes the browser jump the cursor to the start, so take a copy first and ignore those events
            let r = saved ? saved.cloneRange() : null;
            if (!r) { r = document.createRange(); r.selectNodeContents(visual); r.collapse(false); }
            restoring = true;
            try {
                visual.focus();
                const sel = getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(r); }
            } finally { restoring = false; }
            saved = r;
        };
        const closestIn = (node, re) => { let n = node; while (n && n !== visual) { if (n.nodeType === 1 && re.test(n.tagName)) return n; n = n.parentNode; } return null; };
        const blockOf = () => saved && closestIn(saved.startContainer, /^(P|H[1-6]|BLOCKQUOTE|DIV|LI)$/);
        const linkOf = () => saved && closestIn(saved.startContainer, /^A$/);

        const refreshState = () => {
            if (hasExec() && typeof document.queryCommandState === 'function') {
                ['bold', 'italic', 'underline'].forEach(c => { try { $(`[data-cmd="${c}"]`, el).setAttribute('aria-pressed', String(!!document.queryCommandState(c))); } catch { /* ignore */ } });
            }
            const b = blockOf(), tag = b ? b.tagName.toLowerCase() : 'p';
            $('.rte-style', el).value = ['h2', 'h3', 'h4', 'blockquote'].includes(tag) ? tag : 'p';
        };
        // track the selection continuously (mouse, keyboard, double-click, Select All...) so buttons always act on what you selected
        const onSel = () => {
            if (!el.isConnected) { document.removeEventListener('selectionchange', onSel); return; }
            saveRange(); refreshState();
        };
        document.addEventListener('selectionchange', onSel);
        ['keyup', 'mouseup', 'focus', 'blur'].forEach(ev => visual.addEventListener(ev, () => { saveRange(); refreshState(); }));
        visual.addEventListener('focus', () => {
            if (hasExec()) { try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false); } catch { /* ignore */ } }
        });
        // buttons must not steal the selection from the text
        bar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
        panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } });

        const run = (cmd, val) => {
            saveRange(); restoreRange();
            let ok = false;
            if (hasExec()) { try { ok = document.execCommand(cmd, false, val); } catch { ok = false; } }
            saveRange(); refreshState();
            return ok;
        };
        // put HTML at the cursor (replacing any selection); uses the browser command so Undo still works
        function insertHTMLAtCaret(html) {
            restoreRange();
            if (hasExec()) { let ok = false; try { ok = document.execCommand('insertHTML', false, html); } catch { /* fall through */ } if (ok) { saveRange(); return; } }
            const t = document.createElement('template');
            t.innerHTML = html;
            const last = t.content.lastChild;
            saved.deleteContents();
            saved.insertNode(t.content);
            if (last) { saved.setStartAfter(last); saved.collapse(true); }
        }
        function setBlock(tag) {
            restoreRange();
            if (hasExec() && run('formatBlock', `<${tag}>`)) return;
            const b = blockOf();
            if (!b) return;
            const n = document.createElement(tag);
            n.innerHTML = b.innerHTML;
            b.replaceWith(n);
            saveRange();
        }
        const setTarget = (a, blank) => {
            if (blank) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
            else { a.removeAttribute('target'); a.removeAttribute('rel'); }
        };
        function closePanel() { panel.hidden = true; panel.innerHTML = ''; restoreRange(); saveRange(); }

        /* ---- link dialog ---- */
        function openLinkPanel() {
            saveRange(); restoreRange(); saveRange();
            const a = linkOf();
            const text = a ? a.textContent : (saved ? saved.toString() : '');
            const href = a ? (a.getAttribute('href') || '') : '';
            const newTab = a ? a.getAttribute('target') === '_blank' : true;
            panel.hidden = false;
            panel.innerHTML = `<strong>${a ? 'Edit link' : 'Add a link'}</strong>
                <label>Text to show<input class="lk-text" value="${esc(text)}" placeholder="e.g. my Scratch profile"></label>
                <label>Web address<input class="lk-url" value="${esc(href)}" placeholder="https://example.com" inputmode="url" autocomplete="off"></label>
                <label>…or link to a page on this site<select class="lk-page"><option value="">Choose a page…</option>
                    ${pageLinks().map(([u, n]) => `<option value="${esc(u)}">${esc(n)}</option>`).join('')}</select></label>
                <label class="check"><input type="checkbox" class="lk-new"${newTab ? ' checked' : ''}> Open in a new tab</label>
                <div class="actions"><button type="button" class="primary" data-lk="apply">${a ? 'Update link' : 'Add link'}</button>
                    ${a ? '<button type="button" class="danger" data-lk="remove">Remove link</button>' : ''}
                    <button type="button" data-lk="cancel">Cancel</button></div>
                <p class="form-status" role="alert"></p>`;
            $('.lk-page', panel).onchange = e => { if (e.target.value) { $('.lk-url', panel).value = e.target.value; $('.lk-new', panel).checked = false; } };
            $('[data-lk="cancel"]', panel).onclick = closePanel;
            const rm = $('[data-lk="remove"]', panel);
            if (rm) rm.onclick = () => { closePanel(); unlink(); };
            const apply = () => {
                const st = $('.form-status', panel);
                const url = normalizeUrl($('.lk-url', panel).value);
                if (!url) { st.textContent = 'Type or paste a web address (like https://example.com), or pick a page from the list.'; return; }
                const label = $('.lk-text', panel).value.trim();
                const blank = $('.lk-new', panel).checked;
                restoreRange();
                const existing = linkOf();
                if (existing) {
                    existing.setAttribute('href', url);
                    setTarget(existing, blank);
                    if (label && label !== existing.textContent) existing.textContent = label;
                } else if (saved && !saved.collapsed && (!label || label === saved.toString())) {
                    wrapSelection(url, blank);                 // keeps bold/italic inside the selected text
                } else {
                    const na = document.createElement('a');
                    na.setAttribute('href', url);
                    na.textContent = label || url;
                    setTarget(na, blank);
                    insertHTMLAtCaret(na.outerHTML);
                }
                closePanel();
            };
            $('[data-lk="apply"]', panel).onclick = apply;
            panel.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); apply(); } else if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } };
            ($('.lk-text', panel).value || a ? $('.lk-url', panel) : $('.lk-text', panel)).focus();
        }
        function wrapSelection(url, blank) {
            const before = $$('a', visual);
            before.forEach(a => a.setAttribute('data-pre', '1'));
            let done = false;
            if (hasExec()) { try { done = document.execCommand('createLink', false, url); } catch { done = false; } }
            if (!done) {
                const a = document.createElement('a');
                a.setAttribute('href', url);
                try { saved.surroundContents(a); } catch { a.appendChild(saved.extractContents()); saved.insertNode(a); }
            }
            $$('a:not([data-pre])', visual).forEach(a => { a.setAttribute('href', url); setTarget(a, blank); });
            before.forEach(a => a.removeAttribute('data-pre'));
        }
        function unlink() {
            restoreRange();
            const a = linkOf();
            if (a) { const f = document.createDocumentFragment(); while (a.firstChild) f.appendChild(a.firstChild); a.replaceWith(f); }
            else run('unlink');
            saveRange();
        }

        /* ---- picture dialog ---- */
        const pending = new Map();   // blob: url -> File, uploaded when the post is saved
        function addImageFiles(files) {
            const imgs = [...files].filter(f => /^image\//.test(f.type));
            imgs.forEach(f => { const u = URL.createObjectURL(f); pending.set(u, f); insertHTMLAtCaret(`<img src="${u}" alt="">`); });
            if (imgs.length) hint.textContent = 'Picture added. It is uploaded to your site when you press Save.';
            return imgs.length;
        }
        function openImagePanel() {
            saveRange(); restoreRange(); saveRange();
            panel.hidden = false;
            panel.innerHTML = `<strong>Add a picture</strong>
                <label>Upload from this device<input type="file" class="im-file" accept="image/*" multiple></label>
                <p class="hint">Tip: you can also just <b>paste a screenshot</b> (Ctrl/⌘+V) or drag a picture into the text.</p>
                <label>…or a picture web address<input class="im-url" placeholder="https://example.com/picture.png" inputmode="url" autocomplete="off"></label>
                <label>Short description (for people who can't see it)<input class="im-alt" placeholder="e.g. my project screenshot"></label>
                <div class="actions"><button type="button" class="primary" data-im="apply">Add picture</button><button type="button" data-im="cancel">Cancel</button></div>
                <p class="form-status" role="alert"></p>`;
            $('[data-im="cancel"]', panel).onclick = closePanel;
            $('.im-file', panel).onchange = e => { const fs = e.target.files; closePanel(); addImageFiles(fs); };
            const apply = () => {
                const url = normalizeUrl($('.im-url', panel).value);
                if (!url || /^(mailto:|tel:)/i.test(url)) { $('.form-status', panel).textContent = 'Choose a file above, or paste the address of the picture (it should start with https://).'; return; }
                if (/^https?:\/\/(www\.)?(ibb\.co|imgbb\.com|imgur\.com)\/[\w-]+\/?$/i.test(url)) { $('.form-status', panel).textContent = 'That is a web page about the picture, not the picture itself. Easier: skip imgbb, and paste the screenshot straight into the post or use “Upload from this device”.'; return; }
                const img = document.createElement('img');
                img.setAttribute('src', url);
                img.setAttribute('alt', $('.im-alt', panel).value.trim());
                closePanel();
                insertHTMLAtCaret(img.outerHTML);
            };
            $('[data-im="apply"]', panel).onclick = apply;
            panel.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); apply(); } else if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } };
            $('.im-url', panel).focus();
        }

        /* ---- button dialog ---- */
        function openButtonPanel() {
            saveRange(); restoreRange(); saveRange();
            const sel = saved ? saved.toString().trim() : '';
            panel.hidden = false;
            panel.innerHTML = `<strong>Add a button</strong>
                <label>Text on the button<input class="bt-text" value="${esc(sel)}" placeholder="e.g. Download for Mac"></label>
                <label>Web address<input class="bt-url" placeholder="https://example.com" inputmode="url" autocomplete="off"></label>
                <label>…or a page on this site<select class="bt-page"><option value="">Choose a page…</option>${pageLinks().map(([u, n]) => `<option value="${esc(u)}">${esc(n)}</option>`).join('')}</select></label>
                <label class="check"><input type="checkbox" class="bt-new" checked> Open in a new tab</label>
                <div class="actions"><button type="button" class="primary" data-bt="apply">Add button</button><button type="button" data-bt="cancel">Cancel</button></div>
                <p class="form-status" role="alert"></p>`;
            $('.bt-page', panel).onchange = e => { if (e.target.value) { $('.bt-url', panel).value = e.target.value; $('.bt-new', panel).checked = false; } };
            $('[data-bt="cancel"]', panel).onclick = closePanel;
            const apply = () => {
                const st = $('.form-status', panel), url = normalizeUrl($('.bt-url', panel).value), label = $('.bt-text', panel).value.trim();
                if (!label) { st.textContent = 'Type the words that should appear on the button.'; return; }
                if (!url || /^(mailto:|tel:)/i.test(url)) { st.textContent = 'Type or paste a web address (like https://example.com), or pick a page from the list.'; return; }
                const a = document.createElement('a');
                a.className = 'btn-link'; a.setAttribute('href', url); a.textContent = label;
                if ($('.bt-new', panel).checked) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
                closePanel(); insertHTMLAtCaret(a.outerHTML + '&nbsp;');
            };
            $('[data-bt="apply"]', panel).onclick = apply;
            panel.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); apply(); } else if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } };
            $('.bt-text', panel).focus();
        }

        /* ---- YouTube dialog ---- */
        const videoHTML = id => `<div class="video-embed" data-yt="${id}"></div><p><br></p>`;
        function openVideoPanel() {
            saveRange(); restoreRange(); saveRange();
            panel.hidden = false;
            panel.innerHTML = `<strong>Embed a YouTube video</strong>
                <label>YouTube link<input class="vd-url" placeholder="https://www.youtube.com/watch?v=…" inputmode="url" autocomplete="off"></label>
                <p class="hint">Upload the video to YouTube first (choose <b>Unlisted</b> if you don't want it searchable), then paste its link here.</p>
                <div class="actions"><button type="button" class="primary" data-vd="apply">Embed video</button><button type="button" data-vd="cancel">Cancel</button></div>
                <p class="form-status" role="alert"></p>`;
            $('[data-vd="cancel"]', panel).onclick = closePanel;
            const apply = () => {
                const id = ytId($('.vd-url', panel).value);
                if (!id) { $('.form-status', panel).textContent = 'That doesn\'t look like a YouTube link. Copy the address from the video\'s page or its Share button.'; return; }
                closePanel(); insertHTMLAtCaret(videoHTML(id));
            };
            $('[data-vd="apply"]', panel).onclick = apply;
            panel.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); apply(); } else if (e.key === 'Escape') { e.stopPropagation(); closePanel(); } };
            $('.vd-url', panel).focus();
        }

        /* ---- AI write dialog ---- */
        let aiAbort = null;
        function openAIPanel() {
            saveRange(); restoreRange(); saveRange();
            panel.hidden = false;
            panel.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); aiClose(); } };
            if (orKey()) aiMain(); else aiSettings(true);
        }
        function aiClose() { if (aiAbort) aiAbort.abort(); aiAbort = null; closePanel(); }

        function aiSettings(first) {
            const builtIn = !!OPENROUTER_KEY.trim();
            const hasKey = !!store.get(OR.keyK);
            const model = store.get(OR.modelK) || OR.auto;
            panel.innerHTML = `<strong>✨ AI write: ${builtIn ? 'model' : first ? 'set up (one time)' : 'key and model'}</strong>
                ${builtIn ? '<p class="hint">The OpenRouter key is built into the site (OPENROUTER_KEY at the top of site.js), so there is nothing to paste.</p>' : `<p class="hint">This uses OpenRouter's free AI models. Get a free key at
                <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">openrouter.ai/keys</a> (sign in, press <b>Create key</b>, copy it) and paste it here.
                It is stored only in this browser and never put on the website.</p>
                <label>OpenRouter key<input type="password" class="ai-key" placeholder="${hasKey ? '•••••••• (saved, paste a new one to replace it)' : 'sk-or-v1-…'}" autocomplete="off"></label>`}
                <label>Model<select class="ai-model"><option value="${esc(OR.auto)}">Automatic (picks a working free model)</option>
                    ${model !== OR.auto ? `<option value="${esc(model)}" selected>${esc(model)}</option>` : ''}</select></label>
                <div class="actions"><button type="button" class="small" data-ai="models">Load list of free models</button></div>
                <div class="actions"><button type="button" class="primary" data-ai="save">Save</button>
                    ${builtIn ? '<button type="button" data-ai="back">Back</button>' : hasKey ? '<button type="button" data-ai="back">Back</button><button type="button" class="danger" data-ai="remove">Remove key</button>' : '<button type="button" data-ai="cancel">Cancel</button>'}</div>
                <p class="form-status" role="status"></p>`;
            const st = $('.form-status', panel);
            $('[data-ai="models"]', panel).onclick = async () => {
                st.textContent = 'Loading free models…';
                try {
                    const list = await aiFreeModels();
                    const sel = $('.ai-model', panel);
                    const cur = sel.value;
                    sel.innerHTML = `<option value="${esc(OR.auto)}">Automatic (picks a working free model)</option>` +
                        list.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
                    sel.value = [...sel.options].some(o => o.value === cur) ? cur : OR.auto;
                    st.textContent = `${list.length} free models found.`;
                } catch { st.textContent = "Couldn't load the list. Automatic still works."; }
            };
            $('[data-ai="save"]', panel).onclick = () => {
                const k = builtIn ? '' : $('.ai-key', panel).value.trim();
                if (k && !/^sk-or-/i.test(k)) { st.textContent = 'That does not look like an OpenRouter key. It should start with sk-or-'; return; }
                if (k) store.set(OR.keyK, k);
                if (!orKey()) { st.textContent = 'Paste your OpenRouter key first.'; return; }
                store.set(OR.modelK, $('.ai-model', panel).value);
                aiMain();
            };
            const back = $('[data-ai="back"]', panel); if (back) back.onclick = aiMain;
            const cancel = $('[data-ai="cancel"]', panel); if (cancel) cancel.onclick = aiClose;
            const rem = $('[data-ai="remove"]', panel);
            if (rem) rem.onclick = () => { store.del(OR.keyK); store.del(OR.modelK); aiSettings(true); };
            const keyBox = $('.ai-key', panel);
            if (keyBox) keyBox.focus();
        }

        function aiMain() {
            const hasSel = !!saved && !saved.collapsed;
            panel.innerHTML = `<strong>✨ AI write</strong>
                <label>What should it do?<select class="ai-mode">${Object.entries(AI_MODES).map(([k, m]) => `<option value="${k}">${m.label}</option>`).join('')}</select></label>
                <label><span class="ai-ins-label">Tell it what you want</span><textarea class="ai-text" rows="3"></textarea></label>
                <p class="hint ai-sel-hint"></p>
                <div class="actions"><button type="button" class="primary" data-ai="go">Write it</button>
                    <button type="button" data-ai="settings">Key &amp; model</button><button type="button" data-ai="cancel">Cancel</button></div>
                <div class="ai-result-box" hidden>
                    <div class="field-label">Here's what it wrote. Nothing is changed until you press Use this.</div>
                    <div class="ai-result post-body"></div>
                    <div class="actions"><button type="button" class="primary" data-ai="use">Use this</button>
                        <button type="button" data-ai="again">Try again</button><button type="button" data-ai="discard">Discard</button></div>
                </div>
                <p class="form-status" role="status"></p>
                <p class="hint">AI can get things wrong, so read it before you save. Free models may keep what you send, so don't include anything private.</p>`;
            const modeSel = $('.ai-mode', panel), text = $('.ai-text', panel), st = $('.form-status', panel), selHint = $('.ai-sel-hint', panel);
            const box = $('.ai-result-box', panel), resEl = $('.ai-result', panel);
            let result = '';
            modeSel.value = hasSel ? 'rewrite' : 'write';
            const syncMode = () => {
                const m = AI_MODES[modeSel.value];
                text.placeholder = m.ph || '';
                text.closest('label').hidden = !m.ph;
                $('.ai-ins-label', panel).textContent = m.needsText ? 'Tell it what you want' : 'Extra instructions (optional)';
                const sel = saved && !saved.collapsed;
                selHint.textContent = m.needsSel ? (sel ? `${saved.toString().length} characters selected.` : 'First select the text you want changed in the editor, then press ✨ AI write again.') : '';
                $('[data-ai="go"]', panel).disabled = !!(m.needsSel && !sel);
            };
            modeSel.onchange = syncMode;
            syncMode();

            const generate = async () => {
                saveRange();
                const mode = modeSel.value, m = AI_MODES[mode], instr = text.value.trim();
                const sel = saved && !saved.collapsed;
                if (m.needsSel && !sel) { syncMode(); return; }
                if (m.needsText && !instr) { st.textContent = 'Say what you want written first.'; text.focus(); return; }
                let selHTML = '', before = '';
                if (sel) { const d = document.createElement('div'); d.appendChild(saved.cloneContents()); selHTML = tidyHTML(d.innerHTML).slice(0, 6000); }
                if (m.needsBefore) {
                    const r = document.createRange();
                    r.selectNodeContents(visual); r.setEnd(saved.startContainer, saved.startOffset);
                    before = r.toString().slice(-1500).trim();
                    if (!before) { st.textContent = 'Write a little in the editor first, so it has something to continue from.'; return; }
                }
                if (aiAbort) aiAbort.abort();
                aiAbort = new AbortController();
                const myAbort = aiAbort;
                const goBtn = $('[data-ai="go"]', panel);
                goBtn.disabled = true; box.hidden = true;
                st.textContent = 'Writing… this can take up to half a minute.';
                const timer = setTimeout(() => myAbort.abort(), 60000);
                try {
                    const out = await aiGenerate(aiPrompt(mode, instr, label, selHTML, before), myAbort.signal);
                    result = out.html;
                    resEl.innerHTML = sanitize(result);
                    box.hidden = false;
                    st.textContent = 'Written by ' + out.model + '.';
                } catch (e) {
                    st.textContent = e && e.name === 'AbortError' ? (myAbort.signal.aborted && aiAbort === myAbort ? 'That took too long. Try again.' : 'Stopped.') : e.message;
                } finally {
                    clearTimeout(timer);
                    goBtn.disabled = false;
                    syncMode();
                }
            };
            $('[data-ai="go"]', panel).onclick = generate;
            $('[data-ai="again"]', panel).onclick = generate;
            $('[data-ai="discard"]', panel).onclick = () => { box.hidden = true; result = ''; st.textContent = ''; };
            $('[data-ai="settings"]', panel).onclick = () => aiSettings(false);
            $('[data-ai="cancel"]', panel).onclick = aiClose;
            $('[data-ai="use"]', panel).onclick = () => {
                if (!result) return;
                let html = result;
                // replacing part of a sentence: drop the wrapping paragraph so the text stays inline
                if (saved && !saved.collapsed) {
                    const t = document.createElement('template'); t.innerHTML = html;
                    if (t.content.children.length === 1 && t.content.firstElementChild.tagName === 'P' && t.content.childNodes.length === 1) html = t.content.firstElementChild.innerHTML;
                }
                aiClose();
                insertHTMLAtCaret(html);
                saveRange();
            };
            (text.closest('label').hidden ? $('[data-ai="go"]', panel) : text).focus();
        }

        /* ---- toolbar wiring ---- */
        $$('[data-cmd]', el).forEach(b => { b.onclick = () => run(b.dataset.cmd); });
        $('[data-act="link"]', el).onclick = openLinkPanel;
        $('[data-act="unlink"]', el).onclick = unlink;
        $('[data-act="image"]', el).onclick = openImagePanel;
        $('[data-act="video"]', el).onclick = openVideoPanel;
        $('[data-act="button"]', el).onclick = openButtonPanel;
        $('[data-act="ai"]', el).onclick = openAIPanel;
        $('[data-act="clear"]', el).onclick = () => { run('removeFormat'); setBlock('p'); };
        $('.rte-style', el).onchange = e => setBlock(e.target.value);
        $('.rte-insert', el).onchange = e => {
            const v = e.target.value;
            e.target.value = '';
            if (v === 'hr') insertHTMLAtCaret('<hr>');
            else if (v === 'age') insertHTMLAtCaret('{age}');
            else if (v === 'contact') insertHTMLAtCaret('<p>[contact-form]</p>');
            else if (v === 'feedback') insertHTMLAtCaret('<p>[feedback-form]</p>');
        };
        visual.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openLinkPanel(); } });
        // pasting from Word / web pages: keep links and basic formatting, drop the fonts and colours
        visual.addEventListener('paste', e => {
            const cd = e.clipboardData;
            if (!cd) return;
            const html = cd.getData('text/html'), text = cd.getData('text/plain');
            const files = [...(cd.files || [])].filter(f => /^image\//.test(f.type));
            if (files.length) { e.preventDefault(); addImageFiles(files); return; }   // screenshot paste
            if (!html && ytId(text) && text.trim().split(/\s/).length === 1) { e.preventDefault(); insertHTMLAtCaret(videoHTML(ytId(text))); return; }  // a lone YouTube link becomes a player
            e.preventDefault();
            if (html) {
                const t = document.createElement('template');
                t.innerHTML = sanitize(html);
                t.content.querySelectorAll('*').forEach(n => { ['class', 'id', 'style', 'face', 'size', 'color'].forEach(a => n.removeAttribute(a)); });
                t.content.querySelectorAll('span,font,meta').forEach(n => n.replaceWith(...n.childNodes));
                insertHTMLAtCaret(t.innerHTML);
            } else insertHTMLAtCaret(esc(text).replace(/\n/g, '<br>'));
        });

        visual.addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
        visual.addEventListener('drop', e => {
            const fs = [...(e.dataTransfer.files || [])].filter(f => /^image\//.test(f.type));
            if (fs.length) { e.preventDefault(); visual.focus(); addImageFiles(fs); }
        });

        /* ---- the two tabs ---- */
        const getVisualHTML = () => tidyHTML(visual.innerHTML);
        function setMode(next) {
            if (next === mode) return;
            if (next === 'code') {
                code.value = prettyHTML(getVisualHTML());
                panel.hidden = true; panel.innerHTML = '';
                visual.hidden = true; code.hidden = false;
            } else {
                visual.innerHTML = sanitize(code.value);
                visual.hidden = false; code.hidden = true;
                saved = null;
            }
            mode = next;
            $$('button,select', bar).forEach(c => { c.disabled = next === 'code'; });
            $$('.rte-tab', el).forEach(t => { const on = t.dataset.mode === next; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
            hint.innerHTML = HINTS[next];
        }
        $$('.rte-tab', el).forEach(t => { t.onclick = () => setMode(t.dataset.mode); });

        return {
            el, pending,
            getHTML: () => (mode === 'code' ? code.value : getVisualHTML()),
            setMode,
            focus: () => (mode === 'code' ? code : visual).focus()
        };
    }

    async function openPostEditor(post) {
        try { await adminRefresh(); } catch (e) { toast('Could not load the latest posts: ' + e.message, true); return; }
        const existing = post && state.posts.find(p => p.slug === post.slug);
        const isNew = !existing;
        const p = existing || { title: '', slug: '', date: todayISO(), categories: [], body: '' };
        const m = modal(isNew ? 'New post' : 'Edit post', `
            <label>Title<input id="pe-title" value="${esc(p.title)}"></label>
            <div class="row">
                <label>Date<input type="date" id="pe-date" value="${esc(String(p.date).slice(0, 10))}"></label>
                <label>Tags (comma separated)<input id="pe-cats" value="${esc((p.categories || []).join(', '))}" autocomplete="off"></label>
            </div>
            <div class="tag-help"><div class="hint">Tags already used (click to add or remove):</div><div id="pe-tagpick" class="tag-bar"></div><p class="hint tag-warn" id="pe-tagwarn" role="status"></p></div>
            ${subsOn() ? `<label class="check" id="pe-notify-row"><input type="checkbox" id="pe-notify" ${isNew || p.draft ? 'checked' : ''}> Email subscribers about this post when I save (default: only for new posts, not edits)</label>` : ''}
            <label class="check"><input type="checkbox" id="pe-draft" ${p.draft ? 'checked' : ''}> Draft (hidden from visitors; only you can see it. You can still link to it from Updates)</label>
            <label>Address (post.html?p=…)<input id="pe-slug" value="${esc(p.slug)}" ${isNew ? '' : 'readonly'}></label>
            <div class="field"><div class="field-label">Post text</div><div id="pe-rich"></div></div>
            <div class="actions"><button class="primary" id="pe-save" type="button">Save post</button><button data-close type="button">Cancel</button></div>
            <p class="form-status" id="pe-status"></p>`);
        const root = m.el;
        const rich = richEditor(p.body, { label: 'Post text' });
        $('#pe-rich', root).appendChild(rich.el);
        const known = tagIndex(state.posts.filter(x => x.slug !== p.slug));
        const catsEl = $('#pe-cats', root);
        const drawTagHelp = () => {
            const typed = parseTags(catsEl.value), tk = new Set(typed.map(tagKey));
            $('#pe-tagpick', root).innerHTML = known.length ? known.map(t => `<button type="button" class="chip${tk.has(t.key) ? ' active' : ''}" data-tag="${esc(t.name)}">${esc(t.name)} <small>${t.count}</small></button>`).join('') : '<span class="hint">none yet</span>';
            const msgs = [];
            typed.forEach(t => {
                const r = similarTags(t, known);
                if (r.exact && r.exact.name !== t) msgs.push(`“${esc(t)}” will be saved as “${esc(r.exact.name)}” (existing tag).`);
                else if (r.near.length) msgs.push(`“${esc(t)}” looks like ${r.near.map(n => `“${esc(n.name)}”`).join(' / ')}. Same thing? Click it above instead.`);
            });
            $('#pe-tagwarn', root).innerHTML = msgs.join('<br>');
        };
        $('#pe-tagpick', root).onclick = e => {
            const b = e.target.closest('[data-tag]'); if (!b) return;
            const cur = parseTags(catsEl.value), k = tagKey(b.dataset.tag);
            catsEl.value = (cur.some(t => tagKey(t) === k) ? cur.filter(t => tagKey(t) !== k) : [...cur, b.dataset.tag]).join(', ');
            drawTagHelp();
        };
        catsEl.addEventListener('input', drawTagHelp);
        drawTagHelp();
        let slugTouched = !isNew;
        $('#pe-slug', root).addEventListener('input', () => { slugTouched = true; });
        $('#pe-title', root).addEventListener('input', e => { if (!slugTouched) $('#pe-slug', root).value = slugify(e.target.value); });

        $('#pe-save', root).onclick = async () => {
            const status = $('#pe-status', root), btn = $('#pe-save', root);
            const title = $('#pe-title', root).value.trim();
            const slug = slugify($('#pe-slug', root).value || title);
            const date = $('#pe-date', root).value || todayISO().slice(0, 10);
            if (!title) { status.textContent = 'Give the post a title.'; return; }
            if (isNew && state.posts.some(x => x.slug === slug)) { status.textContent = 'A post with that address already exists. Change the address.'; return; }
            const canon = [];
            parseTags(catsEl.value).forEach(t => {
                const hit = known.find(e => e.key === tagKey(t)), name = hit ? hit.name : t;
                if (!canon.some(c => tagKey(c) === tagKey(name))) canon.push(name);
            });
            const timePart = String(p.date).includes('T') ? String(p.date).slice(11) : todayISO().slice(11);
            const next = {
                slug, title, date: `${date}T${timePart}`,
                categories: canon,
                body: rich.getHTML()
            };
            if ($('#pe-draft', root).checked) next.draft = true;
            btn.disabled = true; status.textContent = 'Saving to GitHub…';
            try {
                next.body = await uploadImages(next.body, rich, t => { status.textContent = t; });
                status.textContent = 'Saving to GitHub…';
                const data = await mutate('posts.json', d => {
                    d.posts = d.posts || [];
                    const i = d.posts.findIndex(x => x.slug === slug);
                    if (i >= 0) d.posts[i] = next; else d.posts.push(next);
                }, `Admin: ${isNew ? 'add' : 'edit'} post "${title}"`);
                state.posts = sortPosts(data.posts);
                m.close();
                toast(SAVED_MSG);
                const nb = $('#pe-notify', root);
                if (nb && nb.checked && !next.draft) {
                    const link = `${siteBase()}post.html?p=${encodeURIComponent(next.slug)}`;
                    const teaser = stripTags(next.body).replace(/\s+/g, ' ').trim().slice(0, 200);
                    notifySubscribers(`New post: ${next.title}`, `<p><b>New post: ${esc(next.title)}</b></p>${teaser ? `<p>${esc(teaser)}${teaser.length >= 200 ? '…' : ''}</p>` : ''}<p><a href="${esc(link)}">Read it here</a></p>`);
                }
                refreshView();
            } catch (e) { status.textContent = e.message; btn.disabled = false; }
        };
    }

    async function deletePost(slug, title) {
        if (!confirm(`Delete "${title}" for everyone? This can't be undone from the site.`)) return false;
        try {
            const data = await mutate('posts.json', d => { d.posts = (d.posts || []).filter(x => x.slug !== slug); }, `Admin: delete post "${title}"`);
            state.posts = sortPosts(data.posts);
            toast('Deleted. ' + SAVED_MSG);
            refreshView();
            return true;
        } catch (e) { toast(e.message, true); return false; }
    }

    const SITE_FIELDS = [
        ['siteName', 'Site name (top bar)', 'input'],
        ['birthday', 'Birthday (used for {age})', 'date'],
        ['bio', 'Typing line on the home page ({age} = your age)', 'input'],
        ['about', 'About me page', 'rich'],
        ['projects', 'Projects page', 'rich'],
        ['feedbackIntro', 'Feedback page intro', 'rich'],
        ['contactIntro', 'Contact page intro', 'rich'],
        ['footer', 'Footer text', 'input']
    ];
    // only = a single field name (the "Edit this page" buttons); otherwise every field
    async function openSiteEditor(only) {
        try { await adminRefresh(); } catch (e) { toast('Could not load the latest text: ' + e.message, true); return; }
        const c = state.content;
        const fields = only ? SITE_FIELDS.filter(f => f[0] === only) : SITE_FIELDS;
        const m = modal(only && fields[0] ? 'Edit: ' + fields[0][1] : 'Edit site text', `
            ${fields.map(([k, label, kind]) => kind === 'rich'
                ? `<div class="field"><div class="field-label">${label}</div><div data-rich="${k}"></div></div>`
                : `<label>${label}<input ${kind === 'date' ? 'type="date" ' : ''}data-field="${k}" value="${esc(c[k])}"></label>`).join('')}
            <div class="actions"><button class="primary" id="se-save" type="button">Save text</button><button data-close type="button">Cancel</button></div>
            <p class="form-status" id="se-status"></p>`);
        const editors = {};
        fields.filter(f => f[2] === 'rich').forEach(([k, label]) => {
            editors[k] = richEditor(c[k], { label });
            editors[k].el.dataset.field = k;
            $(`[data-rich="${k}"]`, m.el).appendChild(editors[k].el);
        });
        const first = Object.values(editors)[0];
        if (first) first.focus(); else { const i = $('input[data-field]', m.el); if (i) i.focus(); }
        $('#se-save', m.el).onclick = async () => {
            const status = $('#se-status', m.el), btn = $('#se-save', m.el);
            const vals = {};
            $$('input[data-field]', m.el).forEach(el => { vals[el.dataset.field] = el.value; });
            Object.keys(editors).forEach(k => { vals[k] = editors[k].getHTML(); });
            btn.disabled = true; status.textContent = 'Saving to GitHub…';
            try {
                const data = await mutate('content.json', d => Object.assign(d, vals), 'Admin: edit site text');
                state.content = { ...DEFAULT_CONTENT, ...data };
                m.close();
                renderAll();
                toast(SAVED_MSG);
            } catch (e) { status.textContent = e.message; btn.disabled = false; }
        };
    }

    function refreshView() {
        if (PAGE === 'home') {
            const s = $('#post-search');
            filterPosts(s && s.value.toLowerCase().trim() !== 'admin' ? s.value.toLowerCase().trim() : '');
            if (!$('#admin-panel').hidden) renderAdminPanel();
        } else if (PAGE === 'post') renderPost();
        else if (PAGES[PAGE]) renderPage();
    }

    function renderAdminPanel() {
        const el = $('#admin-panel');
        if (!isAdmin()) {
            el.innerHTML = `<h3>_ADMIN_LOGIN</h3>
                <p class="hint">To edit the site for everyone, paste a GitHub fine-grained access token limited to the
                <b>${REPO.repo}</b> repository with <b>Contents: Read and write</b>
                (<a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">create one</a>).
                It is stored only in this browser. Without it nothing can be changed.</p>
                <input type="password" id="ap-token" placeholder="github_pat_…" autocomplete="off">
                <div class="actions"><button class="primary" id="ap-connect" type="button">Connect</button></div>
                <p class="form-status" id="ap-status"></p>`;
            $('#ap-connect').onclick = async () => {
                const t = $('#ap-token').value.trim(), st = $('#ap-status');
                if (!t) { st.textContent = 'Paste your token first.'; return; }
                st.textContent = 'Checking…';
                try {
                    const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + t } });
                    const j = await r.json();
                    if (!r.ok) throw new Error(j.message || 'HTTP ' + r.status);
                    if (!j.permissions || !j.permissions.push) throw new Error('That token can read the repo but not write to it. Give it Contents: Read and write.');
                    store.set(TOKEN_KEY, t);
                    await adminRefresh();
                    renderAdminPanel();
                    refreshView();
                    toast('Connected.');
                } catch (e) { st.textContent = e.message; }
            };
            return;
        }
        el.innerHTML = `<h3>_ADMIN_ACCESS_GRANTED</h3>
            <div class="actions">
                <button class="primary" id="ap-new" type="button">New post</button>
                <button id="ap-site" type="button">Edit site text</button>
                <button id="ap-upd" type="button">Updates &amp; timers</button>
                <button id="ap-reload" type="button">Reload from GitHub</button>
                <button class="danger" id="ap-logout" type="button">Log out</button>
            </div>
            <div id="ap-visits" class="visits-card"></div>
            <ul class="admin-list">${state.posts.map(p => `<li><span>${esc(p.title)}${p.draft ? ' <span class="badge-draft">DRAFT</span>' : ''} <small>(${fmtDate(p.date)})</small> <small class="views" data-views="${esc(p.slug)}"></small></span>
                <span><button class="small" data-edit="${esc(p.slug)}" type="button">Edit</button>
                <button class="small danger" data-del="${esc(p.slug)}" type="button">Delete</button></span></li>`).join('')}</ul>
            <p class="hint">Changes are saved to GitHub and show for everyone after the site rebuilds (about a minute).</p>`;
        $('#ap-new').onclick = () => openPostEditor(null);
        $('#ap-upd').onclick = () => { location.href = 'updates.html'; };
        fillAdminStats(el);
        $('#ap-site').onclick = () => openSiteEditor();
        $('#ap-reload').onclick = async () => {
            try { await adminRefresh(); refreshView(); renderAdminPanel(); toast('Reloaded.'); } catch (e) { toast(e.message, true); }
        };
        $('#ap-logout').onclick = () => {
            store.del(TOKEN_KEY); store.del(OR.keyK); store.del(OR.modelK);
            const sb = $('#post-search');
            if (sb) sb.value = '';                 // "admin" no longer sits in the search box
            el.hidden = true; el.innerHTML = '';
            filterPosts('');                       // drafts disappear again
            drawBanner();
            toast('Logged out.');
        };
        $$('[data-edit]', el).forEach(b => b.onclick = () => openPostEditor(state.posts.find(p => p.slug === b.dataset.edit)));
        $$('[data-del]', el).forEach(b => b.onclick = () => deletePost(b.dataset.del, (state.posts.find(p => p.slug === b.dataset.del) || {}).title));
    }

    /* ---------- boot ---------- */
    // (re)draw the whole page from the current state, keeping the admin panel open if it was
    function renderAll() {
        const panel = $('#admin-panel');
        const panelOpen = PAGE === 'home' && panel && !panel.hidden;
        renderShell();
        if (PAGE === 'home') renderHome();
        else if (PAGE === 'post') renderPost();
        else if (PAGES[PAGE]) renderPage();
        drawSubscribe($('#subscribe-area'));
        showFooterViews();
        if (panelOpen) { $('#post-search').value = 'admin'; $('#admin-panel').hidden = false; renderAdminPanel(); }
    }

    async function main() {
        applyTheme();
        startMatrix();
        await loadPublic();
        // Admins read straight from GitHub so they see their own edits at once,
        // instead of the public copy, which lags behind by about a minute.
        if (isAdmin()) { try { await adminRefresh(); } catch { /* fall back to the public copy */ } }
        renderAll();
        trackPageview();
    }
    main();
})();
