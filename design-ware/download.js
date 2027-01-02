// Replaces the fallback button with direct links from the newest GitHub release.
(async () => {
    const box = document.getElementById('dl');
    try {
        const res = await fetch(`https://api.github.com/repos/${box.dataset.repo}/releases/latest`);
        if (!res.ok) return;
        const files = (await res.json()).assets.filter(a => /\.(dmg|exe|msi|AppImage|deb)$/i.test(a.name));
        if (!files.length) return;
        const label = n => /\.dmg$/i.test(n) ? (/universal/i.test(n) ? 'Mac' : /intel|x64/i.test(n) ? 'Mac (Intel)' : 'Mac (Apple Silicon)')
            : /\.(exe|msi)$/i.test(n) ? 'Windows' : 'Linux';
        const mine = /Win/.test(navigator.userAgent) ? 'Windows' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Linux';
        box.replaceChildren(...files.map(f => {
            const a = document.createElement('a'), l = label(f.name);
            a.className = 'btn';
            if (l.startsWith(mine) && !l.includes('Intel')) a.classList.add('main');
            a.href = f.browser_download_url;
            a.textContent = `Download for ${l}`;
            return a;
        }));
    } catch { /* keep the fallback button */ }
})();
