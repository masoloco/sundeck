// Reads and changes the listener's Spotify library, and turns Spotify's shapes into small plain ones.
const picture = (images, size) => {
  if (!images?.length) return null;
  const sorted = [...images].sort((a, b) => (a.width || 640) - (b.width || 640));
  return (sorted.find((image) => (image.width || 640) >= size) || sorted.at(-1)).url;
};
const art = (images) => ({ small: picture(images, 120), large: picture(images, 600) });
const names = (artists) => (artists || []).map((artist) => artist.name).filter(Boolean).join(", ");

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export const toTrack = (track) => track?.uri ? {
  kind: "track", id: track.id ?? null, uri: track.uri, title: track.name || "Untitled",
  artist: names(track.artists) || track.show?.name || "", album: track.album?.name || "",
  art: art(track.album?.images || track.images || track.show?.images), duration: track.duration_ms || 0,
  playable: track.is_playable !== false, link: track.external_urls?.spotify || null,
} : null;
export const toAlbum = (album) => album?.uri ? {
  kind: "album", id: album.id, uri: album.uri, title: album.name || "Untitled", artist: names(album.artists),
  art: art(album.images), count: album.total_tracks ?? null, year: album.release_date?.slice(0, 4) || "",
} : null;
export const toArtist = (artist) => artist?.uri ? {
  kind: "artist", id: artist.id, uri: artist.uri, title: artist.name || "Unknown artist", art: art(artist.images),
} : null;
export const toPlaylist = (list) => list?.uri ? {
  kind: "playlist", id: list.id, uri: list.uri, title: list.name || "Untitled playlist",
  owner: list.owner?.display_name || "", art: art(list.images), count: (list.items || list.tracks)?.total ?? null,
} : null;

export function createLibrary({ api }) {
  // Every list comes back as { items, total, next } where next() loads the following page, or is null.
  async function page(path, query, convert) {
    const json = await api.get(path, query);
    return {
      items: (json.items || []).map(convert).filter(Boolean),
      total: json.total ?? null,
      next: json.next ? () => page(json.next, null, convert) : null,
    };
  }
  return {
    playlists: () => page("/me/playlists", { limit: 50 }, toPlaylist),
    songs: () => page("/me/tracks", { limit: 50 }, (row) => toTrack(row?.track)),
    albums: () => page("/me/albums", { limit: 50 }, (row) => toAlbum(row?.album)),
    recent: () => page("/me/player/recently-played", { limit: 50 }, (row) => toTrack(row?.track)),
    playlistTracks: (id) => page(`/playlists/${encodeURIComponent(id)}/items`, { limit: 50 }, (row) => toTrack(row?.item || row?.track)),
    playlist: async (id) => toPlaylist(await api.get(`/playlists/${encodeURIComponent(id)}`)),
    album: async (id) => toAlbum(await api.get(`/albums/${encodeURIComponent(id)}`)),
    artist: async (id) => toArtist(await api.get(`/artists/${encodeURIComponent(id)}`)),
    artistAlbums: (id) => page(`/artists/${encodeURIComponent(id)}/albums`, { limit: 10, include_groups: "album,single" }, toAlbum),
    // Up to `most` songs from random places in the saved songs, already in random order.
    async wander(most = 100) {
      const at = (offset) => page("/me/tracks", { limit: 50, offset }, (row) => toTrack(row?.track));
      const first = await at(0);
      const pages = shuffled(Array.from({ length: Math.ceil((first.total || 0) / 50) }, (_, i) => i)).slice(0, Math.ceil(most / 50));
      const picked = await Promise.all(pages.map((n) => (n === 0 ? first : at(n * 50))));
      return shuffled(picked.flatMap((p) => p.items).filter((track) => track.playable)).slice(0, most);
    },
    albumTracks: (album) => page(`/albums/${encodeURIComponent(album.id)}/tracks`, { limit: 50 }, (row) => {
        const track = toTrack(row);
        return track && { ...track, art: album.art, album: album.title }; // album rows arrive without artwork
      }),
    async search(text) {
      const json = await api.get("/search", { q: text, type: "track,album,artist,playlist", limit: 10 }); // 10 is Spotify's maximum
      const list = (group, convert) => (json[group]?.items || []).map(convert).filter(Boolean);
      return { tracks: list("tracks", toTrack), albums: list("albums", toAlbum), artists: list("artists", toArtist), playlists: list("playlists", toPlaylist) };
    },
    async searchMore(text, group, offset) {
      const [type, convert] = { tracks: ["track", toTrack], albums: ["album", toAlbum], artists: ["artist", toArtist], playlists: ["playlist", toPlaylist] }[group];
      return ((await api.get("/search", { q: text, type, limit: 10, offset }))[group]?.items || []).map(convert).filter(Boolean);
    },
    isSaved: async (uri) => (await api.get("/me/library/contains", { uris: uri }))?.[0] === true,
    setSaved: (uri, saved) => saved ? api.put("/me/library", { uris: uri }) : api.delete("/me/library", { uris: uri }),
  };
}
