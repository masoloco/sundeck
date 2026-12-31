// Thin Spotify Web API client: auth header, one retry on 401, polite waiting on 429.
const BASE = "https://api.spotify.com/v1";

export class ApiError extends Error {
  constructor(status, reason, message) {
    super(message || `Spotify request failed (${status})`);
    this.name = "ApiError"; this.status = status; this.reason = reason;
  }
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export function createApi({ auth, fetch, sleep = wait, longestWait = 10 }) {
  async function request(path, { method = "GET", query, body } = {}) {
    const url = new URL(path.startsWith("https://") ? path : BASE + path);
    for (const [key, value] of Object.entries(query || {})) if (value != null) url.searchParams.set(key, value);
    let force = false, waited = false;
    for (;;) {
      const response = await fetch(url.href, {
        method,
        headers: { Authorization: `Bearer ${await auth.token({ force })}`, ...(body && { "Content-Type": "application/json" }) },
        body: body && JSON.stringify(body),
      });
      if (response.status === 401 && !force) { force = true; continue; }
      if (response.status === 429 && !waited) {
        const seconds = Number(response.headers.get("Retry-After")) || 1;
        if (seconds <= longestWait) { waited = true; await sleep(seconds * 1000); continue; }
      }
      const text = await response.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch {} // some player calls answer with non-JSON text
      if (!response.ok) throw new ApiError(response.status, json?.error?.reason, json?.error?.message);
      return json;
    }
  }
  return {
    request,
    get: (path, query) => request(path, { query }),
    put: (path, query, body) => request(path, { method: "PUT", query, body }),
    post: (path, query, body) => request(path, { method: "POST", query, body }),
    delete: (path, query) => request(path, { method: "DELETE", query }),
  };
}
