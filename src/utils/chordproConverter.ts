/**
 * ChordPro Converter for Ultimate Guitar Tabs
 * Formats chords and lyrics into standard ChordPro format for MobileSheets
 */

export interface ConverterOptions {
  sectionDirectiveStyle: 'full' | 'short' | 'comment'; // full: {start_of_verse}, short: {sov}, comment: {c: Verse}
  standaloneChordSpacing: 'compact' | 'spaced'; // compact: [Em][A7], spaced: [Em] [A7]
  ignoreNC: boolean; // whether to omit N.C. / NC
  detectMetadata: boolean; // whether to parse Title, Artist, Key, Capo, etc.
  titleArtistOrder: 'artist-title' | 'title-artist'; // default: Artist - Title
  customTitle?: string;
  customArtist?: string;
  customKey?: string;
  customCapo?: string;
  customTempo?: string;
  customTime?: string;
  wrapTabBlocks?: boolean; // whether to wrap guitar/bass tabs in {start_of_tab} ... {end_of_tab}
}

export const defaultOptions: ConverterOptions = {
  sectionDirectiveStyle: 'full',
  standaloneChordSpacing: 'compact',
  ignoreNC: false, // N.C. is shown by default
  detectMetadata: true,
  titleArtistOrder: 'artist-title',
  wrapTabBlocks: true,
};

// Recognized musical roots (A-G with sharps/flats, plus German H/Hb)
export const ROOT_PATTERN = '(?:[A-G][b#]?|[Hh][b#]?)';

