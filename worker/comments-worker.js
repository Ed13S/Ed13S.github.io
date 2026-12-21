// Cloudflare Worker for the site. It does three jobs:
//   POST /           anyone posts (or replies to) a comment -> saved into comments.json in the repo
//   POST /subscribe  anyone joins the email list (Buttondown sends the confirmation email)
//   POST /notify     ONLY YOU (checked with your GitHub login) emails the list about a new post / update
// Secrets live in Cloudflare, never in the website.
// Settings (Worker -> Settings -> Variables and Secrets):
//   GITHUB_TOKEN (secret), BUTTONDOWN_API_KEY (secret, only for email), REPO = Ed13S/Ed13S.github.io, ALLOWED_ORIGIN = https://ed13s.github.io
export default {
  async fetch(req, env) {
    const origin = (env.ALLOWED_ORIGIN || 'https://ed13s.github.io').trim();
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', Vary: 'Origin' };
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
    if (req.headers.get('Origin') !== origin) return reply({ error: 'Not allowed' }, 403);
    const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    let b;
    try { b = await req.json(); } catch { return reply({ error: 'Bad request' }, 400); }
    if (path === '/subscribe') return subscribe(b, env, reply);
    if (path === '/notify') return notify(b, req, env, reply);
    return comment(b, env, reply);
  }
};

const BD = 'https://api.buttondown.com/v1';

async function subscribe(b, env, reply) {
  if (b.website) return reply({ ok: true });                                  // honeypot
  const email = String(b.email || '').trim().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'That email address doesn\'t look right.' }, 400);
  if (!env.BUTTONDOWN_API_KEY) return reply({ error: 'Email sign-up isn\'t set up yet.' }, 503);
  const r = await fetch(`${BD}/subscribers`, { method: 'POST',
    headers: { Authorization: `Token ${env.BUTTONDOWN_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email_address: email }) });
  if (r.ok) return reply({ ok: true });
  const j = await r.json().catch(() => ({}));
  const code = JSON.stringify(j);
  if (/already_exists|subscriber_already/.test(code)) return reply({ ok: true });   // don't reveal who is subscribed
  if (/not_accepting/.test(code)) return reply({ error: 'Sign-ups are closed right now.' }, 503);
  return reply({ error: 'Could not subscribe. Please try again later.' }, 502);
}

async function notify(b, req, env, reply) {
  // only someone who can write to the repo (you, logged in as admin) may email the list
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer .{10,}/.test(auth)) return reply({ error: 'Not allowed' }, 403);
  const who = await fetch(`https://api.github.com/repos/${env.REPO}`, { headers: { Authorization: auth, 'User-Agent': 'site-worker', Accept: 'application/vnd.github+json' } });
  const info = who.ok ? await who.json() : null;
  if (!info || !info.permissions || !info.permissions.push) return reply({ error: 'Not allowed' }, 403);
  if (!env.BUTTONDOWN_API_KEY) return reply({ error: 'Email sending isn\'t set up yet.' }, 503);
  const subject = String(b.subject || '').trim().slice(0, 150);
  const html = String(b.html || '').trim().slice(0, 8000);
  if (!subject || !html) return reply({ error: 'Missing subject or text.' }, 400);
  const r = await fetch(`${BD}/emails`, { method: 'POST',
    headers: { Authorization: `Token ${env.BUTTONDOWN_API_KEY}`, 'Content-Type': 'application/json', 'X-Buttondown-Live-Dangerously': 'true' },
    body: JSON.stringify({ subject, body: html, status: 'about_to_send' }) });
  if (r.ok) return reply({ ok: true });
  const j = await r.json().catch(() => ({}));
  return reply({ error: 'Buttondown refused it: ' + (j.detail || j.code || r.status) }, 502);
}

async function comment(b, env, reply) {
  if (b.website) return reply({ ok: true });                       // honeypot: bots fill this in
  const slug = String(b.slug || '');
  const text = String(b.text || '').trim().slice(0, 1500);
  const name = String(b.name || '').trim().slice(0, 60);
  const parentIn = String(b.parent || '');
  if (!/^[\w-]{1,120}$/.test(slug) || !text) return reply({ error: 'Write a comment first.' }, 400);
  if (parentIn && !/^[\w-]{1,40}$/.test(parentIn)) return reply({ error: 'Bad request' }, 400);

  const api = `https://api.github.com/repos/${env.REPO}/contents/comments.json`;
  const H = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'comments-worker', Accept: 'application/vnd.github+json' };
  const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));
  const enc = s => { let bin = ''; new TextEncoder().encode(s).forEach(x => { bin += String.fromCharCode(x); }); return btoa(bin); };

  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${api}?ref=main`, { headers: H });
    let data = { comments: [] }, sha;
    if (r.status === 200) { const j = await r.json(); sha = j.sha; data = JSON.parse(dec(j.content)); }
    else if (r.status !== 404) return reply({ error: 'Could not save the comment.' }, 502);
    data.comments = Array.isArray(data.comments) ? data.comments : [];
    if (data.comments.length >= 2000) return reply({ error: 'Comments are full.' }, 429);
    if (data.comments.slice(-20).some(c => c.slug === slug && c.text === text)) return reply({ ok: true });
    // replies hang off the top-level comment (a reply to a reply goes to the same thread)
    let parent = '';
    if (parentIn) {
      const pc = data.comments.find(c => c.id === parentIn && c.slug === slug);
      if (!pc) return reply({ error: 'That comment no longer exists.' }, 400);
      parent = pc.parent || pc.id;
    }
    const comment = { id: crypto.randomUUID().slice(0, 8), slug, name, text, date: new Date().toISOString().slice(0, 10), ...(parent ? { parent } : {}) };
    data.comments.push(comment);
    const put = await fetch(api, { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Comment on ${slug}`, content: enc(JSON.stringify(data, null, 2) + '\n'), branch: 'main', ...(sha ? { sha } : {}) }) });
    if (put.ok) return reply({ ok: true, comment });
    if (put.status !== 409 && put.status !== 422) return reply({ error: 'Could not save the comment.' }, 502);
  }
  return reply({ error: 'Busy, please try again.' }, 503);
}
