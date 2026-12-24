/**
 * Musical note & chord transposer for ChordPro text
 */
import { cleanChordToken, isValidChord, NC_REGEX } from './chordproConverter.ts';

const NOTES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTES_FLAT  = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_TO_INDEX: Record<string, number> = {
  'C': 0, 'B#': 0,
  'C#': 1, 'Db': 1,
  'D': 2,
  'D#': 3, 'Eb': 3,
  'E': 4, 'Fb': 4,
  'F': 5, 'E#': 5,
  'F#': 6, 'Gb': 6,
  'G': 7,
  'G#': 8, 'Ab': 8,
  'A': 9,
  'A#': 10, 'Bb': 10,
  'B': 11, 'Cb': 11,
  'H': 11, // German H = B
  'Hb': 10,
};

// Be-Tonarten in Dur und Moll
const FLAT_KEYS = /^(?:F|Bb|Hb|Eb|Ab|Db|Gb|Cb|Dm|Gm|Cm|Fm|Bbm|Hbm|Ebm)$/;

/** Soll in ♭-Schreibweise ausgegeben werden? Die Tonart entscheidet, sonst vorhandene Be-Akkorde. */
export function detectPrefersFlats(chordProText: string): boolean {
  const key = chordProText.match(/^\{\s*(?:key|k)\s*:\s*([^}\s]+)/mi)?.[1];
  if (key) return FLAT_KEYS.test(key);
  return [...chordProText.matchAll(/\[([^\[\]\n]+)\]/g)].some(
    ([, c]) => isValidChord(c) && /(?:^\(?|\/)[A-Ha-h]b/.test(c)
  );
}

/**
 * Transposes a single note by semitones
 */
export function transposeNote(note: string, semitones: number, preferFlats = false): string {
  const upper = note.charAt(0).toUpperCase() + note.slice(1);
  const baseIndex = NOTE_TO_INDEX[upper];
  if (baseIndex === undefined) return note;

  const newIndex = (baseIndex + semitones + 1200) % 12;
  const result = preferFlats ? NOTES_FLAT[newIndex] : NOTES_SHARP[newIndex];
  // Klein geschriebene Grundtöne bleiben klein
  return note.charAt(0) === upper.charAt(0) ? result : result.charAt(0).toLowerCase() + result.slice(1);
}

/**
 * Transposes a single chord string (e.g. "Em7", "C#m/G#", "Bbmaj9")
 */
export function transposeChord(chord: string, semitones: number, preferFlats = false): string {
  if (chord === 'N.C.' || chord === 'NC') return chord;

  // Match root note and bass note
  const chordRegex = /^([A-Ha-h][b#]?)(.*?)(\/([A-Ha-h][b#]?))?$/;
  const match = chord.match(chordRegex);
  if (!match) return chord;

  const root = match[1];
  const quality = match[2] || '';
  const slash = match[3];
  const bass = match[4];

  const transposedRoot = transposeNote(root, semitones, preferFlats);
  let transposedBass = '';
  if (slash && bass) {
    transposedBass = '/' + transposeNote(bass, semitones, preferFlats);
  }

  return `${transposedRoot}${quality}${transposedBass}`;
}

/**
 * Transposes all chords in a ChordPro text document. Tabulatur-Blöcke bleiben unverändert.
 */
export function transposeChordPro(chordProText: string, semitones: number, preferFlats = false): string {
  if (semitones === 0) return chordProText;

  let inTab = false;
  return chordProText
    .split('\n')
    .map(line => {
      if (/^\s*\{\s*(?:start_of_tab|sot)\b/i.test(line)) inTab = true;
      else if (/^\s*\{\s*(?:end_of_tab|eot)\b/i.test(line)) inTab = false;
      if (inTab) return line;

      const key = line.match(/^(\{\s*(?:key|k)\s*:\s*)([A-Ha-h][b#]?[^}\s]*)(\s*\}.*)$/i);
      if (key) return `${key[1]}${transposeChord(key[2], semitones, preferFlats)}${key[3]}`;

      // Nur gültige Akkorde in [...] ändern, keine Wörter wie [Bridge]
      return line.replace(/\[([^\[\]]+)\]/g, (match, inner: string) => {
        const core = cleanChordToken(inner);
        if (NC_REGEX.test(core) || !isValidChord(core)) return match;
        return `[${inner.replace(core, () => transposeChord(core, semitones, preferFlats))}]`;
      });
    })
    .join('\n');
}