// Comprehensive chord regex matching all standard, extended, altered, slash, and power chords
export const CHORD_REGEX =
  /^(?:[A-G][b#]?|[Hh][b#]?)(?:m|min|maj|M|dom|dim|aug|sus[24]?|add[249]?|alt|no[0-9]?|omit[0-9]?|[0-9]{1,2}|b[0-9]{1,2}|#[0-9]{1,2}|\+|\-|\*|o(?=[0-9])|º|°|ø|Δ|\^|\([^)]*\)|6\/9|\/maj7)*(?:\/(?:[A-G][b#]?|[Hh][b#]?))?$/i;

export const NC_REGEX = /^(N\.C\.|NC)$/i;

/**
 * Determines if a line is a guitar or bass tablature line
 */
export function isTabLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;

  // Don't treat directives or section headers as tab lines
  if (/^\[.+\]$/.test(trimmed) || /^\{.+\}$/.test(trimmed)) return false;

  const hyphenCount = (trimmed.match(/-/g) || []).length;
  if (hyphenCount < 4) return false;

  // Saitenangabe mit Taktstrich und überwiegend Strichen ist eine Tabulatur, auch mit Silben darin
  if (/^[eEBGDAH][b#]?\s*\|/.test(trimmed) && hyphenCount / trimmed.replace(/\s/g, '').length >= 0.35) {
    return true;
  }

  // Ignore lines with common lyrics words (e.g. "-------Do do do do do (x4)")
  if (/\b(do|la|na|yeah|the|you|and|so|to|of|in|is|it|we|my|me)\b/i.test(trimmed)) {
    return false;
  }

  // 1. String prefix with bar, e.g., "e|---", "B |---", "G |--", "D|--", "E |--"
  if (/^[eEBGDAbC1-7]?\s*\|[-0-9a-zA-Z\/\\~xX\|\s\(\)\^Lhprsbtv\<\>]+\|*$/i.test(trimmed)) {
    return true;
  }

  // 2. Dash sequences with fret numbers / bar lines, e.g. "-------------------||"
  if (/^[-0-9a-zA-Z\/\\~xX\|\s\(\)\^Lhprsbtv\<\>]+$/i.test(trimmed)) {
    const nonWs = trimmed.replace(/\s/g, '');
    if (nonWs.length >= 8) {
      const dashRatio = hyphenCount / nonWs.length;
      if (dashRatio >= 0.35 && (/\|/.test(trimmed) || /\d/.test(trimmed))) {
        return true;
      }
    }
  }

  return false;
}

// Common words that could accidentally match a single-letter chord like "A"
const COMMON_WORDS = new Set([
  'a', 'i', 'in', 'on', 'at', 'to', 'for', 'of', 'and', 'the', 'is', 'it', 'me', 'my', 'we', 'so',
  'be', 'as', 'do', 'no', 'if', 'or', 'by', 'up', 'an', 'he', 'she', 'und', 'der', 'die', 'das',
  'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'sie', 'ein', 'eine', 'im', 'am', 'mit', 'den',
  'dem', 'des', 'von', 'zu', 'auf', 'aus', 'bei', 'nach', 'wie', 'so', 'ist', 'hat', 'war'
]);

export interface ChordToken {
  chord: string;
  col: number;
  raw: string;
}

/** Umschließt die erste Klammer den ganzen Text? Gilt auch für "(C7(#9))", nicht für "(a)(b)". */
function isWrappedInParens(s: string): boolean {
  if (!s.startsWith('(') || !s.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return i === s.length - 1;
  }
  return false;
}

/**
 * Cleans a chord token from surrounding brackets/braces/punctuation while preserving inner chord syntax
 */
export function cleanChordToken(token: string): string {
  let clean = token.trim();
  if (NC_REGEX.test(clean)) return clean;

  // Strip outer square brackets [Em] or braces {Em}
  if ((clean.startsWith('[') && clean.endsWith(']')) || (clean.startsWith('{') && clean.endsWith('}'))) {
    clean = clean.slice(1, -1).trim();
  } else if (isWrappedInParens(clean)) {
    clean = clean.slice(1, -1).trim();
  }
  // Strip trailing separator punctuation if attached (e.g. "Em," or "G:"), but not for N.C.
  if (!NC_REGEX.test(clean)) {
    clean = clean.replace(/[,\.:;]+$/, '').trim();
  }
  return clean;
}

/**
 * Checks if a string is a valid chord
 */
export function isValidChord(token: string): boolean {
  const clean = cleanChordToken(token);
  if (!clean) return false;
  if (NC_REGEX.test(clean)) return true;
  return CHORD_REGEX.test(clean);
}

// Wiederholungshinweise wie (x2), x4, 2x
const REPEAT_REGEX = /^\(?(?:x\d+|\d+x)\)?$/i;

/** Trennt eine Beschriftung wie "Intro:" vom Zeilenanfang ab (Spalten bleiben erhalten). */
function splitLabel(line: string): { label: string; rest: string } {
  const m = line.match(/^(\s*)([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß-]+(?:\s*\d+)?:)(?=\s)/);
  // "Key: D" oder "Capo: 2" sind Kopfangaben, keine beschrifteten Akkordzeilen
  if (!m || isValidChord(m[2]) || /^(title|artist|key|capo|tempo|bpm|time|signature|tonart):$/i.test(m[2])) {
    return { label: '', rest: line };
  }
  return { label: m[2], rest: ' '.repeat(m[0].length) + line.slice(m[0].length) };
}

/** Ersetzt Tabulatorzeichen durch Leerzeichen bis zum nächsten Tabstopp (8). */
function expandTabs(line: string): string {
  let out = '';
  for (const ch of line) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
  return out;
}

/**
 * Determines if a line is a chord line
 */
export function isChordLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;

  // Don't treat section headers as chord lines
  if (/^\[.+\]$/.test(trimmed) || /^\{.+\}$/.test(trimmed)) return false;

  // Tab lines are not chord lines
  if (isTabLine(trimmed)) return false;

  const tokens = splitLabel(trimmed).rest.split(/\s+/).filter(t => t && !REPEAT_REGEX.test(t));
  if (tokens.length === 0) return false;

  let chordCount = 0;
  let lowerRoots = 0;
  let validChords = 0;
  let wordCount = 0;

  for (const token of tokens) {
    const cleanToken = cleanChordToken(token);
    const lower = cleanToken.toLowerCase();

    // If it's a common stop word (like "and", "the", "in", "to") that isn't clearly a chord.
    // Capitalized "Am" is the A-minor chord, not the German word "am".
    if (COMMON_WORDS.has(lower) && !['a'].includes(lower) && cleanToken !== 'Am') {
      wordCount++;
      continue;
    }

    if (isValidChord(cleanToken)) {
      chordCount++;
      validChords++;
      if (/^[a-h]/.test(cleanToken)) lowerRoots++;
    } else if (/^[|/\\\-–—\.\:\(\)]+$/.test(token)) {
      // Bar lines or separators are allowed on chord lines
      chordCount++;
    } else {
      wordCount++;
    }
  }

  // If there are words and no chords, it's definitely not a chord line
  if (chordCount === 0) return false;

  // Klein geschriebene Grundtöne gelten nur, wenn die Zeile mindestens zwei Akkorde hat
  if (lowerRoots > 0 && validChords < 2) return false;

  // If single token is 'A' or 'I', only chord if line has chord spacing or uppercase
  if (tokens.length === 1) {
    if (tokens[0] === 'I' || tokens[0] === 'i') return false;
    if (tokens[0] === 'a') return false;
  }

  // Chord ratio threshold: >= 60% of tokens are valid chords and not dominated by words
  const ratio = chordCount / tokens.length;
  return ratio >= 0.6 && wordCount <= 1;
}

/**
 * Extracts chord tokens and their exact column positions from a chord line
 */
export function extractChordsFromLine(line: string, ignoreNC = false): ChordToken[] {
  const chords: ChordToken[] = [];
  // Tokenize while tracking column positions
  const regex = /\S+/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    const raw = match[0];
    const col = match.index;
    const clean = cleanChordToken(raw);

    if (ignoreNC && NC_REGEX.test(clean)) {
      continue;
    }

    if (isValidChord(clean)) {
      chords.push({ chord: clean, col, raw });
    }
  }

  return chords;
}

