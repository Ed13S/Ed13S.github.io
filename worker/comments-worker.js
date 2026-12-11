// Cloudflare Worker: lets anyone post a comment without logging in.
// It adds the comment to comments.json in your repo using a GitHub token that only lives
// inside Cloudflare (as the secret GITHUB_TOKEN), never in the website.
// Settings (Worker -> Settings -> Variables):  REPO = Ed13S/Ed13S.github.io   ALLOWED_ORIGIN = https://ed13s.github.io
export default {
  async fetch(req, env) {
    const origin = env.ALLOWED_ORIGIN || 'https://ed13s.github.io';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
    if (req.headers.get('Origin') !== origin) return reply({ error: 'Not allowed' }, 403);

    let b;
    try { b = await req.json(); } catch { return reply({ error: 'Bad request' }, 400); }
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
      const dupe = data.comments.slice(-20).some(c => c.slug === slug && c.text === text);
      if (dupe) return reply({ ok: true });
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
};
