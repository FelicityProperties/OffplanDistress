// The film's encoded clips (public/film/<id>/), as tools/film/prepare.sh listed them in src/data/film.json. The list is
// read when the page is built.
import data from "@/data/film.json";

export type FilmImage = { webp: string; avif?: string };
export type FilmVariant = { video: string; width: number; height: number; bytes: number; first: FilmImage; last: FilmImage };
export type FilmClip = { fps: number; frames: number; duration: number; wide: FilmVariant; tall: FilmVariant };
type Clips = { version: number; clips: Record<string, FilmClip | undefined> };

const CLIPS = data as unknown as Clips;

/** The clip of that name in src/data/film.json, or null. */
export function filmClip(id: string | undefined): FilmClip | null {
  return (id && CLIPS.clips[id]) || null;
}

/** Portrait screens get the tall (9:16) cut; the rest the wide one. The engine uses the same query. */
export const FILM_TALL = "(max-aspect-ratio: 3/4)";