/**
 * Weaves chord line into lyrics line using exact column alignment
 */
export function weaveChordsIntoLyrics(chordLine: string, lyricsLine: string, ignoreNC = false): string {
  const { label, rest } = splitLabel(expandTabs(chordLine));
  const lyrics = expandTabs(lyricsLine);
  const chords = extractChordsFromLine(rest, ignoreNC);
  const hints = rest.split(/\s+/).filter(t => REPEAT_REGEX.test(t));

  let result = '';
  let lastCol = 0;

  for (const { chord, col } of chords) {
    if (col < lyrics.length) {
      // Append lyrics up to this column
      result += lyrics.slice(lastCol, col);
      lastCol = col;
    } else if (lastCol < lyrics.length) {
      // Column is beyond current lyrics length
      result += lyrics.slice(lastCol);
      lastCol = lyrics.length;
    }
    result += `[${chord}]`;
  }

  result += lyrics.slice(lastCol);
  return [label, result, ...hints].filter(Boolean).join(' ');
}

/**
 * Formats a standalone chord line (when there are no lyrics below)
 */
export function formatStandaloneChordLine(line: string, spacing: 'compact' | 'spaced' = 'compact', ignoreNC = false): string {
  const { label, rest } = splitLabel(line);
  const parts: string[] = label ? [label] : [];
  let group: string[] = [];
  const flush = () => {
    if (group.length) parts.push(group.join(spacing === 'compact' ? '' : ' '));
    group = [];
  };
  for (const token of rest.split(/\s+/).filter(Boolean)) {
    if (REPEAT_REGEX.test(token)) {
      flush();
      parts.push(token);
    } else {
      group.push(...extractChordsFromLine(token, ignoreNC).map(c => `[${c.chord}]`));
    }
  }
  flush();
  return parts.join(' ');
}

/**
 * Erkennt Abschnittsüberschriften: "[Verse 1: Intro]", "[Chorus] x2" oder "Verse 1:".
 */
export function parseSectionHeader(line: string): { name: string; hint: string } | null {
  const trimmed = line.trim();
  const bracket = trimmed.match(/^\[([^\[\]{}]+)\]\s*(\(?\s*(?:x\s*\d+|\d+\s*x)\s*\)?)?$/i);
  if (bracket) {
    const name = bracket[1].trim();
    // "[Am]" allein auf der Zeile ist ein Akkord, keine Überschrift
    if (!name || isValidChord(name)) return null;
    return { name, hint: (bracket[2] || '').replace(/[()]/g, '').trim() };
  }
  const plain = trimmed.match(
    /^((?:verse|chorus|refrain|bridge|intro|outro|solo|pre-?chorus|interlude|instrumental|strophe|brücke)(?:\s*\d+)?)\s*:$/i
  );
  return plain ? { name: plain[1], hint: '' } : null;
}

