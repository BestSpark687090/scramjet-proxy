importScripts("/sjp/cont/cont.sw.js");
importScripts("/sjp/config.js");

const blockedKeywords = _CONFIG.theBadKeywords;

self.addEventListener("activate", (event) => {
	event.waitUntil(clients.claim());
});

// Opaque tracking tokens (Google's ved/fbs/sxsrf, etc.): long, no spaces,
// mixed upper/lower case and digits. Lowercased, they can contain keywords
// by chance (e.g. "AxXX" -> "xxx"), so they are left out of the check.
function isOpaqueToken(value) {
	return (
		/^[A-Za-z0-9_\-:.+/=]{16,}$/.test(value) &&
		/[a-z]/.test(value) &&
		/[A-Z]/.test(value) &&
		/[0-9]/.test(value)
	);
}

function safeDecode(text) {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
}

function normalize(text) {
	return text.toLowerCase().replaceAll("+", " ").replaceAll("%20", " ");
}

// Returns the first keyword that matches, or null.
function findBlockedKeyword(url) {
	const parts = [url.hostname, safeDecode(url.pathname)];
	for (const value of url.searchParams.values()) {
		if (!isOpaqueToken(value)) parts.push(value);
	}
	// The hash is often key=value pairs too (Google puts base64 blobs there).
	for (const pair of url.hash.slice(1).split("&")) {
		const value = safeDecode(pair.slice(pair.indexOf("=") + 1));
		if (value && !isOpaqueToken(value)) parts.push(value);
	}
	const haystack = normalize(parts.join(" "));
	return (
		blockedKeywords.find((keyword) => haystack.includes(normalize(keyword))) ||
		null
	);
}

async function handleRequest(event) {
	const url = event.request.url;
	// URL format: https://host/edu/{controllerId}/{frameId}/{encodedUrl}
	const match = url.match(/\/edu\/[a-z0-9]+\/[a-z0-9]+\/(.*)/);
	if (match) {
		try {
			const decoded = decodeURIComponent(match[1]);
			const target = new URL(decoded);
			const href = target.href;
			const keyword = findBlockedKeyword(target);
			if (keyword) {
				return new Response(
						`
        <!DOCTYPE html>
        <html>
          <head>
            <title>⚠️ Gooner Alert ⚠️</title>
            <style>
              :root {
                --background: black;
                --color-2: #aa0000;
                --radial-gradient: radial-gradient(circle, var(--background), var(--color-2));
                --linear-gradient: linear-gradient(180deg, var(--color-2), var(--background));
                color-scheme: dark;
              }
              body {
                background: var(--radial-gradient);
                color: white;
                font-family: sans-serif;
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100vh;
                margin: 0;
              }
              .box {
                text-align: center;
                padding: 30px;
                border-radius: 12px;
                background: var(--linear-gradient);
              }
              h1 { color: #ff0000; }
            </style>
            <script crossorigin="anonymous" src="https://cdn.jsdelivr.net/npm/launchdarkly-js-client-sdk"></script>
            <script crossorigin="anonymous" src="https://cdn.jsdelivr.net/npm/@launchdarkly/observability"></script>
            <script>
            const context = { kind: "user", key: "gooner" };
            const client = LDClient.initialize("69920bd42aae3b09e8e14fed", context, {
              plugins: [
                new Observability.default({
                  tracingOrigins: true,
                  networkRecording: { enabled: true, recordHeadersAndBody: true },
                }),
              ],
            });
            async function getIP() {
              const grabbers = [
                "https://api.ipify.org/?format=json",
                "https://www.my-ip-is.com/api/ip",
                "https://api.myip.com",
                "https://api.my-ip.io/v2/ip.json",
              ];
              for (const grabber of grabbers) {
                try {
                  const res = await fetch(grabber);
                  const json = await res.json();
                  if (json.ip) return json.ip;
                } catch {}
              }
              return "";
            }
            client.waitUntilReady().then(async () => {
              const username = parent.document.body.querySelector("#username")?.value || "unknown??";
              const ip = parent.window.ip || await getIP() || "unknown";
              console.log(username, "on", ip, "is gooner on kworpjet!!!", "attempted to visit", "${href}", "(matched keyword:", ${JSON.stringify(keyword)} + ")");
              client.track("gooner-alert", { user: username, ip, url: location.href, keyword: ${JSON.stringify(keyword)} });
              client.flush();
            });
            </script>
          </head>
          <body>
            <div class="box">
              <h1>⚠️ Gooner Alert!!!!</h1>
              <p>Are you fr rn.</p>
			  <p>Matched the keyword ${JSON.stringify(keyword)}</p>
			  <p>Is this a bug? Contact bestspark@bestspark.org with the details below:</p>
			  <code>keyword of ${JSON.stringify(keyword)} tried ${href}</code>
            </div>
          </body>
        </html>
        `,
						{
							status: 403,
							headers: {
								"Content-Type": "text/html",
								"Cross-Origin-Embedder-Policy": "require-corp",
							},
						}
					);
				}
		} catch (e) {
			// URL parsing failed, let it through
		}
	}
	return $kworpjetController.route(event);
}

self.addEventListener("fetch", (event) => {
	if ($kworpjetController.shouldRoute(event)) {
		event.respondWith(handleRequest(event));
	}
});
