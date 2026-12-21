# Comments that anyone can post (no login)

A static site can't save a visitor's comment by itself, so this tiny free Cloudflare Worker does it.
It adds the comment to `comments.json` in this repo. Deleting a comment works as before: log in as admin on the site and press Delete.

## One-time setup (about 10 minutes, free)
1. Sign up at https://dash.cloudflare.com (free plan). Go to **Workers & Pages → Create → Create Worker**, name it e.g. `eddie-comments`, press **Deploy**, then **Edit code**.
2. Delete the sample code, paste in everything from `comments-worker.js`, press **Deploy**.
3. Make a GitHub token for the worker only: GitHub → Settings → Developer settings → Fine-grained tokens → Generate. Repository access: **only `Ed13S.github.io`**. Permissions: **Contents: Read and write**. Copy it.
4. In the Worker: **Settings → Variables and Secrets**. Add a **Secret** named `GITHUB_TOKEN` (paste the token). Add two plain variables: `REPO` = `Ed13S/Ed13S.github.io` and `ALLOWED_ORIGIN` = `https://ed13s.github.io`. Deploy.
5. Copy the worker's address (like `https://eddie-comments.YOURNAME.workers.dev`).
6. On the site: type `admin` in the search box → **Set up visitor counting** → paste it into **Comments server address** → tick **Allow comments on posts** → Save.

The token stays inside Cloudflare. The website never contains it.

## Email subscribers (optional)
Visitors can subscribe on the home and Updates pages. You email them automatically when you save a **new post** or a **new update**
(a tick box in the editor, ticked for new posts and off for edits). Buttondown (free for up to 100 subscribers) sends the emails,
handles the confirmation email and the unsubscribe link.

1. Sign up at https://buttondown.com and choose your newsletter name.
2. In Buttondown go to **Settings → Programming → API** and copy your API key. Don't paste it into any chat.
3. In your Cloudflare Worker: **Settings → Variables and Secrets → Add → Secret**, name `BUTTONDOWN_API_KEY`, paste the key, then **Deploy**.
4. Paste the new `comments-worker.js` into the Worker (**Edit code**) and **Deploy**.
5. On the site: log in as admin → **Set up visitor counting** → tick **Show the "email me when you post" box** → Save.
