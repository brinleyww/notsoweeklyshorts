// The site's settings, and the first script to run. It is a file because the page's content security policy (index.html)
// runs no inline script.

// Must end with a slash. Also in the policy in index.html (the Worker's Better Editor mirror).
window.__nswsApiBase = "https://nsws-api.bringleyww.workers.dev/";
// Shared links always open this copy of the site, whichever one made them.
window.__nswsShareBase = "https://notweeklyshorts.github.io/";
// KLIPY app key for the chat's GIF search (partner.klipy.com). Empty = favourites only.
window.__nswsKlipyKey = "ty7PlqUSMfD8nlV71Pni88V4Ij91GWamejhvQkwLRJtGxnfTpeqAL0vfAZhElZCd";

// Missing when the network blocks cdn.jsdelivr.net.
window.DisableDevtool?.({
    ondevtoolopen: () => {
        document.body.innerHTML = "<h1 style='color:#fff;text-align:center;margin-top:20vh;font-family:sans-serif;'>Developer tools are disabled.</h1>";
    },
});