export interface SectionDirective {
  start: string;
  end: string;
  type: 'verse' | 'chorus' | 'bridge' | 'part' | 'tab' | 'comment';
  name: string;
}

/**
 * Maps a section name (e.g. "Intro", "Verse 1", "Tab", "Tabulatur", "Chorus") to ChordPro directives
 */
export function getSectionDirective(sectionRaw: string, style: ConverterOptions['sectionDirectiveStyle']): SectionDirective {
  const name = sectionRaw.trim();
  const lower = name.toLowerCase().split(':')[0].trim();

  let type: 'verse' | 'chorus' | 'bridge' | 'part' | 'tab' = 'part';
  if (/^verse(\s*\d+)?$/i.test(lower)) {
    type = 'verse';
  } else if (/^chorus(\s*\d+)?$/i.test(lower) || /^refrain(\s*\d+)?$/i.test(lower)) {
    type = 'chorus';
  } else if (/^bridge(\s*\d+)?$/i.test(lower)) {
    type = 'bridge';
  } else if (/^(tab|tabulatur|tabs|guitar\s*tab|bass\s*tab)(\s*\d+)?$/i.test(lower)) {
    type = 'tab';
  } else {
    type = 'part';
  }

  if (style === 'comment') {
    if (type === 'tab') {
      return { start: '{start_of_tab}', end: '{end_of_tab}', type, name };
    }
    return {
      start: `{comment: ${name}}`,
      end: '',
      type,
      name,
    };
  }

  if (style === 'short') {
    switch (type) {
      case 'verse':
        return { start: `{sov: ${name}}`, end: '{eov}', type, name };
      case 'chorus':
        return { start: `{soc: ${name}}`, end: '{eoc}', type, name };
      case 'bridge':
        return { start: `{sob: ${name}}`, end: '{eob}', type, name };
      case 'tab':
        return { start: '{sot}', end: '{eot}', type, name };
      default:
        return { start: `{sop: ${name}}`, end: '{eop}', type, name };
    }
  }

  // Full style (default, standard MobileSheets)
  switch (type) {
    case 'verse':
      return { start: `{start_of_verse: ${name}}`, end: '{end_of_verse}', type, name };
    case 'chorus':
      return { start: `{start_of_chorus: ${name}}`, end: '{end_of_chorus}', type, name };
    case 'bridge':
      return { start: `{start_of_bridge: ${name}}`, end: '{end_of_bridge}', type, name };
    case 'tab':
      return { start: '{start_of_tab}', end: '{end_of_tab}', type, name };
    default:
      return { start: `{start_of_part: ${name}}`, end: '{end_of_part}', type, name };
  }
}

export interface SongMetadata {
  title?: string;
  artist?: string;
  key?: string;
  capo?: string;
  tempo?: string;
  time?: string;
}

const META_REGEX = /^(Title|Artist|Key|Capo|Tempo|BPM|Time(?:\s*Signature)?)\s*[:=]\s*(.+)$/i;
const CAPO_REGEX = /^capo(?:\s+on)?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+fret)?$/i;

/**
 * Extracts metadata (Title, Artist, Capo, Key, etc.) from raw text
 */
