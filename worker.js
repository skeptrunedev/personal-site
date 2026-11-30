// Workers static assets ignore Range and answer every request with 200 and the whole file, but
// Safari and iOS only play video when byte ranges come back as 206 Partial Content. wrangler.jsonc
// runs this Worker first for video paths so it can answer ranges itself.
// https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
const serveMedia = async (request, env) => {
  const asset = await env.ASSETS.fetch(request);
  const range = request.headers.get("range");
  const ifRange = request.headers.get("if-range");
  const wantsRange =
    asset.status === 200 &&
    request.method === "GET" &&
    range &&
    (!ifRange || ifRange === asset.headers.get("etag"));

  if (!wantsRange) {
    const response = new Response(asset.body, asset);
    if (asset.ok) response.headers.set("Accept-Ranges", "bytes");
    return response;
  }

  const body = await asset.arrayBuffer();
  const size = body.byteLength;
  const headers = new Headers(asset.headers);
  headers.delete("content-length");
  headers.set("Accept-Ranges", "bytes");

  // One range per request; a multi-range or malformed header is allowed to get the whole file.
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match || (match[1] === "" && match[2] === "")) {
    return new Response(body, { status: 200, headers });
  }

  const [start, end] =
    match[1] === ""
      ? [Math.max(0, size - Number(match[2])), size - 1]
      : [Number(match[1]), Math.min(match[2] === "" ? size - 1 : Number(match[2]), size - 1)];

  if (start >= size || start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }

  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(body.slice(start, end + 1), { status: 206, headers });
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === "skeptrune.com") {
      url.hostname = "www.skeptrune.com";
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname.endsWith(".mp4")) {
      return serveMedia(request, env);
    }

    const redirects = {
      "/posts/git-worktrees-with-AI/": "/posts/git-worktrees-agents-and-tmux/",
      "/posts/making-sites-accessible-for-agents/":
        "/posts/use-the-accept-header-to-serve-markdown-instead-of-html-to-llms/",
      "/posts/how-i-built-call4me/": "/posts/stt-llm-tts-voice-stack-is-dead/",
      "/posts/how-i-built-call4me": "/posts/stt-llm-tts-voice-stack-is-dead/",
    };

    if (redirects[url.pathname]) {
      console.log(`Redirecting ${url.pathname} to ${redirects[url.pathname]}`);

      return Response.redirect(
        new URL(redirects[url.pathname], url.origin),
        301
      );
    }

    const acceptHeader = request.headers.get("accept") || "";

    const acceptTypes = acceptHeader.split(",");

    const plainIndex = acceptTypes.findIndex(
      (t) => t.includes("text/plain") || t.includes("text/markdown")
    );
    const htmlIndex = acceptTypes.findIndex((t) => t.includes("text/html"));
    const prefersMarkdown =
      plainIndex !== -1 && (htmlIndex === -1 || plainIndex < htmlIndex);

    const tryServeContent = async (format) => {
      let contentType;

      if (format === "markdown") {
        if (url.pathname == "" || url.pathname == "/") {
          const sitemapResponse = await env.ASSETS.fetch(
            new Request(new URL("/sitemap-0.xml", request.url))
          );
          if (sitemapResponse.ok) {
            const content = await sitemapResponse.text();
            return new Response(content, {
              headers: {
                "Content-Type": "application/xml; charset=utf-8",
                "Cache-Control": "public, max-age=3600",
              },
            });
          }
        }

        contentType = "text/plain; charset=utf-8";
        let distPath = `/markdown${url.pathname}`;

        if (!distPath.endsWith(".md") && !distPath.endsWith("/")) {
          distPath += "/index.md";
        } else if (distPath.endsWith("/")) {
          distPath += "index.md";
        }

        // Handle root path
        if (url.pathname === "/") {
          distPath = "/markdown/index.md";
        }

        try {
          const response = await env.ASSETS.fetch(
            new Request(new URL(distPath, request.url))
          );
          if (response.ok) {
            const content = await response.text();
            return new Response(content, {
              headers: {
                "Content-Type": contentType,
                "Cache-Control": "public, max-age=3600",
              },
            });
          }
        } catch (error) {
          console.error(`Error fetching HTML file from ${distPath}:`, error);
        }
      } else {
        contentType = "text/html; charset=utf-8";
        let distPath = `/html${url.pathname}`;

        if (!distPath.endsWith(".html") && !distPath.endsWith("/")) {
          distPath += "/index.html";
        } else if (distPath.endsWith("/")) {
          distPath += "index.html";
        }

        // Handle root path
        if (url.pathname === "/") {
          distPath = "/html/index.html";
        }

        try {
          const response = await env.ASSETS.fetch(
            new Request(new URL(distPath, request.url))
          );
          if (response.ok) {
            const content = await response.text();
            return new Response(content, {
              headers: {
                "Content-Type": contentType,
                "Cache-Control": "public, max-age=3600",
              },
            });
          }
        } catch (error) {
          console.error(`Error fetching HTML file from ${distPath}:`, error);
        }
      }

      return null;
    };

    // Private drafts are unlisted and must never be indexed or cached by shared caches.
    if (url.pathname.startsWith("/posts/private-")) {
      const response = await tryServeContent("html");
      if (response) {
        response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
        response.headers.set("Cache-Control", "private, no-store");
        return response;
      }
    } else if (prefersMarkdown) {
      const markdownResponse = await tryServeContent("markdown");
      if (markdownResponse) return markdownResponse;

      const htmlResponse = await tryServeContent("html");
      if (htmlResponse) return htmlResponse;
    } else {
      const htmlResponse = await tryServeContent("html");
      if (htmlResponse) return htmlResponse;

      const markdownResponse = await tryServeContent("markdown");
      if (markdownResponse) return markdownResponse;
    }

    return await env.ASSETS.fetch(
      new Request(new URL("/html/404.html", request.url))
    );
  },
};