export function parseMetadata(text: string, titleArtistOrder: 'artist-title' | 'title-artist' = 'artist-title'): {
  metadata: SongMetadata;
  remainingText: string;
} {
  const lines = text.split(/\r?\n/);
  const metadata: SongMetadata = {};
  const remainingLines: string[] = [];
  let headerFinished = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (headerFinished) {
      remainingLines.push(line);
      continue;
    }

    if (!trimmed) {
      // Empty line after title or meta (außer es folgt noch eine Kopfzeile wie "Capo 2")
      if (metadata.title || metadata.artist) {
        const next = lines.slice(i + 1).find(l => l.trim())?.trim() ?? '';
        if (!CAPO_REGEX.test(next) && !META_REGEX.test(next)) headerFinished = true;
      }
      continue;
    }

    // Vorhandene ChordPro-Direktiven übernehmen statt sie zu verschachteln
    const directive = trimmed.match(/^\{\s*(title|t|artist|a|key|k|capo|tempo|time)\s*:\s*(.*?)\s*\}$/i);
    if (directive) {
      const names: Record<string, keyof SongMetadata> = { t: 'title', a: 'artist', k: 'key' };
      const tag = directive[1].toLowerCase();
      metadata[names[tag] ?? (tag as keyof SongMetadata)] = directive[2];
      continue;
    }

    // Check if line is a section header, chords, or tab line -> header is finished
    if (parseSectionHeader(trimmed) || isChordLine(line) || isTabLine(line)) {
      headerFinished = true;
      remainingLines.push(line);
      continue;
    }

    // "Capo 2", "Capo on 2nd fret"
    const capoMatch = trimmed.match(CAPO_REGEX);
    if (capoMatch) {
      metadata.capo = capoMatch[1];
      continue;
    }

    // Check explicit metadata keys
    const metaMatch = trimmed.match(META_REGEX);
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase();
      const val = metaMatch[2].trim();
      if (key === 'title') metadata.title = val;
      else if (key === 'artist') metadata.artist = val;
      else if (key === 'key') metadata.key = val;
      else if (key === 'capo') metadata.capo = val.replace(/fret/i, '').trim();
      else if (key === 'tempo' || key === 'bpm') metadata.tempo = val;
      else if (key.startsWith('time')) metadata.time = val;
      continue;
    }

    // Check line 1: "Artist - Title" or "Title - Artist" (nur Striche mit Leerzeichen trennen)
    if (!metadata.title && !metadata.artist) {
      const parts = trimmed.split(/\s+[-–—]\s+/);
      if (parts.length >= 2) {
        const cleanP0 = parts[0].replace(/\(chords.*?\)/i, '').trim();
        const cleanP1 = parts[1].replace(/\(chords.*?\)/i, '').trim();

        if (titleArtistOrder === 'artist-title') {
          metadata.artist = cleanP0;
          metadata.title = cleanP1;
        } else {
          metadata.title = cleanP0;
          metadata.artist = cleanP1;
        }
        continue;
      }
    }

    // "Drive by Incubus": nur kleines "by" mit Großbuchstaben danach ("Stand By Me" bleibt ganz)
    if (!metadata.title && !metadata.artist) {
      const by = trimmed.match(/^(.+?)\s+by\s+(\p{Lu}.*)$/u);
      if (by) {
        metadata.title = by[1].trim();
        metadata.artist = by[2].trim();
        continue;
      }
    }

    // If it's the very first non-empty line and looks like a single song title.
    // Folgt direkt eine Akkordzeile, ist es eher Liedtext.
    if (!metadata.title && remainingLines.length === 0 && !trimmed.startsWith('[') && !trimmed.startsWith('{')) {
      if (isChordLine(lines[i + 1] ?? '')) {
        headerFinished = true;
      } else {
        metadata.title = trimmed;
        continue;
      }
    }

    remainingLines.push(line);
  }

  return { metadata, remainingText: remainingLines.join('\n') };
}

/**
 * Main conversion function: Ultimate Guitar text to ChordPro
 */
export function convertToChordPro(input: string, options: Partial<ConverterOptions> = {}): string {
  const opts: ConverterOptions = { ...defaultOptions, ...options };
  const rawLines = input.split(/\r?\n/);
  if (rawLines.length === 0 || !input.trim()) return '';

  const { metadata: parsedMeta, remainingText } = opts.detectMetadata
    ? parseMetadata(input, opts.titleArtistOrder)
    : { metadata: {}, remainingText: input };

  const finalMeta: SongMetadata = {
    title: opts.customTitle !== undefined && opts.customTitle !== '' ? opts.customTitle : parsedMeta.title,
    artist: opts.customArtist !== undefined && opts.customArtist !== '' ? opts.customArtist : parsedMeta.artist,
    key: opts.customKey !== undefined && opts.customKey !== '' ? opts.customKey : parsedMeta.key,
    capo: opts.customCapo !== undefined && opts.customCapo !== '' ? opts.customCapo : parsedMeta.capo,
    tempo: opts.customTempo !== undefined && opts.customTempo !== '' ? opts.customTempo : parsedMeta.tempo,
    time: opts.customTime !== undefined && opts.customTime !== '' ? opts.customTime : parsedMeta.time,
  };

  const outputLines: string[] = [];

  // Emit header metadata
  if (finalMeta.title) outputLines.push(`{title: ${finalMeta.title}}`);
  if (finalMeta.artist) outputLines.push(`{artist: ${finalMeta.artist}}`);
  if (finalMeta.key) outputLines.push(`{key: ${finalMeta.key}}`);
  if (finalMeta.capo) outputLines.push(`{capo: ${finalMeta.capo}}`);
  if (finalMeta.tempo) outputLines.push(`{tempo: ${finalMeta.tempo}}`);
  if (finalMeta.time) outputLines.push(`{time: ${finalMeta.time}}`);

  if (outputLines.length > 0) {
    outputLines.push('');
  }

  const lines = remainingText.split(/\r?\n/);
  let activeSection: SectionDirective | null = null;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Check for section header like [Verse], [Chorus], [Intro], etc.
    const header = parseSectionHeader(trimmed);
    if (header) {
      // Close previous active section if open
      if (activeSection && activeSection.end) {
        outputLines.push(activeSection.end);
        outputLines.push('');
        activeSection = null;
      }

      const directive = getSectionDirective(header.name, opts.sectionDirectiveStyle);
      outputLines.push(directive.start);
      if (header.hint && directive.type !== 'tab') outputLines.push(`{comment: ${header.hint}}`);
      activeSection = directive;
      i++;
      continue;
    }

    // Empty line
    if (!trimmed) {
      if (activeSection && activeSection.end) {
        outputLines.push(activeSection.end);
        activeSection = null;
      }
      outputLines.push('');
      i++;
      continue;
    }

    // Pass through explicit tab directives without double-wrapping
    if (/^\{(start_of_tab|sot|end_of_tab|eot)\}/i.test(trimmed)) {
      outputLines.push(line);
      i++;
      continue;
    }

    // If we are already inside a [Tab] or [Tabulatur] section, output tab line directly
    if (activeSection?.type === 'tab') {
      outputLines.push(line);
      i++;
      continue;
    }

    // Check if line is a tab line and wrap consecutive tab lines in {start_of_tab} ... {end_of_tab}
    if (opts.wrapTabBlocks && isTabLine(line)) {
      const tabStart = opts.sectionDirectiveStyle === 'short' ? '{sot}' : '{start_of_tab}';
      const tabEnd = opts.sectionDirectiveStyle === 'short' ? '{eot}' : '{end_of_tab}';

      outputLines.push(tabStart);
      while (i < lines.length && isTabLine(lines[i])) {
        outputLines.push(lines[i]);
        i++;
      }
      outputLines.push(tabEnd);
      continue;
    }

    // Check if current line is a chord line
    if (isChordLine(line)) {
      // Look ahead to next non-empty line
      const nextLine = i + 1 < lines.length ? lines[i + 1] : null;

      const isLyrics =
        nextLine !== null &&
        nextLine.trim() !== '' &&
        !isChordLine(nextLine) &&
        !isTabLine(nextLine) &&
        !parseSectionHeader(nextLine) &&
        !/^\{.*\}$/.test(nextLine.trim());

      if (isLyrics) {
        // We have chords over lyrics! Weave them together.
        const woven = weaveChordsIntoLyrics(line, nextLine, opts.ignoreNC);
        outputLines.push(woven);
        i += 2; // consumed both chord line and lyrics line
        continue;
      } else {
        // Standalone chord line (e.g. Intro/Solo chords without lyrics)
        const formatted = formatStandaloneChordLine(line, opts.standaloneChordSpacing, opts.ignoreNC);
        if (formatted) {
          outputLines.push(formatted);
        }
        i++;
        continue;
      }
    }

    // Regular line (pure lyrics or already formatted ChordPro or directives)
    outputLines.push(line);
    i++;
  }

  // Close remaining open section
  if (activeSection && activeSection.end) {
    outputLines.push(activeSection.end);
  }

  // Normalize consecutive empty lines (max 1 empty line)
  const result: string[] = [];
  for (let idx = 0; idx < outputLines.length; idx++) {
    const cur = outputLines[idx];
    if (cur === '' && result.length > 0 && result[result.length - 1] === '') {
      continue;
    }
    result.push(cur);
  }

  return result.join('\n').trim() + '\n';
}
